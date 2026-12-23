import type { Polygon } from 'geojson'
import { describe, expect, it } from 'vitest'
import { ADJOINING_M, cityBuildingUse, classifySale as classify, compGroup, decisionFor, keepHistory, NO_SIGNALS, outlineDistanceM, parseCityCode, type CityCode, type SaleFacts, type SaleSignals } from './rules'
import type { CompReview, CompSale } from './types'

const sale = (over: Partial<SaleFacts> = {}): SaleFacts => ({ id: '001-0001-0000@2025-05-01', saleDate: '2025-05-01', price: 1_000_000, grossSF: 5_000, assessed: 900_000, ...over })
const classifySale = (s: SaleFacts, signals: SaleSignals, code?: CityCode, decision?: CompReview, samePriceAndDate = false) => classify(s, { signals, code, decision, samePriceAndDate })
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

describe('the same price and date on another parcel', () => {
  const twin = (code?: CityCode, signals = NO_SIGNALS, over: Partial<SaleFacts> = {}) => classifySale(sale(over), signals, code, undefined, true)
  const review = { status: 'review', reason: 'same-price-and-date' }

  it('goes to review in every year, even when the city codes it valid', () => {
    expect(twin()).toEqual(review)
    expect(twin(undefined, NO_SIGNALS, { saleDate: '2023-02-01' })).toEqual(review)
    expect(twin('valid', NO_SIGNALS, { saleDate: '2024-02-01' })).toEqual(review)
    expect(twin(undefined, NO_SIGNALS, { price: 9_000_000 })).toEqual(review)
  })

  it('stays out when it’s already excluded', () => {
    expect(twin(undefined, multi)).toEqual({ status: 'excluded', reason: 'multi-property' })
    expect(twin('multi-parcel')).toEqual({ status: 'excluded', reason: 'city-multi-parcel' })
  })
})

describe('the analyst’s decisions', () => {
  const decide = (decision: CompReview['decision']): CompReview => ({ id: sale().id, address: '1 Example St', price: 200_000, decision, decidedAt: '2026-12-22', reason: 'Test' })
  const low = sale({ price: 200_000 })

  it('settle a sale in review', () => {
    expect(classifySale(low, NO_SIGNALS, undefined, decide('approve'))).toEqual({ status: 'kept', check: 'approved' })
    expect(classifySale(low, NO_SIGNALS, undefined, decide('reject'))).toEqual({ status: 'excluded', reason: 'rejected' })
    expect(classifySale(low, NO_SIGNALS, undefined, decide('hold'))).toEqual({ status: 'review', reason: 'below-range' })
  })

  it('win over the rules, the city’s code and a shared price, so a refresh never undoes one', () => {
    expect(classifySale(low, multi, 'multi-parcel', decide('approve'), true)).toEqual({ status: 'kept', check: 'approved' })
    expect(classifySale(low, NO_SIGNALS, 'valid', decide('approve'), true)).toEqual({ status: 'kept', check: 'city-verified' })
    expect(classifySale(sale(), NO_SIGNALS, 'valid', decide('reject'))).toEqual({ status: 'excluded', reason: 'rejected' })
    expect(classifySale(sale(), NO_SIGNALS, 'valid', decide('hold'))).toEqual({ status: 'review', reason: 'on-hold' })
  })

  it('can’t approve a sale with no price', () => {
    expect(classifySale(sale({ price: 0 }), NO_SIGNALS, undefined, decide('approve'))).toEqual({ status: 'excluded', reason: 'nominal' })
  })

  it('follow the parcel when the city corrects the date, but not to a sale at another price', () => {
    const found = (id: string, price: number) => decisionFor({ id, parcelId: '001-0001-0000', price }, [decide('hold')])?.decision
    expect(found('001-0001-0000@2025-05-01', 1)).toBe('hold')
    expect(found('001-0001-0000@2024-05-01', 200_000)).toBe('hold')
    expect(found('001-0001-0000@2026-05-01', 300_000)).toBeUndefined()
    expect(decisionFor({ id: '001-0001-0002@2025-05-01', parcelId: '001-0001-0002', price: 200_000 }, [decide('hold')])).toBeUndefined()
  })
})

