import { existsSync } from 'node:fs'
import { DatabaseSync, type SQLOutputValue } from 'node:sqlite'
import { join } from 'node:path'
import {
  isAssessmentResult,
  isControlStatus,
  isEvidenceType,
  isFrameworkId,
  isStaleReviewDue,
  localTodayIso,
  type Assessment,
  type AssessmentResult,
  type CatalogStats,
  type CisCatalog,
  type ControlDetail,
  type ControlListResult,
  type CsfCatalog,
  type Evidence,
  type EvidenceType,
  type FrameworkId,
  type LibraryControl,
  type MappingRef,
} from '../shared/models.ts'

export class CatalogMissingError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CatalogMissingError'
  }
}

export type ApiResult<T> = { ok: true; status: number; body: T } | { ok: false; status: number; error: string }

type Row = Record<string, SQLOutputValue>

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const CONTROL_CODE = /^[A-Z]+-\d+$/

const LIBRARY_SQL = `
  SELECT
    c.code AS code,
    c.title AS title,
    c.summary AS summary,
    c.owner AS owner,
    c.status AS status,
    c.review_due AS reviewDue,
    (SELECT COUNT(*) FROM assessments AS a WHERE a.control_code = c.code) AS assessmentCount,
    (SELECT COUNT(*) FROM evidence AS e WHERE e.control_code = c.code) AS evidenceCount,
    m.note AS note,
    s.code AS csfCode,
    s.title AS csfTitle,
    cat.code AS categoryCode,
    cat.name AS categoryName,
    fn.code AS functionCode,
    fn.name AS functionName,
    sg.code AS cisCode,
    sg.title AS cisTitle,
    cc.number AS cisControlNumber,
    cc.title AS cisControlTitle
  FROM controls AS c
  JOIN control_mappings AS m ON m.control_code = c.code
  JOIN csf_subcategories AS s ON s.code = m.csf_subcategory_code
  JOIN csf_categories AS cat ON cat.code = s.category_code
  JOIN csf_functions AS fn ON fn.code = cat.function_code
  JOIN cis_safeguards AS sg ON sg.code = m.cis_safeguard_code
  JOIN cis_controls AS cc ON cc.number = sg.control_number
  ORDER BY c.code, m.id
`

const CONTROL_SQL = `
  SELECT
    c.code AS code,
    c.title AS title,
    c.summary AS summary,
    c.owner AS owner,
    c.status AS status,
    c.review_due AS reviewDue,
    (SELECT COUNT(*) FROM assessments AS a WHERE a.control_code = c.code) AS assessmentCount,
    (SELECT COUNT(*) FROM evidence AS e WHERE e.control_code = c.code) AS evidenceCount,
    m.note AS note,
    s.code AS csfCode,
    s.title AS csfTitle,
    cat.code AS categoryCode,
    cat.name AS categoryName,
    fn.code AS functionCode,
    fn.name AS functionName,
    sg.code AS cisCode,
    sg.title AS cisTitle,
    cc.number AS cisControlNumber,
    cc.title AS cisControlTitle
  FROM controls AS c
  JOIN control_mappings AS m ON m.control_code = c.code
  JOIN csf_subcategories AS s ON s.code = m.csf_subcategory_code
  JOIN csf_categories AS cat ON cat.code = s.category_code
  JOIN csf_functions AS fn ON fn.code = cat.function_code
  JOIN cis_safeguards AS sg ON sg.code = m.cis_safeguard_code
  JOIN cis_controls AS cc ON cc.number = sg.control_number
  WHERE c.code = ?
  ORDER BY m.id
`

export function databasePath(): string {
  return process.env.GRC_DB ?? join(process.cwd(), 'data', 'grc-atlas.sqlite')
}

export function todayIso(): string {
  return process.env.GRC_TODAY ?? localTodayIso()
}

