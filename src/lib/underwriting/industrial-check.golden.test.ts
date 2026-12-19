/**
 * Golden test: Industrial Check Flex, base scenario (industrial, NNN and expense-stop leases).
 *
 * A fictional flex building made for this check; it is not in the app. These
 * values were independently validated against an Excel model built only from the
 * written inputs, rules and rent roll (docs/validation/Industrial-Check-Excel-Check.xlsx,
 * matched on Dec 19, 2026: all 206 annual values and every return metric). The run
 * uses the assumptions Excel was matched at
 * (__fixtures__/industrial-check-validation.assumptions.json), not the app's current
 * market-based defaults. Only update the industrial-check fixtures on purpose when an
 * assumption or method changes, and re-check against Excel when you do. No script
 * writes to them.
 */
import { describe, expect, it } from 'vitest'
import { parseCSV } from '../csv'
import { parseRentRoll } from '../rentRollImport'
import fixture from './__fixtures__/industrial-check-benchmark.csv?raw'
import frozen from './__fixtures__/industrial-check-benchmark.json'
import rentRoll from './__fixtures__/industrial-check-rent-roll.csv?raw'
import validation from './__fixtures__/industrial-check-validation.assumptions.json'
import { assumptionsFor } from './edits'
import { frozenChecks, goldenChecks, validationSet } from './goldenChecks'
import { underwrite } from './underwrite'

const AS_OF = '2026-10-04'

const { property: FLEX, issues } = parseRentRoll(parseCSV(rentRoll), { fileName: 'industrial-check-rent-roll.csv', asOf: AS_OF })
if (!FLEX) throw new Error(`industrial-check-rent-roll.csv: ${issues.map((i) => i.message).join(' ')}`)
const VALIDATION = validationSet(validation, FLEX, AS_OF)
const r = underwrite(FLEX, AS_OF, assumptionsFor(FLEX, AS_OF, VALIDATION.edits))

describe('Industrial golden benchmark', () => {
  goldenChecks(r, fixture)
  frozenChecks(r, frozen)

  it('covers NNN leases, expense stops and a vacant suite', () => {
    const rr = FLEX.rentRoll
    if (rr.kind !== 'commercial') throw new Error('not commercial')
    expect(FLEX.assetType).toBe('industrial')
    expect(rr.leases.map((l) => l.recovery)).toEqual([
      { method: 'net', adminFeePct: 0.1 },
      { method: 'expense-stop', stopPerSF: 3.4 },
      { method: 'net', adminFeePct: 0.1 },
      { method: 'net' },
      { method: 'expense-stop', stopPerSF: 2.9 },
    ])
    expect(rr.vacancies.map((v) => [v.sf, v.expectedLeaseUpMonths])).toEqual([[7_000, 6]])
  })
})
