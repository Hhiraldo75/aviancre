# Sale comps: coverage

Sales data: City of Providence (Tax Assessor and GIS), via ArcGIS Online. Retrieved 2026-12-23 with `npm run comps:refresh`; the city last edited the parcel layer on 2026-12-14.

Recorded sales of commercial property since 2023-01-01. The city has not reviewed or endorsed this list. No owner, buyer or seller names are saved; the refresh reads owner names in memory for the checks below.

## From transfers to comps

| | Sales |
|---|---:|
| Commercial transfers since 2023-01-01, latest per parcel | 722 |
| Excluded. Price under $10,000 (nearly all $0) | 351 |
| Excluded. City's 2024 code: multi-parcel sale | 10 |
| Excluded. City's 2024 code: outlier | 1 |
| Excluded. Our rule: likely part of a multi-property sale | 71 |
| Excluded. Our rule: buyer and seller share a surname | 2 |
| Excluded. No building SF in the city record | 1 |
| Needs review (listed below, in no median) | 25 |
| **Comps** | **261** |

Multi-property checks flag 90 priced transfers: 89 where the buyer owns another lot on the same plat, 0 where another parcel has the same deed book and page, and 1 where the buyer owns an adjoining lot on a different plat. One sale can trip more than one. Caught only by the last two checks: 1.

## Against the city's 2024 codes

The assessor published validity codes for 2024 only. Where a sale has one, it overrides our rules both ways.

- **Restored:** 9 of the 53 sales the city codes valid would have been left out by our rules (multi-property 8, lender buyer 1).
- **Multi-parcel:** our rules caught 10 of the 10 the city codes multi-parcel.
- **Not on the city's list:** 14 of the 58 2024 sales that pass our rules (24%). They are labeled "Not on the city's 2024 list" and left out of every median. **Other years have no city list to check against, so a similar share of their "Passed our checks" sales may not be valid market sales.**

## Medians by type

Price per SF of gross building area, using the city's current building size: not rentable SF, and not necessarily the size when it sold. The number of sales is in parentheses. With fewer than 5 sales there is no median. "Combined" is city-verified, passed our checks and approved.

| Type | Listed | City-verified $/gross SF | Combined $/gross SF | Not in medians |
|---|---:|---:|---:|---:|
| Multifamily | 57 | $157 (16) | $140 (53) | 4 |
| Mixed use | 58 | $142 (11) | $154 (58) | 0 |
| Industrial | 10 | – (2) | $54 (10) | 0 |
| Retail | 22 | $182 (5) | $240 (21) | 1 |
| Office | 5 | – (1) | – (4) | 1 |
| Commercial, type not recorded | 109 | $135 (18) | $148 (101) | 8 |

Multifamily per unit: $164,083/unit (16) city-verified, $155,000/unit (53) combined.

## By year

| Year | City-verified | Passed our checks | Not on the city's 2024 list | Approved after review | Total |
|---|---:|---:|---:|---:|---:|
| 2023 | 0 | 56 | 0 | 0 | 56 |
| 2024 | 53 | 0 | 14 | 0 | 67 |
| 2025 | 0 | 65 | 0 | 0 | 65 |
| 2026 | 0 | 73 | 0 | 0 | 73 |

## Office, retail or not recorded

The city's use codes don't separate office from retail, so the type comes from the OpenStreetMap tags in the citywide snapshot: 27 sales typed, 105 with no office or shop tag, 1 with no clear majority and 3 not in the snapshot. The last three are in their own group and in no office or retail median.

11 of the office and retail comps are condo units typed from tags anywhere on their lot, which may belong to another unit.

## Same price and date as another parcel

These are still listed and counted, but one price may cover both properties, which would overstate the price per SF. Round prices can match by chance.

| Address | Sale date | Price | Label | Same price and date |
|---|---|---:|---|---|
| 80 Veazie St | 2024-03-25 | $498,970 | City-verified | 288 Manton Ave |
| 113 Broadway St | 2025-09-05 | $600,000 | Passed our checks | 48 North Court St Unit 2 |
| 110 Dean St | 2024-01-29 | $2,750,000 | City-verified | 128 Dean St |
| 128 Dean St | 2024-01-29 | $2,750,000 | City-verified | 110 Dean St |
| 334 Elmwood Ave | 2023-06-16 | $400,000 | Passed our checks | 95 Colfax St |
| 2-6 Pontiac Ave | 2023-12-19 | $500,000 | Passed our checks | 122 Baxter St |
| 375 Smith St | 2025-07-11 | $500,000 | Passed our checks | 146 Smart St |

## Needs review

Price below 0.5x or above 3x the current assessed value, or no assessed value to compare with. None is in a list or a median until approved in `src/data/compReviews.ts`.

