import type { ResolvedComp } from '../../lib/comps/matching'
import { matchText } from '../../lib/comps/matching'
import { capLabel, localToday, userCompsCSV, type UserComp } from '../../lib/comps/userComps'
import { addedRow } from '../../lib/comps/view'
import { fmt } from '../../lib/format'
import { useAppStore } from '../../store/useAppStore'
import { Chip } from '../ui/Card'
import { downloadFile } from '../ui/download'
import CompsDialog, { BUTTON, warnIfUnsaved } from './CompsDialog'
import SourceLink from './SourceLink'

function Item({ added, onEdit }: { added: ResolvedComp; onEdit: (comp: UserComp) => void }) {
  const remove = useAppStore((s) => s.deleteUserComp)
  const update = useAppStore((s) => s.updateUserComp)
  const { comp: c, match } = added
  const { note } = addedRow(added)
  const size = [c.buildingSF && `${fmt.sf(c.buildingSF)} ${c.sfBasis}`, c.units && `${fmt.int(c.units)} units`]
  return (
    <li className="border-t border-slate-700/70 pt-3 first:border-0 first:pt-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-medium">
            {c.address}
            <span className="font-normal text-slate-400">
              , {c.city} · {fmt.label(added.type)}
            </span>
          </div>
          <div className="text-slate-400">{[fmt.date(c.saleDate), fmt.usd(c.price), ...size].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="flex shrink-0 gap-2">
          <button type="button" aria-label={`Edit ${c.address}`} onClick={() => onEdit(c)} className="text-sky-300 hover:text-sky-200">
            Edit
          </button>
          <button
            type="button"
            aria-label={`Delete ${c.address}`}
            onClick={() => window.confirm(`Delete your comp at ${c.address}? This can’t be undone.`) && warnIfUnsaved(remove(c.id))}
            className="text-red-300 hover:text-red-200"
          >
            Delete
          </button>
        </div>
      </div>
      <div className="mt-1 text-slate-400">
        <SourceLink {...c.source} />, looked up {fmt.date(c.lookedUpAt)}
      </div>
      {c.cap && (
        <div className="mt-1 text-slate-400">
          {capLabel(c.cap.basis)}: {fmt.pctShort(c.cap.rate)} · Reported by <SourceLink name={c.cap.source} url={c.cap.url} />
          {added.capOut && ` · not in the cap rate median (${added.capOut.charAt(0).toLowerCase()}${added.capOut.slice(1)})`}
          {added.unconfirmed && (
            <button type="button" onClick={() => warnIfUnsaved(update({ ...c, sameDeal: true }))} className="ml-2 text-sky-300 hover:text-sky-200">
              Confirm it’s the same deal
            </button>
          )}
        </div>
      )}
      <div className="mt-1.5 leading-snug">
        {match ? (
          <span className="text-amber-300">
            {matchText(match)}. {added.priceOut === 'Likely a duplicate' ? 'Not in the medians.' : `${added.priceOut}.`}
          </span>
        ) : (
          <Chip tone={note ? 'amber' : 'slate'}>{note ?? `In the combined medians for ${fmt.label(added.type).toLowerCase()}`}</Chip>
        )}
        {match?.kind === 'city' && c.sameDeal && <span className="ml-1 text-slate-400">You confirmed it’s the same deal, though your price differs.</span>}
        {c.differentSale && <span className="ml-2 text-slate-400">You marked it as a different sale</span>}
      </div>
    </li>
  )
}

/** Every comp the analyst added, of any type: edit, delete, export. */
export default function MyComps({ comps, onEdit, onClose }: { comps: ResolvedComp[]; onEdit: (comp: UserComp) => void; onClose: () => void }) {
  return (
    <CompsDialog
      title={`My comps (${fmt.int(comps.length)})`}
      note="Saved in this browser only. Clearing its site data deletes them, so export a copy to keep."
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={() => downloadFile(`my-sale-comps-${localToday()}.csv`, userCompsCSV(comps.map((r) => r.comp)), 'text/csv')}
            disabled={!comps.length}
            className={`${BUTTON} mr-auto disabled:cursor-not-allowed disabled:opacity-40`}
          >
            Export CSV
          </button>
          <button type="button" onClick={onClose} className={BUTTON}>
            Close
          </button>
        </>
      }
    >
      {comps.length ? (
        <ul className="space-y-3">
          {[...comps].reverse().map((r) => (
            <Item key={r.comp.id} added={r} onEdit={onEdit} />
          ))}
        </ul>
      ) : (
        <p className="text-slate-400">You haven’t added any comps.</p>
      )}
    </CompsDialog>
  )
}
