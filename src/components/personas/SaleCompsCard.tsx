import { Fragment, useEffect, useState } from 'react'
import type { AssetType, Property } from '../../types'
import { SUBMARKETS } from '../../data/submarkets'
import { matchText, reportedCap, soldLater, type ResolvedComp } from '../../lib/comps/matching'
import { CHECK_NOTES, compSections, medianText, NO_CAP_RATES, type AddedRow, type CompRow, type CompSection } from '../../lib/comps/view'
import type { CompCheck, MedianStat } from '../../lib/comps/types'
import { CAP_BASES, capLabel } from '../../lib/comps/userComps'
import { fmt } from '../../lib/format'
import { useAppStore, usePropertyAsOf, useResolvedComps } from '../../store/useAppStore'
import CompActions from '../comps/CompActions'
import SourceLink from '../comps/SourceLink'
import { Card, Chip, Note, Stat, StatGrid } from '../ui/Card'
import SourceBadge from '../ui/SourceBadge'

const ROWS_SHOWN = 6
const CHIP_TONE: Record<CompCheck, 'emerald' | 'sky' | 'amber' | 'violet'> = {
  'city-verified': 'emerald',
  'passed-checks': 'sky',
  'not-on-2024-list': 'amber',
  approved: 'violet',
}

function MedianCell({ label, stat, format }: { label: string; stat: MedianStat; format: (n: number) => string }) {
  const { value, hint, few } = medianText(stat, format)
  return <Stat label={label} value={value} hint={hint} tone={few ? 'warn' : undefined} />
}

const ADDED = <Chip tone="user" title="You added this comp. It is saved in this browser only, and the city hasn’t verified it">Added by you</Chip>

/** A cap rate as its source published it, or a dash. */
function CapCell({ added }: { added: ResolvedComp | undefined }) {
  const cap = added && reportedCap(added.comp)
  return (
    <td className="whitespace-nowrap pt-1.5 pl-2 text-right tabular-nums">
      {cap ? (
        <>
          <span className={added.capOut ? 'text-slate-500' : undefined}>{fmt.pctShort(cap.value)}</span>
          <SourceBadge data={cap} asUser />
          {added.comp.cap && added.comp.cap.basis !== 'in-place' && <div className="text-[9px] text-slate-400">{CAP_BASES[added.comp.cap.basis].toLowerCase()}</div>}
        </>
      ) : (
        <span className="text-slate-500">—</span>
      )}
    </td>
  )
}

/** Where an added comp and its cap rate come from. */
function AddedSources({ added, under }: { added: ResolvedComp; under?: string }) {
  const { comp: c, capOut } = added
  return (
    <>
      {c.cap && (
        <div className="mt-1 text-slate-400">
          {capLabel(c.cap.basis)}: Reported by <SourceLink name={c.cap.source} url={c.cap.url} />
          {capOut ? ` · not in the cap rate median: ${capOut.charAt(0).toLowerCase()}${capOut.slice(1)}` : (under ?? '')}
        </div>
      )}
      <div className="mt-1 text-slate-500">
        Source: <SourceLink {...c.source} />, looked up {fmt.date(c.lookedUpAt)}
      </div>
    </>
  )
}

function OwnRow({ row }: { row: AddedRow }) {
  const { comp: c } = row.added
  const details = [
    fmt.date(c.saleDate),
    c.city,
    c.buildingSF && `${fmt.sf(c.buildingSF)} ${c.sfBasis}`,
    row.perUnit && `${fmt.usdCompact(row.perUnit)}/unit`,
  ]
  return (
    <>
      <tr className="border-t border-slate-700/70">
        <td className="pt-1.5 pr-2 font-medium">{c.address}</td>
        <td className="pt-1.5 pr-2 text-right tabular-nums">{fmt.money(c.price)}</td>
        <td className="pt-1.5 text-right tabular-nums">
          <span className={row.note ? 'text-slate-500' : undefined}>{row.perSF ? fmt.usd(row.perSF) : '—'}</span>
        </td>
        <CapCell added={row.added} />
      </tr>
      <tr>
        <td colSpan={4} className="pb-2 text-[10px]">
          <div className="text-slate-400">{details.filter(Boolean).join(' · ')}</div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            {ADDED}
            {row.note && <Chip tone="amber">{row.note}</Chip>}
          </div>
          {row.added.match && <div className="mt-1 text-slate-400">{matchText(row.added.match)}</div>}
          <AddedSources added={row.added} />
        </td>
      </tr>
    </>
  )
}

