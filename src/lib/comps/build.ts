import type { ISODate } from '../../types'
import { classifySale, CITY_LIST_YEAR, decisionFor, keepHistory, NOMINAL_PRICE, ourRules, saleRatio, type CityCode, type ExcludeReason, type SaleSignals, type TypeConflict } from './rules'
import { COMP_GROUPS, groupStats } from './stats'
import type { CompsCoverage } from './report'
import type { CompReview, CompSale, PriceTwin, ReviewSale } from './types'

/** One commercial sale, with what the refresh found out about it. No names. */
export interface Candidate {
  sale: Omit<CompSale, 'check' | 'ratio'>
  signals: SaleSignals
  cityCode?: CityCode
  /** The city types the building otherwise than its OpenStreetMap tags. */
  typeConflict?: TypeConflict
  /** On the 2024 list as commercial, but the city now records a house of up to 5 units. */
  residentialNow?: boolean
  /** Assessed value on the 2026 tax roll, for reference. */
  assessed2026?: number
  /** Whether an earlier tax roll names a different owner, so the surname check could run. */
  sellerFound?: boolean
}

/** Any parcel's recorded price, of any use: what the same-price check compares with. */
export interface RecordedPrice extends PriceTwin {
  parcelId: string
  saleDate: ISODate
  price: number
}

const count = <T extends string>(keys: T[]) => keys.reduce<Partial<Record<T, number>>>((r, k) => ({ ...r, [k]: (r[k] ?? 0) + 1 }), {})
const cents = (n: number | undefined) => (n === undefined ? undefined : Math.round(n * 100) / 100)
const defined = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T
const priceKey = (s: { saleDate: string; price: number }) => `${s.saleDate}@${s.price}`

