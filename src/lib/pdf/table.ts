import type { Cell } from '../rentRollCells'
import { isT12Label, parseMonth } from '../t12Read'
import { isDateText, isValue, lineText, pageLines, valueCount, type Fragment, type Line } from './lines'
import type { PdfPage } from './read'

/**
 * Rebuilds the table on a PDF's pages from where its text sits, as the grid of
 * cells a CSV of the same table would give, for the rent roll and T-12 readers.
 * Repeated headers, page footers and text outside the table are left out and
 * listed; wrapped cells are joined. Anything unclear is an issue on its row
 * that the analyst has to settle first (`unresolved`); nothing is dropped or
 * joined on a guess. Pure.
 */

export type PdfTableKind = 'rent-roll' | 't12'

export interface PdfRow {
  /** "p13-l8": page and line, the same each time the table is rebuilt. */
  id: string
  page: number
  line: number
  role: 'title' | 'header' | 'data' | 'text'
  cells: string[]
  /** Why this row needs a look; empty when it read cleanly. */
  issues: string[]
}

export interface DroppedLine {
  page: number
  line: number
  text: string
  reason: string
}

export interface PdfTable {
  columns: number
  rows: PdfRow[]
  dropped: DroppedLine[]
}

/** What the analyst decided about a row: it's right, leave it out, or it's the wrapped end (start) of the row above (below). */
export type RowDecision = 'accept' | 'exclude' | 'above' | 'below'

export interface PdfEdits {
  decisions: Record<string, RowDecision>
  /** Corrected cells: row id → column → text. */
  cells: Record<string, Record<number, string>>
}

export const NO_EDITS: PdfEdits = { decisions: {}, cells: {} }

/** Lines of title kept above the header (property name, as-of date, period). */
const TITLE_ROWS = 10
const PAGE_MARK = /^(page\s*)?[-–|\s]*\d{1,4}[-–|\s]*((of|\/)\s*\d{1,4})?$|\bpage\s+\d+\b/i
/** Headings rent roll reports print between groups of rows. */
const KNOWN_HEADING = /^(current|future|occupied|vacant|notice|non.?revenue|total|summary)\b/i

interface Span {
  x: number
  x2: number
}

const overlap = (a: Span, b: Span) => Math.min(a.x2, b.x2) - Math.max(a.x, b.x)
const isYear = (s: string) => /^(19|20)\d\d$/.test(s)

/** A line of labels: no amounts or dates, except month names, month-end dates and years. */
function isLabels(l: Line): boolean {
  const months = l.fragments.filter((f) => parseMonth(f.text)).length
  if (months >= 6) return true
  // "Line item | 2024 | T-12": years among labels, when there are two or a T-12 says what they are.
  const years = l.fragments.filter((f) => isYear(f.text)).length
  if (years && l.fragments.every((f) => isYear(f.text) || !isValue(f.text)) && (years >= 2 || l.fragments.some((f) => isT12Label(f.text)))) return true
  return l.fragments.every((f) => !isValue(f.text)) || (l.fragments.length > 1 && l.fragments.every((f) => isYear(f.text)))
}

/** A row of the table: an amount or date next to something else, or three or more labels below the header. */
const isRow = (l: Line) => (valueCount(l) >= 1 && l.fragments.length >= 2) || l.fragments.length >= 3

interface PageParts {
  above: Line[]
  header: Line[]
  body: Line[]
}

const sectionWord = (l: Line) => /income|revenue|expense|receipts|tenants|leases|residents|units/i.test(lineText(l))

