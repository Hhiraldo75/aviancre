import { describe, expect, it } from 'vitest'
import { SAMPLE_PROPERTIES } from '../../data/sampleProperties'
import type { Lease, Property, UnderwritingAssumptions, VacantSpace } from '../../types'
import { estimate } from '../sourced'
import atwellsValidation from './__fixtures__/atwells-validation.assumptions.json'
import atwellsFixture from './__fixtures__/atwells-benchmark.csv?raw'
import westminsterValidation from './__fixtures__/westminster-validation.assumptions.json'
import westminsterFixture from './__fixtures__/westminster-benchmark.csv?raw'
import { analystExport } from './analystExport'
import { assumptionSetFile, parseAssumptionSetFile } from './assumptionSets'
import { defaultAssumptions } from './defaults'
import {
  activeEdits,
  assumptionChanges,
  assumptionsFor,
  basisSwitch,
  choiceSwitch,
  defaultsFor,
  editableFields,
  parseInput,
  VALUE_ADD_KEY,
  VALUE_ADD_ON,
  valueAddFields,
  type AssumptionEdits,
} from './edits'
import { assumptionGroups, fullUnderwriting } from './fullView'
import { goldenChecks, validationSet } from './goldenChecks'
import { includedSuites, planBudget, planPremium } from './repositioning'
import { repositioningComparison } from './repositioningComparison'
import { toCSV } from './report'
import { scenarioFields, scenarioOverrides, withScenario } from './scenarios'
import { underwrite } from './underwrite'
import { asIsAssumptions } from './valueAdd'
import { operatingCashFlows } from './waterfall'

const AS_OF = '2026-10-04' // analysis starts 2026-11-01
const byId = (id: string) => {
  const p = SAMPLE_PROPERTIES.find((x) => x.id === id)
  if (!p) throw new Error(`missing ${id}`)
  return p
}
const DORRANCE = byId('sample-weybosset-commons')
const ATWELLS = byId('sample-atwells-retail-row')

// ---------- the worked example in convention 20: four 10,000 SF suites ----------

const lease = (suite: string, expirationDate: string, over: Partial<Lease> = {}): Lease => ({
  id: `test-${suite}`,
  tenantName: `Tenant ${suite}`,
  suite,
  leasedSF: 10_000,
  commencementDate: '2020-01-01',
  expirationDate,
  startingRentPerSF: 20,
  escalation: { type: 'none' },
  leaseType: 'full-service-gross',
  source: 'estimated',
  sourceName: 'test',
  recovery: { method: 'none' },
  ...over,
})
const VACANT: VacantSpace = { id: 'test-C', suite: 'C', sf: 10_000, expectedLeaseUpMonths: 4 }

const building = (leases: Lease[], vacancies: VacantSpace[]): Property => ({
  ...DORRANCE,
  id: 'test',
  physical: { ...DORRANCE.physical, rentableSF: { ...DORRANCE.physical.rentableSF, value: 40_000 } },
  rentRoll: { kind: 'commercial', leases, vacancies },
})
const FOUR = building([lease('A', '2026-12-31'), lease('B', '2027-10-31'), lease('D', '2040-12-31')], [VACANT])

type Plan = Partial<Record<'budget' | 'startMonth' | 'durationMonths' | 'premium' | 'renewalShare' | 'holdVacant' | 'leaseUpAfterCompletion' | 'tiChangePerSF' | 'downtimeChangeMonths', number>>

