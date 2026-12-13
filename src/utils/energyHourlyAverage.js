export function completedHourlyAverage(records, asOf) {
  const cutoff = typeof asOf === 'number' ? asOf : Date.parse(asOf);
  if (!Number.isFinite(cutoff)) return null;
  const values = records.filter(record => {
    const from = Date.parse(record.intervalStart), to = Date.parse(record.intervalEnd);
    return Number.isFinite(from) && Number.isFinite(to) && to >= from + 3600000 && from + 3600000 <= cutoff &&
      record.energyUsageKwh != null && Number.isFinite(Number(record.energyUsageKwh)) && Number(record.energyUsageKwh) >= 0;
  }).map(record => Number(record.energyUsageKwh));
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}
