import type { ISODate, Property, RepositioningPlan, UnderwritingAssumptions, UnderwritingResult } from '../../types'
import { fmt } from '../format'
import { estimate } from '../sourced'
import { changeText } from './scenarios'
import { runUnderwriting } from './summary'
import { asIsAssumptions, cellOf, rowBuilder, text, type ValueAddCell, type ValueAddRow } from './valueAdd'

/**
 * As-is vs Value-add for the commercial plan (convention 20h): the same
 * assumptions run with the plan off and on, at the same price. Both are
 * ordinary engine runs; only the plan's own measures are worked out here.
 */

/** The renewal shares the plan is re-run at, as a talking point. */
export const RENEWAL_SHARES = [1, 0.5, 0] as const

/** The plan's own measures, from its run and the as-is run. */
export interface PlanMeasures {
  /** TI and commissions over the hold, value-add minus as-is. */
  addedLeasing: number
  /** Year-1 premium × included SF ÷ budget; null without a budget. */
  returnOnCost: number | null
  /** Stabilized NOI uplift ÷ (spend + added TI and commissions); null when the cost isn't positive. */
  noiReturnOnCost: number | null
  /** Exit value uplift − spend − added TI and commissions. */
  valueCreated: number
  npvChange: number
}

const leasingCost = (r: UnderwritingResult) => r.cashFlows.reduce((s, c) => s + c.tenantImprovements + c.leasingCommissions, 0)

export function planMeasures(asIs: UnderwritingResult, valueAdd: UnderwritingResult): PlanMeasures {
  const plan = valueAdd.repositioning!
  const addedLeasing = leasingCost(valueAdd) - leasingCost(asIs)
  const cost = plan.spent + addedLeasing
  return {
    addedLeasing,
    returnOnCost: plan.reserve > 0 ? (plan.premiumPerSF * plan.includedSF) / plan.reserve : null,
    noiReturnOnCost: cost > 0 ? (valueAdd.metrics.exitNOI - asIs.metrics.exitNOI) / cost : null,
    valueCreated: valueAdd.metrics.exitValue - asIs.metrics.exitValue - cost,
    npvChange: valueAdd.metrics.npv - asIs.metrics.npv,
  }
}

export interface RenewalShareCase {
  share: number
  /** "100%" */
  label: string
  /** The case the rest of the comparison is at. */
  current: boolean
  leveredIRR: ValueAddCell
  /** Levered IRR against as-is, e.g. "+19 bps". */
  leveredIRRChange: ValueAddCell
  npvChange: ValueAddCell
  valueCreated: ValueAddCell
  noiReturnOnCost: ValueAddCell
}

export interface SpendYear {
  year: number
  spend: number
  cumulative: number
}

export type RepositioningComparison =
  | ({
      status: 'ok'
      plan: RepositioningPlan
      asIs: UnderwritingResult
      valueAdd: UnderwritingResult
      rows: ValueAddRow[]
      renewalShares: RenewalShareCase[]
      spendByYear: SpendYear[]
      /** "Month 12 (Year 1)", or that the work isn't finished at sale. */
      completion: string
      warnings: string[]
      notes: string[]
    } & PlanMeasures)
  | { status: 'unavailable'; reason: string }

export function completionText(p: RepositioningPlan): string {
  const when = `Month ${p.completionMonth} (Year ${Math.ceil(p.completionMonth / 12)})`
  return p.finished ? when : `Not finished in the hold: ${when.toLowerCase()}`
}

const cache = new WeakMap<UnderwritingAssumptions, { property: Property; asOf: ISODate; cmp: RepositioningComparison | null }>()

/** The comparison for assumptions with the commercial plan on; null when it is off or the property has none. */
export function repositioningComparison(property: Property, asOf: ISODate, a: UnderwritingAssumptions): RepositioningComparison | null {
  const hit = cache.get(a)
  if (hit && hit.property === property && hit.asOf === asOf) return hit.cmp
  const cmp = a.repositioning?.enabled ? compare(property, asOf, a) : null
  cache.set(a, { property, asOf, cmp })
  return cmp
}

/** A dollar change with its sign and no share of the base, e.g. "−$412,345". */
const dollars = (x: number): ValueAddCell => ({ value: x, display: changeText('usd', x, 0).display })

function withShare(a: UnderwritingAssumptions, share: number): UnderwritingAssumptions {
  const c = structuredClone(a)
  c.repositioning!.renewalShare = estimate(share, 'Renewal share case')
  return c
}

