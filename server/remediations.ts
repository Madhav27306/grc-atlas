import { DatabaseSync, type SQLOutputValue } from 'node:sqlite'
import {
  isAssessmentResult,
  isOpenRemediationStatus,
  isRemediationSeverity,
  isRemediationStatus,
  isStaleReviewDue,
  type AssessmentResult,
  type ControlStatus,
  type DashboardSummary,
  type RemediationItem,
  type RemediationListResult,
  type RemediationSeverity,
  type RemediationStats,
  type RemediationStatus,
  type RemediationStatusChange,
} from '../shared/models.ts'
import { fail, ok, todayIso, withDatabase, type ApiResult } from './api.ts'

type Row = Record<string, SQLOutputValue>

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const REMEDIATION_CODE = /^REM-\d+$/
const CONTROL_CODE = /^[A-Z]+-\d+$/

export function listRemediations(): ApiResult<RemediationListResult> {
  return withDatabase((db) => {
    const today = todayIso()
    const remediations = loadRemediations(db, today)
    return ok({ stats: buildRemediationStats(remediations), remediations })
  })
}

export function getRemediation(code: string): ApiResult<RemediationItem> {
  if (!REMEDIATION_CODE.test(code)) return fail(400, 'Remediation code is not valid.')
  return withDatabase((db) => {
    const item = loadRemediations(db, todayIso()).find((entry) => entry.code === code)
    if (!item) return fail(404, `No remediation named ${code}.`)
    return ok(item)
  })
}

