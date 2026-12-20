import type { ReactNode } from 'react'
import { fmt } from '../../lib/format'
import {
  commercialCSV,
  commercialMismatches,
  LEASE_TYPE_CHOICES,
  RENT_UNITS,
  TERM_HINTS,
  TERM_LABELS,
  type CommercialConversion,
  type CommercialField,
  type CommercialLease,
  type CommercialOptions,
  type FillTerm,
  type LeaseTerm,
  type RentBasis,
  type RentUnit,
} from '../../lib/rentRollCommercial'
import { downloadFile } from '../ui/download'

const INPUT = 'w-full rounded border border-slate-600 bg-slate-900 px-1.5 py-1 text-xs text-slate-200'
const FILLS: FillTerm[] = ['escalation', 'leaseType', 'recovery']
const TERMS: LeaseTerm[] = ['start', 'end', 'escalation', 'leaseType', 'recovery']

/** A term as the analyst would type it, so the box reads back what was understood. */
function shown(l: CommercialLease, term: LeaseTerm): string {
  if (term !== 'escalation') return l[term] ?? ''
  if (!l.escalation) return ''
  const [type, value] = l.escalation
  if (type === 'fixed % per year') return `${Math.round(Number(value) * 1e4) / 100}%`
  return type === 'fixed $/SF per year' ? `$${value}` : type === 'steps' ? 'steps' : 'none'
}

/**
 * The mapping step for a commercial rent roll: the columns, what the rent is
 * per and whether it is starting or current rent, the lease terms the file
 * leaves out (per lease or for every blank), and the totals check.
 */
