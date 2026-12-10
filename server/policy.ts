import { existsSync } from 'node:fs'
import { DatabaseSync, type SQLOutputValue } from 'node:sqlite'
import {
  isPolicySource,
  isPolicyStatus,
  type PolicyControlRef,
  type PolicyDraft,
  type PolicyListResult,
  type PolicySource,
  type PolicyStatus,
} from '../shared/models.ts'
import { CatalogMissingError, databasePath, fail, ok, todayIso, withDatabase, type ApiResult } from './api.ts'

type Row = Record<string, SQLOutputValue>

const CONTROL_CODE = /^[A-Z]+-\d+$/
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

export type DraftRequest = {
  topic: string
  audience: string
  createdBy: string
  controlCodes: string[]
}

export function listPolicies(): ApiResult<PolicyListResult> {
  return withDatabase((db) => {
    const policies = loadPolicies(db)
    return ok({
      stats: {
        total: policies.length,
        draft: policies.filter((policy) => policy.status === 'draft').length,
        approved: policies.filter((policy) => policy.status === 'approved').length,
        rejected: policies.filter((policy) => policy.status === 'rejected').length,
      },
      policies,
    })
  })
}

export function getPolicy(id: number): ApiResult<PolicyDraft> {
  if (!Number.isInteger(id) || id < 1) return fail(400, 'Policy id is not valid.')
  return withDatabase((db) => {
    const policy = loadPolicies(db).find((entry) => entry.id === id)
    if (!policy) return fail(404, `No policy with id ${id}.`)
    return ok(policy)
  })
}

export async function draftPolicy(body: unknown): Promise<ApiResult<PolicyDraft>> {
  const parsed = parseDraftRequest(body)
  if (!parsed.ok) return fail(400, parsed.error)

  // Guardrail: callers cannot create an approved policy through the AI path.
  if (isRecord(body) && body.status !== undefined && body.status !== 'draft') {
    return fail(400, 'AI policy output is draft-only. A human must approve it separately.')
  }

  return withDatabaseAsync(async (db) => {
    for (const code of parsed.value.controlCodes) {
      if (!controlExists(db, code)) return fail(404, `No control named ${code}.`)
    }
    const controls = loadControlRefs(db, parsed.value.controlCodes)
    const generated = await generatePolicyBody(parsed.value, controls)
    const createdOn = todayIso()
    const inserted = db
      .prepare(
        `INSERT INTO policies
           (title, topic, audience, body, status, source, model, created_on, created_by, reviewed_on, reviewed_by, review_note)
         VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, NULL, NULL, '')
         RETURNING id`,
      )
      .get(
        generated.title,
        parsed.value.topic,
        parsed.value.audience,
        generated.body,
        generated.source,
        generated.model,
        createdOn,
        parsed.value.createdBy,
      )
    if (!inserted) return fail(500, 'Policy draft could not be created.')
    const id = integer(inserted as Row, 'id')
    const link = db.prepare(`INSERT INTO policy_controls (policy_id, control_code) VALUES (?, ?)`)
    for (const control of controls) {
      link.run(id, control.code)
    }
    const created = loadPolicies(db).find((entry) => entry.id === id)
    if (!created) return fail(500, 'Policy draft could not be loaded.')
    if (created.status !== 'draft' || !created.requiresHumanApproval) {
      throw new Error('Guardrail violation: AI path produced a non-draft policy.')
    }
    return ok(created, 201)
  })
}

export function reviewPolicy(id: number, body: unknown): ApiResult<PolicyDraft> {
  if (!Number.isInteger(id) || id < 1) return fail(400, 'Policy id is not valid.')
  if (!isRecord(body)) return fail(400, 'Review body must be a JSON object.')
  if (body.decision !== 'approve' && body.decision !== 'reject') {
    return fail(400, 'decision must be approve or reject.')
  }
  if (typeof body.reviewedBy !== 'string' || body.reviewedBy.trim() === '') {
    return fail(400, 'reviewedBy is required for human approval.')
  }
  if (typeof body.reviewedOn === 'string' && !ISO_DATE.test(body.reviewedOn)) {
    return fail(400, 'reviewedOn must be YYYY-MM-DD.')
  }
  const note = typeof body.note === 'string' ? body.note.trim() : ''
  const nextStatus: PolicyStatus = body.decision === 'approve' ? 'approved' : 'rejected'
  const reviewedBy = body.reviewedBy.trim()
  const reviewedOn = typeof body.reviewedOn === 'string' ? body.reviewedOn : todayIso()

  return withDatabase((db) => {
    const existing = db.prepare(`SELECT status AS status FROM policies WHERE id = ?`).get(id) as Row | undefined
    if (!existing) return fail(404, `No policy with id ${id}.`)
    const current = text(existing, 'status')
    if (!isPolicyStatus(current)) throw new Error(`Unexpected policy status ${current}.`)
    if (current !== 'draft') return fail(400, 'Only draft policies can be approved or rejected.')
    db.prepare(
      `UPDATE policies
       SET status = ?, reviewed_on = ?, reviewed_by = ?, review_note = ?
       WHERE id = ?`,
    ).run(nextStatus, reviewedOn, reviewedBy, note, id)
    const updated = loadPolicies(db).find((entry) => entry.id === id)
    if (!updated) return fail(500, 'Policy could not be loaded.')
    return ok(updated)
  })
}

