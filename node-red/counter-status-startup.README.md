# Counter status after a server restart

## Cause in the attached flow

`ALL Counter Status` subscribes immediately, but `Startup: Load MongoDB Config` waits two seconds before loading the registry. `Update Sensor Status` currently returns when `global.counterConfig[id]` is missing, discarding the retained MQTT status. It has no queue or subsequent replay. The unnamed one-second startup Inject sends no status topic and is ignored by the topic regex. After valid telemetry starts, `Process ALL Counters` updates `lastSeen` but does not change `sensorStatus`, so an Unknown/Offline status can persist. Redeployment can resubscribe after configuration is ready, causing the broker's retained status to be accepted.

The quality flow explicitly stores `qualityPendingStatus` before `devicesReady` and replays it using a five-second Inject. This is why it does not have the same startup ordering problem. The existing counter runtime initializer already preserves sensorStatus and lastSeen; that preservation alone cannot recover a status discarded before configuration loads.

## Install

Import `counter-status-startup.patch.flow.json` and replace these three existing nodes on the **Counters** tab:

1. `e7854d62c23ddcbf`: **Update Sensor Status**
2. `5b2940b2f4f1eace`: **Process ALL Counters**
3. `1147be3541d4e79b`: the unnamed startup Inject, now **Release buffered counter status after config loads**

Keep their original wiring. The Inject must be on the same tab as the status handler and runtime counters because they share flow context. It runs once after one second and every five seconds thereafter; it only drains pending statuses and emits nothing when empty. No broker, MongoDB or Influx configuration node is included.

The updated handler parses and buffers the latest valid status per device before checking registry readiness. Once `counterConfigReady=true`, it applies known enabled devices to the existing `flow.counters` object without altering production counts, raw-count baselines, boot IDs or lastSignal. Unknown/disabled devices are not activated. Invalid statuses do not overwrite a valid state. The pending map is limited to 1,000 devices.

The processor change adds only `sensorStatus='Online'` and `lastTelemetrySeen=now` after existing telemetry validation. A valid heartbeat confirms connectivity even when no tiles are produced; it does not update `lastSignal` without a positive delta. Earlier buffered status cannot overwrite a newer telemetry observation. A retained Online status sets sensorStatus but is not treated as a fresh telemetry/production timestamp; its reception time is stored separately as statusObservedAt.

Existing MQTT status input (`RX-CNT/+/status`, retained handling enabled), database restore, count calculations, status debug/history wiring, quality sensor flow and frontend are retained. This is event handling, not another database polling query. No new environment variables are needed.

After deploying, restart Node-RED during an appropriate operating window and check that the registry loads, buffered statuses are applied within five seconds, and valid counter telemetry confirms Online without another deployment. A device truly offline should still report Offline through its MQTT status/LWT; this patch does not override that with stored database history. A broker-retained Online value remains only the broker's last reported status until fresh telemetry is received.

Validation: `node node-red/test-counter-status-startup.mjs`. The tests mock startup-before-config ordering, parsed status variants, latest-message replay, delayed retained statuses, counter preservation, heartbeat connectivity, real count deltas, disabled/unknown devices and output wiring. They do not connect to a broker, write databases or restart services.

Regenerate with `node node-red/build-counter-status-startup-fix.mjs <attached-counter-flow.json>`.
