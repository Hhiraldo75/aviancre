/**
 * Writes the fictional offering-memorandum PDFs the PDF import is tested on,
 * from the public samples. Run it again only after changing a sample:
 *
 *   npx vite-node scripts/make-sample-om-pdfs.ts
 *
 *   docs/samples/fernhill-commons-om.pdf     cover, narrative, unit rent roll (4 pages), T-12 (2 pages), annual summary
 *   docs/samples/atwells-retail-row-om.pdf   cover with narrative, commercial rent roll
 *   docs/samples/scanned-rent-roll.pdf       one image and no text
 *   docs/samples/harbor-point-om.pdf         page headings that count up ("Rent Roll | 3"), "Lease Term" over Lease Start,
 *                                            escalations only in the notes, no date, sale comparables, a 12-year pro forma
 *   docs/samples/harbor-point-type3.pdf      the same rent roll in a Type 3 font drawn at ten times its stated size, as in
 *                                            some exported PDFs (the characters show as bars; only the text matters)
 *
 * The tables have what makes real ones awkward: headers repeated on each page,
 * headings over two columns, wrapped cells, "$" set apart from its number,
 * (negatives), dashes for zero, a totals row, running headers and footers.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import {
  beginText,
  endText,
  PDFDocument,
  PDFName,
  PDFOperator,
  PDFOperatorNames,
  rgb,
  setFontAndSize,
  setTextMatrix,
  StandardFonts,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib'
import { parseCSV } from '../src/lib/csv'

const OUT = 'docs/samples'
const LEADING = 1.12

interface Col {
  title: string
  width: number
  right?: boolean
  /** "$" at the left edge of the column, the number at the right. */
  accounting?: boolean
  /** A heading over this column and the next ones with the same one. */
  over?: string
}

interface Book {
  doc: PDFDocument
  font: PDFFont
  bold: PDFFont
  title: string
  pages: number
}

async function book(title: string): Promise<Book> {
  const doc = await PDFDocument.create()
  doc.setTitle(`${title} (fictional sample data)`)
  doc.setCreationDate(new Date('2026-10-04T00:00:00Z'))
  doc.setModificationDate(new Date('2026-10-04T00:00:00Z'))
  return { doc, font: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold), title, pages: 0 }
}

/** A page with the running header and footer an OM has. */
function addPage(b: Book, landscape = false): PDFPage {
  const page = b.doc.addPage(landscape ? [792, 612] : [612, 792])
  b.pages++
  const { width, height } = page.getSize()
  page.drawText(`${b.title.toUpperCase()}  |  OFFERING MEMORANDUM`, { x: 36, y: height - 28, size: 7, font: b.font, color: rgb(0.4, 0.4, 0.4) })
  page.drawText('Confidential. Fictional sample data.', { x: 36, y: 22, size: 7, font: b.font, color: rgb(0.4, 0.4, 0.4) })
  page.drawText(String(b.pages), { x: width - 42, y: 22, size: 7, font: b.font })
  return page
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = []
  for (const word of text.split(' ')) {
    const last = lines[lines.length - 1]
    if (last !== undefined && font.widthOfTextAtSize(`${last} ${word}`, size) <= width) lines[lines.length - 1] = `${last} ${word}`
    else lines.push(word)
  }
  return lines
}

function paragraph(b: Book, page: PDFPage, text: string, y: number, size = 10): number {
  for (const line of wrap(text, b.font, size, page.getWidth() - 100)) {
    page.drawText(line, { x: 50, y, size, font: b.font })
    y -= size * 1.5
  }
  return y - size
}

interface TableOptions {
  columns: Col[]
  rows: { cells: string[]; bold?: boolean }[]
  titles: string[]
  size: number
  pad: number
  landscape?: boolean
  /** Rows per page at most. */
  perPage: number
}

