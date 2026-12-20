import { fmt } from '../../lib/format'
import { monthOf } from '../../lib/underwriting/repositioning'
import type { RepositioningComparison } from '../../lib/underwriting/repositioningComparison'
import PlanCard from './PlanCard'

const heading = 'mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500'
const head = 'pb-1.5 pl-2 text-right font-medium'
const cell = 'whitespace-nowrap py-1.5 pl-2 text-right'

/** The office, retail and industrial plan: As-is vs Value-add, the renewal share cases and the leases on the suites in it. */
export default function RepositioningCard({ comparison: c }: { comparison: RepositioningComparison }) {
  if (c.status === 'unavailable') return <PlanCard comparison={c} />
  const { leases } = c.plan

  return (
    <PlanCard comparison={c}>
      <h4 className={heading}>If renewing tenants pay less of the premium</h4>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-xs tabular-nums">
          <thead className="text-[10px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="pb-1.5 text-left font-medium">Renewals pay</th>
              <th className={head}>Levered IRR</th>
              <th className={head}>NPV change</th>
              <th className={head}>Value created</th>
            </tr>
          </thead>
          <tbody>
            {c.renewalShares.map((x) => (
              <tr key={x.share} className={`border-t border-slate-700/70 ${x.current ? 'font-semibold text-slate-100' : 'text-slate-300'}`}>
                <th scope="row" className="py-1.5 text-left font-[inherit]">
                  {x.label}
                  {x.current && <span className="font-normal text-slate-500"> (this run)</span>}
                </th>
                <td className={cell}>
                  {x.leveredIRR.display} <span className="text-[11px] font-normal text-slate-400">{x.leveredIRRChange.display}</span>
                </td>
                <td className={cell}>{x.npvChange.display}</td>
                <td className={cell}>{x.valueCreated.display}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h4 className={`mt-5 ${heading}`}>Leases on the suites in the plan</h4>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-xs tabular-nums">
          <thead className="text-[10px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="pb-1.5 text-left font-medium">Suite</th>
              <th className={head}>Starts</th>
              <th className={head}>Premium</th>
              <th className={head}>Starting rent</th>
            </tr>
          </thead>
          <tbody>
            {leases.map((l) => (
              <tr key={`${l.key}-${l.order}`} className="border-t border-slate-700/70 text-slate-300">
                <td className="py-1.5">{l.suite}</td>
                <td className={cell}>
                  Month {monthOf(l.start)}
                  {l.heldMonths > 0 && <span className="text-slate-500"> (held {l.heldMonths} mo)</span>}
                </td>
                <td className={`${cell} ${l.renovated ? '' : 'text-amber-300'}`}>{l.renovated ? 'Yes' : 'No'}</td>
                <td className={cell}>{fmt.usdCents(l.rentPerSF)}/SF</td>
              </tr>
            ))}
            {leases.length === 0 && (
              <tr>
                <td colSpan={4} className="py-1.5 text-slate-500">
                  No new leases on these suites within the hold.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[10px] leading-snug text-slate-500">
        Work complete: {c.completion}. Start months and rents blend renewal and new-tenant terms by renewal probability.
      </p>
    </PlanCard>
  )
}
