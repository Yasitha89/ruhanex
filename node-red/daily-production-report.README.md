# Daily production meeting report API

## Planned / unplanned downtime details

Import `daily-production-report.downtime-types.patch.flow.json`, replacing only **Build daily/design/quality/energy/top-five response** (`rx_daily_format`) with existing wiring. Each line and shift now returns `downtimesByType.planned` and `.unplanned`, containing `longestDowntimes` (up to five), `totalDowntimeMinutes`, `topFiveMinutes` and `stopCount`. Filtering occurs before taking the five longest, using all valid stops from the existing Mongo query. Missing/unknown downtime types remain in All only, never silently classified as unplanned. Each returned stop includes its line name. No additional database queries are added.

The downtime modal has All / Planned / Unplanned selectors. Department heading buttons combine the per-line top fives for the chosen type and take the longest five across the department; this preserves the true department top five without sending every stop. Filtered totals sum recorded durations of that type; All retains the saved-summary total. Department and shift selections reset the modal to All. Existing shift expansion and other daily report fields remain available.

## Seven-day KPI trends

Import `daily-production-report.seven-day-trend.patch.flow.json` and replace both prepare/query-builder and formatter nodes. The single Mongo shift read now starts at the earlier of month start or selected date minus six days; no per-day API/database calls are added. Existing energy/stoppage queries are unchanged.

`trend.days` contains exactly seven chronological production dates ending on the selected date, with green/kiln/sorted output m² and measured, tile-weighted first-quality percentage. It uses the same line roster and available-quality policy as the report. Missing historical days remain null, not zero; no measurements are invented. Prior-month trend records do not enter month-to-date quality/area totals. The frontend now uses these daily records for the small curved right-side graphs, with a 7-day label, latest-point marker and date/value tooltips. The large Production by Shift chart remains shift-based.

## Planned production targets

Import `daily-production-report.planned-target.patch.flow.json`, replacing both the authorization/query builder and formatter. The first node now projects `plannedProductionMinutes`, `ratedLineSpeed`, `tileSize`, `tileSizes` and `multipleTileSizes`. The formatter calculates each saved shift's tile target as planned minutes × rated speed, converts it with that shift's single tile area, and sums shift targets per line. The report no longer uses saved operating-time `targetProduction`.

`targetProductionSqm`, `targetTiles` and `targetAchievementPercent` are returned for line totals. Missing target inputs do not suppress actual output/downtime. If a shift contains multiple sizes, tile targets remain available but m² targets/achievement are null: accurate conversion requires per-size planned time/speed, which is not present in the supplied summaries. Zero planned target tiles produce zero area without requiring a size. This only changes report calculations; saved Mongo summaries, performance, availability and OEE remain unchanged.

## Available sorted-output comparisons

Import `daily-production-report.sorted-comparison.patch.flow.json`, replacing the formatter node. Sorted Output's previous-day percentage now compares the sum of available measured output on each day, even when some shifts lack quality data. `sortedComparisonBasis` documents the method and `sortedComparisonComplete` becomes true once both dates have complete quality coverage. No manual switch is needed. A missing or zero previous-day measured total still returns null because a percentage change is undefined. This patch includes all previous formatter changes, including cumulative values and completed-stop filtering.

## Completed downtime records fix

Import `daily-production-report.completed-stops.patch.flow.json`, replacing the stoppage query builder and final formatter. This retains all preceding report updates. The query now matches the exact saved production `date` and requires a recorded stop end overlapping the day. The formatter independently rejects missing-end, wrong-date or invalid-duration records. This matches the existing shift-boundary-split storage convention and prevents historical orphan records from being displayed as 06:00–06:00 / 1,440-minute stops.

The top five list shows only recorded completed stops; missing-end records cannot provide a known duration and are excluded, not guessed. Saved line downtime totals are unchanged, so the completed-record list may not fully explain them if source records are incomplete. No Mongo records are edited or deleted.

## Cumulative header and KPI sparklines