/** Splits a page at its header: the line with the most labels above the first row of values, with the label lines tight above and below it. */
function findHeader(lines: Line[]): PageParts {
  const firstData = lines.findIndex((l) => !isLabels(l) && l.fragments.length >= 3)
  let at = -1
  for (let i = 0; i < (firstData < 0 ? lines.length : firstData); i++) {
    const n = lines[i].fragments.length
    if (n >= 3 && isLabels(lines[i]) && (at < 0 || n > lines[at].fragments.length)) at = i
  }
  if (at < 0) return { above: [], header: [], body: lines }
  const joins = (l: Line | undefined, next: Line, below: boolean) => {
    if (!l || !isLabels(l)) return false
    const gap = Math.abs(next.y - l.y)
    if (l.fragments.length >= 2) return gap <= 1.7 * next.size
    // "Lease Term" over Start and End: not at the left edge or set larger, like a title. (Centered over its columns, it may not reach both labels.)
    const labels = lines[at].fragments
    const under = labels.filter((f) => overlap(l.fragments[0], f) > 1).length
    if (!below && under >= 1 && l.fragments[0].x > labels[0].x2 && under <= labels.length / 2 && l.size <= 1.15 * next.size) return gap <= 1.7 * next.size
    // A lone label only when set as tight as wrapped text, and below the header only when it can't be a section heading.
    return gap <= 1.3 * next.size && !(below && sectionWord(l))
  }
  let from = at
  let to = at
  while (joins(lines[from - 1], lines[from], false)) from--
  while (joins(lines[to + 1], lines[to], true)) to++
  return { above: lines.slice(0, from), header: lines.slice(from, to + 1), body: lines.slice(to + 1) }
}

/** Text that lies over two or more other cells in many rows: an overflowing cell or a heading over several columns. It can't help find the columns. */
function spanning(f: Fragment, rows: Line[], threshold: number): boolean {
  let rowsCrossed = 0
  for (const r of rows) {
    let hits = 0
    for (const g of r.fragments) if (g !== f && overlap(f, g) > 1) hits++
    if (hits >= 2 && ++rowsCrossed >= threshold) return true
  }
  return false
}

/** Columns: the stretches of the page where rows have text, between gaps no row's text crosses. */
function findColumns(rows: Line[]): Span[] {
  const threshold = Math.max(2, Math.ceil(0.3 * rows.length))
  const spans = rows
    .flatMap((r) => r.fragments)
    .filter((f) => !spanning(f, rows, threshold))
    .sort((a, b) => a.x - b.x)
  const columns: Span[] = []
  for (const s of spans) {
    const last = columns[columns.length - 1]
    if (last && s.x <= last.x2 + 0.5) last.x2 = Math.max(last.x2, s.x2)
    else columns.push({ x: s.x, x2: s.x2 })
  }
  return columns
}

const headerText = (header: Line[]) => header.map(lineText).join(' ').toLowerCase().replace(/\s+/g, ' ')

const join = (a: string, b: string) => (!a ? b : !b ? a : /[A-Za-z]-$/.test(a) ? a + b : `${a} ${b}`)

function nearest(f: Span, columns: Span[]): number {
  let best = 0
  columns.forEach((c, i) => {
    if (overlap(f, c) > overlap(f, columns[best])) best = i
  })
  return best
}

/** Header cells: each label goes in the column it is over, and a heading over several columns in each of them. */
function headerCells(header: Line[], columns: Span[]): string[] {
  const cells = columns.map(() => '')
  for (const l of header) {
    for (const f of l.fragments) {
      const over = columns.flatMap((c, i) => (overlap(f, c) > 1 ? [i] : []))
      for (const i of over.length ? over : [nearest(f, columns)]) cells[i] = join(cells[i], f.text)
    }
  }
  return cells
}

/** Text over several columns, split between words where the columns start (by character position). */
function splitOver(f: Fragment, over: number[], columns: Span[]): { column: number; text: string }[] {
  const per = (f.x2 - f.x) / f.text.length
  const out: { column: number; text: string }[] = []
  for (const m of f.text.matchAll(/\S+/g)) {
    const middle = f.x + (m.index + m[0].length / 2) * per
    let column = over[0]
    for (const i of over) if (middle >= columns[i].x) column = i
    const last = out[out.length - 1]
    if (last?.column === column) last.text += ` ${m[0]}`
    else out.push({ column, text: m[0] })
  }
  return out
}