export default function CommercialMapping({
  fileName,
  conversion: c,
  options,
  setOptions,
  mismatchOK,
  setMismatchOK,
}: {
  fileName: string
  conversion: CommercialConversion
  options: CommercialOptions
  setOptions: (update: (o: CommercialOptions) => CommercialOptions) => void
  mismatchOK: boolean
  setMismatchOK: (ok: boolean) => void
}) {
  const mismatches = commercialMismatches(c)
  const setMapping = (key: CommercialField, column: number | null) => setOptions((o) => ({ ...o, mapping: { ...o.mapping, [key]: column } }))
  const setFill = (term: FillTerm, value: string) => setOptions((o) => ({ ...o, fill: { ...o.fill, [term]: value || undefined } }))
  const setTerm = (row: number, term: LeaseTerm, value: string) => setOptions((o) => ({ ...o, terms: { ...o.terms, [row]: { ...o.terms?.[row], [term]: value || undefined } } }))
  const blanks = (t: FillTerm) => c.leases.filter((l) => l[t] === null || l.sources[t] === 'user').length

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded bg-blue-500/15 px-2 py-0.5 font-semibold text-blue-300">Commercial rent roll</span>
        <span className="text-slate-400">header on row {c.headerRow}</span>
        {c.asOf && <span className="text-slate-400">· as of {fmt.date(c.asOf)}</span>}
      </div>
      <label className="block max-w-sm">
        <span className="mb-0.5 block text-[10px] uppercase tracking-wide text-slate-500">Property name</span>
        <input className={INPUT} value={options.name ?? c.name} placeholder="Property name" onChange={(e) => setOptions((o) => ({ ...o, name: e.target.value }))} />
      </label>

      <Notes title={`${c.blockers.length} to fix before loading`} items={c.blockers} tone="error" />

      <Section title="Rent" hint="The engine takes each lease's starting rent per SF per year and escalates it from the start date.">
        <div className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
          <label className="flex items-center gap-2">
            <span className="w-28 shrink-0 text-slate-300">Rent is in</span>
            <select className={`${INPUT} ${c.rentUnit ? '' : 'border-red-400'}`} value={c.rentUnit ?? ''} onChange={(e) => setOptions((o) => ({ ...o, rentUnit: e.target.value as RentUnit }))}>
              {!c.rentUnit && <option value="">Choose…</option>}
              {RENT_UNITS.map((u) => (
                <option key={u.value} value={u.value}>
                  {u.label}
                </option>
              ))}
            </select>
          </label>
          {c.monthNumbers && (
            <label className="flex items-center gap-2">
              <span className="w-28 shrink-0 text-slate-300">Month 1 is</span>
              <input
                type="month"
                className={`${INPUT} ${options.monthOne ? '' : 'border-red-400'}`}
                value={options.monthOne?.slice(0, 7) ?? ''}
                onChange={(e) => setOptions((o) => ({ ...o, monthOne: e.target.value ? `${e.target.value}-01` : undefined }))}
              />
            </label>
          )}
          {c.rentBasisMatters && (
            <label className="flex items-center gap-2">
              <span className="w-28 shrink-0 text-slate-300">Rents are</span>
              <select className={`${INPUT} ${c.rentBasis ? '' : 'border-red-400'}`} value={c.rentBasis ?? ''} onChange={(e) => setOptions((o) => ({ ...o, rentBasis: e.target.value as RentBasis }))}>
                {!c.rentBasis && <option value="">Choose…</option>}
                <option value="starting">what each lease started at</option>
                <option value="current">what each lease paid at the rent roll’s date</option>
              </select>
            </label>
          )}
          {c.rentBasisMatters && c.rentBasis === 'current' && (!c.asOf || options.asOf) && (
            <label className="flex items-center gap-2">
              <span className="w-28 shrink-0 text-slate-300">Rent roll date</span>
              <input
                type="date"
                title="The file gives no date. Blank: rents are taken as of today."
                className={INPUT}
                value={options.asOf ?? ''}
                onChange={(e) => setOptions((o) => ({ ...o, asOf: e.target.value || undefined }))}
              />
            </label>
          )}
        </div>
      </Section>

      {c.leases.length > 0 && (
        <Section title="Lease terms" hint="Fill in what the file leaves out. Boxes in blue are yours, not the file's; type in any box to change one lease.">
          <div className="mb-3 grid gap-3 rounded border border-slate-700 p-2 sm:grid-cols-3">
            {FILLS.map((t) => (
              <label key={t} className="block">
                <span className="mb-0.5 block text-[10px] text-slate-400">
                  {TERM_LABELS[t]} for all blanks ({blanks(t)})
                </span>
                {t === 'leaseType' ? (
                  <TypeSelect label={`Lease type for all blanks (${blanks(t)})`} value={options.fill?.leaseType ?? ''} blank="leave blank" onChange={(v) => setFill(t, v)} />
                ) : (
                  <input className={INPUT} value={options.fill?.[t] ?? ''} placeholder={TERM_HINTS[t]} onChange={(e) => setFill(t, e.target.value)} />
                )}
              </label>
            ))}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full tabular-nums text-[11px]">
              <thead className="text-[10px] uppercase tracking-wide text-slate-500">
                <tr>
                  {['Tenant', 'Suite', 'SF', 'Start $/SF/yr', ...TERMS.map((t) => TERM_LABELS[t])].map((h) => (
                    <th key={h} className="px-1 py-1 text-left font-normal">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {c.leases.map((l) => (
                  <tr key={l.row} className="border-t border-slate-800">
                    <td className="max-w-40 truncate px-1 py-0.5" title={`Row ${l.row}: ${l.tenant}`}>
                      {l.tenant || '—'}
                    </td>
                    <td className="px-1 py-0.5">{l.suite || '—'}</td>
                    <td className="px-1 py-0.5">{fmt.int(l.sf)}</td>
                    <td className="px-1 py-0.5">{l.rentPSF === null ? '—' : fmt.usdCents(l.rentPSF)}</td>
                    {TERMS.map((t) => {
                      const typed = options.terms?.[l.row]?.[t]
                      const missing = l[t] === null
                      const tone = missing ? 'border-red-400' : l.sources[t] === 'user' ? 'border-sky-500 text-sky-200' : l.sources[t] === 'inferred' ? 'border-amber-500/60' : ''
                      const title = l.raw[t] ? `The file says “${l.raw[t]}”` : 'Not in the file'
                      return (
                        <td key={t} className="min-w-24 px-0.5 py-0.5" title={title}>
                          {t === 'leaseType' ? (
                            <TypeSelect label={`Lease type for ${l.tenant}`} value={typed ?? shown(l, t)} tone={tone} blank={l.raw[t] ? `“${l.raw[t]}”?` : 'Choose…'} onChange={(v) => setTerm(l.row, t, v)} />
                          ) : (
                            <input
                              aria-label={`${TERM_LABELS[t]} for ${l.tenant}`}
                              className={`${INPUT} py-0.5 ${tone}`}
                              value={typed ?? shown(l, t)}
                              placeholder={l.raw[t] ? `“${l.raw[t]}”?` : TERM_HINTS[t]}
                              onChange={(e) => setTerm(l.row, t, e.target.value)}
                            />
                          )}
                        </td>
                      )
                    })}
                  </tr>
                ))}
                {c.vacancies.map((v) => (
                  <tr key={v.row} className="border-t border-slate-800 text-slate-400">
                    <td className="px-1 py-0.5">Vacant</td>
                    <td className="px-1 py-0.5">{v.suite}</td>
                    <td className="px-1 py-0.5">{fmt.int(v.sf)}</td>
                    <td className="px-1 py-0.5">{v.asking ? `${fmt.usdCents(v.asking)} asking` : 'market'}</td>
                    <td colSpan={5} className="px-1 py-0.5">
                      {v.leaseUp !== undefined ? `${v.leaseUp} months to lease` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}

      {c.totals.length > 0 && (
        <Section title="Totals check" hint="The rent roll as read against the file's own totals.">
          <table className="w-full tabular-nums">
            <tbody>
              {c.totals.map((t) => {
                const f = (n: number) => (t.kind === 'sf' ? fmt.sf(n) : fmt.usd(n))
                return (
                  <tr key={t.label} className="border-t border-slate-800 first:border-0">
                    <td className="py-1 text-slate-300">{t.label}</td>
                    <td className="py-1 text-right">{f(t.converted)}</td>
                    <td className="py-1 text-right text-slate-400">{t.file === null ? '—' : f(t.file)}</td>
                    <td className="py-1 pl-3">
                      {t.match === null ? (
                        <span className="text-slate-500">not in file</span>
                      ) : t.match ? (
                        <span className="font-semibold text-emerald-300">✓ match</span>
                      ) : (
                        <span className="font-semibold text-red-300">✗ mismatch</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {mismatches.length > 0 && (
            <label className="mt-2 flex items-start gap-2 rounded-md bg-red-500/10 p-2 text-red-200">
              <input type="checkbox" checked={mismatchOK} onChange={(e) => setMismatchOK(e.target.checked)} className="mt-0.5" />
              <span>
                {mismatches.length} total{mismatches.length === 1 ? '' : 's'} don’t match the file. Load anyway: I’ve checked the mismatch.
              </span>
            </label>
          )}
        </Section>
      )}

      <Section title="Column mapping" hint="Change any column the converter picked. Required fields must be mapped.">
        <div className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
          {c.fields.map((f) => (
            <label key={f.key} className="flex items-center gap-2">
              <span className="w-40 shrink-0 text-slate-300">
                {f.label}
                {f.required && <span className="text-red-300"> *</span>}
              </span>
              <select className={INPUT} value={f.column ?? ''} onChange={(e) => setMapping(f.key, e.target.value === '' ? null : Number(e.target.value))}>
                <option value="">— not in file —</option>
                {/* A model's sheet can run to a thousand unnamed columns. */}
                {c.columns.map((label, i) =>
                  label || c.columns.length <= 60 ? (
                    <option key={i} value={i}>
                      {i + 1} · {label || '(no header)'}
                    </option>
                  ) : null,
                )}
              </select>
            </label>
          ))}
        </div>
      </Section>

      <Notes title={`${c.flags.length} inferred or worth checking`} items={c.flags} tone="warning" />

      <div className="flex justify-end border-t border-slate-800 pt-3">
        <button
          type="button"
          className="text-slate-400 underline hover:text-slate-200 disabled:no-underline disabled:opacity-40"
          disabled={!!c.blockers.length}
          onClick={() => downloadFile(`${fileName.replace(/\.[^.]+$/, '')}-rent-roll.csv`, commercialCSV(c), 'text/csv;charset=utf-8')}
        >
          Download clean CSV
        </button>
      </div>
    </div>
  )
}

function TypeSelect({ label, value, blank, tone = '', onChange }: { label: string; value: string; blank: string; tone?: string; onChange: (v: string) => void }) {
  return (
    <select aria-label={label} className={`${INPUT} ${tone}`} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{blank}</option>
      {LEASE_TYPE_CHOICES.map((t) => (
        <option key={t} value={t}>
          {t}
        </option>
      ))}
    </select>
  )
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-slate-700 bg-slate-900/40 p-3">
      <h3 className="font-semibold text-slate-200">{title}</h3>
      {hint && <p className="mb-2 text-[11px] text-slate-500">{hint}</p>}
      {children}
    </section>
  )
}

function Notes({ title, items, tone }: { title: string; items: string[]; tone: 'error' | 'warning' }) {
  if (!items.length) return null
  const color = tone === 'error' ? 'bg-red-500/10 text-red-300' : 'bg-amber-500/10 text-amber-300'
  return (
    <div className={`rounded-md p-3 ${color}`}>
      <h3 className="mb-1.5 font-semibold">{title}</h3>
      <ul className="list-disc space-y-1 pl-4">
        {items.map((m, i) => (
          <li key={i} className="leading-snug">
            {m}
          </li>
        ))}
      </ul>
    </div>
  )
}
