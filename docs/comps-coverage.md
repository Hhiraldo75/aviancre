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

Price per SF of gross building area, using the city's current building size (its 2024 size for sales added from that list, or on it and since changed): not rentable SF. The number of sales is in parentheses, with "few" under 10. With fewer than 5 sales there is no median. "Combined" is city-verified, passed our checks and approved.

| Type | Listed | City-verified $/gross SF | Combined $/gross SF | Left out: not on the 2024 list | Left out: city records conflict | Left out: size changed |
|---|---:|---:|---:|---:|---:|---:|
| Multifamily | 58 | $147 (16) | $137 (53) | 4 | 0 | 1 |
| Mixed use | 59 | $141 (12) | $156 (54) | 0 | 0 | 5 |
| Industrial | 14 | $39 (6, few) | $47 (13) | 0 | 0 | 1 |
| Retail | 49 | $223 (12) | $192 (46) | 3 | 0 | 0 |
| Office | 24 | $104 (11) | $127 (21) | 3 | 0 | 0 |
| Commercial, type not recorded | 72 | $127 (6, few) | $146 (61) | 4 | 1 | 6 |

Multifamily per unit: $151,250/unit (16) city-verified, $150,000/unit (53) combined. A building whose size changed counts here only if its unit count matches the January 2023 file. Left out: 531 Smith St (1 → 9 units).

## City records conflict

Listed and marked "City records conflict", but in no median: the city's own records contradict each other, so the size and the type can't be trusted. Recorded in `src/data/compReviews.ts`.

| Address | Sale date | Listed under | Price | Conflict |
|---|---|---|---:|---|
| 5 Memorial Blvd | 2024-04-02 | Commercial, type not recorded | $28,623,441 | The 2024 list types it as a parking garage, but with the 259,908 SF and 219 units the 2023 file has for a hotel. The city now shows 127,232 SF |

## Building size changed since 2023

Price per SF is unreliable when the size changed around the sale. Where the city's current size is 10% or more off its January 2023 size, the 2024 list's size is used if the list has that very sale (11 comps). Otherwise the sale is listed, marked "Building size changed since 2023", and left out of the price-per-SF medians (14 comps, 1 of them already out because the 2024 list leaves it out). 10 comps are not in the 2023 file, so they can't be compared; they stay in.

