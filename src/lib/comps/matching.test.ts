import { describe, expect, it } from 'vitest'
import { capRates, findMatch, matchEffect, matchText, priceGap, resolveUserComps, soldLater, type CitySales } from './matching'
import type { CompSale, ReviewSale } from './types'
import type { CapBasis, UserComp } from './userComps'
import { capRatesText, compSections, medianText } from './view'

const sale = (over: Partial<CompSale> = {}): CompSale => ({
  id: 'city-1',
  parcelId: 'city-1',
  pin: '1',
  address: '16-20 Fremont St',
  group: 'retail',
  typedBy: { from: 'city-2023-file', year: 2023, building: '17 - Store' },
  origin: 'parcel-layer',
  useCode: '06',
  saleDate: '2025-08-26',
  price: 1_000_000,
  grossSF: 5_000,
  check: 'passed-checks',
  retrievedAt: '2026-12-22',
  ...over,
})
let n = 0
const comp = (over: Partial<UserComp> = {}): UserComp => ({
  id: `mine-${n++}`,
  address: '1 Elsewhere St',
  city: 'Providence',
  type: 'retail',
  saleDate: '2025-08-01',
  price: 2_000_000,
  buildingSF: 4_000,
  sfBasis: 'gross',
  source: { name: 'Made-up Journal', url: 'https://journal.fake/x' },
  lookedUpAt: '2026-12-01',
  ...over,
})
const cap = (rate: number, basis: CapBasis = 'in-place') => ({ rate, basis, source: 'Made-up Broker', url: 'https://broker.fake/x' })
const city = (...sales: CompSale[]): CitySales => ({ sales, review: [] })
const AS_OF = '2026-10-04'
const RETAIL = { assetType: 'retail' } as const

describe('likely duplicates', () => {
  const match = (over: Partial<UserComp>, ...sales: Partial<CompSale>[]) => findMatch(comp(over), city(...(sales.length ? sales : [{}]).map(sale)))?.kind
  const at = (address: string, cityAddress: string, unit?: string) => match({ address }, { address: cityAddress, unit }) === 'city'

  it('match the same address within 90 days, or at the same price on any date', () => {
    const address = '16-20 Fremont Street'
    expect(match({ address, saleDate: '2025-11-24' })).toBe('city')
    expect(match({ address, saleDate: '2025-11-25' })).toBeUndefined()
    expect(match({ address, saleDate: '2023-01-01', price: 1_000_000 })).toBe('city')
    expect(match({ address: '16 Tremont St', price: 1_000_000 })).toBeUndefined()
  })

  it('match an address however it is written', () => {
    expect(at('18 fremont street', '16-20 Fremont St')).toBe(true)
    expect(at('17 Fremont St', '16-20 Fremont St')).toBe(false)
    expect(at('22 Fremont St', '16-20 Fremont St')).toBe(false)
    expect(at('18-24 Fremont St', '16-20 Fremont St')).toBe(true)
    expect(at('125 Dyer St', '123-35 Dyer St')).toBe(true)
    expect(at('123 N. Main Street', '123 North Main')).toBe(true)
    expect(at("162 O'Connell St", '162 O Connell St')).toBe(true)
    expect(at('65 George M Cohan Boulevard', '65 George M. Cohan Blvd')).toBe(true)
    expect(at('100 Westminster Ave', '100 Westminster St')).toBe(false)
    expect(at('100 Broad St', '100 Broadway St')).toBe(false)
  })

  it('tell condo units apart, but not a building from one of its units', () => {
    expect(at('150 Chestnut St, Unit 2', '150 Chestnut St', '2')).toBe(true)
    expect(at('150 Chestnut St #3', '150 Chestnut St', '2')).toBe(false)
    expect(at('150 Chestnut St', '150 Chestnut St', '2')).toBe(true)
  })

  it('pick the closest date when a building sold twice', () => {
    const m = findMatch(comp({ address: '16 Fremont St', saleDate: '2024-01-30', price: 5 }), city(sale({ id: 'new', saleDate: '2024-04-01' }), sale({ id: 'old', saleDate: '2024-01-25' })))
    expect(m?.sale).toMatchObject({ id: 'old' })
  })

  it('check the sales on hold, the rejected ones and the analyst’s own list too', () => {
    const held = { ...sale({ address: '612 Hartford Ave' }), reason: 'below-range' } as unknown as ReviewSale
    expect(findMatch(comp({ address: '612 Hartford Ave' }), { sales: [], review: [held] })?.kind).toBe('held')
    const rejected = findMatch(comp({ address: '121 Lubec St', saleDate: '2023-09-18' }), city())!
    expect(matchText(rejected)).toBe('Likely a city sale rejected in review, 121 Lubec St, Sep 18, 2023, $21,200,000. Price is 38.62x assessed value')
    expect(matchEffect(rejected, comp({ cap: cap(0.06) }))).toBe('It is left out of the medians.')
    expect(findMatch(comp(), city(), [comp()])?.kind).toBe('yours')
    expect(findMatch(comp({ city: 'Cranston' }), city(), [comp()])).toBeUndefined()
  })

  it('never match another city’s street of the same name', () => {
    expect(match({ address: '16-20 Fremont St', city: 'Pawtucket' })).toBeUndefined()
  })

  it('say which sale, where it is listed and what happens', () => {
    const m = findMatch(comp({ address: '16-20 Fremont St' }), city(sale({ group: 'mixed-use' })))!
    expect(matchText(m)).toBe('Likely the city’s sale at 16-20 Fremont St, Aug 26, 2025, $1,000,000, listed under Mixed use')
    expect(matchEffect(m, comp({ price: 1_000_000, cap: cap(0.06) }))).toBe('It counts once, with the city’s price and size; your cap rate shows on the city’s sale.')
    const left = findMatch(comp({ address: '16-20 Fremont St' }), city(sale({ check: 'not-on-2024-list' })))!
    expect(matchEffect(left, comp())).toBe('The city’s sale is in no median, so this isn’t either.')
  })
})