/** The example's flat assumptions, so every figure is countable by hand. */
function example(plan: Plan = {}, property = FOUR, holdYears = 10): UnderwritingAssumptions {
  const a = structuredClone(defaultAssumptions(property, AS_OF))
  const set = (x: number) => estimate(x, 'test')
  a.acquisition.purchasePrice = set(6_000_000)
  a.acquisition.holdYears = set(holdYears)
  Object.assign(a.leasing, {
    marketRent: set(20),
    marketRentGrowth: set(0),
    renewalProbability: set(0.5),
    downtimeMonths: set(4),
    newLeaseEscalationPct: set(0),
    newLease: { termMonths: set(60), freeRentMonths: set(0), tiPerSF: set(30), leasingCommissionPct: set(0.06) },
    renewal: { termMonths: set(60), freeRentMonths: set(0), tiPerSF: set(10), leasingCommissionPct: set(0.03) },
  })
  a.operating.expenses = a.operating.expenses.map((e) => ({ ...e, annualAmount: set(0) }))
  Object.assign(a.operating, { generalVacancyPct: set(0.15), creditLossPct: set(0), managementFeePct: set(0), expenseGrowth: set(0), capitalReservesPerYear: set(0) })
  a.exit.exitCapRate = set(0.1)
  const va = a.repositioning!
  va.enabled = true
  const inputs = { budget: 30, startMonth: 1, durationMonths: 6, premium: 4, renewalShare: 0.5, holdVacant: 1, leaseUpAfterCompletion: 3, tiChangePerSF: -10, downtimeChangeMonths: 0, ...plan }
  for (const [k, x] of Object.entries(inputs)) va[k as keyof Plan] = set(x)
  for (const key of Object.keys(va.suites)) va.suites[key] = set(key === 's-d' ? 0 : 1)
  return a
}
const run = (plan: Plan = {}, property = FOUR, holdYears = 10) => underwrite(property, AS_OF, example(plan, property, holdYears))
const chain = (r: ReturnType<typeof run>, key: string) => r.repositioning!.leases.filter((l) => l.key === key)

describe('commercial value-add plan, worked by hand (convention 20)', () => {
  const r = run()
  const [y1, y2] = r.cashFlows
  const cmp = repositioningComparison(FOUR, AS_OF, example())!
  if (cmp.status !== 'ok') throw new Error(cmp.reason)

  it('starts each lease where the table has it, and renovates only those after completion', () => {
    const first = (key: string) => chain(r, key)[0]
    expect([first('s-a').start, first('s-a').renovated]).toEqual([4, false])
    expect([first('s-b').start, first('s-b').renovated]).toEqual([14, true])
    expect([first('s-c').start, first('s-c').renovated, first('s-c').heldMonths]).toEqual([9, true, 5])
    expect(chain(r, 's-d')).toEqual([])
    expect(chain(r, 's-a')[1]).toMatchObject({ from: 64, start: 66, renovated: true })
  })
  it('blends the renovated new and renewal rents, TI and commissions', () => {
    expect(chain(r, 's-a')[0]).toMatchObject({ rentPerSF: 20, tiPerSF: 20 })
    expect(chain(r, 's-a')[0].lcPerSF).toBeCloseTo(4.5, 9)
    expect(chain(r, 's-b')[0]).toMatchObject({ newRentPerSF: 24, renewalRentPerSF: 22, rentPerSF: 23, tiPerSF: 15 })
    expect(chain(r, 's-b')[0].lcPerSF).toBeCloseTo(5.25, 9)
    expect(chain(r, 's-c')[0]).toMatchObject({ rentPerSF: 24, tiPerSF: 20 })
    expect(chain(r, 's-c')[0].lcPerSF).toBeCloseTo(7.2, 9)
  })
  it('gives year 1 as written, with the hold on top of the vacancy floor', () => {
    expect(y1.grossPotentialRent).toBeCloseTo(840_000, 6)
    expect(y1.absorptionTurnoverVacancy).toBeCloseTo(40_000 * (10 / 12) + 180_000, 6)
    expect(y1.renovationDowntime).toBeCloseTo(100_000, 6)
    expect(y1.generalVacancy).toBeCloseTo(126_000 - 113_333.3333, 3)
    expect(y1.tenantImprovements).toBeCloseTo(400_000, 6)
    expect(y1.leasingCommissions).toBeCloseTo(117_000, 6)
    expect([y1.renovationCapex, y1.renovationReserveDraw]).toEqual([900_000, 900_000])
    expect(y1.cashFlowBeforeDebt).toBeCloseTo(y1.netOperatingIncome - 517_000, 6)
  })
  it('gives year 2 as written', () => {
    expect(y2.grossPotentialRent).toBeCloseTo(870_000, 6)
    expect(y2.absorptionTurnoverVacancy).toBeCloseTo(38_333.3333, 3)
    expect(y2.renovationDowntime).toBe(0)
    expect(y2.generalVacancy).toBeCloseTo(92_166.6667, 3)
    expect(y2.tenantImprovements).toBeCloseTo(150_000, 6)
    expect(y2.leasingCommissions).toBeCloseTo(52_500, 6)
    expect(y2.renovationCapex).toBe(0)
  })
  it('gives the sale, returns on cost and value created as written', () => {
    expect(r.metrics.exitNOI).toBeCloseTo(756_500, 6)
    expect(cmp.asIs.metrics.exitNOI).toBeCloseTo(680_000, 6)
    expect(cmp.addedLeasing).toBeCloseTo(-258_000, 4)
    expect(cmp.returnOnCost).toBeCloseTo(120_000 / 900_000, 12)
    expect(cmp.noiReturnOnCost).toBeCloseTo(76_500 / 642_000, 9)
    expect(cmp.valueCreated).toBeCloseTo(123_000, 3)
  })
  it('funds the budget with equity at closing and nothing from the loan', () => {
    const off = underwrite(FOUR, AS_OF, asIsAssumptions(example()))
    expect(off.repositioning).toBeUndefined()
    expect(r.metrics.totalCost - off.metrics.totalCost).toBeCloseTo(900_000, 6)
    expect(r.metrics.equityRequired - off.metrics.equityRequired).toBeCloseTo(900_000, 6)
    expect(r.metrics.loanAmount).toBe(off.metrics.loanAmount)
    expect(r.repositioning).toMatchObject({ reserve: 900_000, spent: 900_000, unspent: 0, completionMonth: 6, finished: true, includedSF: 30_000, suiteCount: 4, renovatedSF: 30_000 })
  })
  it('warns that A re-leases before the work is complete', () => {
    expect(r.warnings.filter((w) => w.startsWith('Value-add'))).toEqual([
      'Value-add plan: suite A (Tenant A, 10,000 SF) re-leases in month 5, before the work is complete at the end of month 6, ' +
        'so it leases at market without the premium until its next roll, about month 67.',
    ])
  })
})

