import type { CompsSnapshot } from '../lib/comps/types'

/**
 * Real Providence sales, a static file in `public/` written by `npm run
 * comps:refresh`. Fetched the first time the Analyst view opens.
 */
export const COMPS_URL = '/data/comps/sales.json'

export async function loadCompsSnapshot(): Promise<CompsSnapshot> {
  const res = await fetch(COMPS_URL)
  if (!res.ok) throw new Error(`The sale comps returned HTTP ${res.status}`)
  const snapshot = (await res.json()) as CompsSnapshot
  if (!Array.isArray(snapshot.sales) || !snapshot.meta) throw new Error('The sale comps are not in the expected format')
  return snapshot
}
