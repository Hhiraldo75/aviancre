import type { AssetType, ISODate, Pct, SF, USD } from '../../types'
import { parseCSV } from '../csv'
import { fmt } from '../format'
import { isBlank, norm, parseDate, parseNumber, text, type Cell, type ImportIssue } from '../rentRollCells'
import { csvCellExact } from '../underwriting/report'
import { NOMINAL_PRICE } from './rules'

/**
 * Comps the analyst adds, by form or CSV. They live in this browser only
 * (`aviancre.userComps.v1`), apart from the city's snapshot, and there is no
 * field for a buyer or seller. One set of rules, `checkUserComp`, reads both a
 * form and a CSV row.
 */

/** What the income behind a cap rate is. Only in-place rates are compared. */
export type CapBasis = 'in-place' | 'pro-forma' | 'not-stated'
export const CAP_BASES: Record<CapBasis, string> = { 'in-place': 'In-place', 'pro-forma': 'Pro forma', 'not-stated': 'Not stated' }

/** A cap rate's label, before "Reported by [source]". */
export const capLabel = (basis: CapBasis) => (basis === 'not-stated' ? 'Cap rate, basis not stated' : `${CAP_BASES[basis]} cap rate`)

export const CLOSED_ONLY = 'Closed sales only: enter the price it sold for, never an asking price.'

/** A closed sale: an asking price isn't one. */
export interface UserComp {
  id: string
  /** Street address, with any unit; the city is apart. */
  address: string
  city: string
  type: AssetType
  saleDate: ISODate
  price: USD
  buildingSF?: SF
  /** What `buildingSF` measures; set whenever it is. Only gross compares with the city's figures. */
  sfBasis?: 'gross' | 'rentable'
  units?: number
  source: { name: string; url: string }
  /** The day the analyst read the source. */
  lookedUpAt: ISODate
  /** As published, never calculated here. */
  cap?: { rate: Pct; basis: CapBasis; source: string; url: string }
  /** The analyst confirmed the cap rate is for the city's sale, though the prices differ (see `priceGap`). */
  sameDeal?: true
  /** The analyst says it isn't the sale it looks like (see `findMatch`). */
  differentSale?: true
}

/** A comp before it is stored. */
export type UserCompEntry = Omit<UserComp, 'id'>

export const HOME_CITY = 'Providence'

export const COMP_TYPES: AssetType[] = ['multifamily', 'mixed-use', 'industrial', 'retail', 'office']

/** The CSV's columns, in order, and the form's fields. */
export const COMP_COLUMNS = {
  address: 'Address',
  city: 'City',
  type: 'Type',
  saleDate: 'Sale date',
  price: 'Price',
  buildingSF: 'Building SF',
  sfBasis: 'SF basis',
  units: 'Units',
  sourceName: 'Source name',
  sourceLink: 'Source link',
  lookedUp: 'Looked up',
  capRate: 'Cap rate',
  capBasis: 'Cap rate basis',
  capSource: 'Cap rate source',
  capLink: 'Cap rate link',
  sameDeal: 'Same deal',
  differentSale: 'Different sale',
} as const
export type CompField = keyof typeof COMP_COLUMNS
const FIELDS = Object.keys(COMP_COLUMNS) as CompField[]
/** The names a CSV is written with. A note in parentheses is ignored when it is read (`norm`). */
export const CSV_HEADER = FIELDS.map((f) => (f === 'price' ? `${COMP_COLUMNS.price} (closed sales only; no asking prices)` : COMP_COLUMNS[f]))
/** A file without one of these columns can't have a valid row. */
const REQUIRED_COLUMNS: CompField[] = ['address', 'type', 'saleDate', 'price', 'sourceName', 'sourceLink', 'lookedUp']

/** Published cap rates outside this are typos, or not cap rates. */
export const CAP_RANGE = { low: 0.02, high: 0.2 } as const
const MIN_BUILDING_SF = 100

export interface FieldIssue {
  field: CompField
  message: string
}

/** Today where the browser is, not in UTC, so an evening lookup isn't dated tomorrow. */
export const localToday = (): ISODate => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())

