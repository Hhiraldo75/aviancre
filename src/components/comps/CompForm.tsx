import { useState, type ReactNode } from 'react'
import type { AssetType } from '../../types'
import { findMatch, matchEffect, matchText, NOT_CHECKED, priceGap, type CitySales, type CompMatch } from '../../lib/comps/matching'
import { CAP_BASES, checkUserComp, CLOSED_ONLY, COMP_COLUMNS, COMP_TYPES, compCells, HOME_CITY, localToday, type CompField, type UserComp, type UserCompEntry } from '../../lib/comps/userComps'
import { fmt } from '../../lib/format'
import { parseDate, parseNumber } from '../../lib/rentRollCells'
import { useAppStore } from '../../store/useAppStore'
import CompsDialog, { BUTTON, PRIMARY, warnIfUnsaved } from './CompsDialog'

const INPUT = 'w-full rounded border bg-slate-900 px-1.5 py-1 text-xs text-slate-200 [color-scheme:dark]'
const PLACEHOLDERS: Partial<Record<CompField, string>> = { address: '100 Main St', price: '1,250,000', sourceLink: 'https://', capRate: '6.5', capLink: 'https://' }

/** What tells the comp's sale apart: changing one undoes a "same deal" confirmed on the old figures. */
const SALE_FIELDS: CompField[] = ['address', 'city', 'saleDate', 'price']

const emptyCells = (type: AssetType): Record<CompField, string> => ({
  ...(Object.fromEntries(Object.keys(COMP_COLUMNS).map((f) => [f, ''])) as Record<CompField, string>),
  city: HOME_CITY,
  type: fmt.label(type),
  lookedUp: localToday(),
})