/** Sorts every sale into kept, needs review and excluded, keeps earlier sales, and counts it all. */
export function buildComps(input: {
  candidates: Candidate[]
  decisions: CompReview[]
  /** The committed snapshot. */
  previous: { sales: CompSale[]; review: ReviewSale[] }
  /** Latest transfer of every parcel in the layer, by parcel id. */
  latest: Map<string, { saleDate: ISODate; price: number }>
  /** Every price in the parcel layer and on the 2024 list. */
  prices: RecordedPrice[]
}): { sales: CompSale[]; review: ReviewSale[]; coverage: CompsCoverage } {
  const { decisions } = input
  const byPrice = new Map<string, RecordedPrice[]>()
  for (const p of input.prices) if (p.price >= NOMINAL_PRICE) byPrice.set(priceKey(p), [...(byPrice.get(priceKey(p)) ?? []), p])
  const twinsOf = (s: Candidate['sale']): PriceTwin[] =>
    [...new Map((byPrice.get(priceKey(s)) ?? []).filter((p) => p.parcelId !== s.parcelId).map((p) => [p.parcelId, p])).values()].map(({ address, book, page }) => defined({ address, book, page }))

  const results = input.candidates.map((c) => {
    const twins = twinsOf(c.sale)
    const decision = decisionFor(c.sale, decisions)
    const outcome =
      c.residentialNow && !decision
        ? { status: 'excluded' as const, reason: 'residential' as const }
        : classifySale(c.sale, { signals: c.signals, code: c.cityCode, samePriceAndDate: twins.length > 0, decision })
    return { ...c, twins, decision, outcome }
  })
  const ratioOf = (s: Candidate['sale']) => cents(saleRatio(s))
  const ratio2026Of = (c: Candidate) => cents(c.assessed2026 ? c.sale.price / c.assessed2026 : undefined)

  const kept = results.flatMap(({ sale, outcome }): CompSale[] => (outcome.status === 'kept' ? [defined({ ...sale, ratio: ratioOf(sale), check: outcome.check })] : []))
  const waiting = results.flatMap((r): ReviewSale[] =>
    r.outcome.status === 'review'
      ? [
          defined({
            ...r.sale,
            ratio: ratioOf(r.sale),
            reason: r.outcome.reason,
            ratio2026: ratio2026Of(r),
            twins: r.twins.length ? r.twins : undefined,
            held: r.decision?.decision === 'hold' ? r.decision.reason : undefined,
          }),
        ]
      : [],
  )

  // Sales the city's layers no longer show, unless a decision has since settled them.
  const current = new Set(results.map((r) => r.sale.id))
  const gone = <T extends CompSale | ReviewSale>(list: T[]) => keepHistory(list.filter((s) => !current.has(s.id)), input.latest)
  const earlierSales = gone(input.previous.sales).filter((s) => !decisionFor(s, decisions) || decisionFor(s, decisions)!.decision === 'approve')
  const earlierReview = gone(input.previous.review).filter((s) => decisionFor(s, decisions)?.decision !== 'reject')

  const byDate = (a: { saleDate: string; id: string }, b: { saleDate: string; id: string }) => b.saleDate.localeCompare(a.saleDate) || a.id.localeCompare(b.id)
  const sales = [...kept, ...earlierSales].sort(byDate)
  const review = [...waiting, ...earlierReview].sort(byDate)

  const fromLayer = results.filter((r) => r.sale.origin === 'parcel-layer')
  const fromList = results.filter((r) => r.sale.origin === 'city-2024-list')
  const priced = fromLayer.filter((r) => r.sale.price >= NOMINAL_PRICE)
  const flagged = priced.filter(({ signals: s }) => s.sameOwnerOnPlat || s.sharedDeed || s.adjoiningOtherPlat)
  const verdict = (r: Candidate) => {
    const ours = ourRules(r.sale, r.signals)
    return ours === null ? 'passed' : ours.status === 'review' ? 'review' : ours.reason
  }
  const inListYear = priced.filter((r) => r.sale.saleDate.startsWith(CITY_LIST_YEAR) && r.sale.grossSF > 0)
  const passed = inListYear.filter((r) => verdict(r) === 'passed')
  const valid = inListYear.filter((r) => r.cityCode === 'valid')
  const multi = inListYear.filter((r) => r.cityCode === 'multi-parcel')
  const officeRetail = sales.filter((s) => ['office', 'retail', 'commercial-untyped'].includes(s.group))
  const seen = [...results.map((r) => ({ ...r.sale, ratio: ratioOf(r.sale), ratio2026: ratio2026Of(r) })), ...input.previous.sales, ...input.previous.review]
  const excludedFrom = (rs: typeof results) => count(rs.flatMap((r): ExcludeReason[] => (r.outcome.status === 'excluded' ? [r.outcome.reason] : [])))

  const coverage: CompsCoverage = {
    transfers: fromLayer.length,
    excluded: excludedFrom(fromLayer),
    fromCityList: {
      found: fromList.length,
      added: fromList.filter((r) => r.outcome.status === 'kept').length,
      review: fromList.filter((r) => r.outcome.status === 'review').length,
      excluded: excludedFrom(fromList),
    },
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
    typing: {
      osm: officeRetail.filter((s) => s.typedBy === 'osm').length,
      city: officeRetail.filter((s) => s.typedBy === 'city').length,
      none: officeRetail.filter((s) => !s.typedBy).length,
      osmCondos: officeRetail.filter((s) => s.typedBy === 'osm' && s.unit).length,
      conflicts: results.flatMap(({ sale, typeConflict: t, outcome }) =>
        t && outcome.status !== 'excluded' ? [defined({ address: sale.address, unit: sale.unit, saleDate: sale.saleDate, group: sale.group, osm: t.osm, cityType: t.city.type, year: t.city.year })] : [],
      ),
    },
    decisions: decisions.map((d) => {
      const sale = seen.find((s) => decisionFor(s, [d]))
      return defined({
        address: d.address,
        price: d.price,
        decision: d.decision,
        decidedAt: d.decidedAt,
        reason: d.reason,
        saleDate: sale?.saleDate,
        ratio: sale?.ratio,
        ratio2026: sale && 'ratio2026' in sale ? sale.ratio2026 : undefined,
        book: sale?.book,
        page: sale?.page,
      })
    }),
    sellerNotFound: priced.filter((r) => !r.sellerFound).length,
    priced: priced.length,
    keptFromEarlier: earlierSales.length + earlierReview.length,
    groups: Object.fromEntries(COMP_GROUPS.map((g) => [g.id, groupStats(sales, g.id)])) as CompsCoverage['groups'],
  }
  return { sales, review, coverage }
}
