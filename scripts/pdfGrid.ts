/** The table on a PDF's chosen pages as a grid, for `npm run convert` and `npm run underwrite --t12`. Stops, saying why, on anything unclear. */
import { readFileSync } from 'node:fs'
import { parsePageList } from '../src/lib/pdf/read'
import { noSuggestionReason, scorePage, suggestPages } from '../src/lib/pdf/suggest'
import { NO_EDITS, rebuildTable, settledRows, tableGrid, unresolved, type PdfTableKind } from '../src/lib/pdf/table'
import { noTable } from '../src/lib/pdf/noTable'
import type { Cell } from '../src/lib/rentRollCells'
import { readPdfPages } from './pdfFile'

export interface PdfGridOptions {
  kind: PdfTableKind
  /** The page list as typed, e.g. "12-14"; undefined lists the suggestions and stops. */
  pages: string | undefined
  /** How to name the pages option in messages, e.g. "--pages". */
  flagName: string
  /** Use rows the rebuild wasn't sure of, as read. */
  acceptFlagged: boolean
  /** Print the rebuilt table, flags included, instead of stopping on them. */
  dump?: boolean
  fail: (message: string) => never
}

export async function pdfGrid(file: string, o: PdfGridOptions): Promise<Cell[][]> {
  const { fail } = o
  const what = o.kind === 't12' ? 'T-12' : 'rent roll'
  const all = await readPdfPages(new Uint8Array(readFileSync(file))).catch((err: Error) => fail(`${file}: ${err.message}`))
  const scores = all.map(scorePage)
  if (o.pages === undefined) {
    const pages = suggestPages(scores, o.kind)
    const reason = noSuggestionReason(scores, o.kind)
    const contiguous = pages.length > 1 ? `${pages[0]}-${pages[pages.length - 1]}` : String(pages[0])
    const list = pages.map((n) => `  page ${n}: ${scores[n - 1].preview}…`).join('\n')
    return fail(
      pages.length
        ? `${file} has ${all.length} pages. These look like the ${what}:\n${list}\n\nCheck them, then run again with ${o.flagName} ${contiguous}`
        : `${file}: no page looks like a ${what}.${reason ? ` ${reason}` : ''}\nIf you know the pages, pass them, e.g. ${o.flagName} 12-14.`,
    )
  }
  let pages: number[] = []
  try {
    pages = parsePageList(o.pages, all.length)
  } catch (err) {
    fail(`${o.flagName}: ${(err as Error).message}`)
  }
  const chosen = all.filter((p) => pages.includes(p.page))
  const scanned = chosen.filter((p) => p.scanned).map((p) => p.page)
  if (scanned.length) {
    fail(`${file}: page${scanned.length === 1 ? '' : 's'} ${scanned.join(', ')} ${scanned.length === 1 ? 'is a scanned image' : 'are scanned images'} with no text to read, and there is no OCR here. Use /convert-rent-roll in Claude Code, which can read the page itself.`)
  }
  if (o.kind === 't12' && chosen.every((p) => scores[p.page - 1].annualOnly)) fail(`${file}: ${noSuggestionReason(chosen.map(scorePage), 't12')}`)
  const sideways = chosen.filter((p) => p.rotated > 0).map((p) => p.page)
  if (sideways.length) console.error(`Note: sideways text on page ${sideways.join(', ')} was left out.`)

  const table = rebuildTable(chosen, o.kind, all)
  const flagged = unresolved(table, NO_EDITS)
  if (o.dump) {
    settledRows(table, NO_EDITS).forEach((r, i) => {
      const cells = [...r.cells]
      while (cells.length && !cells[cells.length - 1]) cells.pop()
      console.log(`${String(i + 1).padStart(4)} | ${cells.join(' | ')}   [page ${r.page}, line ${r.line}]${r.issues.length ? `  CHECK: ${r.issues.join(' ')}` : ''}`)
    })
    for (const d of table.dropped) console.log(`left out (${d.reason}), page ${d.page}, line ${d.line}: ${d.text}`)
    process.exit(0)
  }
  const other = table.dropped.filter((d) => d.reason !== 'repeated header' && d.reason !== 'page number')
  console.error(`\nPages ${pages.join(', ')}: ${table.rows.filter((r) => r.role === 'data').length} rows, ${table.columns} columns${table.dropped.length ? `; ${table.dropped.length} lines left out` : ''}`)
  for (const d of other.slice(0, 12)) console.error(`  left out (${d.reason}), page ${d.page}: ${d.text.slice(0, 90)}`)
  if (other.length > 12) console.error(`  … and ${other.length - 12} more`)
  // No use settling rows on a page that isn't the table.
  const refusal = flagged.length ? noTable(tableGrid(table), o.kind) : null
  if (refusal) fail(`${file}, page${pages.length === 1 ? '' : 's'} ${pages.join(', ')}: ${refusal}`)
  if (flagged.length) {
    const list = flagged.slice(0, 20).map((r) => `  - Page ${r.page}, line ${r.line} (${r.cells.filter(Boolean).slice(0, 3).join(', ')}): ${r.issues.join(' ')}`)
    const more = flagged.length > 20 ? `\n  … and ${flagged.length - 20} more` : ''
    console.error(`\nRows to check (${flagged.length})\n${list.join('\n')}${more}`)
    if (!o.acceptFlagged) {
      fail('\nNothing was written. Settle these rows in the app (open the PDF there and correct, join or leave out each one), or, if they read correctly, run again with --accept-flagged.')
    }
    console.error('  Accepted as read (--accept-flagged).')
  }
  return tableGrid(table)
}
