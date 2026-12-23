import type { CompReview, RecordConflict } from '../lib/comps/types'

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
  // Approved: 0.5x–3x on the 2026 roll, where the parcel layer has no assessed value or an older one.
  { id: '029-0571-0000@2026-04-03', address: '498 Washington St', price: 980_000, decision: 'approve', decidedAt: DAY, reason: '2.01x the 2026 roll’s $487,800' },
  { id: '047-0854-0000@2025-12-15', address: '913-927 Eddy St', price: 650_000, decision: 'approve', decidedAt: DAY, reason: '1.50x the 2026 roll’s $433,100' },
  { id: '025-0346-0000@2026-09-17', address: '291 Westminster St', price: 12_500_000, decision: 'approve', decidedAt: DAY, reason: '1.47x the 2026 roll’s $8,513,500, listed for the same lot as 025-0346-REVO' },
  { id: '069-0015-0000@2026-09-01', address: '531 Smith St', price: 2_150_000, decision: 'approve', decidedAt: DAY, reason: '2.55x the 2026 roll’s $843,700, so it passes the same 0.5x–3x test as the others (4.97x the parcel layer’s value)' },

  // Approved: shares a round price and a date with another parcel, but on a separate deed and in range.
  { id: '025-0011-0000@2025-09-05', address: '113 Broadway St', price: 600_000, decision: 'approve', decidedAt: DAY, reason: 'Round price, and a separate deed from 48 North Court St Unit 2: the match looks like coincidence' },
  { id: '049-0021-0000@2023-06-16', address: '334 Elmwood Ave', price: 400_000, decision: 'approve', decidedAt: DAY, reason: 'Round price, and a separate deed from 95 Colfax St: the match looks like coincidence' },
  { id: '061-0485-0000@2023-12-19', address: '2-6 Pontiac Ave', price: 500_000, decision: 'approve', decidedAt: DAY, reason: 'Round price, and a separate deed from 122 Baxter St: the match looks like coincidence' },
  { id: '068-0132-0000@2025-07-11', address: '375 Smith St', price: 500_000, decision: 'approve', decidedAt: DAY, reason: 'Round price, and a separate deed from 146 Smart St: the match looks like coincidence' },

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
  { id: '029-0176-0000@2024-08-30', address: '929 Westminster St', price: 540_000, decision: 'reject', decidedAt: DAY, reason: 'Same price, date and deed as 945 Westminster St, which is rejected' },
  { id: '079-0309-0000@2024-07-15', address: '787 Admiral St', price: 1_700_000, decision: 'reject', decidedAt: DAY, reason: 'Same price and date as 777 Admiral St, which the city codes multi-parcel' },
  { id: '062-0220-0000@2024-08-05', address: '716 Atwells Ave', price: 400_000, decision: 'reject', decidedAt: DAY, reason: 'Same price and date as 9, 15 and 17 Camden Ave, which the city codes multi-parcel' },
  { id: '043-0963-0000@2024-04-04', address: '20 Homestead Ave', price: 550_000, decision: 'reject', decidedAt: DAY, reason: 'Same price and date as 19 and 28 Homestead Ave, which the city codes multi-parcel' },

  // On hold.
  { id: '115-0286-0000@2025-01-13', address: '612 Hartford Ave', price: 1_800_000, decision: 'hold', decidedAt: DAY, reason: DEED },
  { id: '092-0150-0000@2026-06-15', address: '1101 Hope St', price: 1_100_000, decision: 'hold', decidedAt: DAY, reason: DEED },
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
  { id: '071-0033-0000@2024-06-12', address: '57 Russo St', price: 642_500, decision: 'hold', decidedAt: DAY, reason: `${DEED}: one price may cover 55 and 57 Russo St` },
  { id: '105-0321-0000@2024-10-21', address: '217 Plainfield St', price: 610_000, decision: 'hold', decidedAt: DAY, reason: `${DEED}: the same deed as 217-223 Plainfield St` },
]

/** Sales that stay listed, marked "City records conflict", and count in no median. Matched and kept like the decisions above. */
export const RECORD_CONFLICTS: RecordConflict[] = [
  {
    id: '019-0137-0000@2024-04-02',
    address: '5 Memorial Blvd',
    price: 28_623_441,
    decidedAt: DAY,
    reason: 'The 2024 list types it as a parking garage, but with the 259,908 SF and 219 units the 2023 file has for a hotel. The city now shows 127,232 SF',
  },
]