/** A table over as many pages as it needs, its header repeated on each. Wrapped cells hang below their row's first line. */
function table(b: Book, o: TableOptions) {
  const { columns, size, pad } = o
  const draw = (page: PDFPage, c: Col, x: number, y: number, text: string, font: PDFFont) => {
    const inner = c.width - 4
    if (c.accounting && text.startsWith('$')) {
      page.drawText('$', { x: x + 2, y, size, font })
      text = text.slice(1)
    }
    const left = c.right ? x + 2 + inner - font.widthOfTextAtSize(text, size) : x + 2
    page.drawText(text, { x: left, y, size, font })
  }
  for (let from = 0; from < o.rows.length; from += o.perPage) {
    const page = addPage(b, o.landscape)
    let y = page.getHeight() - 52
    if (from === 0) {
      for (const t of o.titles) {
        page.drawText(t, { x: 36, y, size: 10, font: b.bold })
        y -= 16
      }
      y -= 6
    }
    // Header: the headings over several columns, then the labels, bottom-aligned.
    const labels = columns.map((c) => wrap(c.title, b.bold, size, c.width - 4))
    const tallest = Math.max(...labels.map((l) => l.length))
    if (columns.some((c) => c.over)) {
      let x = 36
      columns.forEach((c, i) => {
        if (c.over && columns[i - 1]?.over !== c.over) {
          let span = 0
          for (let j = i; columns[j]?.over === c.over; j++) span += columns[j].width
          page.drawText(c.over, { x: x + (span - b.bold.widthOfTextAtSize(c.over, size)) / 2, y, size, font: b.bold })
        }
        x += c.width
      })
      y -= size * 1.4
    }
    let x = 36
    columns.forEach((c, i) => {
      labels[i].forEach((t, k) => draw(page, { ...c, accounting: false }, x, y - (tallest - labels[i].length + k) * size * LEADING, t, b.bold))
      x += c.width
    })
    y -= (tallest - 1) * size * LEADING + 4
    page.drawLine({ start: { x: 36, y }, end: { x, y }, thickness: 0.5 })
    y -= size + pad
    for (const row of o.rows.slice(from, from + o.perPage)) {
      const font = row.bold ? b.bold : b.font
      const cells = columns.map((c, i) => (row.cells[i] ? wrap(row.cells[i], font, size, c.width - 4) : []))
      let left = 36
      columns.forEach((c, i) => {
        cells[i].forEach((t, k) => draw(page, c, left, y - k * size * LEADING, t, font))
        left += c.width
      })
      y -= size * LEADING * Math.max(1, ...cells.map((c) => c.length)) + pad
    }
  }
}

const usDate = (iso: string) => {
  if (!iso) return ''
  const [y, m, d] = iso.split('-').map(Number)
  return `${m}/${d}/${y}`
}
const int = (n: number) => n.toLocaleString('en-US')
const money = (s: string) => (s === '' ? '' : `$${Number(s).toLocaleString('en-US', { minimumFractionDigits: Number(s) % 1 ? 2 : 0 })}`)

// ---- Fernhill Commons: apartments and T-12 ----

