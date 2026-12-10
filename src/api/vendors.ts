import {
  isRiskTier,
  isVendorStatus,
  type DueDiligenceNote,
  type QuestionnaireQuestion,
  type ReviewAnswer,
  type VendorDetail,
  type VendorListResult,
  type VendorReview,
  type VendorStats,
  type VendorSummary,
} from '../../shared/models.ts'
import { requestJson, withParser, type ClientResult } from './client.ts'

export function loadVendors(signal?: AbortSignal): Promise<ClientResult<VendorListResult>> {
  return requestJson('/api/vendors', { signal }).then((result) => withParser(result, parseVendorList))
}

export function loadVendor(code: string, signal?: AbortSignal): Promise<ClientResult<VendorDetail>> {
  return requestJson(`/api/vendors/${encodeURIComponent(code)}`, { signal }).then((result) =>
    withParser(result, parseVendorDetail),
  )
}

export function createVendorReview(
  vendorCode: string,
  body: {
    reviewer: string
    reviewedOn: string
    summary: string
    answers: Array<{ questionCode: string; rating: number }>
  },
): Promise<ClientResult<VendorReview>> {
  return requestJson(`/api/vendors/${encodeURIComponent(vendorCode)}/reviews`, {
    method: 'POST',
    body,
  }).then((result) => withParser(result, parseVendorReview))
}

export function deleteVendorReview(id: number): Promise<ClientResult<{ id: number }>> {
  return requestJson(`/api/reviews/${id}`, { method: 'DELETE' }).then((result) => withParser(result, parseIdPayload))
}

export function createDueDiligenceNote(
  vendorCode: string,
  body: { author: string; notedOn: string; body: string },
): Promise<ClientResult<DueDiligenceNote>> {
  return requestJson(`/api/vendors/${encodeURIComponent(vendorCode)}/notes`, {
    method: 'POST',
    body,
  }).then((result) => withParser(result, parseNote))
}

export function updateDueDiligenceNote(
  id: number,
  body: { author: string; notedOn: string; body: string },
): Promise<ClientResult<DueDiligenceNote>> {
  return requestJson(`/api/notes/${id}`, { method: 'PUT', body }).then((result) => withParser(result, parseNote))
}

export function deleteDueDiligenceNote(id: number): Promise<ClientResult<{ id: number }>> {
  return requestJson(`/api/notes/${id}`, { method: 'DELETE' }).then((result) => withParser(result, parseIdPayload))
}

function parseVendorList(value: unknown): VendorListResult | null {
  if (!isRecord(value) || !Array.isArray(value.vendors)) return null
  const stats = parseVendorStats(value.stats)
  if (!stats) return null
  const vendors: VendorSummary[] = []
  for (const entry of value.vendors) {
    const vendor = parseVendorSummary(entry)
    if (!vendor) return null
    vendors.push(vendor)
  }
  return { stats, vendors }
}

function parseVendorDetail(value: unknown): VendorDetail | null {
  const summary = parseVendorSummary(value)
  if (!summary || !isRecord(value) || !Array.isArray(value.reviews) || !Array.isArray(value.notes)) return null
  if (!Array.isArray(value.questionnaire)) return null
  const reviews: VendorReview[] = []
  for (const entry of value.reviews) {
    const review = parseVendorReview(entry)
    if (!review) return null
    reviews.push(review)
  }
  const notes: DueDiligenceNote[] = []
  for (const entry of value.notes) {
    const note = parseNote(entry)
    if (!note) return null
    notes.push(note)
  }
  const questionnaire: QuestionnaireQuestion[] = []
  for (const entry of value.questionnaire) {
    const question = parseQuestion(entry)
    if (!question) return null
    questionnaire.push(question)
  }
  return { ...summary, reviews, notes, questionnaire }
}