describe('commercial value-add rules', () => {
  it('renovates a lease that starts exactly at completion', () => {
    expect(chain(run({ durationMonths: 4 }), 's-a')[0]).toMatchObject({ start: 4, renovated: true })
    expect(chain(run({ durationMonths: 5 }), 's-a')[0]).toMatchObject({ start: 4, renovated: false })
  })
  it('leases vacant suites on their own schedule when they are not held, without the premium before completion', () => {
    const r = run({ holdVacant: 0 })
    expect(chain(r, 's-c')[0]).toMatchObject({ start: 4, renovated: false, heldMonths: 0, rentPerSF: 20, tiPerSF: 30 })
    expect(r.cashFlows[0].renovationDowntime).toBe(0)
  })
  it('opens a held suite at its own lease-up month when that is later', () => {
    const late = building([lease('D', '2040-12-31')], [{ ...VACANT, expectedLeaseUpMonths: 20 }])
    expect(chain(run({}, late), 's-c')[0]).toMatchObject({ start: 20, heldMonths: 0, renovated: true })
  })
  it('adds the premium to an asking rent', () => {
    const asking = building([lease('D', '2040-12-31')], [{ ...VACANT, askingRentPerSF: estimate(21, 'test') }])
    expect(chain(run({}, asking), 's-c')[0].rentPerSF).toBe(25)
  })
  it('lets a fixed renewal option cap the renovated renewal rent', () => {
    const option = (value: number, rentBasis: 'fixed' | 'percent-of-market' = 'fixed') =>
      building([lease('B', '2027-10-31', { renewalOptions: [{ termMonths: 60, rentBasis, value, noticeMonths: 6 }] })], [])
    // $21 is above the $20 market but below the $22 renovated renewal rent: exercised with the plan, not without.
    expect(chain(run({}, option(21)), 's-b')[0]).toMatchObject({ newRentPerSF: 24, renewalRentPerSF: 21, rentPerSF: 22.5 })
    expect(operatingCashFlows(option(21), example({}, option(21)), AS_OF).aboveMarketOptions).toEqual([])
    expect(operatingCashFlows(option(21), asIsAssumptions(example({}, option(21))), AS_OF).aboveMarketOptions).toHaveLength(1)
    expect(chain(run({}, option(23)), 's-b')[0].renewalRentPerSF).toBe(22)
    expect(chain(run({}, option(0.9, 'percent-of-market')), 's-b')[0].renewalRentPerSF).toBeCloseTo(19.8, 9)
  })
  it('changes new-tenant downtime on renovated rolls only, never to before completion', () => {
    // B: 12 + 50% × (4 + 2) = 15; A's first roll is not renovated and keeps its 4 months.
    const slow = run({ downtimeChangeMonths: 2 })
    expect([chain(slow, 's-a')[0].start, chain(slow, 's-b')[0].start, chain(slow, 's-c')[0].start]).toEqual([4, 15, 9])
    // B would start at 12 with no downtime, but the work is only complete at 13.
    expect(chain(run({ downtimeChangeMonths: -4, durationMonths: 13 }), 's-b')[0]).toMatchObject({ start: 13, renovated: true })
  })
  it('never takes new-tenant TI below zero and leaves renewal TI alone', () => {
    expect(chain(run({ tiChangePerSF: -50 }), 's-b')[0].tiPerSF).toBe(5)
    expect(chain(run({ tiChangePerSF: 20 }), 's-b')[0].tiPerSF).toBe(30)
  })
  it('grows the premium with market rent', () => {
    const a = example()
    a.leasing.marketRentGrowth = estimate(0.03, 'test')
    const b = underwrite(FOUR, AS_OF, a).repositioning!.leases.find((l) => l.key === 's-b')!
    expect(b.newRentPerSF).toBeCloseTo(24 * 1.03, 9)
    expect(b.renewalRentPerSF).toBeCloseTo(22 * 1.03, 9)
  })
  it('gives no premium and returns the unspent budget when the work outlasts the hold', () => {
    // Months 7–18 with a one-year hold: half is spent.
    const r = run({ startMonth: 7, durationMonths: 12 }, FOUR, 1)
    expect(r.repositioning).toMatchObject({ finished: false, spent: 450_000, unspent: 450_000, renovatedSF: 0 })
    expect(r.repositioning!.leases.some((l) => l.renovated)).toBe(false)
    expect(r.cashFlows[0].unspentReserveReturned).toBe(450_000)
    expect(r.warnings.join(' ')).toMatch(/finishes in month 18, after the 1-year hold.*\$450,000/)
  })
  it('spends the budget evenly over the program', () => {
    const r = run({ startMonth: 10, durationMonths: 6 })
    expect(r.cashFlows.slice(0, 3).map((c) => Math.round(c.renovationCapex))).toEqual([450_000, 450_000, 0])
  })
  it('drops the hold from the normalized exit year', () => {
    const r = run({ startMonth: 1, durationMonths: 108, leaseUpAfterCompletion: 18 })
    expect(r.forwardYear.renovationDowntime).toBeGreaterThan(0)
    expect(r.normalizedExitYear).toMatchObject({ renovationDowntime: 0, absorptionTurnoverVacancy: 0 })
  })
  it('gives suites stable, distinct keys', () => {
    const keys = (id: string) => defaultsFor(byId(id), AS_OF).repositioning!.spaces.map((x) => x.key)
    expect(keys('sample-innovation-lab')).toEqual(['s-fl-1-2', 's-fl-4', 's-fl-4--2', 's-fl-3'])
    // A suite whose lease ends before the analysis starts keeps its key when it becomes vacant space.
    const ended = building([lease('D', '2040-12-31'), lease('E', '2026-10-31')], [])
    expect(defaultAssumptions(ended, AS_OF).repositioning!.spaces).toEqual([
      { key: 's-d', suite: 'D', tenant: 'Tenant D', sf: 10_000 },
      { key: 's-e', suite: 'E', sf: 10_000 },
    ])
  })
})

