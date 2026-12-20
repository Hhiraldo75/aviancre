import type { ISODate, LeaseType } from '../types'
import { fmt } from './format'
import { wholeYearsBetween } from './metrics'
import { isBlank, parseDate, parseNumber, text, type Cell } from './rentRollCells'
import { AS_OF_PATTERN, headerKey, SAMPLE_SUFFIX, type Provenance } from './rentRollLayout'
import { csvCellExact } from './underwriting/report'

/**
 * Converts a commercial rent roll as brokers and property managers print it
 * (one row per tenant, "Vacant" rows, a totals row) into our rent roll format,
 * which `parseRentRoll` then validates as usual. What the file doesn't say
 * (often escalations and recoveries) blocks until the analyst enters it, per
 * lease or for every blank, and is marked as theirs. Pure: the import dialog
 * and `npm run convert` share it.
 */

export type CommercialField =
  | 'tenant'
  | 'suite'
  | 'sf'
  | 'start'
  | 'end'
  | 'rent'
  | 'annualRent'
  | 'escalation'
  | 'leaseType'
  | 'recovery'
  | 'adminFee'
  | 'baseYearAmount'
  | 'freeRent'
  | 'renewal'
  | 'leaseUp'

export type RentUnit = 'psf-yr' | 'psf-mo' | 'annual' | 'monthly'
export const RENT_UNITS: { value: RentUnit; label: string }[] = [
  { value: 'psf-yr', label: '$/SF per year' },
  { value: 'psf-mo', label: '$/SF per month' },
  { value: 'annual', label: '$ per year' },
  { value: 'monthly', label: '$ per month' },
]

/** Whether the file's rents are what each lease started at, or what it pays at the rent roll's date. The engine escalates from the start. */
export type RentBasis = 'starting' | 'current'

/** The lease terms an analyst can fill in when the file leaves them out. */
export type LeaseTerm = 'start' | 'end' | 'escalation' | 'leaseType' | 'recovery'
/** Those that make sense for every blank at once. */
export type FillTerm = 'escalation' | 'leaseType' | 'recovery'

export const TERM_LABELS: Record<LeaseTerm, string> = {
  start: 'Start',
  end: 'End',
  escalation: 'Escalation',
  leaseType: 'Lease type',
  recovery: 'Recovery',
}
export const TERM_HINTS: Record<LeaseTerm, string> = {
  start: 'YYYY-MM-DD',
  end: 'YYYY-MM-DD',
  escalation: '3%, $0.50 or none',
  leaseType: 'NNN, modified-gross or full-service-gross',
  recovery: 'net, none, base-year (2024) or expense-stop ($8.50/SF)',
}
export const LEASE_TYPE_CHOICES: LeaseType[] = ['NNN', 'modified-gross', 'full-service-gross']

export interface CommercialOptions {
  mapping?: Partial<Record<CommercialField, number | null>>
  rentUnit?: RentUnit
  rentBasis?: RentBasis
  /** The first day of month 1, when the file gives starts and ends as month numbers of an analysis. */
  monthOne?: ISODate
  /** The rent roll's date, when the file doesn't give one (or gives the wrong one). */
  asOf?: ISODate
  /** The date of current rents when neither the file nor `asOf` gives one. */
  today?: ISODate
  /** One value for every lease whose file cell is blank or unreadable. */
  fill?: Partial<Record<FillTerm, string>>
  /** Values for one lease, by 1-based source row; they win over the file and `fill`. */
  terms?: Record<number, Partial<Record<LeaseTerm, string>>>
  name?: string
}

export interface CommercialFieldMapping {
  key: CommercialField
  label: string
  required: boolean
  column: number | null
  provenance: Provenance | null
}

/** Where a lease term came from: read in the file, worked out from something else in it, or entered by the analyst. */
export type TermSource = 'file' | 'inferred' | 'user'

export interface CommercialLease {
  /** 1-based row in the file. */
  row: number
  tenant: string
  suite: string
  sf: number
  start: ISODate | null
  end: ISODate | null
  rentPSF: number | null
  escalation: [type: string, value: string | number] | null
  leaseType: LeaseType | null
  recovery: string | null
  adminFee?: number
  freeRent?: number
  renewal?: number | string
  baseYearAmount?: number
  /** What the file's cell says, for terms that couldn't be read. */
  raw: Partial<Record<LeaseTerm, string>>
  sources: Partial<Record<LeaseTerm, TermSource>>
}

export interface CommercialVacancy {
  row: number
  suite: string
  sf: number
  leaseUp?: number
  asking?: number
}

export interface CommercialTotal {
  label: string
  kind: 'sf' | 'usd'
  converted: number
  file: number | null
  match: boolean | null
}

export interface CommercialConversion {
  headerRow: number
  columns: string[]
  fields: CommercialFieldMapping[]
  rentUnit: RentUnit | null
  rentUnitProvenance: Provenance | null
  /** Null when the header doesn't say. */
  rentBasis: RentBasis | null
  rentBasisProvenance: Provenance | null
  /** The choice changes a rent: some lease has escalated since it started. */
  rentBasisMatters: boolean
  /** Starts and ends are month numbers of an analysis, not dates: `monthOne` says when it begins. */
  monthNumbers: boolean
  leases: CommercialLease[]
  vacancies: CommercialVacancy[]
  totals: CommercialTotal[]
  flags: string[]
  blockers: string[]
  name: string
  isSample: boolean
  asOf: ISODate | null
  rentableSF: number
}

// ---- header ----

