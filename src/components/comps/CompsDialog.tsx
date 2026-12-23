import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export const BUTTON = 'rounded border border-slate-600 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800'
export const PRIMARY = 'rounded bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40'

/** Told once when the browser wouldn't store the comps. */
export function warnIfUnsaved(saved: boolean) {
  if (!saved) window.alert('This browser would not save your comps (storage is blocked or full). They last until you reload the page; export them to keep them.')
}

/** The frame of the three "your comps" dialogs. Escape closes it, and only it. */
export default function CompsDialog({ title, note, onClose, footer, children }: { title: string; note: string; onClose: () => void; footer: ReactNode; children: ReactNode }) {
  const box = useRef<HTMLElement>(null)
  useEffect(() => box.current?.focus(), [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  return createPortal(
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/70 p-4">
      <section
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl outline-none"
      >
        <header className="border-b border-slate-700 p-4">
          <h2 className="text-base font-semibold">{title}</h2>
          <p className="mt-1 text-[11px] text-slate-400">{note}</p>
        </header>
        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">{children}</div>
        <footer className="flex justify-end gap-2 border-t border-slate-700 p-3">{footer}</footer>
      </section>
    </div>,
    document.body,
  )
}