// ---------- defaults, edits and sets ----------

const ON: AssumptionEdits = { [VALUE_ADD_KEY]: 1 }

describe('commercial value-add defaults', () => {
  it('is off, and lighter for retail and lightest for industrial', () => {
    const plan = (id: string) => defaultsFor(byId(id), AS_OF).repositioning!
    const view = (id: string) => [plan(id).enabled, plan(id).budget.value, plan(id).premium.value]
    expect(view('sample-weybosset-commons')).toEqual([false, 25, 4])
    expect(view('sample-atwells-retail-row')).toEqual([false, 15, 2.25])
    expect(view('sample-allens-ave-flex')).toEqual([false, 5, 0.7])
  })
  it('includes vacant suites and leases ending in the first 24 months', () => {
    const va = defaultsFor(DORRANCE, AS_OF).repositioning!
    expect(includedSuites(va).map((x) => x.suite)).toEqual(['350–550', '100', '300–400', '650–850'])
    expect(planBudget(va)).toBe(113_700 * 25)
  })
  it('marks every input EST', () => {
    const a = assumptionsFor(DORRANCE, AS_OF, ON)
    const va = a.repositioning!
    for (const s of [va.budget, va.premium, va.startMonth, va.durationMonths, va.renewalShare, va.holdVacant, va.leaseUpAfterCompletion, ...Object.values(va.suites)]) {
      expect(s.source).toBe('estimated')
    }
  })
  it('never raises the estimated price', () => {
    expect(assumptionsFor(DORRANCE, AS_OF, ON).acquisition.purchasePrice).toEqual(defaultsFor(DORRANCE, AS_OF).acquisition.purchasePrice)
  })
})

