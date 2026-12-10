import { afterEach, describe, expect, it } from 'vitest'
import {
  deletePolicy,
  draftPolicy,
  draftPolicyLocally,
  getPolicy,
  listPolicies,
  reviewPolicy,
} from '../server/policy.ts'

const previousProvider = process.env.GRC_POLICY_PROVIDER
const previousKey = process.env.GEMINI_API_KEY

afterEach(() => {
  if (previousProvider === undefined) delete process.env.GRC_POLICY_PROVIDER
  else process.env.GRC_POLICY_PROVIDER = previousProvider
  if (previousKey === undefined) delete process.env.GEMINI_API_KEY
  else process.env.GEMINI_API_KEY = previousKey
})

describe('policy assistant', () => {
  it('loads seeded drafts and approved policies with control links', () => {
    const listed = listPolicies()
    expect(listed.ok).toBe(true)
    if (!listed.ok) return

    expect(listed.body.stats).toMatchObject({
      total: 2,
      draft: 1,
      approved: 1,
      rejected: 0,
    })
    expect(listed.body.policies).toHaveLength(2)

    const draft = listed.body.policies.find((policy) => policy.status === 'draft')
    const approved = listed.body.policies.find((policy) => policy.status === 'approved')
    expect(draft).toMatchObject({
      topic: 'Access Control',
      source: 'local_fallback',
      requiresHumanApproval: true,
    })
    expect(draft?.controls.map((control) => control.code).sort()).toEqual(['CTL-007', 'CTL-008'])
    expect(approved).toMatchObject({
      topic: 'Incident Response',
      reviewedBy: 'GRC Lead',
      requiresHumanApproval: false,
    })
    expect(approved?.controls.map((control) => control.code)).toEqual(['CTL-020'])
  })

  it('drafts with the local fallback as draft-only and requires human review', async () => {
    process.env.GRC_POLICY_PROVIDER = 'local'
    delete process.env.GEMINI_API_KEY

    const created = await draftPolicy({
      topic: 'Acceptable Use',
      audience: 'All workforce members',
      createdBy: 'Tester',
      controlCodes: ['CTL-001'],
    })
    expect(created.ok).toBe(true)
    if (!created.ok) return
    expect(created.status).toBe(201)
    expect(created.body).toMatchObject({
      status: 'draft',
      source: 'local_fallback',
      model: 'local-template-v1',
      requiresHumanApproval: true,
      createdBy: 'Tester',
    })
    expect(created.body.body).toContain('requires human approval')
    expect(created.body.controls.map((control) => control.code)).toEqual(['CTL-001'])

    const blocked = await draftPolicy({
      topic: 'Should Stay Draft',
      audience: 'Staff',
      createdBy: 'Tester',
      controlCodes: ['CTL-001'],
      status: 'approved',
    })
    expect(blocked).toMatchObject({
      ok: false,
      status: 400,
    })
    if (blocked.ok) return
    expect(blocked.error).toMatch(/draft-only/i)

    const approved = reviewPolicy(created.body.id, {
      decision: 'approve',
      reviewedBy: 'GRC Lead',
      reviewedOn: '2026-12-09',
      note: 'Looks good for publication.',
    })
    expect(approved.ok).toBe(true)
    if (!approved.ok) return
    expect(approved.body).toMatchObject({
      status: 'approved',
      reviewedBy: 'GRC Lead',
      reviewedOn: '2026-12-09',
      reviewNote: 'Looks good for publication.',
      requiresHumanApproval: false,
    })

    expect(reviewPolicy(created.body.id, {
      decision: 'reject',
      reviewedBy: 'Someone',
    })).toMatchObject({ ok: false, status: 400 })

    expect(deletePolicy(created.body.id)).toEqual({
      ok: true,
      status: 200,
      body: { id: created.body.id },
    })
    expect(getPolicy(created.body.id)).toMatchObject({ ok: false, status: 404 })
  })

  it('rejects drafts through human review and keeps the local template deterministic', async () => {
    process.env.GRC_POLICY_PROVIDER = 'local'

    const created = await draftPolicy({
      topic: 'Remote Access',
      audience: 'VPN users',
      createdBy: 'Tester',
      controlCodes: ['CTL-007'],
    })
    expect(created.ok).toBe(true)
    if (!created.ok) return

    const rejected = reviewPolicy(created.body.id, {
      decision: 'reject',
      reviewedBy: 'Reviewer',
      reviewedOn: '2026-12-09',
      note: 'Needs stronger MFA wording.',
    })
    expect(rejected.ok).toBe(true)
    if (!rejected.ok) return
    expect(rejected.body).toMatchObject({
      status: 'rejected',
      reviewedBy: 'Reviewer',
      requiresHumanApproval: false,
    })

    const local = draftPolicyLocally(
      { topic: 'Backup', audience: 'IT operations' },
      [{ code: 'CTL-012', title: 'Backup retention' }],
    )
    expect(local).toMatchObject({
      title: 'Backup Policy',
      source: 'local_fallback',
      model: 'local-template-v1',
    })
    expect(local.body).toContain('CTL-012: Backup retention')
    expect(local.body).toContain('DRAFT')

    expect(deletePolicy(created.body.id)).toEqual({
      ok: true,
      status: 200,
      body: { id: created.body.id },
    })
  })
})
