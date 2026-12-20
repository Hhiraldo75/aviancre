import type {
  BenchmarkType,
  ExpenseLine,
  ISODate,
  LeasingTerms,
  MarketLeasingAssumptions,
  Property,
  RepositioningAssumptions,
  Sourced,
  UnderwritingAssumptions,
} from '../../types'
import { DEBT_AS_OF, DEBT_QUOTES, DEBT_RATE, LOAN_SPREAD_BPS, LOAN_TERMS, SPREAD_SOURCE, TREASURY_10Y, TREASURY_SOURCE } from '../../data/debtMarket'
import { fmt } from '../format'
import { benchmarkOpex, opexSize } from '../propertyTaxes'
import { estimate, fromImport } from '../sourced'
import { periodLabel, t12ExpenseLines, t12OtherIncomeYear1, withoutT12 } from '../t12'
import { planSpaces } from './repositioning'
import { analysisStartFor } from './timeline'
import { operatingCashFlows } from './waterfall'

/**
 * Default underwriting assumptions, one set per asset type. Every value is
 * Sourced and says what should replace it, so the UI can badge it "EST".
 */

export const RULE_OF_THUMB = 'Industry rule of thumb – replace with market report'
export const LENDER_TERMS = `${DEBT_QUOTES} – replace with lender term sheet`
export const INVESTOR_TARGET = 'Placeholder – replace with investor return target'
export const ANALYST_INPUT = 'Analyst input'

type CommercialType = 'office' | 'retail' | 'industrial'

interface CommercialDefaults {
  renewalProbability: number
  downtimeMonths: number
  newTermYears: number
  renewalTermYears: number
  /** [new, renewal] */
  freeRentMonths: [number, number]
  /** [new, renewal], $/SF */
  tiPerSF: [number, number]
  marketRentGrowth: number
  reservesPerSF: number
  vacantSpaceRecovery: MarketLeasingAssumptions['vacantSpaceRecovery']
}

export const COMMERCIAL_DEFAULTS: Record<CommercialType, CommercialDefaults> = {
  office: {
    renewalProbability: 0.65,
    downtimeMonths: 9,
    newTermYears: 7,
    renewalTermYears: 5,
    freeRentMonths: [6, 2],
    tiPerSF: [60, 20],
    marketRentGrowth: 0.015,
    reservesPerSF: 0.25,
    vacantSpaceRecovery: 'base-year',
  },
  retail: {
    renewalProbability: 0.7,
    downtimeMonths: 9,
    newTermYears: 10,
    renewalTermYears: 5,
    freeRentMonths: [3, 1],
    tiPerSF: [30, 10],
    marketRentGrowth: 0.02,
    reservesPerSF: 0.25,
    vacantSpaceRecovery: 'net',
  },
  industrial: {
    renewalProbability: 0.7,
    downtimeMonths: 4,
    newTermYears: 5,
    renewalTermYears: 5,
    freeRentMonths: [2, 0],
    tiPerSF: [5, 2],
    marketRentGrowth: 0.035,
    reservesPerSF: 0.15,
    vacantSpaceRecovery: 'net',
  },
}

export const SHARED_DEFAULTS = {
  leasingCommissionNew: 0.06,
  leasingCommissionRenewal: 0.03,
  newLeaseEscalationPct: 0.03,
  generalVacancyPct: 0.05,
  creditLossPct: 0.01,
  expenseGrowth: 0.03,
  managementFeePct: 0.03,
  closingCostsPct: 0.015,
  holdYears: 10,
  exitCapSpread: 0.0025,
  sellingCostsPct: 0.02,
  discountRate: 0.08,
  targetLeveredIRR: 0.1,
} as const

export const MULTIFAMILY_DEFAULTS = {
  marketRentGrowth: 0.03,
  reservesPerUnit: 300,
  turnoverRate: 0.5,
  turnoverCostPerUnit: 1000,
  /** Vacant units leased per month; unit rent rolls only. */
  leaseUpUnitsPerMonth: 8,
  /** Cap on a renewal's rent increase; unit rent rolls only. */
  maxRenewalIncreasePct: 0.05,
} as const

/** Value-add plan, unit rent rolls only; off by default. */
export const VALUE_ADD_DEFAULTS = {
  /** Share of units to renovate; the count is rounded down. */
  unitsPct: 0.5,
  startMonth: 1,
  maxPerMonth: 4,
  costPerUnit: 12_500,
  premiumMonthly: 175,
  downtimeMonths: 1,
} as const

/**
 * Commercial value-add plan; off by default. The budget and premium differ by
 * type (industrial lightest) and no survey backs them: see docs/UNDERWRITING.md.
 */
