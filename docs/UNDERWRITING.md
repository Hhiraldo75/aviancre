# AVIANCRE underwriting engine

Step 1 is the calculation engine only, with no UI changes. Code lives in `src/lib/underwriting/` and uses the types in `src/types/underwriting.ts`.

## Spec

### Engine
- Monthly lease-by-lease cash flows, rolled up to 10 annual periods (plus year 11 for the exit NOI).
- Rent escalations per lease (fixed %, fixed $/SF, steps).
- Lease rollover at expiration: blend renewal vs new tenant by renewal probability (Argus-style weighted average of downtime, free rent, TI, LC and rent). New rent = market rent grown to that year. A fixed renewal option is priced at the lower of the option rent and market rent at renewal (a tenant won't exercise an above-market option), with a warning when the option is above market. Vacant suites lease up after their expected lease-up months on new-tenant terms.
- Expense recoveries by lease type: NNN (pro-rata, admin fee if set), base year, expense stop, full-service gross (none).
- Waterfall: gross potential rent, absorption/turnover vacancy, free rent, recoveries, general vacancy, credit loss, EGI, operating expenses (incl. management fee), NOI, TI, leasing commissions, capital reserves, cash flow before debt, debt service, levered cash flow.
- General vacancy is a floor: only add the amount above the vacancy already modeled from rollover and lease-up. Value-add renovation downtime and held suites come on top of the floor (conventions 19 and 20).
- Purchase price default = year-1 NOI at the default assumptions / market cap rate (overridable), plus closing costs. The estimate is anchored to defaults: it changes only when the analyst edits the market cap rate or enters a price. Edits to anything else move the going-in cap and returns, not the price. The summary card names where each cap rate came from, after its value: the submarket benchmark behind the price (e.g. "7.45% EST · Downtown / Downcity multifamily"; "price at <benchmark> X%" once other edits move the going-in cap off it), "price at your X% market cap", or "from your price"; and for the exit cap, the benchmark plus the spread (e.g. "+ 25 bps"), or "your input".
- Sale at end of year 10 = year-11 NOI / exit cap, less selling costs. Year-11 NOI is normalized first: rollover vacancy and free rent are replaced by the general vacancy rate.
- Loan: LTV, fixed rate, amortization, interest-only years, loan fee.
- Multifamily: simple unit-type model (vacancy, rent growth, turnover cost per move-out, per-unit reserves). A unit rent roll runs unit by unit, month by month (convention 18), validated against an independent Excel model (Fernhill golden test).
- Value-add business plan (unit rent rolls only, off by default): units are renovated at their next roll, offline for the downtime, then re-lease at market + a premium. It is paid for from a reserve funded with equity at closing (convention 19), validated against an independent Excel model (Fernhill value-add golden test).
- Value-add business plan for office, retail and industrial (off by default): one renovation program with a budget, a completion date and the suites it covers. Leases on those suites that start after completion are at market + a premium; vacant suites can be held until then. Funded by the same kind of reserve (convention 20). Not yet checked against an independent Excel model.

### Default assumptions (`src/lib/underwriting/defaults.ts`, one set per asset type)
Office / Retail / Industrial:
- Renewal probability 65% / 70% / 70%
- Downtime 9 / 9 / 4 months
- New lease term 7 / 10 / 5 years; renewal term 5 years
- Free rent new/renewal 6/2, 3/1, 2/0 months
- TI new/renewal $60/$20, $30/$10, $5/$2 per SF
- Leasing commissions 6% new / 3% renewal of total lease value
- Market rent growth 1.5% / 2% / 3.5% per year
- Capital reserves $0.25 / $0.25 / $0.15 per SF per year

All: 5% general vacancy, 1% credit loss, 3% expense growth, 3% management fee of EGI.
Multifamily: 5% vacancy, 3% rent growth, $300 per unit per year reserves.
Loan: 60% LTV, 30-year amortization, 2 years interest-only, 1% fee ("consistent with Northmarq quotes, Oct 2026"), fixed rate by asset type = 10-year Treasury 4.96% (FRED DGS10, Oct 22, 2026) + CRED iQ spread (Mar 31, 2026, via Commercial Observer), rounded to 0.05%: multifamily 6.50% (154 bps), industrial 6.60% (162), retail 6.70% (176), office and mixed-use 7.15% (220). Source: `src/data/debtMarket.ts`.
Exit: 10-year hold, exit cap = market cap + 0.25%, 2% selling costs, 8% discount rate, 10% target levered IRR (for the max bid).

Defaults added during implementation (not in the original spec): closing costs 1.5%; new-lease escalation 3%/yr; multifamily turnover 50%/yr at $1,000 per move-out; initial capex $0.

Value-add plan (unit rent rolls only; `VALUE_ADD_DEFAULTS`): off. Its inputs are all EST:

- Units to renovate: 50% of units, rounded down (60 at Fernhill).
- Start: month 1.
- Max pace: 4 units/month.
- Cost: $12,500 per unit, a fixed budget ("Placeholder – replace with contractor bids").
- Rent premium: $175/unit/month in Year-1 dollars ("Placeholder – replace with renovated rent comps").
- Downtime: 1 month.

The count, start month and pace are "Placeholder – replace with the renovation business plan".

Value-add plan, office, retail and industrial (`REPOSITIONING_DEFAULTS`; convention 20): off. Its inputs are all EST. No survey or bid is behind them; they are starting points, sized so the full premium earns about 14–16% on cost at Dorrance (office), Atwells (retail) and Allens Ave (industrial). The budget is flat per SF, so it earns more where market rent is higher (20–27% at the pricier offices), another reason to replace it with bids:

| | Budget | Rent premium | Why |
|---|---|---|---|
| Office, mixed-use | $25/SF of included suites | 19% of market, to the nearest $0.25 ($4.00 at $21.25 downtown) | Lobby, common areas, systems and suite upgrades. Office tenants pay for building quality: $4.00 takes Dorrance to about the Capital Center benchmark ($25.00). |
| Retail | $15/SF | 10% of market, to the nearest $0.25 ($2.25 at $22) | Façade, signage, lighting and common areas only; retailers fit out their own stores (through TI). Rent follows location and sales more than finishes. |
| Industrial | $5/SF | 8% of market, to the nearest $0.05 ($0.75 at $9.50) | Lighting, dock doors, paint and an office refresh. Rent follows clear height, loading and location, which a renovation doesn't change. |

For every type: suites included = vacant suites and leases expiring in the first 24 months; start month 4 (design and permits first); duration 9 months, so completion is month 12; renewal share of premium 100% (renewals already go to market rent, and building-wide work raises market for the whole building); vacant suites held, leasing 6 months after completion or at their own lease-up month if later; no change to new-tenant TI or downtime.

**Market benchmarks** (`src/data/submarkets.ts`): each asset type's submarket rows are anchored to a Providence-Warwick metro figure while keeping the earlier submarket differences: cap rates shifted by a constant, rents and vacancy scaled by a ratio, so the simple average across submarkets is the metro figure before rounding (caps to 0.05%, rents to $0.25/SF or $5/unit, vacancy to 0.1%; `src/lib/benchmarkAnchor.ts`). Rounding leaves the averaged caps up to 2.5 bps off (office 10.08%, retail 7.83%, industrial 7.78%, multifamily 7.48%).

| | Cap rate | Market rent | Vacancy | 12-mo rent growth (context only) |
|---|---|---|---|---|
| Office | 10.1% (NAR/CoStar Q1 2026) | $25/SF gross (NAR/CoStar; C&W Q3 2026: $22.85) | 13.3% multi-tenant (C&W Office MarketBeat Q3 2026; CoStar all-inventory 6.9%) | 2.9% |
| Retail | 7.8% | kept at $16–32/SF (urban street retail); metro $20/SF includes suburban strip retail, so it is context only | 3.6% | 0.1% |
| Industrial | 7.8% | kept at $9–10/SF, cited as $7.50 (C&W Industrial MarketBeat Q4 2025, NNN asking) to $11 (CoStar) | 4.8% | 5.2% |
| Multifamily | 7.5% | $2,058/unit/mo | 4.5% | 2.7% |

NAR/CoStar is the NAR Commercial Real Estate Report Q1 2026, Providence-Warwick metro (CoStar data). Every figure stays EST (confidence medium) with its source, as-of date and method in the badge. Underwriting rent growth keeps the long-run defaults above; the 12-month trailing figures show in the Analyst view only. Retail rents are still placeholders (EST, confidence low). Operating expenses come in two forms per type (see *Property taxes* below): the earlier all-in placeholder (taxes included: office $10.50/SF, retail $7.00/SF, industrial $3.25/SF, apartments $6,800/unit), used when the property's taxes are unknown, and a before-tax figure used with the parcel's own taxes: office $7.25/SF (IREM Income/Expense Analysis, Office Buildings 2024: $10.33/SF national total less an estimated ~$3/SF tax share; confidence medium), apartments $5,800/unit (NAA 2025 Survey of Operating Income & Expenses: $8,213/unit same-store total less ~10% of rent for taxes and the management fee, which the model charges separately; confidence medium), retail $3.50/SF and industrial $1.50/SF (the earlier NNN pass-throughs with taxes backed out by estimate; no survey cited, confidence low). All are EST.

**Property taxes** (`src/lib/propertyTaxes.ts`). When a property's parcel taxes are known (`valuation.annualTaxes`), the default expenses are two recoverable lines, *Operating expenses (insurance, CAM; ex-tax)* (multifamily: *Operating expenses (ex-tax)*) = the before-tax benchmark × RSF or units, and *Property taxes* = the parcel's annual taxes; the quick financials, the T-12 check's benchmark and the citywide estimates use the same budget. The taxes are the 2025 tax roll's annual amount (PUB) or, without one, the assessed value × Providence's FY2026 rate for its class (EST, citing the RI Division of Municipal Finance's FY2026 rates by class: $29.20 per $1,000 commercial, industrial and mixed use; $26.00 apartments 6–10 units; $28.50 apartments 11+ units; assessment date 12/31/2024). Only imported deals placed on their parcel and the citywide snapshot have them. Samples (fictional assessed values) and unplaced deals keep the single all-in line, so their figures are unchanged. An assumption set made on the all-in line (every set saved before this, including the golden validation sets) still fits: on a property with taxes, its edited all-in amount goes on the before-tax line and *Property taxes* is set to $0, so its total and run are unchanged, with a notice; resetting *Property taxes* brings in the parcel's taxes. A set with no expense edit simply takes them. The Analyst view's trend card shows the metro's Q1 2025 and Q1 2026 rent, vacancy and cap rate from the same NAR report. Mixed-use uses the office benchmark, or retail where a submarket has no office row.

Every default is a `Sourced<number>` with a label saying what should replace it (e.g. "Industry rule of thumb – replace with market report"). That lets the UI show an EST badge on each one. Analyst overrides are tagged `fromImport(…, 'Analyst input')`.

### Outputs
Going-in cap, raw and normalized year-11 NOI, in-place vs market rent, unlevered and levered IRR, equity multiple, cash-on-cash by year, DSCR by year, minimum DSCR, debt yield, WALT, NPV, plus plain-language warnings (e.g. DSCR below 1.25x, more than 25% of space rolling in one year, in-place rents more than 10% above or below market, a fixed renewal option above market).

**Sensitivity** (`src/lib/underwriting/sensitivity.ts`, top of the Returns tab): two 5×5 grids, exit cap (±25/50 bps) × market rent growth (±1/2 points, floored at 0%) and purchase price (±5/10%) × exit cap, each showing levered IRR, unlevered IRR or levered equity multiple. Every cell is a full engine run on the current assumptions, analyst edits included, with only its two inputs changed; there is no interpolation. Below the grids, warnings flag (a) any rent-growth case below expense growth in which NOI falls year over year during the hold, and (b) a levered IRR range of more than 5 points across the rent-growth cases at the current exit cap. The center cell reuses the current run, so it equals the headline figures exactly. If rent growth is edited below 1%, columns the 0% floor makes identical are shown once, and a negative edited growth is never floored. Grids are cached per assumptions object and built only while the Returns tab is open.

**Max bid** (`src/lib/underwriting/maxBid.ts`): the purchase price at which the levered IRR equals the *Target levered IRR* assumption (default 10%, EST "Placeholder – replace with investor return target", editable in the Exit group). Each trial is a full engine run with only the price changed: the loan stays at LTV × price, and closing costs and the loan fee scale with price. Operating cash flows don't depend on price, so they are computed once per solve. The solver bisects on the NPV of the levered cash flows at the target rate, which is zero exactly where IRR = target. Unlike the IRR, that NPV is defined at every price, and it falls as price rises. The search runs from 25% to 400% of the current price and stops when the bracket is under $1. It reports the price, $/SF, implied going-in cap, % vs the current price, and the levered IRR at the bid. It reports no solution, with a plain reason, when debt is off, when the target isn't reached even at 25% of the price, or when it is still exceeded at 4×. Shown as "Max bid at 10% levered IRR" on the summary card (Pricing) and in the Returns tab's Returns card, and cached per assumptions object.

**Scenarios** (`src/lib/underwriting/scenarios.ts`): Downside and Upside are preset changes layered on the current assumptions (defaults plus analyst edits). There is no new engine math: each case is the Base assumptions object with a few values moved, run through the same engine and max bid solver. The purchase price is copied from Base, never re-estimated, so all three cases are priced the same. Base itself is the same object and the same run as everywhere else, so Base output is unchanged byte for byte.

