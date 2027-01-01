# Midnight CEB Telegram report

Import **telegram-daily-energy.flow.json** once into Node-RED. This creates a separate tab and leaves the shift report alone. The flow uses the existing InfluxDB input node type and configuration from the daily production report. Check that **Two calendar days • ATS1** points to the correct InfluxDB 2 connection (configuration ID `eef122fda5340dac`, organization Ruhanex, bucket energy_monitoring). Select the existing connection manually if the import shows a missing configuration.

## Private trial

1. Start a direct conversation with the existing bot and send /start. Use your own verified positive numeric chat ID from the existing bot registration. Do not use a phone number or username.
2. Set these variables in the Node-RED runtime environment. Keep credentials out of exported flows. Restart the runtime after changing its environment.

| Variable | Value |
| --- | --- |
| TELEGRAM_BOT_TOKEN | Existing Telegram bot credential |
| ENERGY_REPORT_PRIVATE_ID | Your positive chat ID |
| ENERGY_REPORT_MODE | off for manual testing, private for midnight messages to you, group for scheduled group delivery |
| OPENAI_API_KEY | Existing OpenAI credential for AI wording |
| ENERGY_RATE_DAY | Day rate in LKR per kWh |
| ENERGY_RATE_PEAK | Peak rate in LKR per kWh |
| ENERGY_RATE_OFF_PEAK | Off-peak rate in LKR per kWh |
| OPENAI_MODEL | Existing Responses API text model used by production AI chat |

3. Deploy and click **TEST • private only**. This sends a real private message for the last completed Sri Lankan calendar day even in group mode. It explicitly permits private testing independently of the shift bot's TELEGRAM_GROUP_ONLY flag. Leave the private ID unset to block private sends.
4. Check **Energy report status** in Debug. Confirm delivered is true, destination is private and ai is true for AI wording. Compare the figures against Energy Overview for the matching date. Avoid debugging full HTTP messages because they contain credentials.
5. Run with mode private for a midnight trial. Review TELEGRAM_APPROVED_GROUP_IDS before enabling group mode. Every distinct approved group receives the report. Use up to 20 comma-separated negative IDs. An empty or invalid list blocks group delivery. Check the bot can post in every listed group, then change ENERGY_REPORT_MODE to group and restart. Set mode off to stop scheduling.

## Calculations and operational limits

Enter each rate as a nonnegative decimal without currency symbols or thousands separators. Restart Node-RED after changing runtime environment variables. The flow multiplies each tariff's unrounded kWh by its configured rate and displays the sum to two decimal places. The daily energy charge excludes taxes, fixed charges, demand charges and other adjustments. Current rates apply even when testing a past day. Missing or invalid rates leave consumption visible and mark the charge unavailable.

The clock checks every minute and starts the query at 00:00 Asia/Colombo regardless of host timezone. Delivery follows the query and AI response. The two calendar days end at that midnight, exclusive. The production meeting report starts at 06:00, so its numbers can differ. This report covers energy only.

One Flux read sums nonnegative energy_increment_kwh values for ATS1 devices 1, 3 and 5. Each half-hour belongs to Day 05:30–18:30, Peak 18:30–22:30 or Off-peak 00:00–05:30 plus 22:30–24:00. Changes are relative to the preceding calendar day. No percentage is shown for a zero baseline. Displayed values are rounded independently.

Missing half-hour buckets in the reported day suppress delivery and produce a debug notice. A missing comparison day suppresses comparisons only. A populated bucket does not guarantee all individual readings arrived. Late readings can affect midnight totals. There is no automatic backfill or retry. Check the destination before manually following up. Duplicate scheduled attempts are suppressed per date in flow context, which can reset on restart. Run one scheduler instance.

When configured, OpenAI receives the daily total and comparison for the opening sentences. The flow inserts calculated figures locally. Missing credentials, a failed AI call or unexpected formatting trigger a standard introduction. Telegram receives the completed report. No credentials are bundled.

## Local checks

Run `node node-red/build-telegram-daily-energy.cjs` to regenerate the import after editing the builder. Run `node node-red/test-telegram-daily-energy.mjs` for offline tests with simulated readings and API responses. These tests do not execute Flux or contact any service.
The introduction avoids the last five opening phrases stored in Node-RED flow context. Private and group messages keep separate histories. Repeated or invalid AI wording uses one of six rotating alternatives. Memory-only history resets on restart.
