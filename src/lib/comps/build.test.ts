import { describe, expect, it } from 'vitest'
import { buildComps, type Candidate, type RecordedPrice } from './build'
import { NO_SIGNALS } from './rules'
import type { CompReview, CompSale, RecordConflict, ReviewSale } from './types'

const candidate = (parcelId: string, saleDate: string, over: Partial<Candidate['sale']> = {}, rest: Partial<Candidate> = {}): Candidate => ({
  sale: { id: `${parcelId}@${saleDate}`, parcelId, pin: '1', address: `${parcelId} Example St`, group: 'retail', typedBy: { from: 'city-2023-file', year: 2023, building: '17 - Store' }, origin: 'parcel-layer', useCode: '06', saleDate, price: 1_000_000, grossSF: 5_000, assessed: 800_000, retrievedAt: '2026-12-22', ...over },
  signals: NO_SIGNALS,
  ...rest,
})
type Snapshot = { sales: CompSale[]; review: ReviewSale[] }
const build = (candidates: Candidate[], { previous = { sales: [], review: [] }, others = [], decisions = [], conflicts = [] }: { previous?: Snapshot; others?: RecordedPrice[]; decisions?: CompReview[]; conflicts?: RecordConflict[] } = {}) =>
  buildComps({
    candidates,
    decisions,
    conflicts,
    previous,
    latest: new Map(candidates.filter((c) => c.sale.origin === 'parcel-layer').map((c) => [c.sale.parcelId, c.sale] as const)),
    prices: [...candidates.map((c) => c.sale), ...others],
  })
const decide = (id: string, price: number, decision: CompReview['decision']): CompReview => ({ id, address: 'x', price, decision, decidedAt: '2026-12-22', reason: 'Test' })

