import { describe, expect, it } from 'vitest'
import { SAMPLE_PROPERTIES } from '../data/sampleProperties'
import type { UserCompEntry } from '../lib/comps/userComps'
import { useAppStore } from './useAppStore'

const entry: UserCompEntry = {
  address: '1 Elsewhere St',
  city: 'Providence',
  type: 'retail',
  saleDate: '2025-08-01',
  price: 2_000_000,
  buildingSF: 4_000,
  sfBasis: 'gross',
  source: { name: 'Made-up Journal', url: 'https://journal.fake/x' },
  lookedUpAt: '2026-12-01',
  cap: { rate: 0.05, basis: 'in-place', source: 'Made-up Broker', url: 'https://broker.fake/x' },
}

describe('the analyst’s comps in the store', () => {
  const store = useAppStore.getState()
  const mine = () => useAppStore.getState().userComps

  it('are added with their own ids, edited and deleted', () => {
    expect(store.addUserComps([entry, { ...entry, address: '2 Elsewhere St' }])).toBe(true)
    expect(new Set(mine().map((c) => c.id)).size).toBe(2)
    const [first, second] = mine()
    store.updateUserComp({ ...first, price: 3_000_000 })
    expect(mine().map((c) => c.price)).toEqual([3_000_000, 2_000_000])
    store.deleteUserComp(first.id)
    expect(mine()).toEqual([second])
  })

  it('leave the properties, their market data and the assumptions alone', () => {
    const { properties, assumptionEdits, saleComps } = useAppStore.getState()
    store.addUserComps([entry])
    const after = useAppStore.getState()
    expect(after.properties).toBe(properties)
    expect(after.assumptionEdits).toBe(assumptionEdits)
    expect(after.saleComps).toBe(saleComps)
    expect(properties).toEqual(SAMPLE_PROPERTIES)
  })
})