describe('what an added comp counts in', () => {
  const five = [1, 2, 3, 4, 5].map((k) => sale({ id: `c${k}`, address: `${k}00 Example St`, price: k * 100_000, grossSF: 1_000, check: 'city-verified' }))
  const stats = (mine: UserComp[], sales = five) => compSections(sales, RETAIL, AS_OF, resolveUserComps(mine, city(...sales)))[0]

  it('is the combined median with its own count, never the city-verified one', () => {
    const own = stats([comp({ price: 4_000_000 })])
    expect(own.stats.cityVerified).toEqual({ count: 5, median: 300 })
    expect(own.stats.combined).toEqual({ count: 6, median: 350, mine: 1 })
    expect(medianText(own.stats.combined, String).hint).toBe('Rests on only 6 sales, 1 added by you')
    expect(stats([]).stats.combined).toEqual({ count: 5, median: 300 })
  })

  it('leaves out rentable SF, other cities and sales before 2023, but lists them', () => {
    const own = stats([comp({ sfBasis: 'rentable' }), comp({ address: '2 Elsewhere St', city: 'Cranston' }), comp({ address: '3 Elsewhere St', saleDate: '2022-12-31' })])
    expect(own.stats.combined).toEqual({ count: 5, median: 300 })
    expect(own.added.map((r) => r.note)).toEqual(['Rentable SF · not in $/SF medians', 'Outside Providence · not in medians', 'Sold before 2023 · not in medians'])
  })

  it('counts apartments with only units per unit, not per SF', () => {
    const flats = five.map((s) => ({ ...s, group: 'multifamily' as const, units: 10 }))
    const mine = resolveUserComps([comp({ type: 'multifamily', buildingSF: undefined, sfBasis: undefined, units: 4 })], city(...flats))
    const [own] = compSections(flats, { assetType: 'multifamily' }, AS_OF, mine)
    expect(own.stats.combined).toEqual({ count: 5, median: 300 })
    expect(own.stats.perUnit?.combined).toEqual({ count: 6, median: 35_000, mine: 1 })
    expect(own.stats.perUnit?.cityVerified).toEqual({ count: 5, median: 30_000 })
    expect(own.added[0]).toMatchObject({ perUnit: 500_000, note: 'No building SF · only in per-unit medians' })
  })

  it('counts a sale the city lists once, on the city’s row', () => {
    const own = stats([comp({ address: '300 Example St', price: 9_000_000, cap: cap(0.07) })])
    expect(own.stats.combined).toEqual({ count: 5, median: 300 })
    expect(own.added).toEqual([])
    expect([own.rows[0].sale.id, own.rows[0].added.length]).toEqual(['c3', 1])
  })

  it('counts a likely duplicate again once marked a different sale', () => {
    const own = stats([comp({ address: '300 Example St', differentSale: true })])
    expect(own.stats.combined).toMatchObject({ count: 6, mine: 1 })
    expect(own.rows.every((r) => !r.added.length)).toBe(true)
  })

  it('counts one of two of the analyst’s own entries for a sale', () => {
    const own = stats([comp(), comp({ price: 2_100_000 })])
    expect(own.stats.combined).toMatchObject({ count: 6, mine: 1 })
    expect(own.added.map((r) => r.note)).toEqual([undefined, 'Likely a duplicate · not in medians'])
  })

  it('follows the city’s type, and the analyst’s when the city has none', () => {
    const typed = sale({ group: 'mixed-use' })
    const untyped = sale({ id: 'u', address: '9 Untyped St', group: 'commercial-untyped' })
    const mine = resolveUserComps([comp({ address: '16 Fremont St' }), comp({ address: '9 Untyped St', type: 'industrial', cap: cap(0.08) })], city(typed, untyped))
    expect(mine.map((m) => m.type)).toEqual(['mixed-use', 'industrial'])
    // Industrial has no "type not recorded" card, so the comp shows by itself, still not counted twice.
    const [own] = compSections([typed, untyped], { assetType: 'industrial' }, AS_OF, mine)
    expect(own.added.map((r) => r.note)).toEqual(['The city’s sale counts instead · not in medians'])
    expect(own.stats.combined.count).toBe(0)
    expect(compSections([typed, untyped], RETAIL, AS_OF, mine)[1].rows[0].added).toHaveLength(1)
  })

  it('stops at the analysis date, and says how many that hides', () => {
    const mine = resolveUserComps([comp({ saleDate: '2026-10-05', cap: cap(0.07) }), comp({ address: '2 Elsewhere St' })], city())
    expect(compSections([], RETAIL, AS_OF, mine)[0].added).toHaveLength(1)
    expect([soldLater(mine, 'retail', AS_OF), soldLater(mine, 'office', AS_OF)]).toEqual([1, 0])
    expect(capRates(mine, 'retail', AS_OF).rates).toEqual([])
  })
})

