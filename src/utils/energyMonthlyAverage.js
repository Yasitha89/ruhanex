import { apiTimeToColombo } from './energyTime.js';

export function completedMonthlyAverage(records, asOf) {
  if (asOf == null) return null;
  const cutoff = apiTimeToColombo(asOf);
  if (!cutoff.isValid()) return null;
  const months = new Map(), expectedIds = [1, 3, 5];
  for (const row of records) {
    if (row.panel !== 'ATS1' || !expectedIds.includes(Number(row.device_id))) continue;
    const from = apiTimeToColombo(row.intervalStart), to = apiTimeToColombo(row.intervalEnd);
    if (!from.isValid() || !to.isValid() || from.year() !== cutoff.year()) continue;
    if (cutoff.year() === 2026 && ![9, 10].includes(from.month())) continue;
    const monthStart = from.startOf('month'), monthEnd = monthStart.add(1, 'month');
    if (from.valueOf() !== monthStart.valueOf() || to.valueOf() < monthEnd.valueOf() || monthEnd.isAfter(cutoff)) continue;
    const key = from.format('YYYY-MM'), group = months.get(key) || { meters: new Map(), invalid: false };
    const id = Number(row.device_id), value = row.energyUsageKwh;
    if (group.meters.has(id) || value == null || !Number.isFinite(Number(value)) || Number(value) < 0) group.invalid = true;
    group.meters.set(id, Number(value));months.set(key, group);
  }
  const values = [...months.values()].filter(group => !group.invalid && expectedIds.every(id => group.meters.has(id)))
    .map(group => [...group.meters.values()].reduce((sum, value) => sum + value, 0));
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}
