# Duration-based Telegram downtime alerts

Replace the body of the existing **Assess downtime and deliver Telegram alerts** Function with `telegram-downtime-timed.function.txt`, or import `telegram-downtime-timed.patch.flow.json` and replace the matching node `6e21f2fc94fce42a`. Keep its four output connections, database switches, HTTP request nodes, snapshot source and poll timer. The patch is based on the supplied Function text, retaining its live-status checks, shift-boundary chaining, poll locks, persisted delivery leases/checkpoints, group approvals and private-recipient rules. It does not send any message during generation or testing.

## Settings

Configure these on the existing alert tab or in its environment:

| Variable | Default | Meaning |
| --- | --- | --- |
| `DOWNTIME_ALERT_ENABLED` | Existing setting | Must be `true` to run alerts |
| `DOWNTIME_ALERT_MINUTES` | `45` | First alert after this many continuous minutes for non-kiln lines |
| `DOWNTIME_ALERT_REPEAT_MINUTES` | `30` | Minimum time after a successful open-stop notification before the next follow-up |
| `DOWNTIME_ALERT_KILN_ENABLED` | `false` | Disables all kiln downtime notifications, including closure, until enabled |
| `DOWNTIME_ALERT_KILN_MINUTES` | `90` | Separate kiln first-alert threshold when enabled; change 90 to the desired value |
| `AI_DOWNTIME_SUPPRESS_REASONS` | `No Tiles` when unset | Comma-separated reasons excluded from open alerts, follow-ups and closure notifications; an explicitly empty value disables reason suppression |
| `TELEGRAM_GROUP_ONLY` | Existing setting | Set `true` to keep delivery restricted to approved groups |

Minute settings accept whole numbers 1–10080. Invalid supplied settings stop the poll with the existing bounded diagnostic. Polling determines the actual delivery time: a 45-minute threshold is eligible at 45 minutes and is delivered on the next successful poll. Follow-ups are measured from accepted/completed delivery, not from the original stop's half-hour boundaries. Reason edits and shift changes do not create extra early alerts. Stoppage chains spanning shift boundaries retain their original start time.

Both classified and unclassified stops are eligible unless their recorded reason matches `AI_DOWNTIME_SUPPRESS_REASONS`. Set it to `No Tiles`, or a comma-separated list such as `No Tiles,Planned cleaning`. Matching is exact after normalizing case, whitespace, underscores/hyphens and trailing sentence punctuation. It does not match an unrelated longer explanation containing those words. `AI_DOWNTIME_UNCLASSIFIED_ALERT_MINUTES` and `AI_DOWNTIME_PRIORITY_LINES` no longer determine eligibility in this updated Function.

Suppression is checked before the threshold or pending-delivery retry. It records the suppressed evidence and clears pending episode delivery state. If the reason changes to a non-suppressed issue, the existing duration rules resume; a fresh delivery revision avoids replaying cached text from a cancelled notification. Previously observed suppression is carried across a shift-boundary segment whose reason is blank and whose code has not changed. Stops currently matching a suppressed reason also produce no closure notification, even if an earlier alert was sent before the reason was changed. Already delivered messages are not deleted.

An eligible non-suppressed stop sends one closure notification after MongoDB and the runtime snapshot agree that it has ended. A short stop below threshold is silent unless an open alert had already been accepted under the previous policy. If a stop ended after threshold before the poll saw it open, a closure-only message is allowed. Kiln suppression applies to both open and closed notifications. Existing recipient lists and checkpoints are reused during delivery retries. Telegram acceptance followed by a crash before its database checkpoint may still cause a duplicate, as with the existing sender; there is no claim of exactly-once delivery across external systems.

## Message wording

Open-stop messages lead with the reason and then duration, for example: “Glaze Line 3 has stopped for belt tightening and adjustments on the turner. Current downtime is 45 minutes.” Follow-ups use “is still stopped”. The AI prompt avoids “the recorded reason”, “categorized as” and other administrative phrases, and omits redundant code categories when the reason already explains the stop. The deterministic fallback follows the same reason-first style. Alert thresholds, suppression and recipients are unchanged by this wording update.

AI no longer decides whether to send, suppress or defer. It only drafts concise natural English from recorded facts, rewriting operator wording and code labels without inventing causes, repairs or responsible people. Existing `OPENAI_API_KEY` and `OPENAI_MODEL` settings are reused. No configured model, a rejected response or invalid/empty text uses a deterministic plain-English fallback, so drafting alone does not suppress the alert. Keep the existing HTTP node configured to return unsuccessful responses to the same Function; an external Catch route that swallows transport errors will still prevent this Function from seeing that failed draft.

Default evidence fields are `reason,downtimeReason`, `downtimeType`, `machine,machineCode` and `downtimeCode`. Existing `AI_DOWNTIME_REASON_FIELDS`, `AI_DOWNTIME_TYPE_FIELDS` and `AI_DOWNTIME_MACHINE_FIELDS` override those defaults. Optional `AI_DOWNTIME_CODE_FIELDS` overrides the code field. Optional `AI_DOWNTIME_CODE_LABEL_FIELDS` reads a human-readable description (default `downtimeCodeDescription,downtimeDescription`). Otherwise underscores/hyphens in the code become spaces. Numeric/ambiguous codes cannot be reliably expanded into catalogue names without a supplied description; the model is instructed not to guess.

No new database collections, environment secrets or outgoing destinations are introduced. This change retains existing approved-group configuration and optional private delivery; it does not enable private messages if `TELEGRAM_GROUP_ONLY=true`. Existing partially delivered messages retain their original stored text; future drafts use the new wording instructions.

## Verification

`node node-red/test-telegram-downtime-timed.mjs` exercises the generated Function against mocked MongoDB, AI and Telegram responses: 44/45/75-minute boundaries, classified/blank/suppressed reasons, adjustable settings, disabled/re-enabled kilns, closure and closure-only cases, repeated polls, failed-send leases and context restart, shift boundaries, AI fallback, original output wiring and recipient restrictions. No real messages or API requests are made.

Regenerate with `node node-red/build-telegram-downtime-timed.mjs <attached-function.txt>`.
