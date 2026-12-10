import {
  isAssessmentResult,
  isControlStatus,
  isEvidenceType,
  isFrameworkId,
  type Assessment,
  type CatalogStats,
  type CisCatalog,
  type ControlDetail,
  type ControlListResult,
  type CsfCatalog,
  type Evidence,
  type FrameworkId,
  type LibraryControl,
  type MappingRef,
} from '../../shared/models.ts'
import { requestJson, withParser, type ClientResult } from './client.ts'

export function loadControls(framework: FrameworkId, signal?: AbortSignal): Promise<ClientResult<ControlListResult>> {
  return requestJson(`/api/controls?framework=${framework}`, { signal }).then((result) =>
    withParser(result, parseControlList),
  )
}

export function loadControl(code: string, signal?: AbortSignal): Promise<ClientResult<ControlDetail>> {
  return requestJson(`/api/controls/${encodeURIComponent(code)}`, { signal }).then((result) =>
    withParser(result, parseControlDetail),
  )
}

export function loadCsfCatalog(signal?: AbortSignal): Promise<ClientResult<CsfCatalog>> {
  return requestJson('/api/catalog/csf', { signal }).then((result) => withParser(result, parseCsfCatalog))
}

export function loadCisCatalog(signal?: AbortSignal): Promise<ClientResult<CisCatalog>> {
  return requestJson('/api/catalog/cis', { signal }).then((result) => withParser(result, parseCisCatalog))
}

export function createAssessment(
  controlCode: string,
  body: { result: string; assessor: string; assessedOn: string },
): Promise<ClientResult<Assessment>> {
  return requestJson(`/api/controls/${encodeURIComponent(controlCode)}/assessments`, {
    method: 'POST',
    body,
  }).then((result) => withParser(result, parseAssessment))
}

export function updateAssessment(
  id: number,
  body: { result: string; assessor: string; assessedOn: string },
): Promise<ClientResult<Assessment>> {
  return requestJson(`/api/assessments/${id}`, { method: 'PUT', body }).then((result) =>
    withParser(result, parseAssessment),
  )
}

export function deleteAssessment(id: number): Promise<ClientResult<{ id: number }>> {
  return requestJson(`/api/assessments/${id}`, { method: 'DELETE' }).then((result) =>
    withParser(result, parseIdPayload),
  )
}

export function createEvidence(
  controlCode: string,
  body: { label: string; type: string; reference: string; collectedOn: string },
): Promise<ClientResult<Evidence>> {
  return requestJson(`/api/controls/${encodeURIComponent(controlCode)}/evidence`, {
    method: 'POST',
    body,
  }).then((result) => withParser(result, parseEvidence))
}

export function updateEvidence(
  id: number,
  body: { label: string; type: string; reference: string; collectedOn: string },
): Promise<ClientResult<Evidence>> {
  return requestJson(`/api/evidence/${id}`, { method: 'PUT', body }).then((result) =>
    withParser(result, parseEvidence),
  )
}

export function deleteEvidence(id: number): Promise<ClientResult<{ id: number }>> {
  return requestJson(`/api/evidence/${id}`, { method: 'DELETE' }).then((result) =>
    withParser(result, parseIdPayload),
  )
}

function parseControlList(value: unknown): ControlListResult | null {
  if (!isRecord(value) || !isFrameworkId(value.framework) || !Array.isArray(value.controls)) return null
  const stats = parseStats(value.stats)
  if (!stats) return null
  const controls: LibraryControl[] = []
  for (const entry of value.controls) {
    const control = parseControl(entry)
    if (!control) return null
    controls.push(control)
  }
  return { framework: value.framework, stats, controls }
}

function parseControlDetail(value: unknown): ControlDetail | null {
  const control = parseControl(value)
  if (!control || !isRecord(value) || !Array.isArray(value.assessments) || !Array.isArray(value.evidence)) {
    return null
  }
  const assessments: Assessment[] = []
  for (const entry of value.assessments) {
    const assessment = parseAssessment(entry)
    if (!assessment) return null
    assessments.push(assessment)
  }
  const evidence: Evidence[] = []
  for (const entry of value.evidence) {
    const item = parseEvidence(entry)
    if (!item) return null
    evidence.push(item)
  }
  return { ...control, assessments, evidence }
}

function parseControl(value: unknown): LibraryControl | null {
  if (!isRecord(value) || !Array.isArray(value.mappings)) return null
  if (!isControlStatus(value.status)) return null
  if (!isCode(value.code) || !isText(value.title) || !isText(value.summary) || !isText(value.owner)) return null
  if (!isIsoDate(value.reviewDue)) return null
  if (typeof value.stale !== 'boolean') return null
  if (!isNonNegInt(value.assessmentCount) || !isNonNegInt(value.evidenceCount)) return null
  const mappings: MappingRef[] = []
  for (const entry of value.mappings) {
    const mapping = parseMapping(entry)
    if (!mapping) return null
    mappings.push(mapping)
  }
  if (mappings.length === 0) return null
  return {
    code: value.code,
    title: value.title,
    summary: value.summary,
    owner: value.owner,
    status: value.status,
    reviewDue: value.reviewDue,
    stale: value.stale,
    assessmentCount: value.assessmentCount,
    evidenceCount: value.evidenceCount,
    mappings,
  }
}

