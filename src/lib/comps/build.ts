import type { ISODate } from '../../types'
import { classifySale, CITY_LIST_YEAR, keepHistory, NOMINAL_PRICE, ourRules, saleRatio, type CityCode, type ExcludeReason, type SaleSignals } from './rules'
import { COMP_GROUPS, groupStats } from './stats'
import type { CompsCoverage } from './report'
import type { CompReview, CompSale, ReviewSale } from './types'

/** One commercial transfer from the parcel layer, with what the refresh found out about it. No names. */
export interface Candidate {
  sale: Omit<CompSale, 'check' | 'ratio'>
  signals: SaleSignals
  cityCode?: CityCode
  /** How the OpenStreetMap tags typed a commercial-coded sale. */
  osmTyping?: 'typed' | 'no-tags' | 'no-majority' | 'not-in-snapshot'
  /** Whether an earlier tax roll names a different owner, so the surname check could run. */
  sellerFound?: boolean
}

const count = <T extends string>(keys: T[]) => keys.reduce<Partial<Record<T, number>>>((r, k) => ({ ...r, [k]: (r[k] ?? 0) + 1 }), {})

/** Sorts every transfer into kept, needs review and excluded, keeps earlier sales, and counts it all. */
export function buildComps(input: {
  candidates: Candidate[]
  reviews: CompReview[]
  /** The committed snapshot's sales. */
  previous: CompSale[]
  /** Latest transfer of every parcel in the layer, by parcel id. */
  latest: Map<string, { saleDate: ISODate; price: number; address: string }>
}): { sales: CompSale[]; review: ReviewSale[]; coverage: CompsCoverage } {
  const reviews = new Map(input.reviews.map((r) => [r.id, r]))
  const results = input.candidates.map((c) => ({ ...c, outcome: classifySale(c.sale, c.signals, c.cityCode, reviews.get(c.sale.id)) }))
  const withRatio = (s: Candidate['sale']) => {
    const ratio = saleRatio(s)
    return ratio === undefined ? s : { ...s, ratio: Math.round(ratio * 100) / 100 }
  }

  const kept = results.flatMap(({ sale, outcome }): CompSale[] => (outcome.status === 'kept' ? [{ ...withRatio(sale), check: outcome.check }] : []))
  const history = keepHistory(input.previous, input.latest)
  const byDate = (a: { saleDate: string; id: string }, b: { saleDate: string; id: string }) => b.saleDate.localeCompare(a.saleDate) || a.id.localeCompare(b.id)
  const sales = [...kept, ...history].sort(byDate)
  const review = results
    .flatMap(({ sale, outcome }): ReviewSale[] => (outcome.status === 'review' ? [{ ...withRatio(sale), reason: outcome.reason }] : []))
    .sort(byDate)

  const twins = new Map<string, string[]>()
  for (const [parcelId, t] of input.latest) if (t.price >= NOMINAL_PRICE) twins.set(`${t.saleDate}@${t.price}`, [...(twins.get(`${t.saleDate}@${t.price}`) ?? []), parcelId])

  const priced = results.filter((r) => r.sale.price >= NOMINAL_PRICE)
  const flagged = priced.filter(({ signals: s }) => s.sameOwnerOnPlat || s.sharedDeed || s.adjoiningOtherPlat)
  const verdict = (r: Candidate) => {
    const ours = ourRules(r.sale, r.signals)
    return ours === null ? 'passed' : ours.status === 'review' ? 'review' : ours.reason
  }
  const inListYear = priced.filter((r) => r.sale.saleDate.startsWith(CITY_LIST_YEAR) && r.sale.grossSF > 0)
  const passed = inListYear.filter((r) => verdict(r) === 'passed')
  const valid = inListYear.filter((r) => r.cityCode === 'valid')
  const multi = inListYear.filter((r) => r.cityCode === 'multi-parcel')
  const commercial = sales.filter((s) => ['office', 'retail', 'commercial-untyped'].includes(s.group))

  const coverage: CompsCoverage = {
    transfers: results.length,
    excluded: count(results.flatMap((r): ExcludeReason[] => (r.outcome.status === 'excluded' ? [r.outcome.reason] : []))),
    needsReview: count(review.map((r) => r.reason)),
    checks: count(sales.map((s) => s.check)),
    byYear: Object.fromEntries(
      [...new Set(sales.map((s) => s.saleDate.slice(0, 4)))].sort().map((y) => [y, count(sales.filter((s) => s.saleDate.startsWith(y)).map((s) => s.check))]),
    ),
    multiProperty: {
      flagged: flagged.length,
      sameOwnerOnPlat: flagged.filter((r) => r.signals.sameOwnerOnPlat).length,
      sharedDeed: flagged.filter((r) => r.signals.sharedDeed).length,
      adjoiningOtherPlat: flagged.filter((r) => r.signals.adjoiningOtherPlat).length,
      onlyNewChecks: flagged.filter((r) => !r.signals.sameOwnerOnPlat).length,
    },
    cityList: {
      restored: valid.filter((r) => verdict(r) !== 'passed').length,
      restoredFrom: count(valid.map(verdict).filter((v) => v !== 'passed')),
      valid: valid.length,
      multiParcel: multi.length,
      multiParcelCaught: multi.filter((r) => verdict(r) === 'multi-property').length,
      passedOurRules: passed.length,
      passedNotOnList: passed.filter((r) => !r.cityCode).length,
    },
    osmTyping: count(results.flatMap((r) => (r.outcome.status === 'kept' && r.osmTyping ? [r.osmTyping] : []))),
    typedCondos: commercial.filter((s) => s.group !== 'commercial-untyped' && s.unit).length,
    samePriceAndDate: kept.flatMap((s) => {
      const others = (twins.get(`${s.saleDate}@${s.price}`) ?? []).filter((id) => id !== s.parcelId)
      return others.length ? [{ id: s.id, address: s.address, saleDate: s.saleDate, price: s.price, check: s.check, others: others.map((id) => input.latest.get(id)!.address) }] : []
    }),
    sellerNotFound: priced.filter((r) => !r.sellerFound).length,
    priced: priced.length,
    keptFromEarlier: history.length,
    withdrawn: input.previous.length - history.length - input.previous.filter((p) => kept.some((k) => k.id === p.id)).length,
    groups: Object.fromEntries(COMP_GROUPS.map((g) => [g.id, groupStats(sales, g.id)])) as CompsCoverage['groups'],
  }
  return { sales, review, coverage }
}