export function listControls(framework: string | null): ApiResult<ControlListResult> {
  const selected = framework ?? 'csf'
  if (!isFrameworkId(selected)) {
    return fail(400, 'Framework must be csf or cis.')
  }
  return withDatabase((db) => {
    const today = todayIso()
    const controls = assembleControls(db.prepare(LIBRARY_SQL).all(), today)
    return ok({ framework: selected, stats: readStats(db, today), controls })
  })
}

export function getControl(code: string): ApiResult<ControlDetail> {
  if (!CONTROL_CODE.test(code)) return fail(400, 'Control code is not valid.')
  return withDatabase((db) => {
    const today = todayIso()
    const controls = assembleControls(db.prepare(CONTROL_SQL).all(code), today)
    const control = controls[0]
    if (!control) return fail(404, `No control named ${code}.`)
    return ok({
      ...control,
      assessments: listAssessmentsFor(db, code),
      evidence: listEvidenceFor(db, code),
    })
  })
}

export function catalogStats(): ApiResult<CatalogStats> {
  return withDatabase((db) => ok(readStats(db, todayIso())))
}

export function csfCatalog(): ApiResult<CsfCatalog> {
  return withDatabase((db) => {
    const rows = db
      .prepare(
        `SELECT
           fn.code AS functionCode,
           fn.name AS functionName,
           fn.summary AS functionSummary,
           cat.code AS categoryCode,
           cat.name AS categoryName,
           cat.summary AS categorySummary,
           sub.code AS subcategoryCode,
           sub.title AS subcategoryTitle
         FROM csf_functions AS fn
         JOIN csf_categories AS cat ON cat.function_code = fn.code
         JOIN csf_subcategories AS sub ON sub.category_code = cat.code
         ORDER BY fn.sort_order, cat.sort_order, sub.sort_order`,
      )
      .all()
    return ok({ functions: assembleCsf(rows) })
  })
}

export function cisCatalog(): ApiResult<CisCatalog> {
  return withDatabase((db) => {
    const rows = db
      .prepare(
        `SELECT
           cc.number AS controlNumber,
           cc.title AS controlTitle,
           cc.summary AS controlSummary,
           sg.code AS safeguardCode,
           sg.title AS safeguardTitle,
           sg.summary AS safeguardSummary
         FROM cis_controls AS cc
         JOIN cis_safeguards AS sg ON sg.control_number = cc.number
         ORDER BY cc.number, sg.sort_order`,
      )
      .all()
    return ok({ controls: assembleCis(rows) })
  })
}

export function createAssessment(controlCode: string, body: unknown): ApiResult<Assessment> {
  if (!CONTROL_CODE.test(controlCode)) return fail(400, 'Control code is not valid.')
  const parsed = parseAssessmentInput(body)
  if (!parsed.ok) return fail(400, parsed.error)
  return withDatabase((db) => {
    if (!controlExists(db, controlCode)) return fail(404, `No control named ${controlCode}.`)
    const result = db
      .prepare(
        `INSERT INTO assessments (control_code, result, assessor, assessed_on)
         VALUES (?, ?, ?, ?)
         RETURNING id, control_code AS controlCode, result, assessor, assessed_on AS assessedOn`,
      )
      .get(controlCode, parsed.value.result, parsed.value.assessor, parsed.value.assessedOn)
    if (!result) return fail(500, 'Assessment could not be created.')
    return ok(assessmentFrom(result as Row), 201)
  })
}

export function updateAssessment(id: number, body: unknown): ApiResult<Assessment> {
  if (!Number.isInteger(id) || id < 1) return fail(400, 'Assessment id is not valid.')
  const parsed = parseAssessmentInput(body)
  if (!parsed.ok) return fail(400, parsed.error)
  return withDatabase((db) => {
    const result = db
      .prepare(
        `UPDATE assessments
         SET result = ?, assessor = ?, assessed_on = ?
         WHERE id = ?
         RETURNING id, control_code AS controlCode, result, assessor, assessed_on AS assessedOn`,
      )
      .get(parsed.value.result, parsed.value.assessor, parsed.value.assessedOn, id)
    if (!result) return fail(404, `No assessment with id ${id}.`)
    return ok(assessmentFrom(result as Row))
  })
}

