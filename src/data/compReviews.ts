import type { CompReview } from '../lib/comps/types'

/**
 * The analyst's decisions on real sales, read by `npm run comps:refresh`. They
 * win over every rule and over the city's code, so a refresh never undoes one:
 *
 * - approve: joins its group and medians
 * - reject: out of the comps for good
 * - hold: stays in the needs-review list, in no median, until decided
 *
 * A decision follows its sale by parcel and price, so it holds when the city
 * corrects the date. Reasons are committed and public: never write a person's
 * or company's name in one. "2026 roll" is the city's 2026 Property Tax Roll,
 * a reference only.
 */
const DAY = '2026-12-22'
const DEED = 'Waiting for a check of the deed'

export const COMP_REVIEWS: CompReview[] = [
  // Approved: no assessed value in the parcel layer, 0.5x–3x on the 2026 roll.
  { id: '029-0571-0000@2026-04-03', address: '498 Washington St', price: 980_000, decision: 'approve', decidedAt: DAY, reason: '2.01x the 2026 roll’s $487,800' },
  { id: '047-0854-0000@2025-12-15', address: '913-927 Eddy St', price: 650_000, decision: 'approve', decidedAt: DAY, reason: '1.50x the 2026 roll’s $433,100' },
  { id: '025-0346-0000@2026-09-17', address: '291 Westminster St', price: 12_500_000, decision: 'approve', decidedAt: DAY, reason: '1.47x the 2026 roll’s $8,513,500, listed for the same lot as 025-0346-REVO' },

  // Rejected.
  { id: '115-0636-0000@2023-09-29', address: '658-660 Hartford Ave', price: 10_600, decision: 'reject', decidedAt: DAY, reason: 'Price is 0.03x assessed value' },
  { id: '024-0680-0000@2024-12-30', address: '301 Friendship St', price: 25_000, decision: 'reject', decidedAt: DAY, reason: 'Price is 0.04x assessed value' },
  { id: '031-0368-0000@2023-10-03', address: '355 Dexter St', price: 20_000, decision: 'reject', decidedAt: DAY, reason: 'Price is 0.05x assessed value' },
  { id: '018-0360-0000@2024-12-20', address: '65 George M. Cohan Blvd', price: 115_275, decision: 'reject', decidedAt: DAY, reason: 'Price is 0.13x assessed value, and that value is land only' },
  { id: '076-0536-0000@2023-11-17', address: '456 Branch Ave', price: 165_000, decision: 'reject', decidedAt: DAY, reason: 'Price is 0.15x assessed value' },
  { id: '033-0040-0000@2026-06-16', address: '125 Knight St', price: 112_266, decision: 'reject', decidedAt: DAY, reason: 'Price is 0.16x assessed value' },
  { id: '013-0320-0000@2024-10-22', address: '217 Angell St', price: 4_863_773, decision: 'reject', decidedAt: DAY, reason: 'Price is 3.99x assessed value, and the 2026 roll has it as vacant land' },
  { id: '063-0499-0000@2024-07-18', address: '308 Manton Ave', price: 200_000, decision: 'reject', decidedAt: DAY, reason: 'Price is 0.28x assessed value' },
  { id: '046-0218-0000@2024-03-04', address: '16 Borinquen St', price: 200_000, decision: 'reject', decidedAt: DAY, reason: 'Price is 0.49x assessed value, and the 2026 roll has it as vacant land' },
  { id: '029-0569-0000@2024-08-30', address: '945 Westminster St', price: 540_000, decision: 'reject', decidedAt: DAY, reason: 'No assessed value in the parcel layer; 0.22x the 2026 roll' },
  { id: '079-0701-0000@2023-09-18', address: '121 Lubec St', price: 21_200_000, decision: 'reject', decidedAt: DAY, reason: 'Price is 38.62x assessed value' },

  // On hold.
  { id: '115-0286-0000@2025-01-13', address: '612 Hartford Ave', price: 1_800_000, decision: 'hold', decidedAt: DAY, reason: DEED },
  { id: '092-0150-0000@2026-06-15', address: '1101 Hope St', price: 1_100_000, decision: 'hold', decidedAt: DAY, reason: DEED },
  { id: '069-0015-0000@2026-09-01', address: '531 Smith St', price: 2_150_000, decision: 'hold', decidedAt: DAY, reason: DEED },
  { id: '028-0118-0000@2025-06-24', address: '306 Broadway St', price: 2_400_000, decision: 'hold', decidedAt: DAY, reason: DEED },
  { id: '002-0623-0000@2026-07-30', address: '262 Charles St', price: 2_500_000, decision: 'hold', decidedAt: DAY, reason: DEED },
  { id: '032-0388-0000@2026-10-16', address: '140 Courtland St', price: 3_425_000, decision: 'hold', decidedAt: DAY, reason: DEED },
  { id: '006-0515-0000@2023-02-10', address: '185 Camp St', price: 155_000, decision: 'hold', decidedAt: DAY, reason: DEED },
  { id: '082-0268-0000@2025-07-18', address: '11 Higgins Ave', price: 335_000, decision: 'hold', decidedAt: DAY, reason: DEED },
  { id: '047-0368-0000@2023-03-24', address: '338 Allens Ave', price: 2_700_000, decision: 'hold', decidedAt: DAY, reason: DEED },
  { id: '048-1200-0000@2026-09-20', address: '290 Public St', price: 725_000, decision: 'hold', decidedAt: DAY, reason: `${DEED}. Its deed book dates from September 2024, so the sale year may be wrong. Not on the 2026 roll under this lot; 1.21x former lot 048-0939 at the same address` },
  { id: '068-0861-0000@2026-08-26', address: '50 Common St', price: 1_250_000, decision: 'hold', decidedAt: DAY, reason: 'Not on the 2026 roll under this lot. 1.70x former lot 068-0708 at the same address, which may not cover the same land' },
  { id: '026-0143-0000@2024-01-29', address: '110 Dean St', price: 2_750_000, decision: 'hold', decidedAt: DAY, reason: `${DEED}: one price may cover 110 and 128 Dean St` },
  { id: '026-0354-0000@2024-01-29', address: '128 Dean St', price: 2_750_000, decision: 'hold', decidedAt: DAY, reason: `${DEED}: one price may cover 110 and 128 Dean St` },
  { id: '123-0045-0000@2024-03-25', address: '80 Veazie St', price: 498_970, decision: 'hold', decidedAt: DAY, reason: `${DEED}: same price and date as 288 Manton Ave, which the city codes multi-parcel` },
]