/** "(1,234)" → "-1,234", and an accounting "$ 1,234" → "$1,234": the rent roll's number parser reads neither. Codes such as "(A)" stay. */
function tidy(s: string): string {
  const t = s.trim().replace(/^\$\s+/, '$')
  const m = /^\(\s*(\$?)\s*([\d,]*\.?\d+)\s*\)(%?)$/.exec(t) ?? /^(\$)\s*\(\s*([\d,]*\.?\d+)\s*\)(%?)$/.exec(t)
  return m ? `-${m[1]}${m[2]}${m[3]}` : t
}

/** Puts a line's fragments in columns; anything that doesn't fit cleanly is an issue. */
function placeLine(l: Line, columns: Span[]): { cells: string[]; issues: string[] } {
  const cells = columns.map(() => '')
  const parts: Fragment[][] = columns.map(() => [])
  const issues: string[] = []
  for (const f of l.fragments) {
    const over = columns.flatMap((c, i) => (overlap(f, c) > 1 ? [i] : []))
    if (over.length > 1) {
      const pieces = splitOver(f, over, columns)
      for (const { column, text } of pieces) cells[column] = join(cells[column], text)
      issues.push(`“${f.text}” runs across ${over.length} columns; it was read as ${pieces.map((s) => `“${s.text}”`).join(' and ')}.`)
      continue
    }
    const at = over[0] ?? nearest(f, columns)
    if (!over.length) issues.push(`“${f.text}” doesn’t line up with any column; it was put in the nearest one.`)
    parts[at].push(f)
    cells[at] = join(cells[at], f.text)
  }
  for (const p of parts) if (p.length > 1 && p.some((f) => isValue(f.text))) issues.push(`“${p.map((f) => f.text).join(' ')}” may be two cells read as one.`)
  return { cells: cells.map(tidy), issues }
}

/** The usual distance between rows: the 20th percentile between neighboring rows, so wrapped rows don't stretch it. */
function rowPitch(bodies: Line[][], fallback: number): number {
  const gaps = bodies.flatMap((b) => b.slice(1).flatMap((l, i) => (isRow(l) && isRow(b[i]) ? [l.y - b[i].y] : []))).sort((a, b) => a - b)
  return gaps.length ? gaps[Math.floor(gaps.length * 0.2)] : fallback
}

const shifted = (l: Line, dx: number): Line => ({ ...l, fragments: l.fragments.map((f) => ({ ...f, x: f.x + dx, x2: f.x2 + dx })) })

/** How far a page's table sits to the side of the first page's, from its matching header labels. */
function headerShift(first: Line[], header: Line[]): number {
  const a = first.flatMap((l) => l.fragments)
  const b = header.flatMap((l) => l.fragments)
  if (a.length !== b.length) return 0
  const dx = a.map((f, i) => f.x - b[i].x).sort((x, y) => x - y)
  return dx[Math.floor(dx.length / 2)] ?? 0
}

const rowId = (l: Line) => `p${l.page}-l${l.line}`

/** A running header or footer reads the same on two pages or more, page numbers aside. */
const runningKey = (l: Line) => lineText(l).toLowerCase().replace(/\d+/g, '#')
/** Lines this close to the top or bottom edge (share of the page height) can be a running header or footer. */
const MARGIN = 0.1

/** The number at the end or start of a page heading ("Rent Roll | 3"), with nothing else in it an amount. */
function headingNumber(l: Line): { at: 'start' | 'end'; n: number } | null {
  if (l.fragments.filter((f) => isValue(f.text)).length > 1) return null
  const t = lineText(l)
  const end = /[^\d.,$/-]\s+(\d{1,4})$/.exec(t)
  if (end) return { at: 'end', n: Number(end[1]) }
  const start = /^(\d{1,4})\s+[^\d.,$%/-]/.exec(t)
  return start ? { at: 'start', n: Number(start[1]) } : null
}