const FIELDS: { key: CommercialField; label: string; required?: boolean; match: RegExp }[] = [
  { key: 'tenant', label: 'Tenant', required: true, match: /^(tenant|tenant name|lessee|occupant|company|name|tenant trade name|dba)$/ },
  { key: 'suite', label: 'Suite', match: /^(suite|suite no|suite number|unit|unit no|unit number|space|ste|bay|floor suite|suite unit|unit suite|suite floor|floor)$/ },
  { key: 'sf', label: 'SF', required: true, match: /^((leased|rentable|tenant|unit|suite|lease|occupied|total|building)? ?(sf|sq ft|sqft|rsf|square feet|square footage|area|size|gla|nra|gla sf|rsf sf))$/ },
  { key: 'start', label: 'Start', required: true, match: /^((lease|term|lease term|rent|month)? ?(start|from|begin|beginning|commencement|commence|commenced)( date)?|lcd|lease dates? (start|from))$/ },
  { key: 'end', label: 'End', required: true, match: /^((lease|term|lease term|month)? ?(end|to|thru|through|expiration|expire|expires|expiry|exp|termination)( date)?|lxd|led|lease dates? (end|to|expiration))$/ },
  { key: 'baseYearAmount', label: 'Base-year expenses ($/yr)', match: /^base year (expense|expenses|amount|expense amount)$/ },
  { key: 'adminFee', label: 'Admin fee', match: /^admin(istrative|istration)?( fee| fees| %)?$/ },
  { key: 'freeRent', label: 'Free rent (months)', match: /^(free rent|abatement|rent abatement|free months|free rent months|concessions?)$/ },
  { key: 'renewal', label: 'Renewal option rent', match: /^(renewal|option)s? ?(option)? ?(rent|rate)( psf| sf| sf yr)?$|^renewal option$/ },
  { key: 'leaseUp', label: 'Lease-up, vacant suites (months)', match: /^(expected )?(lease up|downtime)( months| mo| period)?$/ },
  { key: 'escalation', label: 'Escalation', match: /^((annual|ann|base|rent|rental) )*(escalations?|escalators?|increases?|inc|bumps?|steps?)( %| rate)?$/ },
  { key: 'leaseType', label: 'Lease type', match: /^(lease type|type|lease structure|structure|expense structure|type of lease)$/ },
  { key: 'recovery', label: 'Recovery', match: /^((expense|opex|cam)? ?(recovery|recoveries|reimbursements?|reimb)( type| method| structure| basis| %)?|expense stop|base year|base year stop|expense basis)$/ },
]

/** A rent column's unit, from its whole header ("Rent ($/SF/yr)", "Monthly Base Rent"); null when it doesn't say. Undefined when it isn't in-place rent. */
function rentColumn(header: string): RentUnit | null | undefined {
  const h = header.toLowerCase().replace(/\s+/g, ' ')
  if (!/\b(rent|rate|rents|rental|psf)\b/.test(h) || /renew|option|market|free|abat|increase|escalat|bump|step|future|next|asking|\binc\b|\bdate\b|commence|roll|%/.test(h)) return undefined
  const psf = /psf|\/ ?s\.?f|per s\.?f|\bsf\b|sq\.? ?ft|square f/.test(h)
  const monthly = /month|\bmo\b|\/ ?mo/.test(h)
  if (psf) return monthly ? 'psf-mo' : 'psf-yr'
  if (monthly) return 'monthly'
  return /annual|year|\byr\b|p\.?a\.?\b/.test(h) ? 'annual' : null
}

function basisOf(header: string): RentBasis | null {
  if (/\b(start|starting|initial|commencing|year 1)\b/i.test(header)) return 'starting'
  return /\b(current|in[- ]?place|today)\b/i.test(header) ? 'current' : null
}

const UNIT_ORDER: (RentUnit | null)[] = ['psf-yr', 'annual', 'monthly', 'psf-mo', null]

interface CommercialLayout {
  columns: string[]
  headerStart: number
  headerEnd: number
  detected: Partial<Record<CommercialField, number>>
  /** A second rent column that doesn't say what it is per: the year's rent, if the figures agree. */
  maybeAnnual?: number
}

/** A heading over the lease dates, joined to the label below it ("Lease Term" over "Lease Start"). */
const DATES_HEADING = /^(lease )?(term|dates?) (?=lease |start|end|expir|commenc)/

function matchHeader(columns: string[]): Pick<CommercialLayout, 'detected' | 'maybeAnnual'> {
  const detected: CommercialLayout['detected'] = {}
  const keys = columns.map(headerKey)
  for (const f of FIELDS) {
    const at = keys.findIndex((k, i) => k && f.match.test(k) && !Object.values(detected).includes(i))
    const under = at >= 0 || (f.key !== 'start' && f.key !== 'end') ? at : keys.findIndex((k) => DATES_HEADING.test(k) && f.match.test(k.replace(DATES_HEADING, '')))
    if (under >= 0) detected[f.key] = under
  }
  const rents = columns.flatMap((c, i) => {
    const unit = Object.values(detected).includes(i) ? undefined : rentColumn(c)
    return unit === undefined ? [] : [{ i, unit }]
  })
  rents.sort((a, b) => UNIT_ORDER.indexOf(a.unit) - UNIT_ORDER.indexOf(b.unit))
  if (rents.length) detected.rent = rents[0].i
  // A second column with the year's rent checks the first.
  const annual = rents.slice(1).find((r) => r.unit === 'annual')
  if (annual) detected.annualRent = annual.i
  // Next to a renewal probability, downtime is what follows an expiration, not how long a vacant suite takes to lease.
  if (detected.leaseUp !== undefined && /downtime/.test(keys[detected.leaseUp]) && keys.some((k) => /\bprob(ability)?\b/.test(k))) delete detected.leaseUp
  return { detected, maybeAnnual: annual ? undefined : rents.slice(1).find((r) => r.unit === null)?.i }
}

/** Cells in a row of counters (1, 2, 3 …: a model's month numbers beside its table), by column. */
function counters(row: Cell[]): Set<number> {
  const found = new Set<number>()
  for (let from = 0; from < row.length; ) {
    let to = from
    while (typeof row[to] === 'number' && row[to + 1] === (row[to] as number) + 1) to++
    if (to - from >= 2) for (let i = from; i <= to; i++) found.add(i)
    from = to + 1
  }
  return found
}

/**
 * The header of a commercial rent roll in the first 30 rows: tenant, SF, a
 * lease date and rent, and something only commercial leases have (a suite,
 * $/SF rent, escalations, recoveries or a lease type). A market rent column
 * means apartments, unless rents are per SF or leases escalate or recover.
 */