function Row({ row, type }: { row: CompRow; type: AssetType }) {
  const { sale } = row
  const area = row.submarket ? SUBMARKETS[row.submarket].name : sale.neighborhood
  const details = [
    fmt.date(sale.saleDate),
    area && `${area}${row.sameSubmarket ? ' (same submarket)' : ''}`,
    `${fmt.sf(sale.grossSF)} gross`,
    sale.group === 'multifamily' && row.perUnit && `${fmt.usdCompact(row.perUnit)}/unit`,
  ]
  return (
    <>
      <tr className="border-t border-slate-700/70">
        <td className="pt-1.5 pr-2 font-medium">
          {sale.address}
          {sale.unit ? ` · unit ${sale.unit}` : ''}
        </td>
        <td className="pt-1.5 pr-2 text-right tabular-nums">{fmt.money(sale.price)}</td>
        <td className="pt-1.5 text-right tabular-nums">
          <span className={sale.conflict || row.sizeNote?.inMedians === false ? 'text-slate-500' : undefined}>{fmt.usd(row.perSF)}</span>
        </td>
        <CapCell added={row.added.find((a) => a.comp.cap && !a.capOut) ?? row.added.find((a) => a.comp.cap)} />
      </tr>
      <tr>
        <td colSpan={4} className="pb-2 text-[10px]">
          <div className="text-slate-400">{details.filter(Boolean).join(' · ')}</div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            <Chip tone={CHIP_TONE[sale.check]} title={CHECK_NOTES[sale.check]}>
              {row.label}
              {row.inMedians || sale.conflict ? '' : ' · not in medians'}
            </Chip>
            <span className="text-slate-500">{row.source}</span>
          </div>
          {sale.conflict && (
            <div className="mt-1">
              <Chip tone="amber">City records conflict · not in medians</Chip>
              <div className="mt-1 text-slate-500">{sale.conflict}</div>
            </div>
          )}
          {row.sizeNote && (
            <div className="mt-1">{row.sizeNote.inMedians ? <span className="text-slate-500">{row.sizeNote.text}</span> : <Chip tone="amber">{row.sizeNote.text}</Chip>}</div>
          )}
          <div className="mt-1 text-slate-500">Type: {row.typeNote}</div>
          {row.added.map((a) => (
            <div key={a.comp.id} className="mt-1.5 border-l-2 border-violet-600 pl-2">
              {ADDED} {!a.comp.cap && <span className="text-slate-400">The same sale, counted once</span>}
              <AddedSources added={a} under={a.type === type ? undefined : ` · counted under ${fmt.label(a.type).toLowerCase()}`} />
            </div>
          ))}
        </td>
      </tr>
    </>
  )
}

function Section({ section, type }: { section: CompSection; type: AssetType }) {
  const [all, setAll] = useState(false)
  const { stats, added } = section
  const rows = [
    ...added.map((r) => ({ key: r.added.comp.id, row: <OwnRow row={r} /> })),
    ...section.rows.map((r) => ({ key: r.sale.id, row: <Row row={r} type={type} /> })),
  ]
  const perSF = (n: number) => `${fmt.usd(n)}/gross SF`
  const perUnit = (n: number) => `${fmt.usdCompact(n)}/unit`
  return (
    <>
      <StatGrid>
        <MedianCell label="City-verified median" stat={stats.cityVerified} format={perSF} />
        <MedianCell label="Combined median" stat={stats.combined} format={perSF} />
        {stats.perUnit && <MedianCell label="City-verified, per unit" stat={stats.perUnit.cityVerified} format={perUnit} />}
        {stats.perUnit && <MedianCell label="Combined, per unit" stat={stats.perUnit.combined} format={perUnit} />}
      </StatGrid>
      {rows.length > 0 && (
        <table className="mt-3 w-full text-xs">
          <thead className="text-left text-[10px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="pb-1 font-medium">Property / date</th>
              <th className="pb-1 pr-2 text-right font-medium">Price</th>
              <th className="whitespace-nowrap pb-1 text-right font-medium">$/gross SF</th>
              <th className="pb-1 pl-2 text-right font-medium">Cap</th>
            </tr>
          </thead>
          <tbody>
            {(all ? rows : rows.slice(0, ROWS_SHOWN)).map((r) => (
              <Fragment key={r.key}>{r.row}</Fragment>
            ))}
          </tbody>
        </table>
      )}
      {rows.length > ROWS_SHOWN && (
        <button type="button" onClick={() => setAll(!all)} className="mt-2 text-xs text-sky-300 hover:text-sky-200">
          {all ? `Show the first ${ROWS_SHOWN}` : `Show all ${rows.length} sales${added.length ? `, ${added.length} added by you` : ''}`}
        </button>
      )}
    </>
  )
}