describe('budget and premium in either basis', () => {
  const plan = (edits: AssumptionEdits) => {
    const a = assumptionsFor(DORRANCE, AS_OF, { ...ON, ...edits })
    return { a, budget: planBudget(a.repositioning!), premium: planPremium(a.repositioning!, a.leasing) }
  }
  it('reads a total and a % of market as entered', () => {
    expect(plan({ 'repositioning.budgetBasis': 1, 'repositioning.budget': 3_000_000 }).budget).toBe(3_000_000)
    expect(plan({ 'repositioning.premiumBasis': 1, 'repositioning.premium': 0.2 }).premium).toBeCloseTo(4.25, 9)
  })
  it('keeps a total when suites change, and scales a $/SF budget', () => {
    const fewer = { 'repositioning.suites.s-100': 0 }
    expect(plan({ ...fewer, 'repositioning.budgetBasis': 1, 'repositioning.budget': 3_000_000 }).budget).toBe(3_000_000)
    expect(plan(fewer).budget).toBe((113_700 - 18_900) * 25)
  })
  it('changes nothing when only the basis is switched', () => {
    const start = plan({})
    const both = { 'repositioning.budgetBasis': 1, 'repositioning.premiumBasis': 1 }
    expect(plan(both).budget).toBeCloseTo(start.budget, 6)
    expect(plan(both).premium).toBeCloseTo(start.premium, 9)
    const edited = { 'repositioning.budget': 40, 'repositioning.premium': 5 }
    let edits: AssumptionEdits = { ...ON, ...edited }
    for (const [key, to] of [['repositioning.budgetBasis', 1], ['repositioning.premiumBasis', 1], ['repositioning.budgetBasis', 0], ['repositioning.premiumBasis', 0]] as const) {
      edits = { ...edits, ...basisSwitch(assumptionsFor(DORRANCE, AS_OF, edits), key, to) }
      const p = plan(edits)
      expect(p.budget).toBeCloseTo(40 * 113_700, 4)
      expect(p.premium).toBeCloseTo(5, 9)
    }
  })
  it('names the default in its own basis', () => {
    const { a } = plan({ 'repositioning.budgetBasis': 1, 'repositioning.budget': 3_000_000 })
    expect(assumptionChanges(a, defaultsFor(DORRANCE, AS_OF))).toEqual([
      VALUE_ADD_ON,
      'Budget entered as total $ (default $/SF of included suites)',
      'Renovation budget $3,000,000 (default $25.00/SF of included suites)',
    ])
  })
  it('accepts negative TI and downtime changes', () => {
    const field = (key: string) => valueAddFields(defaultsFor(DORRANCE, AS_OF)).find((f) => f.key === key)!
    expect(parseInput(field('repositioning.tiChangePerSF'), '-30')).toEqual({ value: -30 })
    expect(parseInput(field('repositioning.downtimeChangeMonths'), '−3')).toEqual({ value: -3 })
    expect(field('repositioning.tiChangePerSF').format(-30)).toBe('−$30.00/SF')
    expect(parseInput(field('repositioning.startMonth'), '2.5')).toHaveProperty('error')
  })
})

describe('commercial value-add plan while off', () => {
  const inert: AssumptionEdits = { 'repositioning.budget': 60, 'repositioning.premium': 9, 'repositioning.suites.s-200': 0, 'scenarios.downside.repositioning.premium': -0.5 }
  for (const [p, json, fixture] of [
    [ATWELLS, atwellsValidation, atwellsFixture],
    [byId('sample-westminster-tower'), westminsterValidation, westminsterFixture],
  ] as const) {
    describe(p.name, () => {
      const set = validationSet(json, p, AS_OF).edits
      const plain = underwrite(p, AS_OF, assumptionsFor(p, AS_OF, set))
      const edits = { ...set, ...inert }
      const r = underwrite(p, AS_OF, assumptionsFor(p, AS_OF, edits))
      goldenChecks(r, fixture)
      it('gives byte-identical CSV and analyst JSON with inert inputs', () => {
        expect(r.repositioning).toBeUndefined()
        expect(toCSV(r, p.name)).toBe(toCSV(plain, p.name))
        expect(toCSV(r, p.name)).not.toMatch(/repositioning|enovation/)
        const body = (x: typeof r, e: AssumptionEdits) => {
          const { meta: _meta, ...rest } = analystExport(p, AS_OF, x, { name: 'Validation', edits: e })
          return JSON.stringify(rest)
        }
        expect(body(r, edits)).toBe(body(plain, set))
        expect(activeEdits(edits)).toEqual(set)
        expect(scenarioOverrides(r.assumptions, 'downside', edits).some((o) => o.key.startsWith('repositioning'))).toBe(false)
      })
    })
  }
})