export const REPOSITIONING_DEFAULTS: Record<CommercialType, { budgetPerSF: number; premiumPct: number; premiumStep: number; scope: string }> = {
  office: { budgetPerSF: 25, premiumPct: 0.19, premiumStep: 0.25, scope: 'lobby, common areas, systems and suite upgrades' },
  retail: { budgetPerSF: 15, premiumPct: 0.1, premiumStep: 0.25, scope: 'façade, signage, lighting and common areas; tenants fit out their own stores' },
  industrial: { budgetPerSF: 5, premiumPct: 0.08, premiumStep: 0.05, scope: 'lighting, dock doors, paint and an office refresh' },
}
export const REPOSITIONING_PLAN_DEFAULTS = {
  startMonth: 4,
  durationMonths: 9,
  renewalShare: 1,
  leaseUpAfterCompletion: 6,
  /** Included by default: vacant suites and leases ending within this many months. */
  rollWithinMonths: 24,
} as const

export const BUSINESS_PLAN = 'Placeholder – replace with the renovation business plan'

const rot = (value: number) => estimate(value, RULE_OF_THUMB)
const lender = (value: number) => estimate(value, LENDER_TERMS, { confidence: 'medium', asOf: DEBT_AS_OF })

/** Fixed rate for the asset type: 10-year Treasury + loan spread (mixed-use borrows office). */
function debtRate(type: BenchmarkType): Sourced<number> {
  const bps = LOAN_SPREAD_BPS[type]
  return estimate(DEBT_RATE[type], `10-yr Treasury ${(TREASURY_10Y * 100).toFixed(2)}% (${TREASURY_SOURCE}) + ${bps} bps ${type} spread (${SPREAD_SOURCE})`, {
    confidence: 'medium',
    asOf: DEBT_AS_OF,
    notes: `${DEBT_QUOTES}. Rounded to 0.05%.`,
  })
}
const NOT_USED = 'Not used for multifamily'

/**
 * The default single expense line's label when no T-12 is loaded and the
 * parcel's taxes are unknown (taxes included); assumption sets without
 * recorded lines were made on it.
 */
export const DEFAULT_EXPENSE_LABEL = { multifamily: 'Operating expenses', commercial: 'Operating expenses (taxes, insurance, CAM)' } as const

/** With the parcel's taxes known: the benchmark line before taxes, then the taxes. */
export const EX_TAX_EXPENSE_LABEL = { multifamily: 'Operating expenses (ex-tax)', commercial: 'Operating expenses (insurance, CAM; ex-tax)' } as const
export const PROPERTY_TAX_LABEL = 'Property taxes'

/**
 * Benchmark expense lines: the all-in benchmark alone, or the before-tax
 * benchmark and the parcel's taxes. Taxes are recoverable for commercial
 * leases, like the line they came out of.
 */
export function benchmarkExpenseLines(property: Property): ExpenseLine[] {
  const isMF = property.rentRoll.kind === 'multifamily'
  const kind = isMF ? 'multifamily' : 'commercial'
  const { perYear, taxes } = benchmarkOpex(property)
  const benchmark: ExpenseLine = {
    label: (taxes ? EX_TAX_EXPENSE_LABEL : DEFAULT_EXPENSE_LABEL)[kind],
    annualAmount: estimate(perYear.value * opexSize(property), `${perYear.sourceName} × ${isMF ? 'units' : 'rentable SF'}`),
    recoverable: !isMF,
  }
  return taxes ? [benchmark, { label: PROPERTY_TAX_LABEL, annualAmount: taxes, recoverable: !isMF }] : [benchmark]
}

function terms(termMonths: number, freeRentMonths: number, tiPerSF: number, lcPct: number): LeasingTerms {
  return {
    termMonths: rot(termMonths),
    freeRentMonths: rot(freeRentMonths),
    tiPerSF: rot(tiPerSF),
    leasingCommissionPct: rot(lcPct),
  }
}

function unusedTerms(): LeasingTerms {
  const n = () => estimate(0, NOT_USED)
  return { termMonths: n(), freeRentMonths: n(), tiPerSF: n(), leasingCommissionPct: n() }
}

/**
 * Default assumptions for a property. The purchase price defaults to
 * year-1 NOI ÷ market cap rate at these defaults, so this runs the operating
 * cash flows once.
 */