/** Add a comp, or edit `comp`. The same checks as a CSV row, with each problem under its field. */
export default function CompForm({
  comp,
  type,
  city,
  onClose,
  onSaved,
}: {
  comp?: UserComp
  /** Preselected for a new comp. */
  type: AssetType
  city: CitySales
  onClose: () => void
  onSaved: (saved: UserCompEntry, match: CompMatch | undefined) => void
}) {
  const userComps = useAppStore((s) => s.userComps)
  const add = useAppStore((s) => s.addUserComps)
  const update = useAppStore((s) => s.updateUserComp)
  const [start] = useState(() => (comp ? compCells(comp) : emptyCells(type)))
  const [cells, setCells] = useState(start)
  const [tried, setTried] = useState(false)
  const put = (field: CompField, value: string) => setCells((c) => ({ ...c, ...(SALE_FIELDS.includes(field) ? { sameDeal: '' } : {}), [field]: value }))

  const { comp: entry, issues } = checkUserComp((f) => cells[f], localToday())

  // Looked for as soon as there is an address with a date or a price.
  const [saleDate, price] = [parseDate(cells.saleDate), parseNumber(cells.price)]
  const at = comp ? userComps.findIndex((c) => c.id === comp.id) : userComps.length
  const match = cells.address.trim() && (saleDate || price) ? findMatch({ address: cells.address, city: cells.city.trim() || HOME_CITY, saleDate: saleDate ?? '', price: price ?? NaN }, city, userComps.slice(0, at)) : undefined
  const different = cells.differentSale !== ''
  const gap = !different && cells.capRate.trim() ? priceGap(match, price ?? NaN) : undefined

  const close = () => {
    const changed = (Object.keys(cells) as CompField[]).some((f) => cells[f] !== start[f])
    if (!changed || window.confirm('Close without saving this comp?')) onClose()
  }
  const save = () => {
    setTried(true)
    if (!entry) return
    // Either answer only means something beside the sale it was compared with.
    const { differentSale, sameDeal, ...rest } = entry
    const saved: UserCompEntry = { ...rest, ...(gap && sameDeal ? { sameDeal } : {}), ...(match && differentSale ? { differentSale } : {}) }
    warnIfUnsaved(comp ? update({ ...saved, id: comp.id }) : add([saved]))
    onSaved(saved, saved.differentSale ? undefined : match)
  }

  const field = (name: CompField, input?: ReactNode, wide = false) => {
    const problem = tried ? issues.find((i) => i.field === name)?.message : undefined
    return (
      <label className={`block ${wide ? 'col-span-2' : ''}`}>
        <span className="mb-0.5 block text-[10px] uppercase tracking-wide text-slate-500">{COMP_COLUMNS[name]}</span>
        {input ?? (
          <input
            type={name === 'saleDate' || name === 'lookedUp' ? 'date' : 'text'}
            name={name}
            autoComplete="off"
            aria-invalid={!!problem}
            className={`${INPUT} ${problem ? 'border-red-400' : 'border-slate-600'}`}
            placeholder={PLACEHOLDERS[name]}
            value={cells[name]}
            onChange={(e) => put(name, e.target.value)}
          />
        )}
        {problem && <span className="mt-0.5 block text-[10px] leading-snug text-red-300">{problem}</span>}
      </label>
    )
  }
  const select = (name: CompField, options: string[], blank?: string) => (
    <select name={name} className={`${INPUT} border-slate-600`} value={cells[name]} onChange={(e) => put(name, e.target.value)}>
      {blank !== undefined && <option value="">{blank}</option>}
      {options.map((o) => (
        <option key={o}>{o}</option>
      ))}
    </select>
  )

  return (
    <CompsDialog
      title={comp ? 'Edit your comp' : 'Add a comp'}
      note="Saved in this browser only. Don’t enter buyer or seller names."
      onClose={close}
      footer={
        <>
          <button type="button" onClick={close} className={BUTTON}>
            Cancel
          </button>
          <button type="button" onClick={save} className={PRIMARY}>
            {comp ? 'Save changes' : 'Add comp'}
          </button>
        </>
      }
    >
      <p className="font-medium text-slate-200">{CLOSED_ONLY}</p>
      <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
        {field('address', undefined, true)}
        {field('city')}
        {field('type', select('type', COMP_TYPES.map(fmt.label)))}
        {field('saleDate')}
        {field('price')}
        {field('buildingSF')}
        {field('sfBasis', select('sfBasis', ['Gross', 'Rentable'], 'Choose…'))}
        {(cells.type === 'Multifamily' || cells.units !== '') && field('units')}
      </div>
      {match && (
        <div className="rounded-md bg-amber-500/10 p-3 leading-snug text-amber-300">
          <p>
            {matchText(match)}. {different ? 'You marked it as a different sale, so it counts on its own.' : matchEffect(match, { price: price ?? NaN, cap: cells.capRate.trim(), sameDeal: true })}
          </p>
          <label className="mt-2 flex items-center gap-2 text-slate-200">
            <input type="checkbox" checked={different} onChange={(e) => setCells((c) => ({ ...c, sameDeal: '', differentSale: e.target.checked ? 'Yes' : '' }))} />
            This is a different sale
          </label>
        </div>
      )}
      <p className="text-[10px] leading-snug text-slate-400">{NOT_CHECKED}</p>
      <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
        {field('sourceName')}
        {field('lookedUp')}
        {field('sourceLink', undefined, true)}
      </div>
      <fieldset className="rounded-md border border-slate-700 p-3">
        <legend className="px-1 text-slate-300">Cap rate, if a source published one</legend>
        <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
          {field('capRate')}
          {field('capBasis', select('capBasis', Object.values(CAP_BASES), 'Choose…'))}
          {field('capSource')}
          {field('capLink')}
        </div>
        <button
          type="button"
          onClick={() => setCells((c) => ({ ...c, capSource: c.sourceName, capLink: c.sourceLink }))}
          disabled={!cells.sourceName && !cells.sourceLink}
          className="mt-2 text-sky-300 hover:text-sky-200 disabled:text-slate-500"
        >
          Same source as the sale
        </button>
        <p className="mt-2 text-[10px] leading-snug text-slate-400">Only in-place rates count in the median. The others are shown with their label.</p>
        {gap && (
          <div className="mt-2 rounded-md bg-amber-500/10 p-3 leading-snug text-amber-300">
            <p>
              Your price is {gap} for this sale. {cells.sameDeal ? 'You confirmed it’s the same deal.' : 'The rate stays out of the median until you confirm it’s the same deal.'}
            </p>
            <label className="mt-2 flex items-center gap-2 text-slate-200">
              <input type="checkbox" checked={cells.sameDeal !== ''} onChange={(e) => put('sameDeal', e.target.checked ? 'Yes' : '')} />
              It’s the same deal
            </label>
          </div>
        )}
      </fieldset>
      {tried && issues.length > 0 && <p className="text-red-300">Fix the {issues.length === 1 ? 'field' : `${issues.length} problems`} marked in red.</p>}
    </CompsDialog>
  )
}
