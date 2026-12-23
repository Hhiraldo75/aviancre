import { fmt } from '../format'
import { CITY_LIST_YEAR, COMPS_SINCE, NOMINAL_PRICE, RATIO_RANGE, type ExcludeReason } from './rules'
import { COMP_GROUPS, FEW_SALES, MIN_FOR_MEDIAN, pricePerSF, restsOnFew } from './stats'
import type { CompCheck, CompGroup, CompReview, CompsSnapshot, GroupStats, MedianStat, PriceTwin, ReviewReason, ReviewSale } from './types'

/** Every transfer the refresh looked at, counted: saved in the snapshot and printed in docs/comps-coverage.md. */
export interface CompsCoverage {
  /** Commercial transfers since `COMPS_SINCE`, one per parcel. */
  transfers: number
  excluded: Partial<Record<ExcludeReason, number>>
  /** Valid sales on the city's 2024 list that the parcel layer no longer shows as commercial. */
  fromCityList: { found: number; added: number; review: number; excluded: Partial<Record<ExcludeReason, number>> }
  needsReview: Partial<Record<ReviewReason, number>>
  checks: Partial<Record<CompCheck, number>>
  byYear: Record<string, Partial<Record<CompCheck, number>>>
  /** Priced transfers each multi-property check flags; one sale can trip several. */
  multiProperty: { flagged: number; sameOwnerOnPlat: number; sharedDeed: number; adjoiningOtherPlat: number; onlyNewChecks: number }
  /** Our rules against the assessor's 2024 codes. */
  cityList: {
    valid: number
    /** Valid sales our rules alone would have left out. */
    restored: number
    restoredFrom: Record<string, number | undefined>
    multiParcel: number
    multiParcelCaught: number
    passedOurRules: number
    passedNotOnList: number
  }
  /** Office, retail and untyped comps by what typed them; `osmCondos` are units typed from tags on the whole lot. */
  typing: {
    osm: number
    city: number
    none: number
    osmCondos: number
    /** Sales the city types otherwise than their OpenStreetMap tags, and the group they went to. */
    conflicts: { address: string; unit?: string; saleDate: string; group: CompGroup; osm: 'office' | 'retail'; cityType: string; year: 2023 | 2024 }[]
  }
  /** Every decision on file, with its sale's date and ratios when the sale is still in the data. */
  decisions: (Omit<CompReview, 'id'> & { saleDate?: string; ratio?: number; ratio2026?: number; book?: string; page?: string })[]
  /** Priced transfers, and those with no earlier owner to compare surnames with. */
  priced: number
  sellerNotFound: number
  keptFromEarlier: number
  groups: Record<CompGroup, GroupStats>
}

const EXCLUDED: Record<ExcludeReason, string> = {
  nominal: `Price under ${fmt.usd(NOMINAL_PRICE)} (nearly all $0)`,
  'city-multi-parcel': `City's ${CITY_LIST_YEAR} code: multi-parcel sale`,
  'city-outlier': `City's ${CITY_LIST_YEAR} code: outlier`,
  'city-other': `City's ${CITY_LIST_YEAR} code: another code that isn't "valid"`,
  'multi-property': 'Our rule: likely part of a multi-property sale',
  lender: 'Our rule: buyer is a lender or HUD (foreclosure)',
  family: 'Our rule: buyer and seller share a surname',
  'no-building-sf': 'No building SF in the city record',
  residential: 'City now records it as a house of 5 units or fewer',
  rejected: 'Rejected by the analyst',
}

/** Which of our rules a restored sale had tripped. */
const VERDICTS: Record<string, string> = { 'multi-property': 'multi-property', lender: 'lender buyer', family: 'shared surname', review: 'price range' }

export const REVIEW_REASONS: Record<ReviewReason, string> = {
  'below-range': `Below ${RATIO_RANGE.low}x`,
  'above-range': `Above ${RATIO_RANGE.high}x`,
  'no-assessed-value': 'No assessed value',
  'same-price-and-date': 'Same price and date as another parcel',
  'on-hold': 'Passed the rules, held by the analyst',
}

