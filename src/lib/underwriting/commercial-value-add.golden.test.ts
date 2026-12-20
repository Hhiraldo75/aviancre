/**
 * Golden test: Commercial VA Check, plan off and on (office, the commercial value-add plan, convention 20).
 *
 * A fictional six-suite office building made for this check; it is not in the
 * app. These values were independently validated against an Excel model built
 * only from the written inputs, rules and rent roll
 * (docs/validation/Commercial-ValueAdd-Excel-Check.xlsx, matched on Dec 19, 2026:
 * all 466 annual values of both cases, all 10 lease schedule rows, every return
 * metric, the plan's outputs and the 100/50/0% renewal share cases). Both runs
 * use the assumptions Excel was matched at, the plan's inputs included
 * (__fixtures__/commercial-va-check-validation.assumptions.json), not the app's
 * defaults. Only update the commercial-va-check fixtures on purpose when an
 * assumption or method changes, and re-check against Excel when you do. No
 * script writes to them.
 */
import { describe, expect, it } from 'vitest'
import { parseCSV } from '../csv'
import { parseRentRoll } from '../rentRollImport'
import asIsFixture from './__fixtures__/commercial-va-check-benchmark.csv?raw'
import frozen from './__fixtures__/commercial-va-check-benchmark.json'
import rentRoll from './__fixtures__/commercial-va-check-rent-roll.csv?raw'
import validation from './__fixtures__/commercial-va-check-validation.assumptions.json'
import valueAddFixture from './__fixtures__/commercial-va-check-value-add-benchmark.csv?raw'
import scheduleFixture from './__fixtures__/commercial-va-check-value-add-schedule.csv?raw'
import { assumptionsFor, VALUE_ADD_KEY } from './edits'
import { frozenChecks, goldenChecks, validationSet } from './goldenChecks'
import { repositioningComparison } from './repositioningComparison'
import { underwrite } from './underwrite'

const AS_OF = '2026-10-04'
const DOLLARS = 1
const RATIO = 1e-6
/** The schedule CSV is rounded to 4 decimals. */
const ROUNDED = 0.0001

const { property: OFFICE, issues } = parseRentRoll(parseCSV(rentRoll), { fileName: 'commercial-va-check-rent-roll.csv', asOf: AS_OF })
if (!OFFICE) throw new Error(`commercial-va-check-rent-roll.csv: ${issues.map((i) => i.message).join(' ')}`)
const { edits } = validationSet(validation, OFFICE, AS_OF)
const on = assumptionsFor(OFFICE, AS_OF, { ...edits, [VALUE_ADD_KEY]: 1 })
const asIs = underwrite(OFFICE, AS_OF, assumptionsFor(OFFICE, AS_OF, edits))
const valueAdd = underwrite(OFFICE, AS_OF, on)
const plan = valueAdd.repositioning!

describe('Commercial value-add golden benchmark: as-is', () => {
  it('runs with the plan off', () => expect(asIs.repositioning).toBeUndefined())
  goldenChecks(asIs, asIsFixture)
  frozenChecks(asIs, { ...frozen, metrics: frozen.asIs })
})

