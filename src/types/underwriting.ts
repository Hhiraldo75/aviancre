import type { Bps, ISODate, Pct, Sourced, USD } from './common'
import type { T12Category } from './t12'

export type Scenario = 'base' | 'downside' | 'upside'

/**
 * Every numeric assumption is Sourced so the UI can badge defaults ("EST")
 * versus analyst inputs. The engine reads `.value`.
 */
type S = Sourced<number>

/** Acquisition basis and hold period. */
export interface AcquisitionAssumptions {
  purchasePrice: Sourced<USD>
  /** Cap rate the estimated price is based on: default year-1 NOI ÷ this rate. Unused once a price is entered. */
  marketCapRate: Sourced<Pct>
  closingCostsPct: Sourced<Pct>
  analysisStartDate: ISODate
  holdYears: S
  /** Upfront capital plan (renovations, deferred maintenance). */
  initialCapex: Sourced<USD>
}

/** Terms used when space is re-leased to a new tenant or renewed. */
export interface LeasingTerms {
  termMonths: S
  freeRentMonths: S
  tiPerSF: Sourced<USD>
  /** Leasing commission as a percent of total base rent over the term. */
  leasingCommissionPct: Sourced<Pct>
}

/** Argus-style market leasing assumptions applied when leases roll. */
export interface MarketLeasingAssumptions {
  /** Year-1 market rent (per SF/yr commercial, per unit/mo multifamily). */
  marketRent: Sourced<USD>
  marketRentGrowth: Sourced<Pct>
  /** Probability an expiring tenant renews; blends new and renewal terms. */
  renewalProbability: Sourced<Pct>
  /** Months a suite sits vacant before a new tenant starts. */
  downtimeMonths: S
  newLease: LeasingTerms
  renewal: LeasingTerms
  /** Annual escalation on newly signed leases. */
  newLeaseEscalationPct: Sourced<Pct>
  /** Recovery structure for suites vacant at acquisition once they lease up (base year = lease start). */
  vacantSpaceRecovery: 'net' | 'base-year' | 'none'
}

/** One line of the operating expense budget. */
export interface ExpenseLine {
  label: string
  annualAmount: Sourced<USD>
  /** Whether tenants reimburse this line under their recovery terms. */
  recoverable: boolean
  /** Set when the line is a T-12 category; the engine doesn't read it. */
  t12Category?: T12Category
}

export interface OperatingAssumptions {
  /** General vacancy applied on top of modeled lease-by-lease vacancy. */
  generalVacancyPct: Sourced<Pct>
  creditLossPct: Sourced<Pct>
  expenses: ExpenseLine[]
  expenseGrowth: Sourced<Pct>
  /**
   * Year-1 other income (parking, laundry, storage…), grown at market rent
   * growth. Set from a T-12; for multifamily it replaces the rent roll's other
   * income. Absent: the rent roll's figure (multifamily) or none (commercial).
   */
  otherIncomeYear1?: Sourced<USD>
  /** Management fee as a percent of effective gross income. */
  managementFeePct: Sourced<Pct>
  /** Ongoing capital reserves per SF (or per unit) per year. */
  capitalReservesPerYear: Sourced<USD>
}

/** Unit turnover, multifamily only. */
export interface MultifamilyAssumptions {
  /** Share of units that turn over each year. */
  turnoverRate: Sourced<Pct>
  /** Make-ready cost per move-out, in year-1 dollars. */
  turnoverCostPerUnit: Sourced<USD>
  /** Vacant units leased per month (pre-leased first). Unit-level rent rolls only. */
  leaseUpUnitsPerMonth?: S
  /** Cap on a renewing tenant's rent increase; the renewal rent is the lower of market and in-place × (1 + cap). Unit-level rent rolls only. */
  maxRenewalIncreasePct?: Sourced<Pct>
}

/**
 * Value-add business plan, unit rent rolls only: units are renovated at their
 * next roll and re-lease at market + a premium. Funded by a reserve of
 * units × cost, paid in with equity at closing; what's left returns at sale.
 */
