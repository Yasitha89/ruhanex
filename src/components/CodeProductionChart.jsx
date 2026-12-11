import { Card, Typography } from "antd";
import ReactECharts from "echarts-for-react";
import { codeActivityKey, codeProductionActivity, compareCodeProduction } from '../utils/codeProductionComparison';

export default function CodeProductionChart({ title, monthly, live, groups, monthLabel }) {
  const rows = compareCodeProduction(monthly, groups);
  const activity = codeProductionActivity(monthly, groups, live);
  const format = (value, digits = 1) => Number(value).toLocaleString("en-US", { maximumFractionDigits: digits });
  const escape = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const option = {
    animation: false,
    color: groups.map(group => group.color),
    grid: { left: 20, right: 18, top: 72, bottom: 28, containLabel: true },
    tooltip: {
      trigger: "axis",
      confine: true,
      axisPointer: { type: "shadow" },
      formatter: params => {
        const row = rows[params?.[0]?.dataIndex];
        if (!row) return '';
        return `<strong>${escape(row.designCode)} · ${escape(row.tileSize)}</strong><br/>` + groups.map(group => {
          const value = row.values[group.key];
          return `${escape(group.name)}: ${value == null ? 'No production recorded' : format(value, 2) + ' m²'}`;
        }).join('<br/>');
      },
    },
    legend: {
      type: "plain", top: 4, left: 20, itemWidth: 12, itemHeight: 10,
      data: [...groups.map(group => group.name), { name: 'Current', icon: 'circle', itemStyle: { color: '#22c55e' } }],
    },
    xAxis: {
      type: "category",
      data: rows.map((row) => `${row.designCode}\n${row.tileSize}`),
      axisTick: { show: false },
      axisLine: { lineStyle: { color: "#dbe3ee" } },
      axisLabel: { interval: 0, width: 76, overflow: "truncate" },
    },
    yAxis: {
      type: "value",
      max: ({ max }) => max > 0 ? Math.ceil(max * 1.2) : 1,
      name: "Production (m²)",
      nameGap: 18,
      splitLine: { lineStyle: { color: "#edf2f7" } },
    },
    series: [...groups.map(group => ({
      id: group.key,
      name: group.name,
      type: "bar",
      barMaxWidth: 16,
      barGap: '25%',
      barCategoryGap: '20%',
      itemStyle: { borderRadius: [4, 4, 0, 0] },
      data: rows.map(row => {
        const state = activity.get(codeActivityKey(group.key, row));
        // A temporary stop does not finish a design's production run.
        const producing = Boolean(state);
        const bothCurrent = groups.every(candidate => activity.has(codeActivityKey(candidate.key, row)));
        return { value: row.values[group.key], producing,
          itemStyle: { color: group.color, borderWidth: 0 },
          // Keep adjacent current labels from covering each other.
          label: {
            distance: 1,
            ...(producing && bothCurrent ? { align: group.key === groups[0].key ? 'right' : 'left' } : {}),
          },
        };
      }),
      label: {
        show: true, position: "top", fontSize: 11,
        formatter: ({ value, data }) => value == null ? '' :
          `${format(value, 0)}${data.producing ? '\n{current|●}' : ''}`,
        rich: { current: { color: '#22c55e', fontSize: 10, fontWeight: 600, lineHeight: 17 } },
      },
    })), {
      id: 'current-indicator', name: 'Current', type: 'scatter', data: [],
      itemStyle: { color: '#22c55e' }, silent: true, tooltip: { show: false },
    }],
  };

  return (
    <Card className="overview-chart-card" title={title} extra={<Typography.Text type="secondary">{monthLabel}</Typography.Text>}>
      {rows.length ? (
        <div
          className="overview-code-chart-scroll"
          role="region"
          aria-label={`${title} — latest production first; scroll horizontally to view all design codes`}
          tabIndex={0}
        >
          <ReactECharts
            option={option}
            replaceMerge={['series']}
            style={{ height: 280, width: "100%", minWidth: rows.length * 84 + 120 }}
          />
        </div>
      ) : (
        <div className="overview-empty">No code-wise production data</div>
      )}
    </Card>
  );
}
