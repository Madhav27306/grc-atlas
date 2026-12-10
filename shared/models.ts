export const CONTROL_STATUSES = ['not_started', 'in_progress', 'implemented', 'needs_review'] as const

export type ControlStatus = (typeof CONTROL_STATUSES)[number]

export const ASSESSMENT_RESULTS = ['pass', 'fail', 'partial', 'not_tested'] as const

export type AssessmentResult = (typeof ASSESSMENT_RESULTS)[number]

export const EVIDENCE_TYPES = ['file', 'link'] as const

export type EvidenceType = (typeof EVIDENCE_TYPES)[number]

export type FrameworkId = 'csf' | 'cis'

export type MappingRef = {
  note: string
  csfCode: string
  csfTitle: string
  categoryCode: string
  categoryName: string
  functionCode: string
  functionName: string
  cisCode: string
  cisTitle: string
  cisControlNumber: number
  cisControlTitle: string
}

export type Assessment = {
  id: number
  controlCode: string
  result: AssessmentResult
  assessor: string
  assessedOn: string
}

export type Evidence = {
  id: number
  controlCode: string
  label: string
  type: EvidenceType
  reference: string
  collectedOn: string
}

export type LibraryControl = {
  code: string
  title: string
  summary: string
  owner: string
  status: ControlStatus
  reviewDue: string
  stale: boolean
  assessmentCount: number
  evidenceCount: number
  mappings: MappingRef[]
}

export type ControlDetail = LibraryControl & {
  assessments: Assessment[]
  evidence: Evidence[]
}

export type CatalogStats = {
  csfFunctions: number
  csfCategories: number
  csfSubcategories: number
  cisControls: number
  cisSafeguards: number
  controls: number
  mappings: number
  assessments: number
  evidence: number
  staleControls: number
}

export type ControlListResult = {
  framework: FrameworkId
  stats: CatalogStats
  controls: LibraryControl[]
}

export type CsfSubcategory = {
  code: string
  title: string
}

export type CsfCategory = {
  code: string
  name: string
  summary: string
  subcategories: CsfSubcategory[]
}

export type CsfFunction = {
  code: string
  name: string
  summary: string
  categories: CsfCategory[]
}

export type CsfCatalog = {
  functions: CsfFunction[]
}

export type CisSafeguard = {
  code: string
  title: string
  summary: string
}

export type CisControl = {
  number: number
  title: string
  summary: string
  safeguards: CisSafeguard[]
}

export type CisCatalog = {
  controls: CisControl[]
}

export function isControlStatus(value: unknown): value is ControlStatus {
  return typeof value === 'string' && (CONTROL_STATUSES as readonly string[]).includes(value)
}

export function isAssessmentResult(value: unknown): value is AssessmentResult {
  return typeof value === 'string' && (ASSESSMENT_RESULTS as readonly string[]).includes(value)
}

export function isEvidenceType(value: unknown): value is EvidenceType {
  return typeof value === 'string' && (EVIDENCE_TYPES as readonly string[]).includes(value)
}

export function statusLabel(status: ControlStatus): string {
  switch (status) {
    case 'not_started':
      return 'Not started'
    case 'in_progress':
      return 'In progress'
    case 'implemented':
      return 'Implemented'
    case 'needs_review':
      return 'Needs review'
  }
}

export function assessmentResultLabel(result: AssessmentResult): string {
  switch (result) {
    case 'pass':
      return 'Pass'
    case 'fail':
      return 'Fail'
    case 'partial':
      return 'Partial'
    case 'not_tested':
      return 'Not tested'
  }
}

export function isFrameworkId(value: unknown): value is FrameworkId {
  return value === 'csf' || value === 'cis'
}

export function isStaleReviewDue(reviewDue: string, today = localTodayIso()): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(reviewDue) && reviewDue < today
}

export function localTodayIso(now = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

const FUNCTION_ORDER = ['GV', 'ID', 'PR', 'DE', 'RS', 'RC'] as const

export type ControlGroup = {
  id: string
  label: string
  controls: LibraryControl[]
}

export function groupControls(framework: FrameworkId, controls: readonly LibraryControl[]): ControlGroup[] {
  const groups = new Map<string, ControlGroup & { sort: number }>()
  for (const control of controls) {
    const keys = framework === 'csf' ? csfGroupKeys(control) : cisGroupKeys(control)
    for (const key of keys) {
      const existing = groups.get(key.id)
      if (existing) {
        existing.controls.push(control)
      } else {
        groups.set(key.id, { id: key.id, label: key.label, sort: key.sort, controls: [control] })
      }
    }
  }
  return [...groups.values()]
    .sort((left, right) => left.sort - right.sort || left.label.localeCompare(right.label))
    .map(({ id, label, controls: grouped }) => ({ id, label, controls: grouped }))
}

function csfGroupKeys(control: LibraryControl): Array<{ id: string; label: string; sort: number }> {
  const seen = new Set<string>()
  const keys: Array<{ id: string; label: string; sort: number }> = []
  for (const mapping of control.mappings) {
    if (seen.has(mapping.functionCode)) continue
    seen.add(mapping.functionCode)
    const sort = FUNCTION_ORDER.indexOf(mapping.functionCode as (typeof FUNCTION_ORDER)[number])
    keys.push({
      id: mapping.functionCode,
      label: `${mapping.functionName} (${mapping.functionCode})`,
      sort: sort === -1 ? FUNCTION_ORDER.length : sort,
    })
  }
  return keys
}

function cisGroupKeys(control: LibraryControl): Array<{ id: string; label: string; sort: number }> {
  const seen = new Set<number>()
  const keys: Array<{ id: string; label: string; sort: number }> = []
  for (const mapping of control.mappings) {
    if (seen.has(mapping.cisControlNumber)) continue
    seen.add(mapping.cisControlNumber)
    keys.push({
      id: String(mapping.cisControlNumber),
      label: `Control ${mapping.cisControlNumber} · ${mapping.cisControlTitle}`,
      sort: mapping.cisControlNumber,
    })
  }
  return keys
}
