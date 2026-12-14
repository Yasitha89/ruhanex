# Shift saving: MongoDB-count reconciliation

Import `shift-save.mongodb-count.patch.flow.json` into the attached flow and replace **Calculate validated code-wise production / Keda quality only** (`709bdc5d91712bf6`). Preserve its three existing output connections: production Mongo update, Keda catalogue read, and Keda quality attachment. This patch uses the actual ID from the attached flow, not IDs from older generated examples. No extra nodes, queries or configuration nodes are required.

The automatic post-save/retry calculation now reconciles a difference of exactly one tile with `codeWiseJob.doc.lineStats.tileCount`. A missing final tile is allocated to the last event that increased the production count, retaining its design, size and run. An extra final Influx tile is clipped from the last production run. This is an audited allocation assumption; no telemetry is invented or written to Influx. Original Influx maximum/last count, adjustment, design, size and allocation basis are persisted in `lineStats.codeWiseDiagnostics`.

When adjusting a count, rebuilt square metres must agree with the saved MongoDB production within the existing 0.011 m² rounding tolerance. The saved MongoDB count and production are preserved. Larger gaps, missing design/size metadata, counter resets and unresolved final rollbacks still fail and use the existing retry handling. Exact-count calculations keep their previous behaviour. A completed repair is marked `codeWiseStatus:'complete'`. Exact document, version and lease predicates, Keda quality routing/fallback and acknowledgement-before-Telegram behaviour remain unchanged. The patch does not send messages by itself.

The attached file contains only the post-save enrichment segment; keep the upstream saved-document lookup/lease and retry handlers deployed in the surrounding flow. Previously failed eligible shifts are picked up by that existing retry mechanism according to their scheduled retry time.

Generate from the supplied attachment with `node node-red/build-attached-shift-save-mongodb-count.mjs <attachment.json>`. Validate with `node node-red/test-shift-save-mongodb-count.mjs` and `node node-red/test-reliable-codewise.mjs`.
