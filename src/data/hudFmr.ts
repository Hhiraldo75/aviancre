import type { Sourced, USD } from '../types'
import { fromPublic } from '../lib/sourced'

/**
 * HUD FY2026 Fair Market Rents for the area Providence is in, shown next to
 * the apartment rent roll for reference only: the underwriting never reads
 * them. An FMR is HUD's 40th-percentile gross rent (rent plus tenant-paid
 * utilities) for a standard unit, so it isn't comparable one to one with a
 * contract rent that excludes utilities.
 *
 * Figures: the "Fair Market Rent" row (For Information Only) of HUD's FY2026
 * HOME Program Rents for Rhode Island, as published by RIHousing
 * (https://www.rihousing.com/wp-content/uploads/2026/01/HOME_RentLimits_State_RI_2026.pdf).
 * HUD's own FMR pages refuse automated downloads.
 */

export const HUD_FMR_LABEL = 'HUD FMR: 40th percentile gross rent incl. utilities'
export const HUD_FMR_AREA = 'Providence-Fall River, RI-MA HUD Metro FMR Area'
export const HUD_FMR_SOURCE = `HUD FY2026 Fair Market Rents, ${HUD_FMR_AREA} (HUD FY2026 HOME Program Rents, Rhode Island, via RIHousing)`
/** FY2026 FMRs take effect October 1, 2025. */
export const HUD_FMR_AS_OF = '2025-10-01'

/** $/month by bedrooms; 0 is an efficiency (studio). */
export const HUD_FMR_FY2026: readonly number[] = [1318, 1402, 1729, 2087, 2480]

/**
 * Bedrooms from a floor plan's name: "Studio" or "Efficiency" is 0, "2BR / 1BA",
 * "2 Bed" or "2 bedroom" is 2. Null when the name doesn't say (e.g. "735 SF")
 * or has more bedrooms than the table.
 */
export function bedroomsFromLabel(label: string): number | null {
  if (/\b(studio|efficiency|eff)\b/i.test(label)) return 0
  const m = /\b(\d+)\s*-?\s*(?:br|bd|bed(?:room)?s?)\b/i.exec(label)
  if (!m) return null
  const n = Number(m[1])
  return n < HUD_FMR_FY2026.length ? n : null
}

/** The FY2026 FMR for a floor plan, or null when its name gives no bedroom count. */
export function hudFmrFor(label: string): Sourced<USD> | null {
  const beds = bedroomsFromLabel(label)
  if (beds === null) return null
  const kind = beds === 0 ? 'efficiency' : `${beds}-bedroom`
  return {
    ...fromPublic(HUD_FMR_FY2026[beds], HUD_FMR_SOURCE, HUD_FMR_AS_OF),
    notes: `${kind} FMR, $/month. ${HUD_FMR_LABEL}. Display only; not used in the underwriting.`,
  }
}