export const CHECK_LABELS: Record<CompCheck, string> = {
  'city-verified': 'City-verified',
  'passed-checks': 'Passed our checks',
  'not-on-2024-list': "Not on the city's 2024 list",
  approved: 'Approved after review',
}
const CHECKS = Object.keys(CHECK_LABELS) as CompCheck[]

const sum = (r: Partial<Record<string, number>>) => Object.values(r).reduce<number>((s, n) => s + (n ?? 0), 0)
const share = (n: number, of: number) => (of ? fmt.pct(n / of, 0) : '0%')
const stat = (m: MedianStat, unit = '') => `${m.median === null ? '–' : `${fmt.usd(m.median)}${unit}`} (${m.count}${restsOnFew(m) ? ', few' : ''})`
const times = (n: number | undefined) => (n === undefined ? '–' : `${n.toFixed(2)}x`)
export const deed = (s: { book?: string; page?: string }) => (s.book && s.page ? `${s.book}/${s.page}` : '–')
const at = (s: { address: string; unit?: string }) => `${s.address}${s.unit ? `, unit ${s.unit}` : ''}`

/** "24 - Parking Gara" is "Parking Garage": the city's field cuts names short. */
const CUT_SHORT: Record<string, string> = { 'Parking Gara': 'Parking garage', 'Telephone Bl': 'Telephone building', 'Office Bldg Class B': 'Office building, class B', 'Service Shop': 'Service shop' }
const cityTypeName = (type: string) => {
  const name = type.replace(/^\S+ - /, '')
  return CUT_SHORT[name] ?? name
}

/** The same deed on another parcel is one sale under two lot numbers, or one deed for two lots. */
const twinText = (s: ReviewSale) => (t: PriceTwin) => `${t.address}, deed ${deed(t)}${deed(t) !== '–' && deed(t) === deed(s) ? ' (the same deed)' : ''}`

const exclusions = (of: Partial<Record<ExcludeReason, number>>) => (Object.keys(EXCLUDED) as ExcludeReason[]).filter((k) => of[k]).map((k) => [EXCLUDED[k], of[k]!] as const)