/** Page headings that name each page's own section, so they never read the same, but count up with the pages from the same spot. */
function numbersPages(l: Line, page: PdfPage, document: Map<number, Line[]>): boolean {
  const mine = headingNumber(l)
  if (!mine) return false
  return [...document].some(
    ([n, lines]) =>
      n !== page.page &&
      lines.some((o) => {
        const other = Math.abs(o.y - l.y) <= 2 ? headingNumber(o) : null
        return other?.at === mine.at && other.n - mine.n === n - page.page
      }),
  )
}

/** Takes the running headers, footers and page numbers off a page's edges. `others` are the document's other pages. */
function stripMargins(page: PdfPage, lines: Line[], document: Map<number, Line[]>, chosen: Set<number>, drop: (l: Line, reason: string) => void): Line[] {
  const repeated = (l: Line, anywhere: boolean) => [...document].some(([n, others]) => n !== page.page && (anywhere || !chosen.has(n)) && others.some((o) => runningKey(o) === runningKey(l)))
  return lines.filter((l) => {
    const top = l.y < MARGIN * page.height
    const bottom = l.y > (1 - MARGIN) * page.height
    if ((!top && !bottom) || l.fragments.length > 3) return true
    // At the top, a line repeated only on the table's own pages may be the report's title, which names the property.
    const reason = PAGE_MARK.test(lineText(l)) ? 'page number' : repeated(l, bottom) ? 'repeated on other pages' : numbersPages(l, page, document) ? 'page heading' : null
    if (reason) drop(l, reason)
    return !reason
  })
}

/** Takes off lines of words well below the last row of amounts: a footer in spaced-out letters has as many pieces as a row, and would run columns together. */
function withoutFooter(body: Line[], drop: (l: Line, reason: string) => void): Line[] {
  const last = body.findLastIndex((l) => isRow(l) && valueCount(l) > 0)
  if (last < 0) return body
  const pitch = rowPitch([body], 1.6 * body[last].size)
  const from = body.findIndex((l, i) => i > last && l.y - body[i - 1].y > 2 * pitch)
  if (from < 0) return body
  for (const l of body.slice(from)) drop(l, 'below the table')
  return body.slice(0, from)
}

