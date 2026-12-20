import type { ISODate, Lease, Property, Recovery, RepositioningPlan, SuiteLease, UnderwritingAssumptions } from '../../types'
import { activeLeases, currentRentPerSF, vacantSpaces } from '../metrics'
import { monthlyRecovery } from './recoveries'
import { activePlan, monthlySpend, planResult, planSpaces, planTerms } from './repositioning'
import { blendTerms, marketRentInYear, overlap, termsOf } from './rollover'
import { analysisYear, calendarYear, monthAfter, monthStart } from './timeline'

/** One month of commercial revenue and leasing cost, summed across all spaces. */
export interface MonthRow {
  grossPotentialRent: number
  absorptionTurnoverVacancy: number
  freeRent: number
  expenseRecoveries: number
  tenantImprovements: number
  leasingCommissions: number
  /** Building-wide recoverable expenses this month (before recoveries). */
  recoverableExpenses: number
  /** Building-wide expenses this month, recoverable or not. */
  totalExpenses: number
  /** SF covered by a lease or vacant space (should equal rentable SF). */
  potentialSF: number
  /** SF actually occupied this month (fractional months count partially). */
  occupiedSF: number
}

/** A fixed renewal option priced above market when the lease expires (the tenant won't exercise it). */
export interface AboveMarketOption {
  tenant: string
  suite: string
  expirationDate: ISODate
  optionRentPerSF: number
  marketRentPerSF: number
}

export interface CommercialMonths {
  months: MonthRow[]
  /** SF whose lease ends in each analysis year (index 0 = year 1), in-place and speculative. */
  expiringSFByYear: number[]
  /** The in-place leases' share of `expiringSFByYear`. */
  inPlaceExpiringSFByYear: number[]
  /** Fixed renewal options above market at expiration, within the modeled horizon. */
  aboveMarketOptions: AboveMarketOption[]
  /** Value-add plan on only (convention 20): its monthly lines, and what it did. */
  repositioning?: {
    /** Rent lost in the months vacant suites are held past their own lease-up; part of absorption & turnover vacancy. */
    held: number[]
    /** Budget spent, by hold month. */
    spend: number[]
    plan: RepositioningPlan
  }
}

const emptyRow = (): MonthRow => ({
  grossPotentialRent: 0,
  absorptionTurnoverVacancy: 0,
  freeRent: 0,
  expenseRecoveries: 0,
  tenantImprovements: 0,
  leasingCommissions: 0,
  recoverableExpenses: 0,
  totalExpenses: 0,
  potentialSF: 0,
  occupiedSF: 0,
})

/** Index of the first month whose 1st falls on or after `date`. */
function firstMonthOnOrAfter(start: ISODate, date: ISODate): number {
  return monthAfter(start, date) - (date.endsWith('-01') ? 1 : 0)
}

/**
 * Monthly lease-by-lease cash flows for a commercial property: in-place leases
 * to expiration, then a chain of blended speculative leases; vacant suites
 * (and suites whose lease ended before the analysis starts) lease up on
 * new-tenant terms and then roll the same way.
 */
