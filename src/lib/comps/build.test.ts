import { describe, expect, it } from 'vitest'
import { buildComps, type Candidate } from './build'
import { NO_SIGNALS } from './rules'
import type { CompSale } from './types'

const candidate = (parcelId: string, saleDate: string, over: Partial<Candidate['sale']> = {}, rest: Partial<Candidate> = {}): Candidate => ({
  sale: { id: `${parcelId}@${saleDate}`, parcelId, pin: '1', address: `${parcelId} Example St`, group: 'retail', useCode: '06', saleDate, price: 1_000_000, grossSF: 5_000, assessed: 800_000, retrievedAt: '2026-12-22', ...over },
  signals: NO_SIGNALS,
  ...rest,
})
const build = (candidates: Candidate[], previous: CompSale[] = [], extra: [string, { saleDate: string; price: number; address: string }][] = []) =>
  buildComps({ candidates, reviews: [], previous, latest: new Map([...candidates.map((c) => [c.sale.parcelId, c.sale] as const), ...extra]) })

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

  it('keeps an earlier sale when the parcel sells again, and counts the ones that go', () => {
    const first = build([candidate('a', '2025-01-01'), candidate('b', '2025-01-01', { price: 700_000 })]).sales
    const { sales, coverage } = build([candidate('a', '2026-06-01', { price: 1_500_000 }), candidate('b', '2025-01-01', { price: 0 })], first)
    expect(sales.map((s) => s.id)).toEqual(['a@2026-06-01', 'a@2025-01-01'])
    expect(coverage).toMatchObject({ keptFromEarlier: 1, withdrawn: 1 })
  })

  it('points out a price and date that another parcel shares', () => {
    const { coverage } = build([candidate('a', '2025-01-01')], [], [['z', { saleDate: '2025-01-01', price: 1_000_000, address: '9 Sample Ave' }]])
    expect(coverage.samePriceAndDate.map((s) => [s.address, s.others])).toEqual([['a Example St', ['9 Sample Ave']]])
  })
})
