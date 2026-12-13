# Today's monitored maximum 15-minute kVA demand

## Scheduled monthly cache (recommended current version)

Import `maximum-demand.monthly-cache.patch.flow.json`. Replace the existing prepare node and add the included seven background nodes on the same tab. Alternatively replace the selection with the latest complete flow; do not create duplicate endpoints or duplicate timers. Existing today/month formatter and response nodes remain in place. The today/month patch export also includes the required cache nodes for a complete upgrade.

- The background Inject runs once **20 seconds after deployment**, then every **900 seconds (15 minutes)**. Click that Inject to request a manual refresh.
- The background-only branch performs the monthly Influx calculation and saves the compact result in **`flow.cebMonthlyMaximumDemand`**. It stores the maximum, interval, method, coverage and timestamps, not HTTP objects or credentials. Full interval detail arrays are not cached/returned in month mode to reduce memory and bandwidth.
- `GET /api/production/today-maximum-demand?period=month` authenticates first and reads only that cached result. It never triggers a monthly Influx query. The existing today request continues to query today on demand.
- A shared `flow.cebMonthlyDemandJob` flag prevents overlapping monthly refreshes in normal operation. It is released after success or a caught failure. The background start node clears an old flag on startup/deployment so a persisted flag cannot block all future refreshes after restart.
- On refresh failure, the previous current-month result is retained. Responses include `cache.calculatedAt`, `ageSeconds`, `stale` (older than 20 minutes), `refreshing` and `lastRefreshFailed`. Original `asOf` and requested/evaluated bounds describe the actual calculation time, not the HTTP read time.
- Before the first calculation, the monthly API returns 503 with `Retry-After:30`. At a new month it refuses to return the prior month's maximum and waits for the new snapshot. The next scheduled calculation handles rollover automatically.
- No context-store configuration is required. Default flow memory resets on restart; the startup Inject rebuilds the result. An already configured persistent context store can retain the snapshot; its month is checked before use.

Keep a **finite Influx query timeout**, for example 60 seconds, in the existing Influx connection settings. The patch does not alter that shared connection or attempt to cancel a running database query from a Function node. A truly hung query keeps the job busy until its result/error arrives or the branch is restarted, so the timer does not launch more copies. Prefer deploying this branch while no prior monthly job is active; deployment can leave an old external server query finishing while new nodes start.

Watch **Monthly demand cache refresh status** for `updated:true` after deployment, then request the monthly endpoint. Local tests validate exclusive-job handling, cached HTTP routing, authentication, retained results after failures, staleness and month rollover. These are mocked tests, not live server load measurements.

## Current-month extension

Import `maximum-demand.today-month.patch.flow.json`, replacing the two matching prepare/format function nodes. The complete flow is also regenerated. The endpoint is unchanged; a new optional parameter selects scope:

```http
GET /api/production/today-maximum-demand
GET /api/production/today-maximum-demand?period=month
```

`period=today` is the default, preserving the existing frontend. `period=month` covers the first calendar day of the current month at 00:00 Asia/Colombo through the latest completed quarter-hour. It uses the same monitored estimate, meters, access rules and missing-data policy. `date` remains today's date and `month` identifies the current month; `requestedPeriod` supplies actual boundaries.

For month scope, Influx reduces aligned minute-level combined P/Q into 15-minute averages before returning data. Node-RED receives at most 2,976 interval rows rather than around 130,000 meter/minute records for a full 31-day month. The formatter reconstructs missing intervals as unavailable, rejects duplicate/out-of-range aggregates, excludes intervals with fewer than 15 valid minutes, and selects the maximum unrounded eligible average. Monthly maximum is not the sum or average of daily maximums.

Frontend still displays today until a monthly display is added. Tests cover month-start boundaries, invalid period, selection of a real monthly maximum over multiple dates, incomplete high-value interval exclusion, empty months and duplicate aggregates. The generated Flux has not been run against the live Influx server; local tests check the JavaScript processing and query structure. No data or settings are changed by these GET calls.

