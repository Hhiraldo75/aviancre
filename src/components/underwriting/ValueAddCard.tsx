import { fmt } from '../../lib/format'
import type { ValueAddComparison } from '../../lib/underwriting/valueAdd'
import PlanCard from './PlanCard'

/** The apartment plan: As-is vs Value-add, and the renovation pace by year. */
export default function ValueAddCard({ comparison: c }: { comparison: ValueAddComparison }) {
  if (c.status === 'unavailable') return <PlanCard comparison={c} />
  const pace = c.pace.filter((y) => y.units > 0)

  return (
    <PlanCard comparison={c}>
      <h4 className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Renovation pace</h4>
      <table className="w-full border-collapse text-xs tabular-nums">
        <thead className="text-[10px] uppercase tracking-wide text-slate-500">
          <tr>
            <th className="pb-1.5 text-left font-medium">Year</th>
            <th className="pb-1.5 text-right font-medium">Units</th>
            <th className="pb-1.5 text-right font-medium">Spend</th>
            <th className="pb-1.5 text-right font-medium">Cumulative</th>
          </tr>
        </thead>
        <tbody>
          {pace.map((y) => (
            <tr key={y.year} className="border-t border-slate-700/70 text-slate-300">
              <td className="py-1.5">Year {y.year}</td>
              <td className="py-1.5 text-right">{y.units}</td>
              <td className="py-1.5 text-right">{fmt.usd(y.spend)}</td>
              <td className="py-1.5 text-right">
                {y.cumulativeUnits}
                {y.cumulativeShare !== null && <span className="text-slate-500"> ({fmt.pctShort(y.cumulativeShare)})</span>}
              </td>
            </tr>
          ))}
          {pace.length === 0 && (
            <tr>
              <td colSpan={4} className="py-1.5 text-slate-500">
                No renovations within the hold.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <p className="mt-2 text-[10px] leading-snug text-slate-500">Finishes: {c.finish}</p>
    </PlanCard>
  )
}
