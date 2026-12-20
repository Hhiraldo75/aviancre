import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { loadPdfjs, openPdf, type PdfAssets, type PdfDocument } from './read'

/**
 * pdf.js in the browser: its worker, fonts and character maps come from this
 * site (`pdfjsAssets` in vite.config.ts), never from a CDN, and the PDF stays
 * in the page's memory.
 */

const ROOT = `${import.meta.env.BASE_URL}pdfjs/`
const ASSETS: PdfAssets = {
  cMapUrl: `${ROOT}cmaps/`,
  standardFontDataUrl: `${ROOT}standard_fonts/`,
  wasmUrl: `${ROOT}wasm/`,
  iccUrl: `${ROOT}iccs/`,
}

export async function openPdfInBrowser(bytes: Uint8Array): Promise<PdfDocument> {
  const pdfjs = await loadPdfjs()
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  return openPdf(bytes, ASSETS)
}

/** Draws a page at the given width in CSS pixels. Returns a cancel function. */
export function drawPage(doc: PdfDocument, pageNumber: number, canvas: HTMLCanvasElement, width: number): () => void {
  let cancelled = false
  let stop = () => {}
  void (async () => {
    const page = await doc.getPage(pageNumber)
    if (cancelled) return
    const scale = (width / page.getViewport({ scale: 1 }).width) * Math.min(2, window.devicePixelRatio || 1)
    const viewport = page.getViewport({ scale })
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    const task = page.render({ canvas, viewport })
    stop = () => task.cancel()
    await task.promise
  })().catch(() => {
    // A cancelled or undrawable page keeps its blank thumbnail; its text preview still shows.
  })
  return () => {
    cancelled = true
    stop()
  }
}
