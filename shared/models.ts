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

export const VENDOR_STATUSES = ['active', 'under_review', 'exiting', 'inactive'] as const

export type VendorStatus = (typeof VENDOR_STATUSES)[number]

export const RISK_TIERS = ['low', 'medium', 'high'] as const

export type RiskTier = (typeof RISK_TIERS)[number]

export type QuestionnaireQuestion = {
  code: string
  prompt: string
  category: string
  weight: number
  sortOrder: number
}

export type ReviewAnswer = {
  questionCode: string
  rating: number
  weight: number
  prompt: string
  category: string
}

export type VendorReview = {
  id: number
  vendorCode: string
  reviewer: string
  reviewedOn: string
  score: number
  tier: RiskTier
  summary: string
  answers: ReviewAnswer[]
}

export type DueDiligenceNote = {
  id: number
  vendorCode: string
  author: string
  notedOn: string
  body: string
}

export type VendorSummary = {
  code: string
  name: string
  service: string
  owner: string
  status: VendorStatus
  renewalDue: string
  website: string
  renewalOverdue: boolean
  latestScore: number | null
  latestTier: RiskTier | null
  latestReviewedOn: string | null
  reviewCount: number
  noteCount: number
}

export type VendorDetail = VendorSummary & {
  reviews: VendorReview[]
  notes: DueDiligenceNote[]
  questionnaire: QuestionnaireQuestion[]
}

export type VendorListResult = {
  stats: VendorStats
  vendors: VendorSummary[]
}

export type VendorStats = {
  vendors: number
  reviews: number
  notes: number
  questions: number
  renewalOverdue: number
  tierLow: number
  tierMedium: number
  tierHigh: number
  unreviewed: number
}

export function isVendorStatus(value: unknown): value is VendorStatus {
  return typeof value === 'string' && (VENDOR_STATUSES as readonly string[]).includes(value)
}

export function isRiskTier(value: unknown): value is RiskTier {
  return typeof value === 'string' && (RISK_TIERS as readonly string[]).includes(value)
}

export function vendorStatusLabel(status: VendorStatus): string {
  switch (status) {
    case 'active':
      return 'Active'
    case 'under_review':
      return 'Under review'
    case 'exiting':
      return 'Exiting'
    case 'inactive':
      return 'Inactive'
  }
}

export function riskTierLabel(tier: RiskTier): string {
  switch (tier) {
    case 'low':
      return 'Low risk'
    case 'medium':
      return 'Medium risk'
    case 'high':
      return 'High risk'
  }
}

/** Weighted score 0–100 from ratings 0–5. Tier: low ≥80, medium ≥50, else high. */
export function scoreVendorAnswers(
  answers: ReadonlyArray<{ rating: number; weight: number }>,
): { score: number; tier: RiskTier } {
  if (answers.length === 0) {
    throw new Error('At least one questionnaire answer is required.')
  }
  let weightTotal = 0
  let earned = 0
  for (const answer of answers) {
    if (!Number.isInteger(answer.rating) || answer.rating < 0 || answer.rating > 5) {
      throw new Error('Each rating must be an integer from 0 to 5.')
    }
    if (!(answer.weight > 0)) {
      throw new Error('Each question weight must be greater than zero.')
    }
    weightTotal += answer.weight
    earned += (answer.rating / 5) * answer.weight
  }
  const score = Math.round((1000 * earned) / weightTotal) / 10
  return { score, tier: tierFromScore(score) }
}

export function tierFromScore(score: number): RiskTier {
  if (score >= 80) return 'low'
  if (score >= 50) return 'medium'
  return 'high'
}

export const REMEDIATION_SEVERITIES = ['critical', 'high', 'medium', 'low'] as const

export type RemediationSeverity = (typeof REMEDIATION_SEVERITIES)[number]

export const REMEDIATION_STATUSES = ['open', 'in_progress', 'blocked', 'resolved', 'accepted'] as const

export type RemediationStatus = (typeof REMEDIATION_STATUSES)[number]

export const OPEN_REMEDIATION_STATUSES: readonly RemediationStatus[] = ['open', 'in_progress', 'blocked']