describe('comp groups', () => {
  it('follow the use code, and OpenStreetMap tags for office and retail', () => {
    expect(['03-610', '04-05U', '07'].map((c) => compGroup(c)?.group)).toEqual(['multifamily', 'mixed-use', 'industrial'])
    expect(compGroup('06', { office: 2, retail: 1 })).toEqual({ group: 'office', typedBy: 'osm' })
    expect(compGroup('24', { office: 0, retail: 1 })).toEqual({ group: 'retail', typedBy: 'osm' })
  })

  const listed = (type: string) => ({ type, year: 2024 as const })
  const filed = (type: string) => ({ type, year: 2023 as const })
  const shop = { office: 0, retail: 1 }

  it('use the 2024 list’s building type where the tags don’t settle it', () => {
    expect(compGroup('06', undefined, listed('18B - Office Bldg Class B'))).toEqual({ group: 'office', typedBy: 'city' })
    expect(compGroup('06', { office: 1, retail: 1 }, listed('17 - Store'))).toEqual({ group: 'retail', typedBy: 'city' })
    expect(compGroup('07', undefined, listed('17 - Store'))).toEqual({ group: 'industrial' })
  })

  it('let the city win when it disagrees with the tags, in either record', () => {
    const office = listed('18B - Office Bldg Class B')
    expect(compGroup('06', shop, office)).toEqual({ group: 'office', typedBy: 'city', conflict: { osm: 'retail', city: office } })
    const garage = listed('24 - Parking Gara')
    expect(compGroup('06', shop, garage)).toEqual({ group: 'commercial-untyped', conflict: { osm: 'retail', city: garage } })
    const hotel = filed('37 - Hotel')
    expect(compGroup('06', shop, hotel)).toEqual({ group: 'commercial-untyped', conflict: { osm: 'retail', city: hotel } })
  })

  it('keep the tags’ type when the city agrees or has none', () => {
    for (const city of [undefined, filed(''), filed('17 - Store'), filed('30A - Condo Restau'), listed('90 - Retail Condo')]) expect(compGroup('06', shop, city)).toEqual({ group: 'retail', typedBy: 'osm' })
  })

  it('don’t type an untagged sale from the 2023 file', () => {
    expect(compGroup('06', undefined, filed('17 - Store'))).toEqual({ group: 'commercial-untyped' })
  })

  it('keep sales with no clear type in their own group', () => {
    expect(compGroup('06')).toEqual({ group: 'commercial-untyped' })
    expect(compGroup('06', { office: 1, retail: 1 })).toEqual({ group: 'commercial-untyped' })
  })

  it('leave out houses, vacant land, utilities and exempt property', () => {
    expect(['01', '02', '23', '14', '10', '78', '83', ''].map((c) => compGroup(c))).toEqual(Array(8).fill(undefined))
  })

  it('read the city’s building types', () => {
    const uses = (types: string[]) => [...new Set(types.map(cityBuildingUse))]
    expect(uses(['18 - Office Bldg Base', '18B - Office Bldg Class B', '18C - Office Bldg Class C', '56 - Office Condo', '56M - Med Off Cond', '19 - Med. Office'])).toEqual(['office'])
    expect(uses(['17 - Store', '171 - Retl Pharmac', '15R - Strip Retail', '21 - Fast Food Ch', '30 - Restaurant', '33 - Nightclub/Ba', '45 - Gas Mart', '90 - Retail Condo', '91 - F Food Local'])).toEqual(['retail'])
    expect(uses(['24 - Parking Gara', '25 - Service Shop', '32 - Theater/Cine', '37 - Hotel', '79 - Telephone Bl', '42 - Mill Buildin', '92 - Self Storage', '15 - Five Family', ''])).toEqual([undefined])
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
