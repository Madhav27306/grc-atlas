import { describe, expect, it } from 'vitest'
import {
  changeRemediationStatus,
  createRemediation,
  deleteRemediation,
  getDashboard,
  getRemediation,
  listRemediations,
  updateRemediation,
} from '../server/remediations.ts'
import { isOpenRemediationStatus, localTodayIso } from '../shared/models.ts'

describe('remediation tracker', () => {
  it('loads seeded remediations with overdue flags and status history', () => {
    const listed = listRemediations()
    expect(listed.ok).toBe(true)
    if (!listed.ok) return

    expect(listed.body.stats).toMatchObject({
      total: 8,
      open: 6,
      overdue: 4,
      resolved: 1,
      accepted: 1,
    })
    expect(listed.body.stats.bySeverity).toEqual({
      critical: 1,
      high: 3,
      medium: 3,
      low: 1,
    })

    const overdueCodes = listed.body.remediations.filter((item) => item.overdue).map((item) => item.code).sort()
    expect(overdueCodes).toEqual(['REM-001', 'REM-003', 'REM-004', 'REM-005'])

    const today = localTodayIso()
    for (const item of listed.body.remediations) {
      expect(item.history.length).toBeGreaterThan(0)
      expect(item.history[item.history.length - 1]?.toStatus).toBe(item.status)
      expect(item.overdue).toBe(isOpenRemediationStatus(item.status) && item.dueDate < today)
    }

    const detail = getRemediation('REM-003')
    expect(detail.ok).toBe(true)
    if (!detail.ok) return
    expect(detail.body.status).toBe('blocked')
    expect(detail.body.overdue).toBe(true)
    expect(detail.body.history.map((entry) => entry.toStatus)).toEqual(['open', 'in_progress', 'blocked'])
    expect(detail.body.assessmentResult).toBe('partial')
  })

  it('records every status change in history and supports CRUD', () => {
    const created = createRemediation({
      code: 'REM-900',
      title: 'Test remediation',
      summary: 'Created by unit test.',
      controlCode: 'CTL-001',
      assessmentId: null,
      severity: 'low',
      owner: 'GRC',
      dueDate: '2027-06-01',
      status: 'open',
      createdOn: '2026-12-09',
      changedBy: 'Tester',
      historyNote: 'Opened in test.',
    })
    expect(created.ok).toBe(true)
    if (!created.ok) return
    expect(created.status).toBe(201)
    expect(created.body.history).toHaveLength(1)
    expect(created.body.history[0]).toMatchObject({
      fromStatus: null,
      toStatus: 'open',
      changedBy: 'Tester',
    })

    const progressed = changeRemediationStatus('REM-900', {
      status: 'in_progress',
      changedBy: 'Tester',
      changedOn: '2026-12-10',
      note: 'Work started.',
    })
    expect(progressed.ok).toBe(true)
    if (!progressed.ok) return
    expect(progressed.body.status).toBe('in_progress')
    expect(progressed.body.history).toHaveLength(2)
    expect(progressed.body.history[1]).toMatchObject({
      fromStatus: 'open',
      toStatus: 'in_progress',
      note: 'Work started.',
    })

    const updated = updateRemediation('REM-900', {
      code: 'REM-900',
      title: 'Test remediation updated',
      summary: 'Updated summary.',
      controlCode: 'CTL-001',
      assessmentId: null,
      severity: 'medium',
      owner: 'Security',
      dueDate: '2026-01-01',
      status: 'blocked',
      changedBy: 'Tester',
      changedOn: '2026-12-11',
      historyNote: 'Blocked on dependency.',
    })
    expect(updated.ok).toBe(true)
    if (!updated.ok) return
    expect(updated.body).toMatchObject({
      title: 'Test remediation updated',
      severity: 'medium',
      status: 'blocked',
      overdue: true,
    })
    expect(updated.body.history).toHaveLength(3)
    expect(updated.body.history[2]).toMatchObject({
      fromStatus: 'in_progress',
      toStatus: 'blocked',
      note: 'Blocked on dependency.',
    })

    expect(changeRemediationStatus('REM-900', {
      status: 'blocked',
      changedBy: 'Tester',
      changedOn: '2026-12-12',
    })).toMatchObject({ ok: false, status: 400 })

    expect(deleteRemediation('REM-900')).toEqual({ ok: true, status: 200, body: { code: 'REM-900' } })
    expect(getRemediation('REM-900')).toMatchObject({ ok: false, status: 404 })
  })
})

describe('dashboard', () => {
  it('summarizes controls, remediations, vendors, and stale controls', () => {
    const dashboard = getDashboard()
    expect(dashboard.ok).toBe(true)
    if (!dashboard.ok) return

    expect(dashboard.body.controlsByStatus.not_started + dashboard.body.controlsByStatus.in_progress + dashboard.body.controlsByStatus.implemented + dashboard.body.controlsByStatus.needs_review).toBe(28)
    expect(dashboard.body.staleControls).toBe(3)
    expect(dashboard.body.remediations).toMatchObject({
      total: 8,
      open: 6,
      overdue: 4,
      resolved: 1,
      accepted: 1,
    })
    expect(dashboard.body.vendorsByTier).toEqual({
      low: 3,
      medium: 1,
      high: 1,
      unreviewed: 1,
    })
  })
})