export function commercialLayout(grid: Cell[][]): CommercialLayout | null {
  let best: CommercialLayout | null = null
  let bestScore = 0
  for (let i = 0; i < Math.min(30, grid.length); i++) {
    const row = grid[i] ?? []
    const below = grid[i + 1] ?? []
    const candidates = [{ columns: row.map((c) => text(c)), headerEnd: i }]
    const counted = counters(below)
    if (below.some((c) => text(c)) && below.every((c, k) => typeof c !== 'number' || counted.has(k))) {
      const width = Math.max(row.length, below.length)
      candidates.push({ columns: Array.from({ length: width }, (_, c) => (counted.has(c) ? '' : [text(row[c]), text(below[c])].filter(Boolean).join(' '))), headerEnd: i + 1 })
    }
    for (const { columns, headerEnd } of candidates) {
      const { detected: d, maybeAnnual } = matchHeader(columns)
      const score = Object.keys(d).length
      if (d.tenant === undefined || d.sf === undefined || d.rent === undefined || (d.start === undefined && d.end === undefined) || score <= bestScore) continue
      const keys = columns.map(headerKey)
      const surely = d.escalation !== undefined || d.recovery !== undefined || Boolean(rentColumn(columns[d.rent])?.startsWith('psf'))
      const commercial = surely || d.leaseType !== undefined || keys.some((k) => /\b(suite|ste|space|bay|gla|nra)\b/.test(k))
      if (!commercial || (!surely && keys.some((k) => /^(market|mkt)( rent)?$/.test(k)))) continue
      best = { columns, headerStart: i, headerEnd, detected: d, maybeAnnual }
      bestScore = score
    }
  }
  return best
}

// ---- cells ----

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** A start or end given as a month number of an analysis (1, 13, 120), which no date is. */
export function monthNumber(c: Cell): number | null {
  const n = typeof c === 'number' ? c : /^\d{1,3}$/.test(text(c)) ? Number(text(c)) : NaN
  return Number.isInteger(n) && n >= 1 && n <= 600 ? n : null
}

/** The first day of month n when month 1 begins on `monthOne`, or the last day for an end. */
function monthDate(monthOne: ISODate, n: number, edge: 'start' | 'end'): ISODate {
  const [y, m] = monthOne.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + (edge === 'start' ? n - 1 : n), edge === 'start' ? 1 : 0)).toISOString().slice(0, 10)
}

/** A lease date. A month without a day ("Mar-2015", "3/2015") is its first day for a start and its last for an end, and is marked inferred. */
export function leaseDate(c: Cell, edge: 'start' | 'end'): { date: ISODate; inferred: boolean } | null {
  const exact = parseDate(c)
  if (exact) return { date: exact, inferred: false }
  const s = text(c)
  const m = /^([A-Za-z]{3,9})\.?[\s\-'’]*(\d{4}|\d{2})$/.exec(s)
  const n = /^(\d{1,2})[/-](\d{4})$/.exec(s)
  const month = m ? MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) : n ? Number(n[1]) - 1 : -1
  if (month < 0 || month > 11) return null
  const y = m ? m[2] : n![2]
  const year = y.length === 4 ? Number(y) : Number(y) < 70 ? 2000 + Number(y) : 1900 + Number(y)
  const d = new Date(Date.UTC(year, edge === 'start' ? month : month + 1, edge === 'start' ? 1 : 0))
  return { date: d.toISOString().slice(0, 10), inferred: true }
}

/** "3%", "3.0% / yr", "3% annually" · "$0.50", "$0.50/SF/yr" · "none", "flat" → our escalation type and value. Null for anything else (CPI, "see abstract"). */
export function readEscalation(c: Cell): [type: string, value: string | number] | null {
  // An Excel percentage arrives as 0.03; a bare 3 could be percent or dollars.
  if (typeof c === 'number') return c > 0 && c < 0.2 ? ['fixed % per year', c] : null
  const s = text(c)
    .toLowerCase()
    .replace(/\b(fixed|annual|annually|yearly|per|a|each|year|yr|rent|increases?|bumps?|escalations?)\b|[/.](?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (/^(none|flat|no|0|0(\.0+)?%)$/.test(s)) return ['none', '']
  const pct = /^(\d+(?:\.\d+)?|\.\d+)\s*%$/.exec(s)
  if (pct) return ['fixed % per year', Math.round(Number(pct[1]) * 1e4) / 1e6]
  const usd = /^\$\s*(\d*\.?\d+)\s*(\/?\s*(sf|psf|rsf)\s*\/?)?$/.exec(s)
  if (usd) return ['fixed $/SF per year', Number(usd[1])]
  return null
}

export function readLeaseType(c: Cell): LeaseType | null {
  const s = text(c).toLowerCase().replace(/[\s\-_.]+/g, ' ').trim()
  if (/^(nnn|triple net|net net net|absolute nnn|absolute net|nnn lease)\b/.test(s)) return 'NNN'
  if (/^(mg|modified gross|mod gross|industrial gross|modified|ig)\b/.test(s)) return 'modified-gross'
  if (/^(fsg|full service|full service gross|fs)\b/.test(s)) return 'full-service-gross'
  return null // "gross" alone could be either.
}

/** Recovery method in our format's words, or null when it can't be read. */
export function readRecovery(c: Cell): string | null {
  // A share of expenses as an Excel percentage: all or none; a part of them isn't a method we have.
  if (c === 0 || c === 1) return c ? 'net' : 'none'
  const s = text(c).toLowerCase().replace(/\s+/g, ' ').trim()
  if (/^(net|nnn|triple net|pro.?rata( share)?|full|100%|yes)$/.test(s)) return 'net'
  if (/^(none|no|gross|n\/a|0(\.0+)?%)$/.test(s)) return 'none'
  const year = /^(?:(?:base[- ]year|by|base)\s*[(:-]?\s*((?:19|20)\d\d)\)?|((?:19|20)\d\d)\s*(?:base[- ]year|by|base)|((?:19|20)\d\d))$/.exec(s)
  if (year) return `base-year (${year[1] ?? year[2] ?? year[3]})`
  const stop = /^(?:expense[- ])?stop\s*[(:]?\s*(?:of\s*)?\$?\s*(\d*\.?\d+)\s*(?:\/?\s*(?:sf|psf))?\s*\)?$/.exec(s) ?? /^\$\s*(\d*\.?\d+)\s*(?:\/?\s*(?:sf|psf))?\s*(?:expense )?stop$/.exec(s)
  return stop ? `expense-stop ($${stop[1]}/SF)` : null
}

const numberIn = (c: Cell) => {
  const v = parseNumber(c)
  return v !== null && Number.isFinite(v) ? v : null
}
/** Whole months from the month after `asOf`, when an analysis starts, to the month of `date`. */
const monthsUntil = (asOf: ISODate, date: ISODate) => {
  const at = (d: ISODate) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7))
  return at(date) - at(asOf) - 1
}
const isDash = (s: string) => /^\$?\s*[-–—]*$/.test(s)

