import { apiTimeToColombo } from './energyTime.js';

export const MONTHLY_ENERGY_TARIFFS = [
  { key: 'day', name: 'Day', start: '05:30', end: '18:30', color: '#16a34a' },
  { key: 'peak', name: 'Peak', start: '18:30', end: '22:30', color: '#f59e0b' },
  { key: 'offPeak', name: 'Off-peak', start: '22:30', end: '05:30', color: '#6366f1' },
];

export function monthlyTariffRequest(tariff, reference = Date.now()) {
  const now = apiTimeToColombo(reference);
  return { panel: 'ATS1', deviceIds: [1, 3, 5], fromTime: now.startOf('month').toISOString(),
    toTime: now.toISOString(), interval: '1d', dailyStart: tariff.start, dailyEnd: tariff.end };
}

export function tariffDayHasStarted(date, tariff, reference = Date.now()) {
  const now = apiTimeToColombo(reference), today = now.format('YYYY-MM-DD');
  if (date < today) return true;
  if (date > today) return false;
  const minutes = clock => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
  // Calendar-day off-peak includes midnight–05:30 as well as 22:30–midnight.
  const start = tariff.start > tariff.end ? 0 : minutes(tariff.start);
  return now.hour() * 60 + now.minute() >= start;
}

export function readMonthlyTariffTotal(response) {
  if (response?.success !== true) throw new Error(response?.error || response?.message || 'Tariff data unavailable.');
  if (!response.dailyWindow) throw new Error('Energy API must support daily_start and daily_end tariff filtering.');
  const meters = response.byMeter;
  if (!Array.isArray(meters) || [1, 3, 5].some(id => !meters.some(m => m.panel === 'ATS1' && Number(m.device_id) === id && m.hasData === true))) {
    throw new Error('One or more factory meters have no recorded consumption for this period.');
  }
  const total = response.totalEnergyUsageKwh;
  if (typeof total !== 'number' || !Number.isFinite(total) || total < 0) throw new Error('Tariff consumption unavailable.');
  return total;
}

export function readMonthlyTariffSeries(response, reference = Date.now()) {
  if (response?.success !== true || !response.dailyWindow || !Array.isArray(response.data)) throw new Error('Daily tariff data unavailable; the API must support daily window filtering.');
  const now = apiTimeToColombo(reference), first = now.startOf('month'), days = new Map(), seen = new Set();
  for (const row of response.data) {
    if (row.panel !== 'ATS1' || ![1, 3, 5].includes(Number(row.device_id))) continue;
    const time = apiTimeToColombo(row.intervalStart);
    if (!time.isValid()) throw new Error('Invalid tariff interval timestamp.');
    if (time.isBefore(first) || time.isAfter(now)) continue;
    if (typeof row.energyUsageKwh !== 'number' || !Number.isFinite(row.energyUsageKwh) || row.energyUsageKwh < 0) continue;
    const identity = `${row.panel}:${row.device_id}:${row.intervalStart}:${row.intervalEnd}`;
    if (seen.has(identity)) throw new Error('Duplicate tariff energy interval.');
    seen.add(identity);
    const date = time.format('YYYY-MM-DD'), meters = days.get(date) || new Map();
    meters.set(Number(row.device_id), (meters.get(Number(row.device_id)) || 0) + row.energyUsageKwh);
    days.set(date, meters);
  }
  return Array.from({ length: now.date() }, (_, index) => {
    const date = first.add(index, 'day').format('YYYY-MM-DD'), meters = days.get(date);
    return { date, value: meters?.size === 3 ? [...meters.values()].reduce((sum, n) => sum + n, 0) : null };
  });
}
