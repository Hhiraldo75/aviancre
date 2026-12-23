import { useMemo, useState } from 'react'
import { matchEffect, matchText, NOT_CHECKED, resolveUserComps, type CitySales } from '../../lib/comps/matching'
import { CLOSED_ONLY, COMP_COLUMNS, localToday, readUserComps, TEMPLATE_FILE, userCompsTemplate, type UserCompEntry } from '../../lib/comps/userComps'
import { fmt } from '../../lib/format'
import { useAppStore } from '../../store/useAppStore'
import { downloadFile } from '../ui/download'
import CompsDialog, { BUTTON, PRIMARY, warnIfUnsaved } from './CompsDialog'

const count = (n: number, one: string) => `${fmt.int(n)} ${one}${n === 1 ? '' : 's'}`

/** Reads a CSV of comps in the browser, shows every problem with its row number, and adds them only when every row passes. */
export default function ImportComps({ city, onClose, onAdded }: { city: CitySales; onClose: () => void; onAdded: (comps: UserCompEntry[]) => void }) {
  const userComps = useAppStore((s) => s.userComps)
  const add = useAppStore((s) => s.addUserComps)
  const [file, setFile] = useState<{ name: string; csv?: string } | null>(null)

  const choose = async (f: File) => {
    const bytes = new Uint8Array(await f.arrayBuffer())
    // An Excel workbook is a zip file, whatever its name says.
    const isCsv = f.name.toLowerCase().endsWith('.csv') && !(bytes[0] === 0x50 && bytes[1] === 0x4b)
    setFile({ name: f.name, ...(isCsv ? { csv: new TextDecoder('utf-8').decode(bytes) } : {}) })
  }

  const csv = file?.csv
  const read = useMemo(() => (csv === undefined ? null : readUserComps(csv, localToday(), userComps)), [csv, userComps])
  const matches = useMemo(() => {
    if (!read) return []
    const all = resolveUserComps([...userComps, ...read.added.map(({ comp }, i) => ({ ...comp, id: `new-${i}` }))], city)
    return read.added.flatMap(({ row, comp }, i) => {
      const { match, unconfirmed } = all[userComps.length + i]
      return match ? [{ row, unconfirmed, text: `${matchText(match)}. ${matchEffect(match, comp)}` }] : []
    })
  }, [read, userComps, city])

  const load = () => {
    if (!read?.added.length) return
    const comps = read.added.map((a) => a.comp)
    warnIfUnsaved(add(comps))
    onAdded(comps)
  }

  return (
    <CompsDialog
      title="Import comps from a CSV"
      note="Read and saved in this browser only; nothing is uploaded."
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={BUTTON}>
            Cancel
          </button>
          <button type="button" onClick={load} disabled={!read?.added.length} className={PRIMARY}>
            {read?.added.length ? `Add ${count(read.added.length, 'comp')}` : 'Add comps'}
          </button>
        </>
      }
    >
      <p className="font-medium text-slate-200">{CLOSED_ONLY}</p>
      <div className="flex flex-wrap items-center gap-2">
        <label className={`${BUTTON} cursor-pointer focus-within:ring-2 focus-within:ring-sky-400`}>
          {file ? 'Choose another file' : 'Choose a CSV file'}
          <input
            type="file"
            accept=".csv"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0]
              // So the same file can be chosen again once it's fixed.
              e.target.value = ''
              if (f) void choose(f)
            }}
          />
        </label>
        <button type="button" onClick={() => downloadFile(TEMPLATE_FILE, userCompsTemplate(), 'text/csv')} className={BUTTON}>
          Download the template
        </button>
        {file && <span className="truncate text-slate-400">{file.name}</span>}
      </div>

      {file && csv === undefined && <p className="rounded-md bg-red-500/10 p-3 text-red-300">That isn’t a CSV file. In Excel, use Save As and choose CSV.</p>}

      {read && read.issues.length > 0 && (
        <div className="rounded-md bg-red-500/10 p-3 text-red-300">
          <h3 className="mb-1.5 font-semibold">{count(read.issues.length, 'error')}: nothing is added until every row passes</h3>
          <ul className="space-y-1">
            {read.issues.map((i, n) => (
              <li key={n} className="leading-snug">
                {i.row !== undefined && <span className="font-semibold tabular-nums">Row {i.row}</span>}
                {i.column && <span className="opacity-70"> · {i.column}</span>}
                {i.row !== undefined && ': '}
                {i.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      {matches.length > 0 && (
        <div className="rounded-md bg-amber-500/10 p-3 text-amber-300">
          <h3 className="mb-1.5 font-semibold">{count(matches.length, 'likely duplicate')}</h3>
          <ul className="space-y-1">
            {matches.map((m) => (
              <li key={m.row} className="leading-snug">
                <span className="font-semibold tabular-nums">Row {m.row}</span>: {m.text}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-slate-300">If one is a different sale, put Yes in its “{COMP_COLUMNS.differentSale}” column, or edit it after importing.</p>
          {matches.some((m) => m.unconfirmed) && (
            <p className="mt-1 text-slate-300">If the price differs but it’s the same deal, put Yes in its “{COMP_COLUMNS.sameDeal}” column, or confirm it in My comps after importing.</p>
          )}
        </div>
      )}
      <p className="text-[10px] leading-snug text-slate-400">{NOT_CHECKED}</p>
      {read && !read.issues.length && (
        <p className="text-slate-300">
          {read.added.length ? `${count(read.added.length, 'comp')} ready to add.` : 'Nothing new to add.'}
          {read.repeats.length > 0 && ` Skipped, already in your comps: ${read.repeats.length === 1 ? 'row' : 'rows'} ${read.repeats.join(', ')}.`}
        </p>
      )}
      {read && read.ignored.length > 0 && <p className="text-slate-400">Columns not used and not saved: {read.ignored.join(', ')}.</p>}

      <p className="text-[10px] leading-snug text-slate-500">
        One row per sale, with the template’s column names in the first row. Dates as 2026-03-31 or 3/31/2026, cap rates as 6.5 or 6.5%, each marked in-place, pro forma or not stated. The template’s rows are made up and won’t import: replace them with
        yours. Leave out buyer and seller names.
      </p>
    </CompsDialog>
  )
}
