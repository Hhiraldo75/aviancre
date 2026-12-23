# Sale comps: coverage

Sales data: City of Providence (Tax Assessor and GIS), via ArcGIS Online. Retrieved 2026-12-22 with `npm run comps:refresh`; the city last edited the parcel layer on 2026-12-14.

Recorded sales of commercial property since 2023-01-01. The city has not reviewed or endorsed this list. No owner, buyer or seller names are saved; the refresh reads owner names in memory for the checks below.

## From transfers to comps

| | Sales |
|---|---:|
| Commercial transfers since 2023-01-01, latest per parcel | 722 |
| Excluded. Price under $10,000 (nearly all $0) | −351 |
| Excluded. City's 2024 code: multi-parcel sale | −10 |
| Excluded. City's 2024 code: outlier | −1 |
| Excluded. Our rule: likely part of a multi-property sale | −71 |
| Excluded. Our rule: buyer and seller share a surname | −2 |
| Excluded. No building SF in the city record | −1 |
| Excluded. Rejected by the analyst | −11 |
| Added. Valid 2024 sales on the city's list that the parcel layer no longer shows as commercial | +22 |
| Excluded from those. City now records it as a house of 5 units or fewer | −2 |
| Excluded from those. Rejected by the analyst | −4 |
| Needs review: 15 on hold, 0 not decided (listed below, in no median) | −15 |
| **Comps** | **276** |

Multi-property checks flag 90 priced transfers: 89 where the buyer owns another lot on the same plat, 0 where another parcel has the same deed book and page, and 1 where the buyer owns an adjoining lot on a different plat. One sale can trip more than one. Caught only by the last two checks: 1.

## Against the city's 2024 codes

The assessor published validity codes for 2024 only. Where a sale has one, it overrides our rules both ways, except that a price and date shared with another parcel goes to review.

- **Restored:** 9 of the 53 sales the city codes valid would have been left out by our rules (multi-property 8, lender buyer 1).
- **Multi-parcel:** our rules caught 10 of the 10 the city codes multi-parcel.
- **Added:** 15 of 22 valid sales the parcel layer no longer shows as commercial, with the 2024 list's own price, date and building SF. 1 went to review as possible duplicates.
- **Not on the city's list:** 14 of the 58 2024 sales that pass our rules (24%). They are labeled "Not on the city's 2024 list" and left out of every median. **Other years have no city list to check against, so a similar share of their "Passed our checks" sales may not be valid market sales.**

## Medians by type

Price per SF of gross building area, using the city's current building size (its 2024 size for sales added from the list): not rentable SF, and not necessarily the size when it sold. The number of sales is in parentheses, with "few" under 10. With fewer than 5 sales there is no median. "Combined" is city-verified, passed our checks and approved.

| Type | Listed | City-verified $/gross SF | Combined $/gross SF | Listed, not in medians |
|---|---:|---:|---:|---:|
| Multifamily | 58 | $147 (16) | $138 (54) | 4 |
| Mixed use | 63 | $142 (15) | $154 (63) | 0 |
| Industrial | 14 | $39 (6, few) | $49 (14) | 0 |
| Retail | 26 | $182 (11) | $264 (25) | 1 |
| Office | 12 | $104 (9, few) | $104 (11) | 1 |
| Commercial, type not recorded | 103 | $150 (7, few) | $156 (95) | 8 |

Multifamily per unit: $151,250/unit (16) city-verified, $150,100/unit (54) combined.

## By year

| Year | City-verified | Passed our checks | Not on the city's 2024 list | Approved after review | Total |
|---|---:|---:|---:|---:|---:|
| 2023 | 0 | 54 | 0 | 2 | 56 |
| 2024 | 64 | 0 | 14 | 0 | 78 |
| 2025 | 0 | 63 | 0 | 3 | 66 |
| 2026 | 0 | 73 | 0 | 3 | 76 |

## Office, retail or not recorded

The city's use codes don't separate office from retail. 22 comps are typed from the OpenStreetMap tags in the citywide snapshot, 16 from the city's building type, and 103 have neither, or a city type that is neither (such as a service shop or garage). Those are in their own group and in no office or retail median.

