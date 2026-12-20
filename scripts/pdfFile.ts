/** Opens a PDF from disk for the command line, with pdf.js's fonts and character maps from node_modules. */
import { createRequire } from 'node:module'
import { dirname } from 'node:path'
import { openPdf, readPages, type PdfAssets, type PdfPage } from '../src/lib/pdf/read'

const root = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))
const ASSETS: PdfAssets = {
  cMapUrl: `${root}/cmaps/`,
  standardFontDataUrl: `${root}/standard_fonts/`,
  wasmUrl: `${root}/wasm/`,
  iccUrl: `${root}/iccs/`,
}

export async function readPdfPages(bytes: Uint8Array): Promise<PdfPage[]> {
  const doc = await openPdf(bytes, ASSETS)
  try {
    return await readPages(doc)
  } finally {
    await doc.loadingTask.destroy()
  }
}
