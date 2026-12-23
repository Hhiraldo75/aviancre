import { useEffect, useState } from 'react'
import type { Property } from '../../types'
import { SUBMARKETS } from '../../data/submarkets'
import { CHECK_NOTES, compSections, medianText, NO_CAP_RATES, type CompRow, type CompSection } from '../../lib/comps/view'
import type { CompCheck, MedianStat } from '../../lib/comps/types'
import { fmt } from '../../lib/format'
import { useAppStore, usePropertyAsOf } from '../../store/useAppStore'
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

function Row({ row }: { row: CompRow }) {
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
        <td className="pt-1.5 pl-2 text-right text-slate-500">—</td>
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
        </td>
      </tr>
    </>
  )
}

function Section({ section }: { section: CompSection }) {
  const [all, setAll] = useState(false)
  const { stats, rows } = section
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
              <Row key={r.sale.id} row={r} />
            ))}
          </tbody>
        </table>
      )}
      {rows.length > ROWS_SHOWN && (
        <button type="button" onClick={() => setAll(!all)} className="mt-2 text-xs text-sky-300 hover:text-sky-200">
          {all ? `Show the first ${ROWS_SHOWN}` : `Show all ${rows.length} sales`}
        </button>
      )}
    </>
  )
}

/** Real recorded sales of the property's type, from the City of Providence. */
export default function SaleCompsCard({ property: p }: { property: Property }) {
  const asOf = usePropertyAsOf(p)
  const comps = useAppStore((s) => s.saleComps)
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
  if (comps.status !== 'ready')
    return (
      <Card title={title}>
        <p className="text-xs text-slate-400">Loading recorded sales…</p>
      </Card>
    )

  const { meta, sales } = comps.snapshot
  const [own, untyped] = compSections(sales, { assetType: p.assetType, submarket: p.location.submarket }, asOf)
  const badge = <SourceBadge data={{ source: 'public', sourceName: meta.credit, asOf: meta.retrievedAt }} />
  const credit = (
    <Note>
      {meta.credit}, retrieved {fmt.date(meta.retrievedAt)}. Not reviewed or endorsed by the city.
    </Note>
  )
  return (
    <>
      <Card title={title} aside={badge}>
        <Section key={p.id} section={own} />
        <Note>
          Sales from Jan 1, 2023 to {fmt.date(asOf < meta.retrievedAt ? asOf : meta.retrievedAt)}. “City-verified” sales are 2024 only, the one year the assessor
          published validity codes. “Combined” adds sales that passed our checks or were approved after review. Price per SF uses the city’s gross building area,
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
          <Section key={p.id} section={untyped} />
          {credit}
        </Card>
      )}
    </>
  )
}
