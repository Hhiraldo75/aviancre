import { pageGlyphs, singleCharacters, sizeFactor, splitRuns } from './glyphs'

/**
 * Reads a PDF's text with positions, page by page, with pdf.js. pdf.js is
 * loaded only when a PDF is opened, so it stays out of the main bundle. Runs in
 * the browser (see browser.ts for its worker and thumbnails) and in Node; the
 * file is read in memory and never sent anywhere.
 */

/** One run of text. Coordinates are points from the page's top left; `y` is the baseline. */
export interface PdfText {
  text: string
  x: number
  x2: number
  y: number
  /** Font size. */
  size: number
}

export interface PdfPage {
  /** 1-based page number. */
  page: number
  width: number
  height: number
  items: PdfText[]
  /** The page shows a picture but (almost) no text: a scan, which needs OCR. */
  scanned: boolean
  /** Runs of sideways text that were left out. */
  rotated: number
}

/** Where pdf.js finds its character maps, fonts and decoders: our own site in the browser, node_modules in Node. */
export interface PdfAssets {
  cMapUrl: string
  standardFontDataUrl: string
  wasmUrl: string
  iccUrl: string
}

export const isPdf = (fileName: string) => fileName.toLowerCase().endsWith('.pdf')

/** Pages with at least this many runs holding a digit may have a table, so their runs are cut at cell gaps. */
const TABLE_MIN_NUMBERS = 10

/** Below this many characters a page with a picture counts as scanned (page numbers and stamps aside). */
const SCANNED_MAX_CHARS = 40

export const loadPdfjs = () => import('pdfjs-dist/legacy/build/pdf.mjs')

/** Opens a PDF. The caller destroys it (`doc.loadingTask.destroy()`) when done. */
export async function openPdf(bytes: Uint8Array, assets: PdfAssets) {
  const pdfjs = await loadPdfjs()
  try {
    // pdf.js takes over the buffer it is given, so it gets a copy.
    return await pdfjs.getDocument({ ...assets, data: bytes.slice(), cMapPacked: true, verbosity: pdfjs.VerbosityLevel.ERRORS }).promise
  } catch (err) {
    const name = err instanceof Error ? err.name : ''
    if (name === 'PasswordException') throw new Error('This PDF is password-protected. Save a copy without the password and open that.')
    if (name === 'InvalidPDFException') throw new Error('This file is damaged or is not a PDF.')
    throw err
  }
}

export type PdfDocument = Awaited<ReturnType<typeof openPdf>>

export async function readPage(doc: PdfDocument, pageNumber: number): Promise<PdfPage> {
  const pdfjs = await loadPdfjs()
  const page = await doc.getPage(pageNumber)
  const viewport = page.getViewport({ scale: 1 })
  const content = await page.getTextContent()
  const byFont = new Map<string, PdfText[]>()
  let rotated = 0
  let chars = 0
  for (const item of content.items) {
    if (!('str' in item) || !item.str.trim()) continue
    chars += item.str.trim().length
    const [a, b, , , x, y] = pdfjs.Util.transform(viewport.transform, item.transform) as number[]
    const size = Math.hypot(a, b)
    if (Math.abs(b) > 0.05 * size || a < 0) {
      rotated++
      continue
    }
    byFont.set(item.fontName, [...(byFont.get(item.fontName) ?? []), { text: clean(item.str), x, x2: x + item.width, y, size }])
  }
  // Fonts that state a size far from the one they are drawn at are measured together: one with a few wide capitals says little.
  const fonts = [...byFont.values()]
  const misfits = fonts.filter((runs) => sizeFactor(runs) !== 1)
  const factor = sizeFactor(misfits.flat())
  const resized = misfits.flat().map((t) => ({ ...t, size: t.size * factor }))
  const items = fonts.filter((runs) => !misfits.includes(runs)).flat()
  const { OPS } = pdfjs
  const cut = resized.length > 0 || items.filter((t) => /\d/.test(t.text)).length >= TABLE_MIN_NUMBERS
  const sparse = chars < SCANNED_MAX_CHARS
  // The operators decode the page's pictures too, so only pages that need them pay for it.
  const operators = cut || sparse ? await page.getOperatorList() : null
  const pictures: number[] = [OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject]
  const scanned = sparse && operators !== null && operators.fnArray.some((fn: number) => pictures.includes(fn))
  const glyphs = cut && operators ? pageGlyphs(operators, OPS, viewport.transform, (font) => (page.commonObjs.has(font) ? (page.commonObjs.get(font)?.fontMatrix?.[0] ?? 0.001) : 0.001)) : null
  const runs = glyphs ? [...splitRuns(items, glyphs), ...singleCharacters(resized, glyphs)] : items
  page.cleanup()
  return { page: pageNumber, width: viewport.width, height: viewport.height, items: runs, scanned, rotated }
}

/** Every page's text. `onPage` reports progress. */
export async function readPages(doc: PdfDocument, onPage?: (done: number, total: number) => void): Promise<PdfPage[]> {
  const pages: PdfPage[] = []
  for (let n = 1; n <= doc.numPages; n++) {
    pages.push(await readPage(doc, n))
    onPage?.(n, doc.numPages)
  }
  return pages
}

/** Plain spaces, hyphens for minus signs, and no ligatures, so the cell parsers see what a CSV would hold. */
const clean = (s: string) =>
  s
    .replace(/[\u00a0\u2000-\u200a\u202f]/g, ' ')
    .replace(/[\u00ad\u200b\ufeff]/g, '')
    .replace(/\u2212/g, '-')
    .replace(/\ufb01/g, 'fi')
    .replace(/\ufb02/g, 'fl')
    .replace(/\ufb00/g, 'ff')

/** "12-14, 16" → [12, 13, 14, 16]. Throws on anything else, or a page the file doesn't have. */
export function parsePageList(s: string, pageCount: number): number[] {
  const pages = new Set<number>()
  for (const part of s.split(',').map((p) => p.trim()).filter(Boolean)) {
    const m = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(part)
    const from = m ? Number(m[1]) : NaN
    const to = m?.[2] ? Number(m[2]) : from
    if (!m || from < 1 || to < from) throw new Error(`"${part}" is not a page or a range of pages. Use e.g. 12-14 or 12,15.`)
    if (to > pageCount) throw new Error(`The PDF has ${pageCount} page${pageCount === 1 ? '' : 's'}; page ${to} doesn't exist.`)
    for (let p = from; p <= to; p++) pages.add(p)
  }
  if (!pages.size) throw new Error('No pages given. Use e.g. 12-14 or 12,15.')
  return [...pages].sort((a, b) => a - b)
}