export function deleteAssessment(id: number): ApiResult<{ id: number }> {
  if (!Number.isInteger(id) || id < 1) return fail(400, 'Assessment id is not valid.')
  return withDatabase((db) => {
    const existing = db.prepare('SELECT id FROM assessments WHERE id = ?').get(id)
    if (!existing) return fail(404, `No assessment with id ${id}.`)
    db.prepare('DELETE FROM assessments WHERE id = ?').run(id)
    return ok({ id })
  })
}

export function createEvidence(controlCode: string, body: unknown): ApiResult<Evidence> {
  if (!CONTROL_CODE.test(controlCode)) return fail(400, 'Control code is not valid.')
  const parsed = parseEvidenceInput(body)
  if (!parsed.ok) return fail(400, parsed.error)
  return withDatabase((db) => {
    if (!controlExists(db, controlCode)) return fail(404, `No control named ${controlCode}.`)
    const result = db
      .prepare(
        `INSERT INTO evidence (control_code, label, type, reference, collected_on)
         VALUES (?, ?, ?, ?, ?)
         RETURNING id, control_code AS controlCode, label, type, reference, collected_on AS collectedOn`,
      )
      .get(
        controlCode,
        parsed.value.label,
        parsed.value.type,
        parsed.value.reference,
        parsed.value.collectedOn,
      )
    if (!result) return fail(500, 'Evidence could not be created.')
    return ok(evidenceFrom(result as Row), 201)
  })
}

export function updateEvidence(id: number, body: unknown): ApiResult<Evidence> {
  if (!Number.isInteger(id) || id < 1) return fail(400, 'Evidence id is not valid.')
  const parsed = parseEvidenceInput(body)
  if (!parsed.ok) return fail(400, parsed.error)
  return withDatabase((db) => {
    const result = db
      .prepare(
        `UPDATE evidence
         SET label = ?, type = ?, reference = ?, collected_on = ?
         WHERE id = ?
         RETURNING id, control_code AS controlCode, label, type, reference, collected_on AS collectedOn`,
      )
      .get(parsed.value.label, parsed.value.type, parsed.value.reference, parsed.value.collectedOn, id)
    if (!result) return fail(404, `No evidence with id ${id}.`)
    return ok(evidenceFrom(result as Row))
  })
}

export function deleteEvidence(id: number): ApiResult<{ id: number }> {
  if (!Number.isInteger(id) || id < 1) return fail(400, 'Evidence id is not valid.')
  return withDatabase((db) => {
    const existing = db.prepare('SELECT id FROM evidence WHERE id = ?').get(id)
    if (!existing) return fail(404, `No evidence with id ${id}.`)
    db.prepare('DELETE FROM evidence WHERE id = ?').run(id)
    return ok({ id })
  })
}