11 of them are condo units typed from tags anywhere on their lot, which may belong to another unit.

Where the city types a building otherwise than its OpenStreetMap tags, the city wins. Its type comes from the 2024 list, else from its parcel file of January 2023, which can predate the sale. That file repeats one unit's type across a condo lot, so it only counts for a condo when the unit matches.

| Address | Sale date | OpenStreetMap | City building type | Now listed under |
|---|---|---|---|---|
| 271 Reservoir Ave | 2026-12-02 | Retail | Service shop (2023) | Commercial, type not recorded |
| 5 Memorial Blvd | 2024-04-02 | Retail | Parking garage (2024) | Commercial, type not recorded |
| 156 Westminster St | 2024-12-16 | Retail | Office building, class B (2024) | Office |
| 12 Parsonage St | 2026-11-10 | Office | Telephone building (2023) | Commercial, type not recorded |
| 139 Mathewson St | 2026-07-01 | Retail | Hotel (2023) | Commercial, type not recorded |

## Needs review

Price below 0.5x or above 3x the current assessed value, no assessed value, or the same price and date as another parcel. None is in a list or a median until approved in `src/data/compReviews.ts`. The 2026 tax roll is a reference only.

### On hold (15)

| Address | Sale date | Price | Gross SF | $/gross SF | ÷ assessed | ÷ 2026 roll | Deed | Why |
|---|---|---:|---:|---:|---:|---:|---|---|
| 612 Hartford Ave | 2025-01-13 | $1,800,000 | 3,395 | $530 | 3.82x | 3.82x | 14326/204 | Above 3x. Waiting for a check of the deed |
| 1101 Hope St | 2026-06-15 | $1,100,000 | 1,388 | $793 | 4.23x | 4.23x | 14753/312 | Above 3x. Waiting for a check of the deed |
| 306 Broadway St | 2025-06-24 | $2,400,000 | 3,153 | $761 | 5.07x | 5.07x | 14452/116 | Above 3x. Waiting for a check of the deed |
| 262 Charles St | 2026-07-30 | $2,500,000 | 6,026 | $415 | 5.70x | 5.70x | 14797/193 | Above 3x. Waiting for a check of the deed |
| 140 Courtland St | 2026-10-16 | $3,425,000 | 5,503 | $622 | 6.66x | 6.66x | 14863/132 | Above 3x. Waiting for a check of the deed |
| 185 Camp St | 2023-02-10 | $155,000 | 4,511 | $34 | 0.31x | 0.31x | 13803/1 | Below 0.5x. Waiting for a check of the deed |
| 11 Higgins Ave | 2025-07-18 | $335,000 | 8,269 | $41 | 0.32x | 0.32x | 14473/129 | Below 0.5x. Waiting for a check of the deed |
| 338 Allens Ave | 2023-03-24 | $2,700,000 | 21,347 | $126 | 0.42x | 0.42x | 13828/285 | Below 0.5x. Waiting for a check of the deed |
| 290 Public St | 2026-09-20 | $725,000 | 9,887 | $73 | – | – | 14234/316 | No assessed value. Waiting for a check of the deed. Its deed book dates from September 2024, so the sale year may be wrong. Not on the 2026 roll under this lot; 1.21x former lot 048-0939 at the same address |
| 50 Common St | 2026-08-26 | $1,250,000 | 7,307 | $171 | – | – | 14820/16 | No assessed value. Not on the 2026 roll under this lot. 1.70x former lot 068-0708 at the same address, which may not cover the same land |
| 217 Plainfield St | 2024-10-21 | $610,000 | 3,338 | $183 | – | – | 14258/292 | Same price and date as another parcel: 217-223 Plainfield St, deed 14258/292 (the same deed). Waiting for a check of the deed: the same deed as 217-223 Plainfield St |
| 110 Dean St | 2024-01-29 | $2,750,000 | 10,284 | $267 | 1.07x | 1.07x | 14055/248 | Same price and date as another parcel: 128 Dean St, deed 14055/250. Waiting for a check of the deed: one price may cover 110 and 128 Dean St |
| 80 Veazie St | 2024-03-25 | $498,970 | 4,278 | $117 | 1.09x | 1.09x | 14088/188 | Same price and date as another parcel: 288 Manton Ave, deed 14088/258; 290 Manton Ave, deed –. Waiting for a check of the deed: same price and date as 288 Manton Ave, which the city codes multi-parcel |
| 57 Russo St | 2024-06-12 | $642,500 | 4,596 | $140 | 1.16x | 1.16x | 14150/191 | Same price and date as another parcel: 55 Russo St, deed –. Waiting for a check of the deed: one price may cover 55 and 57 Russo St |
| 128 Dean St | 2024-01-29 | $2,750,000 | 11,832 | $232 | 1.17x | 1.18x | 14055/250 | Same price and date as another parcel: 110 Dean St, deed 14055/248. Waiting for a check of the deed: one price may cover 110 and 128 Dean St |

