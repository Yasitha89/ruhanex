# Refactored final shift-save selection

Built from the final attached export, retaining its actual node IDs and existing database, timer and Telegram connections.

## Import

- Recommended for an existing deployment: import `shift-save-refactored.patch.flow.json`, replacing matching IDs. It contains four changed existing nodes and seven restored error/retry nodes.
- Alternatively import `shift-save-refactored.complete.flow.json` to replace the entire attached selection. Do not install both as separate copies.
- Existing Mongo client `8120871193b8f276` and Influx configuration `eef122fda5340dac` must remain installed. Credentials/configuration nodes are deliberately excluded.
- Preserve the external wire from the one-second state machine to node `8a925c249dd7c218`, which was referenced but not included in the attachment. Telegram Link Out targets are also retained.
- Keep the separate Keda quality reconciliation flow installed. A failed quality query saves valid production and leaves quality for that reconciliation flow.

## Changes

1. The initial statistics function still calculates the same downtime, operating time, availability, performance, production and targets. Its commented-out alternative formulas and unused quality functions were removed. It now initializes quality directly, without including measured-quality query/calculation code that never runs at this stage.
2. Glaze and kiln quality initializes to assumed 100% without consulting the quality-device registry. This is an OLE convention, not a measured first-quality result. Output/quality sensor counts remain null. Only Keda 1/2/3 checks the registry; its existing pending/assumed/configuration-error behavior is retained.
3. The catalogue/query function now contains only the helpers it uses. The quality attachment function retains its category, output and production-run calculations, with unused query/registry helpers removed.
4. The attachment omitted the production retry Catch/status-save nodes. They are restored with scopes remapped to this export's actual IDs. Validation/Influx/Mongo failures now persist retry status/backoff and release the owned lease. If recording failure status also fails, a separate bounded handler reports that the lease can expire for later recovery.

Function source reduced from 88,971 to 67,660 characters (approximately 24%), including the restored error handlers. The one-second downtime/shift-boundary state machine is unchanged: rewriting that stateful logic would require separate telemetry replay validation.

## Save sequence

Timer/state machine → previous-shift stoppages → base statistics and quality initialization → initial Mongo shift save → exact-document read/lease → Influx production calculation → direct Glaze/kiln save or Keda quality attachment → confirmed Mongo update → existing Telegram report link.

The minute scanner separately recovers missing/pending/retry code-wise enrichments. Larger counter decreases, missing design/size tags and count disagreements remain explicit failures rather than guessed production.

The initial shift save still uses the existing insertOne node. This change does not introduce an idempotent base-summary upsert, a unique index, or recovery for a base document that never reached MongoDB. Persistent source-data loss and expired Influx retention cannot be repaired automatically.

## Validation

`node node-red/test-refactored-shift-save.mjs`

Tests exact-document writes, Glaze quality independence, stale one-tile readings, duplicate completion suppression, retry/backoff, missing historical enrichment, invalid/empty input, Keda quality failure, concurrent corrections, lease recovery and wiring.

`node node-red/test-shift-save-refactor-equivalence.mjs <original-attachment-path>`

Compares original/refactored initial KPIs and Keda registry cases, quality Flux text, measured category/run attachment and unchanged timer/database nodes.

All tests use local fixtures/mocks. No live database writes, deployment or Telegram messages were performed.
