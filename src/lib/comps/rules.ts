import type { MultiPolygon, Polygon, Position } from 'geojson'
import type { ISODate } from '../../types'
import { commercialType } from '../citywide/estimate'
import type { CitywideParcel } from '../citywide/types'
import { decodeLandUse } from '../landUse'
import type { CompCheck, CompGroup, CompReview, CompSale, ReviewReason } from './types'

/** Which transfers count as sales. Pure: the refresh script passes in the city's records and yes/no signals, never names. */

export const COMPS_SINCE: ISODate = '2023-01-01'
/** Below this a price is nominal ($0, $1, $100 deeds). */
export const NOMINAL_PRICE = 10_000
/** Price ÷ assessed value outside this range goes to the analyst. */
export const RATIO_RANGE = { low: 0.5, high: 3 } as const
/** The one year the assessor has published validity codes for. */
export const CITY_LIST_YEAR = '2024'
/** Lots this close share a boundary; the city's outlines don't always meet exactly. Narrower than any street. */
export const ADJOINING_M = 3

export type CityCode = 'valid' | 'multi-parcel' | 'outlier' | 'other'

/** The assessor's code on the 2024 valid-sales list, e.g. "27 Mult Pa - Multi Parcel Sale". */
export function parseCityCode(code: string | null | undefined): CityCode | undefined {
  const s = code?.trim()
  if (!s) return undefined
  if (/^00\b/.test(s)) return 'valid'
  if (/^27\b/.test(s)) return 'multi-parcel'
  if (/^25O\b/i.test(s)) return 'outlier'
  return 'other'
}

/** What the refresh found out about a sale from the owner names, deeds and outlines. */
export interface SaleSignals {
  /** The buyer owns another lot on the same plat. */
  sameOwnerOnPlat: boolean
  /** Another parcel has the same deed book and page. */
  sharedDeed: boolean
  /** The buyer owns an adjoining lot on a different plat. */
  adjoiningOtherPlat: boolean
  lenderBuyer: boolean
  /** Buyer and seller share a surname. */
  sharedSurname: boolean
}

export const NO_SIGNALS: SaleSignals = { sameOwnerOnPlat: false, sharedDeed: false, adjoiningOtherPlat: false, lenderBuyer: false, sharedSurname: false }

export type ExcludeReason =
  | 'nominal'
  | 'city-multi-parcel'
  | 'city-outlier'
  | 'city-other'
  | 'multi-property'
  | 'lender'
  | 'family'
  | 'no-building-sf'
  | 'residential'
  | 'rejected'

export interface SaleFacts {
  id: string
  saleDate: ISODate
  price: number
  grossSF: number
  assessed?: number
}

export type SaleOutcome =
  | { status: 'kept'; check: CompCheck }
  | { status: 'review'; reason: ReviewReason }
  | { status: 'excluded'; reason: ExcludeReason }

export const saleRatio = (s: Pick<SaleFacts, 'price' | 'assessed'>) => (s.assessed ? s.price / s.assessed : undefined)

/** The sale on our rules alone, before the city's code or the analyst's decision; null when it passes. */
export function ourRules(s: SaleFacts, x: SaleSignals): Exclude<SaleOutcome, { status: 'kept' }> | null {
  if (x.sameOwnerOnPlat || x.sharedDeed || x.adjoiningOtherPlat) return { status: 'excluded', reason: 'multi-property' }
  if (x.lenderBuyer) return { status: 'excluded', reason: 'lender' }
  if (x.sharedSurname) return { status: 'excluded', reason: 'family' }
  const ratio = saleRatio(s)
  if (ratio === undefined) return { status: 'review', reason: 'no-assessed-value' }
  if (ratio < RATIO_RANGE.low) return { status: 'review', reason: 'below-range' }
  if (ratio > RATIO_RANGE.high) return { status: 'review', reason: 'above-range' }
  return null
}

/** The decision on a sale: by id, or by parcel and price when the city has since corrected its date. */
export const decisionFor = (sale: { id: string; parcelId: string; price: number }, decisions: CompReview[]): CompReview | undefined =>
  decisions.find((d) => d.id === sale.id) ?? decisions.find((d) => d.id.startsWith(`${sale.parcelId}@`) && d.price === sale.price)

/** What a sale was checked against. */
export interface SaleEvidence {
  signals: SaleSignals
  /** The assessor's 2024 code. */
  code?: CityCode
  /** Another parcel was recorded at the same price on the same day. */
  samePriceAndDate?: boolean
  decision?: CompReview
}

/**
 * A sale needs a real price and a building. Past that the analyst's decision
 * is final; then a price another parcel shares goes to review; then the city's
 * code decides, either way; and without one, our rules do.
 */
export function classifySale(s: SaleFacts, { signals, code, samePriceAndDate, decision }: SaleEvidence): SaleOutcome {
  if (s.price < NOMINAL_PRICE) return { status: 'excluded', reason: 'nominal' }
  if (decision?.decision === 'reject') return { status: 'excluded', reason: 'rejected' }
  if (code && code !== 'valid' && !decision) return { status: 'excluded', reason: `city-${code}` }
  if (s.grossSF <= 0) return { status: 'excluded', reason: 'no-building-sf' }
  if (decision?.decision === 'approve') return { status: 'kept', check: code === 'valid' ? 'city-verified' : 'approved' }
  if (decision) {
    const undecided = classifySale(s, { signals, code, samePriceAndDate })
    return { status: 'review', reason: undecided.status === 'review' ? undecided.reason : 'on-hold' }
  }
  const ours = code === 'valid' ? null : ourRules(s, signals)
  if (ours?.status === 'excluded') return ours
  if (samePriceAndDate) return { status: 'review', reason: 'same-price-and-date' }
  if (code === 'valid') return { status: 'kept', check: 'city-verified' }
  return ours ?? { status: 'kept', check: s.saleDate.startsWith(CITY_LIST_YEAR) ? 'not-on-2024-list' : 'passed-checks' }
}