| Address | Sale date | Price | Gross SF | $/gross SF | Price ÷ assessed | Why | Deed | Id |
|---|---|---:|---:|---:|---:|---|---|---|
| 612 Hartford Ave | 2025-01-13 | $1,800,000 | 3,395 | $530 | 3.82x | Above 3x | 14326/204 | `115-0286-0000@2025-01-13` |
| 217 Angell St | 2024-10-22 | $4,863,773 | 13,080 | $372 | 3.99x | Above 3x | 14261/1 | `013-0320-0000@2024-10-22` |
| 1101 Hope St | 2026-06-15 | $1,100,000 | 1,388 | $793 | 4.23x | Above 3x | 14753/312 | `092-0150-0000@2026-06-15` |
| 531 Smith St | 2026-09-01 | $2,150,000 | 8,192 | $262 | 4.97x | Above 3x | 14825/277 | `069-0015-0000@2026-09-01` |
| 306 Broadway St | 2025-06-24 | $2,400,000 | 3,153 | $761 | 5.07x | Above 3x | 14452/116 | `028-0118-0000@2025-06-24` |
| 262 Charles St | 2026-07-30 | $2,500,000 | 6,026 | $415 | 5.70x | Above 3x | 14797/193 | `002-0623-0000@2026-07-30` |
| 140 Courtland St | 2026-10-16 | $3,425,000 | 5,503 | $622 | 6.66x | Above 3x | 14863/132 | `032-0388-0000@2026-10-16` |
| 121 Lubec St | 2023-09-18 | $21,200,000 | 9,118 | $2,325 | 38.62x | Above 3x | 13965/330 | `079-0701-0000@2023-09-18` |
| 658-660 Hartford Ave | 2023-09-29 | $10,600 | 1,671 | $6 | 0.03x | Below 0.5x | 13976/330 | `115-0636-0000@2023-09-29` |
| 301 Friendship St | 2024-12-30 | $25,000 | 8,909 | $3 | 0.04x | Below 0.5x | 14317/212 | `024-0680-0000@2024-12-30` |
| 355 Dexter St | 2023-10-03 | $20,000 | 9,492 | $2 | 0.05x | Below 0.5x | 13979/154 | `031-0368-0000@2023-10-03` |
| 65 George M. Cohan Blvd | 2024-12-20 | $115,275 | 72,730 | $2 | 0.13x | Below 0.5x | 14309/209 | `018-0360-0000@2024-12-20` |
| 456 Branch Ave | 2023-11-17 | $165,000 | 12,623 | $13 | 0.15x | Below 0.5x | 14009/138 | `076-0536-0000@2023-11-17` |
| 125 Knight St | 2026-06-16 | $112,266 | 7,748 | $14 | 0.16x | Below 0.5x | 14754/214 | `033-0040-0000@2026-06-16` |
| 308 Manton Ave | 2024-07-18 | $200,000 | 8,956 | $22 | 0.28x | Below 0.5x | 14182/20 | `063-0499-0000@2024-07-18` |
| 185 Camp St | 2023-02-10 | $155,000 | 4,511 | $34 | 0.31x | Below 0.5x | 13803/1 | `006-0515-0000@2023-02-10` |
| 11 Higgins Ave | 2025-07-18 | $335,000 | 8,269 | $41 | 0.32x | Below 0.5x | 14473/129 | `082-0268-0000@2025-07-18` |
| 338 Allens Ave | 2023-03-24 | $2,700,000 | 21,347 | $126 | 0.42x | Below 0.5x | 13828/285 | `047-0368-0000@2023-03-24` |
| 16 Borinquen St | 2024-03-04 | $200,000 | 13,955 | $14 | 0.49x | Below 0.5x | 14076/53 | `046-0218-0000@2024-03-04` |
| 291 Westminster St | 2026-09-17 | $12,500,000 | 65,160 | $192 | – | No assessed value | 14839/50 | `025-0346-0000@2026-09-17` |
| 945 Westminster St | 2024-08-30 | $540,000 | 30,803 | $18 | – | No assessed value | 14219/126 | `029-0569-0000@2024-08-30` |
| 498 Washington St | 2026-04-03 | $980,000 | 4,764 | $206 | – | No assessed value | 14690/73 | `029-0571-0000@2026-04-03` |
| 913-927 Eddy St | 2025-12-15 | $650,000 | 3,398 | $191 | – | No assessed value | 14605/246 | `047-0854-0000@2025-12-15` |
| 290 Public St | 2026-09-20 | $725,000 | 9,887 | $73 | – | No assessed value | 14234/316 | `048-1200-0000@2026-09-20` |
| 50 Common St | 2026-08-26 | $1,250,000 | 7,307 | $171 | – | No assessed value | 14820/16 | `068-0861-0000@2026-08-26` |

## What this can miss

- Outside 2024 there is no deed type, so a foreclosure sold to an outside buyer near assessed value looks like a normal sale.
- Related companies with different names look like strangers. The surname check needs a person on one side.
- The surname check could not run on 67 of the 371 priced transfers: no earlier tax roll shows a different owner.
- A buyer who already owned a lot on the plat is flagged as a multi-property sale even when only one lot sold.
- The parcel layer keeps only a parcel's latest transfer. Sales replaced before the first refresh are not here.
- Building area and assessed value are current, not as of the sale. A later renovation or addition skews both.
- Cap rates are not published by these sources, so none is shown.

## Sources

- City of Providence ArcGIS Online – Parcels with CAMA (Parcel_Zoning_FL): https://services6.arcgis.com/wv9mHoqblhTsnqdG/arcgis/rest/services/Parcel_Zoning_FL/FeatureServer/0
- City of Providence ArcGIS Online – 2024 valid sales (Parcels_wCAMA_Valid_Sales_2024_Reval): https://services6.arcgis.com/wv9mHoqblhTsnqdG/arcgis/rest/services/Parcels_wCAMA_Valid_Sales_2024_Reval/FeatureServer/24
- City of Providence Open Data – 2023 Property Tax Roll: https://data.providenceri.gov/resource/fd8d-n74v.json
- City of Providence Open Data – 2024 Property Tax Roll: https://data.providenceri.gov/resource/xvti-7dtw.json
- City of Providence Open Data – 2025 Property Tax Roll: https://data.providenceri.gov/resource/6ub4-iebe.json
- City of Providence Open Data – 2026 Property Tax Roll: https://data.providenceri.gov/resource/p9dd-mw2m.json
- OpenStreetMap contributors (ODbL), via the citywide snapshot: https://www.openstreetmap.org/copyright
