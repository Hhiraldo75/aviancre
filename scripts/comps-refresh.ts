/**
 * Pulls real commercial sales from the City of Providence's public layers and
 * writes the snapshot the app's comps come from:
 *
 *   npm run comps:refresh
 *
 * Sources: the city parcel layer (each parcel's latest transfer), the
 * assessor's 2024 valid-sales layer (validity codes), the tax rolls (the owner
 * before the sale) and the committed citywide snapshot (OpenStreetMap tags,
 * neighborhood, location). Rules in src/lib/comps/rules.ts.
 *
 * Writes public/data/comps/sales.json and docs/comps-coverage.md. Owner names
 * are held in memory for the multi-property, lender and family checks only:
 * never write or print one, and `namesIn` stops the run if one gets through.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { MultiPolygon, Polygon } from 'geojson'
import { COMP_REVIEWS } from '../src/data/compReviews'
import type { CitywideSnapshot } from '../src/lib/citywide/types'
import { buildComps, type Candidate } from '../src/lib/comps/build'
import { isLender, namesIn, ownerKey, priorOwner, sharesSurname, type PriorOwner } from '../src/lib/comps/owners'
import { compsReport } from '../src/lib/comps/report'
import { ADJOINING_M, compGroup, COMPS_SINCE, NO_SIGNALS, NOMINAL_PRICE, outlineDistanceM, parseCityCode, type CityCode } from '../src/lib/comps/rules'
import type { CompsSnapshot } from '../src/lib/comps/types'
import { interiorPoint } from '../src/lib/geo'
import { LAYERS, pvdLayer, type FeatureCollection } from '../src/services/providenceGis'

const OUT = resolve('public/data/comps/sales.json')
const REPORT = resolve('docs/comps-coverage.md')
const PARCELS = pvdLayer(LAYERS.parcels)
const VALID_SALES = 'https://services6.arcgis.com/wv9mHoqblhTsnqdG/arcgis/rest/services/Parcels_wCAMA_Valid_Sales_2024_Reval/FeatureServer/24'
/** Tax rolls by fiscal year. Each lists owners as of about the December 31 a year and a half before it ends. */
const TAX_ROLLS: Record<number, string> = { 2023: 'fd8d-n74v', 2024: 'xvti-7dtw', 2025: '6ub4-iebe', 2026: 'p9dd-mw2m' }
const PAGE = 2_000
const PARALLEL = 4
const FIELDS =
  'OBJECTID,PIN,PROPID,PlatNum,UnitNum,ParcAddress,MuniUseCode,SalePrice,SaleDate,LastBook,LastPage,AssessedValueTotal,GrBldgArea,NumUnits,YearBuilt,Owner1,Owner2'

type Row = Record<string, string | number | null | undefined>

