import { describe, expect, it } from 'vitest'
import {
  cisCatalog,
  createAssessment,
  createEvidence,
  csfCatalog,
  deleteAssessment,
  deleteEvidence,
  exportAuditCsv,
  getControl,
  listControls,
  updateAssessment,
  updateEvidence,
} from '../server/api.ts'
import { groupControls, localTodayIso, type LibraryControl } from '../shared/models.ts'

describe('control library', () => {
  it('loads the NIST and CIS catalogs and the seeded library', () => {
    const csf = listControls('csf')
    const cis = listControls('cis')
    expect(csf.ok).toBe(true)
    expect(cis.ok).toBe(true)
    if (!csf.ok || !cis.ok) return

    expect(csf.body.stats).toEqual({
      csfFunctions: 6,
      csfCategories: 22,
      csfSubcategories: 106,
      cisControls: 18,
      cisSafeguards: 153,
      controls: 28,
      mappings: 39,
      assessments: 12,
      evidence: 15,
      staleControls: 3,
    })
    expect(csf.body.controls).toHaveLength(28)
    expect(cis.body.controls.map((control) => control.code)).toEqual(csf.body.controls.map((control) => control.code))
    expect(csf.body.controls.reduce((sum, control) => sum + control.mappings.length, 0)).toBe(39)

    for (const control of csf.body.controls) {
      expect(control.owner.trim()).not.toBe('')
      expect(['not_started', 'in_progress', 'implemented', 'needs_review']).toContain(control.status)
      expect(control.reviewDue).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(typeof control.stale).toBe('boolean')
      expect(control.stale).toBe(control.reviewDue < localTodayIso())
      expect(control.mappings.length).toBeGreaterThan(0)
    }

    const staleCodes = csf.body.controls.filter((control) => control.stale).map((control) => control.code).sort()
    expect(staleCodes).toEqual(['CTL-004', 'CTL-013', 'CTL-020'])
  })

  it('returns a control with both sides of each mapping plus assessments and evidence', () => {
    const result = getControl('CTL-007')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.body.owner).toBe('Security Engineering')
    expect(result.body.status).toBe('implemented')
    expect(result.body.reviewDue).toBe('2027-07-01')
    expect(result.body.stale).toBe(false)
    expect(result.body.mappings.map((mapping) => [mapping.csfCode, mapping.cisCode])).toEqual([
      ['PR.DS-01', '3.11'],
      ['PR.DS-02', '3.10'],
    ])
    expect(result.body.mappings[0]?.functionCode).toBe('PR')
    expect(result.body.mappings[0]?.cisControlNumber).toBe(3)
    expect(result.body.assessments.length).toBeGreaterThan(0)
    expect(result.body.evidence.length).toBeGreaterThan(0)
    expect(result.body.assessmentCount).toBe(result.body.assessments.length)
    expect(result.body.evidenceCount).toBe(result.body.evidence.length)
  })

  it('rejects an unknown framework and an unknown control', () => {
    expect(listControls('iso')).toEqual({ ok: false, status: 400, error: 'Framework must be csf or cis.' })
    expect(getControl('CTL-999').ok).toBe(false)
    if (getControl('CTL-999').ok) return
    expect(getControl('CTL-999')).toMatchObject({ ok: false, status: 404 })
    expect(getControl('not a code')).toMatchObject({ ok: false, status: 400 })
  })

  it('groups one control under each framework area it maps to', () => {
    const listed = listControls('csf')
    expect(listed.ok).toBe(true)
    if (!listed.ok) return
    const logging = listed.body.controls.find((control) => control.code === 'CTL-014')
    expect(logging).toBeDefined()
    if (!logging) return
    const csfGroups = groupControls('csf', [logging]).map((group) => group.id)
    const cisGroups = groupControls('cis', [logging]).map((group) => group.id)
    expect(csfGroups).toEqual(['PR', 'DE'])
    expect(cisGroups).toEqual(['8'])
  })

  it('keeps CIS safeguard text to a short title and an Atlas summary', () => {
    const catalog = cisCatalog()
    expect(catalog.ok).toBe(true)
    if (!catalog.ok) return
    expect(catalog.body.controls).toHaveLength(18)
    const safeguards = catalog.body.controls.flatMap((control) => control.safeguards)
    expect(safeguards).toHaveLength(153)
    for (const safeguard of safeguards) {
      expect(safeguard.title.length).toBeLessThanOrEqual(130)
      expect(safeguard.summary.startsWith('Atlas summary:')).toBe(true)
      expect(safeguard.summary).not.toContain('bi-annually')
    }
  })

  it('loads every CSF function, category, and subcategory', () => {
    const catalog = csfCatalog()
    expect(catalog.ok).toBe(true)
    if (!catalog.ok) return
    expect(catalog.body.functions.map((fn) => fn.code)).toEqual(['GV', 'ID', 'PR', 'DE', 'RS', 'RC'])
    const categories = catalog.body.functions.flatMap((fn) => fn.categories)
    const subcategories = categories.flatMap((category) => category.subcategories)
    expect(categories).toHaveLength(22)
    expect(subcategories).toHaveLength(106)
    expect(subcategories[0]).toMatchObject({
      code: 'GV.OC-01',
      title: 'The organizational mission is understood and informs cybersecurity risk management',
    })
  })
})

