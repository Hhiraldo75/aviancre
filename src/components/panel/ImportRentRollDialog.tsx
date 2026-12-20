import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { AssetType, BuildingClass, SubmarketId } from '../../types'
import { SUBMARKETS } from '../../data/submarkets'
import { fmt } from '../../lib/format'
import { conversionGrid, convertRentRoll, detectLayout, pickSheet, readyToLoad, type ConvertOptions } from '../../lib/rentRollConvert'
import { isPdf } from '../../lib/pdf/read'
import { commercialGrid, commercialReady, convertCommercial, type CommercialOptions } from '../../lib/rentRollCommercial'
import { readRentRollSheets, RENT_ROLL_EXTENSIONS, type Sheet } from '../../lib/rentRollFile'
import { BUILDING_CLASSES, IMPORT_ASSET_TYPES, parseRentRoll, type Cell, type DealDetails, type ImportIssue } from '../../lib/rentRollImport'
import { todayISO } from '../../lib/metrics'
import { useAppStore } from '../../store/useAppStore'
import CommercialMapping from './CommercialMapping'
import RentRollMapping from './RentRollMapping'

const PdfImport = lazy(() => import('../pdf/PdfImport'))

type FileState = { status: 'reading' } | { status: 'pdf' } | { status: 'unreadable'; message: string } | { status: 'read'; grid: Cell[][] }

/**
 * "Import rent roll": reads a CSV or .xlsx in the browser, shows every problem
 * with its row number, and loads the deal only when there are no errors.
 * A file in another layout (Yardi, a plain table of units) goes through the
 * mapping step first and is validated as the converted unit rent roll.
 * Nothing is uploaded; the store keeps the deal in local storage.
 */