export function deletePolicy(id: number): ApiResult<{ id: number }> {
  if (!Number.isInteger(id) || id < 1) return fail(400, 'Policy id is not valid.')
  return withDatabase((db) => {
    const existing = db.prepare('SELECT id FROM policies WHERE id = ?').get(id)
    if (!existing) return fail(404, `No policy with id ${id}.`)
    db.prepare('DELETE FROM policies WHERE id = ?').run(id)
    return ok({ id })
  })
}

/** Deterministic local drafter used when GEMINI_API_KEY is unset or Gemini fails. */
export function draftPolicyLocally(
  request: { topic: string; audience: string },
  controls: PolicyControlRef[],
): { title: string; body: string; source: PolicySource; model: string } {
  const title = `${request.topic.trim()} Policy`
  const audience = request.audience.trim() || 'All workforce members and contractors'
  const controlLines =
    controls.length === 0
      ? '- Align requirements with the active control library during review.'
      : controls.map((control) => `- ${control.code}: ${control.title}`).join('\n')

  const body = [
    `# ${title}`,
    '',
    'Status: DRAFT — requires human approval before publication.',
    '',
    '## 1. Purpose',
    `This draft defines expectations for ${request.topic.trim().toLowerCase()} so the organization can operate consistently and show due care.`,
    '',
    '## 2. Scope',
    `This draft applies to ${audience}.`,
    '',
    '## 3. Roles',
    '- Policy owner: accountable for accuracy and annual review.',
    '- Control owners: map day-to-day procedures to the requirements below.',
    '- Workforce: follow the approved policy once a human reviewer publishes it.',
    '',
    '## 4. Requirements',
    'Requirements are grounded in the linked GRC Atlas controls:',
    controlLines,
    '',
    '## 5. Exceptions',
    'Exceptions require written approval, an expiry date, and a compensating control.',
    '',
    '## 6. Review',
    'Review at least annually, after a material incident, or when linked controls change status.',
    '',
    '## Guardrail',
    'This text was produced by the local fallback drafter. It is not an approved policy.',
  ].join('\n')

  return { title, body, source: 'local_fallback', model: 'local-template-v1' }
}

async function generatePolicyBody(
  request: { topic: string; audience: string },
  controls: PolicyControlRef[],
): Promise<{ title: string; body: string; source: PolicySource; model: string }> {
  const key = (process.env.GEMINI_API_KEY ?? '').trim()
  const forceLocal = (process.env.GRC_POLICY_PROVIDER ?? 'auto').trim().toLowerCase() === 'local'
  if (!key || forceLocal) {
    return draftPolicyLocally(request, controls)
  }

  const model = (process.env.GEMINI_MODEL ?? 'gemini-2.0-flash').trim() || 'gemini-2.0-flash'
  try {
    const prompt = buildGeminiPrompt(request, controls)
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.2 },
        }),
      },
    )
    if (!response.ok) return draftPolicyLocally(request, controls)
    const payload: unknown = await response.json()
    const textBody = extractGeminiText(payload)
    if (!textBody) return draftPolicyLocally(request, controls)
    const titled = textBody.trim().startsWith('#')
      ? textBody.trim()
      : `# ${request.topic.trim()} Policy\n\n${textBody.trim()}`
    const withGuard = titled.includes('requires human approval')
      ? titled
      : `${titled}\n\n## Guardrail\nThis text is a draft only. A human reviewer must approve it before it is treated as policy.\n`
    return {
      title: `${request.topic.trim()} Policy`,
      body: withGuard,
      source: 'gemini',
      model,
    }
  } catch {
    return draftPolicyLocally(request, controls)
  }
}

function buildGeminiPrompt(
  request: { topic: string; audience: string },
  controls: PolicyControlRef[],
): string {
  const controlLines =
    controls.length === 0
      ? 'None linked; keep requirements general and mark them for human mapping.'
      : controls.map((control) => `${control.code} — ${control.title}`).join('\n')
  return [
    'Draft a concise cybersecurity policy in Markdown.',
    'The output must remain a DRAFT and must say it requires human approval before publication.',
    'Do not claim the policy is approved, final, or in force.',
    `Topic: ${request.topic}`,
    `Audience: ${request.audience || 'All workforce members and contractors'}`,
    'Linked controls:',
    controlLines,
    'Include Purpose, Scope, Roles, Requirements, Exceptions, and Review sections.',
  ].join('\n')
}

function extractGeminiText(payload: unknown): string | null {
  if (!isRecord(payload) || !Array.isArray(payload.candidates) || payload.candidates.length === 0) return null
  const first = payload.candidates[0]
  if (!isRecord(first) || !isRecord(first.content) || !Array.isArray(first.content.parts)) return null
  const chunks: string[] = []
  for (const part of first.content.parts) {
    if (isRecord(part) && typeof part.text === 'string' && part.text.trim() !== '') {
      chunks.push(part.text)
    }
  }
  const joined = chunks.join('\n').trim()
  return joined === '' ? null : joined
}