| Lever | Downside | Upside | Applies to |
|---|---|---|---|
| Market rent (Year 1) | −5% of the value | 0 | all |
| Market rent growth | −1 pt | +1 pt | all |
| Renewal probability | −10 pts | 0 | commercial |
| Downtime (new tenant) | +3 months | 0 | commercial |
| Turnover rate | +10 pts | 0 | multifamily |
| General vacancy | +2 pts | −1 pt, not below 3% | all |
| Expense growth | 0 | 0 | all (a lever you can set) |
| Exit cap rate | +50 bps | −25 bps | all |
| Rent premium (value-add) | −25% of the value | 0 | value-add plan on |
| Renovation cost (value-add; the budget for commercial) | +15% of the value | 0 | value-add plan on |
| Renovation duration (value-add), which delays completion | +6 months | 0 | value-add plan on, commercial |

- **Rules.** Upside vacancy stops at 3%, and a Base already below 3% is left alone, never raised. Every result is held within the assumption's allowed range (renewal ≥ 0%, downtime ≤ 36 months, turnover ≤ 100%), and the override's note says when a limit applied. Rent growth is not floored at 0% (unlike the sensitivity grid), so an edited 0.5% becomes −0.5% in Downside. Debt terms don't move, so DSCR changes only through NOI. General vacancy is a floor on total vacancy, so +2 pts doesn't double-count the renewal and downtime levers: it adds vacancy in stable years and at the normalized exit. Downside is a typical committee downside (not a stress test) and has more levers than Upside.
- **Sources.** Each preset is EST ("Scenario preset – rule of thumb, replace with your own downside/upside view") until edited. Each moved assumption is EST with a note such as "Downside scenario: Base 7.70% +50 bps (preset)".
- **Editing.** Full underwriting > Assumptions > *Scenarios* has a Downside and an Upside input per lever. Edits are stored with the analyst's edits under keys like `scenarios.downside.exit.exitCapRate`, so they are saved, exported and imported with assumption sets and recorded in the memo marker. *Reset presets* clears only these; *Reset all to defaults* clears everything.
- **Comparison** (`scenarioComparison`): Year-1 NOI, Year-N NOI, exit value (gross sale value), unlevered and levered IRR, levered multiple, minimum DSCR and max bid, for each case. Each Downside and Upside value shows its change from Base ($ and %, bps for IRRs, ±x for multiples). It appears in the Investment view's *Scenarios* card and the analyst JSON, and every `npm run underwrite` prints it.
- **Viewing a scenario.** The switch in the Full underwriting header (Base | Downside | Upside), or a column header on the card, shows every tab for that case, with a line listing the moved assumptions. The Assumptions tab always shows and edits Base. `npm run underwrite -- <id> --scenario downside|upside` does the same on the command line and writes `…--downside.csv` / `.json` next to the Base files.
- **Tests.** `scenarios.test.ts`: Base identity, every lever on retail and multifamily, the vacancy floor, range limits, layering on edits, edited presets, the price held, the Base column equal to the Base run, and Downside < Base < Upside on the three golden samples.