Import `daily-production-report.cumulative.patch.flow.json` and replace the formatter node. It retains the optional-line, available-quality and performance updates. The response now adds `quality.mtdFirstQualityOutputSqm` and each shift's `firstQualityPercent`. Cumulative First Quality is the existing weighted `mtdIncludingDayPercent`; cumulative A+LA+C sums measured per-design first tiles × tile area from the first production date of the month through the selected day, not through the current calendar date. Missing measured areas are excluded rather than imputed.

The frontend displays the two cumulative header totals to the left of daily A+LA+C, and small graphs in the four KPI cards. These graphs use the selected day's actual three shift values, with missing values left as gaps; they are not decorative fake histories or intrashift measurements. A graph needs at least two recorded points. Meter identifiers remain in the API but the note under the energy tile is removed from the frontend.

## Available-quality update

Import `daily-production-report.available-quality.patch.flow.json`, replacing the single formatter node, to use available quality-sensor measurements even if earlier shifts predate sensor installation. The complete export includes this change too. This retains optional Glaze Line 2/Kiln 3 handling and the performance changes.

Sorted output, A+LA+C area, line/design percentages and the shift chart now sum measured entries rather than suppressing all values when any shift is unavailable. A design that occurs before and after installation retains the measured portion. Completely unmeasured output/quality remains null, not zero or assumed 100%. First-quality m² uses available matched design/size entries, while overall percentages use available shift category counts; coverage can differ when a design has no quality match.

`quality.partial`, `quality.coverageBasis`, per-line `measuredShifts`/`outputShifts` and completeness flags identify partial coverage. MTD percentages/impact use available measured tile counts and retain `mtdComplete:false` when history is incomplete. Sorted-output change uses available measured totals, and the frontend KPI computes output achievement against the saved Keda target. Operational production input data remains separate and is not substituted for missing sorted output.

## Timeout/performance update

For an existing imported flow, import `daily-production-report.performance.patch.flow.json` and replace its four matching function IDs. Alternatively replace the complete tab using the updated complete file; do not create duplicate endpoints.

The Mongo projection now reads only consumed scalar and category-count fields, excluding large grade snapshots, timelines and per-design segment copies. Energy is summed into 30-minute windows per meter before per-row tariff classification, greatly reducing work on high-frequency raw data. All confirmed tariff boundaries and 06:00 day boundaries align with these windows, so tariff/day totals are preserved. The reduction's sample count now counts nonempty aggregate windows, not individual telemetry samples.

Each of the four main functions emits a short stage reached/finished message to the Node-RED Debug sidebar/log with the request message ID. It does not print request headers, documents or credentials. The response also contains `timings` for shifts, stops, energy and total execution. If a request still hangs, the last stage identifies which downstream database call has not returned:

- `prepare finished` without `stopsQuery reached`: shifts Mongo read.
- `stopsQuery finished` without `energyQuery reached`: stoppages Mongo read.
- `energyQuery finished` without `finish reached`: Influx energy query (or its connection/queue).
- `finish reached` without `finish finished`: response calculation; check the existing Catch output/log.

This is an optimization and diagnostic update, not proof of the original timeout cause. Mongo query limits do not bound connection/server-selection or queue delays. Check the selected database configuration and server logs if a stage never returns. Remove the short stage `node.warn` statements after diagnosing if desired. No frontend timeout increase is needed for this patch.

Import `daily-production-report.complete.flow.json` as a new tab. This adds one read-only endpoint:

```http
GET /api/reports/daily-production?date=2026-12-12
```

Do not replace the existing energy, shift-saving or authentication flows. No collection, data migration, insert, update or Telegram send is included.

## Connections and access

