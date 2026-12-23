import type { AssetType, ISODate, Pct, USD } from '../../types'
import { COMP_REVIEWS } from '../../data/compReviews'
import { normalizeAddress, parseAddressQuery } from '../addressSearch'
import { fmt } from '../format'
import { fromImport } from '../sourced'
import { COMPS_SINCE } from './rules'
import { COMP_GROUPS, countsInMedian, medianStat } from './stats'
import type { CompReview, CompSale, CompsSnapshot, MedianStat, ReviewSale } from './types'
import { HOME_CITY, type CapBasis, type UserComp } from './userComps'

/**
 * Which sale an analyst's comp is likely the same as, and what it then counts
 * in. Worked out from the lists each time, never stored, so a comp stops
 * counting twice as soon as a refresh brings in the city's record of it.
 */

/** Closing and recording dates, or two articles' dates, can be this far apart for one sale. */
export const SAME_SALE_DAYS = 90

/** A cap rate from a source whose price is further than this from the city's may be for another deal. */
export const PRICE_GAP = 0.05

export type CompMatch =
  | { kind: 'city'; sale: CompSale }
  | { kind: 'held'; sale: ReviewSale }
  | { kind: 'rejected'; sale: Pick<CompReview, 'address' | 'price' | 'reason'> & { saleDate: ISODate } }
  | { kind: 'yours'; sale: UserComp }

export type CitySales = Pick<CompsSnapshot, 'sales' | 'review'>

/** Sales the analyst rejected for good; the snapshot doesn't have them. */
const REJECTED = COMP_REVIEWS.filter((r) => r.decision === 'reject').map((r) => ({ ...r, saleDate: r.id.split('@')[1] }))

interface Place {
  /** First and last house number of the address. */
  numbers?: [number, number]
  /** Letters and digits only: "O'Connell" and "O Connell" are one street. */
  street: string
  suffix?: string
  unit?: string
}

