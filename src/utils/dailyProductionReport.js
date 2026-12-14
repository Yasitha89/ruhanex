export function latestCompletedProductionDate(now = Date.now()) {
  // Date of active 06:00–06:00 production day, minus one day.
  return new Date(now + 330 * 60000 - 6 * 3600000 - 86400000).toISOString().slice(0, 10);
}
export const reportNumber = (value, digits = 2) => value != null && Number.isFinite(Number(value))
  ? Number(value).toLocaleString('en-US', { maximumFractionDigits: digits }) : '—';

export function reportChange(value, lowerIsBetter = false) {
  if (value == null || !Number.isFinite(Number(value))) return null;
  const n = Number(value);
  return { value: Math.abs(n), symbol: n > 0 ? '▲' : n < 0 ? '▼' : '•',
    tone: n === 0 ? 'neutral' : (lowerIsBetter ? n < 0 : n > 0) ? 'positive' : 'negative' };
}

export function dailyLineRows(lines) {
  const sizeLabel = row => {
    const sizes = [...new Set((row.designs || []).map(design => {
      const dimensions = String(design.tileSize || '').toLowerCase().replace(/×/g, 'x').replace(/\s+/g, '').split('x');
      return dimensions.length === 2 && dimensions.every(v => /^\d+(?:\.\d+)?$/.test(v) && Number(v) > 0)
        ? dimensions.map(Number).join('×') : null;
    }).filter(Boolean))];
    return sizes.length === 1 ? sizes[0] : sizes.length > 1 ? 'Mixed sizes' : null;
  };
  const designs = (rows, key) => rows?.length ? rows.map((design, index) => ({ ...design,
    key: `${key}:design:${index}`, isLine: false, isShift: false })) : undefined;
  const shiftOrder = ['06-14', '14-22', '22-06'];
  return lines.map(line => {
    return { ...line, tileSize: sizeLabel(line), key: line.line, isLine: true, isShift: false,
      children: Array.isArray(line.shifts) ? [...line.shifts]
        .sort((a, b) => shiftOrder.indexOf(a.shift) - shiftOrder.indexOf(b.shift))
        .map(shift => ({ ...shift, line: line.line, tileSize: sizeLabel(shift), key: `${line.line}:${shift.shift}`,
          isLine: false, isShift: true, children: designs(shift.designs, `${line.line}:${shift.shift}`) }))
        : designs(line.designs, line.line) };
  });
}

export function departmentDowntimeDetails(title, lines) {
  const round = n => Math.round((n + Number.EPSILON) * 100) / 100;
  const top = groups => groups.flatMap(group => group.longestDowntimes || [])
    .sort((a, b) => b.durationMinutes - a.durationMinutes || a.from.localeCompare(b.from)).slice(0, 5);
  const sum = (groups, field) => groups.length && groups.every(group => group[field] != null)
    ? round(groups.reduce((n, group) => n + group[field], 0)) : null;
  const longestDowntimes = top(lines);
  return { line: title, isDepartment: true, longestDowntimes,
    totalDowntimeMinutes: sum(lines, 'totalDowntimeMinutes'),
    topFiveMinutes: round(longestDowntimes.reduce((n, stop) => n + stop.durationMinutes, 0)),
    downtimesByType: Object.fromEntries(['planned', 'unplanned'].map(type => {
      const groups = lines.map(line => line.downtimesByType?.[type]);
      if (groups.some(group => !group)) return [type, null];
      const stops = top(groups);
      return [type, { longestDowntimes: stops, totalDowntimeMinutes: sum(groups, 'totalDowntimeMinutes'),
        topFiveMinutes: round(stops.reduce((n, stop) => n + stop.durationMinutes, 0)) }];
    })),
  };
}