async function getJSON<T>(url: string, body?: URLSearchParams, tries = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { method: body ? 'POST' : 'GET', body, headers: { 'User-Agent': 'aviancre-comps-refresh' }, signal: AbortSignal.timeout(60_000) })
      if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`)
      const json = (await res.json()) as T & { error?: { message?: string } }
      if (json && typeof json === 'object' && 'error' in json && json.error) throw new Error(json.error.message ?? 'service error')
      return json
    } catch (err) {
      if (attempt >= tries) throw err
      console.warn(`  retrying (${(err as Error).message})`)
      await new Promise((r) => setTimeout(r, 2_000 * attempt))
    }
  }
}

/** Runs the jobs a few at a time, to go easy on the city's servers. */
async function inParallel<A, B>(items: A[], job: (item: A) => Promise<B>): Promise<B[]> {
  const out: B[] = []
  for (let i = 0; i < items.length; i += PARALLEL) out.push(...(await Promise.all(items.slice(i, i + PARALLEL).map(job))))
  return out
}

const chunks = <T>(items: T[], size: number) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size))

/** Every row of a layer, without outlines; checked against the layer's own count. */
async function layerRows(layer: string, outFields: string, orderBy: string): Promise<Row[]> {
  const query = (p: Record<string, string>) => `${layer}/query?${new URLSearchParams({ where: '1=1', f: 'json', ...p })}`
  const { count } = await getJSON<{ count: number }>(query({ returnCountOnly: 'true' }))
  const offsets = Array.from({ length: Math.ceil(count / PAGE) }, (_, i) => i * PAGE)
  const pages = await inParallel(offsets, (offset) =>
    getJSON<{ features: { attributes: Row }[] }>(
      query({ outFields, returnGeometry: 'false', orderByFields: orderBy, resultOffset: String(offset), resultRecordCount: String(PAGE) }),
    ),
  )
  const rows = pages.flatMap((p) => p.features.map((f) => f.attributes))
  if (rows.length !== count) throw new Error(`Expected ${count} rows, got ${rows.length}; the layer changed during the pull, run it again`)
  return rows
}

async function outlines(objectIds: number[]): Promise<Map<number, Polygon | MultiPolygon>> {
  const pages = await inParallel(chunks(objectIds, 200), (ids) =>
    getJSON<FeatureCollection>(`${PARCELS}/query`, new URLSearchParams({ objectIds: ids.join(','), outFields: 'OBJECTID', returnGeometry: 'true', outSR: '4326', f: 'geojson' })),
  )
  return new Map(
    pages.flatMap((p) =>
      p.features.flatMap((f): [number, Polygon | MultiPolygon][] => {
        const g = f.geometry
        return g?.type === 'Polygon' || g?.type === 'MultiPolygon' ? [[Number(f.properties?.OBJECTID), g]] : []
      }),
    ),
  )
}

/** The owners of these parcels on one year's tax roll. */
async function rollOwners(year: number, parcelIds: string[]): Promise<Map<string, PriorOwner>> {
  const select = year >= 2026 ? 'tax_map,owner' : 'tax_map,first_name,last_name,company'
  const pages = await inParallel(chunks(parcelIds, 100), (ids) =>
    getJSON<Record<string, string | undefined>[]>(
      `https://data.providenceri.gov/resource/${TAX_ROLLS[year]}.json?${new URLSearchParams({ $select: select, $where: `tax_map in(${ids.map((id) => `'${id}'`).join(',')})`, $limit: '5000' })}`,
    ),
  )
  return new Map(
    pages.flat().map((r) => {
      const person = [r.first_name, r.last_name].filter(Boolean).join(' ')
      return [r.tax_map ?? '', r.company ? { name: r.company, company: true } : r.owner ? { name: r.owner } : { name: person, surname: r.last_name }]
    }),
  )
}

const text = (v: Row[string]) => (v === null || v === undefined ? '' : String(v).trim())
const num = (v: Row[string]) => {
  const n = Number(text(v).replace(/[$,]/g, ''))
  return Number.isFinite(n) ? n : 0
}
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)
/** The layer writes sale dates as "2026-07-16 00:00:00". */
const saleDay = (v: Row[string]) => /^\d{4}-\d{2}-\d{2}/.exec(text(v))?.[0] ?? ''

const retrievedAt = new Date().toISOString().slice(0, 10)
console.log('Sale comps: refreshing from the City of Providence')
const [layerInfo, parcelRows, validRows] = await Promise.all([
  getJSON<{ editingInfo?: { dataLastEditDate?: number } }>(`${PARCELS}?f=json`),
  layerRows(PARCELS, FIELDS, 'OBJECTID'),
  layerRows(VALID_SALES, 'PROPID,Sale_Date,N_A_L__Code', 'OBJECTID_1'),
])

// The layer repeats some parcels; the first row is enough.
const parcels = new Map<string, Row>()
for (const r of parcelRows) if (text(r.PROPID) && !parcels.has(text(r.PROPID))) parcels.set(text(r.PROPID), r)
console.log(`  ${parcels.size} parcels, ${validRows.length} coded 2024 sales`)

