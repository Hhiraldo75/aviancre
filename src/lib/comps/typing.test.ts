import { describe, expect, it } from 'vitest'
import { buildingGroup, buildingName, changedSince2023, typeNote, typeSale, useCodeGroup } from './typing'

const store = { type: '17 - Store', useCode: '06', grossSF: 5_000 }
const type = (over: Partial<Parameters<typeof typeSale>[0]> = {}) => typeSale({ useCode: '06', useCodeYear: 2025, grossSF: 5_000, ...over })

describe('the order of the city’s records', () => {
  it('is the 2024 list, then the 2023 file, then the use code', () => {
    expect(type({ listed: { type: '18 - Office Bldg Base', thisSale: true }, filed: store })).toEqual({ group: 'office', typedBy: { from: 'city-2024-list', year: 2024, building: '18 - Office Bldg Base' } })
    expect(type({ filed: store })).toEqual({ group: 'retail', typedBy: { from: 'city-2023-file', year: 2023, building: '17 - Store' } })
    expect(type()).toEqual({ group: 'commercial-untyped', typedBy: { from: 'use-code', year: 2025 } })
    expect(type({ useCode: '03-610' })).toEqual({ group: 'multifamily', typedBy: { from: 'use-code', year: 2025 } })
  })

  it('is the same for every use code, not only commercial ones', () => {
    expect(type({ useCode: '04-05U', filed: { ...store, useCode: '04' } })?.group).toBe('retail')
    expect(type({ useCode: '04-610', listed: { type: '18B - Office Bldg Class B', thisSale: true } })?.group).toBe('office')
    expect(type({ filed: { ...store, type: '40 - Industrial' } })?.group).toBe('industrial')
  })

  it('lets the use code decide when the building type is none of our groups', () => {
    const garage = { type: '24 - Parking Gara', thisSale: true }
    expect(type({ listed: garage, filed: store })).toEqual({ group: 'commercial-untyped', typedBy: { from: 'city-2024-list', year: 2024, building: '24 - Parking Gara' } })
    expect(type({ useCode: '04-05U', filed: { type: '95 - Garage/Offic', useCode: '04', grossSF: 5_000 } })).toEqual({ group: 'mixed-use', typedBy: { from: 'use-code', year: 2025 } })
  })

  it('leaves a condo unit untyped when the file has only another unit’s type', () => {
    expect(type({ useCode: '24', filed: { useCode: '24', grossSF: 5_000 } })).toEqual({ group: 'commercial-untyped', typedBy: { from: 'use-code', year: 2025 } })
  })

  it('leaves out houses, vacant land, utilities and exempt property', () => {
    expect(['01', '02', '23', '14', '10', '78', '83', ''].map(useCodeGroup)).toEqual(Array(8).fill(undefined))
    expect(type({ useCode: '14', filed: store })).toBeUndefined()
  })
})

