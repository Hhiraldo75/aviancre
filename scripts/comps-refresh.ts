/**
 * Pulls real commercial sales from the City of Providence's public layers and
 * writes the snapshot the app's comps come from:
 *
 *   npm run comps:refresh
 *
 * Sources: the city parcel layer (each parcel's latest transfer), the
 * assessor's 2024 valid-sales layer (validity codes, building types, and sales
 * the parcel layer no longer shows), the tax rolls (the owner before the sale;
 * 2026 assessed values for reference) and the committed citywide snapshot (OpenStreetMap tags,
 * neighborhood, location). Rules in src/lib/comps/rules.ts.
 *
 * Writes public/data/comps/sales.json and docs/comps-coverage.md. Owner names
 * are held in memory for the multi-property, lender and family checks only:
 * never write or print one, and `namesIn` stops the run if one gets through.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { MultiPolygon, Polygon } from 'geojson'
import { COMP_REVIEWS, RECORD_CONFLICTS } from '../src/data/compReviews'
import type { CitywideSnapshot } from '../src/lib/citywide/types'
import { buildComps, type Candidate, type RecordedPrice } from '../src/lib/comps/build'
import { isLender, namesIn, ownerKey, priorOwner, sharesSurname, type PriorOwner } from '../src/lib/comps/owners'
import { compsReport } from '../src/lib/comps/report'
import { ADJOINING_M, CITY_LIST_YEAR, COMPS_SINCE, NO_SIGNALS, NOMINAL_PRICE, outlineDistanceM, parseCityCode, type CityCode } from '../src/lib/comps/rules'
import { sizeChanged, typeSale, useCodeGroup, type Filed2023 } from '../src/lib/comps/typing'
import type { CompsSnapshot } from '../src/lib/comps/types'
import { interiorPoint } from '../src/lib/geo'
import { decodeLandUse } from '../src/lib/landUse'
import { LAYERS, PVD_NEIGHBORHOODS_LAYER, pvdLayer, type FeatureCollection } from '../src/services/providenceGis'

const OUT = resolve('public/data/comps/sales.json')
const REPORT = resolve('docs/comps-coverage.md')
const PARCELS = pvdLayer(LAYERS.parcels)
const VALID_SALES = 'https://services6.arcgis.com/wv9mHoqblhTsnqdG/arcgis/rest/services/Parcels_wCAMA_Valid_Sales_2024_Reval/FeatureServer/24'
/** The city's January 2023 parcel file: the only one with a building type for every parcel. */
const FILE_2023 = 'https://services6.arcgis.com/wv9mHoqblhTsnqdG/arcgis/rest/services/Parcels_with_NBHD_Codes/FeatureServer/0'
/** Tax rolls by fiscal year. Each lists owners as of about the December 31 a year and a half before it ends. */
const TAX_ROLLS: Record<number, string> = { 2023: 'fd8d-n74v', 2024: 'xvti-7dtw', 2025: '6ub4-iebe', 2026: 'p9dd-mw2m' }
const PAGE = 2_000
const PARALLEL = 4
const FIELDS =
  'OBJECTID,PIN,PROPID,PlatNum,UnitNum,ParcAddress,MuniUseCode,SalePrice,SaleDate,LastBook,LastPage,AssessedValueTotal,GrBldgArea,NumUnits,YearBuilt,TaxRollYear,Owner1,Owner2'

const LIST_FIELDS =
  'PROPID,PIN,PlatNum,UnitNum,ParcAddress,Primary_LUC,Building_Type,N_A_L__Code,GrBldgArea,NumUnits,YearBuilt,Sale_Date,Sale_Price,SaleDate,LastBook,LastPage'

type Row = Record<string, string | number | null | undefined>

async function getJSON<T>(url: string, body?: URLSearchParams, tries = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { method: body ? 'POST' : 'GET', body, headers: { 'User-Agent': 'sale-comps-refresh' }, signal: AbortSignal.timeout(60_000) })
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

/**
 * Assessed values on the 2026 roll. A lot the roll lists once, under another
 * unit suffix ("025-0346-REVO" for "025-0346-0000"), counts as the same lot.
 */