export interface ValueAddAssumptions {
  /** Off by default; the engine ignores every other field while off. */
  enabled: boolean
  /** Units on the rent roll: the most that can be renovated. */
  units: number
  /** Units to renovate (whole number). */
  unitCount: S
  /** 1-based analysis month the first renovation can start. */
  startMonth: S
  /** Most renovations started in one month. */
  maxPerMonth: S
  /** Renovation cost per unit, fixed nominal dollars. */
  costPerUnit: Sourced<USD>
  /** Rent premium per renovated unit per month, Year-1 dollars, grown with market rent. */
  premiumMonthly: Sourced<USD>
  /** Whole months a unit is offline for renovation, with no rent. */
  downtimeMonths: S
}

/** A leased or vacant suite the commercial value-add plan can include. */
export interface PlanSuite {
  /** From the suite's name, so it survives a lease turning into a vacancy; unique on the rent roll. */
  key: string
  suite: string
  /** The in-place tenant; absent on a vacant suite. */
  tenant?: string
  sf: number
}

/**
 * Value-add business plan for office, retail and industrial (convention 20):
 * one renovation program with one completion date. Leases on the included
 * suites that start after it are at market + a premium. Funded like the
 * apartment plan, by a reserve paid in with equity at closing.
 */
export interface RepositioningAssumptions {
  /** Off by default; the engine ignores every other field while off. */
  enabled: boolean
  /** Every suite on the rent roll, leases first. Not an input. */
  spaces: PlanSuite[]
  /** 0: the budget is $/SF of included suites; 1: a total in dollars. */
  budgetBasis: S
  budget: Sourced<USD>
  /** 1-based analysis month the spending starts. */
  startMonth: S
  /** Months the budget is spent over; the work is complete at the end of the last one. */
  durationMonths: S
  /** 0: the premium is $/SF/yr in Year-1 dollars; 1: a share of Year-1 market rent. */
  premiumBasis: S
  premium: S
  /** Share of the premium a renewing tenant pays. */
  renewalShare: Sourced<Pct>
  /** 1: included vacant suites stay off the market until the work is done; 0: they lease on their own schedule. */
  holdVacant: S
  /** Months from completion until held suites lease. */
  leaseUpAfterCompletion: S
  /** Change in new-tenant TI on renovated space, $/SF; negative when the budget already built the suite out. */
  tiChangePerSF: Sourced<USD>
  /** Change in new-tenant downtime on renovated space, months; can be negative. */
  downtimeChangeMonths: S
  /** 1 when the suite is in the plan, by `spaces` key. */
  suites: Record<string, S>
}

/** Fixed rate, or floating off an index that can be pulled live from FRED. */
export type InterestRate =
  | { type: 'fixed'; rate: Sourced<Pct> }
  | { type: 'index-plus-spread'; index: 'treasury-10y' | 'sofr'; spreadBps: Sourced<Bps> }

export interface DebtAssumptions {
  enabled: boolean
  /** Loan-to-value at acquisition. */
  ltv: Sourced<Pct>
  rate: InterestRate
  amortizationYears: S
  interestOnlyYears: S
  loanFeesPct: Sourced<Pct>
}

export interface ExitAssumptions {
  exitCapRate: Sourced<Pct>
  sellingCostsPct: Sourced<Pct>
  /** Value on forward (year N+1) NOI, which is standard practice. */
  capForwardNOI: boolean
}

export interface UnderwritingAssumptions {
  scenario: Scenario
  acquisition: AcquisitionAssumptions
  leasing: MarketLeasingAssumptions
  operating: OperatingAssumptions
  multifamily?: MultifamilyAssumptions
  /** Present for unit rent rolls only. */
  valueAdd?: ValueAddAssumptions
  /** The commercial value-add plan; present for office, retail, industrial and mixed-use. */
  repositioning?: RepositioningAssumptions
  debt: DebtAssumptions
  exit: ExitAssumptions
  /** Discount rate for NPV. */
  discountRate: Sourced<Pct>
  /** Levered IRR the max bid is solved for. */
  targetLeveredIRR: Sourced<Pct>
}