export function exportAuditCsv(): ApiResult<string> {
  return withDatabase((db) => {
    const today = todayIso()
    const rows = db
      .prepare(
        `SELECT
           c.code AS controlCode,
           c.title AS controlTitle,
           c.owner AS owner,
           c.status AS status,
           c.review_due AS reviewDue,
           (
             SELECT a.result
             FROM assessments AS a
             WHERE a.control_code = c.code
             ORDER BY a.assessed_on DESC, a.id DESC
             LIMIT 1
           ) AS latestResult,
           (
             SELECT a.assessor
             FROM assessments AS a
             WHERE a.control_code = c.code
             ORDER BY a.assessed_on DESC, a.id DESC
             LIMIT 1
           ) AS latestAssessor,
           (
             SELECT a.assessed_on
             FROM assessments AS a
             WHERE a.control_code = c.code
             ORDER BY a.assessed_on DESC, a.id DESC
             LIMIT 1
           ) AS latestAssessedOn,
           e.id AS evidenceId,
           e.label AS evidenceLabel,
           e.type AS evidenceType,
           e.reference AS evidenceReference,
           e.collected_on AS evidenceCollectedOn
         FROM controls AS c
         LEFT JOIN evidence AS e ON e.control_code = c.code
         ORDER BY c.code, e.id`,
      )
      .all()

    const header = [
      'control_code',
      'control_title',
      'owner',
      'status',
      'review_due',
      'stale',
      'latest_assessment_result',
      'latest_assessor',
      'latest_assessed_on',
      'evidence_id',
      'evidence_label',
      'evidence_type',
      'evidence_reference',
      'evidence_collected_on',
    ]

    const lines = [header.join(',')]
    for (const row of rows) {
      const reviewDue = text(row as Row, 'reviewDue')
      lines.push(
        [
          csvCell(text(row as Row, 'controlCode')),
          csvCell(text(row as Row, 'controlTitle')),
          csvCell(text(row as Row, 'owner')),
          csvCell(text(row as Row, 'status')),
          csvCell(reviewDue),
          csvCell(isStaleReviewDue(reviewDue, today) ? 'yes' : 'no'),
          csvCell(optionalText(row as Row, 'latestResult')),
          csvCell(optionalText(row as Row, 'latestAssessor')),
          csvCell(optionalText(row as Row, 'latestAssessedOn')),
          csvCell(optionalInteger(row as Row, 'evidenceId')),
          csvCell(optionalText(row as Row, 'evidenceLabel')),
          csvCell(optionalText(row as Row, 'evidenceType')),
          csvCell(optionalText(row as Row, 'evidenceReference')),
          csvCell(optionalText(row as Row, 'evidenceCollectedOn')),
        ].join(','),
      )
    }
    return ok(`${lines.join('\n')}\n`)
  })
}

function assembleControls(rows: Row[], today: string): LibraryControl[] {
  const controls: LibraryControl[] = []
  const index = new Map<string, LibraryControl>()
  for (const row of rows) {
    const code = text(row, 'code')
    let control = index.get(code)
    if (!control) {
      const status = text(row, 'status')
      const reviewDue = text(row, 'reviewDue')
      if (!isControlStatus(status)) throw new Error(`Unexpected control status ${status}.`)
      if (!ISO_DATE.test(reviewDue)) throw new Error(`Unexpected review date ${reviewDue}.`)
      control = {
        code,
        title: text(row, 'title'),
        summary: text(row, 'summary'),
        owner: text(row, 'owner'),
        status,
        reviewDue,
        stale: isStaleReviewDue(reviewDue, today),
        assessmentCount: integer(row, 'assessmentCount'),
        evidenceCount: integer(row, 'evidenceCount'),
        mappings: [],
      }
      index.set(code, control)
      controls.push(control)
    }
    control.mappings.push(mappingFrom(row))
  }
  return controls
}

function listAssessmentsFor(db: DatabaseSync, controlCode: string): Assessment[] {
  const rows = db
    .prepare(
      `SELECT id, control_code AS controlCode, result, assessor, assessed_on AS assessedOn
       FROM assessments
       WHERE control_code = ?
       ORDER BY assessed_on DESC, id DESC`,
    )
    .all(controlCode)
  return rows.map((row) => assessmentFrom(row as Row))
}

function listEvidenceFor(db: DatabaseSync, controlCode: string): Evidence[] {
  const rows = db
    .prepare(
      `SELECT id, control_code AS controlCode, label, type, reference, collected_on AS collectedOn
       FROM evidence
       WHERE control_code = ?
       ORDER BY collected_on DESC, id DESC`,
    )
    .all(controlCode)
  return rows.map((row) => evidenceFrom(row as Row))
}

function assessmentFrom(row: Row): Assessment {
  const result = text(row, 'result')
  if (!isAssessmentResult(result)) throw new Error(`Unexpected assessment result ${result}.`)
  return {
    id: integer(row, 'id'),
    controlCode: text(row, 'controlCode'),
    result,
    assessor: text(row, 'assessor'),
    assessedOn: text(row, 'assessedOn'),
  }
}