async function fernhill() {
  const b = await book('Fernhill Commons Apartments')
  const cover = addPage(b)
  cover.drawText('Fernhill Commons Apartments', { x: 50, y: 520, size: 26, font: b.bold })
  cover.drawText('120 units in Providence, Rhode Island (fictional)', { x: 50, y: 490, size: 13, font: b.font })
  const story = addPage(b)
  let y = 700
  y = paragraph(b, story, 'Fernhill Commons is a fictional 120-unit garden community used as sample data. The rent roll shows strong occupancy, with vacant units leasing in under 30 days and market rent ahead of in-place rent on most floor plans.', y)
  y = paragraph(b, story, 'Operating expenses, including real estate taxes, insurance, utilities and repairs, are shown in the trailing 12 month statement that follows the rent roll. Net operating income reflects actual collections.', y)
  paragraph(b, story, 'The property was 92% occupied as of September 30, 2026. Four vacant units are pre-leased.', y)

  const grid = parseCSV(readFileSync(`${OUT}/fernhill-commons-unit-rent-roll.csv`, 'utf8')).map((r) => r.map((c) => String(c ?? '')))
  const at = grid.findIndex((r) => r[0] === 'Unit')
  const units = grid.slice(at + 1).filter((r) => r[0])
  const total = (c: number) => units.reduce((s, r) => s + Number(r[c] || 0), 0)
  table(b, {
    titles: ['Fernhill Commons Apartments (fictional sample data)', 'Rent Roll', 'As of 9/30/2026'],
    size: 7,
    pad: 5,
    perPage: 34,
    columns: [
      { title: 'Unit', width: 32 },
      { title: 'Floor Plan', width: 44 },
      { title: 'Sq Ft', width: 36, right: true },
      { title: 'Unit Status', width: 48 },
      { title: 'Market Rent', width: 48, right: true, accounting: true },
      { title: 'Actual Rent', width: 50, right: true, accounting: true },
      { title: 'Other Income', width: 42, right: true, accounting: true },
      { title: 'Move-In', width: 54, right: true },
      { title: 'Lease End', width: 54, right: true },
      { title: 'Balance', width: 48, right: true },
      { title: 'Pre-leased', width: 44 },
      { title: 'Future Rent', width: 42, right: true },
    ],
    rows: [
      ...units.map((r) => ({
        cells: [
          r[0],
          r[1],
          int(Number(r[2])),
          r[3] === 'Vacant' && r[10] === 'Yes' ? 'Vacant Leased' : r[3],
          money(r[4]),
          r[3] === 'Vacant' ? '$-' : money(r[5]),
          r[6] === '0' ? '$-' : money(r[6]),
          usDate(r[7]),
          usDate(r[8]),
          r[9] === '0' ? '' : Number(r[9]) < 0 ? `(${money(String(-Number(r[9])))})` : money(r[9]),
          r[10],
          money(r[11]),
        ],
      })),
      { cells: ['Total', '', int(total(2)), '', money(String(total(4))), money(String(total(5))), money(String(total(6)))], bold: true },
    ],
  })

  const t12 = parseCSV(readFileSync(`${OUT}/fernhill-commons-t12.csv`, 'utf8')).map((r) => r.map((c) => String(c ?? '')))
  const head = t12.findIndex((r) => r[0] === 'Account')
  table(b, {
    titles: ['Fernhill Commons (fictional sample data)', '12 Month Statement', 'Period = Oct 2025-Sep 2026'],
    size: 5.5,
    pad: 3.5,
    landscape: true,
    perPage: 30,
    columns: t12[head].map((title, i) => (i === 0 ? { title, width: 36 } : i === 1 ? { title, width: 106 } : { title, width: i === 14 ? 47 : 44, right: true })),
    rows: t12
      .slice(head + 1)
      .filter((r) => r.some(Boolean))
      .map((r) => ({ cells: r.map((c, i) => (i > 1 && c === '0' ? '-' : c)), bold: !r[0] })),
  })

  const summary = addPage(b)
  summary.drawText('Operating Statement Summary', { x: 50, y: 700, size: 13, font: b.bold })
  let line = 670
  for (const [label, a, p] of [
    ['', 'T-12', 'Pro Forma'],
    ['Total Income', '$2,144,800', '$2,265,000'],
    ['Real Estate Taxes', '231,600', '236,200'],
    ['Insurance', '79,200', '80,800'],
    ['Utilities', '159,600', '162,800'],
    ['Repairs & Maintenance', '99,600', '95,000'],
    ['Total Operating Expenses', '860,392', '874,000'],
    ['Net Operating Income', '$1,284,408', '$1,391,000'],
  ]) {
    summary.drawText(label, { x: 50, y: line, size: 9, font: b.font })
    summary.drawText(a, { x: 300, y: line, size: 9, font: b.font })
    summary.drawText(p, { x: 400, y: line, size: 9, font: b.font })
    line -= 16
  }
  return b.doc.save()
}

// ---- Atwells Retail Row: commercial ----

