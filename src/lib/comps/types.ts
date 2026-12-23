import type { ISODate, LngLat, SF, USD } from '../../types'
import type { SnapshotSource } from '../citywide/types'
import type { CompsCoverage } from './report'

/**
 * Real Providence sales (`public/data/comps/sales.json`), as `npm run
 * comps:refresh` pulled them from the city's parcel layer. Owner, buyer and
 * seller names are never part of these records.
 */

/** Which comps a sale is listed with. Providence's codes don't separate office from retail. */
export type CompGroup = 'office' | 'retail' | 'industrial' | 'multifamily' | 'mixed-use' | 'commercial-untyped'

/**
 * How far a sale has been checked:
 * - city-verified: the assessor coded it a valid sale (2024 only, the one year published)
 * - passed-checks: passed our rules; the city has published no code for its year
 * - not-on-2024-list: passed our rules, but it's a 2024 sale the city's list leaves out (never in a median)
 * - approved: sent to review by our rules, then approved by the analyst (`src/data/compReviews.ts`)
 */
export type CompCheck = 'city-verified' | 'passed-checks' | 'not-on-2024-list' | 'approved'

/** Which of the city's records typed a sale (`typing.ts`). */
export interface TypeSource {
  from: 'city-2024-list' | 'city-2023-file' | 'use-code'
  /** Of the record: for a use code, its tax roll or list. */
  year: number
  /** The city's building type as written, e.g. "17 - Store". */
  building?: string
  /** 2023 figures that have since changed materially, so the current use code types the sale. */
  changed?: { useCode?: string; grossSF?: SF }
}

export interface CompSale {
  /** Parcel id and sale date: `020-0070-0000@2024-03-19`. */
  id: string
  /** City property id: plat-lot-unit, zero-padded. */
  parcelId: string
  pin: string
  address: string
  unit?: string
  group: CompGroup
  /** The city record that settled the group, or left it open. */
  typedBy: TypeSource
  /**
   * parcel-layer: the parcel's latest transfer. city-2024-list: a sale the
   * parcel layer no longer shows, with the 2024 list's price, date and building SF.
   */
  origin: 'parcel-layer' | 'city-2024-list'
  /** City use code, e.g. "06" or "03-610" (see `decodeLandUse`). */
  useCode: string
  saleDate: ISODate
  price: USD
  /** Gross building area: the city's current figure (its 2024 figure for `city-2024-list`). Not the size at the sale, and not rentable SF. */
  grossSF: SF
  /**
   * Set when the building's size has changed 10% or more since January 2023. With
   * the 2024 list's size for this sale (`used: 'list'`), that is `grossSF`.
   * Otherwise the size at the sale is unknown: shown, but in no price-per-SF median.
   * It counts per unit only when `units2023` matches `units`.
   */
  sizeChange?: { in2023: SF; now: SF; used: 'list' | 'now'; units2023?: number }
  /** What the city's records disagree on (`RECORD_CONFLICTS`): shown, but in no median. */
  conflict?: string
  units?: number
  yearBuilt?: number
  /** The city's current assessed value; left out when the layer has none. */
  assessed?: USD
  /** Price ÷ current assessed value. */
  ratio?: number
  /** Deed book and page in the city's land records. */
  book?: string
  page?: string
  check: CompCheck
  neighborhood?: string
  point?: LngLat
  retrievedAt: ISODate
}

/** Why a sale waits for the analyst instead of counting. */
export type ReviewReason = 'below-range' | 'above-range' | 'no-assessed-value' | 'same-price-and-date' | 'on-hold'

/** Another parcel recorded at the same price on the same day. */
export interface PriceTwin {
  address: string
  book?: string
  page?: string
}

export type ReviewSale = Omit<CompSale, 'check'> & {
  reason: ReviewReason
  /** Price ÷ assessed value on the 2026 tax roll, for reference. */
  ratio2026?: number
  twins?: PriceTwin[]
  /** The analyst's reason for holding it; missing while undecided. */
  held?: string
}

export interface CompsSnapshot {
  meta: {
    credit: string
    retrievedAt: ISODate
    /** When the city last edited the parcel layer. */
    layerEditedAt?: ISODate
    sources: SnapshotSource[]
    coverage: CompsCoverage
  }
  sales: CompSale[]
  /** Kept out of every list and median until approved. */
  review: ReviewSale[]
}

/** The analyst's decision on a sale (`src/data/compReviews.ts`). */
export interface CompReview {
  /** The sale's id when it was decided. */
  id: string
  address: string
  price: USD
  decision: 'approve' | 'reject' | 'hold'
  decidedAt: ISODate
  reason: string
}

/** A sale to keep listed but out of every median, because the city's records contradict each other. */
export type RecordConflict = Omit<CompReview, 'decision'>

export interface MedianStat {
  count: number
  /** Null with fewer than `MIN_FOR_MEDIAN` sales. */
  median: number | null
  /** How many of `count` the analyst added; missing when none are. */
  mine?: number
}

export interface GroupStats {
  /** Every city sale listed in the group, including those left out of the medians. */
  listed: number
  notOn2024List: number
  /** Left out because the city's records contradict each other. */
  conflicts: number
  /** Left out of the price-per-SF medians only because the building's size changed. */
  sizeChanged: number
  /** Price per gross building SF. */
  cityVerified: MedianStat
  /** City-verified, passed our checks and approved, plus the analyst's own comps. */
  combined: MedianStat
  /** Price per unit, apartments only. */
  perUnit?: { cityVerified: MedianStat; combined: MedianStat; sizeChanged: number }
}

