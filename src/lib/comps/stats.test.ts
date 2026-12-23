import { describe, expect, it } from 'vitest'
import { groupStats, medianStat, restsOnFew } from './stats'
import type { CompCheck, CompGroup, CompSale } from './types'

const sale = (perSF: number, check: CompCheck = 'passed-checks', group: CompGroup = 'retail', units?: number) => ({ price: perSF * 1_000, grossSF: 1_000, check, group, units }) as CompSale

describe('medians', () => {
  it('need five sales, and always carry the count', () => {
    expect(medianStat([1, 2, 3, 4])).toEqual({ count: 4, median: null })
    expect(medianStat([])).toEqual({ count: 0, median: null })
    expect(medianStat([5, 1, 4, 2, 300])).toEqual({ count: 5, median: 4 })
    expect(medianStat([6, 1, 2, 3, 4, 5])).toEqual({ count: 6, median: 3.5 })
  })

  it('say when they rest on fewer than ten sales', () => {
    const of = (n: number) => restsOnFew(medianStat(Array(n).fill(1)))
    expect([4, 5, 9, 10].map(of)).toEqual([false, true, true, false])
  })

  it('show city-verified apart from combined, and leave out 2024 sales the city doesn’t list', () => {
    const sales = [
      ...[100, 110, 120, 130, 140].map((n) => sale(n, 'city-verified')),
      sale(200),
      sale(210, 'approved'),
      ...[9_000, 9_001, 9_002].map((n) => sale(n, 'not-on-2024-list')),
      sale(5_000, 'passed-checks', 'commercial-untyped'),
    ]
    expect(groupStats(sales, 'retail')).toEqual({ listed: 10, notOn2024List: 3, conflicts: 0, sizeChanged: 0, cityVerified: { count: 5, median: 120 }, combined: { count: 7, median: 130 } })
    expect(groupStats(sales, 'commercial-untyped').combined).toEqual({ count: 1, median: null })
  })

  it('leave a changed building out of price per SF, and out of price per unit unless its unit count matches 2023', () => {
    const resized = (perSF: number, used: 'list' | 'now', check?: CompCheck, units2023?: number) => ({ ...sale(perSF, check, 'multifamily', 10), sizeChange: { in2023: 500, now: 1_000, used, units2023 } })
    const sales = [...[1, 2, 3, 4].map((n) => sale(n * 100, 'city-verified', 'multifamily', 10)), resized(500, 'list', 'city-verified', 10), resized(9_000, 'now', undefined, 10), resized(9_000, 'now', undefined, 1), resized(9_000, 'now'), resized(9_000, 'now', 'not-on-2024-list', 10)]
    const stats = groupStats(sales, 'multifamily')
    expect(stats).toMatchObject({ listed: 9, notOn2024List: 1, sizeChanged: 3, cityVerified: { count: 5, median: 300 }, combined: { count: 5, median: 300 } })
    expect(stats.perUnit).toEqual({ cityVerified: { count: 5, median: 30_000 }, combined: { count: 6, median: 35_000 }, sizeChanged: 2 })
  })

  it('leave out a sale the city’s records contradict, but keep it listed', () => {
    const sales = [...[1, 2, 3, 4, 5].map((n) => sale(n * 100, 'city-verified', 'multifamily', 10)), { ...sale(9_000, 'city-verified', 'multifamily', 10), conflict: 'Test' }]
    const five = { count: 5, median: 300 }
    const perUnit = { count: 5, median: 30_000 }
    expect(groupStats(sales, 'multifamily')).toEqual({ listed: 6, notOn2024List: 0, conflicts: 1, sizeChanged: 0, cityVerified: five, combined: five, perUnit: { cityVerified: perUnit, combined: perUnit, sizeChanged: 0 } })
  })

  it('add price per unit for apartments, from sales with a unit count', () => {
    const sales = [...[1, 2, 3, 4, 5].map((n) => sale(n * 100, 'passed-checks', 'multifamily', 10)), sale(900, 'passed-checks', 'multifamily')]
    expect(groupStats(sales, 'multifamily').perUnit).toEqual({ cityVerified: { count: 0, median: null }, combined: { count: 5, median: 30_000 }, sizeChanged: 0 })
    expect(groupStats(sales, 'retail').perUnit).toBeUndefined()
  })
})
