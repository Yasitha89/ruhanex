const time = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Colombo', hour: '2-digit', minute: '2-digit', hour12: false,
});
const timestamp = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Colombo', day: '2-digit', month: 'short',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
});
export const shiftClock = value => time.format(value);

export function designChanges(timeline) {
  if (!Array.isArray(timeline)) return [];
  const runs = timeline.map(run => ({
    code: String(run?.designCode ?? '').trim(),
    at: Date.parse(run?.startTime),
  })).filter(run => run.code && !/^unknown$/i.test(run.code) && Number.isFinite(run.at))
    .sort((a, b) => a.at - b.at);
  return runs.flatMap(({ code, at }, i) => {
    const previous = runs[i - 1]?.code;
    return previous && previous !== code ? [{ previous, code, at }] : [];
  });
}

// Keep markers independent of the quality metrics toggled in the legend.
export function designMarkerSeries(changes) {
  return {
    type: 'line', data: [], showSymbol: false, z: 6,
    markLine: {
      silent: false, symbol: 'none', animation: false,
      lineStyle: { type: 'dashed', color: '#f97316', width: 2 },
      label: {
        position: 'end', color: '#9a3412', backgroundColor: '#fff7ed',
        padding: [2, 4], borderRadius: 3, fontSize: 11, fontWeight: 600,
      },
      data: changes.map(({ previous, code, at }) => ({
        xAxis: at,
        label: { formatter: () => code },
        tooltip: {
          trigger: 'item', confine: true,
          formatter: () => '<b>Design code changed</b><br/>' +
            timestamp.format(at) + ' · Sri Lanka<br/>' +
            [previous, code].map(value => value.replace(/&/g, '&amp;')
              .replace(/</g, '&lt;').replace(/>/g, '&gt;')).join(' → '),
        },
      })),
    },
  };
}
