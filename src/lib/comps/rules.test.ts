import type { Polygon } from 'geojson'
import { describe, expect, it } from 'vitest'
import { ADJOINING_M, classifySale, compGroup, keepHistory, NO_SIGNALS, outlineDistanceM, parseCityCode, type SaleFacts } from './rules'
import type { CompSale } from './types'

const sale = (over: Partial<SaleFacts> = {}): SaleFacts => ({ id: '001-0001-0000@2025-05-01', saleDate: '2025-05-01', price: 1_000_000, grossSF: 5_000, assessed: 900_000, ...over })
const multi = { ...NO_SIGNALS, sameOwnerOnPlat: true }

describe('the city’s codes', () => {
  it('parse as the 2024 list writes them', () => {
    expect(['00 Valid - Vaild Sale', '27 Mult Pa - Multi Parcel Sale', '25O - Outlier', '25R - Resale', '17 - Property in 2 Towns', '', null].map(parseCityCode)).toEqual([
      'valid',
      'multi-parcel',
      'outlier',
      'other',
      'other',
      undefined,
      undefined,
    ])
  })

  it('restore a valid sale whatever our rules say', () => {
    const verified = { status: 'kept', check: 'city-verified' }
    const y2024 = { saleDate: '2024-05-01' }
    expect(classifySale(sale(y2024), multi, 'valid')).toEqual(verified)
    expect(classifySale(sale(y2024), { ...NO_SIGNALS, lenderBuyer: true, sharedSurname: true }, 'valid')).toEqual(verified)
    expect(classifySale(sale({ ...y2024, assessed: 100_000 }), NO_SIGNALS, 'valid')).toEqual(verified)
  })

  it('exclude a sale our rules would keep', () => {
    expect(classifySale(sale(), NO_SIGNALS, 'multi-parcel')).toEqual({ status: 'excluded', reason: 'city-multi-parcel' })
    expect(classifySale(sale(), NO_SIGNALS, 'outlier')).toEqual({ status: 'excluded', reason: 'city-outlier' })
    expect(classifySale(sale(), NO_SIGNALS, 'other')).toEqual({ status: 'excluded', reason: 'city-other' })
  })

  it('can’t make up a price or a building', () => {
    expect(classifySale(sale({ price: 0 }), NO_SIGNALS, 'valid')).toEqual({ status: 'excluded', reason: 'nominal' })
    expect(classifySale(sale({ grossSF: 0 }), NO_SIGNALS, 'valid')).toEqual({ status: 'excluded', reason: 'no-building-sf' })
  })
})

describe('our rules, without a city code', () => {
  it('label a 2024 sale missing from the city’s list, and pass other years', () => {
    expect(classifySale(sale({ saleDate: '2024-12-31' }), NO_SIGNALS)).toEqual({ status: 'kept', check: 'not-on-2024-list' })
    expect(classifySale(sale({ saleDate: '2023-12-31' }), NO_SIGNALS)).toEqual({ status: 'kept', check: 'passed-checks' })
    expect(classifySale(sale(), NO_SIGNALS)).toEqual({ status: 'kept', check: 'passed-checks' })
  })

  it('exclude nominal prices below $10,000', () => {
    expect(classifySale(sale({ price: 9_999 }), NO_SIGNALS)).toEqual({ status: 'excluded', reason: 'nominal' })
    expect(classifySale(sale({ price: 10_000, assessed: 10_000 }), NO_SIGNALS).status).toBe('kept')
  })

  it('exclude each multi-property signal on its own', () => {
    for (const key of ['sameOwnerOnPlat', 'sharedDeed', 'adjoiningOtherPlat'] as const)
      expect(classifySale(sale(), { ...NO_SIGNALS, [key]: true })).toEqual({ status: 'excluded', reason: 'multi-property' })
  })

  it('exclude lender buyers and shared surnames', () => {
    expect(classifySale(sale(), { ...NO_SIGNALS, lenderBuyer: true })).toEqual({ status: 'excluded', reason: 'lender' })
    expect(classifySale(sale(), { ...NO_SIGNALS, sharedSurname: true })).toEqual({ status: 'excluded', reason: 'family' })
  })

  it('send prices outside 0.5x–3x of assessed value, or with none, to review', () => {
    const at = (price: number, assessed?: number) => classifySale(sale({ price, assessed }), NO_SIGNALS)
    expect(at(499_000, 1_000_000)).toEqual({ status: 'review', reason: 'below-range' })
    expect(at(500_000, 1_000_000).status).toBe('kept')
    expect(at(3_000_000, 1_000_000).status).toBe('kept')
    expect(at(3_010_000, 1_000_000)).toEqual({ status: 'review', reason: 'above-range' })
    expect(at(500_000)).toEqual({ status: 'review', reason: 'no-assessed-value' })
  })
})