/** docs/comps-coverage.md. */
export function compsReport({ meta, sales, review }: CompsSnapshot): string {
  const c = meta.coverage
  const list = c.cityList
  const added = c.fromCityList
  const mf = c.groups.multifamily.perUnit!
  const unlisted = share(list.passedNotOnList, list.passedOurRules)
  const undecided = review.filter((s) => !s.held)
  const held = review.filter((s) => s.held)
  const settled = c.decisions.filter((d) => d.decision !== 'hold')
  const lost = c.decisions.filter((d) => !d.saleDate)
  return [
    '# Sale comps: coverage',
    '',
    `${meta.credit}. Retrieved ${meta.retrievedAt} with \`npm run comps:refresh\`${meta.layerEditedAt ? `; the city last edited the parcel layer on ${meta.layerEditedAt}` : ''}.`,
    '',
    `Recorded sales of commercial property since ${COMPS_SINCE}. The city has not reviewed or endorsed this list. No owner, buyer or seller names are saved; the refresh reads owner names in memory for the checks below.`,
    '',
    '## From transfers to comps',
    '',
    '| | Sales |',
    '|---|---:|',
    `| Commercial transfers since ${COMPS_SINCE}, latest per parcel | ${c.transfers} |`,
    ...exclusions(c.excluded).map(([label, n]) => `| Excluded. ${label} | −${n} |`),
    `| Added. Valid ${CITY_LIST_YEAR} sales on the city's list that the parcel layer no longer shows as commercial | +${added.found} |`,
    ...exclusions(added.excluded).map(([label, n]) => `| Excluded from those. ${label} | −${n} |`),
    ...(c.keptFromEarlier ? [`| Kept from earlier refreshes (parcel has since changed hands) | +${c.keptFromEarlier} |`] : []),
    `| Needs review: ${held.length} on hold, ${undecided.length} not decided (listed below, in no median) | −${review.length} |`,
    `| **Comps** | **${sales.length}** |`,
    '',
    `Multi-property checks flag ${c.multiProperty.flagged} priced transfers: ${c.multiProperty.sameOwnerOnPlat} where the buyer owns another lot on the same plat, ${c.multiProperty.sharedDeed} where another parcel has the same deed book and page, and ${c.multiProperty.adjoiningOtherPlat} where the buyer owns an adjoining lot on a different plat. One sale can trip more than one. Caught only by the last two checks: ${c.multiProperty.onlyNewChecks}.`,
    '',
    `## Against the city's ${CITY_LIST_YEAR} codes`,
    '',
    `The assessor published validity codes for ${CITY_LIST_YEAR} only. Where a sale has one, it overrides our rules both ways, except that a price and date shared with another parcel goes to review.`,
    '',
    `- **Restored:** ${list.restored} of the ${list.valid} sales the city codes valid would have been left out by our rules (${Object.entries(list.restoredFrom).map(([k, n]) => `${VERDICTS[k] ?? k} ${n}`).join(', ')}).`,
    `- **Multi-parcel:** our rules caught ${list.multiParcelCaught} of the ${list.multiParcel} the city codes multi-parcel.`,
    `- **Added:** ${added.added} of ${added.found} valid sales the parcel layer no longer shows as commercial, with the ${CITY_LIST_YEAR} list's own price, date and building SF. ${added.review} went to review as possible duplicates.`,
    `- **Not on the city's list:** ${list.passedNotOnList} of the ${list.passedOurRules} ${CITY_LIST_YEAR} sales that pass our rules (${unlisted}). They are labeled "${CHECK_LABELS['not-on-2024-list']}" and left out of every median. **Other years have no city list to check against, so a similar share of their "${CHECK_LABELS['passed-checks']}" sales may not be valid market sales.**`,
    '',
    '## Medians by type',
    '',
    `Price per SF of gross building area, using the city's current building size (its ${CITY_LIST_YEAR} size for sales added from the list): not rentable SF, and not necessarily the size when it sold. The number of sales is in parentheses, with "few" under ${FEW_SALES}. With fewer than ${MIN_FOR_MEDIAN} sales there is no median. "Combined" is city-verified, passed our checks and approved.`,
    '',
    '| Type | Listed | City-verified $/gross SF | Combined $/gross SF | Listed, not in medians |',
    '|---|---:|---:|---:|---:|',
    ...COMP_GROUPS.map(({ id, label }) => {
      const g = c.groups[id]
      return `| ${label} | ${g.listed} | ${stat(g.cityVerified)} | ${stat(g.combined)} | ${g.notOn2024List} |`
    }),
    '',
    `Multifamily per unit: ${stat(mf.cityVerified, '/unit')} city-verified, ${stat(mf.combined, '/unit')} combined.`,
    '',
    '## By year',
    '',
    `| Year | ${CHECKS.map((k) => CHECK_LABELS[k]).join(' | ')} | Total |`,
    `|---|${CHECKS.map(() => '---:|').join('')}---:|`,
    ...Object.entries(c.byYear).map(([y, n]) => `| ${y} | ${CHECKS.map((k) => n[k] ?? 0).join(' | ')} | ${sum(n)} |`),
    '',
    '## Office, retail or not recorded',
    '',
    `The city's use codes don't separate office from retail. ${c.typing.osm} comps are typed from the OpenStreetMap tags in the citywide snapshot, ${c.typing.city} from the city's building type, and ${c.typing.none} have neither, or a city type that is neither (such as a service shop or garage). Those are in their own group and in no office or retail median.`,
    ...(c.typing.osmCondos ? ['', `${c.typing.osmCondos} of them are condo units typed from tags anywhere on their lot, which may belong to another unit.`] : []),
    ...(c.typing.conflicts.length
      ? [
          '',
          `Where the city types a building otherwise than its OpenStreetMap tags, the city wins. Its type comes from the ${CITY_LIST_YEAR} list, else from its parcel file of January 2023, which can predate the sale. That file repeats one unit's type across a condo lot, so it only counts for a condo when the unit matches.`,
          '',
          '| Address | Sale date | OpenStreetMap | City building type | Now listed under |',
          '|---|---|---|---|---|',
          ...c.typing.conflicts.map((t) => `| ${at(t)} | ${t.saleDate} | ${fmt.label(t.osm)} | ${cityTypeName(t.cityType)} (${t.year}) | ${COMP_GROUPS.find((g) => g.id === t.group)!.label} |`),
        ]
      : []),
    '',
    '## Needs review',
    '',
    `Price below ${RATIO_RANGE.low}x or above ${RATIO_RANGE.high}x the current assessed value, no assessed value, or the same price and date as another parcel. None is in a list or a median until approved in \`src/data/compReviews.ts\`. The 2026 tax roll is a reference only.`,
    ...reviewTable('Not decided', undecided),
    ...reviewTable('On hold', held),
    '',
    '## Decisions on file',
    '',
    'Approved and rejected sales. A refresh reads these before any rule, so it never undoes one.',
    '',
    '| Address | Sale date | Price | ÷ assessed | ÷ 2026 roll | Deed | Decision | Reason |',
    '|---|---|---:|---:|---:|---|---|---|',
    ...settled.map((d) => `| ${d.address} | ${d.saleDate ?? '–'} | ${fmt.usd(d.price)} | ${times(d.ratio)} | ${times(d.ratio2026)} | ${deed(d)} | ${d.decision === 'approve' ? 'Approved' : 'Rejected'} ${d.decidedAt} | ${d.reason} |`),
    ...(lost.length ? ['', `No longer in the city's data, or recorded at another price: ${lost.map((d) => d.address).join(', ')}.`] : []),
    '',
    '## What this can miss',
    '',
    `- Outside ${CITY_LIST_YEAR} there is no deed type, so a foreclosure sold to an outside buyer near assessed value looks like a normal sale.`,
    '- Related companies with different names look like strangers. The surname check needs a person on one side.',
    `- The surname check could not run on ${c.sellerNotFound} of the ${c.priced} priced transfers: no earlier tax roll shows a different owner.`,
    '- A buyer who already owned a lot on the plat is flagged as a multi-property sale even when only one lot sold.',
    `- The parcel layer keeps only a parcel's latest transfer. Apart from the ${CITY_LIST_YEAR} list, sales replaced before the first refresh are not here.`,
    '- Building area and assessed value are current, not as of the sale. A later renovation or addition skews both.',
    '- Public sale records include no income, so no cap rate is shown.',
    '',
    '## Sources',
    '',
    ...meta.sources.map((s) => `- ${s.name}: ${s.url}`),
    '',
  ].join('\n')
}

function reviewTable(title: string, sales: ReviewSale[]): string[] {
  if (!sales.length) return []
  return [
    '',
    `### ${title} (${sales.length})`,
    '',
    '| Address | Sale date | Price | Gross SF | $/gross SF | ÷ assessed | ÷ 2026 roll | Deed | Why |',
    '|---|---|---:|---:|---:|---:|---:|---|---|',
    ...[...sales]
      .sort((a, b) => a.reason.localeCompare(b.reason) || (a.ratio ?? 0) - (b.ratio ?? 0) || a.id.localeCompare(b.id))
      .map((s) => {
        const why = [REVIEW_REASONS[s.reason] + (s.twins ? `: ${s.twins.map(twinText(s)).join('; ')}` : ''), s.held].filter(Boolean).join('. ')
        return `| ${at(s)} | ${s.saleDate} | ${fmt.usd(s.price)} | ${fmt.int(s.grossSF)} | ${fmt.usd(pricePerSF(s))} | ${times(s.ratio)} | ${times(s.ratio2026)} | ${deed(s)} | ${why} |`
      }),
  ]
}
