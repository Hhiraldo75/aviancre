import { describe, expect, it } from 'vitest'
import template from '../../../docs/samples/sale-comps-template.csv?raw'
import { checkUserComp, COMP_COLUMNS, compCells, CSV_HEADER, isUserComp, linkProblem, readUserComps, SAMPLE_COMPS, userCompsCSV, userCompsTemplate, withCapBasis, type CompField, type UserCompEntry } from './userComps'

const TODAY = '2026-12-22'
const LINK = 'https://journal.fake/a-sale'
const good: Partial<Record<CompField, string>> = {
  address: '100 Westminster St',
  type: 'Office',
  saleDate: '3/31/2026',
  price: '$1,250,000',
  buildingSF: '10,000',
  sfBasis: 'Gross',
  sourceName: 'Made-up Journal',
  sourceLink: LINK,
  lookedUp: '2026-12-01',
}
const check = (over: Partial<Record<CompField, string>> = {}) => checkUserComp((f) => ({ ...good, ...over })[f], TODAY)
/** The fields with a problem, and only those. */
const wrong = (over: Partial<Record<CompField, string>>) => {
  const { comp, issues } = check(over)
  expect(comp === undefined).toBe(issues.length > 0)
  return issues.map((i) => i.field)
}
const says = (over: Partial<Record<CompField, string>>) => check(over).issues.map((i) => i.message).join(' ')

describe('a comp the analyst adds', () => {
  it('is read with its source and lookup date', () => {
    expect(check()).toEqual({
      issues: [],
      comp: { address: '100 Westminster St', city: 'Providence', type: 'office', saleDate: '2026-03-31', price: 1_250_000, buildingSF: 10_000, sfBasis: 'gross', source: { name: 'Made-up Journal', url: LINK }, lookedUpAt: '2026-12-01' },
    })
  })

  it('needs every required field', () => {
    for (const f of ['address', 'type', 'saleDate', 'price', 'buildingSF', 'sfBasis', 'sourceName', 'sourceLink', 'lookedUp'] as const) expect([f, wrong({ [f]: '  ' })]).toEqual([f, [f]])
  })

  it('can have units instead of SF only when it is apartments', () => {
    expect(check({ type: 'Apartments', buildingSF: '', sfBasis: '', units: '12' }).comp).toMatchObject({ type: 'multifamily', units: 12 })
    expect(check({ type: 'Apartments', buildingSF: '', sfBasis: '', units: '12' }).comp).not.toHaveProperty('buildingSF')
    expect(wrong({ type: 'Multifamily', buildingSF: '', sfBasis: '' })).toEqual(['units'])
    expect(wrong({ buildingSF: '', sfBasis: '', units: '12' })).toEqual(['buildingSF'])
    expect(wrong({ units: '12.5' })).toEqual(['units'])
  })

  it('refuses dates that are wrong, in the future or in the wrong order', () => {
    expect(wrong({ saleDate: '2026-02-30' })).toEqual(['saleDate'])
    expect(wrong({ saleDate: '2026-12-23' })).toEqual(['saleDate'])
    expect(wrong({ lookedUp: '2026-12-23' })).toEqual(['lookedUp'])
    expect(says({ lookedUp: '2026-03-30' })).toBe('Looked up on Mar 30, 2026, before the sale on Mar 31, 2026.')
    expect(wrong({ saleDate: TODAY, lookedUp: TODAY })).toEqual([])
  })

  it('refuses prices, sizes, types and bases it can’t use', () => {
    expect(wrong({ price: '9,999' })).toEqual(['price'])
    expect(wrong({ price: '1.2M' })).toEqual(['price'])
    expect(wrong({ price: '-500000' })).toEqual(['price'])
    expect(wrong({ buildingSF: '12' })).toEqual(['buildingSF'])
    expect(wrong({ type: 'Hotel' })).toEqual(['type'])
    expect(wrong({ sfBasis: 'net' })).toEqual(['sfBasis'])
    expect(['mixed use', 'Mixed-Use', 'MIXED USE'].map((type) => check({ type }).comp?.type)).toEqual(['mixed-use', 'mixed-use', 'mixed-use'])
    expect(['GBA', 'gross SF', 'Rentable', 'RSF'].map((sfBasis) => check({ sfBasis }).comp?.sfBasis)).toEqual(['gross', 'gross', 'rentable', 'rentable'])
  })

  it('keeps the street and unit, and sends another city to its own field', () => {
    expect(check({ address: '100 Westminster St, Unit 2, Providence, RI 02903' }).comp?.address).toBe('100 Westminster St, Unit 2')
    expect(says({ address: '100 Main St, Pawtucket, RI' })).toContain('"Pawtucket" goes in City')
    expect(check({ address: '100 Main St, Pawtucket, RI', city: 'Pawtucket, RI' }).comp).toMatchObject({ address: '100 Main St', city: 'Pawtucket' })
    expect(check({ city: 'providence' }).comp?.city).toBe('Providence')
    expect(wrong({ address: '12345' })).toEqual(['address'])
  })

  it('takes only real web links', () => {
    expect(linkProblem('https://journal.fake/x?y=1')).toBeNull()
    for (const bad of ['journal.fake/x', 'javascript:alert(1)', 'file:///etc/hosts', 'https://intranet/x', 'https://example.com/made-up', 'https://news.example.org']) expect([bad, linkProblem(bad)]).toEqual([bad, expect.any(String)])
  })
})

