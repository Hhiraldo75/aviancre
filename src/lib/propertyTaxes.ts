import type { AssetType, Property, Sourced, USD } from '../types'
import { fmt } from './format'
import { decodeLandUse } from './landUse'
import { estimate, fromPublic } from './sourced'

/**
 * Property taxes as their own expense line. A parcel's taxes are the 2025 tax
 * roll's annual amount (PUB); without one, its assessed value × Providence's
 * FY2026 rate for its class (EST: exemptions, abatements and tax agreements
 * aren't in the rate). A property without a parcel tax has no tax line: its
 * all-in benchmark carries the taxes.
 */

export const TAX_RATE_SOURCE = 'RI Division of Municipal Finance, FY 2026 Rhode Island Tax Rates by Class of Property'
/** The assessment the FY2026 rates apply to. */
export const TAX_RATE_ASSESSMENT_DATE = '2024-12-31'

export type TaxClass = 'commercial' | 'apartments-6-10' | 'apartments-11-plus'

/** Providence FY2026 rates per $1,000 of assessed value. */
export const PROVIDENCE_FY2026_RATES: Record<TaxClass, { perThousand: number; label: string }> = {
  commercial: { perThousand: 29.2, label: 'commercial, industrial and mixed use' },
  'apartments-6-10': { perThousand: 26, label: 'apartments, 6–10 units' },
  'apartments-11-plus': { perThousand: 28.5, label: 'apartments, 11+ units' },
}

/** Apartments by unit count; null under 6 units (residential rates, not modeled). */
const apartmentClass = (units: number | undefined): TaxClass | null =>
  units === undefined ? null : units >= 11 ? 'apartments-11-plus' : units >= 6 ? 'apartments-6-10' : null

/**
 * The rate class of a tax-roll land-use code ("6", "03-11+"…); apartments
 * without the roll's unit band, and lots with no recognized code, fall back to
 * the asset type and unit count. Null where no commercial rate applies
 * (houses, exempt property, small apartment buildings).
 */
export function taxClassFor(landUseCode: string | undefined, fallback: { assetType: AssetType; units?: number }): TaxClass | null {
  const use = decodeLandUse(landUseCode)
  if (use?.recognized) {
    const code = use.code.toUpperCase()
    if (code === '03-610') return 'apartments-6-10'
    if (code === '03-11+') return 'apartments-11-plus'
    if (use.category === 'multifamily') return apartmentClass(fallback.units)
    if (use.category === 'residential' || use.category === 'exempt') return null
    return 'commercial'
  }
  return fallback.assetType === 'multifamily' ? apartmentClass(fallback.units) : 'commercial'
}

const cents = (x: number) => Math.round(x * 100) / 100

/** Assessed value × the class rate, as an estimate citing both. */
export function taxFromAssessment(assessed: Sourced<USD>, cls: TaxClass): Sourced<USD> {
  const rate = PROVIDENCE_FY2026_RATES[cls]
  return estimate(cents((assessed.value * rate.perThousand) / 1000), `Assessed value × FY2026 ${rate.label} rate ($${rate.perThousand.toFixed(2)} per $1,000)`, {
    confidence: 'medium',
    notes:
      `${fmt.usd(assessed.value)} assessed (${assessed.sourceName}) × $${rate.perThousand.toFixed(2)} per $1,000. ` +
      `Rate: ${TAX_RATE_SOURCE}, Providence, assessment date 12/31/2024. The actual bill can differ (exemptions, abatements, tax agreements).`,
  })
}

/**
 * A parcel's annual taxes: the tax roll's amount when it has one, else
 * assessed value × the class rate; undefined with neither (or no rate class).
 */
export function parcelTaxes(input: {
  /** The tax roll's annual taxes and where they're from. */
  roll?: { taxes: number | undefined; source: string; notes?: string }
  assessed?: Sourced<USD>
  landUseCode?: string
  assetType: AssetType
  units?: number
}): Sourced<USD> | undefined {
  const roll = input.roll
  if (roll?.taxes !== undefined && Number.isFinite(roll.taxes) && roll.taxes >= 0) {
    const t = fromPublic(cents(roll.taxes), roll.source)
    return roll.notes ? { ...t, notes: roll.notes } : t
  }
  if (!input.assessed || !(input.assessed.value > 0)) return undefined
  const cls = taxClassFor(input.landUseCode, input)
  return cls ? taxFromAssessment(input.assessed, cls) : undefined
}

/** Units for apartments, rentable SF otherwise: what benchmark opex is quoted per. */
export function opexSize(p: Property): number {
  const rr = p.rentRoll
  return rr.kind === 'multifamily' ? rr.unitTypes.reduce((s, u) => s + u.unitCount, 0) : p.physical.rentableSF.value
}

export interface BenchmarkOpex {
  /** Per unit or SF per year: before taxes when `taxes` is set, else all-in. */
  perYear: Sourced<USD>
  /** The parcel's annual taxes, when known. */
  taxes: Sourced<USD> | null
  /** Year-1 total: `perYear` × size, plus taxes. */
  total: number
}

/** The benchmark budget: the before-tax benchmark plus the parcel's taxes, or the all-in benchmark without them. */
export function benchmarkOpex(p: Property): BenchmarkOpex {
  const taxes = p.valuation.annualTaxes ?? null
  const perYear = taxes ? p.market.opexExTaxPerYear : p.market.opexPerYear
  return { perYear, taxes, total: perYear.value * opexSize(p) + (taxes?.value ?? 0) }
}