| Address | Sale date | Type | SF, 2023 | SF, now | SF used | In $/SF medians |
|---|---|---|---:|---:|---:|---|
| 531 Smith St | 2026-09-01 | Multifamily | 2,378 | 8,192 | 8,192 | No |
| 1279 Chalkstone Ave | 2026-07-29 | Mixed use | 2,448 | 3,306 | 3,306 | No |
| 786 Eddy St | 2026-04-17 | Mixed use | 2,325 | 2,820 | 2,820 | No |
| 488 Smith St | 2026-03-02 | Commercial, type not recorded | 1,856 | 2,125 | 2,125 | No |
| 347 Douglas Ave | 2026-01-30 | Mixed use | 945 | 5,880 | 5,880 | No |
| 1264 Elmwood Ave | 2025-12-26 | Mixed use | 2,899 | 3,399 | 3,399 | No |
| 12 Governor St | 2025-12-09 | Commercial, type not recorded | 938 | 1,118 | 1,118 | No |
| 117 Broadway St | 2025-08-01 | Mixed use | 6,618 | 10,062 | 10,062 | No |
| 115 Harris Ave | 2025-08-01 | Industrial | 18,968 | 21,032 | 21,032 | No |
| 187 Messer St | 2024-10-18 | Retail | 3,996 | 4,396 | 3,996 (2024 list) | Yes |
| 486 Silver Spring St | 2024-08-30 | Office | 7,320 | 11,009 | 7,320 (2024 list) | Yes |
| 16-20 Fremont St | 2024-08-26 | Multifamily | 3,224 | 3,674 | 3,224 (2024 list) | Yes |
| 523 Prairie Ave | 2024-08-09 | Retail | 3,018 | 5,490 | 3,018 (2024 list) | Yes |
| 1037 Chalkstone Ave | 2024-05-02 | Commercial, type not recorded | 11,796 | 1,217 | 1,217 | No, also not on the 2024 list |
| 346 Branch Ave | 2024-04-12 | Mixed use | 4,111 | 4,772 | 4,772 (2024 list) | Yes |
| 80 Dupont Dr | 2024-04-05 | Commercial, type not recorded | No building | 91,947 | 90,270 (2024 list) | Yes |
| 5 Memorial Blvd | 2024-04-02 | Commercial, type not recorded | 259,908 | 127,232 | 259,908 (2024 list) | No, city records conflict |
| 298 Broadway St | 2024-03-18 | Mixed use | 5,832 | 7,044 | 5,832 (2024 list) | Yes |
| 296 Benefit | 2024-02-16 | Multifamily | 8,653 | 10,224 | 8,653 (2024 list) | Yes |
| 18 Spruce St | 2024-01-29 | Multifamily | 21,594 | 25,114 | 21,594 (2024 list) | Yes |
| 1279 Chalkstone Ave | 2024-01-25 | Mixed use | 2,448 | 3,306 | 2,448 (2024 list) | Yes |
| 40 Melrose St | 2023-09-07 | Commercial, type not recorded | 4,690 | 5,390 | 5,390 | No |
| 1153 Westminster St | 2023-08-18 | Commercial, type not recorded | No building | 3,160 | 3,160 | No |
| 734 Hartford Ave | 2023-06-05 | Commercial, type not recorded | 2,448 | 4,156 | 4,156 | No |
| 1150 Elmwood Ave | 2023-04-28 | Commercial, type not recorded | 1,892 | 2,174 | 2,174 | No |
| 262 Charles St | 2026-07-30 | Commercial, type not recorded | 2,013 | 6,026 | 6,026 | No, on hold |

## By year

| Year | City-verified | Passed our checks | Not on the city's 2024 list | Approved after review | Total |
|---|---:|---:|---:|---:|---:|
| 2023 | 0 | 54 | 0 | 2 | 56 |
| 2024 | 64 | 0 | 14 | 0 | 78 |
| 2025 | 0 | 63 | 0 | 3 | 66 |
| 2026 | 0 | 73 | 0 | 3 | 76 |

## Where each type comes from

One rule for every comp: the building type on the city's 2024 list, else in its January 2023 parcel file, else its current use code, which doesn't separate office from retail. A type that is none of the groups above (a garage, a hotel) leaves the use code to decide. OpenStreetMap tags are not used.

| | Comps |
|---|---:|
| Building type, city's 2024 list | 59 |
| Building type, city's January 2023 parcel file | 117 |
| City use code (apartments, mixed use or industrial) | 11 |
| City use code, current. Changed since 2023 (apartments, mixed use or industrial) | 17 |
| Untyped. Changed since 2023, and the current use code is commercial | 20 |
| Untyped. The city's type is another use, or could be several | 29 |
| Untyped. A commercial use code and no building type | 23 |

The last three are the "Commercial, type not recorded" group, in no other type's median. On a condo lot the 2023 file repeats one unit's type for every unit, so it only counts when the unit matches: 18 condo units have no type of their own.

### Changed since 2023 (39)

The use code moved to another category or the building size changed by 10% or more, so the 2023 building type is set aside and the current use code decides. A commercial code leaves the sale untyped. The 2024 list's type for its own sale stands, since it is newer. The end of a tax stabilization agreement is not a change of use.

