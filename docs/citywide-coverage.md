# Citywide screening estimates: coverage

Snapshot of 2026-10-25, from `npm run citywide:refresh`. Annual taxes added from the tax roll on 2026-11-29 (`--taxes-only`). Screening estimate, not an appraisal; method in [UNDERWRITING.md](UNDERWRITING.md#citywide-screening-estimates).
The estimate and ratio counts are at the benchmarks of the refresh; the app recomputes them from the snapshot.

| | Lots |
|---|---:|
| Commercial lots on the 2025 tax roll (5,302 records) | 4,829 |
| No row in the city parcel layer | 85 |
| Left out: no outline and no tax-roll point | 0 |
| In the snapshot | 4,829 |
| With building area | 3,168 (66%) |
| With the tax roll's annual taxes | 4,829 (100%) |
| Apartments and mixed use with a unit count | 1,260 of 1,309 |
| **Estimated** | **3,125** (65%) |
| Skipped: Vacant land: no building to rent | 1,547 |
| Skipped: Utility: not priced from market rents | 50 |
| Skipped: The city record has no building area | 90 |
| Skipped: Benchmark income doesn't cover the expenses | 17 |

By land use: Commercial (class II) 1,550 · Commercial/industrial vacant land 1,547 · Mixed use, up to 5 units 711 · Apartments, 6–10 units 377 · Industrial 299 · Apartments, 11+ units 132 · Commercial condo 70 · Mixed use, 6–10 units 62 · Utility 50 · Mixed use, 11+ units 27 · Commercial (class I) 4

Office/retail-coded lots estimated: 50 office and 298 retail from OpenStreetMap tags, 1,216 blended (low confidence).
Priced in a submarket: 1,325; at the metro figures: 1,800.

Median estimate ÷ assessed by property type (1.0× vs peers):

| Type | Median | Parcels |
|---|---:|---:|
| Office/retail blend | 1.38× | 1,216 |
| Mixed use | 1.57× | 778 |
| Apartments | 1.29× | 497 |
| Retail | 1.46× | 298 |
| Industrial | 2.23× | 286 |
| Office | 0.51× | 50 |

Map colors, estimate ÷ assessed vs peers:

| Band | Parcels | Share |
|---|---:|---:|
| Well below peers (under 0.75×) | 964 | 30.8% |
| Below peers (0.75–0.90×) | 356 | 11.4% |
| In line with peers (0.90–1.10×) | 452 | 14.5% |
| Above peers (1.10–1.33×) | 440 | 14.1% |
| Well above peers (1.33× or more) | 913 | 29.2% |
| No assessment | 0 | 0.0% |

Sources:

- City of Providence Open Data – 2025 Property Tax Roll: https://data.providenceri.gov/resource/6ub4-iebe.json
- City of Providence ArcGIS Online – Parcels with CAMA (Parcel_Zoning_FL): https://services6.arcgis.com/wv9mHoqblhTsnqdG/arcgis/rest/services/Parcel_Zoning_FL/FeatureServer/0
- City of Providence ArcGIS Online – Providence Neighborhoods: https://services6.arcgis.com/wv9mHoqblhTsnqdG/arcgis/rest/services/Providence_Neighborhoods_(Polygon_Layer)/FeatureServer/0
- OpenStreetMap contributors (ODbL), via the Overpass API: https://overpass-api.de/api/interpreter