async function atwells() {
  const b = await book('Atwells Retail Row')
  const cover = addPage(b)
  cover.drawText('Atwells Retail Row', { x: 50, y: 620, size: 26, font: b.bold })
  paragraph(b, cover, 'A fictional 14,400 square foot retail property at 245 Atwells Avenue, 75% leased to four tenants on NNN leases. The rent roll on the next page shows each tenant’s rent, lease expiration and renewal option; suite 200 is vacant.'.replace('’', "'"), 580)

  const grid = parseCSV(readFileSync('docs/atwells-rent-roll.csv', 'utf8')).map((r) => r.map((c) => String(c ?? '')))
  const section = (title: string) => {
    const at = grid.findIndex((r) => r[0] === title)
    const rows = grid.slice(at + 2)
    const end = rows.findIndex((r) => !r[0])
    return end < 0 ? rows : rows.slice(0, end)
  }
  const leases = section('Leases')
  const vacant = section('Vacant suites')
  const sf = [...leases.map((r) => Number(r[2])), ...vacant.map((r) => Number(r[1]))].reduce((s, x) => s + x, 0)
  const rent = leases.reduce((s, r) => s + Number(r[2]) * Number(r[5]), 0)
  const pct = (s: string) => `${Math.round(Number(s) * 1000) / 10}%`
  table(b, {
    titles: ['Atwells Retail Row (Sample) (fictional sample data)', 'Rent Roll', 'As of 10/4/2026'],
    size: 7.5,
    pad: 8,
    landscape: true,
    perPage: 30,
    columns: [
      { title: 'Tenant', width: 82 },
      { title: 'Suite', width: 32 },
      { title: 'SF', width: 38, right: true },
      { title: '% of GLA', width: 36, right: true },
      { title: 'Start', width: 52, right: true, over: 'Lease Term' },
      { title: 'End', width: 54, right: true, over: 'Lease Term' },
      { title: 'Starting Rent / SF / Yr', width: 46, right: true, accounting: true },
      { title: 'Annual Rent', width: 58, right: true, accounting: true },
      { title: 'Escalations', width: 66 },
      { title: 'Lease Type', width: 42 },
      { title: 'Recoveries', width: 56 },
      { title: 'Admin Fee', width: 40, right: true },
      { title: 'Renewal Rent / SF', width: 52, right: true },
      { title: 'Lease-Up (Mo.)', width: 46, right: true },
    ],
    rows: [
      ...leases.map((r) => ({
        cells: [
          r[0],
          r[1],
          int(Number(r[2])),
          pct(String(Number(r[2]) / sf)),
          usDate(r[3]),
          usDate(r[4]),
          `$${Number(r[5]).toFixed(2)}`,
          money(String(Number(r[2]) * Number(r[5]))),
          r[6] === 'fixed % per year' ? `${pct(r[7])} / yr` : `$${Number(r[7]).toFixed(2)}/SF / yr`,
          r[8],
          r[9] === 'net' ? 'Net' : r[9],
          pct(r[10]),
          r[12] ? `$${Number(r[12]).toFixed(2)}` : '',
        ],
      })),
      ...vacant.map((r) => ({ cells: ['Vacant', r[0], int(Number(r[1])), pct(String(Number(r[1]) / sf)), '', '', '', '', '', '', '', '', '', r[2]] })),
      { cells: ['Total', '', int(sf), '100%', '', '', '', money(String(rent))], bold: true },
    ],
  })
  return b.doc.save()
}

// ---- Harbor Point Shops: awkward layouts found in real memoranda, with invented figures ----

type Draw = (page: PDFPage, text: string, x: number, y: number, size: number) => void

const HARBOR_X = [14, 46, 140, 184, 232, 288, 344, 400, 446, 498, 546, 606, 660]
const HARBOR_TENANTS: [string, string, number, string, string, number][] = [
  ['110', 'Lantern Books', 2400, '03/01/22', '02/28/29', 24],
  ['120', 'Quahog & Co', 3100, '07/01/21', '06/30/31', 27.5],
  ['130', 'Tidewater Yoga', 1850, '01/01/24', '12/31/28', 22],
  ['140', 'Ocean State Optical', 1600, '05/01/20', '04/30/30', 30],
  ['150', 'Bright Anchor Gym', 8200, '09/01/23', '08/31/33', 16.25],
]

/** A page heading with its own section and number, so no two read the same. */
function headedPage(doc: PDFDocument, draw: Draw, section: string, n: number): PDFPage {
  const page = doc.addPage([792, 612])
  draw(page, 'Harbor Point Shops', 50, 600, 10)
  draw(page, `${section} |`, 640, 600, 10)
  draw(page, String(n), 744, 600, 10)
  return page
}

function harborRentRoll(page: PDFPage, draw: Draw) {
  const row = (cells: string[], y: number) => cells.forEach((c, i) => c && draw(page, c, HARBOR_X[i], y, 7))
  row(['', '', '', '', 'Lease Term', '', 'Rental Rates'], 573)
  row(['Suite', 'Tenant Name', 'Square', '% of GLA', 'Lease Start', 'Lease End', 'Begin Date', 'Monthly', 'Monthly', 'Annual Base', 'Annual', 'Lease Type', 'Notes'], 562)
  row(['', '', 'Feet', '', '', '', '', 'Rent', 'PSF', 'Rent', 'PSF'], 555)
  const sf = HARBOR_TENANTS.reduce((s, t) => s + t[2], 0)
  const rent = HARBOR_TENANTS.reduce((s, t) => s + t[2] * t[5], 0)
  const usd = (n: number, d = 0) => `$${n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`
  HARBOR_TENANTS.forEach(([suite, tenant, feet, start, end, psf], i) => {
    const share = `${((feet / sf) * 100).toFixed(2)}%`
    row([suite, tenant, int(feet), share, start, end, 'CURRENT', usd((feet * psf) / 12), usd(psf / 12, 2), usd(feet * psf), usd(psf, 2), 'NNN', '2.5% annual rent increase'], 544 - 14 * i)
  })
  row(['', 'Totals', int(sf), '', '', '', '', usd(rent / 12), '', usd(rent)], 544 - 14 * HARBOR_TENANTS.length)
}