- Select your existing MongoDB client `8120871193b8f276` in both Mongo nodes; collections are `shifts` and `stoppages`.
- Select your existing InfluxDB connection `eef122fda5340dac`, organization `Ruhanex`.
- Config/credential nodes are not exported.
- Send requests through the existing protected application proxy, which validates `ruhanex_session` with `/api/auth/authorize` and injects trusted `X-Ruhanex-User` and `X-Ruhanex-Role` headers. The report function also requires Admin or Manager. It does not validate a session cookie independently; direct public access to Node-RED with caller-supplied identity headers must not bypass the proxy.
- The supplied authentication gateway already permits this read route for Admin/Manager and excludes the other supplied roles. Existing login/MFA flows are unchanged. The frontend menu/route has not yet been implemented.

## Production day and initial scope

`date=2026-12-12` covers 12 December 06:00 to 13 December 06:00, Asia/Colombo. The three shifts have the same `shiftDate`: 06-14, 14-22 and 22-06. Dates are validated, including impossible dates.

This first version supports **completed production days only**, as planned. Today/an unfinished production day returns HTTP 409 with a clear message. It does not silently mix partial data with full previous-day comparisons. Live merging is a later extension.

Required operational lines: Glaze Line 1/3, Kiln 1/2 and Keda 1/2/3. Glaze Line 2 and Kiln 3 are optional because their sensors are not installed. When an optional line has no summaries for a production date, it is omitted from that day's tables, totals and expected shift coverage. If summaries begin appearing for that date, it is included automatically and its three shifts are checked normally. Selected and previous days resolve their optional rosters independently. A missing summary on a required operational line is not assumed to mean zero production.

Existing deployments can import `daily-production-report.optional-lines.patch.flow.json`, replacing only the formatter node. Refresh the frontend after deployment; no frontend change is needed for the returned line lists and totals.

## Energy: confirmed meter and tariff setup

Factory total is the sum of the three meters confirmed by the user:

| Panel | Device | Label |
| --- | --- | --- |
| ATS1 | 1 | ATS CEB |
| ATS1 | 3 | MSB CEB |
| ATS1 | 5 | ATS KEDA2 |

Confirmed tariff periods, Asia/Colombo, start inclusive/end exclusive:

- Day: 05:30–18:30
- Peak: 18:30–22:30
- Off-peak: 22:30–05:30

Like the attached historical energy API, this flow sums nonnegative `energy_increment_kwh` samples from bucket `energy_monitoring`, measurement `energy_data`, using `panel` and string `device_id` tags. It does not subtract cumulative raw readings or integrate kW.

The two-day query groups by selected/previous production day, meter and tariff before summing. For a 06:00–06:00 report, the final 05:30–06:00 is Day consumption on the next calendar date. Midnight does not create a second production day. The response supplies total/day/peak/offPeak kWh, their previous-day change percentages and a per-meter breakdown.

A missing meter/tariff aggregate is null, not zero; affected factory totals and comparisons are unavailable. Explicit zero-valued samples count as valid zero usage. If the Influx query fails, production/quality/downtime remain available and energy is marked unavailable.

As in the attached API, increments belong to the timestamp of their sample; boundary-spanning increments are not prorated. Samples within a period do not prove uninterrupted telemetry, and this API does not claim to detect all gaps. Negative increments are excluded consistently with the existing historical API. A fresh sample-presence count alone is not a meter-health audit.

## Production, input and quality definitions

- Glaze/Kiln output: saved `lineStats.production`, with `codeWiseProduction` grouped by line + design + normalized tile size across shifts.
- Keda sorted output: quality-sensor `totalOutputProductionSqm`, falling back to `qualityOutputProductionSqm`.
- Keda input subtitle: saved production counter area, returned separately as `totals.sortedInputProductionSqm` and line/design `inputProductionSqm`. Per-design input tiles are retained for a future dedicated counter integration.
- A+LA+C: sum each measured Keda design's first-quality tiles × its tile area. Centimetre dimensions are divided by 10,000 to obtain square metres. It is not total sorted area and is not estimated from an average size.
- Quality percentages: summed available category tile counts divided by summed available quality tiles, including undetected/unclassified in the denominator. No averaging of saved percentages. Design and overall counts are reconciled for coverage; available matched designs still contribute first-quality area when other designs lack quality.
- Quality comes **only from the saved shift documents** supplied, including their saved design quality details. `quality_reports` is not also added, avoiding double counting. Assumed 100% Glaze/Kiln quality is never included in measured Keda quality.
- MTD quality is computed from available measured Keda shifts from the first production date of the selected month through the selected date. The impact in percentage points compares MTD with/without the selected date. Missing periods are flagged, excluded from the denominator and never assumed 100%. No previous measured MTD denominator returns null rather than an invented zero change.
- Previous-day production/energy changes use `(selected - previous) / previous × 100`. A zero/missing previous value returns null.
- Target achievement uses planned production minutes × saved rated speed × the shift's single tile area. Shift targets are summed for daily line and KPI targets; unplanned downtime does not reduce them. Saved operating-time `targetProduction` remains unchanged in Mongo and is not used for this report target.