export function commercialMonths(property: Property, a: UnderwritingAssumptions, asOf: ISODate): CommercialMonths {
  if (property.rentRoll.kind !== 'commercial') throw new Error(`${property.id} is not commercial`)
  const start = a.acquisition.analysisStartDate
  const holdYears = a.acquisition.holdYears.value
  const N = (holdYears + 1) * 12
  const rsf = property.physical.rentableSF.value
  const startCalYear = calendarYear(start)
  const { leasing, operating } = a
  const growth = operating.expenseGrowth.value
  const newTerms = termsOf(leasing.newLease)
  const renewalTerms = termsOf(leasing.renewal)
  const escalation = leasing.newLeaseEscalationPct.value

  // The value-add plan (convention 20); every use below is skipped while it is off.
  const va = activePlan(a)
  const terms = va && planTerms(va, leasing, holdYears)
  const keys = va ? planSpaces(property, asOf, start).map((x) => x.key) : []
  const held = Array.from({ length: va ? N : 0 }, () => 0)
  const suiteLeases: SuiteLease[] = []
  /** The premium grown to an analysis year. */
  const premiumInYear = (year: number) => terms!.premium * Math.pow(1 + leasing.marketRentGrowth.value, year - 1)

  const recoverableYear1 = operating.expenses.filter((e) => e.recoverable).reduce((s, e) => s + e.annualAmount.value, 0)
  const totalYear1 = operating.expenses.reduce((s, e) => s + e.annualAmount.value, 0)
  const growthFactor = (m: number) => Math.pow(1 + growth, analysisYear(m) - 1)
  /** Monthly recoverable expenses in a calendar base year (calendar year Y ≙ analysis year Y − startCalYear + 1). */
  const baseYearMonthly = (baseYear: number) => (recoverableYear1 / 12) * Math.pow(1 + growth, baseYear - startCalYear)

  const months: MonthRow[] = Array.from({ length: N }, (_, m) => ({
    ...emptyRow(),
    recoverableExpenses: (recoverableYear1 / 12) * growthFactor(m),
    totalExpenses: (totalYear1 / 12) * growthFactor(m),
  }))
  const expiringSFByYear = Array.from({ length: holdYears + 1 }, () => 0)
  const inPlaceExpiringSFByYear = Array.from({ length: holdYears + 1 }, () => 0)
  const aboveMarketOptions: AboveMarketOption[] = []
  const recordExpiration = (endMonth: number, sf: number, inPlace = false) => {
    // endMonth is the first month no longer covered; the lease's last month is endMonth − 1.
    if (endMonth < 1 || endMonth > N) return
    const i = analysisYear(endMonth - 1) - 1
    expiringSFByYear[i] += sf
    if (inPlace) inPlaceExpiringSFByYear[i] += sf
  }
  const recoveryFor = (recovery: Recovery, sf: number, m: number) => {
    const base =
      recovery.method === 'base-year'
        ? recovery.baseYearExpenses !== undefined
          ? recovery.baseYearExpenses / 12
          : baseYearMonthly(recovery.baseYear)
        : 0
    return monthlyRecovery(recovery, sf, rsf, months[m].recoverableExpenses, base)
  }

  /**
   * Speculative leases from continuous month `s` until the grid ends.
   * The first lease may use lease-up terms (vacant suite) or the expiring
   * tenant's renewal option. `space` is its place in rent-roll order.
   */
  const rollChain = (
    space: number,
    suite: string,
    sf: number,
    s: number,
    recovery: Recovery,
    first: {
      downtimeMonths: number
      renewalProbability: number
      rentPerSF?: number
      renewalRentPerSF?: number
      /** Escalation of the renewal leg for the LC calculation; defaults to the new-lease rate. */
      renewalEscalationPct?: number
      /** A vacant suite's own lease-up time, when the value-add plan sets its opening. */
      ownLeaseUpMonths?: number
    },
  ) => {
    const planned = terms?.includes(keys[space]) ? terms : undefined
    let next = first
    let order = 0
    while (s < N) {
      // Blended downtime: renewals have none, new tenants have the full downtime.
      let occStart = s + (1 - next.renewalProbability) * next.downtimeMonths
      const renovated = planned?.renovatedAt(occStart) ? planned : undefined
      if (renovated && renovated.downtimeChange !== 0 && next.ownLeaseUpMonths === undefined) {
        occStart = Math.max(renovated.completion, s + (1 - next.renewalProbability) * Math.max(0, next.downtimeMonths + renovated.downtimeChange))
      }
      const year = analysisYear(Math.floor(occStart))
      const marketRent = marketRentInYear(leasing, year)
      const ordinaryRent = next.rentPerSF ?? marketRent
      const newRent = renovated ? ordinaryRent + premiumInYear(year) : ordinaryRent
      const renewalRent = next.renewalRentPerSF ?? (renovated ? ordinaryRent + renovated.renewalShare * premiumInYear(year) : newRent)
      const lease = blendTerms(
        next.renewalProbability,
        next.downtimeMonths,
        renovated ? { ...newTerms, tiPerSF: Math.max(0, newTerms.tiPerSF + renovated.tiChange) } : newTerms,
        renewalTerms,
        newRent,
        renewalRent,
        escalation,
        next.renewalEscalationPct,
      )
      if (lease.termMonths < 1) break
      const occEnd = occStart + lease.termMonths
      // Months a vacant suite is held past its own lease-up; its ordinary lease-up comes first.
      const heldFrom = planned && next.ownLeaseUpMonths !== undefined ? Math.min(occStart, s + next.ownLeaseUpMonths) : occStart
      if (planned) {
        suiteLeases.push({
          key: keys[space],
          suite,
          sf,
          order: ++order,
          from: s,
          start: occStart,
          end: occEnd,
          renovated: renovated !== undefined,
          heldMonths: occStart - heldFrom,
          newRentPerSF: newRent,
          renewalRentPerSF: renewalRent,
          rentPerSF: lease.rentPerSF,
          freeRentMonths: lease.freeRentMonths,
          tiPerSF: lease.tiPerSF,
          lcPerSF: lease.lcPerSF,
        })
      }
      const leaseRecovery = rolledRecovery(recovery, leasing, startCalYear + analysisYear(Math.floor(occStart)) - 1)

      const firstOccupied = Math.floor(occStart)
      if (firstOccupied < N) {
        months[firstOccupied].tenantImprovements += lease.tiPerSF * sf
        months[firstOccupied].leasingCommissions += lease.lcPerSF * sf
      }
      for (let m = Math.floor(s); m < Math.min(N, Math.ceil(occEnd)); m++) {
        const potential = overlap(m, m + 1, s, occEnd)
        const occupied = overlap(m, m + 1, occStart, occEnd)
        const free = overlap(m, m + 1, occStart, occStart + lease.freeRentMonths)
        const leaseYear = Math.floor(Math.max(0, Math.max(m, occStart) - occStart) / 12)
        const monthlyRent = (lease.rentPerSF * Math.pow(1 + escalation, leaseYear) * sf) / 12
        const row = months[m]
        row.grossPotentialRent += potential * monthlyRent
        row.absorptionTurnoverVacancy += (potential - occupied) * monthlyRent
        row.freeRent += free * monthlyRent
        row.expenseRecoveries += occupied * recoveryFor(leaseRecovery, sf, m)
        row.potentialSF += potential * sf
        row.occupiedSF += occupied * sf
        if (heldFrom < occStart) held[m] += overlap(m, m + 1, heldFrom, occStart) * monthlyRent
      }
      recordExpiration(Math.ceil(occEnd), sf)
      s = occEnd
      next = { downtimeMonths: leasing.downtimeMonths.value, renewalProbability: leasing.renewalProbability.value }
    }
  }

  const inPlace = activeLeases(property, asOf, start)
  inPlace.forEach((lease, i) => {
    const endMonth = Math.min(N, monthAfter(start, lease.expirationDate))
    const freeEnd = firstMonthOnOrAfter(start, lease.commencementDate) + (lease.freeRentMonths ?? 0)
    for (let m = 0; m < endMonth; m++) {
      const rent = (currentRentPerSF(lease, monthStart(start, m)) * lease.leasedSF) / 12
      const row = months[m]
      row.grossPotentialRent += rent
      if (m < freeEnd) row.freeRent += rent
      row.expenseRecoveries += recoveryFor(lease.recovery, lease.leasedSF, m)
      row.potentialSF += lease.leasedSF
      row.occupiedSF += lease.leasedSF
    }
    recordExpiration(endMonth, lease.leasedSF, true)
    // On a suite the plan includes, the option is weighed against the renovated renewal rent once the work is done.
    const planned = terms?.includes(keys[i]) ? terms : undefined
    const firstStart = endMonth + (1 - leasing.renewalProbability.value) * leasing.downtimeMonths.value
    const optionYear = analysisYear(endMonth)
    const lift = planned?.renovatedAt(firstStart) ? planned.renewalShare * premiumInYear(optionYear) : 0
    const option = renewalOption(lease, leasing, optionYear, lift)
    if (option?.aboveMarket && endMonth < N) {
      aboveMarketOptions.push({
        tenant: lease.tenantName,
        suite: lease.suite,
        expirationDate: lease.expirationDate,
        optionRentPerSF: option.optionRentPerSF,
        marketRentPerSF: option.marketRentPerSF,
      })
    }
    rollChain(i, lease.suite, lease.leasedSF, endMonth, lease.recovery, {
      downtimeMonths: leasing.downtimeMonths.value,
      renewalProbability: leasing.renewalProbability.value,
      renewalRentPerSF: option?.rentPerSF,
      renewalEscalationPct: option?.escalationPct,
    })
  })

  // rollChain resets a base year to the lease's start year, so startCalYear is only a placeholder here.
  const vacantRecovery: Recovery =
    leasing.vacantSpaceRecovery === 'base-year'
      ? { method: 'base-year', baseYear: startCalYear }
      : { method: leasing.vacantSpaceRecovery }
  vacantSpaces(property.rentRoll, asOf, start).forEach((v, i) => {
    const space = inPlace.length + i
    const leaseUp = v.expectedLeaseUpMonths ?? leasing.downtimeMonths.value
    const planned = terms?.includes(keys[space]) ? terms : undefined
    rollChain(space, v.suite, v.sf, 0, vacantRecovery, {
      downtimeMonths: planned ? planned.opensAt(leaseUp) : leaseUp,
      renewalProbability: 0,
      rentPerSF: v.askingRentPerSF?.value,
      ...(planned ? { ownLeaseUpMonths: leaseUp } : {}),
    })
  })

  return {
    months,
    expiringSFByYear,
    inPlaceExpiringSFByYear,
    aboveMarketOptions,
    ...(va ? { repositioning: { held, spend: monthlySpend(va, holdYears), plan: planResult(va, leasing, holdYears, suiteLeases) } } : {}),
  }
}

