/**
 * Writes the fictional offering-memorandum PDFs the PDF import is tested on,
 * from the public samples. Run it again only after changing a sample:
 *
 *   npx vite-node scripts/make-sample-om-pdfs.ts
 *
 *   docs/samples/fernhill-commons-om.pdf     cover, narrative, unit rent roll (4 pages), T-12 (2 pages), annual summary
 *   docs/samples/atwells-retail-row-om.pdf   cover with narrative, commercial rent roll
 *   docs/samples/scanned-rent-roll.pdf       one image and no text
 *
 * The tables have what makes real ones awkward: headers repeated on each page,
 * headings over two columns, wrapped cells, "$" set apart from its number,
 * (negatives), dashes for zero, a totals row, running headers and footers.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib'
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
] as const) {
  writeFileSync(`${OUT}/${name}`, bytes)
  console.log(`Wrote ${OUT}/${name} (${Math.round(bytes.length / 1024)} KB)`)
}