// ---- conversion ----

const TOTAL_ROW = /^((sub|grand|property|building|rent roll)[\s-]*)?totals?\b|^total\b/i
const VACANT = /^(\*+\s*)?(vacant|vacancy|available)\b/i
const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d

/** Escalations so far, counted as the engine counts them. */
const anniversaries = (start: ISODate, date: ISODate) => Math.max(0, wholeYearsBetween(start, date))

/** Whether a column is $/SF × SF on every row that has all three (two rows at least). */
function yearsRent(rows: Cell[][], sf: number | null, rent: number | null, column: number): boolean {
  if (sf === null || rent === null) return false
  const full = rows.map((r) => [r[sf], r[rent], r[column]].map((c) => numberIn(c ?? null))).filter((v): v is number[] => v.every((x) => x !== null && x > 0))
  return full.length >= 2 && full.every(([a, b, c]) => Math.abs(a * b - c) <= Math.max(2, 0.01 * c))
}

/** A notes column that holds nothing but annual increases ("2.5% annual rent increase"), or -1. Other notes on any row leave it to the analyst. */
function notesEscalation(layout: CommercialLayout, grid: Cell[][], used: number[]): number {
  return layout.columns.findIndex((label, i) => {
    if (used.includes(i) || !/\b(notes?|comments?|remarks?)\b/.test(headerKey(label))) return false
    const notes = grid.slice(layout.headerEnd + 1).flatMap((r) => (text(r[i]) ? [text(r[i])] : []))
    return notes.length > 0 && notes.every((t) => /\b(annual|annually|yearly|per year|a year)\b/i.test(t) && /increase|escalat|bump/i.test(t) && readEscalation(t) !== null)
  })
}

/** The column dating each rent ("Rental Rates Begin Date"), when it says "Current" on every lease, or -1. */
function currentRentColumn(layout: CommercialLayout, grid: Cell[][], used: number[]): number {
  return layout.columns.findIndex((label, i) => {
    if (used.includes(i) || !/\b(begin|beginning|start|effective)( date)?$/.test(headerKey(label))) return false
    const cells = grid.slice(layout.headerEnd + 1).flatMap((r) => (text(r[i]) ? [text(r[i])] : []))
    return cells.length > 0 && cells.every((t) => /^current$/i.test(t))
  })
}

/** $/SF from the annual rent, when the $/SF column is that rounded to the cent; otherwise $/SF as printed. */
function unrounded(psf: number, annual: number | null, sf: number): number {
  if (annual === null || 0.5 / sf >= 0.005 || Math.abs(psf * 100 - Math.round(psf * 100)) > 1e-6) return psf
  const off = Math.abs(annual / sf - psf)
  return off > 1e-9 && off <= 0.005 + 0.5 / sf ? annual / sf : psf
}

