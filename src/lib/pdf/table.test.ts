import { describe, expect, it } from 'vitest'
import { isValue } from './lines'
import type { PdfPage, PdfText } from './read'
import { NO_EDITS, rebuildTable, tableGrid, unresolved, type PdfEdits } from './table'

/** A page from [x, y, text] triples, 5 points per character at font size 10. */
const page = (n: number, items: [number, number, string][]): PdfPage => ({
  page: n,
  width: 612,
  height: 792,
  scanned: false,
  rotated: 0,
  items: items.map(([x, y, text]): PdfText => ({ text, x, x2: x + 5 * text.length, y, size: 10 })),
})
const HEADER: [number, string][] = [
  [40, 'Tenant'],
  [200, 'Suite'],
  [260, 'SF'],
  [320, 'Rent'],
  [400, 'Expiration'],
]
const row = (y: number, cells: string[], dx = 0) => cells.flatMap((c, i): [number, number, string][] => (c ? [[HEADER[i][0] + dx, y, c]] : []))
const header = (y: number, dx = 0) => row(y, HEADER.map((h) => h[1]), dx)
const tenants = (from: number, count: number, y = 130, dx = 0) =>
  Array.from({ length: count }, (_, i) => row(y + i * 20, [`Shop ${from + i}`, `${from + i}`, '1,200', '$24.00', '12/31/2029'], dx)).flat()
const cells = (t: ReturnType<typeof rebuildTable>, e?: PdfEdits) => tableGrid(t, e).map((r) => r.join('|'))

describe('values', () => {
  it('tells amounts and dates from text', () => {
    for (const s of ['$1,234', '(1,234)', '$(1,234.50)', '3.0%', '3/1/2015', '2026-09-30', '$0.50/SF / yr', '-', 'Mar 1, 2015']) expect(isValue(s), s).toBe(true)
    for (const s of ['Suite 101', 'Fl 2–3', 'NNN', 'A101', '735 SF', 'Oct 2025']) expect(isValue(s), s).toBe(false)
  })
})

describe('rebuilding a table', () => {
  it('reads titles, the header and rows, and turns (negatives) into numbers', () => {
    const t = rebuildTable([page(1, [[40, 90, 'Main Street Shops'], ...header(110), ...tenants(1, 3), ...row(190, ['Total', '', '3,600', '($5.00)'])])], 'rent-roll')
    expect(cells(t)).toEqual(['Main Street Shops||||', 'Tenant|Suite|SF|Rent|Expiration', 'Shop 1|1|1,200|$24.00|12/31/2029', 'Shop 2|2|1,200|$24.00|12/31/2029', 'Shop 3|3|1,200|$24.00|12/31/2029', 'Total||3,600|-$5.00|'])
    expect(unresolved(t, NO_EDITS)).toEqual([])
  })

  it('joins a wrapped cell to the row it is set tight against, above or below', () => {
    const t = rebuildTable([page(1, [...header(110), ...tenants(1, 3), [40, 182, 'and Sons'], [40, 199, 'The Long'], ...row(211, ['Name Co', '4', '900', '$20.00', '1/31/2030']), ...tenants(5, 2, 240)])], 'rent-roll')
    expect(cells(t).slice(3, 5)).toEqual(['Shop 3 and Sons|3|1,200|$24.00|12/31/2029', 'The Long Name Co|4|900|$20.00|1/31/2030'])
    expect(unresolved(t, NO_EDITS)).toEqual([])
  })

  it('asks about a text line that could belong to either neighbor, and does what it is told', () => {
    const t = rebuildTable([page(1, [...header(110), ...tenants(1, 2), [40, 170, 'and Sons'], ...tenants(3, 2, 190)])], 'rent-roll')
    const [q] = unresolved(t, NO_EDITS)
    expect(q.cells[0]).toBe('and Sons')
    const decide = (d: PdfEdits['decisions'][string]) => cells(t, { decisions: { [q.id]: d }, cells: {} }).map((r) => r.split('|')[0])
    expect(decide('above')).toEqual(['Tenant', 'Shop 1', 'Shop 2 and Sons', 'Shop 3', 'Shop 4'])
    expect(decide('below')).toEqual(['Tenant', 'Shop 1', 'Shop 2', 'and Sons Shop 3', 'Shop 4'])
    expect(decide('exclude')).toEqual(['Tenant', 'Shop 1', 'Shop 2', 'Shop 3', 'Shop 4'])
    expect(decide('accept')).toEqual(['Tenant', 'Shop 1', 'Shop 2', 'and Sons', 'Shop 3', 'Shop 4'])
    expect(unresolved(t, { decisions: { [q.id]: 'accept' }, cells: {} })).toEqual([])
  })

  it('follows a table that sits further right on the next page, and drops its repeated header', () => {
    const t = rebuildTable([page(1, [...header(110), ...tenants(1, 4)]), page(2, [...header(110, 30), ...tenants(5, 4, 130, 30)])], 'rent-roll')
    expect(cells(t)).toHaveLength(9)
    expect(cells(t)[5]).toBe('Shop 5|5|1,200|$24.00|12/31/2029')
    expect(t.dropped.map((d) => [d.page, d.reason])).toEqual([[2, 'repeated header']])
    expect(unresolved(t, NO_EDITS)).toEqual([])
  })

  it('flags a page whose columns moved and that has no header to line up by', () => {
    const t = rebuildTable([page(1, [...header(110), ...tenants(1, 4)]), page(2, tenants(5, 4, 130, 45))], 'rent-roll')
    expect(unresolved(t, NO_EDITS).length).toBeGreaterThan(0)
  })

  it('flags text running across two columns', () => {
    const t = rebuildTable([page(1, [...header(110), ...tenants(1, 4), [40, 210, 'A Very Long Tenant Name Running Over 9'], [260, 210, '800'], [320, 210, '$19.00'], [400, 210, '1/1/2030']])], 'rent-roll')
    const [q] = unresolved(t, NO_EDITS)
    expect(q.issues[0]).toMatch(/runs across 2 columns/)
    expect(q.cells[2]).toBe('800')
  })

  it('flags a date that slipped into a column of amounts, and a corrected cell settles it', () => {
    const t = rebuildTable([page(1, [...header(110), ...tenants(1, 6), ...row(250, ['Shop 7', '7', '1,200', '12/31/2029'])])], 'rent-roll')
    const [q] = unresolved(t, NO_EDITS)
    expect(q.issues[0]).toMatch(/doesn’t look like the rest/)
    const edits: PdfEdits = { decisions: {}, cells: { [q.id]: { 3: '$24.00', 4: '12/31/2029' } } }
    expect(unresolved(t, edits)).toEqual([])
    expect(cells(t, edits).at(-1)).toBe('Shop 7|7|1,200|$24.00|12/31/2029')
  })

  it('lists text below the table as left out', () => {
    const t = rebuildTable([page(1, [...header(110), ...tenants(1, 3), [40, 300, 'Information deemed reliable but not guaranteed.'], [300, 770, '14']])], 'rent-roll')
    expect(cells(t)).toHaveLength(4)
    expect(t.dropped.map((d) => d.reason)).toEqual(['below the table', 'page number'])
  })

  it('gives plain lines when there is no table', () => {
    const t = rebuildTable([page(1, [[40, 100, 'Just a paragraph.']])], 'rent-roll')
    expect(cells(t)).toEqual(['Just a paragraph.'])
  })
})
