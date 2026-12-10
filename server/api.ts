import { existsSync } from 'node:fs'
import { DatabaseSync, type SQLOutputValue } from 'node:sqlite'
import { join } from 'node:path'
import {
  isControlStatus,
  isFrameworkId,
  type CatalogStats,
  type CisCatalog,
  type ControlListResult,
  type CsfCatalog,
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

const LIBRARY_SQL = `
  SELECT
    c.code AS code,
    c.title AS title,
    c.summary AS summary,
    c.owner AS owner,
    c.status AS status,
    c.review_due AS reviewDue,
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

export function databasePath(): string {
  return process.env.GRC_DB ?? join(process.cwd(), 'data', 'grc-atlas.sqlite')
}

export function listControls(framework: string | null): ApiResult<ControlListResult> {
  const selected = framework ?? 'csf'
  if (!isFrameworkId(selected)) {
    return fail(400, 'Framework must be csf or cis.')
  }
  return withDatabase((db) => {
    const controls = assembleControls(db.prepare(LIBRARY_SQL).all())
    return ok({ framework: selected, stats: readStats(db), controls })
  })
}

const CONTROL_SQL = `
  SELECT
    c.code AS code,
    c.title AS title,
    c.summary AS summary,
    c.owner AS owner,
    c.status AS status,
    c.review_due AS reviewDue,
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

export function getControl(code: string): ApiResult<LibraryControl> {
  if (!/^[A-Z]+-\d+$/.test(code)) return fail(400, 'Control code is not valid.')
  return withDatabase((db) => {
    const controls = assembleControls(db.prepare(CONTROL_SQL).all(code))
    const control = controls[0]
    if (!control) return fail(404, `No control named ${code}.`)
    return ok(control)
  })
}

export function catalogStats(): ApiResult<CatalogStats> {
  return withDatabase((db) => ok(readStats(db)))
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

function assembleControls(rows: Row[]): LibraryControl[] {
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
        mappings: [],
      }
      index.set(code, control)
      controls.push(control)
    }
    control.mappings.push(mappingFrom(row))
  }
  return controls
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

function readStats(db: DatabaseSync): CatalogStats {
  const row = db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM csf_functions) AS csfFunctions,
         (SELECT COUNT(*) FROM csf_categories) AS csfCategories,
         (SELECT COUNT(*) FROM csf_subcategories) AS csfSubcategories,
         (SELECT COUNT(*) FROM cis_controls) AS cisControls,
         (SELECT COUNT(*) FROM cis_safeguards) AS cisSafeguards,
         (SELECT COUNT(*) FROM controls) AS controls,
         (SELECT COUNT(*) FROM control_mappings) AS mappings`,
    )
    .get()
  if (!row) throw new Error('Catalog stats could not be read.')
  return {
    csfFunctions: integer(row, 'csfFunctions'),
    csfCategories: integer(row, 'csfCategories'),
    csfSubcategories: integer(row, 'csfSubcategories'),
    cisControls: integer(row, 'cisControls'),
    cisSafeguards: integer(row, 'cisSafeguards'),
    controls: integer(row, 'controls'),
    mappings: integer(row, 'mappings'),
  }
}

function withDatabase<T>(read: (db: DatabaseSync) => T): T {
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

function ok<T>(body: T, status = 200): ApiResult<T> {
  return { ok: true, status, body }
}

function fail(status: number, error: string): ApiResult<never> {
  return { ok: false, status, error }
}

function text(row: Row, key: string): string {
  const value = row[key]
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`Expected text for ${key}.`)
  return value
}

function integer(row: Row, key: string): number {
  const value = row[key]
  if (typeof value === 'bigint') return Number(value)
  if (typeof value !== 'number' || !Number.isInteger(value)) throw new Error(`Expected integer for ${key}.`)
  return value
}

export type { FrameworkId }