/** One year of the cash flow waterfall. All values in USD. */
export interface AnnualCashFlow {
  year: number
  /** Average share of rentable SF (or units) physically occupied, before general vacancy. */
  occupancy: Pct
  /** Multifamily: every unit at market rent. */
  grossPotentialRent: USD
  /** Market rent minus in-place rent on leased units; multifamily only (negative when in-place is above market). */
  lossToLease: USD
  /** Vacancy from lease rollover downtime and unleased space (and value-add renovation downtime). */
  absorptionTurnoverVacancy: USD
  /** Value-add plan: the renovation downtime (commercial: months a vacant suite is held) within absorption & turnover vacancy; it doesn't offset the general vacancy floor (0 when off). */
  renovationDowntime: USD
  freeRent: USD
  expenseRecoveries: USD
  otherIncome: USD
  generalVacancy: USD
  creditLoss: USD
  effectiveGrossIncome: USD
  /** Included in operatingExpenses. */
  managementFee: USD
  /** Property expenses plus the management fee. */
  operatingExpenses: USD
  netOperatingIncome: USD
  tenantImprovements: USD
  leasingCommissions: USD
  capitalReserves: USD
  /** Value-add plan: renovation cost spent this year, below NOI (0 when the plan is off). */
  renovationCapex: USD
  /** Value-add plan: the same amount, drawn from the renovation reserve (0 when off). */
  renovationReserveDraw: USD
  /** Value-add plan: renovations started this year (0 when off). */
  unitsRenovated: number
  cashFlowBeforeDebt: USD
  debtService: USD
  /** Operating cash flow after debt service, before sale proceeds. */
  cashFlowAfterDebt: USD
  /** Sale price net of selling costs (final hold year only). */
  saleProceeds: USD
  /** Loan balance repaid at sale (final hold year only). */
  loanPayoff: USD
  /** Value-add plan: reserve left at sale, returned to equity (final hold year only; 0 when off). */
  unspentReserveReturned: USD
  /** Cash flow before debt + sale proceeds: the unlevered IRR stream. */
  unleveredCashFlow: USD
  /** Cash flow after debt + sale proceeds − payoff: the levered IRR stream. */
  leveredCashFlow: USD
}

export interface UnderwritingMetrics {
  purchasePrice: USD
  /** Price + closing costs + initial capex (+ the renovation reserve when the value-add plan is on). */
  totalCost: USD
  closingCosts: USD
  /** Lender fee on the loan amount; paid from equity. */
  loanFee: USD
  goingInCapRate: Pct
  /** Exit-year NOI as modeled, including rollover vacancy and free rent. */
  exitNOIRaw: USD
  /** Exit-year NOI with rollover vacancy and free rent replaced by general vacancy; used for the sale. */
  exitNOI: USD
  /** Gross sale value: normalized exit NOI ÷ exit cap. */
  exitValue: USD
  sellingCosts: USD
  /** Sale value after selling costs, before loan payoff. */
  netSaleProceeds: USD
  pricePerSF: USD
  unleveredIRR: Pct | null
  leveredIRR: Pct | null
  /** Levered when debt is enabled: total distributions ÷ equity. */
  equityMultiple: number
  unleveredEquityMultiple: number
  /** Levered cash flow ÷ equity, by hold year. */
  cashOnCashByYear: Pct[]
  averageCashOnCash: Pct | null
  /** NOI ÷ debt service, by hold year. */
  dscrByYear: number[]
  minimumDSCR: number | null
  /** Year-1 NOI / loan amount. */
  debtYield: Pct | null
  /** Annual amortizing debt service ÷ loan amount. */
  loanConstant: Pct | null
  loanAmount: USD
  /** Loan balance repaid at sale. */
  loanPayoff: USD
  equityRequired: USD
  npv: USD
  /** Weighted average lease term remaining, in years (commercial only). */
  walt: number | null
  /** Average in-place rent on `asOf` ($/SF/yr commercial, $/unit/mo multifamily). */
  inPlaceRent: USD | null
  /** Year-1 market rent in the same basis. */
  marketRent: USD
  /** In-place ÷ market − 1: +0.35 means in-place rents are 35% above market. */
  inPlaceVsMarket: Pct | null
}

/** One renovation of the value-add plan. Months are 1-based analysis months. */
export interface Renovation {
  unit: string
  floorPlan: string
  /** Occupied: the resident moves out at the roll. Lease-up: renovated before its first lease. */
  status: 'occupied' | 'lease-up'
  /** The roll month the renovation starts in (offline from this month). */
  month: number
  /** The month the renovated unit leases again (month + downtime). */
  releaseMonth: number
  /** Monthly rent of the new lease: (market + premium) grown to the release month's year. */
  releaseRent: USD
  cost: USD
  /** Full cost per move-out (occupied units only), grown with expenses. */
  moveOutCost: USD
  /** Earlier eligible rolls passed over because that month's pace was full. */
  passedOver: number
}