## Response and downtime modal

Top-level response sections: `totals`, `comparisons`, `quality`, `lines.glaze`, `lines.kilns`, `lines.keda`, `shifts`, `energy`, `coverage`, plus date/period/source metadata.

Each line includes `designs`, saved total downtime and `longestDowntimes` (up to five records, descending duration). Records provide `from`, `to` ISO timestamps, `durationMinutes`, saved shift/reason/type/category/machine, clipping and open-source indicators. `topFiveMinutes` is supplied. Empty reasons remain null so the modal can show “Reason not entered”. The frontend should format timestamps in Asia/Colombo.

Completed stops are selected by production date and overlap, then clipped to the report period if necessary. Source records lacking an end are excluded from the longest-stop ranking. Existing shift-boundary splits remain separate records; they are not guessed to be one physical stop without a stable common stop ID. No reason editing is exposed.

Missing expected summaries return null for affected totals and entries in `coverage.missingShifts`. Duplicate line/date/shift summaries fail the report instead of being summed twice. Code-wise incomplete state is flagged. A database failure, oversized result or invalid aggregate returns a safe 503. There is a limit of 5,000 shift documents and 10,000 overlapping stoppage documents.

## Verification and deployment

```sh
node node-red/build-daily-production-report.mjs
node node-red/test-daily-production-report.mjs
```

Local tests cover role/date validation, completed-day boundaries, production/design quality totals, weighted MTD impact, top-five order, missing summaries/meters, duplicate rejection and energy-outage fallback. Syntax of all exported function nodes is checked. No live Mongo/Influx calls, deployed Flux execution or production writes have been performed.

After importing, request a completed date through the authenticated application proxy. Compare energy with existing `/api/getHistoricalEnergyUsage` over the **same 06:00–06:00 timestamps**, ATS1 devices 1,3,5; compare each tariff with the existing daily-window parameters. Compare each of the three selected shifts against its Mongo summary, and inspect any coverage warnings before relying on the report.

Recommended read indexes, if absent (not created by this flow): `shifts` on `lineStats.lineName, lineStats.shiftDate, lineStats.shift`; `stoppages` on `line, stopStart_ts`. Review duplicates before introducing any unique index. Existing authoritative line totals can differ slightly from individually rounded design rows; input allocation validation tolerates 0.05 m² per shift.
# Shift-level line expansion

Import `daily-production-report.shift-breakdown.patch.flow.json` to replace the existing **Build daily/design/quality/energy/top-five response** Function (`rx_daily_format`), preserving its wiring. The complete flow also includes this change. No new endpoint or database query is required.

Each `lines.glaze[]`, `lines.kilns[]` and `lines.keda[]` entry now includes `shifts[]` in 06-14, 14-22, 22-06 order. Each shift has its own output, planned target, achievement percentage, downtime, quality percentages and `designs[]`. Keda output remains measured quality-sensor output; missing shift or quality data stays null. Mixed-size shifts retain a null square-metre target when it cannot be calculated reliably. Existing daily totals and daily design arrays remain available.

The frontend expands line → shift → design. Shift downtime buttons show the five longest recorded stops for that shift; line buttons retain the daily list.