async function harbor() {
  const b = await book('Harbor Point Shops')
  const draw: Draw = (page, text, x, y, size) => page.drawText(text, { x, y, size, font: b.font })
  const grid = (page: PDFPage, rows: string[][], x: (i: number) => number, size: number) =>
    rows.forEach((r, k) => r.forEach((c, i) => c && draw(page, c, x(i), 560 - 16 * k, size)))
  const cover = b.doc.addPage([792, 612])
  draw(cover, 'Harbor Point Shops', 60, 400, 28)
  draw(cover, 'Offering memorandum (fictional sample data)', 60, 370, 12)
  draw(headedPage(b.doc, draw, 'Location', 2), 'A fictional neighborhood center used to test the PDF import.', 50, 540, 10)
  harborRentRoll(headedPage(b.doc, draw, 'Rent Roll', 3), draw)

  const comps = ['Alder Court', 'Birch Landing', 'Cedar Wharf', 'Dogwood Place', 'Elm Yard'].map((name, i) => [
    String(i + 1),
    name,
    String(80 + 20 * i),
    int(60_000 + 15_000 * i),
    '750',
    `$${int(20_000_000 + 5_000_000 * i)}`,
    '$250,000',
    `$${(2.1 + i / 10).toFixed(2)}`,
    `5.${i}0%`,
    String(2008 + i),
  ])
  const labels = ['Comp', 'Name', 'Units', 'RSF', 'Ave Unit SF', 'Sale Price', '$/Unit', 'Rent / SF', 'Cap Rate', 'Built']
  grid(headedPage(b.doc, draw, 'Sale Comparables', 4), [labels, ...comps], (i) => 40 + 72 * i, 8)

  const years = Array.from({ length: 12 }, (_, i) => i)
  const grown = (label: string, first: number) => [label, ...years.map((i) => int(first * 1.03 ** i))]
  const proForma = [
    ['Period', ...years.map((i) => `Year ${i + 1}`)],
    grown('Gross Potential Rent', 366_000),
    grown('Total Income', 480_000),
    grown('Real Estate Taxes', 52_000),
    grown('Insurance', 11_000),
    grown('Repairs', 24_000),
    grown('Total Operating Expenses', 120_000),
    grown('Net Operating Income', 360_000),
  ]
  grid(headedPage(b.doc, draw, 'Pro Forma', 5), proForma, (i) => (i ? 92 + 54 * i : 30), 7)
  return b.doc.save()
}

