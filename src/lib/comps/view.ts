import type { AssetType, ISODate, SubmarketId } from '../../types'
import { submarketFor } from '../citywide/submarket'
import { fmt } from '../format'
import { CHECK_LABELS } from './report'
import { COMP_GROUPS, countsInMedian, groupStats, MIN_FOR_MEDIAN, pricePerSF, restsOnFew, unitsKnown } from './stats'
import { typeNote } from './typing'
import type { CompCheck, CompGroup, CompSale, GroupStats, MedianStat } from './types'

/** What the Analyst view shows of the real comps. */

export interface CompRow {
  sale: CompSale
  submarket: SubmarketId | null
  sameSubmarket: boolean
  perSF: number
  perUnit?: number
  label: string
  inMedians: boolean
  /** Set when the building's size has changed since 2023. */
  sizeNote?: { text: string; inMedians: boolean }
  /** What typed it, with its source and year: "Store (city’s 2023 parcel file)". */
  typeNote: string
  /** Where this record comes from: "City parcel layer · deed 14326/204". */
  source: string
}

export interface CompSection {
  group: CompGroup
  label: string
  stats: GroupStats
  /** Same submarket first, then newest. */
  rows: CompRow[]
}

export const CHECK_NOTES: Record<CompCheck, string> = {
  'city-verified': 'The city assessor coded this a valid sale',
  'passed-checks': 'Passed our checks for nominal, multi-property, foreclosure, family and out-of-range prices. The city publishes validity codes for 2024 only',
  'not-on-2024-list': 'Passed our checks, but the city’s 2024 list of valid sales leaves it out. Not in the medians',
  approved: 'Our checks questioned it; approved after review',
}

export const NO_CAP_RATES = 'Public sale records don’t include income, so there is no cap rate to show.'

/** Which size the price per SF uses when the building's has changed since 2023, and which medians leave it out. */
export function sizeNote(sale: Pick<CompSale, 'group' | 'units' | 'sizeChange' | 'conflict'>): CompRow['sizeNote'] {
  const c = sale.sizeChange
  if (!c || sale.conflict) return undefined
  const outPerUnit = sale.group === 'multifamily' && !!sale.units && !unitsKnown(sale)
  if (c.used === 'list') return { text: `SF at the sale, from the city’s 2024 list; now ${fmt.sf(c.now)}${outPerUnit ? '. Unit count changed: not in per-unit medians' : ''}`, inMedians: true }
  return { text: `Building size changed since 2023 · not in ${outPerUnit ? '' : '$/SF '}medians`, inMedians: false }
}

function section(group: CompGroup, sales: CompSale[], submarket: SubmarketId | undefined): CompSection {
  const rows = sales
    .filter((s) => s.group === group)
    .map((sale): CompRow => {
      const at = sale.point ? submarketFor(sale.neighborhood, sale.point).submarket : null
      const record = sale.origin === 'city-2024-list' ? 'City’s 2024 valid-sales list' : 'City parcel layer'
      return {
        sale,
        submarket: at,
        sameSubmarket: at !== null && at === submarket,
        perSF: pricePerSF(sale),
        ...(sale.units ? { perUnit: sale.price / sale.units } : {}),
        label: CHECK_LABELS[sale.check],
        inMedians: countsInMedian(sale),
        sizeNote: sizeNote(sale),
        typeNote: typeNote(sale),
        source: sale.book && sale.page ? `${record} · deed ${sale.book}/${sale.page}` : record,
      }
    })
    .sort((a, b) => Number(b.sameSubmarket) - Number(a.sameSubmarket) || b.sale.saleDate.localeCompare(a.sale.saleDate) || a.sale.id.localeCompare(b.sale.id))
  return { group, label: COMP_GROUPS.find((g) => g.id === group)!.label, stats: groupStats(sales, group), rows }
}

/**
 * The comps for a property at its analysis date: its own type and, for office
 * and retail, the sales the city's records leave untyped, always apart.
 */
export function compSections(sales: CompSale[], property: { assetType: AssetType; submarket?: SubmarketId }, asOf: ISODate): CompSection[] {
  const known = sales.filter((s) => s.saleDate <= asOf)
  const { assetType } = property
  const groups: CompGroup[] = assetType === 'office' || assetType === 'retail' ? [assetType, 'commercial-untyped'] : [assetType]
  return groups.map((g) => section(g, known, property.submarket))
}

/** A median as text, with the count it rests on and a warning when that is small. */
export function medianText(m: MedianStat, format: (n: number) => string): { value: string; hint: string; few: boolean } {
  const n = `${fmt.int(m.count)} ${m.count === 1 ? 'sale' : 'sales'}`
  if (m.median === null) return { value: '—', hint: m.count ? `Only ${n}; a median needs ${MIN_FOR_MEDIAN}` : 'No sales', few: m.count > 0 }
  return { value: format(m.median), hint: restsOnFew(m) ? `Rests on only ${n}` : n, few: restsOnFew(m) }
}
