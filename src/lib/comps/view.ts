import type { AssetType, ISODate, SubmarketId } from '../../types'
import { submarketFor } from '../citywide/submarket'
import { fmt } from '../format'
import type { CapRates, ResolvedComp } from './matching'
import { CHECK_LABELS } from './report'
import { COMP_GROUPS, countsInMedian, FEW_SALES, groupStats, MIN_FOR_MEDIAN, pricePerSF, restsOnFew, unitsKnown, type AddedSale } from './stats'
import { typeNote } from './typing'
import type { CompCheck, CompGroup, CompSale, GroupStats, MedianStat } from './types'
import { CAP_BASES } from './userComps'

/** What the Analyst view shows of the real comps, and of the ones the analyst added. */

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
  /** The analyst's comps for this very sale: they add a published cap rate, not another sale. */
  added: ResolvedComp[]
}

/** One of the analyst's comps, as its own sale. */
export interface AddedRow {
  added: ResolvedComp
  perSF?: number
  perUnit?: number
  /** Which medians leave it out and why: "Rentable SF · not in $/SF medians". */
  note?: string
}

export interface CompSection {
  group: CompGroup
  label: string
  stats: GroupStats
  /** Sales the analyst added to first, then the same submarket, then newest. */
  rows: CompRow[]
  /** The analyst's own comps of the type, newest first. */
  added: AddedRow[]
}

export const CHECK_NOTES: Record<CompCheck, string> = {
  'city-verified': 'The city assessor coded this a valid sale',
  'passed-checks': 'Passed our checks for nominal, multi-property, foreclosure, family and out-of-range prices. The city publishes validity codes for 2024 only',
  'not-on-2024-list': 'Passed our checks, but the city’s 2024 list of valid sales leaves it out. Not in the medians',
  approved: 'Our checks questioned it; approved after review',
}

export const NO_CAP_RATES = 'The city’s records don’t include income, so the only cap rates here are ones you add, as their source reported them. Their median takes in-place rates only.'

/** Which size the price per SF uses when the building's has changed since 2023, and which medians leave it out. */
export function sizeNote(sale: Pick<CompSale, 'group' | 'units' | 'sizeChange' | 'conflict'>): CompRow['sizeNote'] {
  const c = sale.sizeChange
  if (!c || sale.conflict) return undefined
  const outPerUnit = sale.group === 'multifamily' && !!sale.units && !unitsKnown(sale)
  if (c.used === 'list') return { text: `SF at the sale, from the city’s 2024 list; now ${fmt.sf(c.now)}${outPerUnit ? '. Unit count changed: not in per-unit medians' : ''}`, inMedians: true }
  return { text: `Building size changed since 2023 · not in ${outPerUnit ? '' : '$/SF '}medians`, inMedians: false }
}

/** What an analyst's comp adds to the combined medians: nothing when it is left out, and no size unless it is gross. */
const addedSale = ({ comp }: ResolvedComp): AddedSale => ({ price: comp.price, grossSF: comp.sfBasis === 'gross' ? comp.buildingSF : undefined, units: comp.units })

export function addedRow(added: ResolvedComp): AddedRow {
  const { comp } = added
  const [sf, units] = [comp.buildingSF, comp.type === 'multifamily' ? comp.units : undefined]
  const note = added.priceOut
    ? `${added.priceOut} · not in medians`
    : comp.sfBasis === 'rentable'
      ? 'Rentable SF · not in $/SF medians'
      : sf
        ? undefined
        : 'No building SF · only in per-unit medians'
  return { added, ...(sf ? { perSF: comp.price / sf } : {}), ...(units ? { perUnit: comp.price / units } : {}), ...(note ? { note } : {}) }
}

