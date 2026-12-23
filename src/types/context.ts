import type { Pct, Sourced, USD } from './common'

/** Annual average daily traffic on a nearby road (RIDOT publishes these counts). */
export interface TrafficCount {
  road: string
  aadt: Sourced<number>
  /** Approximate distance from the property. */
  distanceFt?: number
}

/** Census ACS demographics within a ring around the property. */
export interface DemographicRing {
  radiusMiles: number
  population: Sourced<number>
  households: Sourced<number>
  medianHouseholdIncome: Sourced<USD>
  /** Projected 5-year population growth. */
  populationGrowth5Yr?: Sourced<Pct>
}

/** Location context, most relevant to retail but available for any asset. */
export interface LocationContext {
  trafficCounts: TrafficCount[]
  demographics: DemographicRing[]
  walkScore?: Sourced<number>
}

/** One reported period of metro market history. */
export interface MarketTrendPoint {
  /** e.g. "Q1 2026" */
  period: string
  /** Same basis as the submarket benchmark (per SF/yr or per unit/mo). */
  marketRent: number
  vacancyRate: Pct
  capRate: Pct
}

/** Dashboard lenses on the same property. */
export type Persona = 'Analyst' | 'Broker' | 'Developer' | 'Investment'

/** Sections of the full underwriting panel. */
export type UnderwritingTab = 'Cash flow' | 'Rent roll' | 'Returns' | 'Assumptions' | 'Analyst memo'
