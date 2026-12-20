import { describe, expect, it } from 'vitest'
import { parseCSV } from './csv'
import { commercialCSV, commercialGrid, commercialMismatches, commercialReady, convertCommercial, leaseDate, readEscalation, readLeaseType, readRecovery } from './rentRollCommercial'
import { detectLayout } from './rentRollConvert'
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
    expect(current.leases.map((l) => l.rentPSF)).toEqual([25, 20])
    // The check is against the rents as the file states them.
    expect(commercialMismatches(current)).toEqual([])
    expect(convertCommercial(grid('10/1/2026'), { rentBasis: 'starting' })!.leases[0].rentPSF).toBe(26.5225)
    // Before the first anniversary nothing has escalated, so there is nothing to ask.
    expect(convertCommercial(grid('2/28/2025'))!.blockers).toEqual([])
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