function evidenceFrom(row: Row): Evidence {
  const type = text(row, 'type')
  if (!isEvidenceType(type)) throw new Error(`Unexpected evidence type ${type}.`)
  return {
    id: integer(row, 'id'),
    controlCode: text(row, 'controlCode'),
    label: text(row, 'label'),
    type,
    reference: text(row, 'reference'),
    collectedOn: text(row, 'collectedOn'),
  }
}

function mappingFrom(row: Row): MappingRef {
  return {
    note: text(row, 'note'),
    csfCode: text(row, 'csfCode'),
    csfTitle: text(row, 'csfTitle'),
    categoryCode: text(row, 'categoryCode'),
    categoryName: text(row, 'categoryName'),
    functionCode: text(row, 'functionCode'),
    functionName: text(row, 'functionName'),
    cisCode: text(row, 'cisCode'),
    cisTitle: text(row, 'cisTitle'),
    cisControlNumber: integer(row, 'cisControlNumber'),
    cisControlTitle: text(row, 'cisControlTitle'),
  }
}

function assembleCsf(rows: Row[]): CsfCatalog['functions'] {
  const functions: CsfCatalog['functions'] = []
  const functionIndex = new Map<string, CsfCatalog['functions'][number]>()
  const categoryIndex = new Map<string, CsfCatalog['functions'][number]['categories'][number]>()
  for (const row of rows) {
    const functionCode = text(row, 'functionCode')
    let fn = functionIndex.get(functionCode)
    if (!fn) {
      fn = {
        code: functionCode,
        name: text(row, 'functionName'),
        summary: text(row, 'functionSummary'),
        categories: [],
      }
      functionIndex.set(functionCode, fn)
      functions.push(fn)
    }
    const categoryCode = text(row, 'categoryCode')
    let category = categoryIndex.get(categoryCode)
    if (!category) {
      category = {
        code: categoryCode,
        name: text(row, 'categoryName'),
        summary: text(row, 'categorySummary'),
        subcategories: [],
      }
      categoryIndex.set(categoryCode, category)
      fn.categories.push(category)
    }
    category.subcategories.push({
      code: text(row, 'subcategoryCode'),
      title: text(row, 'subcategoryTitle'),
    })
  }
  return functions
}

function assembleCis(rows: Row[]): CisCatalog['controls'] {
  const controls: CisCatalog['controls'] = []
  const index = new Map<number, CisCatalog['controls'][number]>()
  for (const row of rows) {
    const number = integer(row, 'controlNumber')
    let control = index.get(number)
    if (!control) {
      control = {
        number,
        title: text(row, 'controlTitle'),
        summary: text(row, 'controlSummary'),
        safeguards: [],
      }
      index.set(number, control)
      controls.push(control)
    }
    control.safeguards.push({
      code: text(row, 'safeguardCode'),
      title: text(row, 'safeguardTitle'),
      summary: text(row, 'safeguardSummary'),
    })
  }
  return controls
}