| Address | Sale date | Listed under | 2023 building type | Use code, 2023 | Use code, now | SF, 2023 | SF, now |
|---|---|---|---|---|---|---:|---:|
| 438 Broadway St | 2026-11-18 | Mixed use | Office building | Commercial (class II) | Mixed use, up to 5 units | Same | 4,193 |
| 531 Smith St | 2026-09-01 | Multifamily | Store | Commercial (class II) | Apartments, 6–10 units | 2,378 | 8,192 |
| 528 Charles St | 2026-08-18 | Multifamily | 6+ apartments | Mixed use | Apartments, 6–10 units | Same | 8,662 |
| 1279 Chalkstone Ave | 2026-07-29 | Mixed use | Stores and apartments | Same | Mixed use, up to 5 units | 2,448 | 3,306 |
| 20 Westminster St | 2026-07-10 | Mixed use | Office building | Commercial (class II) | Mixed use, 6–10 units | Same | 15,708 |
| 544 Douglas Ave | 2026-05-01 | Commercial, type not recorded | Office building | Mixed use | Commercial (class II) | Same | 6,864 |
| 786 Eddy St | 2026-04-17 | Mixed use | Stores and apartments | Same | Mixed use, up to 5 units | 2,325 | 2,820 |
| 123 North Main | 2026-04-09 | Mixed use | Office and retail | Commercial (class II) | Mixed use, up to 5 units | Same | 7,530 |
| 488 Smith St | 2026-03-02 | Commercial, type not recorded | Store | Same | Commercial (class II) | 1,856 | 2,125 |
| 347 Douglas Ave | 2026-01-30 | Mixed use | Restaurant | Same | Mixed use, up to 5 units | 945 | 5,880 |
| 93 Eddy St | 2026-01-23 | Mixed use | Stores and apartments | Commercial (class II) | Mixed use, up to 5 units | Same | 4,685 |
| 1264 Elmwood Ave | 2025-12-26 | Mixed use | Stores and apartments | Same | Mixed use, up to 5 units | 2,899 | 3,399 |
| 12 Governor St | 2025-12-09 | Commercial, type not recorded | Nightclub or bar | Same | Commercial (class II) | 938 | 1,118 |
| 361 West Fountain | 2025-11-26 | Commercial, type not recorded | Industrial | Industrial | Commercial (class II) | Same | 9,768 |
| 136 Silver Lake Ave | 2025-11-26 | Commercial, type not recorded | Industrial | Industrial | Commercial (class II) | Same | 23,375 |
| 160 Narragansett Ave | 2025-10-10 | Commercial, type not recorded | Industrial | Industrial | Commercial (class II) | Same | 12,489 |
| 1413 Broad St | 2025-10-02 | Mixed use | Three family | Two- to five-family home | Mixed use, up to 5 units | Same | 4,191 |
| 369 South Main | 2025-09-30 | Mixed use | Offices and apartments | Commercial (class II) | Mixed use, up to 5 units | Same | 5,796 |
| 432 Manton Ave | 2025-09-04 | Mixed use | Stores and apartments | Commercial (class II) | Mixed use, 6–10 units | Same | 11,142 |
| 7 Dike St | 2025-08-12 | Commercial, type not recorded | Mill building | Industrial | Commercial (class II) | Same | 8,500 |
| 117 Broadway St | 2025-08-01 | Mixed use | Office and warehouse | Commercial (class II) | Mixed use, up to 5 units | 6,618 | 10,062 |
| 115 Harris Ave | 2025-08-01 | Industrial | Industrial | Same | Industrial | 18,968 | 21,032 |
| 21 Meeting St | 2025-05-29 | Commercial, type not recorded | Office building | Charitable | Commercial (class II) | Same | 5,043 |
| 184 Broad St | 2025-05-23 | Commercial, type not recorded | Office building | Religious | Commercial (class II) | Same | 17,832 |
| 162 O Connell St | 2025-04-14 | Commercial, type not recorded | Warehouse | Industrial | Commercial (class II) | Same | 11,674 |
| 78 Pearl St | 2025-01-31 | Mixed use | Restaurant | Commercial (class II) | Mixed use, up to 5 units | Same | 2,588 |
| 1037 Chalkstone Ave | 2024-05-02 | Commercial, type not recorded | Restaurant | Same | Commercial (class II) | 11,796 | 1,217 |
| 139 Knight St | 2023-11-30 | Mixed use | Offices and apartments | Charitable | Mixed use, up to 5 units | Same | 7,725 |
| 475 Smith St | 2023-10-17 | Commercial, type not recorded | Club or lodge | Charitable | Commercial (class II) | Same | 7,944 |
| 40 Melrose St | 2023-09-07 | Commercial, type not recorded | Day care | Same | Commercial (class II) | 4,690 | 5,390 |
| 1153 Westminster St | 2023-08-18 | Commercial, type not recorded | – | Commercial/industrial vacant land | Commercial (class II) | 0 | 3,160 |
| 379 Charles St | 2023-07-24 | Commercial, type not recorded | Pre-engineered warehouse | Industrial | Commercial (class II) | Same | 7,693 |
| 11 Ricom Way | 2023-06-14 | Commercial, type not recorded | Warehouse | Industrial | Commercial (class II) | Same | 9,000 |
| 734 Hartford Ave | 2023-06-05 | Commercial, type not recorded | Pre-engineered warehouse | Same | Commercial (class II) | 2,448 | 4,156 |
| 479 Washington St | 2023-05-26 | Commercial, type not recorded | Stores and apartments | Mixed use | Commercial (class II) | Same | 5,014 |
| 1150 Elmwood Ave | 2023-04-28 | Commercial, type not recorded | Restaurant | Same | Commercial (class II) | 1,892 | 2,174 |
| 15 Edna St | 2023-03-07 | Commercial, type not recorded | Industrial | Industrial | Commercial (class II) | Same | 1,600 |
| 262 Charles St (on hold) | 2026-07-30 | Commercial, type not recorded | Store | Same | Commercial (class II) | 2,013 | 6,026 |
| 11 Higgins Ave (on hold) | 2025-07-18 | Commercial, type not recorded | 6+ apartments | Charitable | Commercial (class II) | Same | 8,269 |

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
- Assessed value is current, not as of the sale, and so is building area unless the 2024 list gives it. A size change under 10% still skews price per SF.
- Public sale records include no income, so no cap rate is shown.