async function assessed2026(parcelIds: string[]): Promise<Map<string, number>> {
  const lot = (id: string) => id.slice(0, 8)
  const pages = await inParallel(chunks([...new Set(parcelIds.map(lot))], 60), (lots) =>
    getJSON<{ tax_map?: string; total_assmt?: string }[]>(
      `https://data.providenceri.gov/resource/${TAX_ROLLS[2026]}.json?${new URLSearchParams({ $select: 'tax_map,total_assmt', $where: lots.map((l) => `starts_with(tax_map,'${l}-')`).join(' or '), $limit: '50000' })}`,
    ),
  )
  const rows = pages.flat().map((r) => ({ id: r.tax_map ?? '', value: Number(r.total_assmt) || 0 }))
  const byLot = new Map<string, typeof rows>()
  for (const r of rows) byLot.set(lot(r.id), [...(byLot.get(lot(r.id)) ?? []), r])
  return new Map(
    parcelIds.flatMap((id): [string, number][] => {
      const onLot = byLot.get(lot(id)) ?? []
      const value = (onLot.find((r) => r.id === id) ?? (onLot.length === 1 ? onLot[0] : undefined))?.value
      return value ? [[id, value]] : []
    }),
  )
}

/**
 * Parcels and condo units in the January 2023 file. Only its numbered columns
 * are per unit: the building type comes from one unit of a condo lot, so it's
 * kept only for that one. Owner columns are never requested.
 */