describe('a cap rate for a city sale at another price', () => {
  const match = findMatch(comp({ address: '16 Fremont St' }), city(sale()))
  const at = (price: number, over: Partial<UserComp> = {}) => resolveUserComps([comp({ address: '16 Fremont St', price, cap: cap(0.06), ...over })], city(sale()))[0]

  it('is a gap only past 5% of the city’s price, either way', () => {
    expect([950_000, 1_050_000, 1_000_000].map((p) => priceGap(match, p))).toEqual([undefined, undefined, undefined])
    expect([949_000, 1_083_000].map((p) => priceGap(match, p))).toEqual(['5.1% below the city’s', '8.3% above the city’s'])
    expect(priceGap(undefined, 5)).toBeUndefined()
    expect(priceGap({ kind: 'yours', sale: comp() }, 5)).toBeUndefined()
  })

  it('warns, and leaves the rate out until confirmed as the same deal', () => {
    const waiting = at(1_083_000)
    expect(waiting).toMatchObject({ unconfirmed: true, capOut: 'Your price is 8.3% above the city’s, not yet confirmed as the same deal' })
    expect(matchEffect(match!, waiting.comp)).toBe('It counts once, with the city’s price and size; your cap rate shows on the city’s sale. Your price is 8.3% above the city’s, so the rate stays out of the median until you confirm it’s the same deal.')
    expect(capRates([waiting], 'retail', AS_OF)).toMatchObject({ rates: [], unconfirmed: 1 })
    const confirmed = at(1_083_000, { sameDeal: true })
    expect([confirmed.capOut, confirmed.unconfirmed]).toEqual([undefined, undefined])
    expect(matchEffect(match!, confirmed.comp)).not.toContain('confirm')
    expect(capRates([confirmed], 'retail', AS_OF)).toMatchObject({ rates: [0.06], unconfirmed: 0 })
  })

  it('needs no answer within 5%, or without a cap rate', () => {
    expect(at(1_050_000).capOut).toBeUndefined()
    expect(at(2_000_000, { cap: undefined })).not.toHaveProperty('unconfirmed')
  })

  it('still counts once when another comp gives the confirmed rate', () => {
    const mine = [comp({ address: '16 Fremont St', cap: cap(0.09) }), comp({ address: '18 Fremont St', price: 1_000_000, cap: cap(0.06) })]
    expect(capRates(resolveUserComps(mine, city(sale())), 'retail', AS_OF)).toMatchObject({ rates: [0.06], unconfirmed: 1 })
  })
})

