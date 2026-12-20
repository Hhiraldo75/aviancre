/**
 * Shared checks for the golden benchmark tests (*.golden.test.ts): compare an
 * engine run against a frozen `npm run underwrite` CSV in __fixtures__/.
 * Test-only; nothing in the app imports this.
 */
import { expect, it } from 'vitest'
import type { AnnualCashFlow, ISODate, Property, UnderwritingMetrics, UnderwritingResult } from '../../types'
import { parseCSV } from '../csv'
import { parseAssumptionSetFile, type SavedAssumptionSet } from './assumptionSets'
import { loanSchedule } from './finance'

const DOLLARS = 1
const RATE = 0.0001
const DSCR = 0.01
/** The loan schedule is frozen at full precision, so it is held to the cent. */
const CENT = 0.01
/** Rates, multiples, DSCRs and WALT in the frozen JSON are at full precision. */
const RATIO = 1e-6
/** Years. WALT runs from the analysis start (Nov 1, 2026), not the Oct 4 analysis date. */
const WALT = 0.01

/**
 * A golden fixture's validation assumption set (__fixtures__/*-validation.assumptions.json):
 * every Base assumption pinned at the value the Excel match used, so the
 * benchmark stays true when the app's market-based defaults move. Throws if
 * the file no longer loads for the property.
 */
export function validationSet(json: unknown, property: Property, asOf: ISODate): SavedAssumptionSet {
  const { set, errors } = parseAssumptionSetFile(json, property, asOf)
  if (!set) throw new Error(`${property.id} validation set: ${errors.join(' ')}`)
  return set
}

type LineField = keyof Omit<AnnualCashFlow, 'year'>

/** Fixture line label → engine field, in report order (commercial). */
const LINES: Record<string, LineField> = {
  Occupancy: 'occupancy',
  'Gross potential rent': 'grossPotentialRent',
  'Less: absorption & turnover vacancy': 'absorptionTurnoverVacancy',
  'Less: free rent': 'freeRent',
  'Expense recoveries': 'expenseRecoveries',
  'Other income': 'otherIncome',
  'Less: general vacancy': 'generalVacancy',
  'Less: credit loss': 'creditLoss',
  'Effective gross income': 'effectiveGrossIncome',
  'Operating expenses (incl. mgmt)': 'operatingExpenses',
  '  of which management fee': 'managementFee',
  'Net operating income': 'netOperatingIncome',
  'Tenant improvements': 'tenantImprovements',
  'Leasing commissions': 'leasingCommissions',
  'Capital reserves': 'capitalReserves',
  'Cash flow before debt': 'cashFlowBeforeDebt',
  'Debt service': 'debtService',
  'Cash flow after debt': 'cashFlowAfterDebt',
  'Net sale proceeds': 'saleProceeds',
  'Loan payoff': 'loanPayoff',
  'Unlevered cash flow': 'unleveredCashFlow',
  'Levered cash flow': 'leveredCashFlow',
}

/** Multifamily report order: physical occupancy, rent at market, then loss to lease; turnover costs in place of TI. */
const MULTIFAMILY_LINES: Record<string, LineField> = Object.fromEntries(
  Object.entries(LINES).flatMap(([label, key]): [string, LineField][] => {
    if (key === 'occupancy') return [['Physical occupancy (before general vacancy)', key]]
    if (key === 'grossPotentialRent') return [['Gross potential rent (at market)', key], ['Less: loss to lease', 'lossToLease']]
    if (key === 'tenantImprovements') return [['Turnover costs', key]]
    return [[label, key]]
  }),
)

/** With the value-add plan on (convention 19): its rows, where the report puts them. */
const VALUE_ADD_LINES: Record<string, LineField> = Object.fromEntries(
  Object.entries(MULTIFAMILY_LINES).flatMap(([label, key]): [string, LineField][] => {
    if (key === 'occupancy') return [[label, key], ['Units renovated (started)', 'unitsRenovated']]
    if (key === 'absorptionTurnoverVacancy') return [[label, key], ['  of which renovation downtime', 'renovationDowntime']]
    if (key === 'capitalReserves') return [[label, key], ['Renovation capex', 'renovationCapex'], ['Funded from renovation reserve', 'renovationReserveDraw']]
    if (key === 'loanPayoff') return [[label, key], ['Unspent reserve returned', 'unspentReserveReturned']]
    return [[label, key]]
  }),
)

/** With the commercial value-add plan on (convention 20): its rows, where the report puts them. */
const REPOSITIONING_LINES: Record<string, LineField> = Object.fromEntries(
  Object.entries(LINES).flatMap(([label, key]): [string, LineField][] => {
    if (key === 'absorptionTurnoverVacancy') return [[label, key], ['  of which held for renovation', 'renovationDowntime']]
    if (key === 'capitalReserves') return [[label, key], ['Renovation capex', 'renovationCapex'], ['Funded from renovation reserve', 'renovationReserveDraw']]
    if (key === 'loanPayoff') return [[label, key], ['Unspent reserve returned', 'unspentReserveReturned']]
    return [[label, key]]
  }),
)