const UNIT = /(?:#|\b(?:UNIT|APT|APARTMENT|STE|SUITE|FL|FLOOR|RM|ROOM)\b)\.?\s*([A-Z0-9-]+)/i

function placeOf(address: string, unit?: string): Place {
  const q = parseAddressQuery(address)
  const [from, to] = q?.number?.split('-') ?? []
  const first = parseInt(from, 10)
  // "123-35" means 123 to 135.
  const last = to ? parseInt(parseInt(to, 10) < first ? from.slice(0, -to.length) + to : to, 10) : first
  const name = unit ?? UNIT.exec(address)?.[1]
  return {
    ...(q?.number ? { numbers: [first, last] } : {}),
    street: (q ? q.words.join('') : normalizeAddress(address)).replace(/[^A-Z0-9]/g, ''),
    ...(q?.suffix ? { suffix: q.suffix } : {}),
    ...(name ? { unit: name.toUpperCase().replace(/[^A-Z0-9]/g, '') } : {}),
  }
}

/** One building, spelling aside. City addresses often drop the "St", so a suffix or a unit only tells two apart when both have one. */
export function samePlace(a: Place, b: Place): boolean {
  if (a.street !== b.street || a.street === '') return false
  if (a.suffix && b.suffix && a.suffix !== b.suffix) return false
  if (a.unit && b.unit && a.unit !== b.unit) return false
  if (!a.numbers || !b.numbers) return !a.numbers && !b.numbers
  const [[a1, a2], [b1, b2]] = [a.numbers, b.numbers]
  // Odd and even numbers face each other across the street: 17 isn't in 16-20.
  return a1 <= b2 && b1 <= a2 && a1 % 2 === b1 % 2
}

const daysApart = (a: ISODate, b: ISODate) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000

/** What tells one sale from another. */
export type SaleKey = Pick<UserComp, 'address' | 'city' | 'saleDate' | 'price'>

function closest<T extends Omit<SaleKey, 'city'> & { unit?: string }>(comp: SaleKey, sales: T[]): T | undefined {
  const at = placeOf(comp.address)
  return sales
    .filter((s) => (s.price === comp.price || daysApart(s.saleDate, comp.saleDate) <= SAME_SALE_DAYS) && samePlace(at, placeOf(s.address, s.unit)))
    .sort((a, b) => daysApart(a.saleDate, comp.saleDate) - daysApart(b.saleDate, comp.saleDate))[0]
}

/**
 * The sale a comp is likely the same as: the same address, and either within 90
 * days or at the same price. The city's comps first, then its sales on hold,
 * the rejected ones, and the analyst's own `earlier` comps.
 */
export function findMatch(comp: SaleKey, city: CitySales, earlier: UserComp[] = []): CompMatch | undefined {
  if (comp.city === HOME_CITY) {
    const sale = closest(comp, city.sales)
    if (sale) return { kind: 'city', sale }
    const held = closest(comp, city.review)
    if (held) return { kind: 'held', sale: held }
    const rejected = closest(comp, REJECTED)
    if (rejected) return { kind: 'rejected', sale: rejected }
  }
  const mine = closest(comp, earlier.filter((c) => c.city.toLowerCase() === comp.city.toLowerCase()))
  return mine && { kind: 'yours', sale: mine }
}

const WHO: Record<CompMatch['kind'], string> = {
  city: 'the city’s sale at',
  held: 'a city sale on hold for review,',
  rejected: 'a city sale rejected in review,',
  yours: 'your own comp at',
}

export function matchText({ kind, sale }: CompMatch): string {
  const listed = kind === 'city' ? `, listed under ${COMP_GROUPS.find((g) => g.id === sale.group)!.label}` : ''
  const why = kind === 'rejected' ? `. ${sale.reason}` : ''
  return `Likely ${WHO[kind]} ${sale.address}, ${fmt.date(sale.saleDate)}, ${fmt.usd(sale.price)}${listed}${why}`
}

/** How far the analyst's price is from the city's for the same sale, when that is more than 5%: "8.3% below the city’s". */
export function priceGap(m: CompMatch | undefined, price: number): string | undefined {
  if (m?.kind !== 'city') return undefined
  const gap = price / m.sale.price - 1
  return Math.abs(gap) > PRICE_GAP + 1e-9 ? `${fmt.pct(Math.abs(gap))} ${gap < 0 ? 'below' : 'above'} the city’s` : undefined
}

/** What the duplicate check can't see. */
export const NOT_CHECKED = 'Sales our checks left out, such as multi-property ones, aren’t in the list yours is compared with, so there’s no warning about those. Look the sale up in the city’s records first.'

/** What happens to a comp that matches, in a sentence or two. */
export function matchEffect(m: CompMatch, comp: { price: USD; cap?: unknown; sameDeal?: boolean }): string {
  if (m.kind !== 'city') return 'It is left out of the medians.'
  const shows = comp.cap ? '; your cap rate shows on the city’s sale' : ''
  if (!countsInMedian(m.sale)) return `The city’s sale is in no median, so this isn’t either${shows}.`
  const once = `It counts once, with the city’s price and size${shows}.`
  const gap = comp.cap && !comp.sameDeal && priceGap(m, comp.price)
  return gap ? `${once} Your price is ${gap}, so the rate stays out of the median until you confirm it’s the same deal.` : once
}

export interface ResolvedComp {
  comp: UserComp
  match?: CompMatch
  /** What it is listed and counted under: the city's type when its records settle one, else the analyst's. */
  type: AssetType
  /** The city's date once matched to its sale. */
  saleDate: ISODate
  /** Why its price is in no median; missing when it counts. */
  priceOut?: string
  /** Why its cap rate isn't in the cap rate median; missing when it counts, or when there is none. */
  capOut?: string
  /** The cap rate waits for the analyst to confirm it's for the city's sale: the prices are too far apart. */
  unconfirmed?: true
}

/** Where the medians stop: the city's comps are Providence sales since 2023. */
function outsideMarket(c: Pick<UserComp, 'city' | 'saleDate'>): string | undefined {
  if (c.city !== HOME_CITY) return `Outside ${HOME_CITY}`
  return c.saleDate < COMPS_SINCE ? `Sold before ${COMPS_SINCE.slice(0, 4)}` : undefined
}

export function resolveUserComps(comps: UserComp[], city: CitySales): ResolvedComp[] {
  const capGiven = new Set<string>()
  return comps.map((comp, i) => {
    const match = comp.differentSale ? undefined : findMatch(comp, city, comps.slice(0, i))
    const matched = match?.kind === 'city' ? match.sale : undefined
    const out = matched ? undefined : match ? 'Likely a duplicate' : outsideMarket(comp)
    const gap = comp.cap && !comp.sameDeal && matched && countsInMedian(matched) ? priceGap(match, comp.price) : undefined
    const capOut = comp.cap && capRateOut(comp.cap.basis, matched, out, gap, capGiven)
    if (matched && comp.cap && !capOut) capGiven.add(matched.id)
    return {
      comp,
      ...(match ? { match } : {}),
      type: matched && matched.group !== 'commercial-untyped' ? matched.group : comp.type,
      saleDate: matched?.saleDate ?? comp.saleDate,
      ...(matched ? { priceOut: 'The city’s sale counts instead' } : out ? { priceOut: out } : {}),
      ...(capOut ? { capOut } : {}),
      ...(gap ? { unconfirmed: true as const } : {}),
    }
  })
}

const NOT_IN_PLACE = 'Only in-place rates count'

function capRateOut(basis: CapBasis, matched: CompSale | undefined, out: string | undefined, gap: string | undefined, given: Set<string>): string | undefined {
  if (out) return out
  if (matched && !countsInMedian(matched)) return 'The city’s sale is in no median'
  if (gap) return `Your price is ${gap}, not yet confirmed as the same deal`
  if (basis !== 'in-place') return NOT_IN_PLACE
  return matched && given.has(matched.id) ? 'Another of your comps already gives this sale’s cap rate' : undefined
}

const ofType = (mine: ResolvedComp[], type: AssetType) => mine.filter((m) => m.type === type)

export interface CapRates {
  /** The in-place rates that count, lowest first. */
  rates: Pct[]
  /** Null with fewer than `MIN_FOR_MEDIAN` rates, as for prices. */
  stat: MedianStat
  /** Rates left out only because they aren't in-place, or don't say. */
  labeled: { rate: Pct; basis: CapBasis }[]
  /** In-place rates waiting for the analyst to confirm the deal. */
  unconfirmed: number
}

/** The cap rates the analyst entered for a type, up to the analysis date. */
export function capRates(mine: ResolvedComp[], type: AssetType, asOf: ISODate): CapRates {
  const entered = ofType(mine, type).flatMap((m) => (m.comp.cap && m.saleDate <= asOf ? [{ ...m, cap: m.comp.cap }] : []))
  const rates = entered.filter((m) => !m.capOut).map((m) => m.cap.rate).sort((a, b) => a - b)
  return {
    rates,
    stat: medianStat(rates),
    labeled: entered.filter((m) => m.capOut === NOT_IN_PLACE).map(({ cap }) => ({ rate: cap.rate, basis: cap.basis })),
    unconfirmed: entered.filter((m) => m.unconfirmed && m.cap.basis === 'in-place').length,
  }
}

/** Comps of the type sold after the analysis date, which a sample's fixed date hides. */
export const soldLater = (mine: ResolvedComp[], type: AssetType, asOf: ISODate) => ofType(mine, type).filter((m) => m.saleDate > asOf).length

/** A published cap rate with its source, for a badge. */
export const reportedCap = (c: UserComp) => c.cap && fromImport(c.cap.rate, `Reported by ${c.cap.source}`, c.lookedUpAt, 'Added by you, as published')