function compare(property: Property, asOf: ISODate, a: UnderwritingAssumptions): RepositioningComparison {
  const on = runUnderwriting(property, asOf, a)
  if (on.status === 'unavailable') return on
  const off = runUnderwriting(property, asOf, asIsAssumptions(a))
  if (off.status === 'unavailable') return off
  const v = on.result
  const x = off.result
  const plan = v.repositioning!
  const m = planMeasures(x, v)
  const completion = completionText(plan)
  const { both, planOnly } = rowBuilder(x, v)
  const zero = cellOf('usd', 0)
  const rate = fmt.pct(a.discountRate.value, 2)

  const rows: ValueAddRow[] = [
    both('year1NOI', 'Year-1 NOI', 'usd', (r) => r.cashFlows[0].netOperatingIncome),
    both('stabilizedNOI', `Stabilized NOI (normalized Year ${v.normalizedExitYear.year})`, 'usd', (r) => r.metrics.exitNOI),
    planOnly('completion', 'Work complete', 'text', text(completion)),
    planOnly('suites', 'Suites in the plan', 'text', text(`${plan.suites.length} of ${plan.suiteCount} · ${fmt.sf(plan.includedSF)}`)),
    planOnly('reserve', 'Renovation reserve (equity at closing)', 'usd', cellOf('usd', plan.reserve), zero),
    planOnly('spend', 'Total renovation spend', 'usd', cellOf('usd', plan.spent), zero),
    planOnly('unspent', 'Unspent reserve returned at sale', 'usd', cellOf('usd', plan.unspent), zero),
    both('leasingCost', 'TI & commissions over the hold', 'usd', leasingCost),
    planOnly('returnOnCost', 'Return on cost, full premium (premium × SF ÷ budget)', 'pct', cellOf('pct', m.returnOnCost)),
    planOnly('noiReturnOnCost', 'Return on cost, NOI (NOI uplift ÷ spend + added TI & LC)', 'pct', cellOf('pct', m.noiReturnOnCost)),
    both('exitValue', 'Exit value (gross)', 'usd', (r) => r.metrics.exitValue),
    planOnly('valueCreated', 'Value created (exit uplift − spend − added TI & LC)', 'usd', cellOf('usd', m.valueCreated)),
    both('npv', `NPV at ${rate} (unlevered)`, 'usd', (r) => r.metrics.npv),
    both('equityRequired', 'Equity required', 'usd', (r) => r.metrics.equityRequired),
    both('unleveredIRR', 'Unlevered IRR', 'pct', (r) => r.metrics.unleveredIRR),
    both('leveredIRR', 'Levered IRR', 'pct', (r) => r.metrics.leveredIRR),
    both('equityMultiple', 'Levered multiple', 'multiple', (r) => r.metrics.equityMultiple),
    both('minimumDSCR', 'Minimum DSCR', 'multiple', (r) => r.metrics.minimumDSCR),
  ]
  // An NPV near zero makes its percent change meaningless; show the dollars alone.
  rows.find((r) => r.key === 'npv')!.change = dollars(m.npvChange)

  const share = a.repositioning!.renewalShare.value
  const renewalShares = RENEWAL_SHARES.map((s): RenewalShareCase => {
    const run = s === share ? on : runUnderwriting(property, asOf, withShare(a, s))
    const base = { share: s, label: fmt.pctShort(s), current: s === share }
    if (run.status === 'unavailable') {
      const none = text('—')
      return { ...base, leveredIRR: none, leveredIRRChange: none, npvChange: none, valueCreated: none, noiReturnOnCost: none }
    }
    const k = planMeasures(x, run.result)
    const [irr, was] = [run.result.metrics.leveredIRR, x.metrics.leveredIRR]
    return {
      ...base,
      leveredIRR: cellOf('pct', irr),
      leveredIRRChange: irr === null || was === null ? text('—') : { value: irr - was, display: changeText('pct', irr, was).display },
      npvChange: dollars(k.npvChange),
      valueCreated: cellOf('usd', k.valueCreated),
      noiReturnOnCost: cellOf('pct', k.noiReturnOnCost),
    }
  })

  let cumulative = 0
  const spendByYear = v.cashFlows.map((c) => ({ year: c.year, spend: c.renovationCapex, cumulative: (cumulative += c.renovationCapex) }))

  const warnings: string[] = []
  const uplift = v.metrics.exitValue - x.metrics.exitValue
  if (!plan.suites.length) {
    // The plan's own warning already says it does nothing.
  } else if (m.valueCreated <= 0) {
    warnings.push(
      `Value-add plan: the exit value rises ${fmt.usd(uplift)} on ${fmt.usd(plan.spent)} of renovation and ${fmt.usd(m.addedLeasing)} of added TI and commissions, ` +
        `so the plan creates no value (${fmt.usd(m.valueCreated)}).`,
    )
  } else if (m.npvChange <= 0) {
    warnings.push(
      `Value-add plan: value created is ${fmt.usd(m.valueCreated)} in sale-date dollars, but NPV at ${rate} falls ${fmt.usd(-m.npvChange)}: ` +
        'the premium arrives too late to pay for the money spent up front.',
    )
  }

  const exitCap = fmt.pct(a.exit.exitCapRate.value, 2)
  const notes = [`Both cases at the same purchase price (${fmt.money(v.metrics.purchasePrice)}); the as-is case is these assumptions with the plan off.`]
  notes.push(`Compare the NOI return on cost with the ${exitCap} exit cap. Both cases use that cap: no credit for a better building.`)
  if (m.addedLeasing < 0) notes.push('TI and commissions are lower than as-is: built-out suites need less TI, or a rollover moved past the sale, where the next owner pays for it.')
  notes.push('Value created sets sale-date dollars against money spent years earlier; the NPV change accounts for the timing.')

  return { status: 'ok', plan, asIs: x, valueAdd: v, rows, ...m, renewalShares, spendByYear, completion, warnings, notes }
}