Import `today-maximum-demand.complete.flow.json` as a new tab. Select the existing Influx connection `eef122fda5340dac`, organization `Ruhanex`. No config credentials, database writes, environment changes or existing endpoints are included.

```http
GET /api/production/today-maximum-demand
```

Use the normal protected application proxy. It must validate the session and supply trusted `x-ruhanex-user` and `x-ruhanex-role` headers. The function permits Admin, Manager and Engineer, matching Energy overview access. The existing supplied authorization gateway permits these roles to read `/api/production/*`; the endpoint itself rejects supervisor/operator roles. It does not independently authenticate a session or trust caller-supplied headers on an exposed direct Node-RED connection. No new authentication flow is required when using the existing proxy.

## Period and meters

Today is the Asia/Colombo **calendar date**, from 00:00 until the current request time, not the production day starting at 06:00. Fixed intervals are 00:00–00:15, 00:15–00:30, etc. Only completed intervals enter the maximum calculation. At 14:37 it evaluates through 14:30. Before 00:15 there is no completed interval, so it returns success with `available:false` and does not query Influx.

Source: bucket `energy_monitoring`, measurement `energy_data`, panel `ATS1`, string device IDs 1 (ATS CEB), 3 (MSB CEB) and 5 (ATS KEDA2). Fields: `active_power_kw` and `reactive_power_kvar`. These mappings/units match the attached energy flows. It does not use energy increments or `active_kwh_raw` to infer kVA.

## Calculation

1. Influx computes a one-minute mean for each meter's kW and kVAr, timestamped at the minute start. This keeps the returned dataset at at most 4,320 meter/minute rows per day.
2. For each minute with both fields on all three meters, sum active power P and reactive power Q separately, then calculate `sqrt(P² + Q²)` for combined apparent power. Signed reactive power is retained. Individual meter maximum kVA values are never added.
3. Average the 15 minute-level combined kVA estimates in each fixed quarter-hour. All 15 minutes must have valid P/Q on all three meters. Missing readings invalidate that interval; they are not zero-filled or carried forward.
4. Select the highest eligible unrounded mean; display to two decimals. Ties select the earliest interval. Return null/`available:false` when none is eligible; measured zero is valid zero demand.

This is a **monitored estimate based on one-minute mean P/Q**, not a continuously sampled time integral, the square root of quarter-hour mean P/Q, the sum of meter kVA maxima, a rolling/sliding demand or a confirmed CEB billing maximum. With varying loads/PF, averaging P/Q before deriving kVA can differ from averaging raw instantaneous apparent power. A minute mean can come from sparse samples; record presence alone cannot prove continuous telemetry. Label it “Monitored 15-minute maximum demand” in the UI.

The endpoint reads all completed intervals on each request. Refresh every 1–5 minutes is sufficient; a new completed interval is available only every 15 minutes. Connection/query failures produce a safe 503. The existing Influx connection's own timeout applies.

## Main response fields

```json
{
  "success": true,
  "date": "2026-12-13",
  "timezone": "Asia/Colombo",
  "unit": "kVA",
  "available": true,
  "maximumAverageKva": 750,
  "maximumInterval": {
    "from": "2026-12-12T18:45:00.000Z",
    "to": "2026-12-12T19:00:00.000Z"
  }
}
```

Illustrative values only. ISO timestamps are UTC; format them in Asia/Colombo. The example interval is local 00:15–00:30 on 13 December. Additional fields include requested period, evaluated-through boundary, ongoing excluded interval, per-quarter `intervals` with completeness and valid-minute counts, coverage, method and warnings. The maximum can rise later as more intervals complete; refreshing does not modify stored data.

## Verification

```sh
node node-red/build-today-maximum-demand.mjs
node node-red/test-today-maximum-demand.mjs
```

Local fixtures test timezone/quarter-hour boundaries, role checks, expected kVA, noncoincident meter maxima, missing fields/minutes, zero demand, duplicate rejection and no completed windows. No live server queries or writes have been made. Confirm one known quarter against actual meter data before relying on the value. Frontend gauge integration is not included in this flow export.
