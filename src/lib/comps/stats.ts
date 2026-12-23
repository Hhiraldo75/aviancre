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

/** Sales that can count in a median: all but the 2024 sales the city's list leaves out and those its records contradict. */
export const countsInMedian = (s: CompSale) => s.check !== 'not-on-2024-list' && !s.conflict

/** Whether the building's size at the sale can be trusted: unchanged since 2023, or on the 2024 list. */
export const sizeKnown = (s: CompSale) => s.sizeChange?.used !== 'now'

/** Whether a price per unit can be trusted: the size is unchanged since 2023, or the unit count is. */
export const unitsKnown = (s: Pick<CompSale, 'sizeChange' | 'units'>) => !s.sizeChange || s.sizeChange.units2023 === s.units

export const pricePerSF = (s: Pick<CompSale, 'price' | 'grossSF'>) => s.price / s.grossSF

/** One of the analyst's comps in the combined medians: `grossSF` only when that is what its size measures. */
export interface AddedSale {
  price: number
  grossSF?: number
  units?: number
}

/** The group's medians. `added` joins the combined ones only, never the city-verified, with its count. */
export function groupStats(sales: CompSale[], group: CompGroup, added: AddedSale[] = []): GroupStats {
  const listed = sales.filter((s) => s.group === group)
  const combined = listed.filter(countsInMedian)
  const verified = combined.filter((s) => s.check === 'city-verified')
  const withAdded = (city: number[], mine: number[]) => ({ ...medianStat([...city, ...mine]), ...(mine.length ? { mine: mine.length } : {}) })
  const unitPrice = (s: { price: number; units?: number }) => (s.units ? [s.price / s.units] : [])
  const unitPrices = (of: CompSale[]) => of.filter(unitsKnown).flatMap(unitPrice)
  return {
    listed: listed.length,
    notOn2024List: listed.filter((s) => s.check === 'not-on-2024-list').length,
    conflicts: listed.filter((s) => s.conflict && s.check !== 'not-on-2024-list').length,
    sizeChanged: combined.filter((s) => !sizeKnown(s)).length,
    cityVerified: medianStat(verified.filter(sizeKnown).map(pricePerSF)),
    combined: withAdded(combined.filter(sizeKnown).map(pricePerSF), added.flatMap((s) => (s.grossSF ? [s.price / s.grossSF] : []))),
    ...(group === 'multifamily'
      ? {
          perUnit: {
            cityVerified: medianStat(unitPrices(verified)),
            combined: withAdded(unitPrices(combined), added.flatMap(unitPrice)),
            sizeChanged: combined.filter((s) => s.units && !unitsKnown(s)).length,
          },
        }
      : {}),
  }
}
