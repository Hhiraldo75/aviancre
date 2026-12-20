import { useEffect, useMemo, useRef, useState } from 'react'
import { drawPage, openPdfInBrowser } from '../../lib/pdf/browser'
import { readPages, type PdfDocument, type PdfPage } from '../../lib/pdf/read'
import { noTable } from '../../lib/pdf/noTable'
import { noSuggestionReason, scorePage, suggestPages } from '../../lib/pdf/suggest'
import { NO_EDITS, rebuildTable, settledRows, tableGrid, unresolved, type PdfEdits, type PdfTableKind, type RowDecision } from '../../lib/pdf/table'
import type { Cell } from '../../lib/rentRollCells'

const BUTTON = 'rounded border border-slate-600 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40'
const PRIMARY = 'rounded bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40'
const THUMB_WIDTH = 132

const DECISIONS: { value: RowDecision; label: string }[] = [
  { value: 'accept', label: 'Keep as read' },
  { value: 'above', label: 'Join to the row above' },
  { value: 'below', label: 'Join to the row below' },
  { value: 'exclude', label: 'Leave out' },
]

/**
 * The PDF steps of an import: choose the pages (the likely ones are
 * preselected), then check the table rebuilt from them and settle every row
 * the rebuild wasn't sure of. Hands the dialog the same grid of cells a CSV
 * gives. The PDF is read in this browser and goes nowhere.
 */