describe('a reported cap rate', () => {
  const cap = { capRate: '6.5', capBasis: 'In-place', capSource: 'Broker release', capLink: 'https://broker.fake/x' }

  it('is kept as published, with its own source and link', () => {
    expect(check(cap).comp?.cap).toEqual({ rate: 0.065, basis: 'in-place', source: 'Broker release', url: 'https://broker.fake/x' })
    expect(['6.35', '6.35%', '6.35 %', '7'].map((capRate) => check({ ...cap, capRate }).comp?.cap?.rate)).toEqual([0.0635, 0.0635, 0.0635, 0.07])
    expect(check().comp).not.toHaveProperty('cap')
  })

  it('comes with its basis, source and link or not at all', () => {
    expect(wrong({ capRate: '6.5' })).toEqual(['capBasis', 'capSource', 'capLink'])
    expect(wrong({ capBasis: 'In-place' })).toEqual(['capRate', 'capSource', 'capLink'])
    expect(wrong({ capSource: 'Broker release', capLink: 'https://broker.fake/x' })).toEqual(['capRate', 'capBasis'])
    expect(wrong({ ...cap, capLink: '' })).toEqual(['capLink'])
    expect(wrong({ ...cap, capLink: 'broker' })).toEqual(['capLink'])
  })

  it('has to say in-place, pro forma or not stated', () => {
    const basis = (capBasis: string) => check({ ...cap, capBasis }).comp?.cap?.basis
    expect(['in place', 'In-Place', 'pro forma', 'Pro-Forma', 'proforma', 'not stated', 'Not-stated'].map(basis)).toEqual(['in-place', 'in-place', 'pro-forma', 'pro-forma', 'pro-forma', 'not-stated', 'not-stated'])
    expect(says({ ...cap, capBasis: '' })).toBe('Say whether the cap rate is in-place, pro forma or not stated.')
    expect(wrong({ ...cap, capBasis: 'market' })).toEqual(['capBasis'])
  })

  it('refuses an unclear or impossible rate', () => {
    expect(says({ ...cap, capRate: '0.065' })).toBe('"0.065" is unclear. Write 6.5 or 6.5% for a 6.5% cap rate.')
    for (const capRate of ['65', '1.9', '0', '-6', '21%', '0.065%', 'n/a']) expect([capRate, wrong({ ...cap, capRate })]).toEqual([capRate, ['capRate']])
    expect(['2', '20'].map((capRate) => check({ ...cap, capRate }).comp?.cap?.rate)).toEqual([0.02, 0.2])
  })
})

describe('the analyst’s answers about a look-alike sale', () => {
  it('are yes or no, and not both the same deal and a different sale', () => {
    expect(check({ sameDeal: 'yes' }).comp).toMatchObject({ sameDeal: true })
    expect(check({ sameDeal: 'No', differentSale: 'Y' }).comp).toMatchObject({ differentSale: true })
    expect(check({ sameDeal: 'No' }).comp).not.toHaveProperty('sameDeal')
    expect(wrong({ sameDeal: 'maybe' })).toEqual(['sameDeal'])
    expect(says({ sameDeal: 'Yes', differentSale: 'Yes' })).toContain('both the same deal and a different sale')
  })
})