export type RemediationStatusChange = {
  id: number
  remediationCode: string
  fromStatus: RemediationStatus | null
  toStatus: RemediationStatus
  changedOn: string
  changedBy: string
  note: string
}

export type RemediationItem = {
  code: string
  title: string
  summary: string
  controlCode: string
  controlTitle: string
  assessmentId: number | null
  assessmentResult: AssessmentResult | null
  assessmentDate: string | null
  severity: RemediationSeverity
  owner: string
  dueDate: string
  status: RemediationStatus
  createdOn: string
  overdue: boolean
  history: RemediationStatusChange[]
}

export type RemediationListResult = {
  stats: RemediationStats
  remediations: RemediationItem[]
}

export type RemediationStats = {
  total: number
  open: number
  overdue: number
  resolved: number
  accepted: number
  bySeverity: Record<RemediationSeverity, number>
}

export type DashboardSummary = {
  generatedOn: string
  controlsByStatus: Record<ControlStatus, number>
  staleControls: number
  remediations: {
    total: number
    open: number
    overdue: number
    resolved: number
    accepted: number
  }
  vendorsByTier: {
    low: number
    medium: number
    high: number
    unreviewed: number
  }
}

export function isRemediationSeverity(value: unknown): value is RemediationSeverity {
  return typeof value === 'string' && (REMEDIATION_SEVERITIES as readonly string[]).includes(value)
}

export function isRemediationStatus(value: unknown): value is RemediationStatus {
  return typeof value === 'string' && (REMEDIATION_STATUSES as readonly string[]).includes(value)
}

export function isOpenRemediationStatus(status: RemediationStatus): boolean {
  return (OPEN_REMEDIATION_STATUSES as readonly string[]).includes(status)
}

export function remediationSeverityLabel(severity: RemediationSeverity): string {
  switch (severity) {
    case 'critical':
      return 'Critical'
    case 'high':
      return 'High'
    case 'medium':
      return 'Medium'
    case 'low':
      return 'Low'
  }
}

export function remediationStatusLabel(status: RemediationStatus): string {
  switch (status) {
    case 'open':
      return 'Open'
    case 'in_progress':
      return 'In progress'
    case 'blocked':
      return 'Blocked'
    case 'resolved':
      return 'Resolved'
    case 'accepted':
      return 'Accepted'
  }
}

export const POLICY_STATUSES = ['draft', 'approved', 'rejected'] as const

export type PolicyStatus = (typeof POLICY_STATUSES)[number]

export const POLICY_SOURCES = ['gemini', 'local_fallback'] as const

export type PolicySource = (typeof POLICY_SOURCES)[number]

export type PolicyControlRef = {
  code: string
  title: string
}

export type PolicyDraft = {
  id: number
  title: string
  topic: string
  audience: string
  body: string
  status: PolicyStatus
  source: PolicySource
  model: string
  createdOn: string
  createdBy: string
  reviewedOn: string | null
  reviewedBy: string | null
  reviewNote: string
  controls: PolicyControlRef[]
  /** True until a human approves or rejects. AI output may only create drafts. */
  requiresHumanApproval: boolean
}

export type PolicyListResult = {
  stats: {
    total: number
    draft: number
    approved: number
    rejected: number
  }
  policies: PolicyDraft[]
}

export function isPolicyStatus(value: unknown): value is PolicyStatus {
  return typeof value === 'string' && (POLICY_STATUSES as readonly string[]).includes(value)
}

export function isPolicySource(value: unknown): value is PolicySource {
  return typeof value === 'string' && (POLICY_SOURCES as readonly string[]).includes(value)
}

export function policyStatusLabel(status: PolicyStatus): string {
  switch (status) {
    case 'draft':
      return 'Draft'
    case 'approved':
      return 'Approved'
    case 'rejected':
      return 'Rejected'
  }
}

export function policySourceLabel(source: PolicySource): string {
  switch (source) {
    case 'gemini':
      return 'Gemini'
    case 'local_fallback':
      return 'Local fallback'
  }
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