/**
 * Office or retail, from the building type on the city's 2024 list ("18B -
 * Office Bldg Class B", "17 - Store"). Undefined for types that are neither or
 * could be either: garages, theaters, service shops, storage, mills.
 */
export function cityBuildingUse(buildingType: string | undefined): 'office' | 'retail' | undefined {
  const type = buildingType ?? ''
  if (/^(18[A-Z]?|19|56M?)\b/.test(type)) return 'office'
  // Stores and strip retail, supermarkets, restaurants, bars, fast food, gas marts and retail condos.
  if (/^(17E?|171|15R|21|22|30A?|33|45|90|91)\b/.test(type)) return 'retail'
  return undefined
}

/** The city's building type: for this sale on its 2024 list, else for the parcel in its January 2023 file. */
export interface CityBuildingType {
  type: string
  year: 2023 | 2024
}

/** OpenStreetMap tags said one thing and the city another. The city wins. */
export interface TypeConflict {
  osm: 'office' | 'retail'
  city: CityBuildingType
}

/**
 * The comps group of a city use code; undefined when it isn't a building we
 * compare (vacant land, utilities, houses). Office and retail come from the
 * OpenStreetMap tags on the lot, unless the city types the building otherwise:
 * then the city's type decides, and one that is neither office nor retail (a
 * garage, a hotel) leaves it untyped. Without tags, only the 2024 list types a sale.
 */
export function compGroup(
  useCode: string | undefined,
  osm?: CitywideParcel['osm'],
  city?: CityBuildingType,
): { group: CompGroup; typedBy?: CompSale['typedBy']; conflict?: TypeConflict } | undefined {
  const category = decodeLandUse(useCode)?.category
  if (category === 'multifamily' || category === 'mixed-use' || category === 'industrial') return { group: category }
  if (category !== 'commercial') return undefined
  const tags = commercialType(osm ?? { office: 0, retail: 0 }).type
  const use = cityBuildingUse(city?.type)
  const byCity = use ? { group: use, typedBy: 'city' as const } : { group: 'commercial-untyped' as const }
  if (tags === 'commercial') return city?.year === 2024 ? byCity : { group: 'commercial-untyped' }
  if (!city?.type || use === tags) return { group: tags, typedBy: 'osm' }
  return { ...byCity, conflict: { osm: tags, city } }
}

const M_PER_DEG_LAT = 111_320

/** Shortest distance between two outlines' edges, in metres (0 when they cross). */
export function outlineDistanceM(a: Polygon | MultiPolygon, b: Polygon | MultiPolygon): number {
  const rings = (g: Polygon | MultiPolygon) => (g.type === 'Polygon' ? [g.coordinates[0]] : g.coordinates.map((p) => p[0]))
  const [lng0, lat0] = rings(a)[0][0]
  const mPerLng = M_PER_DEG_LAT * Math.cos((lat0 * Math.PI) / 180)
  const flat = (ring: Position[]) => ring.map(([lng, lat]) => [(lng - lng0) * mPerLng, (lat - lat0) * M_PER_DEG_LAT] as const)
  type P = readonly [number, number]
  const toSegment = (p: P, s: P, e: P) => {
    const [dx, dy] = [e[0] - s[0], e[1] - s[1]]
    const len2 = dx * dx + dy * dy
    const t = len2 ? Math.max(0, Math.min(1, ((p[0] - s[0]) * dx + (p[1] - s[1]) * dy) / len2)) : 0
    return Math.hypot(p[0] - s[0] - t * dx, p[1] - s[1] - t * dy)
  }
  const side = (s: P, e: P, p: P) => (e[0] - s[0]) * (p[1] - s[1]) - (e[1] - s[1]) * (p[0] - s[0])
  let best = Infinity
  for (const ra of rings(a).map(flat)) {
    for (const rb of rings(b).map(flat)) {
      for (let i = 0; i + 1 < ra.length; i++) {
        for (let j = 0; j + 1 < rb.length; j++) {
          const [a1, a2, b1, b2] = [ra[i], ra[i + 1], rb[j], rb[j + 1]]
          if (side(a1, a2, b1) * side(a1, a2, b2) < 0 && side(b1, b2, a1) * side(b1, b2, a2) < 0) return 0
          best = Math.min(best, toSegment(a1, b1, b2), toSegment(a2, b1, b2), toSegment(b1, a1, a2), toSegment(b2, a1, a2))
        }
      }
    }
  }
  return best
}

/** A later date at the same price within this many days is the city correcting the date, not a resale. */
const CORRECTION_DAYS = 90

/**
 * The parcel layer keeps only a parcel's latest transfer, so sales already in
 * the snapshot stay when the parcel has since changed hands (at any price) or
 * left the layer. One whose date or price the city corrected is dropped.
 */
export function keepHistory<T extends Pick<CompSale, 'parcelId' | 'saleDate' | 'price'>>(previous: T[], latest: Map<string, { saleDate: string; price: number }>): T[] {
  return previous.filter((s) => {
    const now = latest.get(s.parcelId)
    if (!now) return true
    if (now.saleDate <= s.saleDate) return false
    const days = (Date.parse(now.saleDate) - Date.parse(s.saleDate)) / 86_400_000
    return !(now.price === s.price && days <= CORRECTION_DAYS)
  })
}