function parseAssessment(value: unknown): Assessment | null {
  if (!isRecord(value)) return null
  if (!isNonNegInt(value.id) || value.id < 1) return null
  if (!isCode(value.controlCode) || !isAssessmentResult(value.result)) return null
  if (!isText(value.assessor) || !isIsoDate(value.assessedOn)) return null
  return {
    id: value.id,
    controlCode: value.controlCode,
    result: value.result,
    assessor: value.assessor,
    assessedOn: value.assessedOn,
  }
}

function parseEvidence(value: unknown): Evidence | null {
  if (!isRecord(value)) return null
  if (!isNonNegInt(value.id) || value.id < 1) return null
  if (!isCode(value.controlCode) || !isText(value.label) || !isEvidenceType(value.type)) return null
  if (!isText(value.reference) || !isIsoDate(value.collectedOn)) return null
  return {
    id: value.id,
    controlCode: value.controlCode,
    label: value.label,
    type: value.type,
    reference: value.reference,
    collectedOn: value.collectedOn,
  }
}

function parseIdPayload(value: unknown): { id: number } | null {
  if (!isRecord(value) || !isNonNegInt(value.id) || value.id < 1) return null
  return { id: value.id }
}

function parseMapping(value: unknown): MappingRef | null {
  if (!isRecord(value)) return null
  if (!isText(value.note) || !isText(value.csfCode) || !isText(value.csfTitle)) return null
  if (!isText(value.categoryCode) || !isText(value.categoryName)) return null
  if (!isText(value.functionCode) || !isText(value.functionName)) return null
  if (!isText(value.cisCode) || !isText(value.cisTitle) || !isText(value.cisControlTitle)) return null
  if (typeof value.cisControlNumber !== 'number' || !Number.isInteger(value.cisControlNumber)) return null
  return {
    note: value.note,
    csfCode: value.csfCode,
    csfTitle: value.csfTitle,
    categoryCode: value.categoryCode,
    categoryName: value.categoryName,
    functionCode: value.functionCode,
    functionName: value.functionName,
    cisCode: value.cisCode,
    cisTitle: value.cisTitle,
    cisControlNumber: value.cisControlNumber,
    cisControlTitle: value.cisControlTitle,
  }
}

function parseStats(value: unknown): CatalogStats | null {
  if (!isRecord(value)) return null
  const stats = {
    csfFunctions: value.csfFunctions,
    csfCategories: value.csfCategories,
    csfSubcategories: value.csfSubcategories,
    cisControls: value.cisControls,
    cisSafeguards: value.cisSafeguards,
    controls: value.controls,
    mappings: value.mappings,
    assessments: value.assessments,
    evidence: value.evidence,
    staleControls: value.staleControls,
  }
  for (const count of Object.values(stats)) {
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) return null
  }
  return stats as CatalogStats
}

function parseCsfCatalog(value: unknown): CsfCatalog | null {
  if (!isRecord(value) || !Array.isArray(value.functions)) return null
  const functions: CsfCatalog['functions'] = []
  for (const entry of value.functions) {
    if (!isRecord(entry) || !Array.isArray(entry.categories)) return null
    if (!isText(entry.code) || !isText(entry.name) || !isText(entry.summary)) return null
    const categories: CsfCatalog['functions'][number]['categories'] = []
    for (const categoryEntry of entry.categories) {
      if (!isRecord(categoryEntry) || !Array.isArray(categoryEntry.subcategories)) return null
      if (!isText(categoryEntry.code) || !isText(categoryEntry.name) || !isText(categoryEntry.summary)) return null
      const subcategories: CsfCatalog['functions'][number]['categories'][number]['subcategories'] = []
      for (const subEntry of categoryEntry.subcategories) {
        if (!isRecord(subEntry) || !isText(subEntry.code) || !isText(subEntry.title)) return null
        subcategories.push({ code: subEntry.code, title: subEntry.title })
      }
      categories.push({
        code: categoryEntry.code,
        name: categoryEntry.name,
        summary: categoryEntry.summary,
        subcategories,
      })
    }
    functions.push({ code: entry.code, name: entry.name, summary: entry.summary, categories })
  }
  return { functions }
}

function parseCisCatalog(value: unknown): CisCatalog | null {
  if (!isRecord(value) || !Array.isArray(value.controls)) return null
  const controls: CisCatalog['controls'] = []
  for (const entry of value.controls) {
    if (!isRecord(entry) || !Array.isArray(entry.safeguards)) return null
    if (typeof entry.number !== 'number' || !Number.isInteger(entry.number)) return null
    if (!isText(entry.title) || !isText(entry.summary)) return null
    const safeguards: CisCatalog['controls'][number]['safeguards'] = []
    for (const safeguardEntry of entry.safeguards) {
      if (!isRecord(safeguardEntry)) return null
      if (!isText(safeguardEntry.code) || !isText(safeguardEntry.title) || !isText(safeguardEntry.summary)) return null
      safeguards.push({ code: safeguardEntry.code, title: safeguardEntry.title, summary: safeguardEntry.summary })
    }
    controls.push({ number: entry.number, title: entry.title, summary: entry.summary, safeguards })
  }
  return { controls }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

function isCode(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Z]+-\d+$/.test(value)
}

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
}

function isNonNegInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}