describe('commercial value-add scenarios and sets', () => {
  const a = assumptionsFor(DORRANCE, AS_OF, ON)
  it('moves the premium, cost and completion in Downside only', () => {
    const down = underwrite(DORRANCE, AS_OF, withScenario(a, 'downside', ON)).repositioning!
    expect(down.premiumPerSF).toBeCloseTo(3, 9)
    expect(down.reserve).toBeCloseTo(113_700 * 25 * 1.15, 4)
    expect(down.completionMonth).toBe(18)
    expect(underwrite(DORRANCE, AS_OF, withScenario(a, 'upside', ON)).repositioning).toMatchObject({ premiumPerSF: 4, completionMonth: 12 })
  })
  it('takes the same cost overrun on a total budget', () => {
    const total = { ...ON, 'repositioning.budgetBasis': 1, 'repositioning.budget': 3_000_000 }
    expect(planBudget(withScenario(assumptionsFor(DORRANCE, AS_OF, total), 'downside', total).repositioning!)).toBeCloseTo(3_450_000, 4)
  })
  it('keeps a completion delay in whole months', () => {
    const f = scenarioFields(defaultsFor(DORRANCE, AS_OF)).find((x) => x.key === 'scenarios.downside.repositioning.durationMonths')!
    expect(parseInput(f, '4.5')).toHaveProperty('error')
    expect(parseInput(f, '4')).toEqual({ value: 4 })
  })
  it('round-trips through an assumption set, on or off', () => {
    const edits: AssumptionEdits = { ...ON, 'repositioning.premiumBasis': 1, 'repositioning.premium': 0.15, 'repositioning.renewalShare': 0.5, 'repositioning.suites.s-200': 1, 'scenarios.downside.repositioning.budget': 0.25 }
    const load = (e: AssumptionEdits) => parseAssumptionSetFile(assumptionSetFile(DORRANCE.id, { name: 'Plan', savedAt: '2026-12-19', edits: e }), DORRANCE, AS_OF)
    expect(load(edits)).toMatchObject({ errors: [], set: { edits } })
    const { [VALUE_ADD_KEY]: _on, ...off } = edits
    expect(load(off).errors).toEqual([])
    expect(load({ ...ON, 'repositioning.premiumBasis': 1, 'repositioning.premium': 15 }).errors.join()).toMatch(/Rent premium.*out of range/)
    expect(load({ ...ON, 'repositioning.suites.s-999': 1 }).errors).toEqual(['Unknown assumption "repositioning.suites.s-999" for this property.'])
  })
  it('lists every input only while on', () => {
    const keys = (x: UnderwritingAssumptions) => editableFields(x).filter((f) => f.group === 'Value-add').map((f) => f.key)
    expect(keys(defaultsFor(DORRANCE, AS_OF))).toEqual([])
    expect(keys(a)).toHaveLength(11 + 7)
  })
})

