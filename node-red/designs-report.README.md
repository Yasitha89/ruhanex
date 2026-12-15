# Monthly Designs Report

Import `designs-report.complete.flow.json` as a new tab. Select the existing MongoDB connection `8120871193b8f276` on **Read saved monthly shift designs / quality**. It adds one read-only endpoint, without replacing the Daily Report:

```text
GET /api/reports/designs?month=2026-12
```

The frontend uses the existing authenticated `/api` base, so the browser request is `/api/api/reports/designs?month=2026-12`, consistent with other reports. Admin and Manager accounts are permitted. Existing proxy/session authorization forwards verified `X-Ruhanex-User` and `X-Ruhanex-Role`; this flow does not accept a frontend-selected role or create sessions. The repository gateway already permits Manager GET requests. No new secrets or authentication configuration are needed for that gateway.

## Data and month definition

One projected MongoDB `shifts.find` reads the selected production month by `lineStats.shiftDate`, including Glaze, Kiln and Keda lines. A 22–06 shift belongs to the date it started, so the last night shift of a month finishes in the next calendar month. Only completed saved shifts are included. The current open shift is excluded; `through` shows the latest saved shift end included. Refresh after new shift summaries are saved. This API does not query raw Influx data or calculate live current-shift counts.

Designs are grouped by trimmed design code plus normalized size, e.g. `60 x 30` and `60×30` become `60x30`. Matching codes and sizes are combined across lines/runs in the selected month. Green and kiln m² come from completed `codeWiseProduction` entries. Rows whose code-wise status is pending/retry are not used as finished green/kiln breakdowns. Green start/last-produced timestamps use the earliest/latest recorded tile timestamps from code-wise entries and timelines; a last-produced timestamp is not proof the design has permanently finished, and shift boundary timestamps are never substituted for missing actual event times.

Keda sorted output comes from measured quality output, not its input counter. The preferred source is saved `qualitySummary.gradeSegments` plus `qualityCatalogueSnapshot`. This reconstructs historical classification without consulting today's catalogue, supports changed box factors/grade assignments and allows individual grade expansion. Older summaries fall back to measured `codeWiseProduction[].qualityDetails` when grade snapshots are absent. The sources are alternatives, not added together. Assumed/no-sensor quality is excluded. Missing departmental quantities or unmeasured quality stay null, displayed as a dash; absence is not represented as zero or 100% quality.

The first/normal/cut/other percentages use actual summed tile counts as the denominator. Other includes grade 0 undetected tiles and unclassified grades. Sorted output m² and first-quality output m² multiply each design's own tile area in cm by its quality tile count. Best/worst rankings compare first-quality fractions among measured designs within each size; no unmeasured design is ranked. Equal fractions use measured tile volume, then code name, as deterministic tie breakers. There is no hidden minimum-volume cutoff.

## Frontend

Reports → **Designs Report** (`/designs_report`) is available to Admin and Manager accounts. It has a month picker and refresh, with four summary tiles:

1. Unique design-code count, with code/size combinations and size count.
2. Highest first-quality design in each size.
3. Lowest first-quality design in each size.
4. Overall tile-weighted first quality, A+LA+C m² and sorted-output m².

Each size has its own searchable design selector and table with green start/last-produced times, green/kiln/sorted m², and first/normal/cut/other progress bars. Individual grade number/name/category/boxes/tiles can be expanded where saved snapshots exist. Per-size selectors filter that table; monthly summary tiles continue to describe the whole month. On mobile, metric cards stack and tables scroll horizontally within their sections.

## Response

Top-level fields are `success`, `month`, `timezone`, `source`, `coverage`, `through`, `asOf`, `totals`, `sizes` and `diagnostics`. `totals` includes design counts, department m², first-quality m² and category tile totals. Each `sizes[]` item has `tileSize`, `best`, `worst` and `designs[]`. Design rows include all table fields, category counts, `qualityAvailable` and optional individual `grades[]`.

The query is capped at 3,000 documents and excludes unused large nested fields by projection. Excessive results, duplicate saved line/date/shift documents and invalid identities return a safe 503 instead of double-counted figures. Invalid/future month input returns 400, missing identity 401, and unauthorized role 403. No MongoDB writes, indexes or collection migrations are performed.

## Validation

```text
node node-red/build-designs-report.mjs
node node-red/test-designs-report.mjs
node tests/designs-report.test.mjs
```

Tests use mocks and cover size normalization, cross-line code grouping, monthly dates, missing data, completed/open shifts, snapshot/fallback exclusivity, weighted quality and rankings, grade 0/unclassified, authentication, duplicate rejection and generated function execution. They do not query the production databases.
