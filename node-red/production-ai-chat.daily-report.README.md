# Ruhana: Daily Report tool

Built from the attached current production AI chat export. Import `production-ai-chat.daily-report.patch.flow.json`, replacing these three matching function IDs:

- `4729824a10a95881` — Authenticate + tools
- `a4aa3b199eae51cc` — Validate + next data tool
- `7c5046e63d5db398` — Append tool result

Alternatively replace the attached selection using `production-ai-chat.daily-report.complete.flow.json`. Choose one import method; do not create a second HTTP endpoint. Original IDs, wires, HTTP nodes, existing tools, environment configuration and chart response format remain unchanged.

## New read-only tool

`get_daily_production_report({date:'2026-12-12'})` calls:

```http
GET /api/reports/daily-production?date=2026-12-12
```

The Daily Report API must already be deployed. `PRODUCTION_API_BASE_URL` is the same base used by the existing tools. The request forwards the existing trusted `x-ruhanex-user` and `x-ruhanex-role`; it does not create a privileged user or role. Admin and Manager accounts with an existing user header see the tool. A second execution-time guard prevents other roles from invoking it even if a tool call is injected. Do not expose the chat/report endpoint outside the existing authenticated trusted proxy.

The existing AI chat bearer check remains in place. OpenAI/chat credentials are not forwarded to data APIs. An existing `PRODUCTION_API_BEARER_TOKEN`, if configured, is still forwarded as before. Daily report requests have a 60-second timeout; other tools retain 30 seconds and the overall chat time/tool budgets remain unchanged. No new environment variables or API keys are needed.

## Answering behavior

Ruhana can use this single report for completed-day totals, design/size output, planned targets, Keda measured quality, A+LA+C, MTD quality and area, energy/tariff usage and differences, seven-day trends, and each line's five longest completed stop segments with entered reasons.

Production days are 06:00–06:00 Asia/Colombo. The tool rejects unfinished/active dates. “Latest completed day” is one day before the active production date, which matters before 06:00. Existing live/shift tools remain available for current-day questions.

Instructions explain that sorted output is measured quality-sensor output, input is separate counter area, first-quality m² is A+LA+C, quality is tile-weighted, MTD values end at the selected date, and quality changes are percentage points. Partial coverage flags and available-only comparisons are retained as evidence; normalisation adds concise warnings without changing quantities. Missing values are never fabricated or treated as assumed measured 100% quality. Totals and their breakdowns must not be added together.

The report data is handled by the existing source-attribution, caching, response-size guard and chart pipeline. Large responses still fail safely under the existing 150,000-character limit rather than silently dropping evidence.

## Try after deploying

- “Give me the daily production review for 12 December 2026.”
- “What were first quality and A+LA+C on 12 December?”
- “Show the seven-day sorted output trend ending 12 December.”
- “What were the five longest Kiln 1 stops on 12 December and their reasons?”
- “Compare day, peak and off-peak electricity usage for 12 December with the previous day.”

Use the normal signed-in chat as an Admin/Manager; no manual identity headers are needed from the browser. The three functions include identical toolkit additions because the existing flow embeds its toolkit in three places.

## Verification

```sh
node node-red/build-production-ai-daily-report.mjs <original-attachment-path>
node node-red/test-production-ai-daily-report.mjs <original-attachment-path>
```

Local mocked tests cover all toolkit copies, date/argument validation, role discovery and execution restrictions, existing identity forwarding, credential isolation, report normalisation, partial-data warnings, source evidence and unchanged existing tool definitions. No live OpenAI, Telegram or production HTTP calls were made; production deployment has not been performed by this task.