describe('As-is vs Value-add on Dorrance Street Offices', () => {
  const a = assumptionsFor(DORRANCE, AS_OF, ON)
  const cmp = repositioningComparison(DORRANCE, AS_OF, a)!
  if (cmp.status !== 'ok') throw new Error(cmp.reason)

  it('compares the same price with the plan off and on', () => {
    expect(cmp.asIs.metrics.purchasePrice).toBe(cmp.valueAdd.metrics.purchasePrice)
    expect(cmp.asIs.metrics.exitNOI).toBe(underwrite(DORRANCE, AS_OF).metrics.exitNOI)
    expect(cmp.returnOnCost).toBeCloseTo(0.16, 12)
    expect(cmp.completion).toBe('Month 12 (Year 1)')
    expect(cmp.spendByYear[0]).toEqual({ year: 1, spend: cmp.plan.reserve, cumulative: cmp.plan.reserve })
  })
  it('ties value created and the NOI return on cost to the two runs', () => {
    const leasing = (r: typeof cmp.asIs) => r.cashFlows.reduce((s, c) => s + c.tenantImprovements + c.leasingCommissions, 0)
    const cost = cmp.plan.spent + leasing(cmp.valueAdd) - leasing(cmp.asIs)
    expect(cmp.valueCreated).toBeCloseTo(cmp.valueAdd.metrics.exitValue - cmp.asIs.metrics.exitValue - cost, 4)
    expect(cmp.noiReturnOnCost).toBeCloseTo((cmp.valueAdd.metrics.exitNOI - cmp.asIs.metrics.exitNOI) / cost, 12)
    expect(cmp.npvChange).toBeCloseTo(cmp.valueAdd.metrics.npv - cmp.asIs.metrics.npv, 6)
  })
  it('re-runs the plan at 100%, 50% and 0% renewal share', () => {
    expect(cmp.renewalShares.map((x) => [x.label, x.current])).toEqual([['100%', true], ['50%', false], ['0%', false]])
    const irr = cmp.renewalShares.map((x) => x.leveredIRR.value!)
    expect(irr[0]).toBe(cmp.valueAdd.metrics.leveredIRR)
    expect(irr[0]).toBeGreaterThan(irr[1])
    expect(irr[1]).toBeGreaterThan(irr[2])
  })
  it('names Tidewater as re-leasing before the work is complete', () => {
    expect(cmp.valueAdd.warnings.filter((w) => w.startsWith('Value-add'))).toHaveLength(1)
    expect(cmp.valueAdd.warnings.join(' ')).toMatch(/350–550 \(Tidewater Staffing, 29,000 SF\) re-leases in month 7.*about month 78/)
  })
  it('warns when value is created on paper but NPV falls', () => {
    const edits = { ...ON, 'repositioning.renewalShare': 1, 'repositioning.budget': 32 }
    const c = repositioningComparison(DORRANCE, AS_OF, assumptionsFor(DORRANCE, AS_OF, edits))!
    if (c.status !== 'ok') throw new Error(c.reason)
    expect(c.valueCreated).toBeGreaterThan(0)
    expect(c.npvChange).toBeLessThan(0)
    expect(c.warnings.join(' ')).toMatch(/NPV at 8.00% falls/)
  })
  it('does nothing, and says so once, with no suites included', () => {
    const none = Object.fromEntries(a.repositioning!.spaces.map((x) => [`repositioning.suites.${x.key}`, 0]))
    const c = repositioningComparison(DORRANCE, AS_OF, assumptionsFor(DORRANCE, AS_OF, { ...ON, ...none }))!
    if (c.status !== 'ok') throw new Error(c.reason)
    expect(c.valueAdd.metrics.leveredIRR).toBe(c.asIs.metrics.leveredIRR)
    expect([...c.valueAdd.warnings, ...c.warnings].filter((w) => w.startsWith('Value-add'))).toEqual(['Value-add plan: no suites are included, so the plan does nothing.'])
  })
})

describe('commercial value-add plan in the CSV and the analyst export', () => {
  const a = assumptionsFor(DORRANCE, AS_OF, ON)
  const r = underwrite(DORRANCE, AS_OF, a)
  const x = analystExport(DORRANCE, AS_OF, r, { name: 'Defaults + value-add', edits: ON })
  const section = x.valueAdd
  if (!section || section.status !== 'ok' || !('program' in section)) throw new Error('no commercial value-add section')

  it('adds its lines to the CSV, without the apartment plan’s rows', () => {
    const csv = toCSV(r, DORRANCE.name)
    for (const line of ['  of which held for renovation', 'Renovation capex', 'Funded from renovation reserve', 'Unspent reserve returned', 'Renovation complete']) {
      expect(csv).toContain(`\n${line},`)
    }
    expect(csv).not.toMatch(/Units renovated|renovation downtime|repositioning\.spaces/)
    expect(csv).toContain('\nrepositioning.suites.s-350-550,1,')
  })
  it('gives the renewal share cases as a talking point', () => {
    expect(section.renewalShareCases.rows.map((c) => [c.renewalsPay, c.current])).toEqual([['100%', true], ['50%', false], ['0%', false]])
    const shown = section.renewalShareCases.rows.map((c) => c.leveredIRR.display)
    for (const irr of shown) expect(section.renewalShareCases.talkingPoint).toContain(irr)
    expect(section.renewalShareCases.talkingPoint).toMatch(/against \S+% as-is\.$/)
    expect(shown[0]).toBe(x.returns.leveredIRR.display)
  })
  it('names the plan as a change, its inputs as estimates and its measures in every scenario', () => {
    expect(x.meta.assumptionSet.changes).toEqual([VALUE_ADD_ON])
    expect(section.inputs).toHaveLength(18)
    expect(section.inputs.every((i) => i.isEstimate)).toBe(true)
    expect(section.byScenario.map((s) => ('programFinishes' in s ? s.programFinishes : ''))).toEqual(['Month 12 (Year 1)', 'Month 18 (Year 2)', 'Month 12 (Year 1)'])
    expect(section.suites).toMatchObject({ includedSF: { value: 113_700 }, shareOfBuilding: { display: '44%' } })
  })
  it('is left out while the plan is off', () => {
    expect('valueAdd' in analystExport(DORRANCE, AS_OF, underwrite(DORRANCE, AS_OF))).toBe(false)
  })
})