## Decisions on file

Approved and rejected sales. A refresh reads these before any rule, so it never undoes one.

| Address | Sale date | Price | ÷ assessed | ÷ 2026 roll | Deed | Decision | Reason |
|---|---|---:|---:|---:|---|---|---|
| 498 Washington St | 2026-04-03 | $980,000 | – | 2.01x | 14690/73 | Approved 2026-12-22 | 2.01x the 2026 roll’s $487,800 |
| 913-927 Eddy St | 2025-12-15 | $650,000 | – | 1.50x | 14605/246 | Approved 2026-12-22 | 1.50x the 2026 roll’s $433,100 |
| 291 Westminster St | 2026-09-17 | $12,500,000 | – | 1.47x | 14839/50 | Approved 2026-12-22 | 1.47x the 2026 roll’s $8,513,500, listed for the same lot as 025-0346-REVO |
| 531 Smith St | 2026-09-01 | $2,150,000 | 4.97x | 2.55x | 14825/277 | Approved 2026-12-22 | 2.55x the 2026 roll’s $843,700, so it passes the same 0.5x–3x test as the others (4.97x the parcel layer’s value) |
| 113 Broadway St | 2025-09-05 | $600,000 | 1.02x | 1.02x | 14517/336 | Approved 2026-12-22 | Round price, and a separate deed from 48 North Court St Unit 2: the match looks like coincidence |
| 334 Elmwood Ave | 2023-06-16 | $400,000 | 1.06x | 1.06x | 13896/119 | Approved 2026-12-22 | Round price, and a separate deed from 95 Colfax St: the match looks like coincidence |
| 2-6 Pontiac Ave | 2023-12-19 | $500,000 | 1.11x | 1.11x | 14032/200 | Approved 2026-12-22 | Round price, and a separate deed from 122 Baxter St: the match looks like coincidence |
| 375 Smith St | 2025-07-11 | $500,000 | 1.58x | 1.42x | 14467/270 | Approved 2026-12-22 | Round price, and a separate deed from 146 Smart St: the match looks like coincidence |
| 658-660 Hartford Ave | 2023-09-29 | $10,600 | 0.03x | 0.03x | 13976/330 | Rejected 2026-12-22 | Price is 0.03x assessed value |
| 301 Friendship St | 2024-12-30 | $25,000 | 0.04x | 0.04x | 14317/212 | Rejected 2026-12-22 | Price is 0.04x assessed value |
| 355 Dexter St | 2023-10-03 | $20,000 | 0.05x | 0.05x | 13979/154 | Rejected 2026-12-22 | Price is 0.05x assessed value |
| 65 George M. Cohan Blvd | 2024-12-20 | $115,275 | 0.13x | 0.01x | 14309/209 | Rejected 2026-12-22 | Price is 0.13x assessed value, and that value is land only |
| 456 Branch Ave | 2023-11-17 | $165,000 | 0.15x | 0.07x | 14009/138 | Rejected 2026-12-22 | Price is 0.15x assessed value |
| 125 Knight St | 2026-06-16 | $112,266 | 0.16x | 0.16x | 14754/214 | Rejected 2026-12-22 | Price is 0.16x assessed value |
| 217 Angell St | 2024-10-22 | $4,863,773 | 3.99x | 3.99x | 14261/1 | Rejected 2026-12-22 | Price is 3.99x assessed value, and the 2026 roll has it as vacant land |
| 308 Manton Ave | 2024-07-18 | $200,000 | 0.28x | 0.28x | 14182/20 | Rejected 2026-12-22 | Price is 0.28x assessed value |
| 16 Borinquen St | 2024-03-04 | $200,000 | 0.49x | 0.68x | 14076/53 | Rejected 2026-12-22 | Price is 0.49x assessed value, and the 2026 roll has it as vacant land |
| 945 Westminster St | 2024-08-30 | $540,000 | – | 0.22x | 14219/126 | Rejected 2026-12-22 | No assessed value in the parcel layer; 0.22x the 2026 roll |
| 121 Lubec St | 2023-09-18 | $21,200,000 | 38.62x | 38.62x | 13965/330 | Rejected 2026-12-22 | Price is 38.62x assessed value |
| 929 Westminster St | 2024-08-30 | $540,000 | – | – | 14219/126 | Rejected 2026-12-22 | Same price, date and deed as 945 Westminster St, which is rejected |
| 787 Admiral St | 2024-07-15 | $1,700,000 | – | – | – | Rejected 2026-12-22 | Same price and date as 777 Admiral St, which the city codes multi-parcel |
| 716 Atwells Ave | 2024-08-05 | $400,000 | – | – | – | Rejected 2026-12-22 | Same price and date as 9, 15 and 17 Camden Ave, which the city codes multi-parcel |
| 20 Homestead Ave | 2024-04-04 | $550,000 | – | – | – | Rejected 2026-12-22 | Same price and date as 19 and 28 Homestead Ave, which the city codes multi-parcel |

