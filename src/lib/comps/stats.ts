import type { CompGroup, CompSale, GroupStats, MedianStat } from './types'

/** With fewer sales than this, the sales are shown but no median. */
export const MIN_FOR_MEDIAN = 5

/** A median from fewer sales than this says so. */
export const FEW_SALES = 10

export const restsOnFew = (m: MedianStat) => m.median !== null && m.count < FEW_SALES

export const COMP_GROUPS: { id: CompGroup; label: string }[] = [
  { id: 'multifamily', label: 'Multifamily' },
  { id: 'mixed-use', label: 'Mixed use' },
  { id: 'industrial', label: 'Industrial' },
  { id: 'retail', label: 'Retail' },
  { id: 'office', label: 'Office' },
  { id: 'commercial-untyped', label: 'Commercial, type not recorded' },
]

export function medianStat(values: number[]): MedianStat {
  if (values.length < MIN_FOR_MEDIAN) return { count: values.length, median: null }
  const v = [...values].sort((a, b) => a - b)
  const mid = v.length >> 1
  return { count: v.length, median: v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2 }
}

/** Sales that count toward the combined median: all but the 2024 sales the city's list leaves out. */
export const countsInMedian = (s: CompSale) => s.check !== 'not-on-2024-list'

/** Whether the building's size at the sale can be trusted: unchanged since 2023, or on the 2024 list. */
export const sizeKnown = (s: CompSale) => s.sizeChange?.used !== 'now'

export const pricePerSF = (s: Pick<CompSale, 'price' | 'grossSF'>) => s.price / s.grossSF

export function groupStats(sales: CompSale[], group: CompGroup): GroupStats {
  const listed = sales.filter((s) => s.group === group)
  const combined = listed.filter(countsInMedian)
  const verified = listed.filter((s) => s.check === 'city-verified')
  const perUnit = (of: CompSale[]) => medianStat(of.flatMap((s) => (s.units ? [s.price / s.units] : [])))
  return {
    listed: listed.length,
    notOn2024List: listed.length - combined.length,
    sizeChanged: combined.filter((s) => !sizeKnown(s)).length,
    cityVerified: medianStat(verified.filter(sizeKnown).map(pricePerSF)),
    combined: medianStat(combined.filter(sizeKnown).map(pricePerSF)),
    ...(group === 'multifamily' ? { perUnit: { cityVerified: perUnit(verified), combined: perUnit(combined) } } : {}),
  }
}