describe('commercial value-add plan in the Full underwriting view', () => {
  const dflt = defaultsFor(DORRANCE, AS_OF)
  const items = (edits: AssumptionEdits) => assumptionGroups(assumptionsFor(DORRANCE, AS_OF, edits), dflt).find((g) => g.title === 'Value-add')!.items
  const item = (edits: AssumptionEdits, label: string) => items(edits).find((x) => x.label.startsWith(label))!

  it('shows only the switch while off and every input while on', () => {
    expect(items({}).map((x) => [x.label, x.value, x.toggle])).toEqual([['Value-add plan', 'Off', { key: VALUE_ADD_KEY, on: false }]])
    expect(items({})[0].note).toMatch(/one program.*Off by default/)
    expect(items(ON)).toHaveLength(1 + 18)
  })
  it('says the shared source note once', () => {
    const g = assumptionGroups(assumptionsFor(DORRANCE, AS_OF, ON), dflt).find((x) => x.title === 'Value-add')!
    expect(g.note!.match(/replace with the renovation business plan/g)).toHaveLength(1)
  })
  it('offers choices for the bases, the hold and each suite', () => {
    expect(items(ON).filter((x) => x.choice).map((x) => x.choice!.value)).toEqual([0, 0, 1, 0, 0, 1, 0, 1, 1, 1])
    expect(item(ON, 'Suite 200').choice).toEqual({ options: ['not included', 'included'], value: 0, other: { 'repositioning.suites.s-200': 1 } })
    expect(item({ ...ON, 'repositioning.suites.s-200': 1 }, 'Suite 200').choice!.other).toEqual({ 'repositioning.suites.s-200': null })
  })
  it('restates an edited amount with its basis, and clears the basis on the way back', () => {
    const edits = { ...ON, 'repositioning.budget': 40 }
    expect(choiceSwitch(assumptionsFor(DORRANCE, AS_OF, edits), dflt, 'repositioning.budgetBasis')).toEqual({
      'repositioning.budgetBasis': 1,
      'repositioning.budget': 40 * 113_700,
    })
    const total = { ...ON, 'repositioning.budgetBasis': 1, 'repositioning.budget': 4_548_000 }
    expect(choiceSwitch(assumptionsFor(DORRANCE, AS_OF, total), dflt, 'repositioning.budgetBasis')).toEqual({
      'repositioning.budgetBasis': null,
      'repositioning.budget': 40,
    })
  })
  it('reads the default budget in the basis shown', () => {
    const edit = item({ ...ON, 'repositioning.budgetBasis': 1 }, 'Renovation budget').edit!
    expect([edit.value, edit.defaultValue, edit.edited]).toEqual([2_842_500, 2_842_500, false])
    expect(edit.defaultText).toBe('default $25.00/SF of included suites')
  })
  it('puts the reserve in uses, and sources still equal uses', () => {
    const v = fullUnderwriting(DORRANCE, AS_OF, ON)
    if (v.status !== 'ok') throw new Error(v.reason)
    expect(v.returns.uses.find((x) => x.label === 'Renovation reserve')!.value).toBe('$2,842,500')
    expect(v.returns.uses.at(-1)!.value).toBe(v.returns.sources.at(-1)!.value)
  })
})
