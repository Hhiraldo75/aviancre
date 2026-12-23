import type { CompReview } from '../lib/comps/types'

/**
 * The analyst's decisions on sales in the needs-review list of
 * docs/comps-coverage.md, read by `npm run comps:refresh`. An approved sale
 * joins its group and its median; a rejected one leaves the list. Notes are
 * committed, so never write a person's name in one.
 *
 *   { id: '118-0025-0000@2026-01-15', decision: 'approve', decidedAt: '2026-12-22', note: 'Arm’s length, renovated' },
 */
export const COMP_REVIEWS: CompReview[] = []
