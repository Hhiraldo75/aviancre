/**
 * Golden test: Fernhill Commons, base scenario (the multifamily unit rent roll model).
 *
 * These values were independently validated against an Excel model built only
 * from the written inputs, rules and rent roll (docs/validation/Fernhill-Excel-Check.xlsx,
 * matched on Oct 24, 2026: all 185 annual values, all 1,140 monthly values and
 * every return metric). The run uses the assumptions Excel was matched at
 * (__fixtures__/fernhill-validation.assumptions.json), not the app's current
 * market-based defaults. Only update __fixtures__/fernhill-benchmark.csv,
 * fernhill-benchmark.json or the validation set on purpose when an assumption or
 * method changes, and re-check against Excel when you do. No script writes to the fixtures.
 */
import { describe, expect, it } from 'vitest'
import { SAMPLE_PROPERTIES } from '../../data/sampleProperties'
import fixture from './__fixtures__/fernhill-benchmark.csv?raw'
import frozen from './__fixtures__/fernhill-benchmark.json'
import validation from './__fixtures__/fernhill-validation.assumptions.json'
import { assumptionsFor } from './edits'
import { frozenChecks, goldenChecks, validationSet } from './goldenChecks'
import { underwrite } from './underwrite'

const AS_OF = '2026-10-04'

const FERNHILL = SAMPLE_PROPERTIES.find((p) => p.id === 'sample-fernhill-commons')
if (!FERNHILL) throw new Error('missing sample-fernhill-commons')
const VALIDATION = validationSet(validation, FERNHILL, AS_OF)
const r = underwrite(FERNHILL, AS_OF, assumptionsFor(FERNHILL, AS_OF, VALIDATION.edits))

describe('Fernhill golden benchmark', () => {
  goldenChecks(r, fixture)

  it('runs the unit-level model from the same start date', () => {
    expect(FERNHILL.rentRoll.kind === 'multifamily' && FERNHILL.rentRoll.units?.length).toBe(120)
    expect(r.assumptions.acquisition.analysisStartDate).toBe(frozen.analysisStartDate)
  })

  frozenChecks(r, frozen)
})