function loadPolicies(db: DatabaseSync): PolicyDraft[] {
  const rows = db
    .prepare(
      `SELECT
         id, title, topic, audience, body, status, source, model,
         created_on AS createdOn, created_by AS createdBy,
         reviewed_on AS reviewedOn, reviewed_by AS reviewedBy, review_note AS reviewNote
       FROM policies
       ORDER BY id DESC`,
    )
    .all()
  return rows.map((row) => {
    const policy = policyFrom(row as Row)
    policy.controls = listPolicyControls(db, policy.id)
    return policy
  })
}

function listPolicyControls(db: DatabaseSync, policyId: number): PolicyControlRef[] {
  const rows = db
    .prepare(
      `SELECT c.code AS code, c.title AS title
       FROM policy_controls AS pc
       JOIN controls AS c ON c.code = pc.control_code
       WHERE pc.policy_id = ?
       ORDER BY c.code`,
    )
    .all(policyId)
  return rows.map((row) => ({ code: text(row as Row, 'code'), title: text(row as Row, 'title') }))
}

function loadControlRefs(db: DatabaseSync, codes: string[]): PolicyControlRef[] {
  const refs: PolicyControlRef[] = []
  const statement = db.prepare(`SELECT code, title FROM controls WHERE code = ?`)
  for (const code of codes) {
    const row = statement.get(code) as Row | undefined
    if (!row) continue
    refs.push({ code: text(row, 'code'), title: text(row, 'title') })
  }
  return refs
}

function policyFrom(row: Row): PolicyDraft {
  const status = text(row, 'status')
  const source = text(row, 'source')
  if (!isPolicyStatus(status)) throw new Error(`Unexpected policy status ${status}.`)
  if (!isPolicySource(source)) throw new Error(`Unexpected policy source ${source}.`)
  const reviewedOn = optionalText(row, 'reviewedOn')
  const reviewedBy = optionalText(row, 'reviewedBy')
  return {
    id: integer(row, 'id'),
    title: text(row, 'title'),
    topic: text(row, 'topic'),
    audience: optionalText(row, 'audience'),
    body: text(row, 'body'),
    status,
    source,
    model: optionalText(row, 'model'),
    createdOn: text(row, 'createdOn'),
    createdBy: text(row, 'createdBy'),
    reviewedOn: reviewedOn === '' ? null : reviewedOn,
    reviewedBy: reviewedBy === '' ? null : reviewedBy,
    reviewNote: optionalText(row, 'reviewNote'),
    controls: [],
    requiresHumanApproval: status === 'draft',
  }
}

function parseDraftRequest(body: unknown): { ok: true; value: DraftRequest } | { ok: false; error: string } {
  if (!isRecord(body)) return { ok: false, error: 'Draft body must be a JSON object.' }
  if (typeof body.topic !== 'string' || body.topic.trim() === '') {
    return { ok: false, error: 'Topic is required.' }
  }
  if (typeof body.createdBy !== 'string' || body.createdBy.trim() === '') {
    return { ok: false, error: 'createdBy is required.' }
  }
  const audience = typeof body.audience === 'string' ? body.audience.trim() : ''
  const controlCodes: string[] = []
  if (body.controlCodes !== undefined) {
    if (!Array.isArray(body.controlCodes)) return { ok: false, error: 'controlCodes must be an array.' }
    for (const entry of body.controlCodes) {
      if (typeof entry !== 'string' || !CONTROL_CODE.test(entry)) {
        return { ok: false, error: 'Each control code must look like CTL-001.' }
      }
      if (!controlCodes.includes(entry)) controlCodes.push(entry)
    }
  }
  return {
    ok: true,
    value: {
      topic: body.topic.trim(),
      audience,
      createdBy: body.createdBy.trim(),
      controlCodes,
    },
  }
}

function controlExists(db: DatabaseSync, code: string): boolean {
  return Boolean(db.prepare('SELECT 1 AS ok FROM controls WHERE code = ?').get(code))
}

async function withDatabaseAsync<T>(work: (db: DatabaseSync) => Promise<T>): Promise<T> {
  const path = databasePath()
  if (!existsSync(path)) {
    throw new CatalogMissingError('Catalog file is missing. Run npm run db:seed.')
  }
  const db = new DatabaseSync(path)
  db.exec('PRAGMA foreign_keys = ON;')
  try {
    return await work(db)
  } finally {
    db.close()
  }
}

function text(row: Row, key: string): string {
  const value = row[key]
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`Expected text for ${key}.`)
  return value
}

function optionalText(row: Row, key: string): string {
  const value = row[key]
  if (value === null || value === undefined) return ''
  if (typeof value !== 'string') throw new Error(`Expected text for ${key}.`)
  return value
}

function integer(row: Row, key: string): number {
  const value = row[key]
  if (typeof value === 'bigint') return Number(value)
  if (typeof value !== 'number' || !Number.isInteger(value)) throw new Error(`Expected integer for ${key}.`)
  return value
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