### Checks
- Unit tests for each piece (escalations, rollover blending, recoveries, vacancy floor, loan amortization, IRR, sale) with hand-checkable numbers.
- `npm run underwrite -- <property-id>` prints the annual cash flow table and metrics, and writes them to `docs/underwriting-<property-id>.csv` for comparison against an Excel model.
- `npm run underwrite -- <property-id> --json` writes `docs/underwriting/<property-id>.json` instead of the CSV, for the AI analyst (`src/lib/underwriting/analystExport.ts`). It has:
  - `meta`: the AI label, as-of date and analysis start, and `assumptionSet` (name, the memo's header line, each change with its default, and the hidden marker line the memo copies)
  - `property`
  - `rentRoll`: occupancy, WALT, in-place vs market, the lease rows as the Rent roll tab shows them, expirations, the largest rollover year vs 25%, and above-market renewal options
  - `assumptions`: every editable assumption with its value, source label, EST flag and default, plus model settings
  - `cashFlows`: Year 0 to the normalized Year 11, in whole dollars
  - `returns`
  - `debt`: including negative leverage and the 1.25x DSCR and 9% debt yield floors
  - `warnings` and `notes`
  - `sensitivity`: both grids as levered IRR, with each grid's center, low and high cell, and the sensitivity `warnings`
  - `maxBid`

  Each figure is `{ value, display }`, with the display string the app shows. Spreads and differences the review needs are pre-computed: levered IRR vs target, exit vs going-in cap, Year-11 normalization, and going-in cap vs loan constant. The analyst quotes them and never calculates. The file carries a `generatedAt` timestamp and is regenerated on every run.
- **Validation sets.** Each golden test runs at the assumption set its Excel model was matched with, not at the app's defaults: `src/lib/underwriting/__fixtures__/<atwells|westminster|fernhill|industrial-check|commercial-va-check>-validation.assumptions.json`, in the assumption set file format, with every Base assumption pinned (the price at full precision; the old 6.50% rate and placeholder market figures, except the industrial set, which has the industrial defaults of Dec 19, 2026 and their 6.60% rate, and the commercial value-add set, whose inputs were made up for its check). So the defaults can follow the market while the Excel match stays true. The files load through `parseAssumptionSetFile`, so a set that stops fitting the property fails the test. The Fernhill value-add golden test runs at the Fernhill set with the plan's inputs pinned in the test; the commercial one has them in its set.
- **Golden test.** `src/lib/underwriting/atwells.golden.test.ts` runs Atwells Retail Row (base scenario, as of 2026-10-04, at its validation set) and compares it against the frozen fixture `src/lib/underwriting/__fixtures__/atwells-benchmark.csv`. It checks every cash-flow line in every year, including both Year-11 columns, within $1. It also checks purchase price, loan amount, equity, net sale proceeds and loan payoff within $1, both IRRs within 0.0001, minimum DSCR within 0.01, and WALT within 0.01 years. The same checks also run after edits, Reset and re-applying the validation set from the store. The fixture was independently validated against the Excel benchmark (`AVIANCRE_Atwells_Underwriting_Benchmark_v2.xlsx`, matched to the cent on Oct 8, 2026).
  - No script writes to the fixture. `npm run underwrite` writes to `docs/`, and that file can change freely.
  - **Update the fixture only on purpose,** when an assumption or modeling method changes. Re-check the new numbers against Excel first. Then regenerate with `npm run underwrite -- sample-atwells-retail-row --as-of 2026-10-04 --assumptions src/lib/underwriting/__fixtures__/atwells-validation.assumptions.json` and copy `docs/underwriting-sample-atwells-retail-row.csv` over the fixture in the same commit as the change. Never update it just to make a failing test pass.
  - Oct 8, 2026 (V4 step 3B): the `WALT (years)` line changed from 2.26 to 2.19 because WALT is now measured from the analysis start (Nov 1, 2026) instead of the Oct 4 analysis date. Only that line was edited; no cash flow, price, loan, sale or return figure changed, so the Excel match still holds.
- **Westminster golden test.** `src/lib/underwriting/westminster.golden.test.ts` runs the same checks on Westminster Office Tower (base scenario, as of 2026-10-04) against `src/lib/underwriting/__fixtures__/westminster-benchmark.csv`. This is the office case: base-year recoveries, vacant-suite lease-up and the 9-month downtime. The fixture was validated against the second Excel benchmark (matched to the cent on Oct 8, 2026). The same fixture rules apply; regenerate with `npm run underwrite -- sample-westminster-tower --as-of 2026-10-04 --assumptions src/lib/underwriting/__fixtures__/westminster-validation.assumptions.json`.
- **Fernhill golden test.** `src/lib/underwriting/fernhill.golden.test.ts` is the multifamily case: the unit rent roll model (convention 18) on Fernhill Commons (base scenario, as of 2026-10-04). It covers renewal-vs-turnover rolls, loss-to-lease burn-off, lease-up of vacant and pre-leased units, and the unit on notice. It runs the same checks against `src/lib/underwriting/__fixtures__/fernhill-benchmark.csv`, with multifamily line labels and no WALT. `__fixtures__/fernhill-benchmark.json` adds:
  - the monthly loan schedule totaled by year (interest, principal, payment, ending balance), checked to the cent
  - every return metric: price, cost, loan, equity, sale and payoff within $1; going-in cap, both IRRs, both multiples, cash-on-cash, debt yield, loan constant and DSCR by year at full precision

  The engine was validated against an independent Excel model built only from written inputs, rules and the rent roll, without the code (`docs/validation/Fernhill-Excel-Check.xlsx`, Oct 24, 2026). It matched all 185 annual values (largest difference $0.00005, from the CSV's 4-decimal rounding), all 1,140 monthly values (under $0.000001) and every return metric. The same fixture rules apply. Regenerate the CSV with `npm run underwrite -- sample-fernhill-commons --as-of 2026-10-04 --assumptions src/lib/underwriting/__fixtures__/fernhill-validation.assumptions.json`. Rebuild the JSON from the loan schedule and from the `returns` and `debt` sections of the `--json` export.

- **Fernhill value-add golden test.** `src/lib/underwriting/fernhill-value-add.golden.test.ts` is the value-add case (convention 19): Fernhill at its validation set with the plan on at N = 60, S = 1, P = 4, C = $12,500, R = $175, D = 1. The inputs are pinned in the test, so the plan's defaults can move. It runs the same checks against `src/lib/underwriting/__fixtures__/fernhill-value-add-benchmark.csv`, including the plan's rows (units renovated exactly; renovation downtime, capex, reserve draw and unspent reserve within $1). It also checks:
  - the plan's inputs as the fixture lists them, and the as-is purchase price
  - the plan totals: units renovated, reserve, spend, unspent reserve and the month the program finishes
  - every row of `__fixtures__/fernhill-value-add-schedule.csv`: unit, order, renovation and re-lease months and rolls passed over exactly; re-lease rent, renovation cost and move-out cost to the cent

  The plan was validated to the cent against an independent Excel model built only from convention 19, the multifamily rules it relies on and the written inputs, without the code (`docs/validation/Fernhill-ValueAdd-Excel-Check.xlsx`, Oct 25, 2026). It matched all 228 annual values (largest difference $0.00005, from the CSV's 4-decimal rounding), all 60 schedule rows (units, months, order, re-lease rents, move-out costs) and every return metric. The same fixture rules apply. Regenerate both files with `npm run underwrite -- sample-fernhill-commons --as-of 2026-10-04 --assumptions src/lib/underwriting/__fixtures__/fernhill-validation.assumptions.json --value-add` and copy `docs/underwriting-sample-fernhill-commons--value-add.csv` and `…--value-add--schedule.csv` over the fixtures. That command uses the plan's defaults; if they no longer equal the pinned inputs (the test's first check fails), enter the pinned inputs in a set first.

- **Industrial golden test.** `src/lib/underwriting/industrial-check.golden.test.ts` is the industrial case (base scenario, as of 2026-10-04): NNN and expense-stop leases. The property, Industrial Check Flex, is a fictional six-suite flex building made for this check and is not in the app; the test reads it from `__fixtures__/industrial-check-rent-roll.csv` with the rent roll import's parser. It covers expense stops above and below current expenses and their switch to NNN at rollover, all three escalation types, in-place free rent, vacant-suite lease-up, rolls from year 1 to year 11, and a lease that outlasts the model. It runs the same checks against `__fixtures__/industrial-check-benchmark.csv`, and the loan schedule and return metric checks Fernhill has, plus WALT at full precision, against `__fixtures__/industrial-check-benchmark.json`.

  The engine was validated against an independent Excel model built only from the written rules, inputs and rent roll, without the code (`docs/validation/Industrial-Check-Excel-Check.xlsx`, Dec 19, 2026). It matched all 206 annual values (largest difference $0.00005, from the CSV's 4-decimal rounding) and every return metric. The same fixture rules apply. Regenerate the CSV with `npm run import -- src/lib/underwriting/__fixtures__/industrial-check-rent-roll.csv`, then `npm run underwrite -- deal-industrial-check-flex --as-of 2026-10-04 --assumptions src/lib/underwriting/__fixtures__/industrial-check-validation.assumptions.json`, and copy `private-deals/deal-industrial-check-flex/underwriting.csv` over the fixture. Rebuild the JSON from the loan schedule and the run's metrics.

- **Commercial value-add golden test.** `src/lib/underwriting/commercial-value-add.golden.test.ts` is the commercial value-add case (convention 20, base scenario, as of 2026-10-04), with the plan off and on. The property, Commercial VA Check, is a fictional six-suite office building made for this check and is not in the app; the test reads it from `__fixtures__/commercial-va-check-rent-roll.csv`. Its validation set holds the plan's inputs, and the test turns the plan on. It covers:
  - a vacant suite held until completion + 6 months, with the premium on its asking rent
  - a lease that rolls before completion and takes the premium at its next roll, and one that rolls after it
  - a downtime change that stops at completion, and a TI change
  - a fixed renewal option above market as-is that caps the renovated renewal rent
  - a 50% renewal share, a suite left out of the plan, net and base-year leases, and work that finishes mid-year

  It runs the same checks against `__fixtures__/commercial-va-check-benchmark.csv` (plan off) and `commercial-va-check-value-add-benchmark.csv` (plan on, with the plan's rows). It also checks every row of `commercial-va-check-value-add-schedule.csv` to its 4 decimals and, from `commercial-va-check-benchmark.json`, the loan schedule, both cases' return metrics, the plan's outputs (convention 20h) and the levered IRR at 100%, 50% and 0% renewal share.

  The engine was validated against an independent Excel model built only from the written rules, inputs and rent roll, without the code (`docs/validation/Commercial-ValueAdd-Excel-Check.xlsx`, Dec 19, 2026). It matched all 466 annual values of the two cases (largest difference $0.00005, from the CSV's 4-decimal rounding), all 10 lease schedule rows, every return metric, the plan's outputs and the three renewal share cases. One schedule cell differs and is left out of the test: the renewal rent of suite 300's first lease ($27.06 here, $26.78 in the workbook), which has no weight because a vacant suite's first lease is all new tenant. Not covered by it, only by unit tests: work that outlasts the hold, vacant suites that aren't held, a total budget, a premium in % of market, and the Downside presets. The same fixture rules apply. Regenerate the CSVs with `npm run import -- src/lib/underwriting/__fixtures__/commercial-va-check-rent-roll.csv`, then `npm run underwrite -- deal-commercial-va-check --as-of 2026-10-04 --assumptions src/lib/underwriting/__fixtures__/commercial-va-check-validation.assumptions.json`, once as is and once with `--value-add`, and copy `underwriting.csv`, `underwriting--value-add.csv` and `underwriting--value-add--schedule.csv` from `private-deals/deal-commercial-va-check/` over the fixtures. Rebuild the JSON from the loan schedule, the two runs' metrics and the plan comparison.

So six independent Excel models back the engine: Atwells (retail, NNN), Westminster (office, base year), Fernhill (apartments), Fernhill with the value-add plan, Industrial Check Flex (industrial, NNN and expense stops), and Commercial VA Check (office, with the commercial value-add plan). All six golden tests share the checks in `src/lib/underwriting/goldenChecks.ts`.
- `npm run rent-roll -- <property-id> [--out path]` exports every lease and vacant-suite field the engine reads, including the renewal option rent and the base-year expense amount (default `docs/rent-roll-<property-id>.csv`; the Atwells export is `docs/atwells-rent-roll.csv`). A property block (asset type, building class, submarket, address) follows the rentable SF line: those set the market defaults. The rent roll import reads this format back.

**Value-add plan, apartments** (`src/lib/underwriting/valueAdd.ts`; the rules are convention 19). The commercial plan is below it.

- **Turning it on.** Full underwriting > Assumptions > *Value-add* has the on/off switch, which only unit rent rolls get. The plan's inputs appear while it is on.
- **Storage.** The switch is stored as `valueAdd.enabled: 1` and the inputs as `valueAdd.*`, so they are saved in assumption sets and recorded in the memo marker. Turning the plan off keeps its inputs. While it is off they change nothing: they aren't counted or listed as changes, and every output is byte-identical to a run without them.
- **Units input.** The "Units to renovate" box also takes a percent ("50%" of the units, rounded down).
- **Comparison.** With the plan on, the Returns tab's *Value-add plan* card compares As-is (the same assumptions with the plan off, at the same price) with Value-add:
  - Year-1 NOI
  - stabilized NOI (normalized Year 11)
  - when the program finishes
  - units renovated
  - reserve, total spend and unspent reserve
  - return on cost
  - exit value
  - value created
  - equity required
  - unlevered and levered IRR, levered multiple and minimum DSCR

  Next to it is the renovation pace by year.
- **Cash flow and sources & uses.** The cash flow gains the renovation lines, and sources & uses shows the reserve.
- **Command line.** `npm run underwrite -- <id> --value-add` turns the plan on, on top of any set. It prints the comparison and the pace, and adds `--value-add` to the file names (after any `--downside`/`--upside`, before `--t12`). The CSV run also writes `…--value-add--schedule.csv`, one row per renovation (unit, floor plan, status, renovation month, re-lease month, re-lease rent, cost, move-out cost, rolls passed over), so the schedule can be checked in Excel. The analyst JSON gains a `valueAdd` section only when the plan is on.
- **Tests.** `valueAdd.test.ts`:
  - a six-unit rent roll worked by hand (the example in convention 19)
  - the schedule rules
  - Fernhill with the plan off, with inert inputs: byte-identical CSV and JSON, and the golden checks
  - Fernhill with the plan on: price, reserve, value created, presets, and set round-trip

  The Fernhill value-add golden test (above) freezes the plan's full result, matched to an independent Excel model.

**Value-add plan, office, retail and industrial** (`src/lib/underwriting/repositioning.ts` and `repositioningComparison.ts`; the rules are convention 20).

- **Storage.** The switch is the same `valueAdd.enabled: 1`; the inputs are `repositioning.*`, with one 0/1 entry per suite (`repositioning.suites.s-350-550`), keyed by suite name so it survives a lease turning into a vacancy. Off, they are inert like the apartment plan's, and every output is byte-identical to a run without them.
- **Budget and premium basis.** `repositioning.budgetBasis` (0 = $/SF of included suites, 1 = a total) and `repositioning.premiumBasis` (0 = $/SF/yr, 1 = % of market) say how the amount was entered. Switching basis restates the amount, so it changes nothing by itself.
- **Comparison.** As-is vs Value-add at the same price: Year-1 and stabilized NOI, completion, suites in the plan, reserve, spend, unspent, TI & commissions, both returns on cost, exit value, value created, NPV, equity, IRRs, multiple and minimum DSCR. Under it are the renewal share cases (100%, 50%, 0%), each a full engine run.
- **Command line.** `npm run underwrite -- <id> --value-add` prints the comparison, the renewal share cases and the leases on the suites in the plan, and writes `…--value-add--schedule.csv`: one row per modeled lease on those suites (times E, B and end in months from the analysis start, renovated or not, months held, new-tenant, renewal and blended rents, free rent, TI and commissions per SF), so each can be checked in Excel.
- **Analyst JSON.** A `valueAdd` section with `program: 'commercial'`, including `renewalShareCases` with a `talkingPoint` sentence the memo quotes.
- **Tests.** `repositioning.test.ts`: the worked example in convention 20, each rule, the defaults by type, both bases, Downside and set round-trips, and Atwells and Westminster with the plan off and inert inputs (golden checks, byte-identical CSV and JSON). The commercial value-add golden test (above) freezes the plan's full result, matched to an independent Excel model.

## Rent roll import (real deals)

The app's **Import rent roll** button and `npm run import -- <file>` read the rent roll export format as CSV or Excel `.xlsx` (first sheet). Both use `parseRentRoll` (`src/lib/rentRollImport.ts`) on a grid from `readRentRollFile` (`src/lib/rentRollFile.ts`; SheetJS 0.20.3 for `.xlsx`, loaded only when needed). Importing the Atwells export reproduces the Atwells golden results exactly, from CSV and from `.xlsx` (`src/lib/rentRollImport.test.ts`).

- **Format.** Row 1 `<name>: rent roll` (a trailing `(fictional sample data)` marks it as sample data); a `Rentable SF <n>` row; the optional property block; a `Leases` section and a `Vacant suites` section, each a header row and then one row per lease or suite, ending at a blank row. Columns are matched by name in any order. Required lease columns are Tenant, Suite, SF, Start, End, Starting rent, Escalation type, Escalation value, Lease type and Recovery method; Admin fee, Free rent, Renewal option rent and Base-year expense amount are optional. Vacant suites need Suite and SF.
- **Values.** Dates as `YYYY-MM-DD`, `M/D/YYYY` or Excel date cells. Numbers may carry `$`, thousands commas, or a trailing `%` (`3%` = 0.03). Escalation types: `fixed % per year`, `fixed $/SF per year`, `steps` (`2027-01-01: $25.00; …`), `none`. Recovery: `net`, `none`, `base-year (YYYY)`, `expense-stop ($X/SF)`. Renewal option rent: a $/SF figure or `95% of market`, priced as the first option with a 5-year term (the export has no term column).
- **Validation.** Errors block the load and list the 1-based row number (as Excel shows it) and column: missing sections or required columns, invalid dates, End on or before Start, SF that is not positive, negative or non-numeric figures, unknown escalation, lease or recovery types, a base year without its year, a rate typed as a whole percent (`3` for 0.03), and a missing or unknown asset type, class or submarket. Warnings allow the load: leased + vacant SF different from rentable SF, a duplicate suite, a lease that ends before the analysis starts (its suite is treated as vacant space, see convention 8), an unused column, and no address. A picker choice or CLI flag replaces the file's asset type, class or submarket.
- **Sources.** Leases, rentable SF and asking rents are ACT (`imported`, "Imported rent roll (<file>)"). Market rent, OpEx, cap rate and every underwriting assumption stay EST, exactly as for a sample. Anything a rent roll doesn't have is EST "Not in rent roll – replace with …" (gross SF = rentable SF, 1 floor, zoning unknown) or omitted (year built, assessed value). The deal is placed at its submarket's center, marked approximate; nothing is geocoded on import.
- **Placing a deal on its building.** In the deal's panel, *Find <address> on the city map* searches the city parcel layer for the rent roll's address (only the address is sent) and places the deal when exactly one parcel has it; otherwise it lists the closest parcels. *Place on map* takes a parcel picked in the search or a building clicked on the map. The deal then sits at a point inside the parcel, drawn on the OpenStreetMap building there from the map's own tiles (else the parcel outline), and its panel shows the parcel's public record (tax roll by plat and lot, zoning, flood), looked up when the deal is opened. Placing also copies the parcel's zoning (the zoning map's district, else the one on the parcel record, with its ordinance height and coverage limits), flood zone, lot area and building area into the deal, so the Developer view shows its real limits, envelope and FAR the same as for a clicked parcel. *Reset to approximate location* puts it back at the submarket center, with the rent roll's "Unknown" zoning and sizes. Placing also looks up the parcel's tax-roll record by plat and lot and takes its annual taxes (PUB), or that record's assessed value × the FY2026 class rate (EST), or without a record the parcel layer's assessed value × rate. A condominium lot (several records) gets none, since one unit's bill isn't the building's. With taxes, the deal's expenses become the before-tax line plus *Property taxes* (see *Property taxes* above), so the expenses and the estimated price change; unsaved edits on the all-in line keep their total, with *Property taxes* at $0 and a notice. That is the only underwriting change: the engine reads the rent roll, market figures, rentable SF and submarket, none of which placement touches. The placement and the taxes are saved with the deal and stay through a re-import with the same address. A deal placed before taxes were added keeps the all-in line until it is placed again. Resetting the placement drops the taxes.
- **Unit rent rolls (apartments).** A file with a `Units` section is read as a multifamily unit rent roll (sample: `docs/samples/fernhill-commons-unit-rent-roll.csv`, invented numbers, Class B in Olneyville per its property block; its raw `.xlsx` has no property block, so importing that asks for both; regenerate with `npx vite-node scripts/make-sample-rent-roll.ts`). The same CSV is also the built-in sample `sample-fernhill-commons` (Fernhill Commons (Sample), 91 Hartford Ave): `src/data/sampleProperties.ts` reads it with the import's parser and labels its unit mix as sample estimates, so it runs the unit-level model on the live site with nothing imported, and `npm run underwrite -- sample-fernhill-commons --json` and `/underwriting-analyst sample-fernhill-commons` write to `docs/` like any sample. Row 1 `<name>: unit rent roll`; the property block (`Asset type` multifamily, optional since the format implies it; `Units`; `Rentable SF`; `Class`; `Submarket`; `Address`); then a `Units` title row over one row per apartment. Required columns: Unit, Floor plan, SF, Status (`Occupied`/`Vacant`), Market rent ($/mo), In-place rent ($/mo). Optional columns: Other income ($/mo), Move-in, Lease end, Balance owed ($), Pre-leased (any mark but `no`; an applicant name is not kept), Future lease rent ($/mo) (the signed next lease's rent on a pre-leased unit; without it the next lease is at market), Note (free text, e.g. what a converter inferred; ignored by the engine). Errors: blank unit or floor plan, SF or market rent missing or not positive, an unknown status, an occupied unit with no rent or zero rent, and unparseable dates or numbers. Warnings: a lease end before move-in (the lease end is used as given), an expired or blank lease end on an occupied unit (month-to-month, rolls to market in month 1), a positive balance owed (not modeled; negatives are credits), a duplicate unit, an in-place rent on a vacant unit (ignored), a future lease rent on a unit that isn't pre-leased (ignored), a `Units` count or SF total that differs from the table, and no address. Units are grouped by floor plan into the engine's unit mix: the count, average SF, market rent averaged over all units, and in-place rent averaged over occupied units, all ACT. Property market rent is the unit-weighted average market rent (ACT); OpEx and the cap rate come from the submarket's multifamily benchmark (EST). Each unit is kept on the deal, so the engine models it lease by lease (convention 18).
- **Where deals live.** In the app, in this browser's local storage (`aviancre.importedDeals.v1`) only, shown with an *Imported* chip and a *Remove imported deal* button; never sent anywhere (placing a deal on its building, on request, sends only its address and parcel: see above). On the command line, `private-deals/deal-<name>.json`. `npm run underwrite`, `npm run rent-roll` and `/underwriting-analyst` accept the `deal-*` id and write their output to `private-deals/<id>/`. Git ignores `private-deals/` except its README; `npm run check-private` (and `npm test`) fails if anything else there is tracked or staged.

## Converting other rent roll layouts

Real rent rolls usually arrive as property-management reports, not in our format. Import (the app's **Import rent roll**, and `npm run convert`) detects the layout first (`detectLayout`, `src/lib/rentRollConvert.ts`) and converts it to a **unit rent roll**, which then goes through the usual validation. Commercial rent rolls convert to our lease format instead (below). Other layouts go to `/convert-rent-roll`.

- **Yardi "Rent Roll with Lease Charges"** (`src/lib/rentRollYardi.ts`): title rows (property name, `As Of = M/D/YYYY`), a two-row header whose labels are joined ("Unit" + "Sq Ft" → "Unit Sq Ft"), one block per unit (the unit row, more rows with one charge each, a `Total` row), then "Future Residents/Applicants" and summary sections. In-place rent = the rent charge codes (`rent`, `rnt`…); every other code counts as other income (flagged; each can be set to Rent, Other income or Excluded). A `VACANT` resident is vacant at market. Any other resident without digits (MODEL, ADMIN, DOWN…) blocks until mapped to a status. A future resident marks the unit pre-leased; their rent charges (by the same code classification), if any, are the future lease rent (flagged); their balance and lease dates are not used. A unit on notice (Move Out set) stays occupied with lease end = move-out (flagged). Charges that don't add up to the block's Total are flagged. The file's totals come from "Summary Groups" (units, occupied, vacant + non-revenue, SF, market rent) and "Summary of Charges by Charge Code" (rent and other income, using the same code classification).
- **Plain tables** (`src/lib/rentRollGeneric.ts`): the header is the row in the first 30 (or two rows read together) whose cells name the most fields by synonym, at least 3 including Unit. Synonyms include Unit/Apt #/Apartment, Sq Ft/SF/Area/Size, Tenant/Resident/Name, Market/Mkt Rent/Asking Rent, Rent/Actual Rent/Contract Rent, Lease Exp/Expiration/End, Move In/Lease Start, Balance/Past Due, Floor Plan/Unit Type/Bed/Bath, Pre-leased/Applicant, Future Rent/New Lease Rent. Status comes from a Status column (occupied, current, notice, vacant, vacant-leased…; any other value blocks until mapped), else from the tenant column (blank or "vacant" = vacant, flagged). Rows without a unit (subtotals) are skipped and flagged; a row starting with "Total" ends the table and gives the file's totals for SF, market rent and rent.
- **Commercial rent rolls** (`src/lib/rentRollCommercial.ts`): one row per tenant. The header must name a tenant, SF, a lease date and rent, plus something only commercial leases have (a suite, $/SF rent, escalations, recoveries or a lease type); a Market Rent column means apartments, unless rents are per SF or leases escalate or recover. A header may take two rows, with captions above it and a model's month counters beside it.
  - **Workbooks.** The first sheet is read if it is a rent roll, else one named like a rent roll, else any that reads as one. The import says which, and you can pick another (`--sheet`).
  - **Month numbers.** Starts and ends like 1 and 60 are months of an analysis, not dates: the import asks what month 1 is (`--month-one 2026-01`). A start in month 1 is flagged, since the real commencement, which sets the escalation anniversaries, is usually earlier.
  - **Rent** may be $/SF or $ per year or month; a column that doesn't say blocks until you choose. A second annual-rent column checks the first. Rents are converted to $/SF per year at full precision.
  - **Starting or current rent.** The engine escalates from each lease's starting rent, but most rent rolls print what tenants pay now. Unless the header says which, this blocks whenever a lease has passed an anniversary with a fixed escalation. *Current* works the starting rent back from the as-of date (today, flagged, if the file gives none): ÷ (1 + g)^anniversaries, or − $/SF × anniversaries.
  - **Terms the file leaves out** (escalation, lease type, recovery, dates, MTM ends) block until entered, per lease or for every blank at once. A fill never replaces what the file says. Entered terms are flagged, shown in blue on the mapping screen and listed in row 2 of the clean CSV. CPI and other escalations the engine doesn't model count as missing. "Gross" alone is ambiguous and is asked.
  - **Inferred, flagged:** NNN with a blank recovery cell = net; a month-only date = its first day (start) or last day (end); a row with no tenant and no dates = vacant; a row with only an SF that is the sum of the suites = the totals; a vacant row with a start = its lease-up (the term assumed for that lease isn't carried over); a date and a rent under a lease = its next rent step.
  - **Totals:** leased, vacant and rentable SF and annual rent (as printed) against the totals rows; a rent total that only matches with the vacant suites' asking rent is labeled so. Columns the converter doesn't use, and escalations in a month other than the start's, are flagged. There are no presets for commercial layouts yet.
- **Floor plans** are one per (SF, market rent) pair, named `<SF> SF` (`<SF> SF · $<market>` when two pairs share an SF), or after the file's unit type when a plan has exactly one (plain tables only). The file's unit type codes go in the Note column. Plans can be renamed on the mapping screen; plans given the same name are merged.
- **Never guessed silently.** Blockers: a required field with no column (Unit, SF, market rent, in-place rent or the Yardi charge columns, and a status source), an unclassified status value or marker, no rent charge code, an occupied unit with no rent, units with no SF or market rent, a future resident for an unknown unit, no property name. Flags: everything inferred (charge code classification, status from the tenant column, notice lease ends, floor plan grouping, rentable SF as the units' total, skipped rows, an as-of date more than a year old).
- **Totals check.** Units, occupied, vacant, pre-leased, rentable SF, market rent (all, occupied, vacant), in-place rent, rent + vacant market and other income, converted vs the file's own figure: match, mismatch, or not in file. A mismatch needs an explicit "load anyway" in the app, or `--allow-mismatch` on the command line.
- **Mapping screen** (`src/components/panel/RentRollMapping.tsx`): the detected format, the column mapping (every dropdown can be changed, each marked detected / header synonym / preset / you), charge codes, status values, floor plan names, the totals check, flags and blockers, a 20-row preview with inferred cells highlighted, and *Download clean CSV*.
- **Presets.** *Save preset* keeps the confirmed mapping (column labels, charge codes, status values, and the floor plan names you gave, by SF + market rent; no deal data) in local storage (`aviancre.rentRollPresets.v1`). A file with the same header converts with it automatically. A saved floor plan name also follows a plan whose market rent changed, if it is the only plan at that SF in both files; a name typed on the mapping screen wins. *Download presets file* saves them for the command line as `private-deals/rent-roll-presets.json`.
- **Command line.** `npm run convert -- <file> [--name "…"] [--allow-mismatch]` prints the same mapping, totals check and flags, and writes `<file>-unit-rent-roll.csv` next to the file if it is in `private-deals/`, else in `private-deals/`. Nothing is written while anything blocks. `--dump` prints the file's cells with row numbers. `npm run import -- <file> --check` validates without saving and prints the unit and monthly rent totals.
- **`/convert-rent-roll <file>`** (Claude Code skill, `.claude/skills/convert-rent-roll/SKILL.md`) runs the converter first. For a layout it can't handle, it reads the dump, writes the clean CSV by the same rules (copying values only, leaving anything missing blank), runs the import check and reports totals against the file.
- **Tests.** `src/lib/rentRollConvert.test.ts` (small Yardi and plain-table grids). `scripts/convertSamples.test.ts` converts `docs/samples/fernhill-commons-raw.xlsx` and requires the exact deal that `docs/samples/fernhill-commons-unit-rent-roll.csv` imports to. `scripts/privateConversions.test.ts` runs the same checks on each `private-deals/*/expected-conversion.json` (`{ raw, clean, totals }`, expected numbers kept there, not in the repo), and is skipped when there are none.

## Offering-memorandum PDFs

*Import rent roll*, *Load T-12*, `npm run convert` and `npm run underwrite --t12` read the chosen pages of a PDF. The PDF becomes the same grid of cells a CSV gives, and everything after that (mapping, totals checks, validation) is the same code. The app reads it in the browser with pdf.js, loaded only when a PDF is opened, with its worker, fonts and character maps served from this site: nothing is uploaded.

- **Pages** (`src/lib/pdf/suggest.ts`). Each page is scored on its words, its share of numbers and how many rows repeat one shape, separately for rent rolls and T-12s; the best run of pages is preselected, and you can change it. Comparables, unit mixes and pro formas (columns headed Year 1, Year 2…) are not suggested. Pages with a picture and almost no text are marked scanned; there is no OCR. A statement with a column labeled T-12 but no monthly columns is suggested when no page is monthly; one with neither is named as such and refused.
- **Text** (`read.ts`, `glyphs.ts`, `lines.ts`). Text with positions, cut into cells where the characters are half a character height or more apart (from the page's drawing operators, since pdf.js's own runs hide gaps that small). Type 3 fonts drawn far larger than their stated size (some exported PDFs) are measured from their characters. Sideways text is left out, with a note.
- **Table** (`table.ts`). Columns are the stretches between gaps that no row's text crosses, found over all chosen pages with the same header; a page shifted sideways is lined up by its header. Header lines are joined, and a heading over several columns goes into each. Repeated headers, running headers and footers, page headings that count up with the pages (“Rent Roll | 3”), page numbers, lines of words well below the last amounts and text outside the table are left out and listed. A text-only line set tighter than the row spacing is joined to the row it is closest to. `(1,234)` becomes `-1,234`; a dash is blank in a rent roll.
- **Wrong page.** A page with no header row the readers know (a unit mix, a summary) is refused before any unclear row on it has to be settled, in the app and on the command line.
- **Never guessed silently.** A row is flagged when text runs across columns, fits none, may be two cells read as one, sits in a column with no heading, is a date among amounts (or the reverse), is on a page whose columns don't line up, or is a text line that could be a heading or the end of either neighbor. Each flagged row must be corrected, kept, joined above or below, or left out before the table can be used. On the command line flagged rows stop the run; `--accept-flagged` takes them as read.
- **Command line.** Without pages, it lists the likely ones and stops: `npm run convert -- om.pdf --pages 12-14`, `npm run underwrite -- <id> --t12 om.pdf --t12-pages 15-16` (plus `--t12-end 2025-09` for annual totals). `--dump` prints the rebuilt table with pages, lines and flags. Commercial blanks: `--escalation 3%`, `--lease-type NNN`, `--recovery net`, `--rent-unit annual`, `--rent-basis current`, and `--as-of 2026-09-30` when the file gives no date (current rents are otherwise taken as of today; the app has a *Rent roll date* box). A notes column is read as escalations only when every note in it is an annual increase, and rents as current when a column dating them says “Current” on every lease. If such a file has no date and shows a lease that has since ended, the date must be entered. A $/SF rounded to the cent is replaced by annual rent ÷ SF when the two agree.
- **Not read:** scans, rotated tables, a T-12 split over side-by-side pages, rent-step schedules on separate pages, asking prices and pro formas. A page with two different tables may need the second one's rows left out.
- **Tests.** `scripts/make-sample-om-pdfs.ts` writes the fictional `docs/samples/*.pdf` from the public samples (repeated and two-level headers, wrapped cells, `$` set apart, negatives, totals, footers, narrative pages), and three with invented figures for layouts found in real memoranda (`harbor-point-om.pdf`, `harbor-point-type3.pdf`, `quarry-lane-om.pdf`). `scripts/pdfSamples.test.ts` requires the first ones to give exactly the deal, T-12 and underwriting their CSVs give, and covers the Harbor Point and Quarry Lane layouts; `src/lib/pdf/table.test.ts` covers the flags.

## T-12 operating statements

A trailing-12-month operating statement replaces the estimated Year-1 operating expenses and other income with actuals. Load one from the **Investment view** (*T-12 operating statement* card > *Load T-12*) for any property, sample or imported deal, or pass `--t12 <file>` to `npm run underwrite`. Revenue still comes from the rent roll.

- **Reading** (`src/lib/t12Read.ts`). CSV, `.xlsx` or the pages of a PDF (see above), one row per line item, 12 monthly columns and an optional Total. The month header is the first row in the first 40 with 12 consecutive month cells (`Oct 2025`, `Oct-25`, `10/2025`, `2025-10`, Excel dates; `Jan` alone takes the year from a `Period = Oct 2025-Sep 2026` title, else the analyst enters the first month). The line item column is a header named Description / Account Name / Line item…, else the text column left of the months; a column of codes like `5000-0000` is the account code. The layout is labeled Yardi 12 Month Statement, AppFolio Twelve-Month Income Statement, or a plain table. Amounts may use `$`, commas, `(1,234)` or `-1,234` for negatives and `-` for zero.
- **Annual totals only.** Without monthly columns, the only figures read are those in a column labeled T-12, T12M, TTM or trailing 12 months, alone or with its period (`T-12 Oct '25`). Calendar years, partial years, pro formas, budgets and anything that qualifies the label (`T-12 Adjusted`, `T-12 Annualized`, a range that isn't 12 months) are never read. A table with income and expenses side by side is read as two, each with its own T-12 column; two T-12 columns over the same lines have to be chosen between. The last month must be confirmed, in the app or with `--t12-end YYYY-MM`; the label's month is only a suggestion, and a month that hasn't ended is refused. The totals check can't be waived here, since there are no months to check the lines against: the file must state NOI, or both total income and total operating expenses, and every total it states must match. Each line keeps one annual amount, never spread over months, and the statement is marked "annual totals, no monthly detail" on the T-12 card, in the source of each figure, in the analyst export and on the command line. The growth to Year 1 needs only the period, so the underwriting is the same as from a monthly statement with the same totals.
- **Sections and categories.** Headings without amounts open a section (income, expenses, or below NOI for capital/replacement/debt headings, and everything after the NOI line). Rows starting with Total, NOI, net income and cash flow rows, and Gross Revenue or Gross Income below the lines it adds up, are subtotals: shown, never counted. The last income total above the expenses is the file's total income, so effective gross revenue, after a general vacancy line, wins over gross revenue. With no headings, the totals show where income ends and expenses begin. Each line gets a category from its label, then its heading, then its section: rental income (incl. loss to lease), vacancy/concessions/bad debt, other income, expense recoveries (commercial: reimbursement/CAM/escalation income; for multifamily a utility reimbursement is other income), property taxes, insurance, utilities, repairs & maintenance, payroll, management fee, admin & marketing, other opex, capex / non-recurring, or not used (interest, depreciation, distributions below NOI). Every category can be changed on the mapping screen; for commercial each line has a recoverable box (default on for taxes, insurance, utilities and repairs & maintenance).
- **Make-ready.** Lines that look like make-ready or turnover are mapped to capex / non-recurring by default, with a flag: the model already charges turnover cost per move-out below NOI, and counting both would double them.
- **Signs.** Stored as income positive, deductions negative, expenses positive. Vacancy lines that are positive in the file are turned into deductions, and negative expenses into costs, each with a flag.
- **Totals check.** Total income, total operating expenses and NOI from the lines (as read, before the remapping moves anything below NOI) against the file's own rows: match, mismatch, or not in file; a mismatch needs an explicit "load anyway". Rows whose months don't add up to their Total column are flagged. Blockers: no month header or T-12 column, no line item column, no year, no expense lines.
- **Underwriting use** (`src/lib/t12.ts`, `defaults.ts`). Year-1 expense lines = the T-12 actual per operating category (taxes, insurance, utilities, R&M, payroll, admin & marketing, other opex), grown to Year 1 at expense growth: × (1 + g)^(months from the T-12's first month to the analysis start ÷ 12), midpoint to midpoint. For commercial a category with both recoverable and non-recoverable lines becomes two lines. The management fee stays the model's % of EGI (the T-12 fee is shown for comparison). Capex / non-recurring lines are left out and listed below NOI. Year-1 other income = the T-12's other income, grown the same way at market rent growth (`operating.otherIncomeYear1`): it replaces the rent roll's figure for multifamily and adds other income for commercial (none otherwise). These values are ACT, with the actual and the growth in the badge's notes. An edit to expense growth or rent growth re-grows them; a line the analyst entered stays as entered. Without a T-12 nothing changes (the golden tests prove it).
- **Price.** The estimated price follows default Year-1 NOI, so loading a T-12 moves it; the price's notes, the engine notes and the T-12 card say from what to what.
- **Checks** (`src/lib/underwriting/t12Check.ts`, the *T-12 check* card). At Base and the current edits: T-12 NOI vs underwritten Year-1 NOI line by line (rental income vs GPR less loss to lease and free rent; vacancy vs lease-up/rollover + general vacancy + credit loss; recoveries; other income; each expense category; the management fee), each with the NOI effect and why; the file's own NOI and what the remapping moved below NOI; other income from the T-12 next to the rent roll's; T-12 property taxes vs the city tax roll's annual taxes (PUB) once an imported deal is placed and its record has loaded; the expense ratio and opex per unit (or SF, before the management fee) vs the benchmark, labeled as an estimate; the below-NOI items next to the model's turnover cost/TI and reserves; and Year-1 NOI, price, going-in cap and levered IRR without vs with the T-12 (plus the levered IRR at the price without it, when the price is an estimate). Flags: NOI more than 10% off the T-12, taxes more than 10% off the tax roll, opex more than 20% off the benchmark, a T-12 management fee above the model's.
- **Where T-12s live.** In the app, in this browser's local storage (`aviancre.t12.v1`), by property id, apart from the deal (the deal's own entry never holds it); a re-imported rent roll keeps it, and removing the deal removes it. *Download mapped T-12* saves the mapping for the command line as `private-deals/<id>/t12.json`, which `npm run underwrite` applies automatically. On the command line `--t12` takes that `.json` or a CSV/`.xlsx` (mapped automatically; a totals mismatch stops it). A T-12 from anywhere but `docs/samples/` is treated as real: the output goes to `private-deals/<id>/` even for a sample property. Output files get a `--t12` suffix. Real T-12s are never committed, copied into `docs/` or bundled.
- **Sample.** `docs/samples/fernhill-commons-t12.csv`: a fictional Yardi-style statement for Fernhill Commons (Oct 2025 – Sep 2026), not applied to the built-in sample unless loaded. It matches its own totals, maps make-ready below NOI, and carries a 4% management fee to show the flag.
- **Tests.** `src/lib/t12Read.test.ts` (the sample, AppFolio and plain-table grids, signs, mismatches, overrides), `src/lib/t12.test.ts` (totals, growth, lines, file), `src/lib/underwriting/t12.test.ts` (the engine's other income, defaults, edits, sets, the check, the export) and the store tests.

## Assumption sets

Full underwriting > Assumptions saves the current edits as a named set per property (`src/lib/underwriting/assumptionSets.ts`, *Assumption set* bar in `AssumptionSetBar.tsx`).
- **Switch, save, delete.** The dropdown lists *Defaults* (always there, can't be deleted) and the saved sets; choosing one applies its edits. *Save as…* stores the current edits under a name (saving under an existing name replaces it, after a confirm). Editing after choosing a set marks it "Edited since saved"; switching away asks before discarding unsaved changes. *Delete set* keeps the current values applied. *Reset all to defaults* switches to Defaults.
- **Stored** in this browser's local storage (`aviancre.assumptionSets.v1`), by property id; never uploaded. An imported deal's sets stay through a re-import and are removed with the deal.
- **Files.** *Export* downloads the saved set as `<property id>--<set name>.assumptions.json`: `format`, `version`, `propertyId`, `name`, `savedAt` and `changes` (only the changed assumptions, keyed by path, in engine units: decimals for rates; edited scenario presets as `scenarios.<downside|upside>.<path>`). *Import…* checks the file is for this property and that every change is a known, in-range assumption, lists every problem, and loads nothing on error. Keep a deal's set files in `private-deals/<id>/`.
- **Expense lines.** Expense edits are keyed by line position (`operating.expenses.0.annualAmount`), and a T-12 replaces the single benchmark line with one line per category. So a set saved while a T-12 is loaded records its lines (`expenseLines`); a set without them was made on the single benchmark line (the fixtures keep that form). Applying or importing a set made on other lines than the property has now drops its expense edits (Base and presets) and says so; loading or removing a T-12 does the same to the current edits. The rest of the set applies as usual.
- **Command line.** `npm run underwrite -- <id> --assumptions <file>` validates the file the same way and runs through the same `assumptionsFor` as the app, so the figures match the app exactly. `--price` adds one more change on top (the set is then named "<set> + --price"). The console and the JSON name the set: "Assumption set: My case, 3 changes from defaults".
- **Tests.** Saving and re-applying a set reproduces the run exactly, Defaults reproduces the default run, the validation set passes the Atwells golden checks (`atwells.golden.test.ts`), and export → import round-trips with identical results (`assumptionSets.test.ts`).

## AI underwriting analyst

`/underwriting-analyst <property-id> [--assumptions <file>] [--scenario downside|upside] [--t12 <file>] [--value-add]` (`.claude/skills/underwriting-analyst/SKILL.md`) has Claude Code act as the analyst, at Defaults or at an exported assumption set (Base unless a scenario is given). The engine does all of the math; the AI only interprets it.
1. Run `npm test`, and stop if anything fails: no memo on a broken engine.
2. Run `npm run underwrite -- <id> [--assumptions <file>] --json`, then read the JSON and this document.
3. Report a 13-item review checklist as OK or FLAG: in-place vs market, above-market options, rollover concentration, WALT, Year-11 normalization, going-in vs exit cap, negative leverage, DSCR vs 1.25x, debt yield vs 9%, IRR vs target, sensitivity range, EST placeholders, and the Downside case (from the JSON's `scenarios` comparison, which the memo also quotes). With a T-12 loaded (`--t12`, or `private-deals/<id>/t12.json`), a 14th item checks the JSON's `t12` section and the memo adds an *Operating history (T-12)* section. With the value-add plan on (`--value-add`, or a set that turns it on), a 15th item checks the JSON's `valueAdd` section and the memo adds a *Value-add plan* section.
4. Write an investment committee memo to `docs/memos/<id>.md` (for an imported `deal-*` id, `private-deals/<id>/memo.md`, which the app never bundles). Under the "As of" line the memo states its set ("Assumption set: My case, 3 changes from defaults") and carries the JSON's marker line, `<!-- aviancre-assumption-set: {...} -->`, which records the exact changes. The Underwriting assumptions section lists each change with its default.

Every number in the memo is quoted from the JSON's display strings, and the memo is labeled "AI-generated analysis of sample data. All figures from the AVIANCRE engine." (an imported deal not marked as sample data drops "of sample data"). The skill only runs when invoked by name.

**Analyst memo tab** (V4 step 5B): Full underwriting shows `docs/memos/<property-id>.md` in an *Analyst memo* tab (`src/components/underwriting/AnalystMemoTab.tsx`).
- Memos are bundled with `import.meta.glob` (`src/services/analystMemos.ts`). Each memo is its own lazy chunk, fetched when the tab opens. A new or regenerated memo needs a rebuild in production; the dev server picks it up live.
- The header shows an *AI analyst* chip, "Written by Claude Code from AVIANCRE engine outputs, <date>" (the date from the memo's "As of" line) and "All figures from the engine at assumption set <name> (<n> changes from defaults)", read from the memo's marker (a memo without one was written at Defaults; the marker line is never shown). Because the header says this, the tab hides the memo's own first line when it is an italic disclaimer (`withoutDisclaimer`). The file in `docs/memos/` keeps it.
- A banner warns only when the assumptions applied now differ from the memo's set (compared change by change, not by name), naming both. A property without a memo shows the command that writes one.
- Markdown is rendered by a small built-in parser (`src/lib/markdown.ts`): headings, paragraphs, bullet and numbered lists, tables, rules, and bold, italic and code. There is no raw HTML. Wide tables scroll horizontally.

## Citywide screening estimates

**A screening estimate, not an appraisal.** The *Citywide estimates* map layer prices every commercial parcel in Providence from public data and the market benchmarks, then compares the result with the city's 2025 assessed value. It answers "where should an analyst look first?". It never reads a property's own rents, leases or expenses (apart from its property taxes on the tax roll), and it doesn't touch the underwriting engine. Code: `src/lib/citywide/`. Coverage of the current snapshot: [citywide-coverage.md](citywide-coverage.md).

**Snapshot.** `npm run citywide:refresh` (`scripts/citywide-refresh.ts`) pulls the inputs and writes `public/data/citywide/parcels.json` (one record per lot, plus sources and the coverage report) and `outlines.json` (parcel outlines simplified to about 0.5 m). It also writes `docs/citywide-coverage.md`. The app fetches `parcels.json` only when the layer is first turned on, and `outlines.json` only when the map is then zoomed in past 14.5. It computes the estimates in the browser, so a benchmark change needs no new pull. `npm run citywide:refresh -- --taxes-only` pulls only the tax roll and adds each lot's annual taxes to the committed snapshot without changing anything else in it (`outlines.json` is left alone). The snapshot then records the date as `taxesAddedAt`, and the coverage is recomputed. The 2026-10-25 snapshot got its taxes this way on 2026-11-29.
- **Which lots.** Every 2025 tax-roll record whose class is commercial under the RI class 2 rule (`isCommercial` in `src/lib/landUse.ts`), grouped by plat and lot. A condo lot becomes one record: assessed values and annual taxes are summed over its commercial records, and building area over the matching city units (by unit number, else by the city layer's commercial use code).
- **City parcel layer** (`Parcel_Zoning_FL` layer 0, queried by PIN = plat × 10,000 + lot): gross building area, land area, year built, floors, unit count and outline. A lot with no city row keeps its tax-roll point and has no building area.
- **Submarket.** The city's official neighborhoods (`Providence_Neighborhoods_(Polygon_Layer)`, same ArcGIS org) map to submarkets: Federal Hill, Fox Point, College Hill, Olneyville and Valley one to one; Lower South Providence → Port of Providence / Allens Ave. The Downtown neighborhood holds Downtown, Capital Center and the Jewelry District, so a parcel there takes the nearest of those three centers. Every other neighborhood uses the metro figures (`METRO_BENCHMARKS` in `src/data/submarkets.ts`: the same metro anchors as the submarket rows, with the NAR/CoStar Q1 2026 asking rent for retail and industrial, whose submarket rents aren't anchored). So does a submarket with no benchmark for the type, e.g. office in Federal Hill. The method is written on every estimate.
- **OpenStreetMap.** One Overpass query (refresh script only; the app never calls it) counts the offices (`office=*`, `building=office`) and the shops, restaurants, cafés, bars and banks (`shop=*`, storefront `amenity`, `building=retail/supermarket/kiosk`) inside each parcel.

**Estimate** (`estimateParcel` in `src/lib/citywide/estimate.ts`):
- **Type** from the tax-roll land use. Industrial (7) and apartments (03-*) map directly. Commercial (5, 6, 24) is office or retail when one side has at least ⅔ of the parcel's OpenStreetMap features; otherwise it is priced both ways, and the estimate is the average with the two as its range, at low confidence. Mixed use (04-*) is split by units: the units at the multifamily benchmark, and the rest of the building (gross area − units × 1,000 SF) priced like commercial space. With no space left over it is apartments only.
- **Units.** The city's unit count when it fits the tax-roll class's band (6–10, 11+, up to 5). Otherwise, gross building area ÷ 1,000 SF, kept within the band and marked EST. The city record sometimes says 1 unit on an 11+ apartment building.
- **Rentable area** = gross building area × an efficiency factor (`RENTABLE_EFFICIENCY`, EST, shown in the parcel card's NOI build): office 85%, retail 90%, industrial 95%, office/retail blend 87.5% (both options), and 90% for the commercial part of a mixed-use building, whatever its type. Apartments are priced by unit and take none.
- **NOI**, by `yearOneNOI`'s rules (`src/lib/quickFinancials.ts`): potential income at the class B benchmark rent (no class on public records) on the rentable area, or units × monthly rent × 12. Less vacancy at the benchmark rate. Less landlord expenses at the benchmark opex: office is quoted full-service, so the landlord pays all of it; retail and industrial are NNN, so only the vacant share; apartments pay per unit. The opex is the before-tax benchmark plus the lot's annual taxes from the tax roll spread over the space, or the all-in benchmark when the snapshot has no taxes for the lot. A mixed-use lot's taxes are split between the apartments and the commercial space by their share of gross building area. Benchmark income that doesn't cover a heavily taxed lot's expenses leaves it skipped (*no income*). Less the 3% management fee. **Value** = NOI ÷ benchmark cap rate. Every figure is EST and the parcel card shows each input with its source.
- **Confidence** is the lowest of the benchmark inputs, and low whenever the type, the units or the space split is a guess, or the metro figures were used.
- **Skipped, with the reason shown:** vacant land (14), utilities (10), no building area on the city record, and NOI ≤ 0.

**Vs peers.** Each parcel's estimate ÷ assessed is divided by the median of that ratio for its property type (office, retail, office/retail blend, industrial, apartments, mixed use), over the parcels in the snapshot with both (`src/lib/citywide/peers.ts`). 1.0× is the typical parcel of its type. The estimate runs systematically away from the assessment by type: benchmark rents describe CoStar-tracked class B space, and a whole type can be assessed above or below its income value. So the map colors and the list's default sort (highest first) use vs peers. The card and the list still show the absolute ratio. The medians are recomputed in the app from the loaded snapshot; `docs/citywide-coverage.md` lists them at the refresh.

**Bands** (vs peers, each including its lower edge): under 0.75× well below peers, 0.75–0.90× below, 0.90–1.10× in line, 1.10–1.33× above, 1.33× or more well above. On the map, red is below peers and blue is above.

**Reading it.** Well above peers means the benchmark income supports far more value than the assessment, compared with similar properties. That can point to upside, a stale assessment, or bad public data (building area, units). Well below peers can point to an over-assessment, a tax appeal, or a building the benchmark overrates. Open the card to check the inputs, then underwrite. In the first snapshot the absolute medians ran from 0.60× (office) to 2.22× (industrial); with the lots' own taxes, from 0.51× to 2.23×.

**Map and list.** The layer draws a dot per parcel below zoom 15 and the parcel outline from zoom 15 (a dot stays where no outline loaded). Skipped buildings are drawn as hollow dots, and vacant land and utilities are not drawn. Clicking a parcel opens its public record with the *Screening estimate* card under the tax roll. *Open screening list* shows every lot, sorted by vs peers (highest first) and sortable by address, type, submarket, building SF, estimate, assessed, estimate ÷ assessed and vs peers. It filters by type, submarket (or metro), building SF, band and estimated/skipped, and parcels outside the filters fade on the map. Clicking a row flies to the parcel and opens its record.

## Your own sale comps

The Analyst view's *Sale comps* card shows the city's recorded sales ([comps-coverage.md](comps-coverage.md)) and the comps you add with *Add a comp* or *Import CSV*. They are for reference: no comp or cap rate feeds the underwriting engine, a benchmark or the citywide estimates. Code: `src/lib/comps/userComps.ts` (rules, CSV) and `matching.ts` (duplicates, what counts).

**Where they live.** This browser's local storage only (`aviancre.userComps.v1`), like imported deals: never in the URL, never uploaded. Clearing the site's data deletes them, so *My comps* exports a CSV that imports again unchanged. No submarket is shown, because finding one would mean sending the address to the city. There is no field for a buyer or seller; extra CSV columns are named as ignored and never saved.

**Fields.** Closed sales only, never an asking price: the form, the import screen and the template's price column say so, but the app can't tell one from the other. The form and the CSV go through the same checks. In a CSV each error names its row and column, and nothing is added until every row passes. Template with made-up rows: [samples/sale-comps-template.csv](samples/sale-comps-template.csv), also *Download the template* in the app. Its rows use example.com links, which are refused, so they can't be imported by mistake.

- **Address** (street only) and **City** (blank = Providence).
- **Type**: multifamily, mixed use, industrial, retail or office.
- **Sale date**, not in the future; **Price**, at least $10,000, as for the city's sales.
- **Building SF** with its **SF basis**, gross or rentable. Apartments can have **Units** instead, or both.
- **Source name**, **Source link** (http or https; the app checks its form but never opens it) and **Looked up**, the day you read it, on or after the sale date.
- **Cap rate**, optional: as published, 6.5 or 6.5%, from 2% to 20%, with its **Cap rate basis** (in-place, pro forma or not stated, required) and its own **Cap rate source** and **Cap rate link**. It is shown as "Reported by [source]" and never calculated or estimated.
- **Same deal**, optional: Yes when a cap rate is for the city's sale even though your price differs (below).
- **Different sale**, optional: Yes when a comp looks like another sale but isn't. A comp can't be both.

**Likely duplicates.** A comp is likely the same sale as another at the same address, if they are within 90 days of each other or have the same price. Spelling, a missing "St" and a number inside a range (18 in 16-20, not 17) don't matter; two different units do. It is compared with the city's comps, the sales on hold, the rejected ones, then your earlier comps. Sales the refresh left out by rule, such as multi-property ones, aren't in the snapshot, so a match with one can't be flagged. The form and the import screen say so: look the sale up in the city's records first.

- **A city comp:** counted once, with the city's price, size, date and type. Your cap rate shows on the city's row. When the city's records leave the type open, yours decides which cap rate median it joins. If your price is more than 5% from the city's, the source may describe another deal: the app warns, and the rate stays out of the median until you confirm it's the same deal, in the form, in *My comps* or in the CSV. Changing the address, city, date or price in the form undoes the confirmation.
- **Any other:** listed, but in no median, unless you mark it a different sale.

**Medians.** The city-verified medians never include your comps. The combined ones do, and say how many ("45 sales, 1 added by you"). Listed but left out: sales outside Providence or before 2023, and rentable SF (from $/gross SF). Apartments with only units count per unit. *Median reported cap* takes the in-place cap rates you entered for the type, within the same limits, and needs five, as the price medians do; under ten it says it rests on few. With one to four, the card shows the rates themselves and their count, and "—" without any. Pro forma and not-stated rates are listed with their label and never count. A rentable comp's cap rate counts. A rate on a city sale that is itself in no median doesn't. Comps sold after the property's analysis date are hidden, and the card says how many.

## Modeling conventions

These are decisions made where the spec is silent. Match them when you rebuild the model in Excel.

1. **Timeline.** `asOf` = the date the analysis is run: today for an imported deal, and a fixed 2026-10-04 for the samples (`SAMPLE_AS_OF`, the Excel validation sets' date), so their figures don't move with the calendar. `npm run underwrite -- … --as-of` overrides both. The analysis starts on the 1st of the month after `asOf`. There are 132 monthly periods: year 1 = months 1–12, and year 11 exists only for the exit NOI. A lease occupies a month if the 1st of that month falls between its commencement and expiration dates.
   - Months are numbered 1, 2, … from the analysis start, and month n is in analysis year ⌈n / 12⌉.
   - Only the 1st of the month is tested, so a lease ending mid-month is charged for that whole month, and one starting mid-month begins the next month.
   - The model keeps full precision throughout. The only figure it rounds is a blended lease term (see 4).
2. **Escalations.** In-place rent for each month comes from `currentRentPerSF(lease, monthStart)` in `src/lib/metrics.ts`. Fixed-% and $/SF bumps apply on each commencement anniversary. Steps apply from their effective date.
   - Rent in a month is the rent in effect on its 1st. When an anniversary or a step date falls mid-month, the new rent starts the next month.
   - A fixed % compounds: starting rent × (1 + %)^k, where k is the whole years since commencement. A fixed $/SF bump adds up: starting rent + k × the bump.
   - A step sets the rent outright: the rent is the latest step dated on or before the 1st of the month, or the starting rent before the first step.
3. **Recoveries** are driven by each lease's `recovery` field:
   - `net`: pro-rata share × recoverable expenses × (1 + admin fee)
   - `base-year`: share × max(0, expenses − base-year expenses)
   - `expense-stop`: SF × max(0, expenses/SF − stop)
   - `none`: 0

   Share = leased SF / rentable SF, with no gross-up, so the landlord carries the expenses on vacant space.

   **All recovery types:**
   - "Expenses" are the building's recoverable operating expenses (see 13). The management fee, TI, leasing commissions and capital reserves are never part of them.
   - Nothing is grossed up for any recovery type. Expenses are the full building budget whatever the occupancy, and they are divided by rentable SF, not occupied SF.
   - In a partly occupied month, a lease pays its recovery × the occupied share of that month (see 5).

   **Expense stops:**
   - Each month, recovery = leased SF × max(0, the analysis year's recoverable expenses ÷ rentable SF − stop) ÷ 12.
   - Below the stop the recovery is 0. It is never a credit to the tenant, and a shortfall in one year doesn't carry into another.
   - The stop is a fixed $/SF that doesn't grow with expenses. It applies until the original lease expires; the next lease is NNN in a retail or industrial building (see 6).
   - An expense-stop lease pays no admin fee.

   **Expense-stop example.** A tenant leases 10,000 SF of a 50,000 SF building with a $4.10/SF stop. Recoverable expenses are $200,000 in year 1 ($4.00/SF) and grow 3% a year. In year 4 the lease rolls with 1.2 months of downtime, so the suite is occupied for 10.8 months; the next lease is NNN, so it pays its full 20% share of expenses.

   | Year | Lease | Expenses/SF | Paid by the tenant/SF | Months occupied | Recovery |
   |---|---|---|---|---|---|
   | 1 | $4.10 stop | $4.0000 | $0 (below the stop) | 12 | $0 |
   | 2 | $4.10 stop | $4.1200 | $0.0200 | 12 | 10,000 × $0.0200 = $200.00 |
   | 3 | $4.10 stop | $4.2436 | $0.1436 | 12 | 10,000 × $0.1436 = $1,436.00 |
   | 4 | NNN | $4.3709 | $4.3709 (all of it) | 10.8 | 10,000 × $4.370908 × 10.8 / 12 = $39,338.17 |

   **Base-year expenses.** If the lease has a *base-year expense amount* (`recovery.baseYearExpenses`: building-wide recoverable expenses in the base year, $/yr, from the lease abstract), the engine uses it as entered. If it is blank, the engine estimates it as base-year expense = year-1 opex × (1+g)^(base year − 2026), where 2026 is the first calendar year of the analysis. Rolled (speculative) leases never inherit the entered amount. They use the opex of the analysis year they start in (see 6). The estimate is conservative. Year 1 runs Nov 2026–Oct 2027, so it is mostly 2027 expenses, but it is treated as calendar 2026. That overstates each base year by about one year of growth, which understates recoveries.
4. **Rollover (Argus-style blending).** With renewal probability p, each term is the weighted average p × renewal + (1−p) × new: downtime (renewal = 0), free rent months, TI/SF and rent/SF. Leasing commissions are blended in dollars (see 7). Term months are blended the same way and rounded to whole months (e.g. 0.65 × 60 + 0.35 × 84 = 68.4 → 68). Renewal rent is market rent, unless the lease has a `RenewalOption`:
   - `fixed`: the lower of the option rent and market rent in the analysis year of expiration. At or below market, the tenant exercises the option, and the rent is flat unless the option sets `annualEscalationPct`. Above market, the tenant renews at that same year's market rent (escalating normally), and a warning names the tenant, option rent and projected market rent.
   - `percent-of-market`: that share of market, escalating normally.

   Only the first rollover uses the option; later rollovers renew at market. The blended speculative lease still escalates at the new-lease rate in the cash flow; the option's escalation only affects the renewal leg's lease value for commissions. New rent = year-1 market rent × (1+g)^(analysis year in which the next tenant occupies − 1). It steps up once a year, not monthly.
   - Without a renewal option, both legs start at that same market rent: the one for the analysis year containing the blended start (after the blended downtime), not the year of expiration.
   - An option is priced against the market rent of the analysis year containing the first month after expiration (the option's year). That can be a year before the one the blended lease starts in, which sets the new-tenant rent.
   - An option sets the renewal rent only: the renewal leg's term, free rent, TI and commission rate stay the renewal inputs.
   - TI per SF is the input as entered, in every year: it doesn't grow with rents or expenses.
5. **Fractional months.** Blended downtime and free rent can come out fractional. For example, 2.7 months of downtime means months 1–2 are vacant and month 3 is 70% vacant and 30% occupied. The exact shares:
   - Measure time in months from the analysis start, so month n runs from n − 1 to n. An in-place lease whose last month is month L ends at E = L.
   - The next lease starts at B = E + blended downtime. Its free rent runs from B to B + blended free months, and it ends at B + term. That end, fractional or not, is the E of the lease after it.
   - Each month takes the share of itself that falls in each span, times the next lease's monthly rent: E to B + term goes to GPR, E to B also to absorption/turnover vacancy, and B to B + free months also to free rent. The lease is occupied, and pays recoveries, from B to B + term.
   - A month in which one lease ends and the next begins gets a share of both.
6. **Speculative leases** escalate at the new-lease escalation rate on each anniversary of their start. They keep the expiring lease's recovery structure, except an expense stop in a retail or industrial building, which becomes NNN. A base year is reset to the calendar year matching the analysis year the new lease occupies (first calendar year + analysis year − 1). They roll again if they expire within the 132 months. TI and LC are paid in the first occupied month.
   - Rent in month n is the starting rent × (1 + escalation)^⌊max(0, n − 1 − B) / 12⌋, with B from 5. After a fractional start, the month containing the anniversary stays at the old rent and the bump starts the next month.
   - A `net` lease's admin fee carries over to the leases after it.
   - When an expense-stop lease rolls in a retail or industrial building, the next lease is `net` with no admin fee, for both the renewal and the new-tenant share. Market rent there is quoted NNN, so the rent and the recovery reset together. Every lease after that is `net` too.
   - In an office or mixed-use building, where market rent is quoted gross, a rolled lease keeps its expense stop at the original $/SF.
   - TI and LC fall in month ⌊B⌋ + 1 (the month containing the start). They are paid in full on all of the suite's SF, even if that month is partly vacant or the term runs past month 132.
   - A lease that runs past month 132 never rolls in the model.
   - In-place leases carry no TI or LC: anything still owed on them at closing is not modeled.
7. **Leasing commissions** = p × (renewal LC % × renewal lease value) + (1−p) × (new LC % × new lease value). Lease value = total scheduled base rent over that term, before free rent. The new leg escalates at the new-lease rate. The renewal leg does too, except for an exercised fixed option, which uses its own escalation (flat by default).
8. **In-place leases** are those active on `asOf`. Leases that start after `asOf` are not yet modeled.
   - A lease that ends before the analysis starts is not in place, even if it is still active on `asOf`. Its suite is vacant space of the same SF and leases up as in 9, at market rent after the asset's downtime, with no renewal share.
   - If the rent roll also lists that suite as vacant or under a current lease, the ended lease is ignored, so no SF counts twice.
9. **Vacant suites** stay vacant for `expectedLeaseUpMonths` (or the asset's downtime if that's missing). They then lease on 100% new-tenant terms, at the asking rent if one is set, otherwise market. Recoveries for these suites: office uses base-year (start year); retail and industrial use net.
   - With 6 lease-up months, months 1–6 are vacant and the suite is occupied from month 7 (E = 0 and B = 6 in 5).
   - Until then, its GPR and the equal absorption vacancy are at the first lease's starting rent: the market rent of the analysis year that lease starts in, if no asking rent is set.
   - The first lease takes the full new-lease term, free rent, TI and LC, with no renewal blend. After that the suite rolls like any other (see 4).
   - The `net` recovery on these suites has no admin fee.
10. **GPR** includes vacant and downtime months at what they would rent for, and the lost rent appears as absorption/turnover vacancy. Free rent abates base rent only. Recoveries are earned only on occupied SF.
   - Free rent abates all of the base rent, and the tenant still pays its recoveries.
   - An in-place lease's free months count from its commencement (the first month starting on or after it), so only those left after the analysis start reduce cash flow.
11. **Waterfall signs.** Losses (vacancy, free rent, credit loss) and costs are reported as positive amounts and subtracted.
12. **General vacancy floor** (per year): target = rate × (GPR − loss to lease + recoveries + other income). General vacancy = max(0, target − (absorption/turnover vacancy − value-add renovation downtime)); renovation downtime is 0 without the plan (convention 19; for commercial it is the months a suite is held, convention 20). Credit loss = rate × (GPR − loss to lease − absorption vacancy − free rent + recoveries + other income − general vacancy). Loss to lease is multifamily only (0 for commercial).
   - Both are worked out on the year's totals, not month by month.
13. **Expenses.** There is one recoverable line, `market.opexPerYear` × RSF (× units for multifamily), grown each analysis year. When the parcel's taxes are known there are two: `market.opexExTaxPerYear` × RSF (or units) and *Property taxes*, both recoverable for commercial and both grown like the single line. With a T-12 loaded, the line is replaced by one line per T-12 operating category (each recoverable or not, as mapped), and the engine treats them exactly like the single line: summed, grown each year, the recoverable ones feeding recoveries. The management fee = rate × EGI and is not recoverable, which avoids a circular reference. Capital reserves stay flat in $/SF (or $/unit).
   - A year's expenses = the year-1 amount × (1 + expense growth)^(year − 1), spread evenly over its 12 months.
   - Expenses don't vary with occupancy: the whole budget is spent every year.
   - Commercial reserves = $/SF × rentable SF, leased or vacant, every year.
14. **Pricing.** Price defaults to year-1 NOI / market cap rate. Total cost = price × (1 + closing costs) + initial capex (+ the value-add reserve when the plan is on, convention 19). Going-in cap = year-1 NOI / price.
15. **Sale.** The exit year (year 11) is normalized before capping: absorption/turnover vacancy and free rent are removed and the full general vacancy rate applies instead (credit loss and management fee recalculate on the new EGI). Recoveries lost to downtime are not added back. Gross sale = normalized year-11 NOI / exit cap. Net sale = gross × (1 − selling costs). The CSV shows both the raw and normalized year-11 columns. The levered cash flow also pays off the loan balance after month 120.
   - GPR, recoveries and operating expenses before the management fee stay as modeled in the normalized year, so space in downtime counts at the rent it would earn.
   - Year 11's TI, LC and reserves are below NOI, so they don't affect the sale.
16. **Debt.** Loan = LTV × price. Months 1–24 are interest-only, then a level payment amortizes the loan over 30 years. Loan fee = fee % × loan, paid from equity at t0. Equity = total cost − loan + fee.
17. **Returns.** Unlevered cash flows: t0 = −total cost; years 1–10 = CFBD (+ net sale in year 10). Levered cash flows: t0 = −equity; years 1–10 = CFBD − debt service (+ net sale − payoff in year 10). With the value-add plan on, year 10 of both also adds the unspent reserve (convention 19). NPV is unlevered, at the discount rate. The equity multiple is levered (total distributions / equity); there is also an unlevered multiple. Cash-on-cash = cash flow after debt service, before the sale / equity. DSCR = NOI / debt service. Debt yield = year-1 NOI / loan. WALT is measured from the analysis start date (the first of the month after `asOf`), over in-place leases (see 8); the rent roll's remaining term uses the same start.
   - WALT = Σ (leased SF × days from the analysis start to expiration / 365.25) / Σ leased SF. Vacant suites are left out.
   - Commercial occupancy = occupied SF-months / (rentable SF × 12), with a partly occupied month counted in part.
18. **Multifamily.** The cash flow shows Gross potential rent (at market), then Less: loss to lease, and the occupancy row is labeled Physical occupancy (before general vacancy): it counts leased units, and the general vacancy line still applies after it. For each unit type, market rentₜ = market₁ × (1+g)^(t−1). In-place rent closes the loss-to-lease gap as units turn: in-placeₜ = marketₜ − (market₁ − in-place₁) × (1+g)^(t−1) × (1−turnover)^(t−1). GPR = all units × market rent × 12, less loss to lease = occupied units × (market − in-place) × 12, shown as its own line. Other income = $/unit/month × all units × 12, grown with rent; with a T-12 loaded, its other income (grown to Year 1) replaces this figure, grown with rent the same way. There is no absorption vacancy, so general vacancy applies in full. Turnover cost = units × turnover rate × cost per move-out, grown with expenses, and is shown on the TI line. Reserves = $/unit × units.

    **Unit rent rolls** (imported apartments) run month by month instead. An occupied unit pays its in-place rent (flat) through its lease end; it rolls in the month after the month that contains its lease end date (the day is ignored). A lease ending before the analysis start, or with no end, is month-to-month and rolls in month 1. At the roll, the turnover share re-leases at that unit's market rent × (1+g)^(analysis year − 1) and the renewal share (1 − turnover rate) renews at the lower of that market rent and the current rent × (1 + max renewal increase, EST 5%); the new rent is the blend, as with a commercial renewal probability. It is one expected rent per unit, and the next roll starts from it, so a unit paying above market drops to market at its first roll. It then re-rolls every 12 months, so loss to lease burns off over several rolls rather than at the first lease end. A vacant unit's first lease is at market, or at the file's future lease rent on a pre-leased unit that has one, and has no turnover cost. Each roll costs turnover rate × cost per move-out, grown with expenses by the analysis year of the roll month. A unit on notice with a future resident (occupied and pre-leased) skips the renewal-or-turnover blend at its lease end: it goes straight to the signed lease, at the future lease rent if the file gives one, else at that year's market rent, with the full cost per move-out and no downtime; later rolls blend as usual. There is no downtime: the general vacancy floor (12) covers make-ready. Vacant units lease at the lease-up pace (EST 8 units/month), pre-leased units first, each group in file order: unit k (0-based) leases in month ⌊k / pace⌋ + 1 at that year's market rent. Until then its market rent is in GPR and shown as absorption vacancy. Other income = the file's monthly other income (all units) × 12, grown with rent, whatever the occupancy. Other income, operating expenses and reserves are annual figures; the other lines are summed from the months. GPR is every unit at market each month; loss to lease is market minus current rent on leased units, and is negative where current rent is above market. Occupancy = occupied unit-months ÷ (units × 12). The Rent roll tab shows loss to lease per floor plan: (market − in-place) on occupied units, per unit per month, as a % of their market rent, and per year. Next to market rent it shows *HUD FMR: 40th percentile gross rent incl. utilities*, HUD's FY2026 Fair Market Rent for the Providence-Fall River, RI-MA HUD Metro FMR Area at the floor plan's bedroom count (efficiency $1,318, 1BR $1,402, 2BR $1,729, 3BR $2,087, 4BR $2,480; `src/data/hudFmr.ts`, from HUD's FY2026 HOME Program Rents for Rhode Island as published by RIHousing). The bedroom count is read from the floor plan's name ("Studio", "1BR / 1BA", "2 Bed"); a name without one (e.g. "735 SF") shows "—". It is display only: the engine and the exports never read it. Its Pre-leased column counts every pre-leased unit, split into vacant and on notice (e.g. `4 (3 vacant, 1 on notice)`), the same count as the import's totals check.

19. **Value-add plan** (unit rent rolls only; off by default). While it is off, nothing below applies and the model is exactly conventions 1–18. Months are numbered 1, 2, … from the analysis start (month 1 = year 1's first month), and "year(m)" is the analysis year that month m falls in (months 1–12 are year 1).

    **Inputs.** Each input has its own letter:

    - N, units to renovate: a whole number from 0 to the unit count. Typed as a percent, it is ⌊percent × units⌋.
    - S, start month: 1–240.
    - P, max pace: renovations started per month, a whole number of at least 1.
    - C, cost per unit: fixed nominal dollars, not grown.
    - R, rent premium: $/unit/month in Year-1 dollars.
    - D, downtime: whole months, 0–12.

    The other inputs come from convention 18: g (market rent growth), e (expense growth), t (turnover rate), cost per move-out, and max renewal increase.

    **a. Rolls before renovation.** Each unit's roll months are where convention 18 puts them:

    - Its first roll F is:
      - for an occupied unit, the month after the month containing its lease end (month 1 when the lease has ended or has no end)
      - for a vacant unit, its lease-up month ⌊k / pace⌋ + 1
    - Its later rolls are F + 12, F + 24, …
    - A pre-leased unit's first roll is a signed lease and can't be renovated. That covers both a vacant unit with a signed applicant and an occupied unit on notice with the next resident signed. Such a unit is eligible from F + 12 on.

    **b. The schedule** is fixed before any cash flow is computed:

    1. Walk months m = S, S + 1, … through 12 × hold years (month 120). Stop once N renovations have started.
    2. In each month, take the units in rent-roll (file) order. For each unit not yet renovated whose eligible roll falls in m:
       - Renovate it in month m if fewer than P renovations have started in m and fewer than N in total.
       - Otherwise (the month is full), it is passed over. It rolls normally at m (the convention 18 blend) and is eligible again at its next roll, m + 12.
    3. Nothing starts in year 11.

    Lease-up order (pre-leased vacant units first) only sets F. Within a month, the order is always the file order.

    **c. The renovation month m** replaces the unit's roll at m:

    - The resident moves out. That costs the full cost per move-out × (1+e)^(year(m)−1), on the Turnover costs line, instead of the roll's t × cost.
    - A renovation at a vacant unit's first lease (F, not signed) has no move-out cost.
    - The renovation cost C is spent in month m.
    - From month m on, the unit's market rent is the renovated market rent: (market₁ + R) × (1+g)^(year−1), where market₁ is the unit's Year-1 market rent. So the premium grows with market rent.
    - The unit is offline in months m … m+D−1. It pays no rent, its GPR is the renovated market rent, and the same amount is absorption & turnover vacancy (shown again as *of which renovation downtime*). It isn't occupied.
    - In month m+D it leases at that month's renovated market rent, with no renewal blend and no extra cost.
    - Rent is flat until the next roll, at m + D + 12.
    - With D = 0, it re-leases in month m itself.

    **d. Later rolls** fall at m + D + 12, then every 12 months, and use convention 18's blend on the renovated market rent RM: new rent = t × RM + (1 − t) × min(RM, current × (1 + max renewal increase)), at t × cost per move-out × (1+e)^(year−1). Loss to lease = RM − current rent.

    **e. Annual lines** appear only with the plan on:

    - Units renovated (started): renovations starting in the year.
    - Of which renovation downtime: the downtime months' renovated market rent, already inside absorption & turnover vacancy.
    - Renovation capex: C × that count, below NOI.
    - Funded from renovation reserve: the same amount, added back.

    So cash flow before debt = NOI − turnover costs − leasing commissions − capital reserves − renovation capex + reserve draw. That equals the formula without the plan.

    **Renovation downtime comes on top of the general vacancy floor.** Convention 12's target is unchanged (rate × (GPR − loss to lease + recoveries + other income), with GPR including the downtime months at the renovated rent). What offsets it is now absorption & turnover vacancy minus renovation downtime: general vacancy = max(0, target − (absorption & turnover vacancy − renovation downtime)). Lease-up vacancy still offsets the floor as before. Credit loss is unchanged: rate × (GPR − loss to lease − absorption & turnover vacancy (all of it) − free rent + recoveries + other income − general vacancy).

    **f. Funding.**

    - Reserve = N × C, funded with equity at closing.
    - Total cost = price × (1 + closing costs) + initial capex + reserve.
    - The loan is LTV × price, unchanged: it funds none of the plan.
    - Equity = total cost − loan + loan fee.
    - Spent = C × renovations started in the hold. Unspent = reserve − spent, returned in year 10 (the final hold year). It is added to both the unlevered and the levered cash flow on the *Unspent reserve returned* line.
    - The reserve earns no interest.

    **g. Price and sale.**

    - The estimated price is worked out from the default assumptions with the plan off (convention 14), so the plan never raises it.
    - The sale is convention 15 on year 11, which now carries the renovated rents. Normalization sets absorption & turnover vacancy, and the renovation downtime within it, to 0, so any downtime that runs into year 11 is removed and the full general vacancy rate applies.

    **h. Outputs.**

    - **As-is** is the same assumptions with the plan off, at the same price.
    - **Stabilized NOI** = normalized year-11 NOI (the exit NOI).
    - **Program finishes** = the re-lease month (m + D) of the last renovation, once all N have started within the hold; otherwise "Not finished in the hold".
    - **Return on cost** = R × 12 ÷ C. It is simple and in Year-1 dollars: no downtime, no move-out cost.
    - **Value created** = value-add gross exit value − as-is gross exit value − spent.
    - **Pace by year**: renovations started, spend, and cumulative count and share of N.

    **i. Scenarios.** With the plan on, Downside also moves the rent premium by −25% and the cost per unit by +15%; the reserve is resized from the new cost. Upside leaves the plan alone. The presets are editable like the others.

    **Worked example** (`valueAdd.test.ts`). Analysis start Nov 2026. All six units have market $1,000 and in-place $900, with g = e = 0, t = 50%, cost per move-out $1,000 and a 5% renewal cap. The plan is N = 4, S = 1, P = 2, C = $10,000, R = $100, D = 1.

    The units, in file order:

    | Unit | Status | First roll |
    |---|---|---|
    | A | lease ends Oct 31 | month 1 |
    | B | month-to-month | month 1 |
    | C | lease ends Nov 15 | month 2 |
    | D | on notice, next resident signed | month 1 (signed) |
    | E | vacant | lease-up month 1 |
    | F | vacant, pre-leased | lease-up month 1 (signed) |

    Month by month:

    - Month 1: A and B start and fill the pace. D and F are signed; E is passed over and leases normally.
    - Month 2: C starts.
    - Month 13: D, now unsigned, comes before E in file order and is the 4th.
    - Re-lease months: A and B in month 2, C in month 3, D in month 14 (the program finishes in month 14).

    Year 1:

    - GPR = 2 × 12 × $1,100 + ($1,000 + 11 × $1,100) + 3 × 12 × $1,000 = $75,500
    - Absorption & turnover vacancy = 3 × $1,100 = $3,300, all of it renovation downtime (E and F lease in month 1, so there is no lease-up vacancy)
    - Loss to lease = $100 (C's month 1)
    - General vacancy = 5% × ($75,500 − $100) − ($3,300 − $3,300) = $3,770. The downtime doesn't reduce it.
    - Occupancy = 69 / 72
    - Turnover costs = $4,000: A, B and C move out, plus D's signed lease
    - Renovation capex = $30,000

    Year 2:

    - GPR = 4 × $13,200 + 2 × $12,000 = $76,800
    - Vacancy = $1,100 (D's month 13), all renovation downtime
    - Loss to lease = $0
    - General vacancy = 5% × $76,800 = $3,840
    - Turnover costs = $1,000 + 5 × $500 = $3,500
    - Renovation capex = $10,000

    Reserve = $40,000, all spent. With a 1-year hold, D's renovation falls outside it: $30,000 is spent and $10,000 is returned in year 1.
20. **Value-add plan, office, retail and industrial** (off by default). While it is off, nothing below applies and the model is exactly conventions 1–17. It is a different plan from convention 19: one renovation program with one completion date, not a renovation at each roll. Mixed-use follows office. Months are numbered 1, 2, … from the analysis start; times are measured as in convention 5 (month n runs from n − 1 to n), and "year(t)" is the analysis year containing time t, ⌊⌊t⌋ / 12⌋ + 1.

    **Inputs.**

    - Included suites: each suite on the rent roll, leased or vacant, is in the plan or not. A lease that ended before the analysis start counts as a vacant suite (convention 8).
    - Budget: $/SF of included suites, or a total. It is kept in the basis it was entered in, so a $/SF budget follows the suites and a total doesn't. C = the total budget in dollars, nominal and not grown.
    - S, start month (1–240), and n, duration in months (1–120).
    - Rent premium: $/SF/yr in Year-1 dollars, or a % of Year-1 market rent. P = the premium in Year-1 $/SF/yr (% × Year-1 market rent when entered as a %).
    - q, renewal share of premium: 0–100%.
    - Hold vacant suites: yes or no. A, months from completion to lease-up for held suites (0–60).
    - X, change in new-tenant TI on renovated space, $/SF, and Z, change in new-tenant downtime, months. Both can be negative: a suite the budget has already built out needs less TI and leases faster.

    **a. Spend and completion.** The budget is spent evenly, C ÷ n a month, in months S … S + n − 1. The work is complete at time M = S + n − 1, the end of its last month. Months after the hold (after month 12 × hold years) are not spent. If M falls after the hold, the work isn't finished at sale: no lease gets the premium, and a warning says so.

    **b. Which leases get the premium.** For each lease that follows an expiration or a vacancy on an included suite:

    - Work out its start B as in conventions 4, 5 and 9, with the normal downtime and a vacant suite's opening time from (d).
    - The lease is *renovated* when B ≥ M. Otherwise it is an ordinary lease at market, and the suite is tested again at its next roll.

    One blended lease is one test: the renewal and new-tenant shares are renovated together or not at all. In-place leases never change. A suite that isn't included never gets the premium.

    **c. A renovated lease** differs from an ordinary one in four ways:

    - With a downtime change, its start becomes B = max(M, E + (1 − p) × max(0, downtime + Z)), with E the expiration and p the renewal probability. Z doesn't apply to a vacant suite's first lease, which has (d); it does apply to that suite's later rolls. The B from this step sets year(B) below.
    - New-tenant rent = market rent in year(B) + P × (1+g)^(year(B) − 1). For a vacant suite with an asking rent, the premium is added to the asking rent.
    - Renewal rent = market rent in year(B) + q × P × (1+g)^(year(B) − 1). If the expiring in-place lease has a renewal option, convention 4 applies with this renovated renewal rent as "market", both measured in the option's year: a fixed option is still exercised at or below it, so it caps the renewal rent, and a percent-of-market option pays its share of it. Above it, the option isn't exercised and the renewal rent is the renovated renewal rent of the option's year.
    - New-tenant TI = max(0, TI + X). Renewal TI is unchanged.

    The blend, free rent, term, escalations, recoveries and commissions follow conventions 4–7 on those rents. Every later roll of the suite is renovated too, so the premium keeps growing with market rent.

    **d. Vacant suites.** L is the suite's own lease-up time (convention 9).

    - Held: it opens at B = max(L, M + A).
    - Not held, or not included: it opens at L. If L < M, it leases at market without the premium.
    - The months from L to B are the *hold*: the suite would have been leased without the plan. Like every vacant month they are in GPR and absorption & turnover vacancy at the next lease's rent, and they are shown again as *of which held for renovation*.

    Occupied suites lose no months to the work itself.

    **e. Annual lines** appear only with the plan on: of which held for renovation, Renovation capex (below NOI) and Funded from renovation reserve (the same amount, added back). **The hold comes on top of the general vacancy floor**, like convention 19's renovation downtime: general vacancy = max(0, target − (absorption & turnover vacancy − hold)). Ordinary lease-up and rollover vacancy still offset the floor, including any from Z.

    **f. Funding** is convention 19f: reserve = C, funded with equity at closing and in total cost; the loan is LTV × price and funds none of it; the reserve earns no interest. Unspent = C − spent, returned at sale. So the spend schedule affects returns only through the completion date, and unspent is zero unless the work runs past the hold.

    **g. Price and sale.** The estimated price is worked out with the plan off. The sale is convention 15 on year 11, with the hold removed along with the rest of absorption & turnover vacancy. The exit cap is the same as as-is: no credit for a better building.

    **h. Outputs.** As-is is the same assumptions with the plan off, at the same price.

    - **Stabilized NOI** = normalized year-11 NOI.
    - **Completion** = month M.
    - **Added TI & commissions** = (TI + commissions over the hold, value-add) − (the same, as-is). It can be negative, when built-out suites need less TI or a roll moves past the sale.
    - **Return on cost, full premium** = P × included SF ÷ C. Simple and in Year-1 dollars: every included suite at the full premium, with no vacancy or downtime.
    - **Return on cost, NOI** = (stabilized NOI, value-add − as-is) ÷ (spent + added TI & commissions). This is the one to compare with the exit cap. It is blank when the denominator isn't positive.
    - **Value created** = value-add gross exit value − as-is gross exit value − spent − added TI & commissions. It compares dollars at sale with dollars spent years earlier, so it is always shown with the next line.
    - **NPV** is unlevered, at the discount rate, for both cases; the change is the test of whether the plan pays for its time.
    - **Renewal share cases**: the plan re-run with q at 100%, 50% and 0%, everything else unchanged.

    **i. Warnings** name: included suites that re-lease before completion (the month, and the month of the next roll); included SF with no renovated lease starting within the hold; work not finished within the hold; no suites included; and a plan whose value created or NPV change is not positive.

    **j. Scenarios.** With the plan on, Downside also moves the premium by −25%, the budget by +15% (the reserve is resized) and the duration by +6 months, which moves completion by the same 6. Upside leaves the plan alone.

    **Worked example** (`repositioning.test.ts`). An office building of four 10,000 SF suites. Market rent $20, g = e = 0, no escalations, no free rent, no expenses or recoveries, general vacancy 15%, credit loss and management fee 0, p = 50%, downtime 4 months, all terms 60 months, TI $30 new and $10 renewal, commissions 6% new and 3% renewal, exit cap 10%. The plan includes A, B and C: $30/SF (C = $900,000), S = 1, n = 6 (M = 6), P = $4, q = 50%, vacant suites held, A = 3, X = −$10, Z = 0.

    | Suite | Status, in-place rent $20 | First lease start B | Renovated? |
    |---|---|---|---|
    | A | lease ends Dec 31, 2026 (E = 2) | 2 + 50% × 4 = 4 | no, 4 < 6 |
    | B | lease ends Oct 31, 2027 (E = 12) | 14 | yes |
    | C | vacant, lease-up 4 months | max(4, 6 + 3) = 9 | yes, held 5 months |
    | D | lease ends in 2040; not included | — | — |

    - A leases at $20 from time 4 to 64, then rolls again: B = 66, renovated.
    - A renovated roll blends new rent $24 and renewal rent $20 + 50% × $4 = $22 to $23. Its TI is 50% × $20 + 50% × $10 = $15/SF, and its commissions are 50% × 6% × $24 × 5 + 50% × 3% × $22 × 5 = $5.25/SF.
    - C's first lease is all new tenant: $24, TI $20/SF, commissions 6% × $24 × 5 = $7.20/SF.
    - An ordinary roll costs TI $20/SF and commissions $4.50/SF; C as-is would cost $30 and $6.

    Year 1:

    - GPR = $200,000 (A) + $200,000 (B) + $240,000 (C) + $200,000 (D) = $840,000
    - Absorption & turnover vacancy = 2 months of A at $20 ($33,333) + 9 months of C at $24 ($180,000) = $213,333, of which held for renovation = 5 months of C = $100,000
    - General vacancy = 15% × $840,000 − ($213,333 − $100,000) = $12,667. If the hold offset the floor, it would be $0.
    - TI = $200,000 (A) + $200,000 (C) = $400,000; commissions = $45,000 + $72,000 = $117,000
    - Renovation capex = $900,000, all from the reserve

    Year 2:

    - GPR = $200,000 + $230,000 (B at $23, its 2 vacant months included) + $240,000 + $200,000 = $870,000
    - Absorption & turnover vacancy = 2 months of B at $23 = $38,333; general vacancy = $130,500 − $38,333 = $92,167
    - TI = $150,000 and commissions = $52,500 (B)

    At sale, A, B and C are all at $23: stabilized NOI = 85% × $890,000 = $756,500, against 85% × $800,000 = $680,000 as-is.

    - Exit value uplift = $76,500 ÷ 10% = $765,000
    - TI & commissions over the hold: value-add = A $245,000 + $202,500, B 2 × $202,500, C $272,000 + $202,500 = $1,327,000; as-is = A 2 × $245,000, B 2 × $245,000, C $360,000 + $245,000 = $1,585,000. Added = −$258,000
    - Return on cost: full premium $4 × 30,000 ÷ $900,000 = 13.3%; NOI $76,500 ÷ ($900,000 − $258,000) = 11.9%
    - Value created = $765,000 − $900,000 + $258,000 = $123,000