function section(group: CompGroup, sales: CompSale[], submarket: SubmarketId | undefined, mine: ResolvedComp[], own: ResolvedComp[]): CompSection {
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
        added: mine.filter((m) => m.match?.kind === 'city' && m.match.sale.id === sale.id),
      }
    })
    .sort((a, b) => Number(b.added.length > 0) - Number(a.added.length > 0) || Number(b.sameSubmarket) - Number(a.sameSubmarket) || b.sale.saleDate.localeCompare(a.sale.saleDate) || a.sale.id.localeCompare(b.sale.id))
  return {
    group,
    label: COMP_GROUPS.find((g) => g.id === group)!.label,
    stats: groupStats(sales, group, own.filter((m) => !m.priceOut).map(addedSale)),
    rows,
    added: own.map(addedRow).sort((a, b) => b.added.saleDate.localeCompare(a.added.saleDate)),
  }
}

/**
 * The comps for a property at its analysis date: its own type and, for office
 * and retail, the sales the city's records leave untyped, always apart. The
 * analyst's comps (`mine`) are listed with their type, unless they are a city
 * sale shown here, whose row they then join.
 */
export function compSections(sales: CompSale[], property: { assetType: AssetType; submarket?: SubmarketId }, asOf: ISODate, mine: ResolvedComp[] = []): CompSection[] {
  const known = sales.filter((s) => s.saleDate <= asOf)
  const { assetType } = property
  const groups: CompGroup[] = assetType === 'office' || assetType === 'retail' ? [assetType, 'commercial-untyped'] : [assetType]
  const shown = new Set(known.filter((s) => groups.includes(s.group)).map((s) => s.id))
  const own = mine.filter((m) => m.type === assetType && m.saleDate <= asOf && !(m.match?.kind === 'city' && shown.has(m.match.sale.id)))
  return groups.map((g) => section(g, known, property.submarket, mine, g === assetType ? own : []))
}

/** A median as text, with the count it rests on and a warning when that is small. */
export function medianText(m: MedianStat, format: (n: number) => string): { value: string; hint: string; few: boolean } {
  const n = `${fmt.int(m.count)} ${m.count === 1 ? 'sale' : 'sales'}${m.mine ? `, ${fmt.int(m.mine)} added by you` : ''}`
  if (m.median === null) return { value: '—', hint: m.count ? `Only ${n}; a median needs ${MIN_FOR_MEDIAN}` : 'No sales', few: m.count > 0 }
  return { value: format(m.median), hint: restsOnFew(m) ? `Rests on only ${n}` : n, few: restsOnFew(m) }
}

const LABELED_SHOWN = 4

/** The reported cap rates as text: the median from five in-place rates up, the rates themselves below that. All were added by the analyst. */
export function capRatesText({ rates, stat, labeled, unconfirmed }: CapRates): { label: string; value: string; hint: string; few: boolean } {
  const n = `${fmt.int(rates.length)} in-place ${rates.length === 1 ? 'rate' : 'rates'}, added by you`
  const others = labeled.slice(0, LABELED_SHOWN).map((r) => `${fmt.pctShort(r.rate)} ${CAP_BASES[r.basis].toLowerCase()}`)
  if (labeled.length > LABELED_SHOWN) others.push(`${fmt.int(labeled.length - LABELED_SHOWN)} more`)
  const notes = [
    stat.median !== null
      ? restsOnFew(stat)
        ? `Rests on only ${n}`
        : n
      : rates.length
        ? `${n}; a median needs ${MIN_FOR_MEDIAN}`
        : labeled.length || unconfirmed
          ? 'No in-place rates counted'
          : 'No reported cap rates added',
    others.length > 0 && `Not counted: ${others.join(', ')}`,
    unconfirmed > 0 && `${fmt.int(unconfirmed)} ${unconfirmed === 1 ? 'waits' : 'wait'} for you to confirm the deal in My comps`,
  ]
  return {
    label: stat.median === null && rates.length ? 'Reported cap rates' : 'Median reported cap',
    value: stat.median !== null ? fmt.pct(stat.median, 2) : rates.map(fmt.pctShort).join(', ') || '—',
    hint: notes.filter(Boolean).join('. '),
    few: rates.length > 0 && rates.length < FEW_SALES,
  }
}
