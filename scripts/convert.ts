/**
 * Convert a rent roll in another layout (a Yardi "Rent Roll with Lease
 * Charges", a table of units, or a commercial rent roll with one row per
 * tenant) into our rent roll CSV, checked against the file's own totals, for
 * `npm run import`. Reads CSV, Excel, and the pages of a PDF.
 *
 *   npm run convert -- <file.csv|file.xlsx|file.pdf> [--pages 12-14] [--accept-flagged] [--name "Property name"]
 *                      [--escalation 3%] [--lease-type NNN] [--recovery net] [--rent-unit annual] [--month-one 2026-01] [--sheet name] [--allow-mismatch] [--dump]
 *
 * For a PDF, without --pages it lists the pages that look like a rent roll and
 * stops. Rows the rebuild wasn't sure of stop it too, unless --accept-flagged.
 * --escalation, --lease-type and --recovery fill in commercial lease terms the
 * file leaves blank; they never replace what it says. --rent-basis says whether
 * its rents are each lease's starting rent or what it pays now, --as-of the rent
 * roll's date if the file has none, and --month-one
 * when month 1 is if its starts and ends are month numbers. A workbook's sheet
 * that reads as a rent roll is used, or the one named with --sheet.
 *
 * Writes private-deals/<file>-unit-rent-roll.csv, or <file>-rent-roll.csv for a
 * commercial one (next to the file when it is
 * already under private-deals/). Nothing is written while anything blocks, or
 * when a total doesn't match the file unless --allow-mismatch. Saved mappings
 * from the app (Download presets file) are read from
 * private-deals/rent-roll-presets.json. --dump prints the file's cells with row
 * numbers and converts nothing (for /convert-rent-roll).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join, relative, resolve } from 'node:path'
import { todayISO } from '../src/lib/metrics'
import { parseDate, text, type Cell } from '../src/lib/rentRollCells'
import {
  conversionCSV,
  conversionGrid,
  convertRentRoll,
  detectLayout,
  FORMAT_LABELS,
  formatTotal,
  pickSheet,
  presetsFromFile,
  totalsMismatches,
  type RentRollPreset,
} from '../src/lib/rentRollConvert'
import { readRentRollSheets } from '../src/lib/rentRollFile'
import {
  commercialCSV,
  commercialGrid,
  commercialMismatches,
  convertCommercial,
  RENT_UNITS,
  TERM_HINTS,
  TERM_LABELS,
  type LeaseTerm,
  type RentBasis,
  type RentUnit,
} from '../src/lib/rentRollCommercial'
import { parseRentRoll, type ImportIssue } from '../src/lib/rentRollImport'
import { isPdf } from '../src/lib/pdf/read'
import { pdfGrid } from './pdfGrid'
import { PRIVATE_DIR } from './privateDeals'

const USAGE =
  'Usage: npm run convert -- <file.csv|file.xlsx|file.pdf> [--pages 12-14] [--accept-flagged] [--name "Property name"] ' +
  '[--escalation 3%] [--lease-type NNN] [--recovery net] [--rent-unit psf-yr|psf-mo|annual|monthly] [--rent-basis starting|current] [--as-of YYYY-MM-DD] [--month-one YYYY-MM] [--sheet name] [--allow-mismatch] [--dump]'
const VALUE_FLAGS = ['name', 'pages', 'escalation', 'lease-type', 'recovery', 'rent-unit', 'rent-basis', 'as-of', 'month-one', 'sheet']
const BOOL_FLAGS = ['allow-mismatch', 'dump', 'accept-flagged']
const PRESETS_PATH = join(PRIVATE_DIR, 'rent-roll-presets.json')

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

const args = process.argv.slice(2)
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : undefined
}
const unknown = args.find((a) => a.startsWith('--') && ![...VALUE_FLAGS, ...BOOL_FLAGS].includes(a.slice(2)))
if (unknown) fail(`Unknown option "${unknown}".\n${USAGE}`)
const file = args.find((a, i) => !a.startsWith('--') && !VALUE_FLAGS.some((f) => args[i - 1] === `--${f}`))
if (!file) fail(USAGE)
if (!existsSync(file)) fail(`No such file: ${file}`)

const pdf = isPdf(file)
if (!pdf && (flag('pages') !== undefined || args.includes('--accept-flagged'))) fail('--pages and --accept-flagged are for PDFs.')
const grid: Cell[][] = pdf
  ? await pdfGrid(file, { kind: 'rent-roll', pages: flag('pages'), flagName: '--pages', acceptFlagged: args.includes('--accept-flagged'), dump: args.includes('--dump'), fail })
  : await sheetGrid()

async function sheetGrid(): Promise<Cell[][]> {
  const sheets = await readRentRollSheets(basename(file!), new Uint8Array(readFileSync(file!))).catch((err: Error) => fail(err.message))
  const wanted = flag('sheet')
  const at = wanted === undefined ? pickSheet(sheets) : sheets.findIndex((s) => s.name.toLowerCase() === wanted.toLowerCase())
  if (at < 0) fail(`No sheet named "${wanted}". Sheets: ${sheets.map((s) => s.name || '(CSV)').join(', ')}.`)
  if (sheets.length > 1) console.log(`Sheet "${sheets[at].name}" (the file also has ${sheets.filter((_, i) => i !== at).map((s) => `"${s.name}"`).join(', ')}; --sheet picks another)`)
  return sheets[at].grid
}

if (args.includes('--dump')) {
  const width = String(grid.length).length
  grid.forEach((row, i) => {
    const cells = row.map((c: Cell) => text(c))
    while (cells.length && !cells[cells.length - 1]) cells.pop()
    if (cells.length) console.log(`${String(i + 1).padStart(width)} | ${cells.join(' | ')}`)
  })
  process.exit(0)
}

const layout = detectLayout(grid)
if (layout === 'ours') {
  if (pdf) fail('This PDF is a printed AVIANCRE rent roll. Import the CSV or Excel file it was printed from.')
  console.log(`${file} is already an AVIANCRE rent roll. Import it directly: npm run import -- ${file}`)
  process.exit(0)
}

const today = todayISO()
const pad = (s: string, n: number) => s.padEnd(n)
const padL = (s: string, n: number) => s.padStart(n)

if (layout === 'commercial') {
  convertLeases()
  process.exit(0)
}
for (const f of ['escalation', 'lease-type', 'recovery', 'rent-unit', 'rent-basis', 'as-of', 'month-one']) if (flag(f) !== undefined) fail(`--${f} is for commercial rent rolls; this is an apartment one.`)

let presets: RentRollPreset[] = []
if (existsSync(PRESETS_PATH)) {
  presets = presetsFromFile(JSON.parse(readFileSync(PRESETS_PATH, 'utf8'))) ?? fail(`${PRESETS_PATH} is not a presets file. Download it again from the app.`)
}

const c = convertRentRoll(grid, { presets, today, name: flag('name') })

// ---- report ----
console.log(`\n${file}`)
console.log(`  ${FORMAT_LABELS[c.format]}${c.headerRow !== null ? `, header on row ${c.headerRow}` : ''}${c.presetName ? `, preset "${c.presetName}"` : ''}`)
if (c.name) console.log(`  ${c.name}${c.asOf ? `, as of ${c.asOf}` : ''}`)

if (c.fields.length) {
  console.log('\nColumn mapping')
  for (const f of c.fields) {
    const where = f.column === null ? '(not in file)' : `${c.columns[f.column] || '(no header)'} [column ${f.column + 1}]`
    console.log(`  ${pad(f.label + (f.required ? ' *' : ''), 30)} ${where}${f.provenance ? `  (${f.provenance})` : ''}`)
  }
}
if (c.chargeCodes.length) {
  console.log('\nCharge codes (monthly, occupied units)')
  for (const x of c.chargeCodes) console.log(`  ${pad(x.code, 14)} ${padL(formatTotal('usd', x.total), 14)}  ${x.use}  (${x.provenance})`)
}
if (c.statusValues.length) {
  console.log('\nStatus values')
  for (const s of c.statusValues) console.log(`  ${pad(`${s.value || '(blank)'} ×${s.count}`, 24)} ${s.choice ?? 'NOT CLASSIFIED'}${s.provenance ? `  (${s.provenance})` : ''}`)
}
if (c.plans.length) {
  console.log('\nFloor plans (rename in the app, or edit the CSV)')
  for (const p of c.plans) {
    const codes = p.codes.length > 6 ? `${p.codes.slice(0, 6).join(', ')} +${p.codes.length - 6}` : p.codes.join(', ')
    console.log(`  ${pad(p.name, 20)} ${padL(String(p.units), 4)} units  ${padL(p.market === null ? '?' : formatTotal('usd', p.market), 12)}${codes ? `  ${codes}` : ''}`)
  }
}
printTotals(c.totals)
if (c.flags.length) console.log(`\nInferred or worth checking (${c.flags.length})\n${c.flags.map((x) => `  - ${x}`).join('\n')}`)

if (c.blockers.length) {
  console.error(`\nTo fix (${c.blockers.length})\n${c.blockers.map((x) => `  - ${x}`).join('\n')}`)
  console.error(
    '\nNothing was written. Map this layout in the app (Import rent roll), save it as a preset and download the presets file to ' +
      `${PRESETS_PATH}, or convert it with /convert-rent-roll in Claude Code.`,
  )
  process.exit(1)
}
const mismatches = totalsMismatches(c)
if (mismatches.length && !args.includes('--allow-mismatch')) {
  console.error(`\n${mismatches.length} total${mismatches.length === 1 ? '' : 's'} don't match the file. Nothing was written; check them, then re-run with --allow-mismatch.`)
  process.exit(1)
}

writeAndCheck(conversionCSV(c), conversionGrid(c), '-unit-rent-roll.csv', '--class <A|B|C> --submarket <id>')

function printTotals(totals: { label: string; kind: 'count' | 'sf' | 'usd'; converted: number; file: number | null; match: boolean | null }[]) {
  if (!totals.length) return
  console.log('\nTotals check')
  console.log(`  ${pad('', 32)} ${padL('Converted', 16)} ${padL('File', 16)}`)
  for (const t of totals) {
    const check = t.match === null ? 'not in file' : t.match ? 'match' : 'MISMATCH'
    console.log(`  ${pad(t.label, 32)} ${padL(formatTotal(t.kind, t.converted), 16)} ${padL(t.file === null ? '—' : formatTotal(t.kind, t.file), 16)}  ${check}`)
  }
}

/** A commercial rent roll: one row per tenant. */
function convertLeases() {
  const unit = flag('rent-unit')
  if (unit !== undefined && !RENT_UNITS.some((u) => u.value === unit)) fail(`--rent-unit must be one of: ${RENT_UNITS.map((u) => u.value).join(', ')}.`)
  const basis = flag('rent-basis')
  if (basis !== undefined && basis !== 'starting' && basis !== 'current') fail('--rent-basis must be starting or current.')
  const month = flag('month-one')
  if (month !== undefined && !/^\d{4}-(0[1-9]|1[0-2])(-01)?$/.test(month)) fail('--month-one must be a month, e.g. 2026-01.')
  const date = flag('as-of')
  if (date !== undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || parseDate(date) !== date)) fail('--as-of must be a date, e.g. 2026-09-30.')
  const c = convertCommercial(grid, {
    asOf: date,
    monthOne: month?.slice(0, 7).concat('-01'),
    name: flag('name'),
    rentUnit: unit as RentUnit | undefined,
    rentBasis: basis as RentBasis | undefined,
    today,
    fill: { escalation: flag('escalation'), leaseType: flag('lease-type'), recovery: flag('recovery') },
  })!
  console.log(`\n${file}\n  ${FORMAT_LABELS.commercial}, header on row ${c.headerRow}`)
  if (c.name) console.log(`  ${c.name}${c.asOf ? `, as of ${c.asOf}` : ''}`)
  console.log('\nColumn mapping')
  for (const f of c.fields) {
    const where = f.column === null ? '(not in file)' : `${c.columns[f.column] || '(no header)'} [column ${f.column + 1}]`
    console.log(`  ${pad(f.label + (f.required ? ' *' : ''), 32)} ${where}${f.provenance ? `  (${f.provenance})` : ''}`)
  }
  console.log(`  ${pad('Rent is in', 32)} ${RENT_UNITS.find((u) => u.value === c.rentUnit)?.label ?? 'NOT CLEAR'}${c.rentUnitProvenance ? `  (${c.rentUnitProvenance})` : ''}`)
  if (c.rentBasisMatters) console.log(`  ${pad('Rents are', 32)} ${c.rentBasis ?? 'NOT CLEAR: pass --rent-basis starting|current'}${c.rentBasisProvenance ? `  (${c.rentBasisProvenance})` : ''}`)
  if (c.leases.length) {
    console.log('\nLeases')
    for (const l of c.leases) {
      const mine = (Object.keys(l.sources) as LeaseTerm[]).filter((t) => l.sources[t] === 'user').map((t) => TERM_LABELS[t].toLowerCase())
      const escalation = l.escalation ? l.escalation.filter((x) => x !== '').join(' ') : '? escalation'
      console.log(
        `  ${pad(`${l.suite} ${l.tenant}`.slice(0, 38), 38)} ${padL(formatTotal('sf', l.sf), 11)}  ${l.start ?? '?'} to ${l.end ?? '?'}  $${l.rentPSF === null ? '?' : Number(l.rentPSF.toFixed(4))}/SF  ` +
          `${escalation} · ${l.leaseType ?? '? type'} · ${l.recovery ?? '? recovery'}${mine.length ? `  (yours: ${mine.join(', ')})` : ''}`,
      )
    }
    for (const v of c.vacancies) console.log(`  ${pad(`${v.suite} (vacant)`, 38)} ${padL(formatTotal('sf', v.sf), 11)}`)
  }
  printTotals(c.totals)
  if (c.flags.length) console.log(`\nInferred or worth checking (${c.flags.length})\n${c.flags.map((x) => `  - ${x}`).join('\n')}`)
  if (c.blockers.length) {
    console.error(`\nTo fix (${c.blockers.length})\n${c.blockers.map((x) => `  - ${x}`).join('\n')}`)
    if (c.monthNumbers && !month) console.error('\nMonth 1 is: --month-one YYYY-MM')
    const fills = (['escalation', 'leaseType', 'recovery'] as const).filter((t) => c.leases.some((l) => l[t] === null))
    const names = { escalation: '--escalation', leaseType: '--lease-type', recovery: '--recovery' }
    console.error(
      `\nNothing was written. ${fills.length ? `For every blank at once: ${fills.map((t) => `${names[t]} "…" (${TERM_HINTS[t]})`).join(', ')}. ` : ''}` +
        'Lease by lease, do it in the app (Import rent roll), which can also download the clean CSV.',
    )
    process.exit(1)
  }
  const off = commercialMismatches(c)
  if (off.length && !args.includes('--allow-mismatch')) {
    fail(`\n${off.length} total${off.length === 1 ? '' : 's'} don't match the file. Nothing was written; check them, then re-run with --allow-mismatch.`)
  }
  writeAndCheck(commercialCSV(c), commercialGrid(c), '-rent-roll.csv', '--asset-type <office|retail|industrial|mixed-use> --class <A|B|C> --submarket <id>')
}

