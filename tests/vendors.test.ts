import { describe, expect, it } from 'vitest'
import {
  createDueDiligenceNote,
  createVendor,
  createVendorReview,
  deleteDueDiligenceNote,
  deleteVendor,
  deleteVendorReview,
  getQuestionnaire,
  getVendor,
  listVendors,
  updateDueDiligenceNote,
  updateVendor,
  updateVendorReview,
} from '../server/vendors.ts'
import { scoreVendorAnswers, tierFromScore } from '../shared/models.ts'

describe('vendor scoring', () => {
  it('computes weighted scores and low/medium/high tiers', () => {
    expect(tierFromScore(80)).toBe('low')
    expect(tierFromScore(79.9)).toBe('medium')
    expect(tierFromScore(50)).toBe('medium')
    expect(tierFromScore(49.9)).toBe('high')

    expect(
      scoreVendorAnswers([
        { rating: 5, weight: 2 },
        { rating: 5, weight: 1 },
      ]),
    ).toEqual({ score: 100, tier: 'low' })

    expect(
      scoreVendorAnswers([
        { rating: 0, weight: 2 },
        { rating: 5, weight: 2 },
      ]),
    ).toEqual({ score: 50, tier: 'medium' })
  })
})

describe('vendor risk library', () => {
  it('loads seeded vendors, questionnaire, reviews, and notes', () => {
    const listed = listVendors()
    expect(listed.ok).toBe(true)
    if (!listed.ok) return

    expect(listed.body.stats).toMatchObject({
      vendors: 6,
      reviews: 5,
      notes: 8,
      questions: 8,
      tierLow: 3,
      tierMedium: 1,
      tierHigh: 1,
      unreviewed: 1,
    })
    expect(listed.body.stats.renewalOverdue).toBeGreaterThanOrEqual(2)

    const overdue = listed.body.vendors.filter((vendor) => vendor.renewalOverdue).map((vendor) => vendor.code)
    expect(overdue).toEqual(expect.arrayContaining(['VND-002', 'VND-004']))

    const harbor = listed.body.vendors.find((vendor) => vendor.code === 'VND-002')
    expect(harbor?.latestTier).toBe('high')
    expect(harbor?.latestScore).toBe(30.8)

    const questionnaire = getQuestionnaire()
    expect(questionnaire.ok).toBe(true)
    if (!questionnaire.ok) return
    expect(questionnaire.body.questions).toHaveLength(8)
    expect(questionnaire.body.questions[0]).toMatchObject({ code: 'Q-01', weight: 1.5 })

    const detail = getVendor('VND-001')
    expect(detail.ok).toBe(true)
    if (!detail.ok) return
    expect(detail.body.reviews[0]?.tier).toBe('low')
    expect(detail.body.reviews[0]?.answers).toHaveLength(8)
    expect(detail.body.notes.length).toBeGreaterThan(0)
    expect(detail.body.questionnaire).toHaveLength(8)
  })

  it('supports vendor create/update and review CRUD with recomputed tiers', () => {
    const createdVendor = createVendor({
      code: 'VND-100',
      name: 'Test Vendor',
      service: 'Unit test service',
      owner: 'GRC',
      status: 'active',
      renewalDue: '2027-05-01',
      website: 'https://test.example',
    })
    expect(createdVendor.ok).toBe(true)
    if (!createdVendor.ok) return
    expect(createdVendor.status).toBe(201)

    const updatedVendor = updateVendor('VND-100', {
      code: 'VND-100',
      name: 'Test Vendor Updated',
      service: 'Unit test service',
      owner: 'Security',
      status: 'under_review',
      renewalDue: '2026-01-01',
      website: '',
    })
    expect(updatedVendor.ok).toBe(true)
    if (!updatedVendor.ok) return
    expect(updatedVendor.body.name).toBe('Test Vendor Updated')
    expect(updatedVendor.body.renewalOverdue).toBe(true)

    const questions = getQuestionnaire()
    expect(questions.ok).toBe(true)
    if (!questions.ok) return
    const answers = questions.body.questions.map((question) => ({
      questionCode: question.code,
      rating: 4,
    }))

    const createdReview = createVendorReview('VND-100', {
      reviewer: 'Tester',
      reviewedOn: '2026-12-01',
      summary: 'Solid baseline.',
      answers,
    })
    expect(createdReview.ok).toBe(true)
    if (!createdReview.ok) return
    expect(createdReview.body.score).toBe(80)
    expect(createdReview.body.tier).toBe('low')

    const lowered = questions.body.questions.map((question) => ({
      questionCode: question.code,
      rating: 1,
    }))
    const updatedReview = updateVendorReview(createdReview.body.id, {
      reviewer: 'Tester',
      reviewedOn: '2026-12-02',
      summary: 'Follow-up found gaps.',
      answers: lowered,
    })
    expect(updatedReview.ok).toBe(true)
    if (!updatedReview.ok) return
    expect(updatedReview.body.tier).toBe('high')
    expect(updatedReview.body.score).toBe(20)

    expect(deleteVendorReview(createdReview.body.id)).toEqual({
      ok: true,
      status: 200,
      body: { id: createdReview.body.id },
    })
    expect(deleteVendor('VND-100')).toEqual({ ok: true, status: 200, body: { code: 'VND-100' } })
  })

  it('supports due-diligence note CRUD and rejects incomplete reviews', () => {
    const created = createDueDiligenceNote('VND-003', {
      author: 'QA',
      notedOn: '2026-12-08',
      body: 'Followed up on subprocessor inventory.',
    })
    expect(created.ok).toBe(true)
    if (!created.ok) return

    const updated = updateDueDiligenceNote(created.body.id, {
      author: 'QA Lead',
      notedOn: '2026-12-09',
      body: 'Inventory update received.',
    })
    expect(updated.ok).toBe(true)
    if (!updated.ok) return
    expect(updated.body).toMatchObject({
      id: created.body.id,
      author: 'QA Lead',
      body: 'Inventory update received.',
    })

    expect(deleteDueDiligenceNote(created.body.id)).toEqual({
      ok: true,
      status: 200,
      body: { id: created.body.id },
    })

    expect(
      createVendorReview('VND-003', {
        reviewer: 'Incomplete',
        reviewedOn: '2026-12-01',
        summary: '',
        answers: [{ questionCode: 'Q-01', rating: 5 }],
      }),
    ).toMatchObject({ ok: false, status: 400 })

    expect(getVendor('VND-999')).toMatchObject({ ok: false, status: 404 })
  })
})