const cityCodes = new Map<string, CityCode>()
for (const r of validRows) {
  const code = parseCityCode(text(r.N_A_L__Code))
  const id = `${text(r.PROPID)}@${r.Sale_Date ? isoDay(Number(r.Sale_Date)) : ''}`
  // A sale listed twice counts as valid only if both rows say so.
  if (code && (code !== 'valid' || !cityCodes.has(id))) cityCodes.set(id, code)
}

const citywide = JSON.parse(readFileSync(resolve('public/data/citywide/parcels.json'), 'utf8')) as CitywideSnapshot
const lots = new Map(citywide.parcels.map((p) => [p.pin, p]))

const byOwner = new Map<string, Row[]>()
const byDeed = new Map<string, Set<string>>()
const deedKey = (r: Row) => (text(r.LastBook) && text(r.LastPage) ? `${text(r.LastBook)}/${text(r.LastPage)}` : '')
for (const [id, r] of parcels) {
  const owner = ownerKey(text(r.Owner1))
  if (owner) byOwner.set(owner, [...(byOwner.get(owner) ?? []), r])
  if (deedKey(r)) byDeed.set(deedKey(r), (byDeed.get(deedKey(r)) ?? new Set()).add(id))
}

const transfers = [...parcels.values()].filter((r) => compGroup(text(r.MuniUseCode), undefined) && saleDay(r.SaleDate) >= COMPS_SINCE)
const priced = transfers.filter((r) => num(r.SalePrice) >= NOMINAL_PRICE)
const samePlat = (a: Row, b: Row) => text(a.PlatNum) === text(b.PlatNum)
const siblings = (r: Row) => (byOwner.get(ownerKey(text(r.Owner1))) ?? []).filter((s) => s !== r)

console.log(`  ${transfers.length} commercial transfers since ${COMPS_SINCE}, ${priced.length} with a price; outlines and earlier tax rolls…`)
const wanted = new Set(priced.flatMap((r) => [r, ...siblings(r).filter((s) => !samePlat(r, s))]).map((r) => Number(r.OBJECTID)))
const pricedIds = priced.map((r) => text(r.PROPID))
const years = Object.keys(TAX_ROLLS).map(Number)
const [shapes, ...rolls] = await Promise.all([outlines([...wanted]), ...years.map((y) => rollOwners(y, pricedIds))])

const sellers: PriorOwner[] = []
const candidates = transfers.map((r): Candidate => {
  const parcelId = text(r.PROPID)
  const saleDate = saleDay(r.SaleDate)
  const lot = lots.get(text(r.PIN))
  const shape = shapes.get(Number(r.OBJECTID))
  const useCode = text(r.MuniUseCode)
  const group = compGroup(useCode, lot?.osm)!
  const isPriced = num(r.SalePrice) >= NOMINAL_PRICE
  const point = lot?.point ?? (shape && interiorPoint(shape))
  const optional = {
    unit: text(r.UnitNum) || undefined,
    units: (group === 'multifamily' || group === 'mixed-use') && num(r.NumUnits) > 0 ? num(r.NumUnits) : undefined,
    yearBuilt: num(r.YearBuilt) > 1600 ? num(r.YearBuilt) : undefined,
    assessed: num(r.AssessedValueTotal) > 0 ? num(r.AssessedValueTotal) : undefined,
    book: text(r.LastBook) || undefined,
    page: text(r.LastPage) || undefined,
    neighborhood: lot?.neighborhood,
    point: point && ([Math.round(point[0] * 1e6) / 1e6, Math.round(point[1] * 1e6) / 1e6] as [number, number]),
  }

  let signals = NO_SIGNALS
  let sellerFound = false
  if (isPriced) {
    const buyers = [text(r.Owner1), text(r.Owner2)]
    // Newest roll first, from the one after the sale's year: it still lists the owner before the sale.
    const earlier = years.map((y, i) => ({ y, roll: rolls[i] })).filter(({ y }) => y <= Number(saleDate.slice(0, 4)) + 1).reverse()
    const seller = priorOwner(earlier.map(({ roll }) => roll.get(parcelId)), buyers[0])
    if (seller) sellers.push(seller)
    sellerFound = !!seller
    const others = siblings(r)
    signals = {
      sameOwnerOnPlat: others.some((s) => samePlat(r, s)),
      sharedDeed: (byDeed.get(deedKey(r))?.size ?? 0) > 1,
      adjoiningOtherPlat: others.some((s) => {
        const other = shapes.get(Number(s.OBJECTID))
        return !samePlat(r, s) && !!shape && !!other && outlineDistanceM(shape, other) <= ADJOINING_M
      }),
      lenderBuyer: buyers.some(isLender),
      sharedSurname: !!seller && sharesSurname(seller, buyers),
    }
  }

  const sale: Candidate['sale'] = {
    id: `${parcelId}@${saleDate}`,
    parcelId,
    pin: text(r.PIN),
    address: text(r.ParcAddress) || `Parcel ${parcelId}`,
    group,
    useCode,
    saleDate,
    price: num(r.SalePrice),
    grossSF: Math.round(num(r.GrBldgArea)),
    ...(Object.fromEntries(Object.entries(optional).filter(([, v]) => v !== undefined)) as typeof optional),
    retrievedAt,
  }
  const isOfficeRetail = ['office', 'retail', 'commercial-untyped'].includes(group)
  const osmTyping = !isOfficeRetail ? undefined : !lot ? 'not-in-snapshot' : group !== 'commercial-untyped' ? 'typed' : lot.osm.office + lot.osm.retail ? 'no-majority' : 'no-tags'
  return { sale, signals, cityCode: cityCodes.get(`${parcelId}@${saleDate}`), osmTyping, sellerFound }
})