/**
 * Recovery of the lease that follows an expiration, renewal and new-tenant
 * shares alike. A base year resets to the calendar year the lease starts in.
 * An expense stop becomes NNN (no admin fee) where market rent is quoted NNN,
 * i.e. where vacant space leases NNN: retail and industrial. Anything else
 * carries over, including an expense stop in a gross-rent (office) building.
 */
export function rolledRecovery(
  recovery: Recovery,
  leasing: Pick<UnderwritingAssumptions['leasing'], 'vacantSpaceRecovery'>,
  startYear: number,
): Recovery {
  if (recovery.method === 'base-year') return { method: 'base-year', baseYear: startYear }
  if (recovery.method === 'expense-stop' && leasing.vacantSpaceRecovery === 'net') return { method: 'net' }
  return recovery
}

export interface RenewalOptionTerms {
  /** Renewal rent the model uses. */
  rentPerSF: number
  /** Escalation of the renewal leg; undefined = the normal new-lease rate. */
  escalationPct?: number
  optionRentPerSF: number
  marketRentPerSF: number
  aboveMarket: boolean
}

/**
 * Renewal terms from the expiring lease's first renewal option, if it has one.
 * A fixed option is exercised only when it's at or below market; then it is
 * flat unless the option says it escalates. Above market, the tenant renews at
 * market like any other renewal. `lift` raises market to the renovated renewal
 * rent on a suite the value-add plan has finished (convention 20c).
 */
export function renewalOption(
  lease: Lease,
  leasing: UnderwritingAssumptions['leasing'],
  year: number,
  lift = 0,
): RenewalOptionTerms | undefined {
  const option = lease.renewalOptions?.[0]
  if (!option) return undefined
  const market = marketRentInYear(leasing, year) + lift
  if (option.rentBasis === 'percent-of-market') {
    const rent = option.value * market
    return { rentPerSF: rent, optionRentPerSF: rent, marketRentPerSF: market, aboveMarket: false }
  }
  const aboveMarket = option.value > market
  return aboveMarket
    ? { rentPerSF: market, optionRentPerSF: option.value, marketRentPerSF: market, aboveMarket }
    : {
        rentPerSF: option.value,
        escalationPct: option.annualEscalationPct ?? 0,
        optionRentPerSF: option.value,
        marketRentPerSF: market,
        aboveMarket,
      }
}
