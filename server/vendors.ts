import { DatabaseSync, type SQLOutputValue } from 'node:sqlite'
import {
  isRiskTier,
  isStaleReviewDue,
  isVendorStatus,
  scoreVendorAnswers,
  type DueDiligenceNote,
  type QuestionnaireQuestion,
  type ReviewAnswer,
  type RiskTier,
  type VendorDetail,
  type VendorListResult,
  type VendorReview,
  type VendorStats,
  type VendorStatus,
  type VendorSummary,
} from '../shared/models.ts'
import { fail, ok, todayIso, withDatabase, type ApiResult } from './api.ts'

type Row = Record<string, SQLOutputValue>

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const VENDOR_CODE = /^VND-\d+$/
const QUESTION_CODE = /^Q-\d+$/

export function listVendors(): ApiResult<VendorListResult> {
  return withDatabase((db) => {
    const today = todayIso()
    const vendors = loadVendorSummaries(db, today)
    return ok({ stats: readVendorStats(db, today, vendors), vendors })
  })
}

export function getVendor(code: string): ApiResult<VendorDetail> {
  if (!VENDOR_CODE.test(code)) return fail(400, 'Vendor code is not valid.')
  return withDatabase((db) => {
    const today = todayIso()
    const summary = loadVendorSummaries(db, today).find((vendor) => vendor.code === code)
    if (!summary) return fail(404, `No vendor named ${code}.`)
    return ok({
      ...summary,
      reviews: listReviewsFor(db, code),
      notes: listNotesFor(db, code),
      questionnaire: listQuestions(db),
    })
  })
}

