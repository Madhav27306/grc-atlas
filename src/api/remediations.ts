import {
  isAssessmentResult,
  isControlStatus,
  isRemediationSeverity,
  isRemediationStatus,
  type DashboardSummary,
  type RemediationItem,
  type RemediationListResult,
  type RemediationSeverity,
  type RemediationStats,
  type RemediationStatus,
  type RemediationStatusChange,
} from '../../shared/models.ts'
import { requestJson, withParser, type ClientResult } from './client.ts'

export function loadDashboard(signal?: AbortSignal): Promise<ClientResult<DashboardSummary>> {
  return requestJson('/api/dashboard', { signal }).then((result) => withParser(result, parseDashboard))
}

export function loadRemediations(signal?: AbortSignal): Promise<ClientResult<RemediationListResult>> {
  return requestJson('/api/remediations', { signal }).then((result) => withParser(result, parseRemediationList))
}

export function loadRemediation(code: string, signal?: AbortSignal): Promise<ClientResult<RemediationItem>> {
  return requestJson(`/api/remediations/${encodeURIComponent(code)}`, { signal }).then((result) =>
    withParser(result, parseRemediation),
  )
}

export function changeRemediationStatus(
  code: string,
  body: { status: string; changedBy: string; changedOn: string; note?: string },
): Promise<ClientResult<RemediationItem>> {
  return requestJson(`/api/remediations/${encodeURIComponent(code)}/status`, {
    method: 'POST',
    body,
  }).then((result) => withParser(result, parseRemediation))
}

function parseDashboard(value: unknown): DashboardSummary | null {
  if (!isRecord(value) || !isIsoDate(value.generatedOn)) return null
  if (!isRecord(value.controlsByStatus) || !isRecord(value.remediations) || !isRecord(value.vendorsByTier)) {
    return null
  }
  const controlsByStatus = {
    not_started: value.controlsByStatus.not_started,
    in_progress: value.controlsByStatus.in_progress,
    implemented: value.controlsByStatus.implemented,
    needs_review: value.controlsByStatus.needs_review,
  }
  for (const [key, count] of Object.entries(controlsByStatus)) {
    if (!isControlStatus(key) || !isNonNegInt(count)) return null
  }
  if (!isNonNegInt(value.staleControls)) return null
  if (
    !isNonNegInt(value.remediations.total) ||
    !isNonNegInt(value.remediations.open) ||
    !isNonNegInt(value.remediations.overdue) ||
    !isNonNegInt(value.remediations.resolved) ||
    !isNonNegInt(value.remediations.accepted)
  ) {
    return null
  }
  if (
    !isNonNegInt(value.vendorsByTier.low) ||
    !isNonNegInt(value.vendorsByTier.medium) ||
    !isNonNegInt(value.vendorsByTier.high) ||
    !isNonNegInt(value.vendorsByTier.unreviewed)
  ) {
    return null
  }
  return {
    generatedOn: value.generatedOn,
    controlsByStatus: controlsByStatus as DashboardSummary['controlsByStatus'],
    staleControls: value.staleControls,
    remediations: {
      total: value.remediations.total,
      open: value.remediations.open,
      overdue: value.remediations.overdue,
      resolved: value.remediations.resolved,
      accepted: value.remediations.accepted,
    },
    vendorsByTier: {
      low: value.vendorsByTier.low,
      medium: value.vendorsByTier.medium,
      high: value.vendorsByTier.high,
      unreviewed: value.vendorsByTier.unreviewed,
    },
  }
}

function parseRemediationList(value: unknown): RemediationListResult | null {
  if (!isRecord(value) || !Array.isArray(value.remediations)) return null
  const stats = parseRemediationStats(value.stats)
  if (!stats) return null
  const remediations: RemediationItem[] = []
  for (const entry of value.remediations) {
    const item = parseRemediation(entry)
    if (!item) return null
    remediations.push(item)
  }
  return { stats, remediations }
}

function parseRemediationStats(value: unknown): RemediationStats | null {
  if (!isRecord(value) || !isRecord(value.bySeverity)) return null
  const bySeverity = {
    critical: value.bySeverity.critical,
    high: value.bySeverity.high,
    medium: value.bySeverity.medium,
    low: value.bySeverity.low,
  }
  for (const count of Object.values(bySeverity)) {
    if (!isNonNegInt(count)) return null
  }
  if (
    !isNonNegInt(value.total) ||
    !isNonNegInt(value.open) ||
    !isNonNegInt(value.overdue) ||
    !isNonNegInt(value.resolved) ||
    !isNonNegInt(value.accepted)
  ) {
    return null
  }
  return {
    total: value.total,
    open: value.open,
    overdue: value.overdue,
    resolved: value.resolved,
    accepted: value.accepted,
    bySeverity: bySeverity as Record<RemediationSeverity, number>,
  }
}

function parseRemediation(value: unknown): RemediationItem | null {
  if (!isRecord(value) || !Array.isArray(value.history)) return null
  if (!isRemediationCode(value.code) || !isText(value.title) || !isText(value.summary)) return null
  if (!isControlCode(value.controlCode) || !isText(value.controlTitle)) return null
  if (value.assessmentId !== null && (!isNonNegInt(value.assessmentId) || value.assessmentId < 1)) return null
  if (value.assessmentResult !== null && !isAssessmentResult(value.assessmentResult)) return null
  if (value.assessmentDate !== null && !isIsoDate(value.assessmentDate)) return null
  if (!isRemediationSeverity(value.severity) || !isRemediationStatus(value.status)) return null
  if (!isText(value.owner) || !isIsoDate(value.dueDate) || !isIsoDate(value.createdOn)) return null
  if (typeof value.overdue !== 'boolean') return null
  const history: RemediationStatusChange[] = []
  for (const entry of value.history) {
    const change = parseHistory(entry)
    if (!change) return null
    history.push(change)
  }
  return {
    code: value.code,
    title: value.title,
    summary: value.summary,
    controlCode: value.controlCode,
    controlTitle: value.controlTitle,
    assessmentId: value.assessmentId,
    assessmentResult: value.assessmentResult,
    assessmentDate: value.assessmentDate,
    severity: value.severity,
    owner: value.owner,
    dueDate: value.dueDate,
    status: value.status,
    createdOn: value.createdOn,
    overdue: value.overdue,
    history,
  }
}

function parseHistory(value: unknown): RemediationStatusChange | null {
  if (!isRecord(value)) return null
  if (!isNonNegInt(value.id) || value.id < 1 || !isRemediationCode(value.remediationCode)) return null
  if (value.fromStatus !== null && !isRemediationStatus(value.fromStatus)) return null
  if (!isRemediationStatus(value.toStatus) || !isIsoDate(value.changedOn) || !isText(value.changedBy)) return null
  if (typeof value.note !== 'string') return null
  return {
    id: value.id,
    remediationCode: value.remediationCode,
    fromStatus: value.fromStatus as RemediationStatus | null,
    toStatus: value.toStatus,
    changedOn: value.changedOn,
    changedBy: value.changedBy,
    note: value.note,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

function isRemediationCode(value: unknown): value is string {
  return typeof value === 'string' && /^REM-\d+$/.test(value)
}

function isControlCode(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Z]+-\d+$/.test(value)
}

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
}

function isNonNegInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}
