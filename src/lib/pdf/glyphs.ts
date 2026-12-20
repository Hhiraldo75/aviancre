import type { PdfText } from './read'

/**
 * Where each character of a page sits, from its drawing operators. pdf.js's own
 * text runs swallow gaps up to 0.6 × the font size as one space, which is also
 * how far apart narrow table columns are ("735" and "Occupied"). `splitRuns`
 * uses the real gaps to cut such runs apart.
 */

export interface Glyph {
  text: string
  x: number
  x2: number
  y: number
}

type Matrix = number[]
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]
const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
]

/** A matrix argument: six numbers, or one array of six. */
const matrixOf = (args: unknown): Matrix | null => {
  const a = args as ArrayLike<unknown> | null
  const m = Array.from((a && typeof a[0] !== 'number' ? a[0] : a) as ArrayLike<number>)
  return m.length >= 6 && m.every((n) => typeof n === 'number') ? m : null
}

export interface Operators {
  fnArray: ArrayLike<number>
  argsArray: ArrayLike<unknown>
}

/**
 * Every visible character with its place on the page (points from the top left).
 * Sideways text is skipped. `glyphUnit` is the size of a font's width unit:
 * 1/1000 of the font size, except in Type 3 fonts, which set their own.
 */
export function pageGlyphs({ fnArray, argsArray }: Operators, OPS: Record<string, number>, viewport: Matrix, glyphUnit: (font: string) => number = () => 0.001): Glyph[] {
  let s = { ctm: viewport, unit: 0.001, text: IDENTITY, x: 0, y: 0, lineX: 0, lineY: 0, size: 0, leading: 0, charSpacing: 0, wordSpacing: 0, scale: 1, rise: 0 }
  const stack: (typeof s)[] = []
  const out: Glyph[] = []
  const move = (dx: number, dy: number) => {
    s.x = s.lineX += dx
    s.y = s.lineY += dy
  }
  for (let i = 0; i < fnArray.length; i++) {
    const args = argsArray[i] as unknown[] | null
    const n = (args?.[0] ?? 0) as number
    switch (fnArray[i]) {
      case OPS.save:
        stack.push({ ...s })
        break
      case OPS.restore:
      case OPS.paintFormXObjectEnd:
        s = stack.pop() ?? s
        break
      case OPS.paintFormXObjectBegin:
        stack.push({ ...s })
        if (args?.[0]) s.ctm = multiply(s.ctm, matrixOf(args) ?? IDENTITY)
        break
      case OPS.transform:
        s.ctm = multiply(s.ctm, matrixOf(args) ?? IDENTITY)
        break
      case OPS.beginText:
        Object.assign(s, { text: IDENTITY, x: 0, y: 0, lineX: 0, lineY: 0 })
        break
      case OPS.setTextMatrix:
        Object.assign(s, { text: matrixOf(args) ?? IDENTITY, x: 0, y: 0, lineX: 0, lineY: 0 })
        break
      case OPS.setFont:
        s.size = args?.[1] as number
        s.unit = glyphUnit(args?.[0] as string)
        break
      case OPS.setGState:
        for (const [key, value] of (args?.[0] ?? []) as [string, unknown][]) {
          if (key !== 'Font') continue
          const [font, size] = value as [string, number]
          s.size = size
          s.unit = glyphUnit(font)
        }
        break
      case OPS.setCharSpacing:
        s.charSpacing = n
        break
      case OPS.setWordSpacing:
        s.wordSpacing = n
        break
      case OPS.setHScale:
        s.scale = n / 100
        break
      case OPS.setTextRise:
        s.rise = n
        break
      case OPS.setLeading:
        s.leading = -n
        break
      case OPS.setLeadingMoveText:
        s.leading = args?.[1] as number
        move(n, args?.[1] as number)
        break
      case OPS.moveText:
        move(n, args?.[1] as number)
        break
      case OPS.nextLine:
        move(0, s.leading)
        break
      case OPS.showText: {
        const m = multiply(s.ctm, s.text)
        const level = Math.abs(m[1]) <= 0.05 * Math.abs(m[0]) && m[0] > 0
        for (const g of (args?.[0] ?? []) as (number | { unicode: string; width: number; isSpace: boolean } | null)[]) {
          if (g === null) continue
          if (typeof g === 'number') {
            s.x -= (g / 1000) * s.size * s.scale
            continue
          }
          const width = g.width * s.unit * s.size * s.scale
          if (level && g.unicode.trim()) {
            const at = (x: number) => m[0] * x + m[2] * (s.y + s.rise) + m[4]
            out.push({ text: g.unicode, x: at(s.x), x2: at(s.x + width), y: m[1] * s.x + m[3] * (s.y + s.rise) + m[5] })
          }
          s.x += width + (s.charSpacing + (g.isSpace ? s.wordSpacing : 0)) * s.scale
        }
        break
      }
    }
  }
  return out
}