export function convertCommercial(grid: Cell[][], opts: CommercialOptions = {}): CommercialConversion | null {
  const layout = commercialLayout(grid)
  if (!layout) return null
  const flags: string[] = []
  const blockers: string[] = []

  // ---- columns ----
  const defs: { key: CommercialField; label: string; required?: boolean }[] = [
    ...FIELDS.slice(0, 5),
    { key: 'rent', label: 'Rent', required: true },
    { key: 'annualRent', label: 'Annual rent (to check)' },
    ...FIELDS.slice(5),
  ]
  const fields = defs.map(({ key, label, required }): CommercialFieldMapping => {
    const base = { key, label, required: Boolean(required) }
    if (opts.mapping && Object.hasOwn(opts.mapping, key)) return { ...base, column: opts.mapping[key] ?? null, provenance: 'user' }
    const found = layout.detected[key]
    return { ...base, column: found ?? null, provenance: found === undefined ? null : 'synonym' }
  })
  const col = (k: CommercialField) => fields.find((f) => f.key === k)!.column
  const annualField = fields.find((f) => f.key === 'annualRent')!
  if (annualField.provenance === null && layout.maybeAnnual !== undefined && yearsRent(grid.slice(layout.headerEnd + 1), col('sf'), col('rent'), layout.maybeAnnual)) {
    annualField.column = layout.maybeAnnual
    annualField.provenance = 'detected'
    flags.push(`“${layout.columns[layout.maybeAnnual]}” is the year's rent: it equals $/SF × SF on every row.`)
  }
  const escalationField = fields.find((f) => f.key === 'escalation')!
  if (escalationField.provenance === null) {
    const notes = notesEscalation(layout, grid, fields.flatMap((f) => (f.column === null ? [] : [f.column])))
    if (notes >= 0) {
      escalationField.column = notes
      escalationField.provenance = 'detected'
      flags.push(`Escalations are read from “${layout.columns[notes]}”, where every note is an annual increase.`)
    }
  }
  const rentAt = col('rent')
  const headerUnit = rentAt === null ? null : (rentColumn(layout.columns[rentAt] ?? '') ?? null)
  const rentUnit = opts.rentUnit ?? headerUnit
  const headerBasis = rentAt === null ? null : basisOf(layout.columns[rentAt] ?? '')
  const mappedColumns = fields.flatMap((f) => (f.column === null ? [] : [f.column]))
  const currentAt = headerBasis ? -1 : currentRentColumn(layout, grid, mappedColumns)
  const rentBasis = opts.rentBasis ?? headerBasis ?? (currentAt >= 0 ? 'current' : null)
  if (!opts.rentBasis && currentAt >= 0) flags.push(`Rents are read as current: “${layout.columns[currentAt]}” says so on every lease.`)
  for (const f of fields) if (f.required && f.column === null) blockers.push(`Map a column to "${f.label}" to continue.`)
  if (rentAt !== null && !rentUnit) blockers.push(`The column "${layout.columns[rentAt]}" doesn't say what the rent is per. Choose it under Rent is in.`)

  // ---- title rows ----
  let rawName = ''
  let asOf: ISODate | null = null
  for (const [i, row] of grid.slice(0, layout.headerStart).entries()) {
    const t = row.map((c) => text(c)).find(Boolean)
    if (!t) continue
    // Several cells right above the header are captions over groups of columns, not a title.
    if (i === layout.headerStart - 1 && row.filter((c) => text(c)).length > 1 && !AS_OF_PATTERN.test(t)) continue
    const m = AS_OF_PATTERN.exec(t)
    if (m) asOf = parseDate(m[1].trim())
    else if (!/^(commercial |tenant )?rent roll\b/i.test(t) && !rawName) rawName = t
  }
  if (opts.asOf) asOf = opts.asOf
  const given = (opts.name ?? rawName).trim()
  const isSample = SAMPLE_SUFFIX.test(given)
  const name = given.replace(SAMPLE_SUFFIX, '').replace(/[:,\-–—\s]*rent roll\s*$/i, '').trim()
  if (!name) blockers.push('No property name in the file. Enter one under Property name.')

  const out: CommercialConversion = {
    headerRow: layout.headerStart + 1,
    columns: layout.columns,
    fields,
    rentUnit,
    rentUnitProvenance: opts.rentUnit ? 'user' : headerUnit ? 'synonym' : null,
    rentBasis,
    rentBasisProvenance: opts.rentBasis ? 'user' : headerBasis ? 'synonym' : rentBasis ? 'detected' : null,
    rentBasisMatters: false,
    monthNumbers: false,
    leases: [],
    vacancies: [],
    totals: [],
    flags,
    blockers,
    name,
    isSample,
    asOf,
    rentableSF: 0,
  }
  if (fields.some((f) => f.required && f.column === null) || !rentUnit) return out

  // ---- rows ----
  const psf = (amount: number, sf: number) => {
    const annual = rentUnit === 'monthly' || rentUnit === 'psf-mo' ? amount * 12 : amount
    return rentUnit === 'annual' || rentUnit === 'monthly' ? annual / sf : annual
  }
  const { leases, vacancies } = out
  const fileTotals: { sf?: number; leasedSF?: number; vacantSF?: number; annual?: number } = {}
  const headerKeys = layout.columns.map(headerKey).join('|')
  const stepRows: number[] = []
  const steps = new Map<CommercialLease, string[]>()
  const skipped: number[] = []
  const offAnnual: string[] = []
  const unread: string[] = []
  const bare: { row: number; sf: number; annual: number | null; asking?: number }[] = []
  const opening: string[] = []
  const numbered: CommercialLease[] = []
  const escalatesIn = layout.columns.findIndex((c) => /^((rent )?(escalation|increase|bump) month|month of (escalation|increase))$/.test(headerKey(c)))
  const otherMonth: string[] = []
  let last: CommercialLease | null = null
  let done = false

  for (let r = layout.headerEnd + 1; r < grid.length; r++) {
    const row = grid[r] ?? []
    if (isBlank(row) || row.map(headerKey).join('|') === headerKeys) continue
    const n = r + 1
    const cell = (k: CommercialField): Cell => {
      const c = col(k)
      return c === null || isDash(text(row[c])) ? undefined : row[c]
    }
    const number = (k: CommercialField) => numberIn(cell(k) ?? null)
    const first = row.map((c) => text(c)).find(Boolean) ?? ''
    if (TOTAL_ROW.test(first)) {
      last = null
      const sf = number('sf') ?? undefined
      if (/vacan|availab/i.test(first)) fileTotals.vacantSF = sf
      else if (/leased|occupied/i.test(first)) fileTotals.leasedSF = sf
      else if (!/^sub/i.test(first)) {
        fileTotals.sf = sf
        const total = number('annualRent') ?? (rentUnit === 'annual' ? number('rent') : rentUnit === 'monthly' ? (number('rent') ?? NaN) * 12 : null)
        if (total !== null && Number.isFinite(total)) fileTotals.annual = total
        done = true
      }
      continue
    }
    if (done) {
      if (row.some((c) => numberIn(c) !== null)) skipped.push(n)
      continue
    }
    const tenant = text(cell('tenant'))
    const suite = text(cell('suite'))
    const sf = number('sf')
    const rent = number('rent')
    const months = { start: monthNumber(cell('start')), end: monthNumber(cell('end')) }
    const dateAt = (edge: 'start' | 'end') => {
      const month = months[edge]
      if (month === null) return leaseDate(cell(edge), edge)
      return opts.monthOne ? { date: monthDate(opts.monthOne, month, edge), inferred: true } : null
    }
    const start = dateAt('start')
    const end = dateAt('end')

    if (!sf || sf <= 0) {
      // A date and a rent under a lease: its next rent step.
      if (!tenant && last && start && rent !== null) {
        const annualRent: number = psf(rent, last.sf)
        steps.set(last, [...(steps.get(last) ?? []), `${start.date}: $${Number(annualRent.toFixed(2)) === annualRent ? annualRent.toFixed(2) : annualRent}`])
        stepRows.push(n)
      } else if (tenant && (start || end || rent !== null)) blockers.push(`Row ${n}: ${tenant} has no SF.`)
      else if (row.some((c) => numberIn(c) !== null)) skipped.push(n)
      continue
    }
    if (!tenant && !suite && !text(cell('start')) && !text(cell('end'))) {
      bare.push({ row: n, sf, annual: number('annualRent'), ...(rent ? { asking: psf(rent, sf) } : {}) })
      last = null
      continue
    }
    if (VACANT.test(tenant) || VACANT.test(suite) || (!tenant && !text(cell('start')) && !text(cell('end')))) {
      if (!tenant && !VACANT.test(suite)) flags.push(`Row ${n}: no tenant, dates or lease, so suite ${suite || '(blank)'} is read as vacant.`)
      // A vacant row with a start is a lease the file assumes; how long until then is the suite's lease-up.
      const assumed = months.start !== null ? months.start - 1 : start && asOf ? monthsUntil(asOf, start.date) : null
      const leaseUp = assumed !== null && assumed >= 0 ? assumed : number('leaseUp')
      if (leaseUp !== null && leaseUp === assumed) opening.push(`${suite || `row ${n}`} (${leaseUp})`)
      vacancies.push({
        row: n,
        suite: suite.replace(VACANT, '').trim() || suite || `Vacant ${vacancies.length + 1}`,
        sf,
        ...(leaseUp !== null ? { leaseUp } : {}),
        ...(rent ? { asking: psf(rent, sf) } : {}),
      })
      last = null
      continue
    }
    if (!tenant) blockers.push(`Row ${n}: a lease with no tenant name.`)

    const lease: CommercialLease = { row: n, tenant, suite, sf, start: null, end: null, rentPSF: null, escalation: null, leaseType: null, recovery: null, raw: {}, sources: {} }
    const mine = opts.terms?.[n] ?? {}
    const take = <T>(term: LeaseTerm, fromFile: T | null, read: (s: string) => T | null): T | null => {
      const typed = mine[term]?.trim()
      const value = typed ? read(typed) : fromFile
      if (value !== null) {
        lease.sources[term] = typed ? 'user' : 'file'
        return value
      }
      const filled = typed || term === 'start' || term === 'end' ? undefined : opts.fill?.[term]?.trim()
      const second = filled ? read(filled) : null
      if (second !== null) lease.sources[term] = 'user'
      return second
    }
    for (const k of ['start', 'end', 'escalation', 'leaseType', 'recovery'] as const) if (text(cell(k))) lease.raw[k] = text(cell(k))
    if (months.start !== null || months.end !== null) numbered.push(lease)
    lease.start = take('start', start?.date ?? null, (s) => parseDate(s))
    lease.end = take('end', end?.date ?? null, (s) => parseDate(s))
    if (start?.inferred && lease.sources.start === 'file') lease.sources.start = 'inferred'
    if (end?.inferred && lease.sources.end === 'file') lease.sources.end = 'inferred'
    lease.leaseType = take('leaseType', readLeaseType(cell('leaseType')), readLeaseType)
    // NNN says by itself that expenses are recovered; a type cell may also carry the base year or stop ("FSG, BY 2019").
    const fromType = readRecovery(text(cell('leaseType')).replace(/^[A-Za-z-]+( (service|gross|net))*[\s,;:+/-]*/i, '')) ?? (lease.leaseType === 'NNN' ? 'net' : null)
    const stated = readRecovery(cell('recovery'))
    const blankRecovery = !text(cell('recovery'))
    lease.recovery = take('recovery', stated ?? (blankRecovery ? fromType : null), readRecovery)
    if (!stated && lease.sources.recovery === 'file') lease.sources.recovery = 'inferred'
    const bumpMonth = escalatesIn < 0 ? null : numberIn(row[escalatesIn] ?? null)
    if (bumpMonth !== null && lease.start && bumpMonth !== Number(lease.start.slice(5, 7))) otherMonth.push(`${tenant} (month ${bumpMonth})`)
    const escalation = readEscalation(cell('escalation'))
    lease.escalation = take('escalation', escalation, readEscalation)

    if (rent === null || rent < 0) blockers.push(`Row ${n}: no rent for ${tenant || 'the tenant'}.`)
    else lease.rentPSF = psf(rent, sf)
    const annual = number('annualRent')
    if (lease.rentPSF !== null && rentUnit === 'psf-yr') lease.rentPSF = unrounded(lease.rentPSF, annual, sf)
    if (annual !== null && lease.rentPSF !== null && Math.abs(lease.rentPSF * sf - annual) > Math.max(2, 0.01 * annual)) {
      offAnnual.push(`${tenant} (${fmt.usd(lease.rentPSF * sf)} vs ${fmt.usd(annual)})`)
    }
    const admin = number('adminFee')
    if (admin !== null) lease.adminFee = admin >= 1 ? admin / 100 : admin
    const baseYearAmount = number('baseYearAmount')
    if (baseYearAmount !== null) lease.baseYearAmount = baseYearAmount
    const free = text(cell('freeRent'))
    if (free) {
      const months = /^(\d+(?:\.\d+)?)\s*(months?|mos?\.?)?$/i.exec(free)
      if (months) lease.freeRent = Number(months[1])
      else unread.push(`${tenant}: free rent “${free}”`)
    }
    const renewal = text(cell('renewal'))
    if (renewal) {
      const rate = numberIn(renewal.replace(/\s*\/?\s*(sf|psf)(\s*\/?\s*yr)?$/i, ''))
      const share = /^(\d+(?:\.\d+)?)\s*%\s*(of\s*)?(market|fmv|fmr)$/i.exec(renewal)
      if (share || /^(market|fmv|fmr)$/i.test(renewal)) lease.renewal = `${share?.[1] ?? 100}% of market`
      else if (rate !== null && rate > 0 && !renewal.endsWith('%')) lease.renewal = rate
      else unread.push(`${tenant}: renewal option “${renewal}”`)
    }
    leases.push(lease)
    last = lease
  }

  for (const [lease, list] of steps) {
    if (lease.sources.escalation === 'user' && opts.terms?.[lease.row]?.escalation) continue
    lease.escalation = ['steps', list.join('; ')]
    lease.sources.escalation = 'file'
  }

  // ---- rows with an SF and nothing else ----
  const suitesSF = [...leases, ...vacancies].reduce((t, x) => t + x.sf, 0)
  for (const b of bare) {
    if (fileTotals.sf === undefined && leases.length + vacancies.length > 1 && Math.abs(b.sf - suitesSF) <= 0.5) {
      fileTotals.sf = b.sf
      if (b.annual !== null) fileTotals.annual = b.annual
      flags.push(`Row ${b.row} has no label, and its SF is the sum of the suites: read as the file's totals row.`)
    } else {
      flags.push(`Row ${b.row}: no tenant, suite, dates or lease, so its ${fmt.sf(b.sf)} are read as vacant.`)
      vacancies.push({ row: b.row, suite: `Vacant ${vacancies.length + 1}`, sf: b.sf, ...(b.asking !== undefined ? { asking: b.asking } : {}) })
    }
  }

  // ---- month numbers ----
  out.monthNumbers = numbered.length > 0
  if (numbered.length) {
    if (!opts.monthOne) blockers.push('Starts and ends are month numbers of an analysis (1, 2, …), not dates. Enter the month that month 1 is under Month 1 is.')
    else {
      out.asOf = asOf ??= opts.monthOne
      flags.push(`Starts and ends are month numbers in the file, turned into dates with month 1 = ${opts.monthOne.slice(0, 7)} (yours); starts are the month's first day and ends its last.`)
    }
    const atOne = numbered.filter((l) => monthNumber(l.raw.start) === 1)
    if (atOne.length) {
      flags.push(
        `${atOne.length} lease${atOne.length === 1 ? ' starts' : 's start'} in month 1, which is usually the analysis start and not the real commencement. Anniversaries, and so escalations, follow the start: enter the real date under Lease terms if you have it.`,
      )
    }
  }
  if (otherMonth.length) flags.push(`The file escalates in a month other than the start's for ${otherMonth.slice(0, 6).join(', ')}${otherMonth.length > 6 ? '…' : ''}; the engine escalates on the start's anniversary.`)
  if (opening.length) {
    flags.push(`The file assumes a future lease on vacant suites; their lease-up is the months until it starts: ${opening.join(', ')}. Its term and escalation aren't carried over: the engine uses its own market lease terms.`)
  }

  // ---- the year's rent as the file states it, before any working back to the start ----
  const add = (xs: number[]) => round(xs.reduce((s, x) => s + x, 0), 2)
  const annualRent = add(leases.map((l) => (l.rentPSF ?? 0) * l.sf))

  // ---- starting or current rent ----
  const rentDate = asOf ?? opts.today ?? null
  const escalated = leases.filter((l) => l.rentPSF !== null && l.escalation?.[0].startsWith('fixed') && l.start && rentDate && anniversaries(l.start, rentDate) > 0)
  out.rentBasisMatters = escalated.length > 0
  if (escalated.length && !rentBasis) {
    blockers.push(
      `The file doesn't say whether its rents are each lease's starting rent or what it pays now, and ${escalated.length} lease${escalated.length === 1 ? ' has' : 's have'} escalated since the start. ` +
        'Choose under Rents are: reading current rents as starting rents would escalate them twice.',
    )
  }
  const ended = asOf || !rentDate ? [] : leases.filter((l) => l.end && l.end < rentDate)
  if (rentBasis === 'current' && escalated.length && ended.length) {
    blockers.push(
      `The file gives no date, and ${ended.length} lease${ended.length === 1 ? '' : 's'} it shows paying rent ended before today, so its current rents are older than today’s. Enter the rent roll’s date (Rent roll date, or --as-of).`,
    )
  } else if (rentBasis === 'current' && rentDate) {
    for (const l of escalated) {
      const years = anniversaries(l.start!, rentDate)
      const step = Number(l.escalation![1])
      l.rentPSF = l.escalation![0] === 'fixed % per year' ? l.rentPSF! / (1 + step) ** years : l.rentPSF! - step * years
      if (l.rentPSF < 0) blockers.push(`${l.tenant}: taking $${step}/SF off for each of ${years} years leaves a starting rent below zero. Check the escalation.`)
    }
    if (escalated.length) {
      flags.push(
        `Rents are current as of ${rentDate}${opts.asOf ? ' (yours)' : asOf ? '' : ' (today: the file gives no date, so enter the rent roll’s if it is older)'}; the starting rent of ${escalated.length} lease${escalated.length === 1 ? '' : 's'} is worked back from it with the lease's escalation.`,
      )
    }
  }

  // ---- what is missing ----
  const who = (xs: CommercialLease[]) => {
    const names = xs.map((l) => l.tenant || `row ${l.row}`)
    return names.length > 6 ? `${names.slice(0, 6).join(', ')} and ${names.length - 6} more` : names.join(', ')
  }
  for (const term of ['start', 'end', 'escalation', 'leaseType', 'recovery'] as const) {
    const pending = (l: CommercialLease) => !opts.monthOne && (term === 'start' || term === 'end') && monthNumber(l.raw[term]) !== null
    const without = leases.filter((l) => l[term] === null && !pending(l))
    if (!without.length) continue
    const read = [...new Set(without.flatMap((l) => (l.raw[term] ? [`“${l.raw[term]}”`] : [])))]
    blockers.push(
      `${TERM_LABELS[term]} missing or not understood for ${without.length} lease${without.length === 1 ? '' : 's'} (${who(without)})` +
        `${read.length ? `; the file says ${read.slice(0, 4).join(', ')}` : ''}. Enter it under Lease terms (${TERM_HINTS[term]}).`,
    )
  }
  if (!leases.length && !vacancies.length) blockers.push('No tenant or vacant rows found below the header.')

  // ---- flags ----
  const entered = (['start', 'end', 'escalation', 'leaseType', 'recovery'] as const).flatMap((t) => {
    const n = leases.filter((l) => l.sources[t] === 'user').length
    return n ? [`${TERM_LABELS[t].toLowerCase()} on ${n}`] : []
  })
  if (entered.length) flags.push(`Lease terms entered by you, not in the file: ${entered.join(', ')} lease${leases.length === 1 ? '' : 's'}.`)
  const inferredDates = leases.filter((l) => !numbered.includes(l) && (l.sources.start === 'inferred' || l.sources.end === 'inferred'))
  if (inferredDates.length) flags.push(`Dates given as a month only: starts are the month's first day and ends its last (${who(inferredDates)}).`)
  const inferredRecovery = leases.filter((l) => l.sources.recovery === 'inferred')
  if (inferredRecovery.length) flags.push(`Recovery taken from the lease type (NNN = net) for ${who(inferredRecovery)}.`)
  if (rentUnit !== 'psf-yr') flags.push(`Rent is ${RENT_UNITS.find((u) => u.value === rentUnit)!.label} in the file, converted to $/SF per year.`)
  if (stepRows.length) flags.push(`Rows ${stepRows.join(', ')} (a date and a rent under a lease) are read as rent steps of the lease above.`)
  if (leases.some((l) => l.recovery === 'net' && l.adminFee === undefined)) flags.push('Net leases without an admin fee in the file are modeled without one.')
  if (leases.some((l) => !l.suite)) flags.push(`No suite for ${who(leases.filter((l) => !l.suite))}.`)
  if (unread.length) flags.push(`Not understood and left out: ${unread.join('; ')}.`)
  if (offAnnual.length) flags.push(`Rent × SF doesn’t match the annual rent column for ${offAnnual.slice(0, 6).join(', ')}${offAnnual.length > 6 ? '…' : ''}.`)
  const mapped = new Set(fields.map((f) => f.column))
  const unused = [...new Set(layout.columns.filter((label, i) => label && !mapped.has(i) && i !== escalatesIn && grid.slice(layout.headerEnd + 1).some((r) => text(r[i]))))]
  if (unused.length) flags.push(`Columns not used: ${unused.slice(0, 20).join(', ')}${unused.length > 20 ? ` and ${unused.length - 20} more` : ''}.`)
  if (skipped.length) flags.push(`Row${skipped.length === 1 ? '' : 's'} ${skipped.slice(0, 12).join(', ')} with numbers but no tenant and SF (or after the total) were skipped.`)

  // ---- totals ----
  const leasedSF = add(leases.map((l) => l.sf))
  const vacantSF = add(vacancies.map((v) => v.sf))
  out.rentableSF = add([leasedSF, vacantSF])
  const check = (label: string, kind: 'sf' | 'usd', converted: number, file: number | undefined): CommercialTotal => ({
    label,
    kind,
    converted,
    file: file ?? null,
    // Rents per SF are printed to the cent, so a year's rent can be off by half a cent per SF.
    match: file === undefined ? null : Math.abs(converted - file) <= (kind === 'sf' ? 0.5 : Math.max(2, 0.005 * leasedSF)),
  })
  // Some files add the rent asked for vacant suites into the total.
  const withAsking = add([annualRent, ...vacancies.map((v) => (v.asking ?? 0) * v.sf)])
  const rentCheck = check('Annual rent ($/yr)', 'usd', annualRent, fileTotals.annual)
  const askingCheck = check('Annual rent with vacant asking ($/yr)', 'usd', withAsking, fileTotals.annual)
  const asking = rentCheck.match === false && askingCheck.match === true
  if (asking) flags.push('The file’s annual rent total includes the rent asked for vacant suites.')
  out.totals = [
    check('Leased SF', 'sf', leasedSF, fileTotals.leasedSF),
    check('Vacant SF', 'sf', vacantSF, fileTotals.vacantSF),
    check('Rentable SF', 'sf', out.rentableSF, fileTotals.sf),
    asking ? askingCheck : rentCheck,
  ]
  if (out.totals.every((t) => t.file === null)) flags.push('No totals row: the conversion can’t be checked against the file’s own totals.')
  flags.push(`Rentable SF is the suites’ total, ${fmt.sf(out.rentableSF)}.`)
  return out
}