describe('a material change since 2023', () => {
  const changed = (filed: { useCode: string; grossSF: number }, now: { useCode: string; grossSF: number }) => changedSince2023(filed, now)

  it('is a use code in another category', () => {
    expect(changed({ useCode: '06', grossSF: 5_000 }, { useCode: '04-05U', grossSF: 5_000 })).toEqual({ useCode: '06' })
    expect(changed({ useCode: '04', grossSF: 5_000 }, { useCode: '04-610', grossSF: 5_000 })).toBeUndefined()
    expect(changed({ useCode: '05', grossSF: 5_000 }, { useCode: '06', grossSF: 5_000 })).toBeUndefined()
  })

  it('is not the end of a tax agreement, which records no use', () => {
    expect(changed({ useCode: '83', grossSF: 5_000 }, { useCode: '06', grossSF: 5_000 })).toBeUndefined()
  })

  it('is a size 10% or more off, or a building where there was none', () => {
    const size = (before: number, after: number) => changed({ useCode: '06', grossSF: before }, { useCode: '06', grossSF: after })
    expect([size(5_000, 5_499), size(5_000, 5_500), size(5_000, 4_500), size(5_000, 4_501), size(0, 3_160)]).toEqual([undefined, { grossSF: 5_000 }, { grossSF: 5_000 }, undefined, { grossSF: 0 }])
  })

  it('sets the 2023 type aside, so the current use code decides', () => {
    const typed = type({ useCode: '03-610', grossSF: 8_192, filed: { ...store, grossSF: 2_378 } })
    expect(typed).toEqual({ group: 'multifamily', typedBy: { from: 'use-code', year: 2025, building: '17 - Store', changed: { useCode: '06', grossSF: 2_378 } } })
    expect(type({ useCode: '06', grossSF: 8_192, filed: { ...store, grossSF: 2_378 } })?.group).toBe('commercial-untyped')
  })

  it('doesn’t undo the 2024 list’s type for its own sale, only for another sale of the parcel', () => {
    const sale = { grossSF: 8_000, filed: store }
    expect(type({ ...sale, listed: { type: '17 - Store', thisSale: true } })?.group).toBe('retail')
    expect(type({ ...sale, listed: { type: '17 - Store', thisSale: false } })?.group).toBe('commercial-untyped')
  })
})

describe('the city’s building types', () => {
  it('fall into our groups, or none', () => {
    const groups = (types: string[]) => [...new Set(types.map(buildingGroup))]
    expect(groups(['18 - Office Bldg Base', '18B - Office Bldg Class B', '19 - Med. Office', '56 - Office Condo', '56M - Med Off Cond'])).toEqual(['office'])
    expect(groups(['17 - Store', '171 - Retl Pharmac', '15R - Strip Retail', '21 - Fast Food Ch', '30A - Condo Restau', '33 - Nightclub/Ba', '45 - Gas Mart', '90 - Retail Condo'])).toEqual(['retail'])
    expect(groups(['40 - Industrial', '48 - Warehouse', '53 - Pre-Eng Ware'])).toEqual(['industrial'])
    expect(groups(['14A - 6+ Apts Comm', '16 - 6+Apts Old Style', '16M - 6+Apt M'])).toEqual(['multifamily'])
    expect(groups(['80 - Stores/Apt', '81 - Office/Apt'])).toEqual(['mixed-use'])
    expect(groups(['24 - Parking Gara', '25 - Service Shop', '37 - Hotel', '42 - Mill Buildin', '82 - Off/Retail', '12 - Two Family', '999 - New', ''])).toEqual([undefined])
  })

  it('read in full, even ones the table doesn’t know', () => {
    expect(['24 - Parking Gara', '37 - Hotel', '54 - Health Club'].map(buildingName)).toEqual(['Parking garage', 'Hotel', 'Health club'])
  })
})

describe('the type note', () => {
  it('always gives the source and year', () => {
    const note = (typedBy: Parameters<typeof typeNote>[0]['typedBy'], useCode = '06') => typeNote({ useCode, typedBy })
    expect(note({ from: 'city-2024-list', year: 2024, building: '17 - Store' })).toBe('Store (city’s 2024 list)')
    expect(note({ from: 'city-2023-file', year: 2023, building: '24 - Parking Gara' })).toBe('Parking garage (city’s 2023 parcel file)')
    expect(note({ from: 'use-code', year: 2025 }, '03-610')).toBe('Apartments, 6–10 units (city use code, 2025)')
    expect(note({ from: 'use-code', year: 2025, building: '17 - Store', changed: { useCode: '06', grossSF: 2_378 } }, '03-610')).toBe(
      'City use code, current: Apartments, 6–10 units. Changed since 2023: was Commercial (class II), 2,378 SF',
    )
    expect(note({ from: 'use-code', year: 2025, changed: { useCode: '14', grossSF: 0 } })).toBe('City use code, current: Commercial (class II). Changed since 2023: was Commercial/industrial vacant land, no building')
  })
})