describe('Commercial value-add golden benchmark: plan on', () => {
  goldenChecks(valueAdd, valueAddFixture)
  frozenChecks(valueAdd, { ...frozen, metrics: frozen.valueAdd })

  it('keeps the as-is purchase price', () => {
    expect(valueAdd.metrics.purchasePrice).toBe(asIs.metrics.purchasePrice)
  })

  it('matches every lease schedule row: times, premium, hold, rents, free rent, TI and commissions', () => {
    const [header, ...schedule] = parseCSV(scheduleFixture).filter((x) => x.length > 1)
    expect(header).toEqual([
      'Suite', 'SF', 'Lease', 'Vacant from (E)', 'Lease start (B)', 'Lease end', 'Renovated', 'Months held', 'New-tenant rent ($/SF)', 'Renewal rent ($/SF)',
      'Blended starting rent ($/SF)', 'Free rent (months)', 'TI ($/SF)', 'Commissions ($/SF)',
    ])
    expect(schedule).toHaveLength(10)
    expect(plan.leases).toHaveLength(schedule.length)
    schedule.forEach(([suite, sf, order, from, start, end, renovated, held, newRent, renewalRent, rent, free, ti, lc], i) => {
      const x = plan.leases[i]
      const at = `row ${i + 1} (suite ${suite}, lease ${order})`
      expect([x.suite, x.sf, x.order, x.renovated], at).toEqual([suite, Number(sf), Number(order), renovated === 'yes'])
      const figures: [string, number, string][] = [
        ['E', x.from, from],
        ['B', x.start, start],
        ['end', x.end, end],
        ['months held', x.heldMonths, held],
        ['new-tenant rent', x.newRentPerSF, newRent],
        // A vacant suite's first lease is all new tenant: its renewal rent has no weight, and the two models show different ones.
        ...(x.from === 0 ? [] : [['renewal rent', x.renewalRentPerSF, renewalRent] as [string, number, string]]),
        ['blended rent', x.rentPerSF, rent],
        ['free rent', x.freeRentMonths, free],
        ['TI', x.tiPerSF, ti],
        ['commissions', x.lcPerSF, lc],
      ]
      for (const [what, actual, expected] of figures) expect(Math.abs(actual - Number(expected)), `${at} ${what}`).toBeLessThanOrEqual(ROUNDED)
    })
  })

  it('matches the plan’s outputs and the renewal share cases', () => {
    const cmp = repositioningComparison(OFFICE, AS_OF, on)!
    if (cmp.status !== 'ok') throw new Error(cmp.reason)
    const f = frozen.outputs
    expect([plan.completionMonth, plan.includedSF, plan.reserve, plan.spent, plan.unspent]).toEqual([f.completionMonth, f.includedSF, f.reserve, f.spent, f.unspent])
    for (const key of ['addedLeasing', 'valueCreated', 'npvChange'] as const) expect(Math.abs(cmp[key] - f[key]), key).toBeLessThanOrEqual(DOLLARS)
    for (const key of ['returnOnCost', 'noiReturnOnCost'] as const) expect(Math.abs(cmp[key]! - f[key]), key).toBeLessThanOrEqual(RATIO)
    expect(cmp.renewalShares.map((x) => x.share)).toEqual(frozen.renewalShares.map((x) => x.share))
    cmp.renewalShares.forEach((x, i) => expect(Math.abs(x.leveredIRR.value! - frozen.renewalShares[i].leveredIRR), x.label).toBeLessThanOrEqual(RATIO))
  })

  it('covers the rules it was built for', () => {
    const first = (suite: string) => plan.leases.find((l) => l.suite === suite)!
    const M = plan.completionMonth
    expect(M % 12).not.toBe(0)
    // Net and base-year leases, one base-year amount entered.
    const rr = OFFICE.rentRoll
    if (rr.kind !== 'commercial') throw new Error('not commercial')
    expect(rr.leases.map((l) => l.recovery.method)).toEqual(['net', 'base-year', 'base-year', 'base-year', 'net'])
    // 200 rolls before completion; 600's shorter downtime stops at completion; 300 is held to completion + 6.
    expect([first('200').renovated, first('600').start, first('300').start]).toEqual([false, M, M + 6])
    expect(first('300').heldMonths).toBeGreaterThan(0)
    // 400's option is above market as-is, and caps the renovated renewal rent.
    expect(first('400').renewalRentPerSF).toBe(25.75)
    expect(asIs.warnings.some((w) => w.includes('Cedarline Surveyors'))).toBe(true)
    // 500 is left out of the plan.
    expect(plan.leases.some((l) => l.suite === '500')).toBe(false)
  })
})
