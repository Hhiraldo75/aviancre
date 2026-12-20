import type {
  ISODate,
  MarketLeasingAssumptions,
  PlanSuite,
  Property,
  RepositioningAssumptions,
  RepositioningPlan,
  SuiteLease,
  UnderwritingAssumptions,
} from '../../types'
import { fmt, slug } from '../format'
import { activeLeases, vacantSpaces } from '../metrics'
import { monthAfter } from './timeline'

/**
 * The commercial value-add plan (convention 20): one renovation program with
 * one completion date. Pure plan arithmetic; the lease chains that use it are
 * in commercial.ts. Times are months from the analysis start, as there.
 */

/** Float slack when a lease start is compared with the completion date. */
const EPS = 1e-9

export interface PlanSpace extends PlanSuite {
  /** First month no longer leased: 0 for a vacant suite. */
  endMonth: number
}

/**
 * Every suite the engine models, in its order: in-place leases, then vacant
 * suites (including those whose lease ended before the analysis starts). Keys
 * start with a letter, so numeric suites keep this order in an object, and a
 * repeated suite name gets a number.
 */
export function planSpaces(property: Property, asOf: ISODate, start: ISODate): PlanSpace[] {
  if (property.rentRoll.kind !== 'commercial') return []
  const used = new Set<string>()
  const keyFor = (suite: string) => {
    const root = `s-${slug(suite) || 'suite'}`
    let key = root
    for (let n = 2; used.has(key); n++) key = `${root}--${n}`
    used.add(key)
    return key
  }
  return [
    ...activeLeases(property, asOf, start).map((l) => ({
      key: keyFor(l.suite),
      suite: l.suite,
      tenant: l.tenantName,
      sf: l.leasedSF,
      endMonth: monthAfter(start, l.expirationDate),
    })),
    ...vacantSpaces(property.rentRoll, asOf, start).map((v) => ({ key: keyFor(v.suite), suite: v.suite, sf: v.sf, endMonth: 0 })),
  ]
}

/** The plan when it is on for a commercial property. */
export function activePlan(a: UnderwritingAssumptions): RepositioningAssumptions | undefined {
  return a.repositioning?.enabled ? a.repositioning : undefined
}

export const isIncluded = (va: RepositioningAssumptions, key: string) => va.suites[key]?.value === 1
export const includedSuites = (va: RepositioningAssumptions) => va.spaces.filter((x) => isIncluded(va, x.key))
export const includedSF = (va: RepositioningAssumptions) => includedSuites(va).reduce((s, x) => s + x.sf, 0)

/** The whole budget in dollars, whichever basis it was entered in. */
export const planBudget = (va: RepositioningAssumptions) => (va.budgetBasis.value === 1 ? va.budget.value : va.budget.value * includedSF(va))

/** The premium in Year-1 dollars per SF per year, whichever basis it was entered in. */
export const planPremium = (va: RepositioningAssumptions, leasing: Pick<MarketLeasingAssumptions, 'marketRent'>) =>
  va.premiumBasis.value === 1 ? va.premium.value * leasing.marketRent.value : va.premium.value

/** The last month of work; the program is complete at its end. */
export const completionMonth = (va: RepositioningAssumptions) => va.startMonth.value + va.durationMonths.value - 1

/** Plan figures the lease chains need, worked out once per run. */
export interface PlanTerms {
  completion: number
  finished: boolean
  /** Year-1 premium per SF. */
  premium: number
  renewalShare: number
  tiChange: number
  downtimeChange: number
  includes: (key: string) => boolean
  /** When an included vacant suite opens, given its own lease-up time. */
  opensAt: (leaseUp: number) => number
  /** A lease starting then is after completion, so it carries the premium. */
  renovatedAt: (start: number) => boolean
}