export function createRemediation(body: unknown): ApiResult<RemediationItem> {
  const parsed = parseRemediationInput(body, { requireCode: true })
  if (!parsed.ok) return fail(400, parsed.error)
  return withDatabase((db) => {
    if (remediationExists(db, parsed.value.code)) {
      return fail(400, `Remediation ${parsed.value.code} already exists.`)
    }
    if (!controlExists(db, parsed.value.controlCode)) {
      return fail(404, `No control named ${parsed.value.controlCode}.`)
    }
    if (parsed.value.assessmentId !== null && !assessmentExists(db, parsed.value.assessmentId, parsed.value.controlCode)) {
      return fail(400, 'Assessment id is missing or does not belong to that control.')
    }
    db.prepare(
      `INSERT INTO remediations
         (code, title, summary, control_code, assessment_id, severity, owner, due_date, status, created_on)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      parsed.value.code,
      parsed.value.title,
      parsed.value.summary,
      parsed.value.controlCode,
      parsed.value.assessmentId,
      parsed.value.severity,
      parsed.value.owner,
      parsed.value.dueDate,
      parsed.value.status,
      parsed.value.createdOn,
    )
    insertHistory(db, {
      remediationCode: parsed.value.code,
      fromStatus: null,
      toStatus: parsed.value.status,
      changedOn: parsed.value.createdOn,
      changedBy: parsed.value.changedBy,
      note: parsed.value.historyNote || 'Remediation opened.',
    })
    const created = loadRemediations(db, todayIso()).find((entry) => entry.code === parsed.value.code)
    if (!created) return fail(500, 'Remediation could not be created.')
    return ok(created, 201)
  })
}

export function updateRemediation(code: string, body: unknown): ApiResult<RemediationItem> {
  if (!REMEDIATION_CODE.test(code)) return fail(400, 'Remediation code is not valid.')
  const parsed = parseRemediationInput({ ...(isRecord(body) ? body : {}), code }, { requireCode: true })
  if (!parsed.ok) return fail(400, parsed.error)
  if (parsed.value.code !== code) return fail(400, 'Remediation code in the body must match the URL.')
  return withDatabase((db) => {
    const existing = db
      .prepare(`SELECT status AS status FROM remediations WHERE code = ?`)
      .get(code) as Row | undefined
    if (!existing) return fail(404, `No remediation named ${code}.`)
    const previousStatus = text(existing, 'status')
    if (!isRemediationStatus(previousStatus)) throw new Error(`Unexpected remediation status ${previousStatus}.`)
    if (!controlExists(db, parsed.value.controlCode)) {
      return fail(404, `No control named ${parsed.value.controlCode}.`)
    }
    if (parsed.value.assessmentId !== null && !assessmentExists(db, parsed.value.assessmentId, parsed.value.controlCode)) {
      return fail(400, 'Assessment id is missing or does not belong to that control.')
    }
    db.prepare(
      `UPDATE remediations
       SET title = ?, summary = ?, control_code = ?, assessment_id = ?, severity = ?, owner = ?, due_date = ?, status = ?
       WHERE code = ?`,
    ).run(
      parsed.value.title,
      parsed.value.summary,
      parsed.value.controlCode,
      parsed.value.assessmentId,
      parsed.value.severity,
      parsed.value.owner,
      parsed.value.dueDate,
      parsed.value.status,
      code,
    )
    if (previousStatus !== parsed.value.status) {
      insertHistory(db, {
        remediationCode: code,
        fromStatus: previousStatus,
        toStatus: parsed.value.status,
        changedOn: parsed.value.changedOn,
        changedBy: parsed.value.changedBy,
        note: parsed.value.historyNote || `Status changed to ${parsed.value.status}.`,
      })
    }
    const updated = loadRemediations(db, todayIso()).find((entry) => entry.code === code)
    if (!updated) return fail(500, 'Remediation could not be updated.')
    return ok(updated)
  })
}

export function changeRemediationStatus(code: string, body: unknown): ApiResult<RemediationItem> {
  if (!REMEDIATION_CODE.test(code)) return fail(400, 'Remediation code is not valid.')
  if (!isRecord(body)) return fail(400, 'Status body must be a JSON object.')
  if (!isRemediationStatus(body.status)) {
    return fail(400, 'Status must be open, in_progress, blocked, resolved, or accepted.')
  }
  if (typeof body.changedBy !== 'string' || body.changedBy.trim() === '') {
    return fail(400, 'changedBy is required.')
  }
  if (typeof body.changedOn !== 'string' || !ISO_DATE.test(body.changedOn)) {
    return fail(400, 'changedOn must be YYYY-MM-DD.')
  }
  const nextStatus = body.status
  const changedBy = body.changedBy.trim()
  const changedOn = body.changedOn
  const note = typeof body.note === 'string' ? body.note.trim() : ''
  return withDatabase((db) => {
    const existing = db
      .prepare(`SELECT status AS status FROM remediations WHERE code = ?`)
      .get(code) as Row | undefined
    if (!existing) return fail(404, `No remediation named ${code}.`)
    const previousStatus = text(existing, 'status')
    if (!isRemediationStatus(previousStatus)) throw new Error(`Unexpected remediation status ${previousStatus}.`)
    if (previousStatus === nextStatus) {
      return fail(400, 'Status is already set to that value.')
    }
    db.prepare(`UPDATE remediations SET status = ? WHERE code = ?`).run(nextStatus, code)
    insertHistory(db, {
      remediationCode: code,
      fromStatus: previousStatus,
      toStatus: nextStatus,
      changedOn,
      changedBy,
      note: note || `Status changed to ${nextStatus}.`,
    })
    const updated = loadRemediations(db, todayIso()).find((entry) => entry.code === code)
    if (!updated) return fail(500, 'Remediation could not be updated.')
    return ok(updated)
  })
}

export function deleteRemediation(code: string): ApiResult<{ code: string }> {
  if (!REMEDIATION_CODE.test(code)) return fail(400, 'Remediation code is not valid.')
  return withDatabase((db) => {
    if (!remediationExists(db, code)) return fail(404, `No remediation named ${code}.`)
    db.prepare('DELETE FROM remediations WHERE code = ?').run(code)
    return ok({ code })
  })
}

export function getDashboard(): ApiResult<DashboardSummary> {
  return withDatabase((db) => {
    const today = todayIso()
    const controlRows = db.prepare(`SELECT status AS status, review_due AS reviewDue FROM controls`).all() as Row[]
    const controlsByStatus: Record<ControlStatus, number> = {
      not_started: 0,
      in_progress: 0,
      implemented: 0,
      needs_review: 0,
    }
    let staleControls = 0
    for (const row of controlRows) {
      const status = text(row, 'status') as ControlStatus
      if (!(status in controlsByStatus)) throw new Error(`Unexpected control status ${status}.`)
      controlsByStatus[status] += 1
      if (isStaleReviewDue(text(row, 'reviewDue'), today)) staleControls += 1
    }

    const remediations = loadRemediations(db, today)
    const remediationStats = buildRemediationStats(remediations)

    const vendorRows = db
      .prepare(
        `SELECT
           v.code AS code,
           (
             SELECT r.tier FROM vendor_reviews AS r
             WHERE r.vendor_code = v.code
             ORDER BY r.reviewed_on DESC, r.id DESC
             LIMIT 1
           ) AS latestTier
         FROM vendors AS v`,
      )
      .all() as Row[]
    const vendorsByTier = { low: 0, medium: 0, high: 0, unreviewed: 0 }
    for (const row of vendorRows) {
      const tier = optionalText(row, 'latestTier')
      if (tier === '') vendorsByTier.unreviewed += 1
      else if (tier === 'low' || tier === 'medium' || tier === 'high') vendorsByTier[tier] += 1
      else throw new Error(`Unexpected vendor tier ${tier}.`)
    }

    return ok({
      generatedOn: today,
      controlsByStatus,
      staleControls,
      remediations: {
        total: remediationStats.total,
        open: remediationStats.open,
        overdue: remediationStats.overdue,
        resolved: remediationStats.resolved,
        accepted: remediationStats.accepted,
      },
      vendorsByTier,
    })
  })
}

function loadRemediations(db: DatabaseSync, today: string): RemediationItem[] {
  const rows = db
    .prepare(
      `SELECT
         r.code AS code,
         r.title AS title,
         r.summary AS summary,
         r.control_code AS controlCode,
         c.title AS controlTitle,
         r.assessment_id AS assessmentId,
         a.result AS assessmentResult,
         a.assessed_on AS assessmentDate,
         r.severity AS severity,
         r.owner AS owner,
         r.due_date AS dueDate,
         r.status AS status,
         r.created_on AS createdOn
       FROM remediations AS r
       JOIN controls AS c ON c.code = r.control_code
       LEFT JOIN assessments AS a ON a.id = r.assessment_id
       ORDER BY
         CASE r.status
           WHEN 'open' THEN 0
           WHEN 'in_progress' THEN 1
           WHEN 'blocked' THEN 2
           WHEN 'resolved' THEN 3
           ELSE 4
         END,
         r.due_date,
         r.code`,
    )
    .all()
  return rows.map((row) => {
    const item = remediationFrom(row as Row, today)
    item.history = listHistory(db, item.code)
    return item
  })
}

function listHistory(db: DatabaseSync, code: string): RemediationStatusChange[] {
  const rows = db
    .prepare(
      `SELECT
         id,
         remediation_code AS remediationCode,
         from_status AS fromStatus,
         to_status AS toStatus,
         changed_on AS changedOn,
         changed_by AS changedBy,
         note
       FROM remediation_status_history
       WHERE remediation_code = ?
       ORDER BY changed_on ASC, id ASC`,
    )
    .all(code)
  return rows.map((row) => historyFrom(row as Row))
}

function buildRemediationStats(remediations: RemediationItem[]): RemediationStats {
  const bySeverity: Record<RemediationSeverity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
  }
  let open = 0
  let overdue = 0
  let resolved = 0
  let accepted = 0
  for (const item of remediations) {
    bySeverity[item.severity] += 1
    if (isOpenRemediationStatus(item.status)) open += 1
    if (item.overdue) overdue += 1
    if (item.status === 'resolved') resolved += 1
    if (item.status === 'accepted') accepted += 1
  }
  return {
    total: remediations.length,
    open,
    overdue,
    resolved,
    accepted,
    bySeverity,
  }
}

function remediationFrom(row: Row, today: string): RemediationItem {
  const severity = text(row, 'severity')
  const status = text(row, 'status')
  if (!isRemediationSeverity(severity)) throw new Error(`Unexpected severity ${severity}.`)
  if (!isRemediationStatus(status)) throw new Error(`Unexpected remediation status ${status}.`)
  const dueDate = text(row, 'dueDate')
  const assessmentIdRaw = row.assessmentId
  const assessmentId =
    assessmentIdRaw === null || assessmentIdRaw === undefined ? null : integer(row, 'assessmentId')
  const assessmentResultRaw = optionalText(row, 'assessmentResult')
  let assessmentResult: AssessmentResult | null = null
  if (assessmentResultRaw !== '') {
    if (!isAssessmentResult(assessmentResultRaw)) throw new Error(`Unexpected assessment result ${assessmentResultRaw}.`)
    assessmentResult = assessmentResultRaw
  }
  const assessmentDate = optionalText(row, 'assessmentDate')
  return {
    code: text(row, 'code'),
    title: text(row, 'title'),
    summary: text(row, 'summary'),
    controlCode: text(row, 'controlCode'),
    controlTitle: text(row, 'controlTitle'),
    assessmentId,
    assessmentResult,
    assessmentDate: assessmentDate === '' ? null : assessmentDate,
    severity,
    owner: text(row, 'owner'),
    dueDate,
    status,
    createdOn: text(row, 'createdOn'),
    overdue: isOpenRemediationStatus(status) && isStaleReviewDue(dueDate, today),
    history: [],
  }
}

function historyFrom(row: Row): RemediationStatusChange {
  const fromRaw = optionalText(row, 'fromStatus')
  let fromStatus: RemediationStatus | null = null
  if (fromRaw !== '') {
    if (!isRemediationStatus(fromRaw)) throw new Error(`Unexpected history from_status ${fromRaw}.`)
    fromStatus = fromRaw
  }
  const toStatus = text(row, 'toStatus')
  if (!isRemediationStatus(toStatus)) throw new Error(`Unexpected history to_status ${toStatus}.`)
  return {
    id: integer(row, 'id'),
    remediationCode: text(row, 'remediationCode'),
    fromStatus,
    toStatus,
    changedOn: text(row, 'changedOn'),
    changedBy: text(row, 'changedBy'),
    note: optionalText(row, 'note'),
  }
}

function insertHistory(
  db: DatabaseSync,
  entry: {
    remediationCode: string
    fromStatus: RemediationStatus | null
    toStatus: RemediationStatus
    changedOn: string
    changedBy: string
    note: string
  },
): void {
  db.prepare(
    `INSERT INTO remediation_status_history
       (remediation_code, from_status, to_status, changed_on, changed_by, note)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(entry.remediationCode, entry.fromStatus, entry.toStatus, entry.changedOn, entry.changedBy, entry.note)
}

function parseRemediationInput(
  body: unknown,
  options: { requireCode: boolean },
):
  | {
      ok: true
      value: {
        code: string
        title: string
        summary: string
        controlCode: string
        assessmentId: number | null
        severity: RemediationSeverity
        owner: string
        dueDate: string
        status: RemediationStatus
        createdOn: string
        changedBy: string
        changedOn: string
        historyNote: string
      }
    }
  | { ok: false; error: string } {
  if (!isRecord(body)) return { ok: false, error: 'Remediation body must be a JSON object.' }
  if (typeof body.code !== 'string' || !REMEDIATION_CODE.test(body.code)) {
    return { ok: false, error: 'Remediation code must look like REM-001.' }
  }
  if (typeof body.title !== 'string' || body.title.trim() === '') return { ok: false, error: 'Title is required.' }
  if (typeof body.summary !== 'string' || body.summary.trim() === '') return { ok: false, error: 'Summary is required.' }
  if (typeof body.controlCode !== 'string' || !CONTROL_CODE.test(body.controlCode)) {
    return { ok: false, error: 'Control code is not valid.' }
  }
  let assessmentId: number | null = null
  if (body.assessmentId !== null && body.assessmentId !== undefined) {
    if (typeof body.assessmentId !== 'number' || !Number.isInteger(body.assessmentId) || body.assessmentId < 1) {
      return { ok: false, error: 'Assessment id must be a positive integer or null.' }
    }
    assessmentId = body.assessmentId
  }
  if (!isRemediationSeverity(body.severity)) {
    return { ok: false, error: 'Severity must be critical, high, medium, or low.' }
  }
  if (typeof body.owner !== 'string' || body.owner.trim() === '') return { ok: false, error: 'Owner is required.' }
  if (typeof body.dueDate !== 'string' || !ISO_DATE.test(body.dueDate)) {
    return { ok: false, error: 'Due date must be YYYY-MM-DD.' }
  }
  if (!isRemediationStatus(body.status)) {
    return { ok: false, error: 'Status must be open, in_progress, blocked, resolved, or accepted.' }
  }
  const createdOn =
    typeof body.createdOn === 'string' && ISO_DATE.test(body.createdOn) ? body.createdOn : todayIso()
  const changedBy =
    typeof body.changedBy === 'string' && body.changedBy.trim() !== '' ? body.changedBy.trim() : 'GRC Atlas'
  const changedOn =
    typeof body.changedOn === 'string' && ISO_DATE.test(body.changedOn) ? body.changedOn : todayIso()
  const historyNote = typeof body.historyNote === 'string' ? body.historyNote.trim() : ''
  void options
  return {
    ok: true,
    value: {
      code: body.code,
      title: body.title.trim(),
      summary: body.summary.trim(),
      controlCode: body.controlCode,
      assessmentId,
      severity: body.severity,
      owner: body.owner.trim(),
      dueDate: body.dueDate,
      status: body.status,
      createdOn,
      changedBy,
      changedOn,
      historyNote,
    },
  }
}

function remediationExists(db: DatabaseSync, code: string): boolean {
  return Boolean(db.prepare('SELECT 1 AS ok FROM remediations WHERE code = ?').get(code))
}

function controlExists(db: DatabaseSync, code: string): boolean {
  return Boolean(db.prepare('SELECT 1 AS ok FROM controls WHERE code = ?').get(code))
}

function assessmentExists(db: DatabaseSync, id: number, controlCode: string): boolean {
  return Boolean(
    db.prepare('SELECT 1 AS ok FROM assessments WHERE id = ? AND control_code = ?').get(id, controlCode),
  )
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
