import {
  isPolicySource,
  isPolicyStatus,
  type PolicyDraft,
  type PolicyListResult,
  type PolicyStatus,
} from '../../shared/models.ts'
import { requestJson, withParser, type ClientResult } from './client.ts'

export function loadPolicies(signal?: AbortSignal): Promise<ClientResult<PolicyListResult>> {
  return requestJson('/api/policies', { signal }).then((result) => withParser(result, parsePolicyList))
}

export function draftPolicy(body: {
  topic: string
  audience: string
  createdBy: string
  controlCodes: string[]
}): Promise<ClientResult<PolicyDraft>> {
  return requestJson('/api/policies/draft', { method: 'POST', body }).then((result) =>
    withParser(result, parsePolicy),
  )
}

export function reviewPolicy(
  id: number,
  body: { decision: 'approve' | 'reject'; reviewedBy: string; reviewedOn?: string; note?: string },
): Promise<ClientResult<PolicyDraft>> {
  return requestJson(`/api/policies/${id}/review`, { method: 'POST', body }).then((result) =>
    withParser(result, parsePolicy),
  )
}

function parsePolicyList(value: unknown): PolicyListResult | null {
  if (!isRecord(value) || !Array.isArray(value.policies) || !isRecord(value.stats)) return null
  if (
    !isNonNegInt(value.stats.total) ||
    !isNonNegInt(value.stats.draft) ||
    !isNonNegInt(value.stats.approved) ||
    !isNonNegInt(value.stats.rejected)
  ) {
    return null
  }
  const policies: PolicyDraft[] = []
  for (const entry of value.policies) {
    const policy = parsePolicy(entry)
    if (!policy) return null
    policies.push(policy)
  }
  return {
    stats: {
      total: value.stats.total,
      draft: value.stats.draft,
      approved: value.stats.approved,
      rejected: value.stats.rejected,
    },
    policies,
  }
}

function parsePolicy(value: unknown): PolicyDraft | null {
  if (!isRecord(value) || !Array.isArray(value.controls)) return null
  if (!isNonNegInt(value.id) || value.id < 1) return null
  if (!isText(value.title) || !isText(value.topic) || typeof value.audience !== 'string') return null
  if (!isText(value.body) || !isPolicyStatus(value.status) || !isPolicySource(value.source)) return null
  if (typeof value.model !== 'string' || !isIsoDate(value.createdOn) || !isText(value.createdBy)) return null
  if (value.reviewedOn !== null && !isIsoDate(value.reviewedOn)) return null
  if (value.reviewedBy !== null && !isText(value.reviewedBy)) return null
  if (typeof value.reviewNote !== 'string' || typeof value.requiresHumanApproval !== 'boolean') return null
  const controls: PolicyDraft['controls'] = []
  for (const entry of value.controls) {
    if (!isRecord(entry) || !isText(entry.code) || !isText(entry.title)) return null
    controls.push({ code: entry.code, title: entry.title })
  }
  return {
    id: value.id,
    title: value.title,
    topic: value.topic,
    audience: value.audience,
    body: value.body,
    status: value.status as PolicyStatus,
    source: value.source,
    model: value.model,
    createdOn: value.createdOn,
    createdBy: value.createdBy,
    reviewedOn: value.reviewedOn,
    reviewedBy: value.reviewedBy,
    reviewNote: value.reviewNote,
    controls,
    requiresHumanApproval: value.requiresHumanApproval,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
}

function isNonNegInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}
