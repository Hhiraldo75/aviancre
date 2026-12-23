import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isEntity } from './owners'
import { COMP_REVIEWS, RECORD_CONFLICTS } from '../../data/compReviews'
import { compsReport } from './report'
import { COMPS_SINCE, decisionFor, NOMINAL_PRICE, RATIO_RANGE } from './rules'
import { COMP_GROUPS, groupStats } from './stats'
import { buildingGroup, sizeChanged, useCodeGroup } from './typing'
import type { CompsSnapshot } from './types'

const snapshot = JSON.parse(readFileSync(resolve('public/data/comps/sales.json'), 'utf8')) as CompsSnapshot
const { meta, sales, review } = snapshot
const sum = (r: Partial<Record<string, number>>) => Object.values(r).reduce<number>((s, n) => s + (n ?? 0), 0)

/** Every field a saved sale may have. A new one is a decision: never an owner, buyer or seller. */
const FIELDS = [
  'id', 'parcelId', 'pin', 'address', 'unit', 'group', 'useCode', 'saleDate', 'price', 'grossSF', 'units', 'yearBuilt', 'assessed', 'ratio', 'book', 'page',
  'typedBy', 'sizeChange', 'conflict', 'origin', 'check', 'reason', 'ratio2026', 'twins', 'held', 'neighborhood', 'point', 'retrievedAt',
]

describe('committed comps snapshot', () => {
  it('credits the city and dates the pull', () => {
    expect(meta.credit).toMatch(/City of Providence/)
    expect(meta.retrievedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(meta.sources.every((s) => s.url.startsWith('https://'))).toBe(true)
  })

  it('has no names: only the listed fields, and no company in an address', () => {
    for (const s of [...sales, ...review]) {
      expect(Object.keys(s).filter((k) => !FIELDS.includes(k))).toEqual([])
      expect(isEntity(s.address.replace(/\b(state|city|college|bank|hospital)\b/gi, ''))).toBe(false)
    }
  })

  it('holds priced sales of buildings since 2023, once each', () => {
    expect(sales.length).toBeGreaterThan(100)
    expect(new Set([...sales, ...review].map((s) => s.id)).size).toBe(sales.length + review.length)
    expect([...sales, ...review].every((s) => s.price >= NOMINAL_PRICE && s.grossSF > 0 && s.saleDate >= COMPS_SINCE && s.saleDate <= meta.retrievedAt)).toBe(true)
  })

  it('keeps sales outside the price range in review unless verified or approved', () => {
    const inRange = (r: number | undefined) => r !== undefined && r >= RATIO_RANGE.low && r <= RATIO_RANGE.high
    expect(sales.filter((s) => !inRange(s.ratio) && s.check !== 'city-verified' && s.check !== 'approved')).toEqual([])
    expect(review.filter((s) => inRange(s.ratio) && !s.twins && !s.held)).toEqual([])
  })

  it('has no two undecided comps at the same price on the same day', () => {
    const undecided = sales.filter((s) => !decisionFor(s, COMP_REVIEWS)).map((s) => `${s.saleDate}@${s.price}`)
    expect(new Set(undecided).size).toBe(undecided.length)
  })

  it('types every comp from the city’s records, and a changed one from its current use code', () => {
    for (const s of [...sales, ...review]) {
      const { from, building, changed } = s.typedBy
      expect(['city-2024-list', 'city-2023-file', 'use-code']).toContain(from)
      if (changed) expect(from).toBe('use-code')
      expect([s.address, s.group]).toEqual([s.address, from === 'use-code' ? useCodeGroup(s.useCode) : (buildingGroup(building) ?? 'commercial-untyped')])
    }
  })

  it('uses the 2024 list’s size only for that year’s sales, and flags every other changed size', () => {
    for (const s of [...sales, ...review]) {
      const c = s.sizeChange
      if (!c) continue
      expect([s.address, sizeChanged(c.in2023, c.now)]).toEqual([s.address, true])
      if (c.used === 'list') expect(s.saleDate.slice(0, 4)).toBe('2024')
      else expect(s.grossSF).toBe(c.now)
    }
  })

  it('follows every decision on file', () => {
    for (const d of COMP_REVIEWS) {
      const [kept, waiting] = [sales, review].map((list) => list.some((s) => decisionFor(s, [d])))
      expect([d.address, kept, waiting]).toEqual([d.address, d.decision === 'approve', d.decision === 'hold'])
    }
  })

  it('lists every sale whose records conflict, and marks no other', () => {
    expect(sales.filter((s) => s.conflict).map((s) => [s.id, s.conflict])).toEqual(RECORD_CONFLICTS.map((c) => [c.id, c.reason]))
  })

  it('uses the 2024 labels only for 2024', () => {
    const in2024 = (s: { saleDate: string }) => s.saleDate.startsWith('2024')
    expect(sales.filter((s) => (s.check === 'city-verified' || s.check === 'not-on-2024-list') && !in2024(s))).toEqual([])
    expect(sales.filter((s) => s.check === 'passed-checks' && in2024(s))).toEqual([])
  })

  it('accounts for every transfer, and its medians recompute', () => {
    const c = meta.coverage
    expect(sum(c.excluded) + sum(c.fromCityList.excluded) + review.length + sales.length - c.keptFromEarlier).toBe(c.transfers + c.fromCityList.found)
    expect(sum(c.needsReview)).toBe(review.length)
    for (const { id } of COMP_GROUPS) expect(c.groups[id]).toEqual(groupStats(sales, id))
  })

  it('matches docs/comps-coverage.md', () => {
    expect(readFileSync(resolve('docs/comps-coverage.md'), 'utf8')).toBe(compsReport(snapshot))
  })
})