/** A gap this wide (× font size) ends a cell; a typewriter font's own spaces are 0.6 wide, so it needs more. */
const CELL_GAP = 0.5
const CELL_GAP_MONOSPACED = 0.95

/** An average character's width, as a share of the font size. */
const TYPICAL_WIDTH = 0.55

/**
 * How many times larger than its stated size a font's text really is. Type 3
 * fonts (some exported PDFs) can draw 10-point text at
 * "size 1", so every gap would look like a column. 1 when the widths are plausible.
 * Spaces aren't counted: pdf.js scatters them when the size is wrong.
 */
export function sizeFactor(runs: { text: string; x: number; x2: number; size: number }[]): number {
  const chars = runs.reduce((n, t) => n + t.text.replace(/\s/g, '').length * t.size, 0)
  const ratio = chars ? runs.reduce((n, t) => n + t.x2 - t.x, 0) / chars : TYPICAL_WIDTH
  return ratio > 1.5 || ratio < 0.15 ? ratio / TYPICAL_WIDTH : 1
}

const letters = (s: string) => s.normalize('NFKC').replace(/\s/g, '')

/** The page's characters by rounded baseline, and those lying on a run. */
function glyphIndex(glyphs: Glyph[]) {
  const byLine = new Map<number, Glyph[]>()
  for (const g of glyphs) {
    const k = Math.round(g.y)
    byLine.set(k, [...(byLine.get(k) ?? []), g])
  }
  return (item: PdfText): Glyph[] => {
    const row = Math.round(item.y)
    return [row - 1, row, row + 1]
      .flatMap((k) => byLine.get(k) ?? [])
      .filter((g) => Math.abs(g.y - item.y) <= 0.3 * item.size && g.x >= item.x - 0.5 && g.x2 <= item.x2 + 0.5)
      .sort((a, b) => a.x - b.x)
  }
}

/** Runs whose spaces pdf.js guessed from a wrong font size ("1 ,2 3 4"), as their separate characters: `pageLines` joins them by their real gaps. */
export function singleCharacters(items: PdfText[], glyphs: Glyph[]): PdfText[] {
  const on = glyphIndex(glyphs)
  return items.flatMap((item) => {
    const inside = on(item)
    return letters(inside.map((g) => g.text).join('')) === letters(item.text) ? inside.map((g) => ({ ...item, text: g.text, x: g.x, x2: g.x2 })) : [item]
  })
}

/** pdf.js's runs, cut wherever the characters in them are a cell's width apart. A run whose characters can't be matched stays whole. */
export function splitRuns(items: PdfText[], glyphs: Glyph[]): PdfText[] {
  const on = glyphIndex(glyphs)
  return items.flatMap((item) => {
    if (!/\s/.test(item.text.trim())) return [item]
    const inside = on(item)
    if (letters(inside.map((g) => g.text).join('')) !== letters(item.text)) return [item]
    const widths = inside.map((g) => g.x2 - g.x)
    const monospaced = inside.length >= 5 && Math.max(...widths) - Math.min(...widths) < 0.02 * item.size
    const limit = (monospaced ? CELL_GAP_MONOSPACED : CELL_GAP) * item.size
    const out: PdfText[] = []
    let from = 0
    // Walks the run's words alongside the characters, so spaces stay as pdf.js read them.
    for (const word of item.text.trim().split(/\s+/)) {
      let to = from
      let seen = ''
      while (to < inside.length && seen.length < letters(word).length) seen += letters(inside[to++].text)
      const x = inside[from].x
      const x2 = inside[to - 1].x2
      const last = out[out.length - 1]
      if (last && x - last.x2 <= limit) {
        last.text += ` ${word}`
        last.x2 = x2
      } else out.push({ ...item, text: word, x, x2 })
      from = to
    }
    return out
  })
}