describe('the analyst’s decisions', () => {
  const review = (decision: 'approve' | 'reject') => ({ id: sale().id, decision, decidedAt: '2026-12-22' })

  it('settle a sale in review', () => {
    expect(classifySale(sale({ price: 200_000 }), NO_SIGNALS, undefined, review('approve'))).toEqual({ status: 'kept', check: 'approved' })
    expect(classifySale(sale({ price: 200_000 }), NO_SIGNALS, undefined, review('reject'))).toEqual({ status: 'excluded', reason: 'rejected' })
  })

  it('don’t bring back a multi-property sale', () => {
    expect(classifySale(sale({ price: 200_000 }), multi, undefined, review('approve'))).toEqual({ status: 'excluded', reason: 'multi-property' })
  })
})

describe('comp groups', () => {
  it('follow the use code, and OpenStreetMap tags for office and retail', () => {
    expect(['03-610', '04-05U', '07'].map((c) => compGroup(c, undefined))).toEqual(['multifamily', 'mixed-use', 'industrial'])
    expect(compGroup('06', { office: 2, retail: 1 })).toBe('office')
    expect(compGroup('24', { office: 0, retail: 1 })).toBe('retail')
  })

  it('keep sales with no clear type in their own group', () => {
    expect(compGroup('06', undefined)).toBe('commercial-untyped')
    expect(compGroup('06', { office: 1, retail: 1 })).toBe('commercial-untyped')
  })

  it('leave out houses, vacant land, utilities and exempt property', () => {
    expect(['01', '02', '23', '14', '10', '78', '83', ''].map((c) => compGroup(c, undefined))).toEqual(Array(8).fill(undefined))
  })
})

describe('adjoining lots', () => {
  // About 20 m squares in Providence; one degree of longitude is about 83 km here.
  const M = { lng: 1 / 83_000, lat: 1 / 111_320 }
  const square = (east: number, size = 20): Polygon => {
    const [x, y] = [-71.41 + east * M.lng, 41.82]
    const [w, h] = [size * M.lng, size * M.lat]
    return { type: 'Polygon', coordinates: [[[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]] }
  }

  it('touch or nearly touch; lots across a street don’t', () => {
    expect(outlineDistanceM(square(0), square(20))).toBeLessThan(0.2)
    expect(outlineDistanceM(square(0), square(21))).toBeLessThanOrEqual(ADJOINING_M)
    expect(outlineDistanceM(square(0), square(32))).toBeCloseTo(12, 0)
    expect(outlineDistanceM(square(0), square(32))).toBeGreaterThan(ADJOINING_M)
  })

  it('count overlapping outlines and any part of a multipolygon', () => {
    expect(outlineDistanceM(square(0), { ...square(5), coordinates: square(5, 30).coordinates })).toBe(0)
    expect(outlineDistanceM(square(0), { type: 'MultiPolygon', coordinates: [square(200).coordinates, square(20).coordinates] })).toBeLessThan(0.2)
  })
})

describe('sales from earlier refreshes', () => {
  const old = { parcelId: '001-0001-0000', saleDate: '2025-05-01', price: 1_000_000 } as CompSale
  const kept = (saleDate: string, price: number) => keepHistory([old], new Map([[old.parcelId, { saleDate, price }]])).length

  it('stay when the parcel sold again or left the layer', () => {
    expect(kept('2026-08-01', 1_200_000)).toBe(1)
    expect(kept('2025-06-01', 0)).toBe(1)
    expect(keepHistory([old], new Map())).toEqual([old])
  })

  it('go when they are still the latest, or the city corrected them', () => {
    expect(kept('2025-05-01', 1_000_000)).toBe(0)
    expect(kept('2025-05-01', 0)).toBe(0)
    expect(kept('2025-05-20', 1_000_000)).toBe(0)
    expect(kept('2025-04-28', 1_000_000)).toBe(0)
  })
})
