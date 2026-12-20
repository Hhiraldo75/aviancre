import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SAMPLE_PROPERTIES } from '../src/data/sampleProperties'
import { parseCSV } from '../src/lib/csv'
import { parsePageList, type PdfPage } from '../src/lib/pdf/read'
import { noSuggestionReason, scorePage, suggestPages } from '../src/lib/pdf/suggest'
import { NO_EDITS, rebuildTable, tableGrid, unresolved, type PdfTableKind } from '../src/lib/pdf/table'
import { commercialGrid, commercialMismatches, convertCommercial } from '../src/lib/rentRollCommercial'
import { conversionGrid, convertRentRoll, detectLayout, totalsMismatches } from '../src/lib/rentRollConvert'
import { parseRentRoll } from '../src/lib/rentRollImport'
import { withT12 } from '../src/lib/t12'
import { readT12, statementFrom } from '../src/lib/t12Read'
import { underwrite } from '../src/lib/underwriting/underwrite'
import type { Property } from '../src/types'
import { readPdfPages } from './pdfFile'

/** The public offering-memorandum PDFs must import to exactly what their CSVs do: the same deal, the same underwriting. */

const AS_OF = '2026-10-04'
const read = (file: string) => readPdfPages(new Uint8Array(readFileSync(`docs/samples/${file}`)))
const [fernhill, atwells, scanned, harbor, harborType3] = await Promise.all([
  read('fernhill-commons-om.pdf'),
  read('atwells-retail-row-om.pdf'),
  read('scanned-rent-roll.pdf'),
  read('harbor-point-om.pdf'),
  read('harbor-point-type3.pdf'),
])
const suggest = (pages: PdfPage[], kind: PdfTableKind) => suggestPages(pages.map(scorePage), kind)
const table = (pages: PdfPage[], kind: PdfTableKind) => {
  const chosen = suggest(pages, kind)
  return rebuildTable(
    pages.filter((p) => chosen.includes(p.page)),
    kind,
    pages,
  )
}
const csv = (path: string) => parseCSV(readFileSync(path, 'utf8'))
const result = (p: Property) => ({ ...underwrite(p, AS_OF), generatedAt: '' })
// One file name for both, since it ends up in source labels.
const options = { fileName: 'sample', asOf: AS_OF, importedAt: AS_OF }

describe('page suggestions', () => {
  it('finds the rent roll and the T-12 in the memorandum, not the pages that only mention them', () => {
    expect(suggest(fernhill, 'rent-roll')).toEqual([3, 4, 5, 6])
    expect(suggest(fernhill, 't12')).toEqual([7, 8])
    expect(suggest(atwells, 'rent-roll')).toEqual([2])
    expect(suggest(atwells, 't12')).toEqual([])
  })

  it('says why nothing is suggested: scans, or annual totals only', () => {
    const scores = scanned.map(scorePage)
    expect(scores[0].scanned).toBe(true)
    expect(suggestPages(scores, 'rent-roll')).toEqual([])
    expect(noSuggestionReason(scores, 'rent-roll')).toMatch(/scanned image.*\/convert-rent-roll/)
    expect(noSuggestionReason([scorePage(fernhill[8])], 't12')).toMatch(/annual totals only.*12 monthly columns/)
  })

  it('reads page lists', () => {
    expect(parsePageList('3-5, 8', 9)).toEqual([3, 4, 5, 8])
    expect(() => parsePageList('8-12', 9)).toThrow(/9 pages; page 12/)
    expect(() => parsePageList('five', 9)).toThrow(/not a page/)
  })
})

describe('the Fernhill unit rent roll as a PDF', () => {
  const t = table(fernhill, 'rent-roll')
  const c = convertRentRoll(tableGrid(t))
  const details = { buildingClass: 'B', submarket: 'olneyville' } as const
  const fromPdf = parseRentRoll(conversionGrid(c), { ...options, details })
  const fromCsv = parseRentRoll(csv('docs/samples/fernhill-commons-unit-rent-roll.csv'), { ...options, details })

  it('rebuilds with nothing to settle, listing the repeated headers and footers it left out', () => {
    expect(unresolved(t, NO_EDITS)).toEqual([])
    expect(t.rows.filter((r) => r.role === 'data')).toHaveLength(121)
    expect(new Set(t.dropped.map((d) => d.reason))).toEqual(new Set(['repeated header', 'repeated on other pages']))
  })

  it('converts with no blockers and every total matching', () => {
    expect(c).toMatchObject({ format: 'generic', blockers: [], name: 'Fernhill Commons Apartments', isSample: true, asOf: '2026-09-30' })
    expect(totalsMismatches(c)).toEqual([])
    expect(c.totals.filter((x) => x.match)).toHaveLength(4)
  })

  it('gives the same deal and the same underwriting as the CSV', () => {
    expect(fromPdf.issues.filter((i) => i.severity === 'error')).toEqual([])
    expect(fromPdf.property).toEqual(fromCsv.property)
    expect(result(fromPdf.property!)).toEqual(result(fromCsv.property!))
  })
})