/** Single-spaced, without the apostrophe the export puts before a leading =, +, - or @. */
const clean = (c: Cell) => text(c).replace(/\s+/g, ' ').replace(/^'(?=[=+\-@])/, '')

const TYPE_NAMES: Record<string, AssetType> = { apartments: 'multifamily', apartment: 'multifamily', 'multi family': 'multifamily', ...Object.fromEntries(COMP_TYPES.map((t) => [t.replace('-', ' '), t])) }

const MADE_UP_HOST = /(^|\.)(example\.(com|org|net)|example|test|invalid|localhost)$/

/** Why a link can't be used; null when it can. Only http and https ever become a clickable link. */
export function linkProblem(link: string): string | null {
  let url: URL
  try {
    url = new URL(link)
  } catch {
    return `"${link}" isn't a link. Copy the whole address, starting with https://.`
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'The link must start with https:// or http://.'
  if (MADE_UP_HOST.test(url.hostname)) return `${url.hostname} is a made-up address, as in the template’s sample rows. Delete those rows, or use the real link.`
  if (!url.hostname.includes('.')) return `"${link}" isn't a public link.`
  return null
}

const UNIT_PART = /^(#|(unit|apt|apartment|ste|suite|fl|floor|rm|room)\b)/i
const COUNTRY_STATE_ZIP = /^(usa?|united states|(ri|rhode island)?\s*(\d{5}(-\d{4})?)?)$/i

/** The street part of an address, keeping a unit; a part naming another place is a problem, since the city has its own field. */
function streetOf(address: string, city: string): { street: string } | { extra: string } {
  const [street = '', ...rest] = address.split(',').map((s) => s.trim()).filter(Boolean)
  const units = rest.filter((p) => UNIT_PART.test(p))
  const extra = rest.find((p) => {
    const place = p.replace(/\s+(ri|rhode island)\b.*$/i, '')
    return !UNIT_PART.test(p) && !COUNTRY_STATE_ZIP.test(p) && norm(place) !== norm(city)
  })
  return extra ? { extra } : { street: [street, ...units].join(', ') }
}

const YES = /^(yes|y|true|x|1)$/i
const NO = /^(no|n|false|0)?$/i

/** Reads one comp, from a form or a CSV row; every problem names its field, and there is a comp only without any. */
export function checkUserComp(cell: (field: CompField) => Cell, today: ISODate): { comp?: UserCompEntry; issues: FieldIssue[] } {
  const issues: FieldIssue[] = []
  const fail = (field: CompField, message: string) => void issues.push({ field, message })
  const get = (field: CompField) => clean(cell(field))
  const required = (field: CompField) => {
    const v = get(field)
    if (!v) fail(field, `${COMP_COLUMNS[field]} is required.`)
    return v
  }
  const date = (field: CompField) => {
    if (!required(field)) return null
    const d = parseDate(get(field))
    if (!d || d < '1900') fail(field, `"${get(field)}" isn't a date. Write it as 2026-03-31 or 3/31/2026.`)
    else if (d > today) fail(field, `${fmt.date(d)} is in the future.`)
    else return d
    return null
  }
  /** A number of at least `min`; null when blank or wrong (reported). */
  const number = (field: CompField, min: number, whole = false) => {
    const n = parseNumber(get(field))
    if (n === null) return null
    if (n >= min && !get(field).endsWith('%') && (!whole || Number.isInteger(n))) return n
    fail(field, `${COMP_COLUMNS[field]} must be a ${whole ? 'whole ' : ''}number of at least ${fmt.int(min)}, got "${get(field)}".`)
    return null
  }
  const link = (field: CompField) => {
    const v = required(field)
    const problem = v ? linkProblem(v) : null
    if (problem) fail(field, problem)
    return v
  }

  const city = get('city').replace(/,?\s+(ri|rhode island)$/i, '') || HOME_CITY
  const typed = required('address')
  const at = streetOf(typed, city)
  if ('extra' in at) fail('address', `Write only the street address: "${at.extra}" goes in ${COMP_COLUMNS.city}, or doesn't belong here.`)
  else if (typed && !/[a-z]/i.test(at.street)) fail('address', `"${typed}" has no street name.`)

  const typeText = required('type')
  const type = TYPE_NAMES[norm(typeText).replace(/-/g, ' ')]
  if (typeText && !type) fail('type', `"${typeText}" isn't a type. Use ${COMP_TYPES.map((t) => fmt.label(t).toLowerCase()).join(', ')}.`)

  const saleDate = date('saleDate')
  const lookedUpAt = date('lookedUp')
  if (saleDate && lookedUpAt && lookedUpAt < saleDate) fail('lookedUp', `Looked up on ${fmt.date(lookedUpAt)}, before the sale on ${fmt.date(saleDate)}.`)

  const price = required('price') ? number('price', NOMINAL_PRICE) : null

  const buildingSF = number('buildingSF', MIN_BUILDING_SF)
  const units = number('units', 1, true)
  if (!get('buildingSF') && type === 'multifamily' && !get('units')) fail('units', 'Apartments need units, building SF, or both.')
  if (!get('buildingSF') && type !== 'multifamily') fail('buildingSF', `${COMP_COLUMNS.buildingSF} is required (only apartments can have units instead).`)
  const basisText = norm(get('sfBasis'))
  const sfBasis = /^(gross|gba)\b/.test(basisText) ? 'gross' : /^((net )?rentable|rsf|nra)\b/.test(basisText) ? 'rentable' : undefined
  if (get('buildingSF') && !sfBasis) fail('sfBasis', basisText ? `"${get('sfBasis')}" isn't an SF basis. Use gross or rentable.` : 'Say whether the building SF is gross or rentable.')

  const sourceName = required('sourceName')
  const sourceLink = link('sourceLink')

  // The rate, its basis, its source and its link come together or not at all.
  let cap: UserComp['cap']
  const basisCell = norm(get('capBasis')).replace(/-/g, ' ')
  if (get('capRate') || basisCell || get('capSource') || get('capLink')) {
    const rateText = required('capRate')
    const n = parseNumber(rateText)
    const rate = n === null ? NaN : Number((rateText.endsWith('%') ? n : n / 100).toFixed(6))
    if (rateText && !(rate >= CAP_RANGE.low && rate <= CAP_RANGE.high)) {
      const decimal = !rateText.endsWith('%') && n !== null && n > 0 && n < 1
      fail('capRate', decimal ? `"${rateText}" is unclear. Write 6.5 or 6.5% for a 6.5% cap rate.` : `Cap rate must be between ${fmt.pct(CAP_RANGE.low, 0)} and ${fmt.pct(CAP_RANGE.high, 0)}, got "${rateText}".`)
    }
    const basis: CapBasis = /^in ?place\b/.test(basisCell) ? 'in-place' : /^pro ?forma\b/.test(basisCell) ? 'pro-forma' : 'not-stated'
    if (!basisCell) fail('capBasis', 'Say whether the cap rate is in-place, pro forma or not stated.')
    else if (basis === 'not-stated' && basisCell !== 'not stated') fail('capBasis', `"${get('capBasis')}" isn't a cap rate basis. Use in-place, pro forma or not stated.`)
    const source = get('capSource')
    if (!source) fail('capSource', 'A cap rate needs the name of the source that published it.')
    let url = get('capLink')
    if (!url) fail('capLink', 'A cap rate needs a link to the source that published it.')
    else url = link('capLink')
    cap = { rate, basis, source, url }
  }

  const yes = (field: CompField) => {
    const v = get(field)
    if (!YES.test(v) && !NO.test(v)) fail(field, `"${v}" isn't yes or no.`)
    return YES.test(v)
  }
  const [sameDeal, differentSale] = [yes('sameDeal'), yes('differentSale')]
  if (sameDeal && differentSale) fail('sameDeal', 'A comp can’t be both the same deal and a different sale.')

  if (issues.length || !saleDate || !lookedUpAt || price === null || 'extra' in at) return { issues }
  return {
    issues,
    comp: {
      address: at.street,
      city: norm(city) === norm(HOME_CITY) ? HOME_CITY : city,
      type,
      saleDate,
      price,
      ...(buildingSF !== null ? { buildingSF, sfBasis } : {}),
      ...(units !== null ? { units } : {}),
      source: { name: sourceName, url: sourceLink },
      lookedUpAt,
      ...(cap ? { cap } : {}),
      ...(sameDeal ? { sameDeal } : {}),
      ...(differentSale ? { differentSale } : {}),
    },
  }
}

/** A comp as the text its form fields and CSV cells hold; `checkUserComp` reads it back unchanged. */
export function compCells(c: UserCompEntry): Record<CompField, string> {
  return {
    address: c.address,
    city: c.city,
    type: fmt.label(c.type),
    saleDate: c.saleDate,
    price: String(c.price),
    buildingSF: c.buildingSF === undefined ? '' : String(c.buildingSF),
    sfBasis: c.sfBasis ? fmt.label(c.sfBasis) : '',
    units: c.units === undefined ? '' : String(c.units),
    sourceName: c.source.name,
    sourceLink: c.source.url,
    lookedUp: c.lookedUpAt,
    capRate: c.cap ? `${Number((c.cap.rate * 100).toFixed(4))}%` : '',
    capBasis: c.cap ? CAP_BASES[c.cap.basis] : '',
    capSource: c.cap?.source ?? '',
    capLink: c.cap?.url ?? '',
    sameDeal: c.sameDeal ? 'Yes' : '',
    differentSale: c.differentSale ? 'Yes' : '',
  }
}

/** The CSV of a list of comps. Excel would run a cell starting with =, +, - or @ as a formula, so those get an apostrophe. */
export function userCompsCSV(comps: UserCompEntry[]): string {
  const rows = comps.map(compCells).map((c) => FIELDS.map((f) => c[f].replace(/^(?=[=+\-@])/, "'")))
  return [CSV_HEADER, ...rows].map((row) => row.map(csvCellExact).join(',')).join('\n') + '\n'
}

export interface UserCompsImport {
  /** The new comps with their row numbers; empty when any row has an error. */
  added: { row: number; comp: UserCompEntry }[]
  /** Rows exactly like a comp already added, or an earlier row: skipped. */
  repeats: number[]
  /** Columns the file has and we don't use, such as a buyer or seller: never saved. */
  ignored: string[]
  issues: ImportIssue[]
}

/** Reads a CSV in the template's columns, any order. Nothing is added until every row passes. */
export function readUserComps(csv: string, today: ISODate, existing: UserCompEntry[] = []): UserCompsImport {
  const grid: Cell[][] = parseCSV(csv)
  const result: UserCompsImport = { added: [], repeats: [], ignored: [], issues: [] }
  const error = (message: string, row?: number, column?: string) => void result.issues.push({ severity: 'error', message, row, column })

  const headerAt = grid.findIndex((r) => !isBlank(r))
  if (headerAt < 0) return error('The file is empty.'), result
  const header = grid[headerAt].map((c) => norm(text(c)))
  const index = Object.fromEntries(FIELDS.map((f) => [f, header.indexOf(norm(COMP_COLUMNS[f]))])) as Record<CompField, number>
  const missing = REQUIRED_COLUMNS.filter((f) => index[f] < 0)
  if (missing.length) {
    error(`Missing column${missing.length > 1 ? 's' : ''} ${missing.map((f) => `"${COMP_COLUMNS[f]}"`).join(', ')}. The first row must hold the template’s column names.`, headerAt + 1)
    return result
  }
  const used = new Set(Object.values(index))
  result.ignored = grid[headerAt].map(text).filter((name, i) => name && !used.has(i))

  const key = (c: UserCompEntry) => JSON.stringify(compCells(c))
  const seen = new Set(existing.map(key))
  let rows = 0
  grid.slice(headerAt + 1).forEach((cells, i) => {
    if (isBlank(cells)) return
    rows++
    const row = headerAt + 2 + i
    if (cells.slice(header.length).some((c) => text(c))) return error('More cells than columns. Put quotes around a value that has a comma in it.', row)
    const { comp, issues } = checkUserComp((f) => (index[f] < 0 ? undefined : cells[index[f]]), today)
    for (const x of issues) error(x.message, row, COMP_COLUMNS[x.field])
    if (!comp) return
    if (seen.has(key(comp))) return void result.repeats.push(row)
    seen.add(key(comp))
    result.added.push({ row, comp })
  })
  if (!rows) error('The file has column names but no comps under them.', headerAt + 1)
  if (result.issues.length) result.added = []
  return result
}

/** A comp stored before cap rates had a basis: "not stated", so it counts in nothing until the analyst says. */
export function withCapBasis(x: unknown): unknown {
  const c = x as UserComp | null
  return typeof c === 'object' && c?.cap && !c.cap.basis ? { ...c, cap: { ...c.cap, basis: 'not-stated' } } : x
}

/** A structural check of a stored comp, enough to drop a stale or hand-edited entry, or one whose link isn't a web address. */
export function isUserComp(x: unknown): x is UserComp {
  const c = x as UserComp | null
  const str = (...v: unknown[]) => v.every((s) => typeof s === 'string' && s !== '')
  const num = (v: unknown) => v === undefined || (typeof v === 'number' && v > 0)
  if (typeof c !== 'object' || c === null || !str(c.id, c.address, c.city, c.saleDate, c.lookedUpAt) || !COMP_TYPES.includes(c.type)) return false
  if (typeof c.price !== 'number' || !(c.price > 0) || !num(c.buildingSF) || !num(c.units) || (!c.buildingSF && !c.units)) return false
  if (typeof c.source !== 'object' || !str(c.source?.name, c.source?.url) || linkProblem(c.source.url)) return false
  return c.cap === undefined || (typeof c.cap?.rate === 'number' && c.cap.basis in CAP_BASES && str(c.cap.source, c.cap.url) && !linkProblem(c.cap.url))
}

const SAMPLE_LINK = 'https://example.com/made-up'

/** Made-up rows showing what the columns take. Their example.com links are refused, so they can't be imported by mistake. */
export const SAMPLE_COMPS: UserCompEntry[] = [
  {
    address: '100 Sample St',
    city: HOME_CITY,
    type: 'multifamily',
    saleDate: '2025-06-30',
    price: 2_400_000,
    buildingSF: 15_000,
    sfBasis: 'gross',
    units: 16,
    source: { name: 'Made-up Business Journal', url: `${SAMPLE_LINK}/apartments` },
    lookedUpAt: '2026-01-15',
    cap: { rate: 0.0675, basis: 'in-place', source: 'Made-up Brokerage press release', url: `${SAMPLE_LINK}/apartments-cap-rate` },
  },
  { address: '25 Placeholder Ave', city: HOME_CITY, type: 'multifamily', saleDate: '2024-11-08', price: 1_150_000, units: 8, source: { name: 'Made-up Daily News', url: `${SAMPLE_LINK}/eight-units` }, lookedUpAt: '2026-01-15' },
  { address: '300-310 Fictional Blvd', city: HOME_CITY, type: 'office', saleDate: '2025-03-14', price: 5_200_000, buildingSF: 38_000, sfBasis: 'rentable', source: { name: 'Made-up Office Report', url: `${SAMPLE_LINK}/office` }, lookedUpAt: '2026-01-16' },
  {
    address: '7 Invented Way, Unit 2',
    city: 'Pawtucket',
    type: 'industrial',
    saleDate: '2025-09-22',
    price: 1_900_000,
    buildingSF: 22_500,
    sfBasis: 'gross',
    source: { name: 'Made-up Industrial Weekly', url: `${SAMPLE_LINK}/industrial` },
    lookedUpAt: '2026-01-16',
    cap: { rate: 0.08, basis: 'pro-forma', source: 'Made-up Industrial Weekly', url: `${SAMPLE_LINK}/industrial` },
  },
]

export const TEMPLATE_FILE = 'sale-comps-template.csv'
/** `docs/samples/sale-comps-template.csv`, also the app's "Download the template". */
export const userCompsTemplate = () => userCompsCSV(SAMPLE_COMPS)