/** The same rent roll in a Type 3 font whose characters are ten times the stated size, set slightly apart, with gaps for spaces. */
async function harborType3() {
  const { doc, font } = await book('Harbor Point Shops')
  const { context } = doc
  const em = 2048
  const codes = Array.from({ length: 94 }, (_, i) => i + 33)
  const width = (code: number) => Math.round(font.widthOfTextAtSize(String.fromCharCode(code), 1) * em)
  const hex = (n: number, digits: number) => n.toString(16).padStart(digits, '0')
  const unicode = codes.map((c) => `<${hex(c, 2)}> <${hex(c, 4)}>`).join(' ')
  const cmap =
    '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /T3 def 1 begincodespacerange <00> <ff> endcodespacerange ' +
    `${codes.length} beginbfchar ${unicode} endbfchar endcmap end end`
  const type3 = context.register(
    context.obj({
      Type: 'Font',
      Subtype: 'Type3',
      FontBBox: [0, -450, em, 1560],
      FontMatrix: [10 / em, 0, 0, 10 / em, 0, 0],
      FirstChar: codes[0],
      LastChar: codes[codes.length - 1],
      Widths: codes.map(width),
      Encoding: { Type: 'Encoding', Differences: [codes[0], ...codes.map((c) => PDFName.of(`g${c}`))] },
      CharProcs: Object.fromEntries(codes.map((c) => [`g${c}`, context.register(context.stream(`${width(c)} 0 d0 100 0 ${width(c) - 200} 1000 re f`))])),
      Resources: {},
      ToUnicode: context.register(context.stream(cmap)),
    }),
  )
  const draw: Draw = (page, text, x, y, size) => {
    page.node.setFontDictionary(PDFName.of('T3'), type3)
    const shown = [...text].map((c) => (c === ' ' ? '-2780' : `<${hex(c.charCodeAt(0), 2)}> -250`)).join(' ')
    page.pushOperators(beginText(), setFontAndSize('T3', size / 10), setTextMatrix(1, 0, 0, 1, x, y), PDFOperator.of(PDFOperatorNames.ShowTextAdjusted, [`[${shown}]`]), endText())
  }
  draw(headedPage(doc, draw, 'Location', 1), 'A fictional neighborhood center.', 50, 540, 10)
  harborRentRoll(headedPage(doc, draw, 'Rent Roll', 2), draw)
  return doc.save()
}

// ---- Quarry Lane Apartments: annual totals only, income and expenses side by side, with invented figures ----

const QUARRY_INCOME: [string, number, number, number][] = [
  ['Gross Potential Rent', 1_390_000, 1_902_000, 1_944_000],
  ['Loss to Lease', -20_000, -31_500, -36_000],
  ['Vacancy and Bad Debt', -64_000, -82_000, -88_200],
  ['Rent Concessions', -18_500, -14_000, -9_800],
  ['Total Rental Income', 1_287_500, 1_774_500, 1_810_000],
  ['Utility Reimbursements', 40_000, 55_200, 57_600],
  ['Garage Income', 21_000, 29_400, 30_400],
  ['Total Other Income', 61_000, 84_600, 88_000],
  ['Gross Revenue', 1_348_500, 1_859_100, 1_898_000],
  ['Credit Loss Allowance', -6_500, -9_100, -10_000],
  ['Total Effective Gross Revenue', 1_342_000, 1_850_000, 1_888_000],
]
const QUARRY_EXPENSES: [string, number, number, number][] = [
  ['Maintenance and Repairs', 60_000, 84_000, 87_500],
  ['Unit Turns', 22_000, 30_500, 31_000],
  ['Office and Admin', 18_000, 24_600, 25_200],
  ['Payroll', 131_000, 178_000, 183_300],
  ['Utilities', 72_000, 99_400, 103_000],
  ['Real Estate Taxes', 168_000, 231_000, 238_000],
  ['Insurance', 37_000, 52_500, 56_000],
  ['Management Fee', 40_260, 55_500, 56_640],
  ['Total Operating Expenses', 548_260, 755_500, 780_640],
]
const QUARRY_NOI: [string, number, number, number] = ['NET OPERATING INCOME', 793_740, 1_094_500, 1_107_360]