describe('assessments and evidence', () => {
  it('supports assessment CRUD for a control', () => {
    const created = createAssessment('CTL-003', {
      result: 'partial',
      assessor: 'Test Assessor',
      assessedOn: '2026-12-01',
    })
    expect(created.ok).toBe(true)
    if (!created.ok) return
    expect(created.status).toBe(201)
    expect(created.body).toMatchObject({
      controlCode: 'CTL-003',
      result: 'partial',
      assessor: 'Test Assessor',
      assessedOn: '2026-12-01',
    })

    const updated = updateAssessment(created.body.id, {
      result: 'pass',
      assessor: 'Updated Assessor',
      assessedOn: '2026-12-02',
    })
    expect(updated.ok).toBe(true)
    if (!updated.ok) return
    expect(updated.body).toMatchObject({
      id: created.body.id,
      result: 'pass',
      assessor: 'Updated Assessor',
      assessedOn: '2026-12-02',
    })

    const detail = getControl('CTL-003')
    expect(detail.ok).toBe(true)
    if (!detail.ok) return
    expect(detail.body.assessments.some((assessment) => assessment.id === created.body.id)).toBe(true)

    const removed = deleteAssessment(created.body.id)
    expect(removed).toEqual({ ok: true, status: 200, body: { id: created.body.id } })
    const afterDelete = getControl('CTL-003')
    expect(afterDelete.ok).toBe(true)
    if (!afterDelete.ok) return
    expect(afterDelete.body.assessments.every((assessment) => assessment.id !== created.body.id)).toBe(true)
  })

  it('supports evidence CRUD and rejects invalid payloads', () => {
    expect(createEvidence('CTL-003', { label: '', type: 'file', reference: 'x', collectedOn: '2026-12-01' }).ok).toBe(
      false,
    )
    expect(createAssessment('CTL-999', { result: 'pass', assessor: 'A', assessedOn: '2026-12-01' })).toMatchObject({
      ok: false,
      status: 404,
    })

    const created = createEvidence('CTL-003', {
      label: 'Unit test evidence',
      type: 'link',
      reference: 'https://example.test/evidence',
      collectedOn: '2026-12-03',
    })
    expect(created.ok).toBe(true)
    if (!created.ok) return

    const updated = updateEvidence(created.body.id, {
      label: 'Updated evidence',
      type: 'file',
      reference: 'evidence/updated.txt',
      collectedOn: '2026-12-04',
    })
    expect(updated.ok).toBe(true)
    if (!updated.ok) return
    expect(updated.body).toMatchObject({
      id: created.body.id,
      label: 'Updated evidence',
      type: 'file',
      reference: 'evidence/updated.txt',
      collectedOn: '2026-12-04',
    })

    expect(deleteEvidence(created.body.id)).toEqual({ ok: true, status: 200, body: { id: created.body.id } })
  })

  it('exports an audit CSV with control status and evidence index', () => {
    const csv = exportAuditCsv()
    expect(csv.ok).toBe(true)
    if (!csv.ok) return
    const lines = csv.body.trim().split('\n')
    expect(lines[0]).toBe(
      [
        'control_code',
        'control_title',
        'owner',
        'status',
        'review_due',
        'stale',
        'latest_assessment_result',
        'latest_assessor',
        'latest_assessed_on',
        'evidence_id',
        'evidence_label',
        'evidence_type',
        'evidence_reference',
        'evidence_collected_on',
      ].join(','),
    )
    expect(csv.body).toContain('CTL-001,')
    expect(csv.body).toContain('Hardware inventory export')
    expect(csv.body).toContain(',yes,')
    expect(csv.body).toContain('CTL-004,')
    expect(lines.length).toBeGreaterThan(28)
  })
})

describe('groupControls', () => {
  it('lists a control once inside a single function', () => {
    const control = sample('CTL-001', [
      mapping('ID.AM-01', 'ID', 'Identify', 1, '1.1'),
      mapping('ID.AM-02', 'ID', 'Identify', 2, '2.1'),
    ])
    const groups = groupControls('csf', [control])
    expect(groups).toHaveLength(1)
    expect(groups[0]?.controls).toHaveLength(1)
  })
})

function sample(code: string, mappings: LibraryControl['mappings']): LibraryControl {
  return {
    code,
    title: 'Sample',
    summary: 'Sample summary.',
    owner: 'GRC',
    status: 'not_started',
    reviewDue: '2027-01-01',
    stale: false,
    assessmentCount: 0,
    evidenceCount: 0,
    mappings,
  }
}

function mapping(
  csfCode: string,
  functionCode: string,
  functionName: string,
  cisControlNumber: number,
  cisCode: string,
): LibraryControl['mappings'][number] {
  return {
    note: 'Sample note.',
    csfCode,
    csfTitle: 'Outcome',
    categoryCode: csfCode.split('-')[0] ?? csfCode,
    categoryName: 'Category',
    functionCode,
    functionName,
    cisCode,
    cisTitle: 'Safeguard',
    cisControlNumber,
    cisControlTitle: 'Control',
  }
}