describe('the reported cap rates', () => {
  const rates = (mine: UserComp[], ...sales: CompSale[]) => capRates(resolveUserComps(mine, city(...sales)), 'retail', AS_OF)
  const many = (n: number, basis?: CapBasis) => Array.from({ length: n }, (_, i) => comp({ address: `${2 * i + 2} Other St`, cap: cap(0.06 + i / 1000, basis) }))

  it('have a median from five up, and warn under ten', () => {
    expect(capRatesText(rates(many(5)))).toEqual({ label: 'Median reported cap', value: '6.20%', hint: 'Rests on only 5 in-place rates, added by you', few: true })
    expect(capRatesText(rates(many(9))).few).toBe(true)
    expect(capRatesText(rates(many(10)))).toEqual({ label: 'Median reported cap', value: '6.45%', hint: '10 in-place rates, added by you', few: false })
  })

  it('are listed one by one under five, with the count', () => {
    expect(capRatesText(rates(many(4).reverse()))).toEqual({ label: 'Reported cap rates', value: '6%, 6.1%, 6.2%, 6.3%', hint: '4 in-place rates, added by you; a median needs 5', few: true })
    expect(capRatesText(rates(many(1)))).toMatchObject({ value: '6%', hint: '1 in-place rate, added by you; a median needs 5' })
  })

  it('count only in-place ones, and name the rest with their label', () => {
    const mine = [...many(5), comp({ address: '51 Other St', cap: cap(0.05, 'pro-forma') }), comp({ address: '53 Other St', cap: cap(0.075, 'not-stated') })]
    expect(rates(mine).stat).toEqual({ count: 5, median: 0.062 })
    expect(capRatesText(rates(mine)).hint).toBe('Rests on only 5 in-place rates, added by you. Not counted: 5% pro forma, 7.5% not stated')
    expect(capRatesText(rates(many(6, 'pro-forma')))).toEqual({ label: 'Median reported cap', value: '—', hint: 'No in-place rates counted. Not counted: 6% pro forma, 6.1% pro forma, 6.2% pro forma, 6.3% pro forma, 2 more', few: false })
  })

  it('say when one waits for the deal to be confirmed', () => {
    expect(capRatesText(rates([comp({ address: '16 Fremont St', cap: cap(0.06) })], sale())).hint).toBe('No in-place rates counted. 1 waits for you to confirm the deal in My comps')
  })

  it('are a dash without any, even with city sales', () => {
    expect(capRatesText(rates([comp()], sale()))).toEqual({ label: 'Median reported cap', value: '—', hint: 'No reported cap rates added', few: false })
  })

  it('take a rate for a city sale once, of the right type, and a rentable comp’s rate too', () => {
    const price = 1_000_000
    const mine = [comp({ address: '16 Fremont St', price, cap: cap(0.06) }), comp({ address: '18 Fremont St', price, cap: cap(0.09) }), comp({ sfBasis: 'rentable', cap: cap(0.08) }), comp({ address: '4 Other St', type: 'office', cap: cap(0.09) })]
    expect(rates(mine, sale()).rates).toEqual([0.06, 0.08])
    expect(resolveUserComps(mine, city(sale())).map((m) => m.capOut)).toEqual([undefined, 'Another of your comps already gives this sale’s cap rate', undefined, undefined])
  })

  it('have the same limits as the price medians', () => {
    const conflict = sale({ conflict: 'Test' })
    const mine = [comp({ address: '16 Fremont St', cap: cap(0.06) }), comp({ city: 'Cranston', cap: cap(0.06) }), comp({ address: '5 Old St', saleDate: '2022-01-01', cap: cap(0.06) }), comp({ address: '121 Lubec St', saleDate: '2023-09-18', cap: cap(0.06) })]
    expect(rates(mine, conflict)).toEqual({ rates: [], stat: { count: 0, median: null }, labeled: [], unconfirmed: 0 })
    expect(resolveUserComps(mine, city(conflict)).map((m) => m.capOut)).toEqual(['The city’s sale is in no median', 'Outside Providence', 'Sold before 2023', 'Likely a duplicate'])
  })
})
