import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DATA_FILES_ALLOWED, dataFileProblems, forbiddenTracked, misplacedDataFiles, privateDealProblems } from './privateDeals'

describe('private-deals/ stays out of Git', () => {
  it('has nothing tracked or staged besides its README, and is ignored', () => {
    expect(privateDealProblems()).toEqual([])
  })

  it('flags any tracked file other than the README', () => {
    expect(forbiddenTracked('private-deals/README.md\n')).toEqual([])
    expect(forbiddenTracked('private-deals/README.md\nprivate-deals/deal-x.json\nprivate-deals/deal-x/memo.md\n')).toEqual([
      'private-deals/deal-x.json',
      'private-deals/deal-x/memo.md',
    ])
  })
})

describe('spreadsheets and PDFs are committed only where they belong', () => {
  it('has none tracked or staged elsewhere', () => {
    expect(dataFileProblems()).toEqual([])
  })

  it('blocks them anywhere else, whatever the case of the extension', () => {
    const blocked = ['Model v2.xlsx', 'old.XLS', 'docs/om.pdf', 'docs/underwriting-deal-x.csv', 'src/data/rents.csv', 'public/t12.PDF', 'docs/samples-real/a.csv', 'x/docs/samples/a.csv', 'src/my__fixtures__/a.csv']
    expect(misplacedDataFiles(blocked)).toEqual(blocked)
  })

  it('allows the listed folders and files, and other file types', () => {
    const exact = DATA_FILES_ALLOWED.filter((a) => !a.endsWith('/'))
    expect(misplacedDataFiles(['docs/samples/a.pdf', 'docs/validation/b.xlsx', 'src/lib/underwriting/__fixtures__/c.csv', 'scripts/__fixtures__/d/e.xls', ...exact, 'README.md', 'src/lib/csv.ts'])).toEqual([])
  })
})

describe('the app never bundles private-deals/', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]))

  it('has no import or glob of private-deals/ under src/', () => {
    const offenders = files('src').filter((f) =>
      /(from\s+|import\s*\(\s*|import\.meta\.glob\w*\s*\(\s*\[?\s*)['"`][^'"`]*private-deals/.test(readFileSync(f, 'utf8')),
    )
    expect(offenders).toEqual([])
  })
})
