# Telegram alerts for production design changes

## Verified save paths

| Frontend action | POST endpoint | Confirmed-save function | New output |
|---|---|---|---|
| Dashboard design selection without grade review | /api/line-design-code | Sync lineSettings design | 2 |
| Dashboard Keda design with grade review | /api/production/design-grade-change | Validate / save design and grade assignments atomically | 5 |
| Line Settings full save | /api/line-setting | Save line response + global | 2 |

ProductionLineDashboard.jsx chooses the design API based on grade review. Settings.jsx sends the full settings payload via saveLineSettings. The API wrappers are in src/api/settingsApi.js. The pasted export contains the first and third routes. The Keda function comes from keda-design-grade-change.complete.flow.json. Match your deployed version before replacing function bodies.

Catalogue changes (/api/design-codes), tile-size-only changes (/api/line-tile-size), grade catalogue edits, and the separate speed, box and grade-assignment actions do not assign a new line design. No frontend polling or chart events are used.

## Install and test

1. Back up your current Node-RED flows. Import **telegram-design-change.flow.json** once. This adds the sender tab and sample button only. Keep DESIGN_ALERT_MODE off or unset initially.
2. Use the existing TELEGRAM_BOT_TOKEN and ENERGY_REPORT_PRIVATE_ID. Set DESIGN_ALERT_PRIVATE_ID only to override the private destination. The bot must already be able to message that positive numeric ID. Deploy and click **TEST • private sample only**. It always uses synthetic data and private routing, including in group mode. Check Design alert status in Debug. Avoid full HTTP message debugging because the URL contains the bot token.
3. Open **telegram-design-change.functions.md**. Copy the matching JavaScript block into each existing Function node's On Message editor. Increase the output count as shown above. Keep all existing outputs connected, including Keda output 4 for HTTP responses. On each source tab add a Link Out in send mode targeting **Confirmed line design changes** on the Telegram tab. Wire only the new outputs to it. Both admin functions can share one Link Out. Deploy.
4. Set DESIGN_ALERT_MODE to private to send actual changes only to your private ID. Restart Node-RED after changing process environment variables. Verify on a planned change. A same-code save should be silent.
5. Set DESIGN_ALERT_MODE to group for all distinct approved groups in TELEGRAM_APPROVED_GROUP_IDS. This accepts up to 20 comma-separated negative IDs. A malformed list blocks group delivery. Set mode off to stop automatic alerts. ENERGY_REPORT_MODE is independent.

The combined **telegram-design-change.patch.flow.json** is an alternative for merging by node ID into an existing flow export. It contains the sender tab, replacement functions and Link Out nodes. Preserve the existing API tabs and MongoDB connections. Do not import both files or leave duplicate functions or senders. Ordinary editor import can assign new IDs, so the manual function procedure above is preferred.

## Behavior and limits

The timestamp is when the API handles the confirmed save, in Sri Lanka time. Messages begin with 🟢 and omit the username. The Keda path uses the checked MongoDB settings snapshot. The other paths compare the canonical saved code against the server's lineSettings cache before updating it. Run with a synchronized cache. Stale caches or concurrent writes on separate instances can misidentify a change. A first assignment is labeled Unassigned. The design-only path now rejects unconfirmed writes instead of updating the cache on a failed match.

Telegram is independent of the HTTP response. Only change details enter the alert branch. Delivery is best effort without retries. No Telegram credentials are included.

Regenerate from the original unpatched admin export using node node-red/build-telegram-design-change.mjs "path/to/export.json". The builder uses the repository Keda function if absent. Run node node-red/test-telegram-design-change.mjs for offline checks.

## Conversational alerts

Set OPENAI_API_KEY and OPENAI_MODEL as for the energy flow. Only placeholders and recent wording templates are sent for phrasing. The flow inserts the actual line, codes, and Colombo time locally. It avoids the last four exact templates per destination mode. Missing credentials, invalid or repeated wording and AI errors use rotating local sentences. The debug status includes ai. The private sample button exercises the same wording path.

When upgrading an existing alert installation, keep the three API hooks. Replace the sender tab with the updated standalone flow and reconnect the existing Link Outs to its Link In. Keep only one active sender.
