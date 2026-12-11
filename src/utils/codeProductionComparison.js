function productIdentity(row) {
  const designCode = String(row?.designCode || '').trim().toUpperCase() || 'Unknown';
  const rawSize = String(row?.tileSize || '').trim();
  const size = /^(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)$/i.exec(rawSize);
  const tileSize = size ? `${Number(size[1])}x${Number(size[2])}` : rawSize || 'Unknown';
  return { designCode, tileSize };
}

export const codeActivityKey = (groupKey, row) => JSON.stringify([groupKey, ...Object.values(productIdentity(row))]);

// Current selection comes from the live overview data. Monthly counters alone
// can only identify recent shift activity, not confirm the line is still running.
export function codeProductionActivity(monthly, groups, live = {}) {
  const activity = new Map();
  const priority = { 'current-shift': 1, selected: 2, running: 3 };
  for (const group of groups) for (const line of group.lines) {
    const summary = monthly?.[line];
    if (!summary?.currentShift) continue;
    const current = productIdentity(live?.[line]);
    const selected = current.designCode !== 'Unknown' && current.tileSize !== 'Unknown';
    let product, kind;
    if (selected) {
      product = current;
      const status = String(live[line].shiftStatus || live[line].lineStatus || live[line].status || '').toLowerCase();
      kind = status === 'running' ? 'running' : 'selected';
    } else {
      const rows = (Array.isArray(summary.codeWiseProduction) ? summary.codeWiseProduction : [])
        .filter(row => Number(row?.currentShiftTileCount) > 0 || Number(row?.currentShiftProduction) > 0);
      rows.sort((a, b) => {
        const timeA = Date.parse(a.lastProducedAt), timeB = Date.parse(b.lastProducedAt);
        if (Number.isFinite(timeA) && Number.isFinite(timeB) && timeA !== timeB) return timeB - timeA;
        return (Number(b.sequence) || 0) - (Number(a.sequence) || 0);
      });
      if (!rows.length) continue;
      product = rows[0]; kind = 'current-shift';
    }
    const key = codeActivityKey(group.key, product), previous = activity.get(key);
    const lines = previous?.lines || [];
    activity.set(key, { kind: previous && priority[previous.kind] > priority[kind] ? previous.kind : kind, lines: [...lines, line] });
  }
  return activity;
}

export function compareCodeProduction(monthly, groups) {
  const totals = new Map();
  const shiftTime = (date, shift) => /^\d{4}-\d{2}-\d{2}$/.test(date || '') && /^(06-14|14-22|22-06)$/.test(shift || '')
    ? Date.parse(`${date}T${shift.slice(0, 2)}:00:00+05:30`) : NaN;
  for (const group of groups) {
    for (const line of group.lines) {
      const source = monthly?.[line]?.codeWiseProduction;
      for (const row of Array.isArray(source) ? source : []) {
        const value = Number(row?.totalProduction);
        if (!Number.isFinite(value) || value <= 0) continue;
        const { designCode, tileSize } = productIdentity(row);
        const key = JSON.stringify([designCode, tileSize]);
        if (!totals.has(key)) totals.set(key, { designCode, tileSize, values: Object.fromEntries(groups.map(item => [item.key, null])), total: 0, latestTime: -Infinity, latestOrder: 0 });
        const item = totals.get(key);
        item.values[group.key] = (item.values[group.key] || 0) + value;
        item.total += value;
        const times = [row.lastProducedAt, row.endTime, row.firstProducedAt, row.startTime].map(value => Date.parse(value)).filter(Number.isFinite);
        const fallback = shiftTime(row.firstShiftDate, row.firstShift);
        if (Number.isFinite(fallback)) times.push(fallback);
        if (Number(row.currentShiftProduction) > 0) {
          const current = monthly[line]?.currentShift;
          const currentTime = shiftTime(current?.shiftDate, current?.shift);
          if (Number.isFinite(currentTime)) times.push(currentTime);
        }
        const latestTime = times.length ? Math.max(...times) : -Infinity;
        const order = Number(row.sequence) || Number(row.firstShiftSequence) || 0;
        if (latestTime > item.latestTime) { item.latestTime = latestTime; item.latestOrder = order; }
        else if (latestTime === item.latestTime) item.latestOrder = Math.max(item.latestOrder, order);
      }
    }
  }
  return [...totals.values()]
    .sort((a, b) => (a.latestTime === b.latestTime ? 0 : a.latestTime > b.latestTime ? -1 : 1) || b.latestOrder - a.latestOrder || a.designCode.localeCompare(b.designCode) || a.tileSize.localeCompare(b.tileSize, undefined, { numeric: true }))
    .map(({ designCode, tileSize, values, total }) => ({ designCode, tileSize, values, total }));
}