/** `document`: every page of the PDF, which shows what is a running header or footer. */
export function rebuildTable(pages: PdfPage[], kind: PdfTableKind, document: PdfPage[] = pages): PdfTable {
  const rows: PdfRow[] = []
  const dropped: DroppedLine[] = []
  const drop = (l: Line, reason: string) => {
    dropped.push({ page: l.page, line: l.line, text: lineText(l), reason })
  }

  // ---- the columns, from every page with the same header ----
  const chosen = new Set(pages.map((p) => p.page))
  const all = new Map(document.map((p) => [p.page, pageLines(p)]))
  const lines = pages.map((p) => stripMargins(p, pageLines(p), all, chosen, drop))
  const parts = lines.map(findHeader).map((p) => ({ ...p, body: withoutFooter(p.body, drop) }))
  const first = parts.findIndex((p) => p.header.length)
  if (first < 0) {
    // No table: every line as text, so the readers can say what is missing.
    for (const l of lines.flat()) rows.push({ id: rowId(l), page: l.page, line: l.line, role: 'text', cells: [lineText(l)], issues: [] })
    return { columns: 1, rows, dropped }
  }
  const firstHeader = headerText(parts[first].header)
  const same = parts.map((p) => headerText(p.header) === firstHeader)
  parts.forEach((p, i) => {
    if (i === first || !same[i]) return
    const dx = headerShift(parts[first].header, p.header)
    if (Math.abs(dx) > 1) parts[i] = { above: p.above, header: p.header.map((l) => shifted(l, dx)), body: p.body.map((l) => shifted(l, dx)) }
  })
  const tableRows = (p: PageParts) => [...p.header, ...p.body].filter((l) => l.fragments.length >= 3)
  let pool = tableRows(parts[first])
  let columns = findColumns(pool)
  const fits = parts.map(() => true)
  parts.forEach((p, i) => {
    if (i <= first) return
    if (p.header.length && !same[i]) {
      fits[i] = false
      return
    }
    const more = [...pool, ...tableRows(p)]
    const wider = findColumns(more)
    // Another page may fill in a column this one leaves empty, but never run two together.
    if (wider.length < columns.length) fits[i] = false
    else {
      pool = more
      columns = wider
    }
  })
  const labels = headerCells(parts[first].header, columns)
  const pitch = rowPitch(
    parts.map((p) => p.body),
    1.6 * parts[first].header[0].size,
  )

  // ---- rows ----
  parts.forEach((p, i) => {
    const page = pages[i].page
    if (i < first) {
      for (const l of lines[i]) drop(l, 'before the table')
      return
    }
    const mine = fits[i] ? columns : findColumns(tableRows(p))
    const push = (l: Line, role: PdfRow['role'], cells: string[], issues: string[] = []): PdfRow => {
      const row = { id: rowId(l), page: l.page, line: l.line, role, cells, issues }
      rows.push(row)
      return row
    }
    if (i === first) {
      for (const l of p.above.slice(0, -TITLE_ROWS)) drop(l, 'above the table')
      for (const l of p.above.slice(-TITLE_ROWS)) {
        push(l, 'title', [lineText(l)])
      }
      push(p.header[0], 'header', labels)
    } else {
      for (const l of p.above) drop(l, 'above a repeated header')
      if (p.header.length) {
        if (same[i]) for (const l of p.header) drop(l, 'repeated header')
        else push(p.header[0], 'header', headerCells(p.header, mine))
      }
    }
    const at = rows.length
    readBody(p.body, mine, i === first || !fits[i] ? null : labels, { kind, pitch, push, drop })
    if (!fits[i] && rows[at]) rows[at].issues.unshift(`Page ${page}’s columns don’t line up with page ${pages[first].page}’s: check each of its rows.`)
  })

  // A dash is an empty cell in a rent roll; in a T-12 it is a zero, which keeps the line from reading as a heading.
  if (kind === 'rent-roll') for (const r of rows) if (r.role !== 'title') r.cells = r.cells.map((c) => (/^-?\$?\s*[-–—]$/.test(c) ? '' : c))
  flagOddCells(rows)
  const widest = Math.max(...rows.map((r) => r.cells.length))
  for (const r of rows) while (r.cells.length < widest) r.cells.push('')
  return { columns: widest, rows, dropped: dropped.sort((a, b) => a.page - b.page || a.line - b.line) }
}

interface BodyContext {
  kind: PdfTableKind
  pitch: number
  push: (l: Line, role: PdfRow['role'], cells: string[], issues?: string[]) => PdfRow
  drop: (l: Line, reason: string) => void
}