describe('the Fernhill T-12 as a PDF', () => {
  const property = SAMPLE_PROPERTIES.find((p) => p.id === 'sample-fernhill-commons')!
  const t = table(fernhill, 't12')
  const file = { fileName: 't12', importedAt: AS_OF }
  const statement = (grid: ReturnType<typeof tableGrid>) => {
    const r = readT12(grid, { kind: 'multifamily' })
    return { r, statement: statementFrom(r, file) }
  }
  const pdf = statement(tableGrid(t))
  const plain = statement(csv('docs/samples/fernhill-commons-t12.csv'))

  it('gives the same lines, totals and underwriting as the CSV', () => {
    expect(unresolved(t, NO_EDITS)).toEqual([])
    expect(pdf.r.blockers).toEqual([])
    expect(pdf.r.totals.every((x) => x.match)).toBe(true)
    const lines = (s: typeof pdf) => s.statement.lines.map(({ row: _, ...l }) => l)
    expect(lines(pdf)).toEqual(lines(plain))
    expect({ ...pdf.statement, lines: [] }).toEqual({ ...plain.statement, lines: [] })
    expect(result(withT12(property, pdf.statement))).toEqual(result(withT12(property, plain.statement)))
  })
})

describe('the Atwells commercial rent roll as a PDF', () => {
  const t = table(atwells, 'rent-roll')
  const grid = tableGrid(t)
  const c = convertCommercial(grid)!
  const details = { assetType: 'retail', buildingClass: 'B', submarket: 'federal-hill', address: '245 Atwells Ave' } as const
  const fromPdf = parseRentRoll(commercialGrid(c), { ...options, details })
  const fromCsv = parseRentRoll(csv('docs/atwells-rent-roll.csv'), { ...options, details })

  it('rebuilds wrapped tenant names and the heading over two columns', () => {
    expect(unresolved(t, NO_EDITS)).toEqual([])
    expect(detectLayout(grid)).toBe('commercial')
    expect(c.leases.map((l) => l.tenant)).toEqual(['Casa Lucenti Trattoria', 'Hill Street Wine & Spirits', 'Cobblestone Community Bank', 'Bellamonte Bakery'])
    expect(c.columns.slice(4, 6)).toEqual(['Lease Term Start', 'Lease Term End'])
  })

  it('converts with no blockers, matching the SF and rent totals', () => {
    expect(c.blockers).toEqual([])
    expect(commercialMismatches(c)).toEqual([])
    expect(c.totals.slice(2).map((x) => [x.converted, x.match])).toEqual([
      [14_400, true],
      [253_400, true],
    ])
  })

  it('gives the same deal and the same underwriting as the CSV', () => {
    expect(fromPdf.issues.filter((i) => i.severity === 'error')).toEqual([])
    expect(fromPdf.property).toEqual(fromCsv.property)
    expect(result(fromPdf.property!)).toEqual(result(fromCsv.property!))
  })
})

describe('the Harbor Point rent roll: layouts from real memoranda', () => {
  const t = table(harbor, 'rent-roll')
  const convert = (asOf?: string) => convertCommercial(tableGrid(t), { name: 'Harbor Point Shops', rentBasis: 'current', today: AS_OF, asOf })!

  it('suggests neither the sale comparables nor the pro forma, which has as many columns as a T-12', () => {
    expect(suggest(harbor, 'rent-roll')).toEqual([3])
    expect(suggest(harbor, 't12')).toEqual([])
    expect(noSuggestionReason(harbor.map(scorePage), 't12')).toMatch(/Page 5: .*annual totals only/)
  })

  it('leaves out a page heading that ends in the page number, instead of reading it as the first row', () => {
    expect(t.dropped.map((d) => [d.reason, d.text])).toEqual([['page heading', 'Harbor Point Shops Rent Roll | 3']])
    expect(unresolved(t, NO_EDITS)).toEqual([])
    expect(t.rows.filter((r) => r.role === 'data')).toHaveLength(6)
  })

  it('finds the start under its "Lease Term" heading, and the escalations in the notes', () => {
    const c = convert()
    const column = (key: string) => c.columns[c.fields.find((f) => f.key === key)!.column!]
    expect([column('start'), column('end'), column('rent'), column('escalation')]).toEqual(['Lease Term Lease Start', 'Lease End', 'Annual PSF', 'Notes'])
    expect(c.blockers).toEqual([])
    expect(c.leases.every((l) => l.escalation?.[1] === 0.025)).toBe(true)
    expect(c.flags.join(' ')).toMatch(/Escalations are read from “Notes”/)
    expect(c.totals.slice(2).map((x) => [x.converted, x.match])).toEqual([
      [17_150, true],
      [364_800, true],
    ])
  })

  it('reads rents as current from a Begin Date column that says so on every lease', () => {
    const c = convertCommercial(tableGrid(t), { name: 'Harbor Point Shops', today: AS_OF })!
    expect([c.rentBasis, c.rentBasisProvenance, c.blockers]).toEqual(['current', 'detected', []])
  })

  it('works current rents back from the date entered for the rent roll, not from today', () => {
    expect(convert('2023-06-30').leases[0].rentPSF).toBeCloseTo(24 / 1.025, 10)
    expect(convert().leases[0].rentPSF).toBeCloseTo(24 / 1.025 ** 4, 10)
  })

  it('reads the same table from a Type 3 font drawn far larger than its stated size', () => {
    expect(suggest(harborType3, 'rent-roll')).toEqual([2])
    const type3 = table(harborType3, 'rent-roll')
    expect(unresolved(type3, NO_EDITS)).toEqual([])
    expect(tableGrid(type3)).toEqual(tableGrid(t))
  })
})