export function defaultAssumptions(property: Property, asOf: ISODate): UnderwritingAssumptions {
  const s = SHARED_DEFAULTS
  const isMF = property.rentRoll.kind === 'multifamily'
  const commercialType: CommercialType =
    property.assetType === 'retail' || property.assetType === 'industrial' ? property.assetType : 'office'
  const c = COMMERCIAL_DEFAULTS[commercialType]
  const marketCap = property.market.marketCapRate

  const start = analysisStartFor(asOf)
  const t12 = property.t12
  const rentGrowth = isMF ? MULTIFAMILY_DEFAULTS.marketRentGrowth : c.marketRentGrowth

  const assumptions: UnderwritingAssumptions = {
    scenario: 'base',
    acquisition: {
      purchasePrice: estimate(0, 'Pending: year-1 NOI ÷ market cap rate'),
      marketCapRate: marketCap,
      closingCostsPct: rot(s.closingCostsPct),
      analysisStartDate: start,
      holdYears: estimate(s.holdYears, INVESTOR_TARGET),
      initialCapex: estimate(0, 'Placeholder – replace with capital plan'),
    },
    leasing: isMF
      ? {
          marketRent: property.market.marketRent,
          marketRentGrowth: rot(rentGrowth),
          renewalProbability: estimate(0, NOT_USED),
          downtimeMonths: estimate(0, NOT_USED),
          newLease: unusedTerms(),
          renewal: unusedTerms(),
          newLeaseEscalationPct: estimate(0, NOT_USED),
          vacantSpaceRecovery: 'none',
        }
      : {
          marketRent: property.market.marketRent,
          marketRentGrowth: rot(rentGrowth),
          renewalProbability: rot(c.renewalProbability),
          downtimeMonths: rot(c.downtimeMonths),
          newLease: terms(c.newTermYears * 12, c.freeRentMonths[0], c.tiPerSF[0], s.leasingCommissionNew),
          renewal: terms(c.renewalTermYears * 12, c.freeRentMonths[1], c.tiPerSF[1], s.leasingCommissionRenewal),
          newLeaseEscalationPct: rot(s.newLeaseEscalationPct),
          vacantSpaceRecovery: c.vacantSpaceRecovery,
        },
    operating: {
      generalVacancyPct: rot(s.generalVacancyPct),
      creditLossPct: rot(s.creditLossPct),
      expenses: t12 ? t12ExpenseLines(t12, s.expenseGrowth, start, !isMF) : benchmarkExpenseLines(property),
      expenseGrowth: rot(s.expenseGrowth),
      ...(t12 ? { otherIncomeYear1: t12OtherIncomeYear1(t12, rentGrowth, start) } : {}),
      managementFeePct: rot(s.managementFeePct),
      capitalReservesPerYear: rot(isMF ? MULTIFAMILY_DEFAULTS.reservesPerUnit : c.reservesPerSF),
    },
    multifamily: isMF
      ? {
          turnoverRate: rot(MULTIFAMILY_DEFAULTS.turnoverRate),
          turnoverCostPerUnit: rot(MULTIFAMILY_DEFAULTS.turnoverCostPerUnit),
          ...(property.rentRoll.kind === 'multifamily' && property.rentRoll.units
            ? {
                leaseUpUnitsPerMonth: rot(MULTIFAMILY_DEFAULTS.leaseUpUnitsPerMonth),
                maxRenewalIncreasePct: rot(MULTIFAMILY_DEFAULTS.maxRenewalIncreasePct),
              }
            : {}),
        }
      : undefined,
    ...(property.rentRoll.kind === 'multifamily' && property.rentRoll.units ? { valueAdd: valueAddDefaults(property.rentRoll.units.length) } : {}),
    ...(isMF ? {} : { repositioning: repositioningDefaults(property, asOf, start, commercialType) }),
    debt: {
      enabled: true,
      ltv: lender(LOAN_TERMS.ltv),
      rate: { type: 'fixed', rate: debtRate(isMF ? 'multifamily' : commercialType) },
      amortizationYears: lender(LOAN_TERMS.amortizationYears),
      interestOnlyYears: lender(LOAN_TERMS.interestOnlyYears),
      loanFeesPct: lender(LOAN_TERMS.loanFeesPct),
    },
    exit: {
      exitCapRate: estimate(
        marketCap.value + s.exitCapSpread,
        'Market cap rate + 25 bps – rule of thumb, replace with broker opinion of value',
      ),
      sellingCostsPct: rot(s.sellingCostsPct),
      capForwardNOI: true,
    },
    discountRate: estimate(s.discountRate, INVESTOR_TARGET),
    targetLeveredIRR: estimate(s.targetLeveredIRR, INVESTOR_TARGET),
  }

  assumptions.acquisition.purchasePrice = estimatedPrice(property, assumptions, asOf)
  if (t12) {
    const price = assumptions.acquisition.purchasePrice
    price.notes = `${price.notes}. ${t12PriceNote(property, price.value, asOf)}`
  }
  return assumptions
}

function valueAddDefaults(units: number): UnderwritingAssumptions['valueAdd'] {
  const v = VALUE_ADD_DEFAULTS
  const plan = (value: number) => estimate(value, BUSINESS_PLAN)
  return {
    enabled: false,
    units,
    unitCount: estimate(Math.floor(v.unitsPct * units), BUSINESS_PLAN, { notes: `${v.unitsPct * 100}% of ${units} units, rounded down` }),
    startMonth: plan(v.startMonth),
    maxPerMonth: plan(v.maxPerMonth),
    costPerUnit: estimate(v.costPerUnit, 'Placeholder – replace with contractor bids', { notes: 'Fixed budget per unit; does not grow' }),
    premiumMonthly: estimate(v.premiumMonthly, 'Placeholder – replace with renovated rent comps', { notes: 'Year-1 dollars, grown with market rent' }),
    downtimeMonths: rot(v.downtimeMonths),
  }
}