export function createVendor(body: unknown): ApiResult<VendorSummary> {
  const parsed = parseVendorInput(body)
  if (!parsed.ok) return fail(400, parsed.error)
  return withDatabase((db) => {
    if (vendorExists(db, parsed.value.code)) {
      return fail(400, `Vendor ${parsed.value.code} already exists.`)
    }
    db.prepare(
      `INSERT INTO vendors (code, name, service, owner, status, renewal_due, website)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      parsed.value.code,
      parsed.value.name,
      parsed.value.service,
      parsed.value.owner,
      parsed.value.status,
      parsed.value.renewalDue,
      parsed.value.website,
    )
    const created = loadVendorSummaries(db, todayIso()).find((vendor) => vendor.code === parsed.value.code)
    if (!created) return fail(500, 'Vendor could not be created.')
    return ok(created, 201)
  })
}

export function updateVendor(code: string, body: unknown): ApiResult<VendorSummary> {
  if (!VENDOR_CODE.test(code)) return fail(400, 'Vendor code is not valid.')
  const parsed = parseVendorInput({ ...(isRecord(body) ? body : {}), code })
  if (!parsed.ok) return fail(400, parsed.error)
  if (parsed.value.code !== code) return fail(400, 'Vendor code in the body must match the URL.')
  return withDatabase((db) => {
    if (!vendorExists(db, code)) return fail(404, `No vendor named ${code}.`)
    db.prepare(
      `UPDATE vendors
       SET name = ?, service = ?, owner = ?, status = ?, renewal_due = ?, website = ?
       WHERE code = ?`,
    ).run(
      parsed.value.name,
      parsed.value.service,
      parsed.value.owner,
      parsed.value.status,
      parsed.value.renewalDue,
      parsed.value.website,
      code,
    )
    const updated = loadVendorSummaries(db, todayIso()).find((vendor) => vendor.code === code)
    if (!updated) return fail(500, 'Vendor could not be updated.')
    return ok(updated)
  })
}

export function deleteVendor(code: string): ApiResult<{ code: string }> {
  if (!VENDOR_CODE.test(code)) return fail(400, 'Vendor code is not valid.')
  return withDatabase((db) => {
    if (!vendorExists(db, code)) return fail(404, `No vendor named ${code}.`)
    db.prepare('DELETE FROM vendors WHERE code = ?').run(code)
    return ok({ code })
  })
}

export function getQuestionnaire(): ApiResult<{ questions: QuestionnaireQuestion[] }> {
  return withDatabase((db) => ok({ questions: listQuestions(db) }))
}

export function createVendorReview(vendorCode: string, body: unknown): ApiResult<VendorReview> {
  if (!VENDOR_CODE.test(vendorCode)) return fail(400, 'Vendor code is not valid.')
  return withDatabase((db) => {
    if (!vendorExists(db, vendorCode)) return fail(404, `No vendor named ${vendorCode}.`)
    const questions = listQuestions(db)
    const parsed = parseReviewInput(body, questions)
    if (!parsed.ok) return fail(400, parsed.error)
    const scored = scoreVendorAnswers(parsed.value.answerRows)
    const inserted = db
      .prepare(
        `INSERT INTO vendor_reviews (vendor_code, reviewer, reviewed_on, score, tier, summary)
         VALUES (?, ?, ?, ?, ?, ?)
         RETURNING id`,
      )
      .get(vendorCode, parsed.value.reviewer, parsed.value.reviewedOn, scored.score, scored.tier, parsed.value.summary)
    if (!inserted) return fail(500, 'Review could not be created.')
    const reviewId = integer(inserted as Row, 'id')
    const insertAnswer = db.prepare(
      `INSERT INTO vendor_review_answers (review_id, question_code, rating) VALUES (?, ?, ?)`,
    )
    for (const answer of parsed.value.answerRows) {
      insertAnswer.run(reviewId, answer.questionCode, answer.rating)
    }
    const review = listReviewsFor(db, vendorCode).find((entry) => entry.id === reviewId)
    if (!review) return fail(500, 'Review could not be loaded.')
    return ok(review, 201)
  })
}

export function updateVendorReview(id: number, body: unknown): ApiResult<VendorReview> {
  if (!Number.isInteger(id) || id < 1) return fail(400, 'Review id is not valid.')
  return withDatabase((db) => {
    const existing = db
      .prepare(`SELECT id, vendor_code AS vendorCode FROM vendor_reviews WHERE id = ?`)
      .get(id) as Row | undefined
    if (!existing) return fail(404, `No review with id ${id}.`)
    const vendorCode = text(existing, 'vendorCode')
    const questions = listQuestions(db)
    const parsed = parseReviewInput(body, questions)
    if (!parsed.ok) return fail(400, parsed.error)
    const scored = scoreVendorAnswers(parsed.value.answerRows)
    db.prepare(
      `UPDATE vendor_reviews
       SET reviewer = ?, reviewed_on = ?, score = ?, tier = ?, summary = ?
       WHERE id = ?`,
    ).run(parsed.value.reviewer, parsed.value.reviewedOn, scored.score, scored.tier, parsed.value.summary, id)
    db.prepare(`DELETE FROM vendor_review_answers WHERE review_id = ?`).run(id)
    const insertAnswer = db.prepare(
      `INSERT INTO vendor_review_answers (review_id, question_code, rating) VALUES (?, ?, ?)`,
    )
    for (const answer of parsed.value.answerRows) {
      insertAnswer.run(id, answer.questionCode, answer.rating)
    }
    const review = listReviewsFor(db, vendorCode).find((entry) => entry.id === id)
    if (!review) return fail(500, 'Review could not be loaded.')
    return ok(review)
  })
}

export function deleteVendorReview(id: number): ApiResult<{ id: number }> {
  if (!Number.isInteger(id) || id < 1) return fail(400, 'Review id is not valid.')
  return withDatabase((db) => {
    const existing = db.prepare('SELECT id FROM vendor_reviews WHERE id = ?').get(id)
    if (!existing) return fail(404, `No review with id ${id}.`)
    db.prepare('DELETE FROM vendor_reviews WHERE id = ?').run(id)
    return ok({ id })
  })
}

export function createDueDiligenceNote(vendorCode: string, body: unknown): ApiResult<DueDiligenceNote> {
  if (!VENDOR_CODE.test(vendorCode)) return fail(400, 'Vendor code is not valid.')
  const parsed = parseNoteInput(body)
  if (!parsed.ok) return fail(400, parsed.error)
  return withDatabase((db) => {
    if (!vendorExists(db, vendorCode)) return fail(404, `No vendor named ${vendorCode}.`)
    const inserted = db
      .prepare(
        `INSERT INTO due_diligence_notes (vendor_code, author, noted_on, body)
         VALUES (?, ?, ?, ?)
         RETURNING id, vendor_code AS vendorCode, author, noted_on AS notedOn, body`,
      )
      .get(vendorCode, parsed.value.author, parsed.value.notedOn, parsed.value.body)
    if (!inserted) return fail(500, 'Note could not be created.')
    return ok(noteFrom(inserted as Row), 201)
  })
}

export function updateDueDiligenceNote(id: number, body: unknown): ApiResult<DueDiligenceNote> {
  if (!Number.isInteger(id) || id < 1) return fail(400, 'Note id is not valid.')
  const parsed = parseNoteInput(body)
  if (!parsed.ok) return fail(400, parsed.error)
  return withDatabase((db) => {
    const updated = db
      .prepare(
        `UPDATE due_diligence_notes
         SET author = ?, noted_on = ?, body = ?
         WHERE id = ?
         RETURNING id, vendor_code AS vendorCode, author, noted_on AS notedOn, body`,
      )
      .get(parsed.value.author, parsed.value.notedOn, parsed.value.body, id)
    if (!updated) return fail(404, `No note with id ${id}.`)
    return ok(noteFrom(updated as Row))
  })
}

export function deleteDueDiligenceNote(id: number): ApiResult<{ id: number }> {
  if (!Number.isInteger(id) || id < 1) return fail(400, 'Note id is not valid.')
  return withDatabase((db) => {
    const existing = db.prepare('SELECT id FROM due_diligence_notes WHERE id = ?').get(id)
    if (!existing) return fail(404, `No note with id ${id}.`)
    db.prepare('DELETE FROM due_diligence_notes WHERE id = ?').run(id)
    return ok({ id })
  })
}

function loadVendorSummaries(db: DatabaseSync, today: string): VendorSummary[] {
  const rows = db
    .prepare(
      `SELECT
         v.code AS code,
         v.name AS name,
         v.service AS service,
         v.owner AS owner,
         v.status AS status,
         v.renewal_due AS renewalDue,
         v.website AS website,
         (SELECT COUNT(*) FROM vendor_reviews AS r WHERE r.vendor_code = v.code) AS reviewCount,
         (SELECT COUNT(*) FROM due_diligence_notes AS n WHERE n.vendor_code = v.code) AS noteCount,
         (
           SELECT r.score FROM vendor_reviews AS r
           WHERE r.vendor_code = v.code
           ORDER BY r.reviewed_on DESC, r.id DESC
           LIMIT 1
         ) AS latestScore,
         (
           SELECT r.tier FROM vendor_reviews AS r
           WHERE r.vendor_code = v.code
           ORDER BY r.reviewed_on DESC, r.id DESC
           LIMIT 1
         ) AS latestTier,
         (
           SELECT r.reviewed_on FROM vendor_reviews AS r
           WHERE r.vendor_code = v.code
           ORDER BY r.reviewed_on DESC, r.id DESC
           LIMIT 1
         ) AS latestReviewedOn
       FROM vendors AS v
       ORDER BY v.code`,
    )
    .all()
  return rows.map((row) => summaryFrom(row as Row, today))
}

function listReviewsFor(db: DatabaseSync, vendorCode: string): VendorReview[] {
  const rows = db
    .prepare(
      `SELECT id, vendor_code AS vendorCode, reviewer, reviewed_on AS reviewedOn, score, tier, summary
       FROM vendor_reviews
       WHERE vendor_code = ?
       ORDER BY reviewed_on DESC, id DESC`,
    )
    .all(vendorCode)
  return rows.map((row) => {
    const review = reviewFrom(row as Row)
    review.answers = listAnswersFor(db, review.id)
    return review
  })
}

function listAnswersFor(db: DatabaseSync, reviewId: number): ReviewAnswer[] {
  const rows = db
    .prepare(
      `SELECT
         a.question_code AS questionCode,
         a.rating AS rating,
         q.weight AS weight,
         q.prompt AS prompt,
         q.category AS category
       FROM vendor_review_answers AS a
       JOIN questionnaire_questions AS q ON q.code = a.question_code
       WHERE a.review_id = ?
       ORDER BY q.sort_order`,
    )
    .all(reviewId)
  return rows.map((row) => answerFrom(row as Row))
}

function listNotesFor(db: DatabaseSync, vendorCode: string): DueDiligenceNote[] {
  const rows = db
    .prepare(
      `SELECT id, vendor_code AS vendorCode, author, noted_on AS notedOn, body
       FROM due_diligence_notes
       WHERE vendor_code = ?
       ORDER BY noted_on DESC, id DESC`,
    )
    .all(vendorCode)
  return rows.map((row) => noteFrom(row as Row))
}

function listQuestions(db: DatabaseSync): QuestionnaireQuestion[] {
  const rows = db
    .prepare(
      `SELECT code, prompt, category, weight, sort_order AS sortOrder
       FROM questionnaire_questions
       ORDER BY sort_order`,
    )
    .all()
  return rows.map((row) => questionFrom(row as Row))
}

function readVendorStats(db: DatabaseSync, _today: string, vendors: VendorSummary[]): VendorStats {
  const questions = integer(
    db.prepare(`SELECT COUNT(*) AS count FROM questionnaire_questions`).get() as Row,
    'count',
  )
  const reviews = integer(db.prepare(`SELECT COUNT(*) AS count FROM vendor_reviews`).get() as Row, 'count')
  const notes = integer(db.prepare(`SELECT COUNT(*) AS count FROM due_diligence_notes`).get() as Row, 'count')
  let tierLow = 0
  let tierMedium = 0
  let tierHigh = 0
  let unreviewed = 0
  let renewalOverdue = 0
  for (const vendor of vendors) {
    if (vendor.renewalOverdue) renewalOverdue += 1
    if (!vendor.latestTier) {
      unreviewed += 1
      continue
    }
    if (vendor.latestTier === 'low') tierLow += 1
    else if (vendor.latestTier === 'medium') tierMedium += 1
    else tierHigh += 1
  }
  return {
    vendors: vendors.length,
    reviews,
    notes,
    questions,
    renewalOverdue,
    tierLow,
    tierMedium,
    tierHigh,
    unreviewed,
  }
}

function summaryFrom(row: Row, today: string): VendorSummary {
  const status = text(row, 'status')
  if (!isVendorStatus(status)) throw new Error(`Unexpected vendor status ${status}.`)
  const renewalDue = text(row, 'renewalDue')
  const latestTierRaw = optionalText(row, 'latestTier')
  let latestTier: RiskTier | null = null
  if (latestTierRaw !== '') {
    if (!isRiskTier(latestTierRaw)) throw new Error(`Unexpected risk tier ${latestTierRaw}.`)
    latestTier = latestTierRaw
  }
  const latestScoreRaw = row.latestScore
  let latestScore: number | null = null
  if (latestScoreRaw !== null && latestScoreRaw !== undefined) {
    latestScore = numberValue(row, 'latestScore')
  }
  const latestReviewedOn = optionalText(row, 'latestReviewedOn')
  return {
    code: text(row, 'code'),
    name: text(row, 'name'),
    service: text(row, 'service'),
    owner: text(row, 'owner'),
    status,
    renewalDue,
    website: optionalText(row, 'website'),
    renewalOverdue: isStaleReviewDue(renewalDue, today),
    latestScore,
    latestTier,
    latestReviewedOn: latestReviewedOn === '' ? null : latestReviewedOn,
    reviewCount: integer(row, 'reviewCount'),
    noteCount: integer(row, 'noteCount'),
  }
}

function reviewFrom(row: Row): VendorReview {
  const tier = text(row, 'tier')
  if (!isRiskTier(tier)) throw new Error(`Unexpected risk tier ${tier}.`)
  return {
    id: integer(row, 'id'),
    vendorCode: text(row, 'vendorCode'),
    reviewer: text(row, 'reviewer'),
    reviewedOn: text(row, 'reviewedOn'),
    score: numberValue(row, 'score'),
    tier,
    summary: optionalText(row, 'summary'),
    answers: [],
  }
}

function answerFrom(row: Row): ReviewAnswer {
  return {
    questionCode: text(row, 'questionCode'),
    rating: integer(row, 'rating'),
    weight: numberValue(row, 'weight'),
    prompt: text(row, 'prompt'),
    category: text(row, 'category'),
  }
}

function noteFrom(row: Row): DueDiligenceNote {
  return {
    id: integer(row, 'id'),
    vendorCode: text(row, 'vendorCode'),
    author: text(row, 'author'),
    notedOn: text(row, 'notedOn'),
    body: text(row, 'body'),
  }
}

function questionFrom(row: Row): QuestionnaireQuestion {
  return {
    code: text(row, 'code'),
    prompt: text(row, 'prompt'),
    category: text(row, 'category'),
    weight: numberValue(row, 'weight'),
    sortOrder: integer(row, 'sortOrder'),
  }
}

function parseVendorInput(body: unknown):
  | {
      ok: true
      value: {
        code: string
        name: string
        service: string
        owner: string
        status: VendorStatus
        renewalDue: string
        website: string
      }
    }
  | { ok: false; error: string } {
  if (!isRecord(body)) return { ok: false, error: 'Vendor body must be a JSON object.' }
  if (typeof body.code !== 'string' || !VENDOR_CODE.test(body.code)) {
    return { ok: false, error: 'Vendor code must look like VND-001.' }
  }
  if (typeof body.name !== 'string' || body.name.trim() === '') return { ok: false, error: 'Vendor name is required.' }
  if (typeof body.service !== 'string' || body.service.trim() === '') {
    return { ok: false, error: 'Vendor service is required.' }
  }
  if (typeof body.owner !== 'string' || body.owner.trim() === '') return { ok: false, error: 'Vendor owner is required.' }
  if (!isVendorStatus(body.status)) {
    return { ok: false, error: 'Vendor status must be active, under_review, exiting, or inactive.' }
  }
  if (typeof body.renewalDue !== 'string' || !ISO_DATE.test(body.renewalDue)) {
    return { ok: false, error: 'Renewal due date must be YYYY-MM-DD.' }
  }
  const website = typeof body.website === 'string' ? body.website.trim() : ''
  return {
    ok: true,
    value: {
      code: body.code,
      name: body.name.trim(),
      service: body.service.trim(),
      owner: body.owner.trim(),
      status: body.status,
      renewalDue: body.renewalDue,
      website,
    },
  }
}

function parseReviewInput(
  body: unknown,
  questions: QuestionnaireQuestion[],
):
  | {
      ok: true
      value: {
        reviewer: string
        reviewedOn: string
        summary: string
        answerRows: Array<{ questionCode: string; rating: number; weight: number }>
      }
    }
  | { ok: false; error: string } {
  if (!isRecord(body)) return { ok: false, error: 'Review body must be a JSON object.' }
  if (typeof body.reviewer !== 'string' || body.reviewer.trim() === '') {
    return { ok: false, error: 'Reviewer is required.' }
  }
  if (typeof body.reviewedOn !== 'string' || !ISO_DATE.test(body.reviewedOn)) {
    return { ok: false, error: 'Review date must be YYYY-MM-DD.' }
  }
  const summary = typeof body.summary === 'string' ? body.summary.trim() : ''
  if (!Array.isArray(body.answers)) return { ok: false, error: 'Review answers must be an array.' }
  if (body.answers.length !== questions.length) {
    return { ok: false, error: `Provide a rating for all ${questions.length} questionnaire questions.` }
  }
  const byCode = new Map(questions.map((question) => [question.code, question]))
  const seen = new Set<string>()
  const answerRows: Array<{ questionCode: string; rating: number; weight: number }> = []
  for (const entry of body.answers) {
    if (!isRecord(entry)) return { ok: false, error: 'Each answer must be an object.' }
    if (typeof entry.questionCode !== 'string' || !QUESTION_CODE.test(entry.questionCode)) {
      return { ok: false, error: 'Each answer needs a valid question code.' }
    }
    if (seen.has(entry.questionCode)) return { ok: false, error: `Duplicate answer for ${entry.questionCode}.` }
    const question = byCode.get(entry.questionCode)
    if (!question) return { ok: false, error: `Unknown question ${entry.questionCode}.` }
    if (typeof entry.rating !== 'number' || !Number.isInteger(entry.rating) || entry.rating < 0 || entry.rating > 5) {
      return { ok: false, error: 'Each rating must be an integer from 0 to 5.' }
    }
    seen.add(entry.questionCode)
    answerRows.push({ questionCode: entry.questionCode, rating: entry.rating, weight: question.weight })
  }
  for (const question of questions) {
    if (!seen.has(question.code)) return { ok: false, error: `Missing answer for ${question.code}.` }
  }
  return {
    ok: true,
    value: {
      reviewer: body.reviewer.trim(),
      reviewedOn: body.reviewedOn,
      summary,
      answerRows,
    },
  }
}

function parseNoteInput(
  body: unknown,
): { ok: true; value: { author: string; notedOn: string; body: string } } | { ok: false; error: string } {
  if (!isRecord(body)) return { ok: false, error: 'Note body must be a JSON object.' }
  if (typeof body.author !== 'string' || body.author.trim() === '') {
    return { ok: false, error: 'Note author is required.' }
  }
  if (typeof body.notedOn !== 'string' || !ISO_DATE.test(body.notedOn)) {
    return { ok: false, error: 'Note date must be YYYY-MM-DD.' }
  }
  if (typeof body.body !== 'string' || body.body.trim() === '') {
    return { ok: false, error: 'Note body is required.' }
  }
  return {
    ok: true,
    value: {
      author: body.author.trim(),
      notedOn: body.notedOn,
      body: body.body.trim(),
    },
  }
}

function vendorExists(db: DatabaseSync, code: string): boolean {
  return Boolean(db.prepare('SELECT 1 AS ok FROM vendors WHERE code = ?').get(code))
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

function numberValue(row: Row, key: string): number {
  const value = row[key]
  if (typeof value === 'bigint') return Number(value)
  if (typeof value !== 'number' || Number.isNaN(value)) throw new Error(`Expected number for ${key}.`)
  return value
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