function parseVendorSummary(value: unknown): VendorSummary | null {
  if (!isRecord(value)) return null
  if (!isVendorCode(value.code) || !isText(value.name) || !isText(value.service) || !isText(value.owner)) return null
  if (!isVendorStatus(value.status) || !isIsoDate(value.renewalDue)) return null
  if (typeof value.renewalOverdue !== 'boolean') return null
  if (typeof value.website !== 'string') return null
  if (!isNonNegInt(value.reviewCount) || !isNonNegInt(value.noteCount)) return null
  if (value.latestScore !== null && (typeof value.latestScore !== 'number' || Number.isNaN(value.latestScore))) {
    return null
  }
  if (value.latestTier !== null && !isRiskTier(value.latestTier)) return null
  if (value.latestReviewedOn !== null && !isIsoDate(value.latestReviewedOn)) return null
  return {
    code: value.code,
    name: value.name,
    service: value.service,
    owner: value.owner,
    status: value.status,
    renewalDue: value.renewalDue,
    website: value.website,
    renewalOverdue: value.renewalOverdue,
    latestScore: value.latestScore,
    latestTier: value.latestTier,
    latestReviewedOn: value.latestReviewedOn,
    reviewCount: value.reviewCount,
    noteCount: value.noteCount,
  }
}

function parseVendorReview(value: unknown): VendorReview | null {
  if (!isRecord(value) || !Array.isArray(value.answers)) return null
  if (!isNonNegInt(value.id) || value.id < 1 || !isVendorCode(value.vendorCode)) return null
  if (!isText(value.reviewer) || !isIsoDate(value.reviewedOn) || !isRiskTier(value.tier)) return null
  if (typeof value.score !== 'number' || Number.isNaN(value.score)) return null
  if (typeof value.summary !== 'string') return null
  const answers: ReviewAnswer[] = []
  for (const entry of value.answers) {
    const answer = parseAnswer(entry)
    if (!answer) return null
    answers.push(answer)
  }
  return {
    id: value.id,
    vendorCode: value.vendorCode,
    reviewer: value.reviewer,
    reviewedOn: value.reviewedOn,
    score: value.score,
    tier: value.tier,
    summary: value.summary,
    answers,
  }
}

function parseAnswer(value: unknown): ReviewAnswer | null {
  if (!isRecord(value)) return null
  if (!isQuestionCode(value.questionCode) || !isText(value.prompt) || !isText(value.category)) return null
  if (typeof value.rating !== 'number' || !Number.isInteger(value.rating) || value.rating < 0 || value.rating > 5) {
    return null
  }
  if (typeof value.weight !== 'number' || !(value.weight > 0)) return null
  return {
    questionCode: value.questionCode,
    rating: value.rating,
    weight: value.weight,
    prompt: value.prompt,
    category: value.category,
  }
}

function parseNote(value: unknown): DueDiligenceNote | null {
  if (!isRecord(value)) return null
  if (!isNonNegInt(value.id) || value.id < 1 || !isVendorCode(value.vendorCode)) return null
  if (!isText(value.author) || !isIsoDate(value.notedOn) || !isText(value.body)) return null
  return {
    id: value.id,
    vendorCode: value.vendorCode,
    author: value.author,
    notedOn: value.notedOn,
    body: value.body,
  }
}

function parseQuestion(value: unknown): QuestionnaireQuestion | null {
  if (!isRecord(value)) return null
  if (!isQuestionCode(value.code) || !isText(value.prompt) || !isText(value.category)) return null
  if (typeof value.weight !== 'number' || !(value.weight > 0)) return null
  if (!isNonNegInt(value.sortOrder)) return null
  return {
    code: value.code,
    prompt: value.prompt,
    category: value.category,
    weight: value.weight,
    sortOrder: value.sortOrder,
  }
}

function parseVendorStats(value: unknown): VendorStats | null {
  if (!isRecord(value)) return null
  const stats = {
    vendors: value.vendors,
    reviews: value.reviews,
    notes: value.notes,
    questions: value.questions,
    renewalOverdue: value.renewalOverdue,
    tierLow: value.tierLow,
    tierMedium: value.tierMedium,
    tierHigh: value.tierHigh,
    unreviewed: value.unreviewed,
  }
  for (const count of Object.values(stats)) {
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) return null
  }
  return stats as VendorStats
}

function parseIdPayload(value: unknown): { id: number } | null {
  if (!isRecord(value) || !isNonNegInt(value.id) || value.id < 1) return null
  return { id: value.id }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

function isVendorCode(value: unknown): value is string {
  return typeof value === 'string' && /^VND-\d+$/.test(value)
}

function isQuestionCode(value: unknown): value is string {
  return typeof value === 'string' && /^Q-\d+$/.test(value)
}

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
}

function isNonNegInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}