## Sources

- City of Providence ArcGIS Online – Parcels with CAMA (Parcel_Zoning_FL): https://services6.arcgis.com/wv9mHoqblhTsnqdG/arcgis/rest/services/Parcel_Zoning_FL/FeatureServer/0
- City of Providence ArcGIS Online – 2024 valid sales (Parcels_wCAMA_Valid_Sales_2024_Reval): https://services6.arcgis.com/wv9mHoqblhTsnqdG/arcgis/rest/services/Parcels_wCAMA_Valid_Sales_2024_Reval/FeatureServer/24
- City of Providence ArcGIS Online – parcels and building types, January 2023 (Parcels_with_NBHD_Codes): https://services6.arcgis.com/wv9mHoqblhTsnqdG/arcgis/rest/services/Parcels_with_NBHD_Codes/FeatureServer/0
- City of Providence Open Data – 2023 Property Tax Roll: https://data.providenceri.gov/resource/fd8d-n74v.json
- City of Providence Open Data – 2024 Property Tax Roll: https://data.providenceri.gov/resource/xvti-7dtw.json
- City of Providence Open Data – 2025 Property Tax Roll: https://data.providenceri.gov/resource/6ub4-iebe.json
- City of Providence Open Data – 2026 Property Tax Roll: https://data.providenceri.gov/resource/p9dd-mw2m.json
- City of Providence ArcGIS Online – neighborhoods, via the citywide snapshot: https://services6.arcgis.com/wv9mHoqblhTsnqdG/arcgis/rest/services/Providence_Neighborhoods_(Polygon_Layer)/FeatureServer/0