/** What the value-add plan did in this run. */
export interface ValueAddPlan {
  target: number
  /** Renovations started within the hold. */
  renovated: number
  /** Funded with equity at closing: target × cost per unit. */
  reserve: USD
  /** Drawn from the reserve: renovated × cost per unit. */
  spent: USD
  /** Returned to equity at sale. */
  unspent: USD
  /** Release month of the last renovation once the target is reached; null otherwise. */
  finishMonth: number | null
  /** In the order they start (by month, then rent-roll order). */
  renovations: Renovation[]
}

/** A modeled lease on an included suite. Times are months from the analysis start, as in the engine. */
export interface SuiteLease {
  key: string
  suite: string
  sf: number
  /** 1 for the first lease after the in-place lease or vacancy. */
  order: number
  /** When the space was last leased (0 for a vacant suite's first lease). */
  from: number
  /** Blended start of the lease. */
  start: number
  end: number
  /** The lease starts after completion, so it carries the premium. */
  renovated: boolean
  /** Months a vacant suite was held past its own lease-up. */
  heldMonths: number
  /** Starting rents per SF per year: new tenant, renewal, and the blend the lease pays. */
  newRentPerSF: number
  renewalRentPerSF: number
  rentPerSF: number
  freeRentMonths: number
  tiPerSF: number
  lcPerSF: number
}

/** What the commercial value-add plan did in this run. */
export interface RepositioningPlan {
  suites: PlanSuite[]
  /** SF of the included suites. */
  includedSF: number
  /** Suites on the rent roll. */
  suiteCount: number
  /** The whole budget, funded with equity at closing. */
  reserve: USD
  /** Spent within the hold. */
  spent: USD
  unspent: USD
  /** Year-1 premium per SF. */
  premiumPerSF: number
  /** Last month of work, 1-based. */
  completionMonth: number
  /** The work is complete within the hold. */
  finished: boolean
  /** Included SF with a renovated lease starting within the hold. */
  renovatedSF: number
  /** Every modeled lease on the included suites, in rent-roll order, then by start. */
  leases: SuiteLease[]
  warnings: string[]
}

export interface UnderwritingResult {
  propertyId: string
  assumptions: UnderwritingAssumptions
  /** Hold years 1..N. */
  cashFlows: AnnualCashFlow[]
  /** Year N+1, modeled only to value the exit on forward NOI (no debt or sale lines). */
  forwardYear: AnnualCashFlow
  /** The exit year (normally N+1) with rollover vacancy and free rent replaced by general vacancy. */
  normalizedExitYear: AnnualCashFlow
  metrics: UnderwritingMetrics
  generatedAt: string
  /** Present when the value-add plan is on. */
  valueAdd?: ValueAddPlan
  /** Present when the commercial value-add plan is on. */
  repositioning?: RepositioningPlan
  /** Plain-language flags, e.g. "DSCR below 1.25x in year 3". */
  warnings: string[]
  /** Context that isn't a risk flag, e.g. that the price is a model estimate. */
  notes: string[]
  /** SF whose lease ends in each hold year (commercial; zeros for multifamily). */
  expirations: {
    /** In-place leases only. */
    inPlaceSF: number[]
    /** In-place plus modeled re-leased space that rolls again within the hold. */
    totalSF: number[]
  }
}

/** Variables an analyst can flex in a sensitivity grid. */
export type SensitivityVariable =
  | 'exitCapRate'
  | 'marketRentGrowth'
  | 'purchasePrice'
  | 'renewalProbability'
  | 'interestRate'

/** Metrics a sensitivity grid can show; higher is better for each. */
export type SensitivityMetric = keyof Pick<UnderwritingMetrics, 'leveredIRR' | 'unleveredIRR' | 'equityMultiple'>

/** One row or column of a sensitivity grid: the input's value and its change from the current case. */
export interface SensitivityAxis {
  value: number
  delta: number
}

export interface SensitivityCell {
  /** The current case: no input changed. */
  center: boolean
  /** null when the metric can't be computed for this cell. */
  metrics: Record<SensitivityMetric, number | null>
}

export interface SensitivityGrid {
  rowVariable: SensitivityVariable
  columnVariable: SensitivityVariable
  rows: SensitivityAxis[]
  columns: SensitivityAxis[]
  /** cells[row][column], one engine run each. */
  cells: SensitivityCell[][]
}
