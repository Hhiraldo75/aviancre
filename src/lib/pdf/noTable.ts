import type { Cell } from '../rentRollCells'
import { detectLayout } from '../rentRollConvert'
import { readT12 } from '../t12Read'
import type { PdfTableKind } from './table'

/** Why the rebuilt pages can't be the table at all (no header row the readers know), or null. Checked before anyone is asked to settle unclear rows. */
export function noTable(grid: Cell[][], kind: PdfTableKind): string | null {
  if (kind === 't12') {
    const r = readT12(grid, { kind: 'multifamily' })
    return r.format === 'unknown' ? r.blockers[0] : null
  }
  return detectLayout(grid) === 'unknown'
    ? 'No rent roll header row found. A rent roll needs a row of column names (unit or suite, tenant, SF, rent, lease dates) with a row per unit or tenant below it; a unit mix or a summary is not one.'
    : null
}
