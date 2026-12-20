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
const [fernhill, atwells, scanned] = await Promise.all([read('fernhill-commons-om.pdf'), read('atwells-retail-row-om.pdf'), read('scanned-rent-roll.pdf')])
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
