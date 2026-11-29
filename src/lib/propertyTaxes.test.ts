import { describe, expect, it } from 'vitest'
import { SAMPLE_PROPERTIES } from '../data/sampleProperties'
import type { Property } from '../types'
import { benchmarkOpex, opexSize, parcelTaxes, PROVIDENCE_FY2026_RATES, taxClassFor, taxFromAssessment } from './propertyTaxes'
import { estimate, fromPublic } from './sourced'

const ROLL = 'City of Providence Open Data – 2025 Property Tax Roll'
const byId = (id: string) => SAMPLE_PROPERTIES.find((p) => p.id === id)!
const ATWELLS = byId('sample-atwells-retail-row')
const FERNHILL = byId('sample-fernhill-commons')

describe('tax classes and rates', () => {
  it('has Providence’s FY2026 rates per $1,000', () => {
    expect(Object.fromEntries(Object.entries(PROVIDENCE_FY2026_RATES).map(([k, r]) => [k, r.perThousand]))).toEqual({
      commercial: 29.2,
      'apartments-6-10': 26,
      'apartments-11-plus': 28.5,
    })
  })
  it('reads the class from the tax-roll code, else from the asset type and units', () => {
    expect(taxClassFor('6', { assetType: 'office' })).toBe('commercial')
    expect(taxClassFor('7', { assetType: 'multifamily', units: 40 })).toBe('commercial')
    expect(taxClassFor('03-11+', { assetType: 'office' })).toBe('apartments-11-plus')
    expect(taxClassFor('03-610', { assetType: 'office' })).toBe('apartments-6-10')
    expect(taxClassFor(undefined, { assetType: 'retail' })).toBe('commercial')
    expect(taxClassFor(undefined, { assetType: 'multifamily', units: 11 })).toBe('apartments-11-plus')
    expect(taxClassFor(undefined, { assetType: 'multifamily', units: 6 })).toBe('apartments-6-10')
  })
  it('has no commercial rate for houses, small apartment buildings or exempt lots', () => {
    expect(taxClassFor('1', { assetType: 'retail' })).toBeNull()
    expect(taxClassFor(undefined, { assetType: 'multifamily', units: 5 })).toBeNull()
    expect(taxClassFor(undefined, { assetType: 'multifamily' })).toBeNull()
  })
})

describe('a parcel’s taxes', () => {
  const assessed = fromPublic(2_000_000, ROLL)
  it('are the tax roll’s bill when it has one (PUB), to the cent', () => {
    expect(parcelTaxes({ roll: { taxes: 58_400.004, source: ROLL }, assessed, assetType: 'retail' })).toMatchObject({
      value: 58_400,
      source: 'public',
      sourceName: ROLL,
    })
    // A bill of $0 is the roll's figure too (a tax agreement, say).
    expect(parcelTaxes({ roll: { taxes: 0, source: ROLL }, assessed, assetType: 'retail' })?.value).toBe(0)
  })
  it('else assessed value × the class rate (EST), citing both', () => {
    const t = parcelTaxes({ roll: { taxes: undefined, source: ROLL }, assessed, landUseCode: '6', assetType: 'retail' })!
    expect(t).toMatchObject({ value: 58_400, source: 'estimated', confidence: 'medium' })
    expect(t.notes).toMatch(/\$2,000,000 assessed \(City of Providence Open Data – 2025 Property Tax Roll\) × \$29\.20 per \$1,000/)
    expect(taxFromAssessment(assessed, 'apartments-11-plus').value).toBe(57_000)
  })
  it('are unknown without a bill or an assessment, or without a commercial rate', () => {
    expect(parcelTaxes({ assetType: 'retail' })).toBeUndefined()
    expect(parcelTaxes({ roll: { taxes: Number.NaN, source: ROLL }, assetType: 'retail' })).toBeUndefined()
    expect(parcelTaxes({ assessed: estimate(0, 'x'), assetType: 'retail' })).toBeUndefined()
    expect(parcelTaxes({ assessed, landUseCode: '1', assetType: 'retail' })).toBeUndefined()
  })
})

describe('the benchmark budget', () => {
  it('is the all-in benchmark × size without the parcel’s taxes (every sample)', () => {
    for (const p of SAMPLE_PROPERTIES) {
      expect(p.valuation.annualTaxes, p.id).toBeUndefined()
      const b = benchmarkOpex(p)
      expect(b.taxes).toBeNull()
      expect(b.perYear).toBe(p.market.opexPerYear)
      expect(b.total).toBeCloseTo(p.market.opexPerYear.value * opexSize(p), 6)
    }
    expect(opexSize(FERNHILL)).toBe(120)
    expect(opexSize(ATWELLS)).toBe(ATWELLS.physical.rentableSF.value)
  })
  it('is the before-tax benchmark × size plus the taxes with them', () => {
    const taxed: Property = { ...ATWELLS, valuation: { ...ATWELLS.valuation, annualTaxes: fromPublic(50_000, ROLL) } }
    const b = benchmarkOpex(taxed)
    expect(b.perYear).toBe(ATWELLS.market.opexExTaxPerYear)
    expect(b.perYear.value).toBe(3.5)
    expect(b.total).toBeCloseTo(3.5 * opexSize(ATWELLS) + 50_000, 6)
  })
})
