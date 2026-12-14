# Manual Glaze backfill using the MongoDB count

Import `manual-codewise-backfill.mongodb-count.patch.flow.json` and replace the existing Function nodes with matching IDs:

- `rx_gbf_query`: Validate document / query original tile events
- `rx_gbf_calculate`: Validate events / rebuild code-wise production
- `rx_gbf_finish`: Preview or guarded _id update

Keep their existing wiring and your existing lookup date/shift settings. Run PREVIEW first, then APPLY SAVE for the same shift after checking the preview. The complete `manual-glaze1-codewise-backfill.flow.json` also includes the change, but its example lookup is still 2026-12-10 / 14-22; adjust that identity before using the complete example.

The saved MongoDB `tileCount` and `production` remain unchanged. An exact count match is processed normally. If MongoDB has one additional tile, the repair allocates it to the last event that increased the production count, using that event's design, size and run metadata. This is an allocation assumption, not recovered telemetry. A final duplicate event with changed metadata does not change that choice. If Influx has one extra tile, the final cumulative count is clipped to the saved MongoDB total. Larger differences, missing metadata, unresolved rollbacks, mismatching rebuilt square metres and existing nonempty code-wise data still block saving.

`codeWiseBackfill` and `codeWiseDiagnostics` record the MongoDB count source, original Influx maximum/last reading, adjustment count and allocation basis. Successful saves set `codeWiseStatus` to `complete` and clear obsolete retry/error/lease fields so the Daily Report can display the repaired data. Active automatic rebuilds are rejected; the save compares the original lease token and shift values and requires an acknowledged single-document match. No new shift document, telemetry event or Telegram report is created.

Validation: `node node-red/test-manual-glaze-codewise-backfill.mjs`. Tests use mocked events/database replies and include 10,316 recorded versus 10,317 saved, clipping, duplicate metadata, square-metre mismatch and active lease cases.