async function filed2023(parcelIds: string[]): Promise<Map<string, Filed2023>> {
  const [ID, USE_CODE, UNIT, GROSS_SF, UNITS] = ['CAMAExtr_2', 'CAMAExtr_1', 'CAMAExtr_7', 'CAMAExt_40', 'CAMAExt_37']
  const pages = await inParallel(chunks([...new Set(parcelIds)], 60), (ids) =>
    getJSON<{ features: { attributes: Row }[]; exceededTransferLimit?: boolean }>(
      `${FILE_2023}/query`,
      new URLSearchParams({ where: `${ID} IN (${ids.map((p) => `'${p}'`).join(',')})`, outFields: [ID, USE_CODE, UNIT, GROSS_SF, UNITS, 'Unit', 'Building_T'].join(','), returnGeometry: 'false', f: 'json' }),
    ),
  )
  if (pages.some((p) => p.exceededTransferLimit)) throw new Error('The 2023 parcel file returned only part of the parcels')
  return new Map(
    pages.flatMap((p) => p.features).map(({ attributes: r }) => {
      const type = text(r.Unit) === text(r[UNIT]) ? text(r.Building_T) : ''
      return [text(r[ID]), { ...(type ? { type } : {}), useCode: text(r[USE_CODE]) || undefined, grossSF: num(r[GROSS_SF]), units: num(r[UNITS]) || undefined }]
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

/** The date in Providence, not UTC: an evening refresh there is already tomorrow in UTC. */
const retrievedAt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date())
console.log('Sale comps: refreshing from the City of Providence')
const [layerInfo, parcelRows, validRows] = await Promise.all([
  getJSON<{ editingInfo?: { dataLastEditDate?: number } }>(`${PARCELS}?f=json`),
  layerRows(PARCELS, FIELDS, 'OBJECTID'),
  layerRows(VALID_SALES, LIST_FIELDS, 'OBJECTID_1'),
])

// The layer repeats some parcels; the first row is enough.
const parcels = new Map<string, Row>()
for (const r of parcelRows) if (text(r.PROPID) && !parcels.has(text(r.PROPID))) parcels.set(text(r.PROPID), r)
console.log(`  ${parcels.size} parcels, ${validRows.length} coded 2024 sales`)

const listDay = (r: Row) => (r.Sale_Date ? isoDay(Number(r.Sale_Date)) : '')
const listId = (r: Row) => `${text(r.PROPID)}@${listDay(r)}`
const cityCodes = new Map<string, CityCode>()
const buildingTypes = new Map(validRows.map((r) => [listId(r), text(r.Building_Type)]))
for (const r of validRows) {
  const code = parseCityCode(text(r.N_A_L__Code))
  const id = listId(r)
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

const transfers = [...parcels.values()].filter((r) => useCodeGroup(text(r.MuniUseCode)) && saleDay(r.SaleDate) >= COMPS_SINCE)
const priced = transfers.filter((r) => num(r.SalePrice) >= NOMINAL_PRICE)
const samePlat = (a: Row, b: Row) => text(a.PlatNum) === text(b.PlatNum)
const siblings = (r: Row) => (byOwner.get(ownerKey(text(r.Owner1))) ?? []).filter((s) => s !== r)

console.log(`  ${transfers.length} commercial transfers since ${COMPS_SINCE}, ${priced.length} with a price; outlines and earlier tax rolls…`)
const wanted = new Set(priced.flatMap((r) => [r, ...siblings(r).filter((s) => !samePlat(r, s))]).map((r) => Number(r.OBJECTID)))
const pricedIds = priced.map((r) => text(r.PROPID))
const years = Object.keys(TAX_ROLLS).map(Number)
const [shapes, values2026, onFile, ...rolls] = await Promise.all([
  outlines([...wanted]),
  assessed2026(pricedIds),
  filed2023([...transfers, ...validRows].map((r) => text(r.PROPID))),
  ...years.map((y) => rollOwners(y, pricedIds)),
])
const layerYear = layerInfo.editingInfo?.dataLastEditDate ? new Date(layerInfo.editingInfo.dataLastEditDate).getUTCFullYear() : Number(retrievedAt.slice(0, 4))
/** The 2024 list's building type for a sale: its own row, else the parcel's latest one. */
const listedType = (id: string) => {
  const own = buildingTypes.get(id)
  if (own) return { type: own, thisSale: true }
  const other = [...buildingTypes].filter(([k, type]) => type && k.startsWith(`${id.split('@')[0]}@`)).sort(([a], [b]) => b.localeCompare(a))[0]
  return other && { type: other[1], thisSale: false }
}

const listedSF = new Map(validRows.map((r) => [listId(r), Math.round(num(r.GrBldgArea))]))
/** Set when the size has changed since 2023: the 2024 list's own size for the sale is used when it has one. */
const sizeChange = (parcelId: string, now: number, onList: number | undefined, units: number | undefined): Candidate['sale']['sizeChange'] => {
  const filed = onFile.get(parcelId)
  if (!filed || !sizeChanged(filed.grossSF, now)) return undefined
  return { in2023: Math.round(filed.grossSF), now, used: onList ? 'list' : 'now', ...(units && filed.units ? { units2023: filed.units } : {}) }
}

const addressOf = (r: Row) => text(r.ParcAddress) || `Parcel ${text(r.PROPID)}`
const roundPoint = (p: readonly number[] | undefined) => p && ([Math.round(p[0] * 1e6) / 1e6, Math.round(p[1] * 1e6) / 1e6] as [number, number])
const defined = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T
const unitsOf = (group: string, r: Row) => ((group === 'multifamily' || group === 'mixed-use') && num(r.NumUnits) > 0 ? num(r.NumUnits) : undefined)
const builtIn = (r: Row) => (num(r.YearBuilt) > 1600 ? num(r.YearBuilt) : undefined)

const sellers: PriorOwner[] = []
const candidates = transfers.map((r): Candidate => {
  const parcelId = text(r.PROPID)
  const saleDate = saleDay(r.SaleDate)
  const lot = lots.get(text(r.PIN))
  const shape = shapes.get(Number(r.OBJECTID))
  const useCode = text(r.MuniUseCode)
  const id = `${parcelId}@${saleDate}`
  const sfNow = Math.round(num(r.GrBldgArea))
  const { group, typedBy } = typeSale({ useCode, useCodeYear: num(r.TaxRollYear) || layerYear, grossSF: sfNow, listed: listedType(id), filed: onFile.get(parcelId) })!
  const units = unitsOf(group, r)
  const resized = sizeChange(parcelId, sfNow, listedSF.get(id), units)
  const isPriced = num(r.SalePrice) >= NOMINAL_PRICE
  const point = lot?.point ?? (shape && interiorPoint(shape))
  const optional = {
    unit: text(r.UnitNum) || undefined,
    units,
    yearBuilt: builtIn(r),
    assessed: num(r.AssessedValueTotal) > 0 ? num(r.AssessedValueTotal) : undefined,
    book: text(r.LastBook) || undefined,
    page: text(r.LastPage) || undefined,
    neighborhood: lot?.neighborhood,
    point: roundPoint(point),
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
    id,
    parcelId,
    pin: text(r.PIN),
    address: addressOf(r),
    group,
    typedBy,
    origin: 'parcel-layer',
    useCode,
    saleDate,
    price: num(r.SalePrice),
    grossSF: resized?.used === 'list' ? listedSF.get(id)! : sfNow,
    ...defined({ sizeChange: resized }),
    ...defined(optional),
    retrievedAt,
  }
  return { sale, signals, cityCode: cityCodes.get(id), on2023File: onFile.has(parcelId), assessed2026: values2026.get(parcelId), sellerFound }
})

// Valid sales on the city's 2024 list that the parcel layer no longer shows as commercial, on the list's own figures.
const inLayer = new Set(candidates.map((c) => c.sale.id))
const fromList = new Map<string, Candidate>()
for (const r of validRows) {
  const id = listId(r)
  const useCode = text(r.Primary_LUC).split(' - ')[0]
  const lot = lots.get(text(r.PIN))
  const grossSF = Math.round(num(r.GrBldgArea))
  const typed = typeSale({ useCode, useCodeYear: Number(CITY_LIST_YEAR), grossSF, listed: listedType(id), filed: onFile.get(text(r.PROPID)) })
  if (!typed || cityCodes.get(id) !== 'valid' || inLayer.has(id) || !listDay(r).startsWith(CITY_LIST_YEAR)) continue
  const now = parcels.get(text(r.PROPID))
  // The list's deed columns come from the parcel record, so they are this sale's only when the dates agree.
  const deedIsThisSale = r.SaleDate ? isoDay(Number(r.SaleDate)) === listDay(r) : false
  fromList.set(id, {
    sale: {
      id,
      parcelId: text(r.PROPID),
      pin: text(r.PIN),
      address: addressOf(r),
      ...typed,
      origin: 'city-2024-list',
      useCode,
      saleDate: listDay(r),
      price: num(r.Sale_Price),
      grossSF,
      ...defined({
        sizeChange: sizeChange(text(r.PROPID), Math.round(num(now?.GrBldgArea)), grossSF, unitsOf(typed.group, r)),
        unit: text(r.UnitNum) || undefined,
        units: unitsOf(typed.group, r),
        yearBuilt: builtIn(r),
        book: (deedIsThisSale && text(r.LastBook)) || undefined,
        page: (deedIsThisSale && text(r.LastPage)) || undefined,
        neighborhood: lot?.neighborhood,
        point: roundPoint(lot?.point),
      }),
      retrievedAt,
    },
    signals: NO_SIGNALS,
    cityCode: 'valid',
    on2023File: onFile.has(text(r.PROPID)),
    residentialNow: decodeLandUse(text(now?.MuniUseCode))?.category === 'residential',
  })
}

const latest = new Map([...parcels].map(([id, r]) => [id, { saleDate: saleDay(r.SaleDate), price: num(r.SalePrice) }]))
const deedOf = (r: Row) => defined({ book: text(r.LastBook) || undefined, page: text(r.LastPage) || undefined })
const prices: RecordedPrice[] = [
  ...[...parcels].map(([parcelId, r]) => ({ parcelId, address: addressOf(r), saleDate: saleDay(r.SaleDate), price: num(r.SalePrice), ...deedOf(r) })),
  ...validRows.map((r) => ({
    parcelId: text(r.PROPID),
    address: addressOf(r),
    saleDate: listDay(r),
    price: num(r.Sale_Price),
    ...(r.SaleDate && isoDay(Number(r.SaleDate)) === listDay(r) ? deedOf(r) : {}),
  })),
]
const previous = existsSync(OUT) ? (JSON.parse(readFileSync(OUT, 'utf8')) as CompsSnapshot) : { sales: [], review: [] }
const { sales, review, coverage } = buildComps({ candidates: [...candidates, ...fromList.values()], decisions: COMP_REVIEWS, conflicts: RECORD_CONFLICTS, previous, latest, prices })

const edited = layerInfo.editingInfo?.dataLastEditDate
const snapshot: CompsSnapshot = {
  meta: {
    credit: 'Sales data: City of Providence (Tax Assessor and GIS), via ArcGIS Online',
    retrievedAt,
    ...(edited ? { layerEditedAt: isoDay(edited) } : {}),
    sources: [
      { name: 'City of Providence ArcGIS Online – Parcels with CAMA (Parcel_Zoning_FL)', url: PARCELS },
      { name: 'City of Providence ArcGIS Online – 2024 valid sales (Parcels_wCAMA_Valid_Sales_2024_Reval)', url: VALID_SALES },
      { name: 'City of Providence ArcGIS Online – parcels and building types, January 2023 (Parcels_with_NBHD_Codes)', url: FILE_2023 },
      ...years.map((y) => ({ name: `City of Providence Open Data – ${y} Property Tax Roll`, url: `https://data.providenceri.gov/resource/${TAX_ROLLS[y]}.json` })),
      { name: 'City of Providence ArcGIS Online – neighborhoods, via the citywide snapshot', url: PVD_NEIGHBORHOODS_LAYER },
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
const kept = new Set(sales.map((s) => s.id))
const left = previous.sales.filter((s) => !kept.has(s.id)).length
if (left) console.log(`  ${left} sales in the last snapshot are no longer comps: a decision, a rule or the city's record changed`)
console.log(`\n${sales.length} comps, ${review.length} for review. Wrote public/data/comps/sales.json (${Math.round(Buffer.byteLength(json) / 1024)} KB) and docs/comps-coverage.md`)