async function quarry() {
  const { doc, font } = await book('Quarry Lane Apartments')
  const draw: Draw = (page, text, x, y, size) => page.drawText(text, { x, y, size, font })
  const right: Draw = (page, text, x, y, size) => draw(page, text, x - font.widthOfTextAtSize(text, size), y, size)
  const page = () => doc.addPage([792, 612])
  /** Letters drawn one by one and set apart, as some memoranda print their headings. */
  const GAP = 0.7
  const spacedWidth = (s: string, size: number) => [...s].reduce((w, c) => w + font.widthOfTextAtSize(c, size) + GAP, -GAP)
  const spaced: Draw = (p, text, x, y, size) => {
    for (const c of text) {
      if (c !== ' ') draw(p, c, x, y, size)
      x += font.widthOfTextAtSize(c, size) + GAP
    }
  }
  const cover = page()
  draw(cover, 'Quarry Lane Apartments', 60, 400, 28)
  draw(cover, 'Offering memorandum (fictional sample data)', 60, 370, 12)

  // A unit mix: rows of numbers like a rent roll's, under column names that aren't a rent roll's, and a line that could be a heading or a wrapped end.
  const mix = page()
  draw(mix, 'The Residences', 40, 560, 16)
  ;['Style', 'Count', 'Size', 'Asking', 'Per Year'].forEach((h, k) => (k ? right(mix, h, 100 + 90 * k, 538, 9) : draw(mix, h, 40, 538, 9)))
  ;['Alder', 'Birch', 'Cedar', 'Dogwood', 'Elm', 'Fir'].forEach((plan, i) => {
    const y = 520 - 18 * (i < 3 ? i : i + 1)
    draw(mix, plan, 40, y, 9)
    ;[String(12 + i), int(610 + 95 * i), `$${int(1450 + 120 * i)}`, `$${int(17_400 + 1440 * i)}`].forEach((v, k) => right(mix, v, 190 + 90 * k, y, 9))
    if (i === 2) draw(mix, 'Two-bedroom homes', 40, y - 18, 9)
  })

  const t12 = page()
  spaced(t12, 'PROPERTY FINANCES', 40, 575, 8)
  draw(t12, 'Income and Expense History (fictional sample data)', 40, 545, 16)
  const rows = (p: PDFPage, x: number, top: number, list: [string, number, number, number][]) =>
    list.forEach(([label, ...values], i) => {
      draw(p, label, x, top - 18 * i, 8)
      values.forEach((v, k) => right(p, v < 0 ? `(${int(-v)})` : int(v), x + 205 + 73 * k, top - 18 * i, 8))
    })
  for (const x of [30, 410]) {
    spaced(t12, 'ACCOUNT', x, 500, 7)
    ;['2023 (MAY-DEC)', '2024', "T12 SEP '25"].forEach((h, k) => spaced(t12, h, x + 205 + 73 * k - spacedWidth(h, 7), 500, 7))
  }
  rows(t12, 30, 480, QUARRY_INCOME)
  rows(t12, 410, 480, QUARRY_EXPENSES)
  rows(t12, 410, 308, [QUARRY_NOI])
  draw(t12, 'Quarry Lane Apartments | Sampletown, RI', 40, 100, 8)
  spaced(t12, 'FICTIONAL SAMPLE', 430, 100, 8)
  spaced(t12, 'NOT AN OFFERING', 600, 100, 8)

  // The same kind of statement with no T-12 column: never read as one.
  const years = page()
  draw(years, 'Operating Statements', 40, 570, 16)
  draw(years, 'Line item', 40, 540, 8)
  ;['2023', '2024', 'Pro Forma'].forEach((h, k) => right(years, h, 245 + 73 * k, 540, 8))
  rows(years, 40, 522, [...QUARRY_INCOME, ...QUARRY_EXPENSES, QUARRY_NOI])
  return doc.save()
}

// ---- A scan: one gray picture with bars where the text would be ----

async function scanned() {
  const [w, h] = [306, 396]
  const raw = Buffer.alloc((w + 1) * h, 250)
  for (let y = 0; y < h; y++) {
    raw[y * (w + 1)] = 0
    if (y > 40 && y % 12 < 5) for (let x = 25; x < w - 25; x++) if (x % 45 < 32) raw[y * (w + 1) + 1 + x] = 90
  }
  const doc = await PDFDocument.create()
  doc.setTitle('Scanned rent roll (fictional sample data)')
  doc.setCreationDate(new Date('2026-10-04T00:00:00Z'))
  doc.setModificationDate(new Date('2026-10-04T00:00:00Z'))
  const image = await doc.embedPng(png(w, h, raw))
  doc.addPage([612, 792]).drawImage(image, { x: 0, y: 0, width: 612, height: 792 })
  return doc.save()
}

/** An 8-bit grayscale PNG from filtered scanlines. */
function png(width: number, height: number, scanlines: Buffer): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    let crc = 0xffffffff
    for (const byte of body) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8)
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4)
    return out
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(scanlines)), chunk('IEND', Buffer.alloc(0))])
}

for (const [name, bytes] of [
  ['fernhill-commons-om.pdf', await fernhill()],
  ['atwells-retail-row-om.pdf', await atwells()],
  ['scanned-rent-roll.pdf', await scanned()],
  ['harbor-point-om.pdf', await harbor()],
  ['harbor-point-type3.pdf', await harborType3()],
  ['quarry-lane-om.pdf', await quarry()],
] as const) {
  writeFileSync(`${OUT}/${name}`, bytes)
  console.log(`Wrote ${OUT}/${name} (${Math.round(bytes.length / 1024)} KB)`)
}
