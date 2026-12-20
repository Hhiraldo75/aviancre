import { isT12Label, parseMonth } from '../t12Read'
import { isValue, lineText, pageLines, valueCount } from './lines'
import type { PdfPage } from './read'
import type { PdfTableKind } from './table'

/**
 * Which pages of an offering memorandum look like the rent roll or the T-12:
 * the words they use, how much of the page is numbers, and whether rows repeat
 * the same shape. Suggestions only; the analyst picks the pages.
 */

export interface PageScore {
  page: number
  scanned: boolean
  /** 0 to 1. */
  rentRoll: number
  t12: number
  /** 0 to 1: an operating statement with no monthly columns but a column of totals labeled T-12. Suggested only when no page is monthly. */
  t12Annual: number
  /** An operating statement with neither monthly columns nor a T-12 column, which the T-12 import can't use. */
  annualOnly: boolean
  /** First words of the page, for a list without thumbnails. */
  preview: string
}

const RENT_ROLL_WORDS = [
  /\brent roll\b/,
  /\b(tenant|resident|lessee)\b/,
  /\b(suite|unit|apt)\b/,
  /\b(sf|sq\.? ?ft|square feet|rsf)\b/,
  /\b(expir\w*|lease (end|start|term)|commence\w*|move.?in)\b/,
  /\brent\b/,
  /\b(vacant|occupied)\b/,
]
const T12_WORDS = [
  /\b(t.?12|trailing.?(12|twelve)|(12|twelve).?month|operating statement|income statement)\b/,
  /\bnet operating income|\bnoi\b/,
  /\bexpenses\b/,
  /\b(total|rental|gross) (income|revenue|potential)/,
  /\b(real estate|property) tax(es)?\b/,
  /\binsurance\b/,
  /\b(repairs|utilities|management fee)/,
]

/** What a rent roll says that a table of sales, comparables or a unit mix doesn't: who leases, or until when. */
const LEASE_WORDS = [RENT_ROLL_WORDS[0], RENT_ROLL_WORDS[1], RENT_ROLL_WORDS[4], /\bvacant\b/]
/** Tables with units, SF and rents that are never a rent roll, unless the page also speaks of leases. */
const OTHER_TABLES = /\b(comparables?|comps|cap rate|pro.?forma|unit mix|stacking plan)\b/
/** A pro forma's columns ("Year 1", "Yr 2"): as many amounts across as a T-12, but years. */
const YEAR_COLUMN = /^(year|yr)\.?\s*\d{1,2}$/i

const SUGGESTED = 0.55
/** A page running on from the table, perhaps with no header of its own. */
const CONTINUES = 0.4

export function scorePage(page: PdfPage): PageScore {
  const lines = pageLines(page)
  const all = lines.map(lineText).join('\n')
  const lower = all.toLowerCase()
  const fragments = lines.flatMap((l) => l.fragments)
  const numeric = fragments.length ? fragments.filter((f) => isValue(f.text)).length / fragments.length : 0
  const rows = lines.filter((l) => l.fragments.length >= 4 && valueCount(l) >= 2)
  // Rows of the most common length, give or take one cell left empty.
  const counts = rows.map((l) => l.fragments.length)
  const alike = Math.max(0, ...counts.map((n) => counts.filter((m) => Math.abs(m - n) <= 1).length))
  const shape = lines.length ? alike / lines.length : 0
  const months = Math.max(0, ...lines.map((l) => l.fragments.filter((f) => parseMonth(f.text)).length))
  const wide = rows.filter((l) => valueCount(l) >= 12).length
  const share = (words: RegExp[]) => words.filter((w) => w.test(lower)).length / words.length
  const table = alike < 3 ? 0 : 0.3 * Math.min(1, shape / 0.5) + 0.2 * Math.min(1, numeric / 0.5)
  const t12Words = share(T12_WORDS)
  const years = Math.max(0, ...lines.map((l) => l.fragments.filter((f) => YEAR_COLUMN.test(f.text)).length))
  const monthly = months >= 12 || (wide >= 3 && years < 3)
  const statement = !monthly && t12Words >= 0.5 && lines.filter((l) => valueCount(l) >= 1 && l.fragments.length >= 2).length >= 6
  const t12Column = lines.some((l) => l.fragments.length >= 2 && l.fragments.some((f) => isT12Label(f.text)))
  const leases = LEASE_WORDS.some((w) => w.test(lower))
  return {
    page: page.page,
    scanned: page.scanned,
    rentRoll: table && !monthly && years < 3 && (leases || !OTHER_TABLES.test(lower)) ? table + 0.5 * Math.min(1, share(RENT_ROLL_WORDS) / 0.7) * (t12Words > 0.5 || !leases ? 0.3 : 1) : 0,
    t12: monthly ? 0.3 + (months >= 12 ? 0.3 : 0.1) + 0.4 * Math.min(1, t12Words / 0.5) : 0,
    t12Annual: statement && t12Column ? t12Words : 0,
    annualOnly: statement && !t12Column,
    preview: all.replace(/\s+/g, ' ').slice(0, 90),
  }
}

const scoreOf = (s: PageScore, kind: PdfTableKind) => (kind === 't12' ? s.t12 : s.rentRoll)

/** The pages to preselect: the best page, and the pages of the same kind running on from it without a break. */
export function suggestPages(scores: PageScore[], kind: PdfTableKind): number[] {
  const value = scores.map((s) => scoreOf(s, kind))
  const at = value.indexOf(Math.max(0, ...value))
  if (at < 0 || value[at] < SUGGESTED) {
    const annual = kind === 't12' ? Math.max(0, ...scores.map((s) => s.t12Annual)) : 0
    return annual ? [scores.find((s) => s.t12Annual === annual)!.page] : []
  }
  let from = at
  let to = at
  while (from > 0 && value[from - 1] >= SUGGESTED) from--
  while (to + 1 < value.length && value[to + 1] >= CONTINUES) to++
  return scores.slice(from, to + 1).map((s) => s.page)
}

/** Why no page was suggested, when the file gives a reason. */
export function noSuggestionReason(scores: PageScore[], kind: PdfTableKind): string | null {
  const scanned = scores.filter((s) => s.scanned).map((s) => s.page)
  if (scores.length && scanned.length === scores.length) {
    return 'Every page of this PDF is a scanned image with no text to read, and there is no OCR here. Use /convert-rent-roll in Claude Code, which can read the pages itself.'
  }
  const annual = scores.filter((s) => s.annualOnly).map((s) => s.page)
  if (kind === 't12' && annual.length) {
    return (
      `Page${annual.length === 1 ? '' : 's'} ${annual.join(', ')}: an operating statement with annual totals only, none labeled T-12. ` +
      'A T-12 needs 12 monthly columns, or a column labeled T-12, TTM or trailing 12 months; calendar years, partial years and pro formas can’t stand in for it. Ask the broker for the monthly statement.'
    )
  }
  if (scanned.length) {
    return `Page${scanned.length === 1 ? '' : 's'} ${scanned.join(', ')}: scanned image${scanned.length === 1 ? '' : 's'} with no text to read. If the table is there, use /convert-rent-roll in Claude Code.`
  }
  return null
}