/** Writes the clean CSV under private-deals/ and runs the import check on it. */
function writeAndCheck(csv: string, clean: Cell[][], suffix: string, importFlags: string) {
  const inPrivate = !relative(resolve(PRIVATE_DIR), resolve(file!)).startsWith('..')
  const out = join(inPrivate ? dirname(file!) : PRIVATE_DIR, `${basename(file!, extname(file!))}${suffix}`)
  mkdirSync(dirname(out), { recursive: true })
  const replaced = existsSync(out)
  writeFileSync(out, csv)
  console.log(`\n${replaced ? 'Replaced' : 'Wrote'} ${out}`)

  const result = parseRentRoll(clean, { fileName: basename(out), asOf: today, importedAt: today })
  const pending = (i: ImportIssue) => /choose one when importing/.test(i.message)
  const errors = result.issues.filter((i) => i.severity === 'error' && !pending(i))
  const warnings = result.issues.filter((i) => i.severity === 'warning')
  const line = (i: ImportIssue) => `  - ${i.row !== undefined ? `Row ${i.row}${i.column ? ` (${i.column})` : ''}: ` : ''}${i.message}`
  console.log(`\nImport check: ${errors.length} error${errors.length === 1 ? '' : 's'}, ${warnings.length} warning${warnings.length === 1 ? '' : 's'}`)
  if (errors.length) console.error(errors.map(line).join('\n'))
  if (warnings.length) console.log(warnings.slice(0, 10).map(line).join('\n') + (warnings.length > 10 ? `\n  … and ${warnings.length - 10} more` : ''))
  console.log(`\nNext: npm run import -- ${out} ${importFlags}`)
  if (errors.length) process.exit(1)
}