export default function ImportRentRollDialog({ file, onClose }: { file: File; onClose: () => void }) {
  const asOf = useAppStore((s) => s.asOf)
  const importDeal = useAppStore((s) => s.importDeal)
  const [state, setState] = useState<FileState>({ status: 'reading' })
  const [details, setDetails] = useState<DealDetails>({})
  const presets = useAppStore((s) => s.rentRollPresets)
  const [options, setOptions] = useState<ConvertOptions>({})
  const [leaseOptions, setLeaseOptions] = useState<CommercialOptions>({})
  const [pdf, setPdf] = useState<Uint8Array | null>(null)
  const [sheets, setSheets] = useState<Sheet[]>([])
  const [sheetAt, setSheetAt] = useState(0)
  const [mapped, setMapped] = useState(false)
  const [mismatchOK, setMismatchOK] = useState(false)

  useEffect(() => {
    let live = true
    file
      .arrayBuffer()
      .then(async (buf) => {
        const bytes = new Uint8Array(buf)
        if (!isPdf(file.name)) {
          const found = await readRentRollSheets(file.name, bytes)
          if (!live) return
          const at = pickSheet(found)
          setSheets(found)
          setSheetAt(at)
          setState({ status: 'read', grid: found[at].grid })
        } else if (live) {
          setPdf(bytes)
          setState({ status: 'pdf' })
        }
      })
      .catch((err) => live && setState({ status: 'unreadable', message: err instanceof Error ? err.message : 'Could not read the file' }))
    return () => {
      live = false
    }
  }, [file])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const layout = state.status === 'read' ? detectLayout(state.grid) : null
  const units = layout === 'yardi-lease-charges' || layout === 'generic'
  const convertible = units || layout === 'commercial'
  const conversion = useMemo(
    () => (state.status === 'read' && units ? convertRentRoll(state.grid, { ...options, presets, today: todayISO() }) : null),
    [state, units, options, presets],
  )
  const leases = useMemo(
    () => (state.status === 'read' && layout === 'commercial' ? convertCommercial(state.grid, { ...leaseOptions, today: todayISO() }) : null),
    [state, layout, leaseOptions],
  )
  const mapping = convertible && !mapped
  const ready = conversion ? readyToLoad(conversion, mismatchOK) : leases ? commercialReady(leases, mismatchOK) : false
  const grid = useMemo(() => {
    if (state.status !== 'read') return null
    if (conversion) return mapped && !conversion.blockers.length ? conversionGrid(conversion) : null
    if (leases) return mapped && !leases.blockers.length ? commercialGrid(leases) : null
    return state.grid
  }, [state, conversion, leases, mapped])
  // Another table from the PDF, or another sheet, has other rows, so choices made by row number no longer apply.
  const takeGrid = useCallback((next: Cell[][]) => {
    setOptions({})
    setLeaseOptions({})
    setMapped(false)
    setMismatchOK(false)
    setState({ status: 'read', grid: next })
  }, [])
  const result = useMemo(
    () => (grid ? parseRentRoll(grid, { fileName: file.name, asOf, details, importedAt: todayISO() }) : null),
    [grid, file.name, asOf, details],
  )
  const errors = result?.issues.filter((i) => i.severity === 'error') ?? []
  const warnings = result?.issues.filter((i) => i.severity === 'warning') ?? []
  const fileDetails = result?.fileDetails ?? {}

  const load = () => {
    if (!result?.property) return
    const saved = importDeal(result.property)
    if (!saved) window.alert('This browser would not save the deal (storage is blocked or full). It is loaded until you reload the page.')
    onClose()
  }

  const select = 'w-full rounded border border-slate-600 bg-slate-900 px-1.5 py-1 text-xs text-slate-200'

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/70 p-4" onClick={onClose}>
      <section
        role="dialog"
        aria-label="Import rent roll"
        onClick={(e) => e.stopPropagation()}
        className={`flex max-h-full w-full ${mapping || state.status === 'pdf' ? 'max-w-5xl' : 'max-w-lg'} flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl`}
      >
        <header className="border-b border-slate-700 p-4">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Import rent roll{convertible ? (mapping ? ' · 1. Map columns' : ' · 2. Validate') : ''}
          </div>
          <h2 className="truncate text-base font-semibold">{(mapping ? (conversion ?? leases)?.name : result?.summary.name) || file.name}</h2>
          <p className="mt-1 text-[11px] text-slate-400">
            {file.name} · read in this browser only; nothing is uploaded. The deal is saved in this browser until you remove it.
          </p>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
          {state.status === 'reading' && <p className="text-slate-400">Reading…</p>}
          {state.status === 'unreadable' && <p className="rounded-md bg-red-500/10 p-3 text-red-300">{state.message}</p>}

          {pdf && (
            <div className={state.status === 'pdf' ? '' : 'hidden'}>
              <Suspense fallback={<p className="text-slate-400">Reading the PDF…</p>}>
                <PdfImport bytes={pdf} kind="rent-roll" onGrid={takeGrid} />
              </Suspense>
            </div>
          )}

          {sheets.length > 1 && (mapping || !convertible) && (
            <label className="flex items-center gap-2">
              <span className="text-slate-400">Sheet</span>
              <select
                className="rounded border border-slate-600 bg-slate-900 px-1.5 py-1 text-slate-200"
                value={sheetAt}
                onChange={(e) => {
                  setSheetAt(Number(e.target.value))
                  takeGrid(sheets[Number(e.target.value)].grid)
                }}
              >
                {sheets.map((s, i) => (
                  <option key={s.name} value={i}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {mapping && leases && (
            <CommercialMapping
              fileName={file.name}
              conversion={leases}
              options={leaseOptions}
              setOptions={(update) => {
                setLeaseOptions(update)
                setMismatchOK(false)
              }}
              mismatchOK={mismatchOK}
              setMismatchOK={setMismatchOK}
            />
          )}

          {mapping && conversion && (
            <RentRollMapping
              fileName={file.name}
              conversion={conversion}
              options={options}
              setOptions={(update) => {
                setOptions(update)
                setMismatchOK(false)
              }}
              mismatchOK={mismatchOK}
              setMismatchOK={setMismatchOK}
            />
          )}

          {layout === 'unknown' && (
            <p className="rounded-md bg-amber-500/10 p-3 text-amber-300">
              Not a layout the converter knows (no header row naming Unit, SF, rent… in the first 30 rows). Below, the problems reading it as an
              AVIANCRE rent roll. For other layouts, convert the file with /convert-rent-roll in Claude Code.
            </p>
          )}

          {result && (
            <>
              <div className="grid grid-cols-3 gap-3 rounded-lg border border-slate-700 bg-slate-900/40 p-3">
                {result.summary.kind === 'multifamily' ? (
                  <>
                    <Count label="Units" value={`${fmt.int(result.summary.units)} · ${fmt.int(result.summary.occupiedUnits)} occupied`} />
                    <Count label="Floor plans" value={fmt.int(result.summary.floorPlans)} />
                  </>
                ) : (
                  <>
                    <Count label="Leases" value={`${result.summary.leases} · ${fmt.sf(result.summary.leasedSF)}`} />
                    <Count label="Vacant suites" value={`${result.summary.vacancies} · ${fmt.sf(result.summary.vacantSF)}`} />
                  </>
                )}
                <Count label="Rentable" value={result.summary.rentableSF ? fmt.sf(result.summary.rentableSF) : '—'} />
              </div>

              {(!fileDetails.assetType || !fileDetails.buildingClass || !fileDetails.submarket) && (
                <div>
                  <p className="mb-2 text-slate-300">The file doesn’t say what sets the market defaults. Choose:</p>
                  <div className="grid grid-cols-3 gap-2">
                    {!fileDetails.assetType && (
                      <Picker label="Asset type">
                        <select
                          className={select}
                          value={details.assetType ?? ''}
                          onChange={(e) => setDetails((d) => ({ ...d, assetType: (e.target.value || undefined) as AssetType | undefined }))}
                        >
                          <option value="">Choose…</option>
                          {IMPORT_ASSET_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {fmt.label(t)}
                            </option>
                          ))}
                        </select>
                      </Picker>
                    )}
                    {!fileDetails.buildingClass && (
                      <Picker label="Class">
                        <select
                          className={select}
                          value={details.buildingClass ?? ''}
                          onChange={(e) => setDetails((d) => ({ ...d, buildingClass: (e.target.value || undefined) as BuildingClass | undefined }))}
                        >
                          <option value="">Choose…</option>
                          {BUILDING_CLASSES.map((c) => (
                            <option key={c} value={c}>
                              Class {c}
                            </option>
                          ))}
                        </select>
                      </Picker>
                    )}
                    {!fileDetails.submarket && (
                      <Picker label="Submarket">
                        <select
                          className={select}
                          value={details.submarket ?? ''}
                          onChange={(e) => setDetails((d) => ({ ...d, submarket: (e.target.value || undefined) as SubmarketId | undefined }))}
                        >
                          <option value="">Choose…</option>
                          {Object.values(SUBMARKETS).map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                            </option>
                          ))}
                        </select>
                      </Picker>
                    )}
                  </div>
                </div>
              )}

              <Issues title={`${errors.length} error${errors.length === 1 ? '' : 's'}: fix the file and import again`} issues={errors} tone="error" />
              <Issues title={`${warnings.length} warning${warnings.length === 1 ? '' : 's'}`} issues={warnings} tone="warning" />
              {!errors.length && !warnings.length && <p className="text-emerald-300">No problems found.</p>}
            </>
          )}

          <p className="text-[10px] leading-snug text-slate-500">
            Yardi “Rent Roll with Lease Charges” reports, plain tables of apartment units and commercial rent rolls (one row per tenant) are converted first, from CSV, Excel or the pages of a PDF. Format: the rent roll export (title, Rentable SF, Property block, Leases and Vacant suites tables), as {RENT_ROLL_EXTENSIONS.join(' or ')}.
            Rents are annual $/SF; percentages are decimals (0.03 = 3%). Apartments: a unit rent roll (Property block, then a Units
            table, one row per unit, rents $/month). Values from the file are marked ACT; market figures and assumptions stay EST.
          </p>
        </div>

        <footer className="flex justify-end gap-2 border-t border-slate-700 p-3">
          {pdf && state.status === 'read' && (mapping || !convertible) && (
            <button type="button" onClick={() => setState({ status: 'pdf' })} className="mr-auto rounded border border-slate-600 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800">
              ← Back to the PDF
            </button>
          )}
          {convertible && !mapping && (
            <button
              type="button"
              onClick={() => setMapped(false)}
              className="mr-auto rounded border border-slate-600 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
            >
              ← Back to mapping
            </button>
          )}
          <button type="button" onClick={onClose} className="rounded border border-slate-600 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800">
            Cancel
          </button>
          {mapping && (
            <button
              type="button"
              onClick={() => setMapped(true)}
              disabled={!ready}
              className="rounded bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Continue to validation
            </button>
          )}
          {!mapping && state.status !== 'pdf' && (
            <button
              type="button"
              onClick={load}
              disabled={!result?.property}
              className="rounded bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {warnings.length && result?.property ? `Load deal with ${warnings.length} warning${warnings.length === 1 ? '' : 's'}` : 'Load deal'}
            </button>
          )}
        </footer>
      </section>
    </div>
  )
}

function Count({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wide text-slate-500">{label}</div>
      <div className="font-semibold tabular-nums">{value}</div>
    </div>
  )
}

function Picker({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-0.5 block text-[10px] uppercase tracking-wide text-slate-500">{label}</span>
      {children}
    </label>
  )
}

function Issues({ title, issues, tone }: { title: string; issues: ImportIssue[]; tone: 'error' | 'warning' }) {
  if (!issues.length) return null
  const color = tone === 'error' ? 'bg-red-500/10 text-red-300' : 'bg-amber-500/10 text-amber-300'
  return (
    <div className={`rounded-md p-3 ${color}`}>
      <h3 className="mb-1.5 font-semibold">{title}</h3>
      <ul className="space-y-1">
        {issues.map((i, n) => (
          <li key={n} className="leading-snug">
            {i.row !== undefined && <span className="font-semibold tabular-nums">Row {i.row}</span>}
            {i.row !== undefined && i.column && <span className="opacity-70"> · {i.column}</span>}
            {i.row !== undefined && ': '}
            {i.message}
          </li>
        ))}
      </ul>
    </div>
  )
}