## What this can miss

- Outside 2024 there is no deed type, so a foreclosure sold to an outside buyer near assessed value looks like a normal sale.
- Related companies with different names look like strangers. The surname check needs a person on one side.
- The surname check could not run on 67 of the 371 priced transfers: no earlier tax roll shows a different owner.
- A buyer who already owned a lot on the plat is flagged as a multi-property sale even when only one lot sold.
- The parcel layer keeps only a parcel's latest transfer. Apart from the 2024 list, sales replaced before the first refresh are not here.
- Building area and assessed value are current, not as of the sale. A later renovation or addition skews both.
- Public sale records include no income, so no cap rate is shown.

## Sources

- City of Providence ArcGIS Online – Parcels with CAMA (Parcel_Zoning_FL): https://services6.arcgis.com/wv9mHoqblhTsnqdG/arcgis/rest/services/Parcel_Zoning_FL/FeatureServer/0
- City of Providence ArcGIS Online – 2024 valid sales (Parcels_wCAMA_Valid_Sales_2024_Reval): https://services6.arcgis.com/wv9mHoqblhTsnqdG/arcgis/rest/services/Parcels_wCAMA_Valid_Sales_2024_Reval/FeatureServer/24
- City of Providence ArcGIS Online – building types, January 2023 (Parcels_with_NBHD_Codes): https://services6.arcgis.com/wv9mHoqblhTsnqdG/arcgis/rest/services/Parcels_with_NBHD_Codes/FeatureServer/0
- City of Providence Open Data – 2023 Property Tax Roll: https://data.providenceri.gov/resource/fd8d-n74v.json
- City of Providence Open Data – 2024 Property Tax Roll: https://data.providenceri.gov/resource/xvti-7dtw.json
- City of Providence Open Data – 2025 Property Tax Roll: https://data.providenceri.gov/resource/6ub4-iebe.json
- City of Providence Open Data – 2026 Property Tax Roll: https://data.providenceri.gov/resource/p9dd-mw2m.json
- OpenStreetMap contributors (ODbL), via the citywide snapshot: https://www.openstreetmap.org/copyright