export const commercialMismatches = (c: CommercialConversion) => c.totals.filter((t) => t.match === false)
export const commercialReady = (c: CommercialConversion, mismatchOK: boolean) => !c.blockers.length && (mismatchOK || !commercialMismatches(c).length)

/** The conversion in our rent roll format, for `parseRentRoll`. */
export function commercialGrid(c: CommercialConversion): Cell[][] {
  const user = c.leases.flatMap((l) => {
    const terms = (Object.keys(l.sources) as LeaseTerm[]).filter((t) => l.sources[t] === 'user')
    return terms.length ? [`${l.suite || l.tenant} (${terms.map((t) => TERM_LABELS[t].toLowerCase()).join(', ')})`] : []
  })
  return [
    [`${c.name}: rent roll${c.isSample ? ' (fictional sample data)' : ''}`],
    [
      `Rentable SF ${c.rentableSF}; ${c.asOf ? `as of ${c.asOf}; ` : ''}rents are annual $/SF; percentages are decimals; converted from a commercial rent roll` +
        (user.length ? `; entered by the analyst, not in the file: ${user.join(', ')}` : ''),
    ],
    [],
    ['Property'],
    ['Asset type', ''],
    ['Building class', ''],
    ['Submarket', ''],
    ['Address', ''],
    [],
    ['Leases'],
    [
      'Tenant',
      'Suite',
      'SF',
      'Start',
      'End',
      'Starting rent ($/SF/yr)',
      'Escalation type',
      'Escalation value',
      'Lease type',
      'Recovery method',
      'Admin fee',
      'Free rent (months)',
      'Renewal option rent ($/SF/yr)',
      'Base-year expense amount ($/yr)',
    ],
    ...c.leases.map((l) => [
      l.tenant,
      l.suite,
      l.sf,
      l.start ?? '',
      l.end ?? '',
      l.rentPSF ?? '',
      l.escalation?.[0] ?? '',
      l.escalation?.[1] ?? '',
      l.leaseType ?? '',
      l.recovery ?? '',
      l.adminFee ?? '',
      l.freeRent ?? '',
      l.renewal ?? '',
      l.baseYearAmount ?? '',
    ]),
    [],
    ['Vacant suites'],
    ['Suite', 'SF', 'Expected lease-up (months)', 'Asking rent ($/SF/yr)'],
    ...c.vacancies.map((v) => [v.suite, v.sf, v.leaseUp ?? '', v.asking ?? 'none (market rent)']),
  ]
}

export const commercialCSV = (c: CommercialConversion) =>
  commercialGrid(c)
    .map((row) => row.map((cell) => csvCellExact(cell)).join(','))
    .join('\n') + '\n'
