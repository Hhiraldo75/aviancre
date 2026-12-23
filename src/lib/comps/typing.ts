import type { SF } from '../../types'
import { fmt } from '../format'
import { decodeLandUse } from '../landUse'
import type { CompGroup, TypeSource } from './types'

/**
 * One rule types every comp, from the city's own records, newest first:
 *
 * 1. the building type on the city's 2024 list of valid sales
 * 2. the building type in its January 2023 parcel file
 * 3. its use code, which doesn't separate office from retail
 *
 * When the use code or size has changed materially since 2023, the 2023 file may
 * describe another building, so the current use code decides. OpenStreetMap tags are not used: of the 20 comps they typed that the
 * city's records could check, 5 were wrong.
 */

/** Size change that makes the 2023 file another building's record, and a price per current SF unreliable. */
export const MATERIAL_SF_CHANGE = 0.1

/** Whether a building's size has changed 10% or more; one with no size in 2023 has been built since. */
export const sizeChanged = (in2023: SF, now: SF) => now > 0 && (!(in2023 > 0) || Math.abs(now / in2023 - 1) >= MATERIAL_SF_CHANGE - 1e-9)

type Named = Exclude<CompGroup, 'commercial-untyped'>

/** The city's building types by code: a readable name (its field cuts names short) and, when it settles one, the comps group. */
const BUILDINGS: Record<string, [name: string, group?: Named]> = {
  '18': ['Office building', 'office'],
  '18B': ['Office building, class B', 'office'],
  '18C': ['Office building, class C', 'office'],
  '18P': ['Office building, class A', 'office'],
  '19': ['Medical office', 'office'],
  '56': ['Office condo', 'office'],
  '56M': ['Medical office condo', 'office'],
  '13C': ['Department store', 'retail'],
  '15R': ['Strip retail', 'retail'],
  '16P': ['Anchored plaza', 'retail'],
  '17': ['Store', 'retail'],
  '17E': ['Store', 'retail'],
  '17M': ['Mall', 'retail'],
  '171': ['Pharmacy', 'retail'],
  '21': ['Fast food', 'retail'],
  '22': ['Supermarket', 'retail'],
  '30': ['Restaurant', 'retail'],
  '30A': ['Restaurant condo', 'retail'],
  '33': ['Nightclub or bar', 'retail'],
  '45': ['Gas station with a store', 'retail'],
  '90': ['Retail condo', 'retail'],
  '91': ['Fast food', 'retail'],
  '40': ['Industrial', 'industrial'],
  '47': ['Cold storage', 'industrial'],
  '48': ['Warehouse', 'industrial'],
  '52': ['Pre-engineered manufacturing', 'industrial'],
  '53': ['Pre-engineered warehouse', 'industrial'],
  '69': ['Truck terminal', 'industrial'],
  '96': ['Office and warehouse', 'industrial'],
  '98': ['Industrial condo', 'industrial'],
  '14A': ['6+ apartments', 'multifamily'],
  '14M': ['Apartments in a converted mill', 'multifamily'],
  '16': ['6+ apartments', 'multifamily'],
  '16M': ['6+ apartments', 'multifamily'],
  '97': ['High-rise apartments', 'multifamily'],
  '80': ['Stores and apartments', 'mixed-use'],
  '80C': ['Mixed-use condo', 'mixed-use'],
  '80E': ['Stores and apartments', 'mixed-use'],
  '81': ['Offices and apartments', 'mixed-use'],
  // Another use, or one that could be several: the use code decides.
  '01C': ['One-family, residential and commercial'],
  '02C': ['Two-family, residential and commercial'],
  '03C': ['Three-family, residential and commercial'],
  '12C': ['Commercial'],
  '24': ['Parking garage'],
  '25': ['Service shop'],
  '25C': ['Chain service garage'],
  '26': ['Gas station'],
  '32': ['Theater or cinema'],
  '42': ['Mill building'],
  '51': ['Pre-engineered garage'],
  '56N': ['Nursing condo'],
  '71': ['Church'],
  '77': ['Club or lodge'],
  '79': ['Telephone building'],
  '82': ['Office and retail'],
  '95': ['Garage and office'],
}

const codeOf = (type: string) => type.split(' - ')[0].trim()

