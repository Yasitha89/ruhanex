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
  return lines.map(line => {
    const sizes = [...new Set((line.designs || []).map(design => {
      const dimensions = String(design.tileSize || '').toLowerCase().replace(/×/g, 'x').replace(/\s+/g, '').split('x');
      return dimensions.length === 2 && dimensions.every(v => /^\d+(?:\.\d+)?$/.test(v) && Number(v) > 0)
        ? dimensions.map(Number).join('×') : null;
    }).filter(Boolean))];
    return { ...line, tileSize: sizes.length === 1 ? sizes[0] : sizes.length > 1 ? 'Mixed sizes' : null, key: line.line, isLine: true,
    children: line.designs?.length ? line.designs.map((design, index) => ({ ...design,
      key: `${line.line}:${index}`, isLine: false })) : undefined };
  });
}
