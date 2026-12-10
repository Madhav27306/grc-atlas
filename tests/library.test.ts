import { describe, expect, it } from 'vitest'
import { cisCatalog, csfCatalog, getControl, listControls } from '../server/api.ts'
import { groupControls, type LibraryControl } from '../shared/models.ts'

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
    })
    expect(csf.body.controls).toHaveLength(28)
    expect(cis.body.controls.map((control) => control.code)).toEqual(csf.body.controls.map((control) => control.code))
    expect(csf.body.controls.reduce((sum, control) => sum + control.mappings.length, 0)).toBe(39)

    for (const control of csf.body.controls) {
      expect(control.owner.trim()).not.toBe('')
      expect(['not_started', 'in_progress', 'implemented', 'needs_review']).toContain(control.status)
      expect(control.reviewDue).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(control.mappings.length).toBeGreaterThan(0)
    }
  })

  it('returns a control with both sides of each mapping', () => {
    const result = getControl('CTL-007')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.body.owner).toBe('Security Engineering')
    expect(result.body.status).toBe('implemented')
    expect(result.body.reviewDue).toBe('2027-07-01')
    expect(result.body.mappings.map((mapping) => [mapping.csfCode, mapping.cisCode])).toEqual([
      ['PR.DS-01', '3.11'],
      ['PR.DS-02', '3.10'],
    ])
    expect(result.body.mappings[0]?.functionCode).toBe('PR')
    expect(result.body.mappings[0]?.cisControlNumber).toBe(3)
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