/** "24 - Parking Gara" is "Parking garage". */
export const buildingName = (type: string) => BUILDINGS[codeOf(type)]?.[0] ?? type.replace(/^\S+ - /, '').replace(/(?<=.)[A-Z]/g, (c) => c.toLowerCase())

export const buildingGroup = (type: string | undefined): Named | undefined => (type ? BUILDINGS[codeOf(type)]?.[1] : undefined)

/** A parcel or condo unit in the city's January 2023 file. */
export interface Filed2023 {
  /** Missing when blank, or when the file has another unit's type for this one. */
  type?: string
  useCode?: string
  grossSF: SF
  units?: number
}

/** The comps group of a use code; undefined for property we don't compare (vacant land, utilities, houses). */
export function useCodeGroup(useCode: string | undefined): CompGroup | undefined {
  const category = decodeLandUse(useCode)?.category
  if (category === 'multifamily' || category === 'mixed-use' || category === 'industrial') return category
  return category === 'commercial' ? 'commercial-untyped' : undefined
}

/**
 * The 2023 figures that no longer hold: a use code in another category, or a
 * size 10% or more off. A tax stabilization agreement (code 83) records no use
 * to compare with.
 */
export function changedSince2023(filed: Filed2023, now: { useCode: string; grossSF: SF }): TypeSource['changed'] {
  const [before, after] = [decodeLandUse(filed.useCode), decodeLandUse(now.useCode)]
  const use = before && after && before.code !== '83' && before.category !== after.category
  const size = sizeChanged(filed.grossSF, now.grossSF)
  if (!use && !size) return undefined
  return { ...(use ? { useCode: filed.useCode } : {}), ...(size ? { grossSF: Math.round(filed.grossSF) } : {}) }
}

/** The comps group of a sale and what settled it; undefined when its use code isn't one we compare. */
export function typeSale(sale: {
  useCode: string
  /** The tax roll or list the use code comes from. */
  useCodeYear: number
  grossSF: SF
  /** Its building type on the 2024 list, and whether the list has this very sale or another one of the parcel. */
  listed?: { type: string; thisSale: boolean }
  filed?: Filed2023
}): { group: CompGroup; typedBy: TypeSource } | undefined {
  const byUse = useCodeGroup(sale.useCode)
  if (!byUse) return undefined
  const { listed, filed } = sale
  // The list describes its own sale; any other sale may have come after a change.
  const changed = filed && !listed?.thisSale ? changedSince2023(filed, sale) : undefined
  if (changed) return { group: byUse, typedBy: { from: 'use-code', year: sale.useCodeYear, ...(filed?.type ? { building: filed.type } : {}), changed } }

  const record: TypeSource | undefined = listed
    ? { from: 'city-2024-list', year: 2024, building: listed.type }
    : filed?.type
      ? { from: 'city-2023-file', year: 2023, building: filed.type }
      : undefined
  const named = buildingGroup(record?.building)
  if (record && named) return { group: named, typedBy: record }
  // A garage or hotel under a commercial use code: the city's type is what says it's neither office nor retail.
  if (record && byUse === 'commercial-untyped') return { group: byUse, typedBy: record }
  return { group: byUse, typedBy: { from: 'use-code', year: sale.useCodeYear } }
}

export const TYPE_SOURCES: Record<TypeSource['from'], string> = {
  'city-2024-list': 'city’s 2024 list',
  'city-2023-file': 'city’s 2023 parcel file',
  'use-code': 'city use code',
}

/** What typed a sale, with its source and year: "Store (city’s 2023 parcel file)". */
export function typeNote({ typedBy: t, useCode }: { useCode: string; typedBy: TypeSource }): string {
  const label = (code: string) => decodeLandUse(code)?.label ?? code
  if (t.changed) {
    const was = [t.changed.useCode && label(t.changed.useCode), t.changed.grossSF !== undefined && (t.changed.grossSF ? `${fmt.int(t.changed.grossSF)} SF` : 'no building')]
    return `City use code, current: ${label(useCode)}. Changed since 2023: was ${was.filter(Boolean).join(', ')}`
  }
  if (t.from === 'use-code') return `${label(useCode)} (${TYPE_SOURCES[t.from]}, ${t.year})`
  return `${buildingName(t.building ?? '')} (${TYPE_SOURCES[t.from]})`
}