function repositioningDefaults(property: Property, asOf: ISODate, start: ISODate, type: CommercialType): RepositioningAssumptions {
  const d = REPOSITIONING_DEFAULTS[type]
  const s = REPOSITIONING_PLAN_DEFAULTS
  const plan = (value: number, notes?: string) => estimate(value, BUSINESS_PLAN, notes ? { notes } : {})
  const spaces = planSpaces(property, asOf, start)
  // Rounded to the step, then to the cent, so 15 × 0.05 is 0.75 exactly.
  const premium = Math.round(Math.round((d.premiumPct * property.market.marketRent.value) / d.premiumStep) * d.premiumStep * 100) / 100
  return {
    enabled: false,
    spaces: spaces.map(({ endMonth: _end, ...x }) => x),
    budgetBasis: plan(0),
    budget: estimate(d.budgetPerSF, 'Placeholder – replace with contractor bids', { notes: `Scope: ${d.scope}. Fixed budget; does not grow` }),
    startMonth: plan(s.startMonth),
    durationMonths: plan(s.durationMonths),
    premiumBasis: plan(0),
    premium: estimate(premium, 'Placeholder – replace with renovated rent comps', {
      notes: `${fmt.pctShort(d.premiumPct)} of market rent, to the nearest $${d.premiumStep.toFixed(2)}. Year-1 dollars, grown with market rent`,
    }),
    renewalShare: plan(s.renewalShare, 'Renewals go to market rent, and building-wide work raises market for every suite. Lower it if the budget only improves suite interiors'),
    holdVacant: plan(1),
    leaseUpAfterCompletion: plan(s.leaseUpAfterCompletion, 'Or the suite’s own lease-up month, if later'),
    tiChangePerSF: plan(0, 'Negative if the budget already builds the suites out'),
    downtimeChangeMonths: plan(0, 'Negative if renovated space leases faster'),
    suites: Object.fromEntries(
      spaces.map((x) => [x.key, plan(x.endMonth <= s.rollWithinMonths ? 1 : 0, `By default, vacant suites and leases ending in the first ${s.rollWithinMonths} months`)]),
    ),
  }
}

const priceCache = new WeakMap<Property, { asOf: ISODate; price: number }>()

/** The estimated price the property would have without its T-12 (benchmark operating expenses, rent roll other income). */
export function priceWithoutT12(property: Property, asOf: ISODate): number {
  const hit = priceCache.get(property)
  if (hit?.asOf === asOf) return hit.price
  const price = defaultAssumptions(withoutT12(property), asOf).acquisition.purchasePrice.value
  priceCache.set(property, { asOf, price })
  return price
}

/** "Loading the T-12 (Oct 2025 – Sep 2026) moved the estimated price from $16,498,774 to $17,743,210." */
export function t12PriceNote(property: Property, price: number, asOf: ISODate): string {
  const before = priceWithoutT12(property, asOf)
  return `Loading the T-12 (${periodLabel(property.t12!)}) moved the estimated price from ${fmt.usd(before)} to ${fmt.usd(price)}`
}

/**
 * Estimated purchase price: year-1 NOI under the default assumptions ÷ the
 * market cap rate. Anchored to defaults, so editing other assumptions moves
 * the going-in cap and returns rather than the price.
 */
export function estimatedPrice(
  property: Property,
  defaults: UnderwritingAssumptions,
  asOf: ISODate,
  marketCap: Sourced<number> = defaults.acquisition.marketCapRate,
): Sourced<number> {
  const noi1 = operatingCashFlows(property, defaults, asOf).years[0].netOperatingIncome
  const capSource = marketCap.sourceName === ANALYST_INPUT ? '(analyst input)' : `from ${marketCap.sourceName}`
  return estimate(noi1 / marketCap.value, 'Default year-1 NOI ÷ market cap rate', {
    notes: `Market cap rate ${(marketCap.value * 100).toFixed(2)}% ${capSource}`,
  })
}

/** Replaces the purchase price with an analyst's figure. */
export function withPurchasePrice(a: UnderwritingAssumptions, price: number): UnderwritingAssumptions {
  return { ...a, acquisition: { ...a.acquisition, purchasePrice: fromImport(price, ANALYST_INPUT) } }
}

/** True when a value is still a model default rather than an input. */
export function isEstimate(v: Sourced<unknown>): boolean {
  return v.source === 'estimated'
}
