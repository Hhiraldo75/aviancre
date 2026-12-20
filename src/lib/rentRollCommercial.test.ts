import { describe, expect, it } from 'vitest'
import { parseCSV } from './csv'
import { commercialCSV, commercialGrid, commercialMismatches, commercialReady, convertCommercial, leaseDate, readEscalation, readLeaseType, readRecovery } from './rentRollCommercial'
import * as XLSX from 'xlsx'
import type { Cell } from './rentRollCells'
import { detectLayout, pickSheet } from './rentRollConvert'
import { readRentRollSheets } from './rentRollFile'
import { parseRentRoll } from './rentRollImport'

const HEAD = 'Tenant,Suite,SF,Lease Start,Lease Expiration,Starting Annual Rent,Escalations,Lease Type,Recoveries'
const doc = (...rows: string[]) => parseCSV(['Harbor Plaza', 'As of 10/1/2026', HEAD, ...rows].join('\n'))
const FULL = doc(
  'Blue Door Cafe,101,"2,000",1/1/2022,12/31/2031,"$50,000",3%,NNN,Net',
  'Pier Dental,102,"3,000",7/1/2020,6/30/2028,"$66,000",$0.50/SF,FSG,Base Year 2020',
  'VACANT,103,"1,000",,,,,,',
  'Total,,"6,000",,,"$116,000",,,',
)

describe('reading lease terms', () => {
  it('reads escalations, and leaves what it cannot know', () => {
    expect(readEscalation('3.0% / yr')).toEqual(['fixed % per year', 0.03])
    expect(readEscalation('2.5% annually')).toEqual(['fixed % per year', 0.025])
    expect(readEscalation('$0.50/SF/yr')).toEqual(['fixed $/SF per year', 0.5])
    expect(readEscalation('Flat')).toEqual(['none', ''])
    expect(readEscalation('2.5% annual rent increase')).toEqual(['fixed % per year', 0.025])
    for (const s of ['', 'CPI', '3', 'See abstract', '10% every 5 years']) expect(readEscalation(s), s).toBeNull()
  })

  it('reads lease types and recoveries; "gross" alone could be either type', () => {
    expect(['NNN', 'Triple Net', 'Mod. Gross', 'FSG', 'Full-Service'].map(readLeaseType)).toEqual(['NNN', 'NNN', 'modified-gross', 'full-service-gross', 'full-service-gross'])
    expect(readLeaseType('Gross')).toBeNull()
    expect(['Net', 'BY 2019', '2021 base year', 'Expense stop $8.50/SF', '$8.50 stop', 'none'].map(readRecovery)).toEqual([
      'net',
      'base-year (2019)',
      'base-year (2021)',
      'expense-stop ($8.50/SF)',
      'expense-stop ($8.50/SF)',
      'none',
    ])
    expect(readRecovery('CAM cap 5%')).toBeNull()
  })

  it('reads a month without a day as its first or last day, marked inferred', () => {
    expect(leaseDate('Feb-2028', 'end')).toEqual({ date: '2028-02-29', inferred: true })
    expect(leaseDate('3/2015', 'start')).toEqual({ date: '2015-03-01', inferred: true })
    expect(leaseDate('Mar 1, 2015', 'start')).toEqual({ date: '2015-03-01', inferred: false })
    expect(leaseDate('MTM', 'end')).toBeNull()
  })
})

