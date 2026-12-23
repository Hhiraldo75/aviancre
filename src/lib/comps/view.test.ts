import { describe, expect, it } from 'vitest'
import type { CompSale } from './types'
import { compSections, medianText, sizeNote } from './view'

const sale = (id: string, over: Partial<CompSale> = {}): CompSale => ({
  id,
  parcelId: id,
  pin: '1',
  address: `${id} Example St`,
  group: 'retail',
  typedBy: { from: 'city-2023-file', year: 2023, building: '17 - Store' },
  origin: 'parcel-layer',
  useCode: '06',
  saleDate: '2026-01-01',
  price: 1_000_000,
  grossSF: 5_000,
  check: 'passed-checks',
  neighborhood: 'Federal Hill',
  point: [-71.425, 41.823],
  retrievedAt: '2026-12-22',
  ...over,
})
const retail = { assetType: 'retail', submarket: 'federal-hill' } as const

describe('comps for a property', () => {
  it('list its own type, same submarket first and then newest', () => {
    const sales = [sale('a', { neighborhood: 'Elmhurst', saleDate: '2026-09-01' }), sale('b', { saleDate: '2024-01-01' }), sale('c'), sale('d', { group: 'office' })]
    const [own] = compSections(sales, retail, '2026-10-04')
    expect(own.rows.map((r) => [r.sale.id, r.sameSubmarket])).toEqual([
      ['c', true],
      ['b', true],
      ['a', false],
    ])
  })

  it('keep untyped commercial sales apart from office and retail, and off other types', () => {
    const sales = [...'abcde'].map((id) => sale(id)).concat(sale('u', { group: 'commercial-untyped', price: 99_000_000 }))
    const [own, untyped] = compSections(sales, retail, '2026-10-04')
    expect(own.stats.combined).toEqual({ count: 5, median: 200 })
    expect([untyped.label, untyped.rows.length]).toEqual(['Commercial, type not recorded', 1])
    expect(compSections(sales, { assetType: 'multifamily' }, '2026-10-04').map((s) => s.group)).toEqual(['multifamily'])
  })

  it('stop at the analysis date, in the list and the medians', () => {
    const [own] = compSections([sale('a', { saleDate: '2026-10-05' }), sale('b', { saleDate: '2026-10-04' })], retail, '2026-10-04')
    expect([own.rows.length, own.stats.listed]).toEqual([1, 1])
  })

  it('give the source and year of the type', () => {
    const [own] = compSections([sale('a')], retail, '2026-10-04')
    expect(own.rows[0].typeNote).toBe('Store (city’s 2023 parcel file)')
  })

  it('mark a building whose size changed, unless the 2024 list gives its size at the sale', () => {
    const retail = { group: 'retail' } as const
    expect(sizeNote(retail)).toBeUndefined()
    expect(sizeNote({ ...retail, sizeChange: { in2023: 2_378, now: 8_192, used: 'now' } })).toEqual({ text: 'Building size changed since 2023 · not in $/SF medians', inMedians: false })
    expect(sizeNote({ ...retail, sizeChange: { in2023: 3_996, now: 4_396, used: 'list' } })).toEqual({ text: 'SF at the sale, from the city’s 2024 list; now 4,396 SF', inMedians: true })
    expect(sizeNote({ ...retail, conflict: 'Test', sizeChange: { in2023: 3_996, now: 4_396, used: 'list' } })).toBeUndefined()
  })

  it('say when changed apartments are out of the per-unit medians too', () => {
    const text = (units2023: number, used: 'list' | 'now') => sizeNote({ group: 'multifamily', units: 9, sizeChange: { in2023: 2_378, now: 8_192, used, units2023 } })?.text
    expect(text(1, 'now')).toBe('Building size changed since 2023 · not in medians')
    expect(text(9, 'now')).toBe('Building size changed since 2023 · not in $/SF medians')
    expect(text(1, 'list')).toBe('SF at the sale, from the city’s 2024 list; now 8,192 SF. Unit count changed: not in per-unit medians')
  })

  it('say where each record comes from and whether it counts', () => {
    const sales = [
      sale('a', { origin: 'city-2024-list', check: 'city-verified', saleDate: '2024-03-01' }),
      sale('b', { book: '14', page: '2', check: 'not-on-2024-list', saleDate: '2024-02-01' }),
    ]
    const [own] = compSections(sales, retail, '2026-10-04')
    expect(own.rows.map((r) => [r.label, r.source, r.inMedians])).toEqual([
      ['City-verified', 'City’s 2024 valid-sales list', true],
      ["Not on the city's 2024 list", 'City parcel layer · deed 14/2', false],
    ])
  })
})

describe('median text', () => {
  const text = (count: number, median: number | null) => medianText({ count, median }, (n) => `$${n}`)

  it('always gives the count, and warns when it is small', () => {
    expect(text(16, 147)).toEqual({ value: '$147', hint: '16 sales', few: false })
    expect(text(6, 39)).toEqual({ value: '$39', hint: 'Rests on only 6 sales', few: true })
    expect(text(1, null)).toEqual({ value: '—', hint: 'Only 1 sale; a median needs 5', few: true })
    expect(text(0, null)).toEqual({ value: '—', hint: 'No sales', few: false })
  })
})