describe('buildComps', () => {
  it('sorts transfers into comps, review and excluded, newest first', () => {
    const { sales, review, coverage } = build([
      candidate('a', '2025-01-01'),
      candidate('b', '2026-01-01', { price: 900_000 }),
      candidate('c', '2026-02-01', { assessed: undefined }),
      candidate('d', '2026-03-01', { price: 0 }),
    ])
    expect(sales.map((s) => [s.parcelId, s.ratio])).toEqual([['b', 1.13], ['a', 1.25]])
    expect(review.map((s) => [s.parcelId, s.reason])).toEqual([['c', 'no-assessed-value']])
    expect(coverage).toMatchObject({ transfers: 4, excluded: { nominal: 1 }, needsReview: { 'no-assessed-value': 1 }, priced: 3, sellerNotFound: 3 })
  })

  it('scores our rules against the city’s 2024 codes', () => {
    const multi = { ...NO_SIGNALS, sameOwnerOnPlat: true }
    const { coverage } = build([
      candidate('a', '2024-01-01', {}, { cityCode: 'valid' }),
      candidate('b', '2024-01-02', {}, { cityCode: 'valid', signals: multi }),
      candidate('c', '2024-01-03', {}, { cityCode: 'multi-parcel', signals: multi }),
      candidate('d', '2024-01-04'),
    ])
    expect(coverage.cityList).toEqual({ valid: 2, restored: 1, restoredFrom: { 'multi-property': 1 }, multiParcel: 1, multiParcelCaught: 1, passedOurRules: 2, passedNotOnList: 1 })
    expect(coverage.checks).toEqual({ 'city-verified': 2, 'not-on-2024-list': 1 })
  })

  it('keeps an earlier sale when the parcel sells again', () => {
    const previous = build([candidate('a', '2025-01-01'), candidate('b', '2025-02-01', { price: 700_000 })])
    const { sales, coverage } = build([candidate('a', '2026-06-01', { price: 1_500_000 }), candidate('b', '2025-02-01', { price: 0 })], { previous })
    expect(sales.map((s) => s.id)).toEqual(['a@2026-06-01', 'a@2025-01-01'])
    expect(coverage.keptFromEarlier).toBe(1)
  })

  it('marks a sale whose records conflict, and still does once the parcel sells again', () => {
    const conflicts = [{ id: 'a@2025-01-01', address: 'x', price: 1_000_000, decidedAt: '2026-12-22', reason: 'Test' }]
    const first = build([candidate('a', '2025-01-01'), candidate('b', '2025-02-01')], { conflicts })
    expect(first.sales.map((s) => [s.id, s.conflict])).toEqual([['b@2025-02-01', undefined], ['a@2025-01-01', 'Test']])
    expect(first.coverage.groups.retail).toMatchObject({ listed: 2, conflicts: 1 })
    const later = build([candidate('a', '2026-06-01', { price: 1_500_000 })], { previous: first, conflicts })
    expect(later.sales.map((s) => [s.id, s.conflict])).toEqual([['a@2026-06-01', undefined], ['b@2025-02-01', undefined], ['a@2025-01-01', 'Test']])
  })

  it('sends both sides of a shared price and date to review, naming the other parcel and its deed', () => {
    const { sales, review } = build([candidate('a', '2025-01-01'), candidate('b', '2025-01-01', {}, { cityCode: 'valid' }), candidate('c', '2025-01-02')], {
      others: [{ parcelId: 'z', saleDate: '2025-01-02', price: 1_000_000, address: '9 Sample Ave', book: '1', page: '2' }],
    })
    expect(sales).toEqual([])
    expect(review.map((s) => [s.parcelId, s.reason, s.twins])).toEqual([
      ['c', 'same-price-and-date', [{ address: '9 Sample Ave', book: '1', page: '2' }]],
      ['a', 'same-price-and-date', [{ address: 'b Example St' }]],
      ['b', 'same-price-and-date', [{ address: 'a Example St' }]],
    ])
  })

  it('counts what typed each comp, and lists the ones changed since 2023', () => {
    const typed = (id: string, day: string, over: Partial<CompSale>) => candidate(id, day, over)
    const untyped = { group: 'commercial-untyped' as const }
    const changed = { from: 'use-code' as const, year: 2025, building: '17 - Store', changed: { grossSF: 400 } }
    const { coverage } = build([
      typed('a', '2025-01-01', {}),
      typed('b', '2025-01-02', { ...untyped, typedBy: changed }),
      typed('c', '2025-01-03', { ...untyped, typedBy: { from: 'city-2024-list', year: 2024, building: '24 - Parking Gara' } }),
      typed('d', '2025-01-04', { ...untyped, unit: '2A', typedBy: { from: 'use-code', year: 2025 } }),
      typed('e', '2025-01-05', { price: 0, ...untyped, typedBy: changed }),
      typed('f', '2025-01-06', { group: 'mixed-use', typedBy: changed }),
    ])
    expect(coverage.typing.by).toEqual({ 'city-2023-file': 1, 'use-code-changed': 1, changed: 1, 'other-use': 1, 'no-type': 1 })
    expect(coverage.typing.unitsWithoutType).toBe(1)
    expect(coverage.typing.changed.map((s) => s.address)).toEqual(['f Example St', 'b Example St'])
  })

  it('doesn’t take one parcel recorded in both city layers for two', () => {
    const c = candidate('a', '2024-01-01', {}, { cityCode: 'valid' })
    expect(build([c], { others: [{ parcelId: 'a', saleDate: '2024-01-01', price: 1_000_000, address: 'A' }] }).sales).toHaveLength(1)
  })

  it('counts the 2024 list’s own sales apart from the layer’s transfers', () => {
    const listed = (id: string, day: string, rest: Partial<Candidate> = {}) => candidate(id, day, { origin: 'city-2024-list', assessed: undefined }, { cityCode: 'valid', ...rest })
    const { sales, coverage } = build([candidate('a', '2026-01-01'), listed('a', '2024-01-01'), listed('b', '2024-01-02', { residentialNow: true })])
    expect(sales.map((s) => s.id)).toEqual(['a@2026-01-01', 'a@2024-01-01'])
    expect(coverage).toMatchObject({ transfers: 1, fromCityList: { found: 2, added: 1, review: 0, excluded: { residential: 1 } }, cityList: { valid: 0 } })
  })

  it('applies decisions, and keeps applying them once the city’s layer moves on', () => {
    const decisions = [decide('a@2025-01-01', 1_000_000, 'hold'), decide('b@2025-02-01', 100_000, 'approve'), decide('c@2025-03-01', 1_000_000, 'reject')]
    const first = [candidate('a', '2025-01-01'), candidate('b', '2025-02-01', { price: 100_000 }), candidate('c', '2025-03-01')]
    const previous = build(first, { decisions })
    expect([previous.sales, previous.review].map((l) => l.map((s) => s.id))).toEqual([['b@2025-02-01'], ['a@2025-01-01']])
    expect(previous.review[0].held).toBe('Test')

    // All three parcels sell again, and the analyst now rejects b.
    const later = ['a', 'b', 'c'].map((id, i) => candidate(id, `2026-06-0${i + 1}`, { price: 1_500_000 }))
    const next = build(later, { previous, decisions: [decisions[0], decide('b@2025-02-01', 100_000, 'reject'), decisions[2]] })
    expect(next.sales.map((s) => s.id)).toEqual(['c@2026-06-03', 'b@2026-06-02', 'a@2026-06-01'])
    expect(next.review.map((s) => s.id)).toEqual(['a@2025-01-01'])
  })
})