export function planTerms(va: RepositioningAssumptions, leasing: MarketLeasingAssumptions, holdYears: number): PlanTerms {
  const completion = completionMonth(va)
  const finished = completion <= holdYears * 12
  return {
    completion,
    finished,
    premium: planPremium(va, leasing),
    renewalShare: va.renewalShare.value,
    tiChange: va.tiChangePerSF.value,
    downtimeChange: va.downtimeChangeMonths.value,
    includes: (key) => isIncluded(va, key),
    opensAt: (leaseUp) => (va.holdVacant.value === 1 ? Math.max(leaseUp, completion + va.leaseUpAfterCompletion.value) : leaseUp),
    renovatedAt: (start) => finished && start >= completion - EPS,
  }
}

/** Budget spent in each month of the hold (0-based); nothing is spent after it. */
export function monthlySpend(va: RepositioningAssumptions, holdYears: number): number[] {
  const first = va.startMonth.value - 1
  const last = completionMonth(va)
  const each = planBudget(va) / va.durationMonths.value
  return Array.from({ length: holdYears * 12 }, (_, m) => (m >= first && m < last ? each : 0))
}

/** The plan's totals and warnings, once its leases are modeled. */
export function planResult(
  va: RepositioningAssumptions,
  leasing: MarketLeasingAssumptions,
  holdYears: number,
  leases: SuiteLease[],
): RepositioningPlan {
  const suites = includedSuites(va)
  const completion = completionMonth(va)
  const holdMonths = holdYears * 12
  const reserve = planBudget(va)
  // Counted in whole months, so a budget fully spent leaves exactly nothing.
  const monthsSpent = Math.max(0, Math.min(completion, holdMonths) - (va.startMonth.value - 1))
  const spent = reserve * (monthsSpent / va.durationMonths.value)
  const renovated = new Set(leases.filter((l) => l.renovated && l.start < holdMonths).map((l) => l.key))
  const plan = {
    suites,
    includedSF: includedSF(va),
    suiteCount: va.spaces.length,
    reserve,
    spent,
    unspent: reserve - spent,
    premiumPerSF: planPremium(va, leasing),
    completionMonth: completion,
    finished: completion <= holdMonths,
    renovatedSF: suites.filter((x) => renovated.has(x.key)).reduce((s, x) => s + x.sf, 0),
    leases,
  }
  return { ...plan, warnings: planWarnings(plan, holdYears) }
}

/** The month a time falls in: a lease starting at 6.15 starts in month 7. */
export const monthOf = (t: number) => Math.floor(t + EPS) + 1

const suiteName = (x: PlanSuite) => `${x.suite} (${x.tenant ?? 'vacant'}, ${fmt.sf(x.sf)})`

function planWarnings(p: Omit<RepositioningPlan, 'warnings'>, holdYears: number): string[] {
  const out: string[] = []
  if (!p.suites.length) return ['Value-add plan: no suites are included, so the plan does nothing.']
  if (!p.finished) {
    out.push(
      `Value-add plan: the work finishes in month ${p.completionMonth}, after the ${holdYears}-year hold, so no lease gets the premium; ` +
        `the unspent reserve (${fmt.usd(p.unspent)}) is returned at sale.`,
    )
    return out
  }
  for (const x of p.suites) {
    const chain = p.leases.filter((l) => l.key === x.key)
    const first = chain[0]
    if (!first || first.renovated) continue
    const next = chain.find((l) => l.renovated)
    out.push(
      `Value-add plan: suite ${suiteName(x)} re-leases in month ${monthOf(first.start)}, before the work is complete at the end of month ${p.completionMonth}, ` +
        `so it leases at market without the premium${next ? ` until its next roll, about month ${monthOf(next.start)}` : ' for the rest of the model'}.`,
    )
  }
  const without = p.includedSF - p.renovatedSF
  if (without > 0) {
    out.push(`Value-add plan: ${fmt.sf(without)} of the ${fmt.sf(p.includedSF)} included has no lease at the premium starting within the ${holdYears}-year hold.`)
  }
  return out
}