/** Real recorded sales of the property's type, from the City of Providence, and the comps the analyst added. */
export default function SaleCompsCard({ property: p }: { property: Property }) {
  const asOf = usePropertyAsOf(p)
  const comps = useAppStore((s) => s.saleComps)
  const mine = useResolvedComps()
  const load = useAppStore((s) => s.loadSaleComps)
  const { status } = comps
  useEffect(() => {
    if (status === 'off') load()
  }, [status, load])

  const title = `Sale comps · ${fmt.label(p.assetType)}`
  if (comps.status === 'error')
    return (
      <Card title={title}>
        <p className="text-xs text-amber-300">Couldn’t load the sale comps. {comps.message}</p>
        <button type="button" onClick={load} className="mt-2 text-xs text-sky-300 hover:text-sky-200">
          Try again
        </button>
      </Card>
    )
  if (comps.status !== 'ready' || !mine)
    return (
      <Card title={title}>
        <p className="text-xs text-slate-400">Loading recorded sales…</p>
      </Card>
    )

  const { meta, sales } = comps.snapshot
  const [own, untyped] = compSections(sales, { assetType: p.assetType, submarket: p.location.submarket }, asOf, mine)
  const later = soldLater(mine, p.assetType, asOf)
  const badge = <SourceBadge data={{ source: 'public', sourceName: meta.credit, asOf: meta.retrievedAt }} />
  const credit = (
    <Note>
      {meta.credit}, retrieved {fmt.date(meta.retrievedAt)}. Not reviewed or endorsed by the city.
    </Note>
  )
  return (
    <>
      <Card title={title} aside={badge}>
        <CompActions key={`actions-${p.id}`} type={p.assetType} city={comps.snapshot} mine={mine} />
        {later > 0 && (
          <p className="mb-3 text-[10px] leading-snug text-amber-300">
            {later === 1 ? '1 comp you added isn’t' : `${later} comps you added aren’t`} shown: sold after {fmt.date(asOf)}, this property’s analysis date.
          </p>
        )}
        <Section key={p.id} section={own} type={p.assetType} />
        <Note>
          Sales from Jan 1, 2023 to {fmt.date(asOf < meta.retrievedAt ? asOf : meta.retrievedAt)}. “City-verified” sales are 2024 only, the one year the assessor
          published validity codes. “Combined” adds sales that passed our checks or were approved after review, and comps you add. Price per SF uses the city’s gross building area,
          not rentable SF; sales whose building size changed since 2023 are listed but left out of the $/SF medians
          {p.assetType === 'multifamily' ? ', and of the per-unit medians if the unit count changed too' : ''}. {NO_CAP_RATES}
        </Note>
        {credit}
      </Card>
      {untyped && (
        <Card title={`Sale comps · ${untyped.label}`} aside={badge}>
          <p className="mb-3 text-[10px] leading-snug text-slate-400">
            The city’s records don’t settle a type for these, give another use such as a garage or hotel, or changed since 2023. They are not in the {p.assetType} list or
            medians above.
          </p>
          <Section key={p.id} section={untyped} type={p.assetType} />
          {credit}
        </Card>
      )}
    </>
  )
}
