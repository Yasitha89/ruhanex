import { useEffect, useId, useState } from 'react';
import { Alert, AutoComplete, Button, Card, DatePicker, Empty, Progress, Select, Skeleton, Table, Tooltip } from 'antd';
import { ReloadOutlined, RightOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { getDesignsReport } from '../api/designsReportApi';
import { colomboNow, formatColomboApiTime } from '../utils/energyTime';
import { reportNumber as fmt } from '../utils/dailyProductionReport';
import { filterDesignSizes, uniqueDesignSizeBreakdown } from '../utils/designsReport';
import './DailyProductionReport.css';
import './DesignsReport.css';

const sizeName = size => String(size).replace('x', ' × ');
const percent = value => value == null ? '—' : `${fmt(value)}%`;
function QualityBar({ value, color }) {
  return <div className="daily-quality-value"><span style={{ color }}>{percent(value)}</span>
    {value != null && <Progress percent={Math.max(0, Math.min(100, value))} strokeColor={color} showInfo={false} size="small" />}</div>;
}
function Ranking({ sizes, field }) {
  const ranked = sizes.filter(size => size[field]);
  return ranked.length ? <dl className="designs-rankings">{ranked.map(size => <div key={size.tileSize}>
    <dt>{sizeName(size.tileSize)}</dt><dd><strong>{size[field].designCode}</strong><span>{percent(size[field].firstQualityPercent)}</span></dd>
  </div>)}</dl> : <div className="daily-muted">No measured quality available</div>;
}
function SizeDetails({ group, defaultExpanded = false }) {
  const [selected, setSelected] = useState(undefined);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const detailsId = useId();
  const rows = selected ? group.designs.filter(row => row.designCode === selected) : group.designs;
  const date = value => value ? formatColomboApiTime(value, 'DD MMM HH:mm') : '—';
  const columns = [
    { title: 'Design code', dataIndex: 'designCode', width: 135, fixed: 'left', render: value => <strong>{value}</strong> },
    { title: 'Green started', dataIndex: 'greenStartedAt', width: 135, render: date },
    { title: <Tooltip title="Last recorded green tile in the selected month; this does not confirm the design run has finished.">Green last produced</Tooltip>, dataIndex: 'greenLastProducedAt', width: 155, render: date },
    { title: 'Green m²', dataIndex: 'greenProductionSqm', width: 120, align: 'right', render: value => fmt(value) },
    { title: 'Kiln m²', dataIndex: 'kilnProductionSqm', width: 120, align: 'right', render: value => fmt(value) },
    { title: 'Sorted m²', dataIndex: 'sortedProductionSqm', width: 120, align: 'right', render: value => fmt(value) },
    { title: 'First quality', dataIndex: 'firstQualityPercent', width: 130, align: 'right', render: value => <QualityBar value={value} color="#16a34a" /> },
    { title: 'Normal damage', dataIndex: 'normalDamagePercent', width: 135, align: 'right', render: value => <QualityBar value={value} color="#d99100" /> },
    { title: 'Cut damage', dataIndex: 'cutDamagePercent', width: 125, align: 'right', render: value => <QualityBar value={value} color="#ef4444" /> },
    { title: 'Undetected / unclassified', dataIndex: 'otherQualityPercent', width: 165, align: 'right', render: value => <QualityBar value={value} color="#64748b" /> },
  ];
  return <Card className="daily-section designs-size-section" styles={{ body: { display: expanded ? undefined : 'none' } }}
    title={<button type="button" className="designs-size-toggle" aria-expanded={expanded} aria-controls={detailsId} onClick={() => setExpanded(value => !value)}>
      <RightOutlined className={expanded ? 'is-expanded' : ''} /><span className="designs-size-title">{sizeName(group.tileSize)} <small>cm</small></span>
    </button>}
    extra={<Select className="designs-code-filter" aria-label={`Design code for ${group.tileSize}`} showSearch allowClear
      placeholder="Search design code" optionFilterProp="label" value={selected} onChange={value => { setSelected(value); setExpanded(true); }}
      options={group.designs.map(row => ({ value: row.designCode, label: row.designCode }))} />}>
    <div id={detailsId}><Table size="small" rowKey="designCode" columns={columns} dataSource={rows} scroll={{ x: 1340 }} pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
      expandable={{ rowExpandable: row => Boolean(row.grades?.length), expandedRowRender: row => <Table size="small" rowKey={grade => JSON.stringify([grade.gradeNumber, grade.grade, grade.category])}
        dataSource={row.grades} pagination={false} scroll={{ x: 650 }} columns={[
          { title: 'Grade number', dataIndex: 'gradeNumber', width: 110 },
          { title: 'Grade', dataIndex: 'grade', render: value => value || '—' },
          { title: 'Category', dataIndex: 'category', render: (value, grade) => grade.gradeNumber === 0 ? 'Undetected' : ({ 1: 'First quality', 2: 'Normal damage', 3: 'Cut damage' }[value] || 'Unclassified') },
          { title: 'Boxes', dataIndex: 'boxes', align: 'right', render: value => fmt(value, 0) },
          { title: 'Tiles', dataIndex: 'tiles', align: 'right', render: value => fmt(value, 0) },
        ]} /> }} /></div>
  </Card>;
}
export default function DesignsReport() {
  const [month, setMonth] = useState(() => colomboNow().format('YYYY-MM'));
  const [revision, setRevision] = useState(0);
  const [search, setSearch] = useState({ text: '', exact: false });
  const [state, setState] = useState({ loading: true, data: null, error: null });
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    getDesignsReport(month, controller.signal)
      .then(data => { if (active) setState({ loading: false, data, error: null }); })
      .catch(error => { if (active && !controller.signal.aborted) setState({ loading: false, data: null, error: error.response?.data?.error || error.message || 'Unable to load designs.' }); });
    return () => { active = false; controller.abort(); };
  }, [month, revision]);
  const load = nextMonth => { if (nextMonth !== month) setSearch({ text: '', exact: false }); setMonth(nextMonth); setRevision(value => value + 1); setState({ loading: true, data: null, error: null }); };
  const { data, loading, error } = state;
  const totals = data?.totals || {}, sizes = data?.sizes || [];
  const breakdown = uniqueDesignSizeBreakdown(sizes);
  const filteredSizes = filterDesignSizes(sizes, search.text, search.exact);
  const codeOptions = [...new Set(sizes.flatMap(group => group.designs.map(row => row.designCode)))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map(value => ({ value }));
  return <div className="daily-report designs-report">
    <header className="daily-header"><div><h1>Designs Report</h1><p>Monthly production and quality by design and size</p></div>
      <div className="daily-header-controls"><AutoComplete className="designs-global-filter" aria-label="Search design code across all sizes" allowClear
        placeholder="Search code across all sizes" value={search.text} options={codeOptions} disabled={loading || !data}
        filterOption={(input, option) => option.value.toLowerCase().includes(input.trim().toLowerCase())}
        onChange={text => setSearch({ text, exact: false })} onSelect={text => setSearch({ text, exact: true })} />
        <DatePicker picker="month" aria-label="Report month" value={dayjs(month + '-01')} allowClear={false} format="MMMM YYYY"
        disabledDate={value => value.format('YYYY-MM') > colomboNow().format('YYYY-MM')} onChange={value => value && load(value.format('YYYY-MM'))} />
        <Button icon={<ReloadOutlined />} loading={loading} onClick={() => load(month)}>Refresh</Button></div></header>
    {error && <Alert type="error" showIcon title="Unable to load Designs Report" description={error} action={<Button onClick={() => load(month)}>Retry</Button>} />}
    {loading ? <Card><Skeleton active paragraph={{ rows: 12 }} /></Card> : data && <>
      <div className="daily-period"><span>{dayjs(month + '-01').format('MMMM YYYY')}{data.through ? ` · Through ${formatColomboApiTime(data.through, 'DD MMM HH:mm')}` : ''}</span>
        <span>Updated {formatColomboApiTime(data.asOf, 'DD MMM HH:mm')}</span></div>
      <div className="daily-metrics designs-metrics">
        <Card className="daily-metric daily-metric-green"><h3>Design Codes Produced</h3><div className="daily-metric-value">{fmt(totals.designCount, 0)}</div>
          <dl className="designs-rankings" aria-label="Unique design codes produced by size">{breakdown.sizes.map(group => <div key={group.tileSize}>
            <dt>{sizeName(group.tileSize)}</dt><dd><strong>{fmt(group.count, 0)} codes</strong></dd>
          </div>)}</dl>
        </Card>
        <Card className="daily-metric daily-metric-sorted"><h3>Highest First Quality by Size</h3><Ranking sizes={sizes} field="best" /></Card>
        <Card className="daily-metric daily-metric-kiln"><h3>Lowest First Quality by Size</h3><Ranking sizes={sizes} field="worst" /></Card>
        <Card className="daily-metric daily-metric-quality"><h3>Overall First Quality</h3><div className="daily-metric-value">{percent(totals.firstQualityPercent)}</div>
          <div className="daily-muted">A+LA+C: {fmt(totals.firstQualityOutputSqm)} m²</div><div className="daily-muted">Sorted output: {fmt(totals.sortedProductionSqm)} m²</div></Card>
      </div>
      {filteredSizes.length ? filteredSizes.map(group => <SizeDetails key={`${month}:${revision}:${group.tileSize}:${search.text}:${search.exact}`} group={group} defaultExpanded={Boolean(search.text.trim())} />)
        : <Card><Empty description={search.text.trim() ? 'No matching designs for this month.' : 'No recorded design production for this month.'} /></Card>}
    </>}
  </div>;
}