function readStats(db: DatabaseSync, today: string): CatalogStats {
  const row = db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM csf_functions) AS csfFunctions,
         (SELECT COUNT(*) FROM csf_categories) AS csfCategories,
         (SELECT COUNT(*) FROM csf_subcategories) AS csfSubcategories,
         (SELECT COUNT(*) FROM cis_controls) AS cisControls,
         (SELECT COUNT(*) FROM cis_safeguards) AS cisSafeguards,
         (SELECT COUNT(*) FROM controls) AS controls,
         (SELECT COUNT(*) FROM control_mappings) AS mappings,
         (SELECT COUNT(*) FROM assessments) AS assessments,
         (SELECT COUNT(*) FROM evidence) AS evidence,
         (SELECT COUNT(*) FROM controls WHERE review_due < ?) AS staleControls`,
    )
    .get(today)
  if (!row) throw new Error('Catalog stats could not be read.')
  return {
    csfFunctions: integer(row, 'csfFunctions'),
    csfCategories: integer(row, 'csfCategories'),
    csfSubcategories: integer(row, 'csfSubcategories'),
    cisControls: integer(row, 'cisControls'),
    cisSafeguards: integer(row, 'cisSafeguards'),
    controls: integer(row, 'controls'),
    mappings: integer(row, 'mappings'),
    assessments: integer(row, 'assessments'),
    evidence: integer(row, 'evidence'),
    staleControls: integer(row, 'staleControls'),
  }
}

function parseAssessmentInput(
  body: unknown,
): { ok: true; value: { result: AssessmentResult; assessor: string; assessedOn: string } } | { ok: false; error: string } {
  if (!isRecord(body)) return { ok: false, error: 'Assessment body must be a JSON object.' }
  if (!isAssessmentResult(body.result)) {
    return { ok: false, error: 'Assessment result must be pass, fail, partial, or not_tested.' }
  }
  if (typeof body.assessor !== 'string' || body.assessor.trim() === '') {
    return { ok: false, error: 'Assessor is required.' }
  }
  if (typeof body.assessedOn !== 'string' || !ISO_DATE.test(body.assessedOn)) {
    return { ok: false, error: 'Assessment date must be YYYY-MM-DD.' }
  }
  return {
    ok: true,
    value: {
      result: body.result,
      assessor: body.assessor.trim(),
      assessedOn: body.assessedOn,
    },
  }
}

function parseEvidenceInput(
  body: unknown,
):
  | { ok: true; value: { label: string; type: EvidenceType; reference: string; collectedOn: string } }
  | { ok: false; error: string } {
  if (!isRecord(body)) return { ok: false, error: 'Evidence body must be a JSON object.' }
  if (typeof body.label !== 'string' || body.label.trim() === '') {
    return { ok: false, error: 'Evidence label is required.' }
  }
  if (!isEvidenceType(body.type)) {
    return { ok: false, error: 'Evidence type must be file or link.' }
  }
  if (typeof body.reference !== 'string' || body.reference.trim() === '') {
    return { ok: false, error: 'Evidence reference is required.' }
  }
  if (typeof body.collectedOn !== 'string' || !ISO_DATE.test(body.collectedOn)) {
    return { ok: false, error: 'Collection date must be YYYY-MM-DD.' }
  }
  return {
    ok: true,
    value: {
      label: body.label.trim(),
      type: body.type,
      reference: body.reference.trim(),
      collectedOn: body.collectedOn,
    },
  }
}

function controlExists(db: DatabaseSync, code: string): boolean {
  return Boolean(db.prepare('SELECT 1 AS ok FROM controls WHERE code = ?').get(code))
}

function csvCell(value: string | number): string {
  const textValue = String(value)
  if (/[",\n\r]/.test(textValue)) {
    return `"${textValue.replaceAll('"', '""')}"`
  }
  return textValue
}

export function withDatabase<T>(read: (db: DatabaseSync) => T): T {
  const path = databasePath()
  if (!existsSync(path)) {
    throw new CatalogMissingError('Catalog file is missing. Run npm run db:seed.')
  }
  const db = new DatabaseSync(path)
  db.exec('PRAGMA foreign_keys = ON;')
  try {
    return read(db)
  } finally {
    db.close()
  }
}

export function ok<T>(body: T, status = 200): ApiResult<T> {
  return { ok: true, status, body }
}

export function fail(status: number, error: string): ApiResult<never> {
  return { ok: false, status, error }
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

function optionalInteger(row: Row, key: string): string {
  const value = row[key]
  if (value === null || value === undefined) return ''
  if (typeof value === 'bigint') return String(Number(value))
  if (typeof value === 'number' && Number.isInteger(value)) return String(value)
  throw new Error(`Expected integer for ${key}.`)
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

export type { FrameworkId }