describe('a CSV of comps', () => {
  const HEADER = 'Address,Type,Sale date,Price,Building SF,SF basis,Units,Source name,Source link,Looked up,Cap rate,Cap rate source,Cap rate link'
  const ROW = `1 Main St,Retail,2025-05-01,900000,4000,gross,,Made-up Journal,${LINK},2026-01-05,,,`
  const read = (...lines: string[]) => readUserComps(lines.join('\n'), TODAY)

  it('gives every problem its row and column, and adds nothing until all rows pass', () => {
    const r = read(HEADER, ROW, '', `2 Main St,Hotel,2025-05-01,900000,4000,gross,,Made-up Journal,${LINK},2026-01-05,,,`, `3 Main St,Retail,soon,5,4000,gross,,Made-up Journal,${LINK},2026-01-05,,,`)
    expect(r.issues.map((i) => [i.row, i.column])).toEqual([
      [4, 'Type'],
      [5, 'Sale date'],
      [5, 'Price'],
    ])
    expect(r.added).toEqual([])
  })

  it('skips blank rows and still counts them', () => {
    const r = read(HEADER, ',,,,,,,,,,,,', ROW)
    expect(r.added.map((a) => [a.row, a.comp.address])).toEqual([[3, '1 Main St']])
  })

  it('names the columns it doesn’t use, and never keeps a buyer or seller', () => {
    const r = read(`${HEADER},Buyer,Seller`, `${ROW},Jane Doe,Acme LLC`)
    expect(r.ignored).toEqual(['Buyer', 'Seller'])
    expect(r.added).toHaveLength(1)
    expect(JSON.stringify(r.added)).not.toMatch(/Jane|Acme/)
  })

  it('takes its columns in any order, and a file from Excel', () => {
    const r = readUserComps(`\ufeffPrice,address,TYPE,Sale Date,Building SF,SF Basis,Source Name,Source Link,Looked Up\r\n"$900,000",1 Main St,Retail,5/1/2025,"4,000",Gross,Made-up Journal,${LINK},1/5/2026\r\n`, TODAY)
    expect(r.issues).toEqual([])
    expect(r.added[0].comp).toMatchObject({ price: 900_000, saleDate: '2025-05-01', lookedUpAt: '2026-01-05', city: 'Providence' })
  })

  it('says when the file, its header or its commas are wrong', () => {
    const messages = (...lines: string[]) => read(...lines).issues.map((i) => i.message).join(' ')
    expect(messages('')).toBe('The file is empty.')
    expect(messages(HEADER)).toContain('no comps under them')
    expect(messages('Address,Price', '1 Main St,5')).toContain('Missing columns "Type", "Sale date", "Source name", "Source link", "Looked up"')
    expect(messages(HEADER, `${ROW},stray`)).toContain('Put quotes around')
  })

  it('exports what it can import again unchanged, skipping exact repeats', () => {
    const comps: UserCompEntry[] = [
      { address: '1 Main St, Unit 2', city: 'Cranston', type: 'mixed-use', saleDate: '2025-05-01', price: 900_000.5, buildingSF: 4_000, sfBasis: 'rentable', source: { name: 'The "Journal", Sunday', url: LINK }, lookedUpAt: '2026-01-05', sameDeal: true, cap: { rate: 0.0633, basis: 'pro-forma', source: 'Made-up Broker', url: LINK } },
      { address: '5 Oak St', city: 'Providence', type: 'multifamily', saleDate: '2024-05-01', price: 800_000, units: 8, source: { name: '=HYPERLINK("x")', url: LINK }, lookedUpAt: '2026-01-05', differentSale: true },
    ]
    const csv = userCompsCSV(comps)
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`)
    expect(readUserComps(csv, TODAY).added.map((a) => a.comp)).toEqual(comps)
    expect(readUserComps(csv, TODAY, comps)).toMatchObject({ added: [], repeats: [2, 3], issues: [] })
    expect(readUserComps(csv + csv.split('\n')[1] + '\n', TODAY).repeats).toEqual([4])
  })
})

describe('the template', () => {
  it('is the committed sample file', () => {
    expect(template).toBe(userCompsTemplate())
    expect(template.split('\n')[0]).toBe(CSV_HEADER.join(','))
  })

  it('says closed sales only in its price column, which reads as Price', () => {
    expect(CSV_HEADER).toEqual(Object.values(COMP_COLUMNS).map((c) => (c === 'Price' ? 'Price (closed sales only; no asking prices)' : c)))
  })

  it('has made-up rows that would pass but for their made-up links, so none can be imported', () => {
    const r = readUserComps(template, TODAY)
    expect(r.added).toEqual([])
    expect(new Set(r.issues.map((i) => i.row))).toEqual(new Set([2, 3, 4, 5]))
    expect(r.issues.every((i) => i.message.startsWith('example.com is a made-up address'))).toBe(true)
    expect(readUserComps(template.replaceAll('example.com', 'journal.fake'), TODAY).added.map((a) => a.comp)).toEqual(SAMPLE_COMPS.map((c) => JSON.parse(JSON.stringify(c).replaceAll('example.com', 'journal.fake'))))
  })
})

describe('a stored comp', () => {
  const stored = { ...check({ capRate: '6.5', capBasis: 'In-place', capSource: 'Made-up Broker', capLink: LINK }).comp!, id: 'comp-1' }

  it('is checked before it is used', () => {
    expect(isUserComp(stored)).toBe(true)
    expect(isUserComp(JSON.parse(JSON.stringify(stored)))).toBe(true)
    const { id: _, ...noId } = stored
    for (const bad of [null, 'x', {}, noId, { ...stored, price: '5' }, { ...stored, type: 'hotel' }, { ...stored, buildingSF: undefined }, { ...stored, source: null }, { ...stored, source: { name: 'x', url: 'javascript:alert(1)' } }, { ...stored, cap: { ...stored.cap, url: 'javascript:alert(1)' } }, { ...stored, cap: null }])
      expect([bad, isUserComp(bad)]).toEqual([bad, false])
  })

  it('from before cap rates had a basis is kept as "not stated"', () => {
    const { basis: _, ...cap } = stored.cap!
    const old = { ...stored, cap }
    expect(isUserComp(old)).toBe(false)
    expect(withCapBasis(old)).toEqual({ ...stored, cap: { ...cap, basis: 'not-stated' } })
    expect(isUserComp(withCapBasis(old))).toBe(true)
    for (const same of [stored, null, 'x', { ...stored, cap: undefined }]) expect(withCapBasis(same)).toBe(same)
  })

  it('fills the form with what reads back the same', () => {
    const { id: _, ...entry } = stored
    const cells = compCells(entry)
    expect(checkUserComp((f) => cells[f], TODAY).comp).toEqual(entry)
  })
})
