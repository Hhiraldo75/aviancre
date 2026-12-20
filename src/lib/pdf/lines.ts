import type { PdfPage, PdfText } from './read'

/** Page text as lines of fragments (a fragment is the text of one cell, or part of one). Shared by the page suggestions and the table rebuild. */

export type Fragment = PdfText

export interface Line {
  page: number
  /** 1-based line on the page, from the top. */
  line: number
  y: number
  size: number
  fragments: Fragment[]
}

/** An amount, percentage or date: "$1,234", "(1,234)", "3.0%", "$24.00/SF", "3/1/2015", "2026-09-30", "-". */
const VALUE =
  /^(?:\(?-?\$?\s*\(?(?:\d[\d,]*\.?\d*|\.\d+)\)?%?\)?(?:\s*(?:\/|per)\s*(?:sf|mo|yr|month|year)\S*)*|\d{1,2}\/\d{1,2}\/\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}[- ][A-Za-z]{3}[- ]\d{2,4}|[A-Za-z]{3,9}\.? \d{1,2}, ?\d{4}|\$?[-–—])$/i
export const isValue = (s: string) => VALUE.test(s.trim())
export const isDateText = (s: string) => /^(\d{1,2}\/\d{1,2}\/\d{2,4}|\d{4}-\d{2}-\d{2})$/.test(s.trim())

/** Words closer than this (× font size) are one fragment. */
const WORD_GAP = 0.5
/** Two numbers side by side are separate cells even when the gap is as small as this. */
const VALUE_GAP = 0.2

/** Splits runs pdf.js merged: on two or more spaces, and between numbers ("1,234 (2,345)"). Positions inside a run are by character count. */
function split(item: PdfText): PdfText[] {
  const tokens = item.text.trim().split(/\s+/)
  // "2 0 2 4" is a heading's year with its digits set apart, not four numbers.
  const numbers = tokens.length > 1 && !/^(1 9|2 0) \d \d$/.test(tokens.join(' ')) && tokens.every((t) => isValue(t) && /\d/.test(t))
  const pattern = numbers ? /\S+/g : /\S+(?:\s\S+)*/g
  const per = (item.x2 - item.x) / Math.max(1, item.text.length)
  return [...item.text.matchAll(pattern)].map((m) => ({ ...item, text: m[0], x: item.x + m.index * per, x2: item.x + (m.index + m[0].length) * per }))
}

export function pageLines(page: PdfPage): Line[] {
  const items = page.items.flatMap(split).sort((a, b) => a.y - b.y || a.x - b.x)
  const groups: PdfText[][] = []
  for (const item of items) {
    const last = groups[groups.length - 1]
    if (last && item.y - last[0].y <= 0.35 * Math.max(item.size, last[0].size)) last.push(item)
    else groups.push([item])
  }
  return groups.map((group, i) => {
    const fragments: Fragment[] = []
    for (const item of group.sort((a, b) => a.x - b.x)) {
      const last = fragments[fragments.length - 1]
      const gap = last ? item.x - last.x2 : 0
      // An accounting "$" at the left of its column belongs to the amount after it.
      if (last && last.text === '$' && isValue(item.text)) fragments[fragments.length - 1] = { ...item, text: `$${item.text}` }
      else if (last && item.text !== '$' && gap < (isValue(last.text) && isValue(item.text) ? VALUE_GAP : WORD_GAP) * item.size) {
        last.text += (gap > 0.08 * item.size ? ' ' : '') + item.text
        last.x2 = Math.max(last.x2, item.x2)
      } else fragments.push({ ...item })
    }
    return { page: page.page, line: i + 1, y: group[0].y, size: Math.max(...group.map((g) => g.size)), fragments }
  })
}

export const lineText = (l: Line) => l.fragments.map((f) => f.text).join(' ')
export const valueCount = (l: Line) => l.fragments.filter((f) => isValue(f.text)).length