/** Engine value for a fixture column: Year 0, Years 1–10, then both Year-11 columns. */
function engineValue(r: UnderwritingResult, key: LineField, column: number): number | null {
  if (column === 0) {
    if (key === 'unleveredCashFlow') return -r.metrics.totalCost
    if (key === 'leveredCashFlow') return -r.metrics.equityRequired
    return null
  }
  if (column <= r.cashFlows.length) return r.cashFlows[column - 1][key]
  return (column === r.cashFlows.length + 1 ? r.forwardYear : r.normalizedExitYear)[key]
}

/**
 * Every fixture check, against one engine result: each cash-flow line in every
 * year (both Year-11 columns included) within $1, price, loan, equity, sale and
 * payoff within $1, IRRs within 0.0001, minimum DSCR within 0.01, WALT within 0.01 years
 * (multifamily has no WALT: the fixture's "n/a" must stay n/a). With a
 * value-add plan on, its rows are checked too, the units renovated exactly.
 */
export function goldenChecks(r: UnderwritingResult, fixture: string) {
  const lines = r.assumptions.multifamily ? (r.valueAdd ? VALUE_ADD_LINES : MULTIFAMILY_LINES) : r.repositioning ? REPOSITIONING_LINES : LINES
  const rows = parseCSV(fixture)
  const headerAt = rows.findIndex((row) => row[0] === 'Line')
  const header = rows[headerAt]
  const blockEnd = rows.findIndex((row, i) => i > headerAt && row.length === 1 && row[0] === '')
  const cashFlowRows = rows.slice(headerAt + 1, blockEnd)
  const metricValue = (label: string) => {
    const row = rows.find((x) => x[0] === label && x.length === 2)
    if (!row) throw new Error(`fixture has no metric "${label}"`)
    return row[1]
  }
  const assumptionValue = (path: string) => {
    const row = rows.find((x) => x[0] === path && x.length === 4)
    if (!row) throw new Error(`fixture has no assumption "${path}"`)
    return Number(row[1])
  }
  const dollars = (s: string) => Number(s.replace(/[$,]/g, ''))
  const percent = (s: string) => Number(s.replace('%', '')) / 100
  const cashFlowCell = (label: string, column: string) => {
    const row = cashFlowRows.find((x) => x[0] === label)
    if (!row) throw new Error(`fixture has no line "${label}"`)
    return Number(row[header.indexOf(column)])
  }

  it('has the expected fixture shape', () => {
    expect(header).toEqual([
      'Line',
      'Year 0',
      ...Array.from({ length: 10 }, (_, i) => `Year ${i + 1}`),
      'Year 11 (forward, raw)',
      'Year 11 (normalized for sale)',
    ])
    expect(cashFlowRows.map((row) => row[0])).toEqual(Object.keys(lines))
    expect(r.cashFlows).toHaveLength(10)
    expect(r.normalizedExitYear.year).toBe(11)
  })

  for (const row of cashFlowRows) {
    const [label, ...cells] = row
    const key = lines[label]
    const tolerance = key === 'occupancy' ? RATE : key === 'unitsRenovated' ? 0 : DOLLARS
    it(`matches "${label.trim()}" in every year`, () => {
      let compared = 0
      cells.forEach((cell, column) => {
        if (cell === '') return // not applicable in this column (e.g. debt lines in year 11)
        const actual = engineValue(r, key, column)
        expect(actual, `${label.trim()}, ${header[column + 1]}`).not.toBeNull()
        expect(Math.abs(actual! - Number(cell)), `${label.trim()}, ${header[column + 1]}`).toBeLessThanOrEqual(tolerance)
        compared++
      })
      expect(compared).toBeGreaterThanOrEqual(10)
    })
  }

  it('matches both Year-11 NOI columns', () => {
    expect(Math.abs(r.forwardYear.netOperatingIncome - cashFlowCell('Net operating income', 'Year 11 (forward, raw)'))).toBeLessThanOrEqual(DOLLARS)
    expect(
      Math.abs(r.normalizedExitYear.netOperatingIncome - cashFlowCell('Net operating income', 'Year 11 (normalized for sale)')),
    ).toBeLessThanOrEqual(DOLLARS)
  })

  it('matches purchase price, loan, equity, sale proceeds and payoff within $1', () => {
    const m = r.metrics
    expect(Math.abs(m.purchasePrice - assumptionValue('acquisition.purchasePrice'))).toBeLessThanOrEqual(DOLLARS)
    expect(Math.abs(m.loanAmount - dollars(metricValue('Loan amount')))).toBeLessThanOrEqual(DOLLARS)
    expect(Math.abs(m.equityRequired + cashFlowCell('Levered cash flow', 'Year 0'))).toBeLessThanOrEqual(DOLLARS)
    expect(Math.abs(m.netSaleProceeds - cashFlowCell('Net sale proceeds', 'Year 10'))).toBeLessThanOrEqual(DOLLARS)
    expect(Math.abs(m.loanPayoff - cashFlowCell('Loan payoff', 'Year 10'))).toBeLessThanOrEqual(DOLLARS)
  })

  it('matches IRRs within 0.0001 and minimum DSCR within 0.01', () => {
    const m = r.metrics
    expect(Math.abs(m.unleveredIRR! - percent(metricValue('Unlevered IRR')))).toBeLessThanOrEqual(RATE)
    expect(Math.abs(m.leveredIRR! - percent(metricValue('Levered IRR')))).toBeLessThanOrEqual(RATE)
    expect(Math.abs(m.minimumDSCR! - Number(metricValue('Minimum DSCR').replace('x', '')))).toBeLessThanOrEqual(DSCR)
  })

  it('matches WALT within 0.01 years, measured from the analysis start', () => {
    expect(r.assumptions.acquisition.analysisStartDate).toBe('2026-11-01')
    const walt = metricValue('WALT (years)')
    if (walt === 'n/a') expect(r.metrics.walt).toBeNull()
    else expect(Math.abs(r.metrics.walt! - Number(walt))).toBeLessThanOrEqual(WALT)
  })
}

