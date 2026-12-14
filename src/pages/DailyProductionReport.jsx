import { useEffect, useState } from 'react';
import { Alert, Button, Card, DatePicker, Empty, Modal, Progress, Segmented, Skeleton, Table, Tag, Tooltip } from 'antd';
import { ReloadOutlined, UnorderedListOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import ReactECharts from 'echarts-for-react';
import { getDailyProductionReport } from '../api/dailyProductionReportApi';
import { formatColomboApiTime } from '../utils/energyTime';
import { dailyLineRows, departmentDowntimeDetails, latestCompletedProductionDate, reportChange, reportNumber as fmt } from '../utils/dailyProductionReport';
import './DailyProductionReport.css';

const percent = value => value == null ? '—' : `${fmt(value)}%`;
function Change({ value, lowerIsBetter = false, unit = '%', caption = 'vs previous day', differenceKwh }) {
  const change = reportChange(value, lowerIsBetter);
  if (!change) return null;
  return <span className={`daily-change ${change?.tone || 'neutral'}`}>
    {change ? `${change.symbol} ${fmt(change.value)}${unit}` : 'Comparison unavailable'}
    {differenceKwh != null && ` (${differenceKwh > 0 ? '+' : differenceKwh < 0 ? '−' : ''}${fmt(Math.abs(differenceKwh))} kWh)`}
    {change && caption && <small> {caption}</small>}
  </span>;
}

function Sparkline({ trend = [], tone, title }) {
  const values = trend.map(point => point.value);
  if (!values.some(v => v != null && Number.isFinite(v))) return null;
  const color = { green: '#16a34a', kiln: '#3b82f6', sorted: '#0891b2', quality: '#6366f1' }[tone];
  const option = {
    animation: false, grid: { left: 2, right: 2, top: 0, bottom: 13 },
    xAxis: { type: 'category', data: trend.map(point => point.date),
      axisLine: { show: false }, axisTick: { show: false },
      axisLabel: { interval: 0, fontSize: 9, color: '#8390a2', margin: 3,
        formatter: value => dayjs(value).format('ddd').slice(0, 1) } },
    tooltip: { trigger: 'axis', renderMode: 'html', appendTo: 'body', confine: false,
      extraCssText: 'z-index: 3000;',
      valueFormatter: value => value == null ? '—' : `${fmt(value)}${tone === 'quality' ? '%' : ' m²'}` },
    yAxis: { type: 'value', show: false, min: 0,
      max: tone === 'quality' ? 100 : ({ max }) => Math.max(max * 1.05, 1) },
    series: [{ name: title, type: 'bar', barMaxWidth: 9, barCategoryGap: '30%',
      itemStyle: { borderRadius: [2, 2, 0, 0] },
      data: values.map((v, index) => ({ value: v != null && Number.isFinite(v) ? v : null,
        itemStyle: { color, opacity: index === trend.length - 1 ? 1 : 0.3 } })),
    }],
  };
  return <div className="daily-sparkline" role="img" aria-label={`${title}: seven production days ending ${trend.at(-1)?.date}`}>
    <ReactECharts option={option} opts={{ renderer: 'svg' }} notMerge style={{ width: '100%', height: '100%' }} />
  </div>;
}

function Metric({ title, value, unit = 'm²', tone, trend, children }) {
  return <Card className={`daily-metric daily-metric-${tone}`}><div className="daily-metric-heading"><h3>{title}</h3>
    {trend?.length > 0 && <span className="daily-trend-label">Last 7 days</span>}</div>
    <div className="daily-metric-main"><div className="daily-metric-value">{fmt(value)} <small>{unit}</small></div><Sparkline trend={trend} tone={tone} title={title} /></div>{children}</Card>;
}

function QualityValue({ value, color }) {
  return <div className="daily-quality-value"><span style={{ color }}>{percent(value)}</span>
    {value != null && <Progress percent={Math.min(100, Math.max(0, value))} strokeColor={color} showInfo={false} size="small" />}</div>;
}

function TargetValue({ value }) {
  return <QualityValue value={value} color="#16a34a" />;
}

function LineSection({ title, lines, tone, keda = false, onDowntime }) {
  const columns = [
    { title: 'Line / Shift / Design', key: 'design', width: 220, render: (_, row) => row.isLine
      ? <strong className="daily-line-name"><i aria-hidden="true" />{row.line} <small>(Total)</small></strong>
      : row.isShift ? <strong className="daily-shift-name">{row.shift}</strong> : row.designCode },
    { title: 'Size', dataIndex: 'tileSize', width: 105, render: v => v || '—' },
    { title: 'Output m²', dataIndex: 'outputProductionSqm', align: 'right', width: 115, render: v => fmt(v) },
    ...(keda ? [
      { title: 'First quality', dataIndex: 'firstQualityPercent', width: 120, align: 'right', render: v => <QualityValue value={v} color="#16a34a" /> },
      { title: 'Normal damage', dataIndex: 'normalDamagePercent', width: 125, align: 'right', render: v => <QualityValue value={v} color="#d99100" /> },
      { title: 'Cut damage', dataIndex: 'cutDamagePercent', width: 110, align: 'right', render: v => <QualityValue value={v} color="#ef4444" /> },
    ] : []),
    { title: 'Target m²', dataIndex: 'targetProductionSqm', align: 'right', width: 115, render: (v, row) => fmt(row.isLine || row.isShift ? v : null) },
    { title: 'Target achieved', dataIndex: 'targetAchievementPercent', align: 'right', width: 130, render: (v, row) => row.isLine || row.isShift ? <TargetValue value={v} /> : '—' },
    { title: 'Downtime', key: 'downtime', width: 145, align: 'right', render: (_, row) => row.isLine || row.isShift ?
      <span className="daily-downtime">{fmt(row.totalDowntimeMinutes)} min <Tooltip title="View five longest stops"><Button
        size="small" icon={<UnorderedListOutlined />} aria-label={`View five longest stops for ${row.line}${row.isShift ? ` ${row.shift}` : ''}`} onClick={() => onDowntime(row)} /></Tooltip></span> : '—' },
  ];
  return <Card className={`daily-section daily-section-${tone}`} title={title} extra={<div className="daily-section-extra"><span className="daily-muted">{keda ? 'Quality by design' : 'Production by design and size'}</span><Tag color="blue">{lines.length} lines</Tag><Button size="small" icon={<UnorderedListOutlined />} onClick={() => onDowntime(departmentDowntimeDetails(title, lines))} aria-label={`View five longest stops for ${title}`}>Downtime</Button></div>}>
    <Table size="small" pagination={false} columns={columns} dataSource={dailyLineRows(lines)} scroll={{ x: keda ? 1300 : 850 }}
      rowClassName={row => row.isLine ? 'daily-line-total' : row.isShift ? 'daily-shift-total' : 'daily-design-row'} expandable={{ defaultExpandAllRows: false }} />
  </Card>;
}

function DowntimeDetails({ line, date, onClose }) {
  const [type, setType] = useState('all');
  const details = type === 'all' ? line : line?.downtimesByType?.[type];
  const rows = details?.longestDowntimes || [];
  return <Modal open={Boolean(line)} onCancel={onClose} title={`${line?.line || ''}${line?.isShift ? ` · ${line.shift}` : ''} — Longest Downtimes`} width={1000}
    footer={<Button onClick={onClose}>Close</Button>} className="daily-stop-modal">
    <p className="daily-muted">{date} · Production day 06:00–06:00 · Asia/Colombo</p>
    <Segmented aria-label="Downtime type" value={type} onChange={setType} options={[{ label: 'All', value: 'all' }, { label: 'Planned', value: 'planned' }, { label: 'Unplanned', value: 'unplanned' }]} />
    <div className="daily-stop-summary"><div>{type === 'all' ? 'Total' : type === 'planned' ? 'Planned' : 'Unplanned'} downtime<strong>{fmt(details?.totalDowntimeMinutes)} min</strong></div>
      <div>Top {rows.length} duration<strong>{fmt(details?.topFiveMinutes)} min</strong></div></div>
    <p>Five longest {type === 'all' ? '' : `${type} `}recorded stops, ordered by duration.</p>
    <Table size="small" pagination={false} rowKey={(row, i) => `${row.id}:${i}`} dataSource={rows} scroll={{ x: 760 }} columns={[
      { title: '#', key: 'rank', width: 45, render: (_, __, i) => i + 1 },
      ...(line?.isDepartment ? [{ title: 'Line', dataIndex: 'line', width: 125 }] : []),
      { title: 'Shift', dataIndex: 'shift', width: 80 },
      { title: 'Time period', key: 'time', width: 240, render: (_, row) => <>{formatColomboApiTime(row.from, 'DD MMM HH:mm')} – {formatColomboApiTime(row.to, 'DD MMM HH:mm')}
        </> },
      { title: 'Duration', dataIndex: 'durationMinutes', width: 105, render: v => <strong>{fmt(v)} min</strong> },
      { title: 'Entered reason', key: 'reason', render: (_, row) => <>{row.reason || <Tag color="gold">Reason not entered</Tag>}
        <div className="daily-muted">{[row.downtimeType, row.plannedCategory, row.machine].filter(Boolean).join(' · ')}</div></> },
    ]} locale={{ emptyText: details ? 'No recorded downtime for this selection.' : 'Downtime breakdown is not available. Update the daily report API and refresh.' }} />
  </Modal>;
}

export default function DailyProductionReport() {
  const [date, setDate] = useState(() => latestCompletedProductionDate());
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedLine, setSelectedLine] = useState(null);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    getDailyProductionReport(date, controller.signal).then(result => { if (active) setData(result); })
      .catch(err => { if (active) setError(err.response?.data?.error || err.message || 'Unable to load daily report.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [date, revision]);
  const reload = nextDate => { setDate(nextDate); setRevision(v => v + 1); setData(null); setError(null); setSelectedLine(null); setLoading(true); };
  const totals = data?.totals || {}, comparisons = data?.comparisons || {}, energy = data?.energy || {};
  const target = key => {
    const values = data?.lines?.[key];
    return values?.length && values.every(line => line.targetProductionSqm != null)
      ? values.reduce((sum, line) => sum + line.targetProductionSqm, 0) : null;
  };
  const targetCaption = (key, output, showAchievement = true) => {
    const value = target(key);
    return <div className="daily-target-caption">Target {fmt(value)} m²{showAchievement && value > 0 && output != null ? ` · ${fmt(output / value * 100, 1)}%` : ''}</div>;
  };
  const qualityParts = [['First quality', 'firstTiles', '#16a34a'], ['Normal damage', 'normalDamageTiles', '#faad14'], ['Cut damage', 'cutDamageTiles', '#ef4444'], ['Undetected / unclassified', null, '#94a3b8']];
  const chart = { animation: false, color: ['#0891b2', '#3b82f6', '#db2777'],
    legend: { bottom: 0 }, tooltip: { trigger: 'axis', confine: true, valueFormatter: v => v == null ? 'Unavailable' : `${fmt(v)} m²` },
    grid: { left: 20, right: 15, top: 30, bottom: 45, containLabel: true },
    xAxis: { type: 'category', data: (data?.shifts || []).map(s => s.shift) },
    yAxis: { type: 'value', name: 'm²', splitLine: { lineStyle: { color: '#edf2f7' } } },
    series: [['Green', 'greenProductionSqm'], ['Kiln', 'kilnOutputSqm'], ['Sorted', 'sortedOutputSqm']].map(([name, field]) =>
      ({ name, type: 'bar', barMaxWidth: 30, data: (data?.shifts || []).map(s => s[field] ?? null) })) };
  return <div className="daily-report">
    <header className="daily-header"><div><h1>Daily Production Review</h1><p>Completed production days · 06:00–06:00 · Asia/Colombo</p></div>
      <div className="daily-header-controls"><div className="daily-header-totals">
        <div className="daily-first-output"><span>Cumulative First Quality</span><strong>{percent(data?.quality?.mtdIncludingDayPercent)}</strong><small>Month to selected day</small></div>
        <div className="daily-first-output"><span>Cumulative A+LA+C</span><strong>{fmt(data?.quality?.mtdFirstQualityOutputSqm)} m²</strong><small>Month to selected day</small></div>
        <div className="daily-first-output"><span>A+LA+C</span><strong>{fmt(totals.firstQualityOutputSqm)} m²</strong><small>Selected-day output</small></div></div>
        <DatePicker aria-label="Production date" value={dayjs(date)} allowClear={false} format="DD MMM YYYY"
          disabledDate={value => value.format('YYYY-MM-DD') > latestCompletedProductionDate()} onChange={value => value && reload(value.format('YYYY-MM-DD'))} />
        <Button icon={<ReloadOutlined />} loading={loading} onClick={() => reload(date)}>Refresh</Button></div></header>
    {error && <Alert type="error" title="Unable to load daily report" description={error} showIcon action={<Button onClick={() => reload(date)}>Retry</Button>} />}
    {loading ? <Card><Skeleton active paragraph={{ rows: 12 }} /></Card> : data ? <>
      <div className="daily-period">{formatColomboApiTime(data.period?.from, 'DD MMM YYYY HH:mm')} – {formatColomboApiTime(data.period?.to, 'DD MMM YYYY HH:mm')}
        <span>Updated {formatColomboApiTime(data.asOf, 'DD MMM HH:mm')}</span></div>
      <div className="daily-metrics">
        <Metric title="Green Tile Production" value={totals.greenProductionSqm} tone="green" trend={data.trend?.days?.map(d => ({ date: d.date, value: d.greenProductionSqm }))}>{targetCaption('glaze', totals.greenProductionSqm)}<Change value={comparisons.greenChangePercent} /></Metric>
        <Metric title="Kiln Output" value={totals.kilnOutputSqm} tone="kiln" trend={data.trend?.days?.map(d => ({ date: d.date, value: d.kilnOutputSqm }))}>{targetCaption('kilns', totals.kilnOutputSqm)}<Change value={comparisons.kilnChangePercent} /></Metric>
        <Metric title="Sorted Output" value={totals.sortedOutputSqm} tone="sorted" trend={data.trend?.days?.map(d => ({ date: d.date, value: d.sortedOutputSqm }))}>{targetCaption('keda', totals.sortedOutputSqm)}<Change value={comparisons.sortedChangePercent} /><div className="daily-muted">Input: {fmt(totals.sortedInputProductionSqm)} m²</div></Metric>
        <Metric title="First Quality" value={totals.firstQualityPercent} unit="%" tone="quality" trend={data.trend?.days?.map(d => ({ date: d.date, value: d.firstQualityPercent }))}><Change value={comparisons.qualityImpactPercentagePoints} unit=" pp" caption="MTD impact" />
          <div className="daily-muted">Month to date {percent(data.quality?.mtdBeforePercent)} → {percent(data.quality?.mtdIncludingDayPercent)}</div>
          {data.quality?.totalTiles > 0 && <div className="daily-quality-composition">{qualityParts.map(([label, field, color]) => {
            const count = field ? data.quality[field] : (data.quality.undetectedTiles || 0) + (data.quality.unclassifiedTiles || 0);
            const part = count / data.quality.totalTiles * 100;
            return part > 0 ? <Tooltip key={label} title={`${label}: ${fmt(part)}%`}><span style={{ width: `${part}%`, background: color }}>{part >= 12 ? `${fmt(part, 1)}%` : ''}</span></Tooltip> : null;
          })}</div>}</Metric>
      </div>
      <LineSection key={`glaze:${date}:${revision}`} title="Glaze Lines" tone="green" lines={data.lines.glaze} onDowntime={setSelectedLine} />
      <LineSection key={`kilns:${date}:${revision}`} title="Kilns" tone="kiln" lines={data.lines.kilns} onDowntime={setSelectedLine} />
      <LineSection key={`keda:${date}:${revision}`} title="Keda Lines" tone="sorted" lines={data.lines.keda} keda onDowntime={setSelectedLine} />
      <div className="daily-bottom"><Card title="Production by Shift"><ReactECharts option={chart} notMerge style={{ height: 280 }} /></Card>
        <Card className="daily-energy-card" title="Energy Consumption"><div className="daily-energy-total"><strong>{fmt(energy.totalKwh)} kWh</strong><Change value={energy.changePercent} differenceKwh={energy.differenceKwh} lowerIsBetter /></div>
          <Table size="small" pagination={false} rowKey="key" scroll={{ x: 440 }} dataSource={[
            { key: 'day', label: 'Day', hours: '05:30–18:30' }, { key: 'peak', label: 'Peak', hours: '18:30–22:30' }, { key: 'offPeak', label: 'Off-peak', hours: '22:30–05:30' },
          ]} columns={[{ title: 'Period', key: 'label', render: (_, r) => <>{r.label}<small className="daily-energy-hours">{r.hours}</small></> },
            { title: 'Usage', key: 'usage', align: 'right', render: (_, r) => <div>{fmt(energy[`${r.key}Kwh`])} kWh{energy.totalKwh > 0 && energy[`${r.key}Kwh`] != null && <Progress showInfo={false} size="small" percent={energy[`${r.key}Kwh`] / energy.totalKwh * 100} strokeColor={{ day: '#16a34a', peak: '#3b82f6', offPeak: '#ec4899' }[r.key]} />}</div> },
            { title: 'Daily change', key: 'change', align: 'right', render: (_, r) => <Change value={energy[`${r.key}ChangePercent`]} differenceKwh={energy[`${r.key}DifferenceKwh`]} lowerIsBetter caption="" /> }]} />
        </Card></div>
      <DowntimeDetails key={`${selectedLine?.line}:${selectedLine?.shift || 'day'}`} line={selectedLine} date={date} onClose={() => setSelectedLine(null)} />
    </> : !error && <Empty description="No daily report available" />}
  </div>;
}
