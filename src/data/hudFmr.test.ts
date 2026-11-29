import { describe, expect, it } from 'vitest'
import { bedroomsFromLabel, HUD_FMR_FY2026, hudFmrFor } from './hudFmr'

describe('HUD FY2026 Fair Market Rents', () => {
  it('has the Providence-Fall River area’s efficiency to 4-bedroom FMRs', () => {
    expect(HUD_FMR_FY2026).toEqual([1318, 1402, 1729, 2087, 2480])
  })
  it('reads bedrooms from a floor plan’s name, and nothing else', () => {
    expect(['Studio', 'Efficiency', '0BR', '1BR / 1BA', '2 Bed / 2 Bath', '3 bedroom', '4BD', '5BR', '735 SF', 'Loft A'].map(bedroomsFromLabel)).toEqual([
      0, 0, 0, 1, 2, 3, 4, null, null, null,
    ])
  })
  it('is public, dated and labeled display only', () => {
    expect(hudFmrFor('2BR / 1BA')).toMatchObject({ value: 1729, source: 'public', asOf: '2025-10-01' })
    expect(hudFmrFor('2BR / 1BA')!.notes).toMatch(/40th percentile gross rent incl\. utilities\. Display only/)
    expect(hudFmrFor('735 SF')).toBeNull()
  })
})