type LoanTotals = Record<'interest' | 'principal' | 'payment', number>

/** A __fixtures__/*-benchmark.json: what the CSV rounds or leaves out. Dollar metrics are whole dollars. */
export interface FrozenResult {
  analysisStartDate: ISODate
  loanScheduleByYear: (LoanTotals & { year: number; endingBalance: number })[]
  loanScheduleTotal: LoanTotals
  metrics: Partial<Record<keyof UnderwritingMetrics, number | number[]>>
}

/**
 * The checks against a frozen JSON: the monthly loan schedule totaled by year,
 * to the cent, and every return metric (dollars within $1, the rest within 1e-6).
 */
export function frozenChecks(r: UnderwritingResult, frozen: FrozenResult) {
  it('matches the monthly loan schedule, totaled by year, to the cent', () => {
    const a = r.assumptions
    const H = a.acquisition.holdYears.value
    const months = loanSchedule(r.metrics.loanAmount, a.debt.rate.type === 'fixed' ? a.debt.rate.rate.value : NaN, a.debt.amortizationYears.value * 12, a.debt.interestOnlyYears.value * 12, H * 12)
    expect(a.acquisition.analysisStartDate).toBe(frozen.analysisStartDate)
    expect(frozen.loanScheduleByYear).toHaveLength(H)
    const totals = { interest: 0, principal: 0, payment: 0 }
    for (const y of frozen.loanScheduleByYear) {
      const slice = months.slice((y.year - 1) * 12, y.year * 12)
      const sum = (k: 'interest' | 'principal' | 'payment') => slice.reduce((s, m) => s + m[k], 0)
      for (const k of ['interest', 'principal', 'payment'] as const) {
        expect(Math.abs(sum(k) - y[k]), `year ${y.year} ${k}`).toBeLessThanOrEqual(CENT)
        totals[k] += sum(k)
      }
      expect(Math.abs(slice[11].endingBalance - y.endingBalance), `year ${y.year} ending balance`).toBeLessThanOrEqual(CENT)
      expect(Math.abs(r.cashFlows[y.year - 1].debtService - y.payment), `year ${y.year} debt service`).toBeLessThanOrEqual(CENT)
    }
    for (const k of ['interest', 'principal', 'payment'] as const) {
      expect(Math.abs(totals[k] - frozen.loanScheduleTotal[k]), `total ${k}`).toBeLessThanOrEqual(CENT)
    }
  })

  it('matches every return metric', () => {
    const dollars = new Set(['purchasePrice', 'totalCost', 'loanAmount', 'equityRequired', 'npv', 'exitNOIRaw', 'exitNOI', 'exitValue', 'sellingCosts', 'netSaleProceeds', 'loanPayoff'])
    for (const [key, expected] of Object.entries(frozen.metrics)) {
      const actual = r.metrics[key as keyof UnderwritingMetrics]
      const tolerance = dollars.has(key) ? DOLLARS : RATIO
      if (Array.isArray(expected)) {
        expect(actual, key).toHaveLength(expected.length)
        expected.forEach((x, i) => expect(Math.abs((actual as number[])[i] - x), `${key} year ${i + 1}`).toBeLessThanOrEqual(tolerance))
      } else {
        expect(Math.abs((actual as number) - expected), key).toBeLessThanOrEqual(tolerance)
      }
    }
  })
}