/** The lines below a page's header: rows, the wrapped lines that belong to them, headings, and what isn't part of the table. */
function readBody(body: Line[], columns: Span[], labels: string[] | null, { kind, pitch, push, drop }: BodyContext) {
  const firstRow = body.findIndex(isRow)
  const lastRow = body.findLastIndex(isRow)
  if (firstRow < 0) {
    for (const l of body) drop(l, 'outside the table')
    return
  }
  const attach = (row: PdfRow, l: Line, where: 'before' | 'after') => {
    const placed = placeLine(l, columns)
    placed.cells.forEach((c, k) => {
      if (c) row.cells[k] = where === 'after' ? join(row.cells[k], c) : join(c, row.cells[k])
    })
    row.issues.push(...placed.issues)
    if (valueCount(l)) row.issues.push(`“${lineText(l)}”, on a line of its own, was joined to this row.`)
  }
  /** Wrapped text waiting for the row below it. */
  let prefix: Line[] = []
  let owner: PdfRow | null = null
  body.forEach((l, j) => {
    const t = lineText(l)
    if (isRow(l)) {
      const placed = placeLine(l, columns)
      if (labels) {
        placed.cells.forEach((c, k) => {
          if (c && !labels[k]) placed.issues.push(`“${c}” is in a column with no heading.`)
        })
      }
      owner = push(l, 'data', placed.cells, placed.issues)
      for (const x of prefix.reverse()) attach(owner, x, 'before')
      prefix = []
      return
    }
    const outside = j > lastRow || j < firstRow
    if (outside && PAGE_MARK.test(t)) {
      drop(l, 'page number')
      return
    }
    const up = j > 0 ? l.y - body[j - 1].y : Infinity
    const down = j + 1 < body.length ? body[j + 1].y - l.y : Infinity
    const tightUp = up < 0.8 * pitch && owner !== null
    const tightDown = down < 0.8 * pitch && j < lastRow
    if (outside && !tightUp && !tightDown) {
      // Right under the header, a T-12's first headings; right after the rows, maybe a wrapped end.
      const near = j > lastRow ? up <= 1.3 * pitch && owner !== null : kind === 't12' || down <= 1.3 * pitch
      if (!near) {
        drop(l, j > lastRow ? 'below the table' : 'above the table')
        owner = null
        return
      }
    }
    if (tightUp && (!tightDown || up < 0.75 * down)) {
      attach(owner!, l, 'after')
      return
    }
    if (tightDown && (!tightUp || down < 0.75 * up)) {
      prefix.push(l)
      return
    }
    owner = null
    const heading = kind === 't12' ? l.fragments.length === 1 && !/^[a-z]|^[^(]*\)/.test(t) && !valueCount(l) : KNOWN_HEADING.test(t)
    const question = 'This line has no amounts: is it a heading, or the wrapped end of the row above (or start of the row below)?'
    push(l, 'text', placeLine(l, columns).cells, heading ? [] : [question])
  })
}

/** A date in a column of amounts, or an amount in a column of dates: the cell may have slipped sideways. */
function flagOddCells(rows: PdfRow[]) {
  const data = rows.filter((r) => r.role === 'data')
  const width = Math.max(0, ...data.map((r) => r.cells.length))
  for (let c = 0; c < width; c++) {
    const values = data.filter((r) => isValue(r.cells[c] ?? '') && /\d/.test(r.cells[c]))
    const dates = values.filter((r) => isDateText(r.cells[c]))
    if (values.length < 5 || !dates.length || dates.length === values.length) continue
    const odd = dates.length > 0.8 * values.length ? values.filter((r) => !dates.includes(r)) : dates.length < 0.2 * values.length ? dates : []
    for (const r of odd) r.issues.push(`“${r.cells[c]}” doesn’t look like the rest of its column.`)
  }
}

/** Rows that still need a decision. A corrected cell settles its row. */
export const unresolved = (t: PdfTable, e: PdfEdits): PdfRow[] =>
  t.rows.filter((r) => r.issues.length > 0 && !e.decisions[r.id] && !Object.keys(e.cells[r.id] ?? {}).length)

/** The rows as decided: corrected, left out, or joined to a neighbor. */
export function settledRows(t: PdfTable, e: PdfEdits): PdfRow[] {
  const out: PdfRow[] = []
  let waiting: PdfRow[] = []
  for (const r of t.rows) {
    const decision = e.decisions[r.id]
    if (decision === 'exclude') continue
    const row = { ...r, cells: r.cells.map((c, i) => e.cells[r.id]?.[i] ?? c) }
    if (decision === 'below') {
      waiting.push(row)
      continue
    }
    const last = out[out.length - 1]
    if (decision === 'above' && last) {
      last.cells = last.cells.map((c, i) => join(c, row.cells[i]))
      continue
    }
    for (const w of waiting.reverse()) row.cells = row.cells.map((c, i) => join(w.cells[i], c))
    waiting = []
    out.push(row)
  }
  return [...out, ...waiting]
}

/** The grid a CSV of the table would give. Row n of the grid is the nth settled row. */
export const tableGrid = (t: PdfTable, e: PdfEdits = NO_EDITS): Cell[][] => settledRows(t, e).map((r) => r.cells)