describe('converting a commercial rent roll', () => {
  it('is told apart from a table of apartments', () => {
    expect(detectLayout(FULL)).toBe('commercial')
    expect(detectLayout(parseCSV('Unit,Tenant,SF,Market Rent,Rent,Lease Start,Lease End\n1,A,700,1500,1400,1/1/2026,12/31/2026'))).toBe('generic')
  })

  it('converts annual rent to $/SF, reads vacant rows and matches the totals', () => {
    const c = convertCommercial(FULL)!
    expect(c.blockers).toEqual([])
    expect(c).toMatchObject({ name: 'Harbor Plaza', asOf: '2026-10-01', rentUnit: 'annual', rentableSF: 6000 })
    expect(c.leases.map((l) => [l.rentPSF, l.escalation, l.leaseType, l.recovery])).toEqual([
      [25, ['fixed % per year', 0.03], 'NNN', 'net'],
      [22, ['fixed $/SF per year', 0.5], 'full-service-gross', 'base-year (2020)'],
    ])
    expect(c.vacancies).toEqual([{ row: 6, suite: '103', sf: 1000 }])
    expect(c.totals.filter((t) => t.match).map((t) => t.label)).toEqual(['Rentable SF', 'Annual rent ($/yr)'])
    const r = parseRentRoll(commercialGrid(c), { fileName: 'x', asOf: '2026-10-04', details: { assetType: 'retail', buildingClass: 'B', submarket: 'downtown' } })
    expect(r.issues.filter((i) => i.severity === 'error')).toEqual([])
    expect(parseCSV(commercialCSV(c))).toHaveLength(commercialGrid(c).length)
  })

  it('blocks on missing terms until they are entered, for all blanks or one lease, and marks them as the analyst’s', () => {
    const grid = doc('Blue Door Cafe,101,"2,000",1/1/2022,MTM,"$50,000",,Gross,', 'Pier Dental,102,"3,000",7/1/2020,6/30/2028,"$66,000",CPI,NNN,')
    const c = convertCommercial(grid)!
    expect(c.blockers.map((b) => b.split(' missing')[0])).toEqual(['End', 'Escalation', 'Lease type', 'Recovery'])
    expect(c.blockers[1]).toMatch(/2 leases.*the file says “CPI”/)
    const filled = convertCommercial(grid, { fill: { escalation: '3%', leaseType: 'modified-gross', recovery: 'none' }, terms: { 4: { end: '2027-12-31' }, 5: { escalation: 'none' } } })!
    expect(filled.blockers).toEqual([])
    expect(filled.leases.map((l) => l.escalation)).toEqual([
      ['fixed % per year', 0.03],
      ['none', ''],
    ])
    // What the file does say is never overwritten by a fill.
    expect(filled.leases[1]).toMatchObject({ leaseType: 'NNN', recovery: 'net', sources: { leaseType: 'file', recovery: 'inferred', escalation: 'user' } })
    expect(filled.flags[0]).toMatch(/entered by you/)
    expect(commercialGrid(filled)[1][0]).toMatch(/entered by the analyst, not in the file: 101 \(/)
  })

  it('reads the date from a "Rent Roll as of" title', () => {
    const grid = parseCSV(['Harbor Plaza', '"Rent Roll as of October 1, 2026"', HEAD, 'A,1,"1,000",1/1/2022,1/1/2030,"$5,000",3%,NNN,'].join('\n'))
    expect(convertCommercial(grid)).toMatchObject({ name: 'Harbor Plaza', asOf: '2026-10-01' })
  })

  it('needs a fill it can read', () => {
    const c = convertCommercial(doc('A,1,"1,000",1/1/2022,1/1/2030,"$5,000",,NNN,'), { fill: { escalation: 'market' } })!
    expect(c.blockers).toHaveLength(1)
  })

  it('asks what a bare Rent column is per', () => {
    const grid = parseCSV('Harbor\nTenant,Suite,SF,Start,End,Initial Rent,Escalations,Lease Type\nA,1,"1,000",1/1/2022,1/1/2030,"2,000",3%,NNN')
    expect(convertCommercial(grid)!.blockers[0]).toMatch(/doesn't say what the rent is per/)
    expect(convertCommercial(grid, { rentUnit: 'monthly' })!.leases[0].rentPSF).toBe(24)
  })

  it('asks whether rents are starting or current once a lease has escalated, and works current rents back', () => {
    const grid = (asOf: string) =>
      parseCSV(
        [
          'Harbor',
          `As of ${asOf}`,
          'Tenant,Suite,SF,Start,End,Annual Rent,Escalations,Lease Type',
          'A,1,"1,000",3/1/2024,2/28/2030,"$26,522.50",3%,NNN',
          'B,2,"1,000",3/1/2024,2/28/2030,"$21,000",$0.50/SF,NNN',
          'Total,,"2,000",,,"$47,522.50",,',
        ].join('\n'),
      )
    const c = convertCommercial(grid('10/1/2026'))!
    expect(c.rentBasisMatters).toBe(true)
    expect(c.blockers.join()).toMatch(/starting rent or what it pays now/)
    const current = convertCommercial(grid('10/1/2026'), { rentBasis: 'current' })!
    expect(current.leases[0].rentPSF).toBeCloseTo(25, 12)
    expect(current.leases[1].rentPSF).toBe(20)
    // The check is against the rents as the file states them.
    expect(commercialMismatches(current)).toEqual([])
    expect(convertCommercial(grid('10/1/2026'), { rentBasis: 'starting' })!.leases[0].rentPSF).toBe(26.5225)
    // Before the first anniversary nothing has escalated, so there is nothing to ask.
    expect(convertCommercial(grid('2/28/2025'))!.blockers).toEqual([])
  })

  it('keeps rents at full precision, into the clean CSV', () => {
    const c = convertCommercial(doc('A,1,"3,000",1/1/2022,1/1/2030,"$50,000",3%,NNN,', ',,,1/1/2027,,"$55,000",,,'))!
    expect(c.leases[0].rentPSF).toBe(50_000 / 3_000)
    expect(c.leases[0].escalation).toEqual(['steps', `2027-01-01: $${55_000 / 3_000}`])
    const { property } = parseRentRoll(parseCSV(commercialCSV(c)), { fileName: 'x.csv', asOf: '2026-10-04', details: { assetType: 'retail', buildingClass: 'B', submarket: 'olneyville' } })
    const lease = property?.rentRoll.kind === 'commercial' ? property.rentRoll.leases[0] : null
    expect(lease?.startingRentPerSF).toBe(50_000 / 3_000)
    expect(lease?.escalation).toEqual({ type: 'steps', steps: [{ effectiveDate: '2027-01-01', annualRentPerSF: 55_000 / 3_000 }] })
  })

  it('asks for the date of current rents when a lease paying them has already ended', () => {
    const grid = parseCSV(
      ['Harbor Plaza', 'Tenant,Suite,SF,Lease Start,Lease Expiration,Current Rent PSF,Escalations,Lease Type', 'Cafe,101,"2,000",1/1/2015,12/31/2021,$25.00,3%,NNN', 'Dental,102,"3,000",1/1/2018,12/31/2030,$22.00,3%,NNN'].join('\n'),
    )
    const c = (asOf?: string) => convertCommercial(grid, { today: '2026-10-04', asOf })!
    expect(c().blockers.join(' ')).toMatch(/1 lease it shows paying rent ended before today/)
    expect(c('2020-06-30').blockers).toEqual([])
    expect(c('2020-06-30').leases[1].rentPSF).toBeCloseTo(22 / 1.03 ** 2, 10)
  })

  it('takes the rent from the annual dollars when $/SF is only their rounding', () => {
    const rent = (psf: string, annual: string) =>
      convertCommercial(parseCSV(['Harbor Plaza', 'Tenant,Suite,SF,Lease Start,Lease Expiration,Rent PSF,Annual Rent', `Cafe,101,"3,000",1/1/2026,12/31/2031,${psf},"${annual}"`].join('\n')))!.leases[0].rentPSF
    expect(rent('$16.67', '$50,000')).toBeCloseTo(50_000 / 3000, 10)
    expect(rent('$16.00', '$48,000')).toBe(16)
    expect(rent('$16.67', '$55,000')).toBe(16.67)
  })

  it('takes escalations from a notes column only when every note is one', () => {
    const notes = (second: string) => {
      const head = 'Tenant,Suite,SF,Lease Start,Lease Expiration,Starting Annual Rent,Lease Type,Notes'
      return convertCommercial(parseCSV(['Harbor Plaza', head, 'Cafe,101,"2,000",1/1/2022,12/31/2031,"$50,000",NNN,3% annual increase', `Dental,102,"3,000",7/1/2020,6/30/2028,"$66,000",NNN,${second}`].join('\n')))!
    }
    expect(notes('2% annual increase').leases.map((l) => l.escalation?.[1])).toEqual([0.03, 0.02])
    expect(notes('Two 5-year options').leases.map((l) => l.escalation)).toEqual([null, null])
  })

  it('reads a date and a rent under a lease as its next rent step', () => {
    const c = convertCommercial(doc('A,1,"1,000",1/1/2022,1/1/2030,"$20,000",,NNN,', ',,,1/1/2027,,"$25,000",,,'))!
    expect(c.leases[0].escalation).toEqual(['steps', '2027-01-01: $25.00'])
    expect(c.blockers).toEqual([])
  })

  it('catches a total that doesn’t match, and flags a missing one', () => {
    const off = convertCommercial(doc('A,1,"1,000",1/1/2022,1/1/2030,"$20,000",3%,NNN,', 'Total,,"1,500",,,"$20,000",,,'))!
    expect(commercialMismatches(off).map((t) => t.label)).toEqual(['Rentable SF'])
    expect(commercialReady(off, false)).toBe(false)
    expect(commercialReady(off, true)).toBe(true)
    const none = convertCommercial(doc('A,1,"1,000",1/1/2022,1/1/2030,"$20,000",3%,NNN,'))!
    expect(none.flags.join()).toMatch(/No totals row/)
  })
})

/** A fictional rent roll laid out like the input sheet of a lease-by-lease model. */
const MODEL: Cell[][] = [
  [null, 'RENT ROLL'],
  [null, 'First lease', null, null, null, null, null, null, null, null, null, 'Next lease'],
  [null, null, null, null, 'Month', 'Month', 'Current', 'Current', 'Base Rent', 'Escalation', 'Reimb.', 'Market', 'Renewal', 'Downtime', null, 1, 1, 1],
  [null, 'Suite', 'Tenant', 'NRA (SF)', 'Start', 'Expire', 'Rent/SF', 'Rent', 'Inc. %', 'Month (#)', '%', 'Rent', 'Probability', 'Months', null, 1, 2, 3],
  [null, null, null, 10_000, null, null, 18.2, 182_000],
  [null, 'A', 'Larkspur Press', 6_000, 1, 18, 17, 102_000, 0.025, 1, 0, 19, 0.6, 7, null, 6_000, 6_000, 6_000],
  [null, 'B', 'Fennel & Co', 3_000, 1, 40, 20, 60_000, 0.025, 9, 1, 19, 0.6, 7, null, 3_000, 3_000, 3_000],
  [null, 'C', 'Vacant', 1_000, 5, 64, 20, 20_000, 0.025, 5, 0, 19, 0.6, 7, null, 0, 0, 0],
]
const without = (column: number) => MODEL.map((r) => r.filter((_, i) => i !== column))
const READY = { name: 'Larkspur Yard', monthOne: '2026-03-01', fill: { leaseType: 'modified-gross' } }

describe('a rent roll from a lease model', () => {
  it('is commercial despite a market rent column, and reads a two-row header beside month counters', () => {
    expect(detectLayout(MODEL)).toBe('commercial')
    const c = convertCommercial(MODEL, READY)!
    expect(c.headerRow).toBe(3)
    expect(c.fields.filter((f) => f.column !== null).map((f) => [f.key, c.columns[f.column!]])).toEqual([
      ['tenant', 'Tenant'],
      ['suite', 'Suite'],
      ['sf', 'NRA (SF)'],
      ['start', 'Month Start'],
      ['end', 'Month Expire'],
      ['rent', 'Current Rent/SF'],
      ['annualRent', 'Current Rent'],
      ['escalation', 'Base Rent Inc. %'],
      ['recovery', 'Reimb. %'],
    ])
    expect(c.rentBasis).toBe('current')
  })

  it('never reads month numbers as dates: it asks what month 1 is', () => {
    const c = convertCommercial(MODEL, { ...READY, monthOne: undefined })!
    expect(c.monthNumbers).toBe(true)
    expect(c.leases.map((l) => [l.start, l.end])).toEqual([[null, null], [null, null]])
    expect(c.blockers).toEqual([expect.stringContaining('Month 1 is')])
    const asked = convertCommercial(MODEL, READY)!
    expect(asked.blockers).toEqual([])
    expect(asked.asOf).toBe('2026-03-01')
    expect(asked.leases.map((l) => [l.start, l.end])).toEqual([['2026-03-01', '2027-08-31'], ['2026-03-01', '2029-06-30']])
    expect(asked.flags.join(' ')).toMatch(/2 leases start in month 1/)
    const result = parseRentRoll(commercialGrid(asked), { fileName: 'x.csv', asOf: '2026-03-01', details: { assetType: 'retail', buildingClass: 'B', submarket: 'olneyville' } })
    expect(result.issues.filter((i) => i.severity === 'error')).toEqual([])
  })

  it('reads an unlabeled totals row above the leases as totals, not as a vacant suite', () => {
    const c = convertCommercial(MODEL, READY)!
    expect(c.rentableSF).toBe(10_000)
    expect(c.totals.filter((t) => t.file !== null).map((t) => [t.label, t.file, t.match])).toEqual([
      ['Rentable SF', 10_000, true],
      ['Annual rent with vacant asking ($/yr)', 182_000, true],
    ])
    // An SF that isn't the suites' sum is still flagged as vacant space.
    const other = convertCommercial(MODEL.map((r, i) => (i === 4 ? [null, null, null, 9_000] : r)), READY)!
    expect(other.vacancies.map((v) => v.sf)).toEqual([1_000, 9_000])
    expect(other.flags.join(' ')).toMatch(/Row 5: no tenant, suite, dates or lease/)
  })

  it('takes a vacant suite’s lease-up from the lease the file assumes, not from the downtime after expirations', () => {
    expect(convertCommercial(MODEL, READY)!.vacancies).toEqual([{ row: 8, suite: 'C', sf: 1_000, leaseUp: 4, asking: 20 }])
    const dated = doc('A,1,"1,000",1/1/2022,1/1/2030,"$5,000",none,NNN,', 'Vacant,2,500,2/1/2027,1/31/2032,,,,')
    expect(convertCommercial(dated)!.vacancies[0].leaseUp).toBe(3)
  })

  it('doesn’t take captions over the columns for the property name', () => {
    expect(convertCommercial(MODEL, { ...READY, name: undefined })!.name).toBe('')
  })

  it('reads a recovery share of none or all, and asks about a part', () => {
    expect([0, 1, 0.5].map(readRecovery)).toEqual(['none', 'net', null])
  })

  it('flags escalations in another month than the start’s, and the columns it leaves out', () => {
    const flags = convertCommercial(MODEL, READY)!.flags.join(' ')
    expect(flags).toMatch(/other than the start's for Larkspur Press \(month 1\), Fennel & Co \(month 9\)/)
    expect(flags).toMatch(/Columns not used: Market Rent, Renewal Probability, Downtime Months\./)
  })

  it('takes a rent column that doesn’t say its unit as the year’s rent only when the figures agree', () => {
    const off = MODEL.map((r, i) => (i === 5 ? r.map((c, k) => (k === 7 ? 90_000 : c)) : r))
    expect(convertCommercial(off, READY)!.fields.find((f) => f.key === 'annualRent')!.column).toBeNull()
    expect(convertCommercial(without(6), READY)!.blockers.join(' ')).toMatch(/doesn't say what the rent is per/)
  })

  it('is found on a later sheet of a workbook', async () => {
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Cash flow'], ['Net income', 1, 2, 3]]), 'Model')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(MODEL), 'Rent Roll')
    const sheets = await readRentRollSheets('model.xlsx', new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' })))
    expect(sheets.map((s) => s.name)).toEqual(['Model', 'Rent Roll'])
    expect(pickSheet(sheets)).toBe(1)
    expect(pickSheet([sheets[1], sheets[0]])).toBe(0)
    expect(pickSheet([sheets[0], sheets[0]])).toBe(0)
    expect(convertCommercial(sheets[1].grid, READY)!.rentableSF).toBe(10_000)
  })
})
