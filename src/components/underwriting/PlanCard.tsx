import type { ReactNode } from 'react'
import type { ValueAddRow } from '../../lib/underwriting/valueAdd'
import { Card } from '../ui/Card'

type Comparison = { status: 'ok'; rows: ValueAddRow[]; warnings: string[]; notes: string[] } | { status: 'unavailable'; reason: string }

/** As-is vs Value-add at the same price, with a plan's own tables beside it (`children`); renders the comparison only, no math. */
export default function PlanCard({ comparison: c, children }: { comparison: Comparison; children?: ReactNode }) {
  if (c.status === 'unavailable') {
    return (
      <Card title="Value-add plan">
        <p className="text-xs text-amber-300">{c.reason}</p>
      </Card>
    )
  }

  return (
    <Card title="Value-add plan" aside={<span className="text-[10px] text-slate-400">Same price as as-is</span>}>
      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <table className="w-full border-collapse text-xs tabular-nums">
          <thead className="text-[10px] uppercase tracking-wide text-slate-500">
            <tr>
              <th />
              <th className="pb-1.5 text-right font-medium">As-is</th>
              <th className="pb-1.5 text-right font-medium">Value-add</th>
              <th className="pb-1.5 text-right font-medium">Change</th>
            </tr>
          </thead>
          <tbody>
            {c.rows.map((row) => (
              <tr key={row.key} className={`border-t border-slate-700/70 ${row.key === 'valueCreated' ? 'font-semibold text-slate-100' : 'text-slate-300'}`}>
                <th scope="row" className="py-1.5 pr-3 text-left font-normal">
                  {row.label}
                </th>
                <td className="py-1.5 pl-2 text-right text-slate-400">{row.asIs.display}</td>
                <td className="py-1.5 pl-2 text-right font-semibold">{row.valueAdd.display}</td>
                <td className="whitespace-nowrap py-1.5 pl-2 text-right text-[11px] text-slate-400">{row.change?.display ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="min-w-0">{children}</div>
      </div>

      {(c.warnings.length > 0 || c.notes.length > 0) && (
        <div className="mt-3 space-y-1 border-t border-slate-700 pt-3 text-[10px] leading-snug">
          {c.warnings.map((w) => (
            <p key={w} className="text-amber-300">
              {w}
            </p>
          ))}
          {c.notes.map((n) => (
            <p key={n} className="text-slate-500">
              {n}
            </p>
          ))}
        </div>
      )}
    </Card>
  )
}
