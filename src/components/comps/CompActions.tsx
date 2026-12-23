import { useState } from 'react'
import type { AssetType } from '../../types'
import { matchEffect, matchText, type CitySales, type ResolvedComp } from '../../lib/comps/matching'
import type { UserComp, UserCompEntry } from '../../lib/comps/userComps'
import { fmt } from '../../lib/format'
import CompForm from './CompForm'
import { BUTTON } from './CompsDialog'
import ImportComps from './ImportComps'
import MyComps from './MyComps'

type Open = { dialog: 'form'; comp?: UserComp } | { dialog: 'import' } | { dialog: 'list' } | null

/** "Add a comp", "Import CSV" and "My comps" on the sale comps card. */
export default function CompActions({ type, city, mine }: { type: AssetType; city: CitySales; mine: ResolvedComp[] }) {
  const [open, setOpen] = useState<Open>(null)
  const [notice, setNotice] = useState('')

  /** Where the saved comps went, when it isn't the list below. */
  const whereabouts = (comps: UserCompEntry[]) => {
    const other = comps.filter((c) => c.type !== type).length
    if (!other) return ''
    if (comps.length === 1) return `It’s listed under ${fmt.label(comps[0].type).toLowerCase()} properties.`
    return other === 1 ? 'One is listed under another property type.' : `${fmt.int(other)} are listed under other property types.`
  }

  return (
    <div className="mb-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setOpen({ dialog: 'form' })} className={BUTTON}>
          Add a comp
        </button>
        <button type="button" onClick={() => setOpen({ dialog: 'import' })} className={BUTTON}>
          Import CSV
        </button>
        {mine.length > 0 && (
          <button type="button" onClick={() => setOpen({ dialog: 'list' })} className={BUTTON}>
            My comps ({fmt.int(mine.length)})
          </button>
        )}
      </div>
      <p role="status" className={notice ? 'mt-2 text-[10px] leading-snug text-emerald-300' : ''}>
        {notice}
      </p>

      {open?.dialog === 'form' && (
        <CompForm
          key={open.comp?.id ?? 'new'}
          comp={open.comp}
          type={type}
          city={city}
          onClose={() => setOpen(open.comp ? { dialog: 'list' } : null)}
          onSaved={(saved, match) => {
            setNotice(['Saved.', match ? `${matchText(match)}. ${matchEffect(match, saved)}` : whereabouts([saved])].join(' '))
            setOpen(open.comp ? { dialog: 'list' } : null)
          }}
        />
      )}
      {open?.dialog === 'import' && (
        <ImportComps
          city={city}
          onClose={() => setOpen(null)}
          onAdded={(comps) => {
            setNotice(`Added ${fmt.int(comps.length)} ${comps.length === 1 ? 'comp' : 'comps'}. ${whereabouts(comps)}`)
            setOpen(null)
          }}
        />
      )}
      {open?.dialog === 'list' && <MyComps comps={mine} onEdit={(comp) => setOpen({ dialog: 'form', comp })} onClose={() => setOpen(null)} />}
    </div>
  )
}