const latest = new Map([...parcels].map(([id, r]) => [id, { saleDate: saleDay(r.SaleDate), price: num(r.SalePrice), address: text(r.ParcAddress) || `Parcel ${id}` }]))
const previous = existsSync(OUT) ? (JSON.parse(readFileSync(OUT, 'utf8')) as CompsSnapshot).sales : []
const { sales, review, coverage } = buildComps({ candidates, reviews: COMP_REVIEWS, previous, latest })

const edited = layerInfo.editingInfo?.dataLastEditDate
const snapshot: CompsSnapshot = {
  meta: {
    credit: 'Sales data: City of Providence (Tax Assessor and GIS), via ArcGIS Online',
    retrievedAt,
    ...(edited ? { layerEditedAt: isoDay(edited) } : {}),
    sources: [
      { name: 'City of Providence ArcGIS Online – Parcels with CAMA (Parcel_Zoning_FL)', url: PARCELS },
      { name: 'City of Providence ArcGIS Online – 2024 valid sales (Parcels_wCAMA_Valid_Sales_2024_Reval)', url: VALID_SALES },
      ...years.map((y) => ({ name: `City of Providence Open Data – ${y} Property Tax Roll`, url: `https://data.providenceri.gov/resource/${TAX_ROLLS[y]}.json` })),
      { name: 'OpenStreetMap contributors (ODbL), via the citywide snapshot', url: 'https://www.openstreetmap.org/copyright' },
    ],
    coverage,
  },
  sales,
  review,
}

const json = JSON.stringify(snapshot)
const report = compsReport(snapshot)
// Buyers and sellers of the sales pulled, against every address and value about to be saved.
const names = [...priced.flatMap((r) => [text(r.Owner1), text(r.Owner2)]), ...sellers.map((s) => s.name)].filter((n) => !/^city of providence/i.test(n))
const leaks = namesIn(json, names) + namesIn(report, names)
if (leaks) throw new Error(`${leaks} owner names would end up in the output; nothing was written`)

mkdirSync(resolve('public/data/comps'), { recursive: true })
writeFileSync(OUT, json)
writeFileSync(REPORT, report)
console.log(`  seller found on an earlier roll for ${sellers.length} of ${priced.length} priced transfers`)
console.log(`\n${sales.length} comps, ${review.length} for review. Wrote public/data/comps/sales.json (${Math.round(Buffer.byteLength(json) / 1024)} KB) and docs/comps-coverage.md`)