export default function PdfImport({ bytes, kind, onGrid }: { bytes: Uint8Array; kind: PdfTableKind; onGrid: (grid: Cell[][]) => void }) {
  const [doc, setDoc] = useState<PdfDocument | null>(null)
  const [pages, setPages] = useState<PdfPage[] | null>(null)
  const [progress, setProgress] = useState<[number, number] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picked, setPicked] = useState<number[]>([])
  const [checking, setChecking] = useState(false)
  const [edits, setEdits] = useState<PdfEdits>(NO_EDITS)
  const what = kind === 't12' ? 'T-12' : 'rent roll'

  useEffect(() => {
    let live = true
    let opened: PdfDocument | null = null
    void (async () => {
      try {
        opened = await openPdfInBrowser(bytes)
        if (!live) return void opened.loadingTask.destroy()
        setDoc(opened)
        const read = await readPages(opened, (done, total) => live && setProgress([done, total]))
        if (!live) return
        setPages(read)
        setPicked(suggestPages(read.map(scorePage), kind))
      } catch (err) {
        if (live) setError(err instanceof Error ? err.message : 'Could not read the PDF.')
      }
    })()
    return () => {
      live = false
      void opened?.loadingTask.destroy()
    }
  }, [bytes, kind])

  const scores = useMemo(() => (pages ?? []).map(scorePage), [pages])
  const suggested = useMemo(() => suggestPages(scores, kind), [scores, kind])
  const table = useMemo(() => {
    const chosen = (pages ?? []).filter((p) => picked.includes(p.page))
    return checking && pages && chosen.length ? rebuildTable(chosen, kind, pages) : null
  }, [checking, pages, picked, kind])

  // A page that isn't the table is refused before its rows are asked about.
  const refusal = useMemo(() => (table ? noTable(tableGrid(table, edits), kind) : null), [table, edits, kind])

  if (error) return <p className="rounded-md bg-red-500/10 p-3 text-red-300">{error}</p>
  if (!pages || !doc) return <p className="text-slate-400">Reading the PDF{progress ? `: page ${progress[0]} of ${progress[1]}` : ''}…</p>

  if (!table) {
    const toggle = (n: number) => {
      setPicked((p) => (p.includes(n) ? p.filter((x) => x !== n) : [...p, n].sort((a, b) => a - b)))
      setEdits(NO_EDITS)
    }
    const reason = suggested.length ? null : noSuggestionReason(scores, kind)
    const scannedPicks = scores.filter((s) => s.scanned && picked.includes(s.page)).map((s) => s.page)
    return (
      <div className="space-y-3">
        <p className="text-slate-300">
          Choose the pages with the {what}.{' '}
          {suggested.length
            ? `${suggested.length === 1 ? `Page ${suggested[0]} looks` : `Pages ${suggested[0]} to ${suggested[suggested.length - 1]} look`} like it and ${suggested.length === 1 ? 'is' : 'are'} selected.`
            : pages.length === 1 ? 'Its one page doesn’t look like one.' : `None of the ${pages.length} pages looks like one.`}
        </p>
        {reason && <p className="rounded-md bg-amber-500/10 p-3 text-amber-300">{reason}</p>}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
          {scores.map((s) => {
            const on = picked.includes(s.page)
            return (
              <button
                key={s.page}
                type="button"
                aria-pressed={on}
                aria-label={`Page ${s.page}${s.scanned ? ', scanned' : ''}`}
                title={s.preview}
                onClick={() => toggle(s.page)}
                className={`rounded-md border p-1.5 text-left ${on ? 'border-blue-400 bg-blue-500/15' : 'border-slate-700 hover:border-slate-500'}`}
              >
                <Thumbnail doc={doc} page={s.page} />
                <span className="mt-1 flex items-center gap-1 text-[10px] text-slate-400">
                  <span className="font-semibold text-slate-200">{s.page}</span>
                  {suggested.includes(s.page) && <span className="rounded bg-emerald-500/15 px-1 text-emerald-300">suggested</span>}
                  {s.scanned && <span className="rounded bg-amber-500/15 px-1 text-amber-300">scanned</span>}
                </span>
              </button>
            )
          })}
        </div>
        {scannedPicks.length > 0 && (
          <p className="rounded-md bg-red-500/10 p-3 text-red-300">
            Page {scannedPicks.join(', ')}: a scanned image with no text to read. Unselect it, or use /convert-rent-roll in Claude Code, which can read the page itself.
          </p>
        )}
        <div className="flex justify-end">
          <button type="button" className={PRIMARY} disabled={!picked.length || scannedPicks.length > 0} onClick={() => setChecking(true)}>
            Read {picked.length || 'the'} page{picked.length === 1 ? '' : 's'}
          </button>
        </div>
      </div>
    )
  }

  const open = refusal ? [] : unresolved(table, edits)
  const flagged = refusal ? [] : table.rows.filter((r) => r.issues.length)
  const gridRow = new Map(settledRows(table, edits).map((r, i) => [r.id, i + 1]))
  const rotated = pages.filter((p) => picked.includes(p.page) && p.rotated).map((p) => p.page)
  const decide = (id: string, d: RowDecision | '') =>
    setEdits((e) => {
      const { [id]: _, ...decisions } = e.decisions
      return { ...e, decisions: d ? { ...decisions, [id]: d } : decisions }
    })
  const change = (id: string, column: number, value: string, original: string) =>
    setEdits((e) => {
      const { [column]: _, ...row } = e.cells[id] ?? {}
      return { ...e, cells: { ...e.cells, [id]: value === original ? row : { ...row, [column]: value } } }
    })

  return (
    <div className="space-y-3">
      <p className="text-slate-300">
        {refusal ? 'Read from' : 'Check the table read from'} page{picked.length === 1 ? '' : 's'} {picked.join(', ')}
        {refusal ? '.' : ' against the PDF. Click a cell to correct it. '}
        {refusal ? '' : flagged.length === 0 ? 'Every row read cleanly.' : `${flagged.length} row${flagged.length === 1 ? ' needs' : 's need'} a look; ${open.length} still to settle.`}
      </p>
      {refusal && <p className="rounded-md bg-red-500/10 p-3 text-red-300">{refusal} Go back and choose other pages; if the column names were misread, correct them below.</p>}
      {rotated.length > 0 && <p className="rounded-md bg-amber-500/10 p-3 text-amber-300">Sideways text on page {rotated.join(', ')} was left out.</p>}
      <div className="max-h-[50vh] overflow-auto rounded-lg border border-slate-700">
        <table className="w-full whitespace-nowrap text-[11px]">
          <thead className="sticky top-0 z-10 bg-slate-900 text-[10px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-1.5 py-1 text-left font-normal">Row</th>
              <th className="px-1.5 py-1 text-left font-normal">Page</th>
              <th className="px-1.5 py-1 text-left font-normal" colSpan={table.columns}>
                As read
              </th>
            </tr>
          </thead>
          <tbody>
            {table.rows.map((r) => {
              const decision = edits.decisions[r.id]
              const pending = open.includes(r)
              const gone = decision === 'exclude' || decision === 'above' || decision === 'below'
              return (
                <RowLines key={r.id}>
                  <tr className={`border-t border-slate-800 ${flagged.includes(r) ? (pending ? 'bg-red-500/10' : 'bg-amber-500/10') : ''} ${r.role === 'header' ? 'font-semibold text-slate-100' : r.role === 'data' ? '' : 'text-slate-400'}`}>
                    <td className="px-1.5 text-slate-500">{gridRow.get(r.id) ?? '–'}</td>
                    <td className="px-1.5 text-slate-500">{r.page}</td>
                    {r.cells.map((c, k) => {
                      const mine = edits.cells[r.id]?.[k]
                      return (
                        <td key={k} className="p-0">
                          <input
                            aria-label={`Page ${r.page} line ${r.line} column ${k + 1}`}
                            value={mine ?? c}
                            title={mine !== undefined ? `The PDF says “${c}”` : c}
                            disabled={gone}
                            style={{ width: `${Math.min(36, Math.max(4, (mine ?? c).length * 1.15 + 2))}ch` }}
                            onChange={(e) => change(r.id, k, e.target.value, c)}
                            className={`bg-transparent px-1 py-0.5 outline-none focus:bg-slate-800 ${mine !== undefined ? 'bg-slate-500/20 text-sky-200' : ''} ${gone ? 'line-through opacity-50' : ''}`}
                          />
                        </td>
                      )
                    })}
                  </tr>
                  {flagged.includes(r) && (
                    <tr className={pending ? 'bg-red-500/10' : 'bg-amber-500/10'}>
                      <td />
                      <td />
                      <td colSpan={table.columns} className="px-1.5 pb-1.5">
                        <div className="flex max-w-3xl flex-wrap items-center gap-2 whitespace-normal">
                          <select
                            aria-label={`What to do with page ${r.page} line ${r.line}`}
                            value={decision ?? ''}
                            onChange={(e) => decide(r.id, e.target.value as RowDecision | '')}
                            className={`rounded border bg-slate-900 px-1 py-0.5 text-slate-200 ${pending ? 'border-red-400' : 'border-slate-600'}`}
                          >
                            <option value="">{Object.keys(edits.cells[r.id] ?? {}).length ? 'Corrected by you' : 'Choose…'}</option>
                            {DECISIONS.map((d) => (
                              <option key={d.value} value={d.value}>
                                {d.label}
                              </option>
                            ))}
                          </select>
                          <span className={`min-w-0 flex-1 ${pending ? 'text-red-300' : 'text-amber-300'}`}>{r.issues.join(' ')}</span>
                        </div>
                      </td>
                    </tr>
                  )}
                </RowLines>
              )
            })}
          </tbody>
        </table>
      </div>
      {table.dropped.length > 0 && (
        <details className="rounded-md border border-slate-700 p-2 text-slate-400">
          <summary className="cursor-pointer">
            {table.dropped.length} line{table.dropped.length === 1 ? '' : 's'} left out (repeated headers, footers, text outside the table)
          </summary>
          <ul className="mt-1.5 max-h-40 space-y-0.5 overflow-auto text-[11px]">
            {table.dropped.map((d) => (
              <li key={`${d.page}-${d.line}`}>
                <span className="text-slate-500">
                  Page {d.page}, {d.reason}:
                </span>{' '}
                {d.text}
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="flex justify-between">
        <button type="button" className={BUTTON} onClick={() => setChecking(false)}>
          ← Back to pages
        </button>
        <button type="button" className={PRIMARY} disabled={refusal !== null || open.length > 0} onClick={() => onGrid(tableGrid(table, edits))}>
          {refusal ? `No ${what} here` : open.length ? `Settle ${open.length} row${open.length === 1 ? '' : 's'} first` : 'Use this table'}
        </button>
      </div>
    </div>
  )
}

const RowLines = ({ children }: { children: React.ReactNode }) => <>{children}</>

/** Drawn only once scrolled near, since a memorandum can run to a hundred pages. */
function Thumbnail({ doc, page }: { doc: PdfDocument; page: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = canvas.current
    if (!el) return
    let cancel = () => {}
    const seen = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return
        seen.disconnect()
        cancel = drawPage(doc, page, el, THUMB_WIDTH)
      },
      { rootMargin: '200px' },
    )
    seen.observe(el)
    return () => {
      seen.disconnect()
      cancel()
    }
  }, [doc, page])
  return <canvas ref={canvas} className="aspect-[4/5] w-full rounded-sm bg-white object-contain" />
}
