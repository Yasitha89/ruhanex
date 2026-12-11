# Reliable completed-shift code-wise enrichment

Built from the attached existing enrichment branch. It preserves its connection references, quality-query nodes and Telegram report Link Out, and replaces the after-save calculation path with exact-document updates, durable leases, validation and reconciliation.

## Import

Use **`reliable-codewise.complete.flow.json`** to replace this attached branch, or **`reliable-codewise.patch.flow.json`** to import only changed and new nodes. Replace matching IDs; do not run both versions of the branch. Retain the existing upstream connection from **Save shift summary** to **Build Code-wise Query AFTER Save** (`bcc24442e31d89f7`).

All new nodes use your existing tab `e5489573e203f3d0` as supplied by the source. Verify MongoDB nodes use the existing `8120871193b8f276` client, and Influx nodes use `eef122fda5340dac`, bucket `RCLH`, organization `Ruhanex`. Connection credentials and config nodes are not included.

Keep the existing Telegram Link Out target. The report trigger now receives the original acknowledged/matched update result only after `matchedCount === 1`. The existing Telegram report ledger still controls duplicates; this flow does not bypass it.

The old disconnected standalone calculation/quality/recheck functions from the attachment are retained but remain disconnected. The active calculator is `85a523bda9c0fac9`; it now has three outputs: direct production save, Keda sensor catalogue, and Keda no-sensor/registry-pending handling.

## Glaze lines have no quality-sensor dependency

Glaze Line 1/2/3 and kiln shifts go directly from validated production calculation to the MongoDB update. They do not read `devices`, the grade catalogue or `quality_events`, and do not require `directQualityTarget`. Their existing quality/OLE fields remain untouched.

Only Keda 1/2/3 enter the existing quality enrichment branch. A Keda quality query/catalogue failure still saves valid production. If quality was not already measured, it is marked pending with null quality/OEE rather than inventing measurements. Existing measured shift quality is retained on a query failure. Keep your existing separate quality-recheck flow installed; `directQualitySettled:false` lets it revisit code-wise quality independently.

## What happens after the initial shift save

1. Require acknowledgement and locate the exact inserted/upserted document by the returned ID. A legacy result without an inserted ID may use the existing identity only if it finds exactly one document.
2. Acquire a five-minute MongoDB lease and mark `lineStats.codeWiseStatus:'pending'` before querying Influx. Store attempt count and last-attempt time.
3. Query the completed interval, device, shift and shift date stored in that document.
4. Calculate design/run/timeline/size totals from immutable event metadata. Do not borrow today's line settings to assign old production runs.
5. Require the final and highest cumulative counter to match the saved shift tile count. Recalculate m² using each event's tile size. Save the previous and calculated area in diagnostics, so a correction to an old last-size-only area is visible.
6. Atomically write the code-wise, size-wise and timeline fields and mark `codeWiseStatus:'complete'`. Match `_id`, lease token, saved count, production, base update timestamp, availability and performance so stale jobs cannot overwrite changed inputs. No upsert is used.
7. Verify `acknowledged:true` and `matchedCount:1` before emitting the existing report trigger.

It never inserts a new shift document. The upstream initial shift save must still work; this branch cannot repair a shift document that was never saved.

## Automatic reconciliation

**Reconcile missing code-wise production every minute** starts once 20 seconds after deployment, then every 60 seconds. It scans up to ten completed shifts per pass, at least 90 seconds after shift end, for:

- Missing `codeWiseProduction`;
- Empty code-wise arrays on a non-zero shift;
- `codeWiseStatus:'pending'` or `'retry'`.

This includes older missing shifts, not only jobs triggered after installation. Existing populated summaries without these pending/retry flags are left alone. Glaze/kiln/Keda line names use the current exact naming conventions.

On failure, persist `codeWiseStatus:'retry'`, `codeWiseLastError` and `codeWiseNextRetryAt`. Backoff starts at one minute and rises to one hour. Retry scans respect next retry time and lease ownership. If Node-RED stops mid-job, the persistent lease expires after five minutes and a later scan can reclaim it. If failure-status recording also fails, the existing lease still expires; no recursive error loop is created.

You can check MongoDB for `lineStats.codeWiseStatus:'retry'` to find unresolved shifts and inspect `lineStats.codeWiseLastError`. The new safe Debug node reports failures; the original result node receives confirmed saves.

## Stale readings and missing data

The observed isolated `4345 → 4344` reading is tolerated by holding the high-water value at 4345. It is recorded in `codeWiseDiagnostics.ignoredRollbacks` and bounded examples; later readings must resume and end at the saved shift total. A larger decrease, reset to zero or final lower reading is rejected and remains pending for review. A one-tile dip is not cryptographic proof of a stale sample, but this limited policy matches the observed case without silently treating arbitrary resets as harmless.

An empty Influx result for a non-zero shift, invalid timestamp/count or missing code/size metadata never overwrites valid totals with zero/Unknown. It remains retryable with a recorded error. Missing historical metadata cannot be reconstructed reliably by this flow; manual review or restored source data is required.

Stable per-change `productionRunId` generation is a separate telemetry improvement. This calculator retains event run IDs and still separates different design codes and sizes, even if an old run ID was reused. It cannot invent an earlier run identity from mutable current settings.

## Limits

No implementation can guarantee recovery if MongoDB never saved the shift, Influx events are permanently missing, event tags/counts are corrupt, or retention deletes events before recovery. This implementation makes enrichment failures persistent and retries recoverable cases rather than silently dropping them. It does not change or deduplicate the upstream initial `insertOne` save.

If many old shifts require backfill, the scan will issue up to ten Influx queries per minute plus new shift-end work. Adjust the `limit:10` in the retry-scan function if your server needs a smaller batch. Keep source-data retention long enough for repairs and monitor retry counts.

## Tests

```sh
node node-red/test-reliable-codewise.mjs
```

Mocked tests cover Glaze without any quality registry access, exact-ID saves, acknowledgement checks, no repeated completion, stale one-tile events, missing/empty/bad events, durable backoff, old-shift discovery, Keda catalogue-failure fallback, successful Keda routing, concurrent base changes and lease-expiry recovery. No live MongoDB writes or Telegram messages were sent while building/testing the flow.
