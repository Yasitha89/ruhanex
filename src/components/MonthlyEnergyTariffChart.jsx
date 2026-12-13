import { useEffect, useState } from 'react';
import { Skeleton, Tooltip } from 'antd';
import { WarningOutlined } from '@ant-design/icons';
import ReactECharts from 'echarts-for-react';
import { getHistoricalEnergyUsage } from '../api/energyApi';
import { colomboNow } from '../utils/energyTime';
import { MONTHLY_ENERGY_TARIFFS, monthlyTariffRequest, readMonthlyTariffTotal, readMonthlyTariffSeries, tariffDayHasStarted } from '../utils/monthlyEnergyTariffs';

const fmt = value => Number(value).toLocaleString('en-US', { maximumFractionDigits: 1 });
export default function MonthlyEnergyTariffChart({ refreshKey = 0 }) {
  const [state, setState] = useState({ loading: true, charts: [], month: '' });
  useEffect(() => {
    let active = true, busy = false;
    const controller = new AbortController();
    const load = async () => {
      if (busy) return;
      busy = true;
      const now = colomboNow();
      try {
        const results = await Promise.allSettled(MONTHLY_ENERGY_TARIFFS.map(async tariff => {
          const response = await getHistoricalEnergyUsage({ ...monthlyTariffRequest(tariff, now), signal: controller.signal, timeout: 60000 });
          const days = readMonthlyTariffSeries(response, now);
          let total = null, error = '';
          try { total = readMonthlyTariffTotal(response); } catch (e) { error = e.message; }
          if (days.some(day => day.value == null && tariffDayHasStarted(day.date, tariff, now))) error ||= 'Some elapsed tariff periods are missing readings from one or more factory meters.';
          return { days, total, error };
        }));
        if (active) setState({ loading: false, month: now.format('MMMM YYYY'),
          charts: results.map(result => result.status === 'fulfilled' ? result.value : { days: [], total: null, error: result.reason?.message || 'Unavailable' }) });
      } finally { busy = false; }
    };
    const initial = window.setTimeout(load, 0), timer = window.setInterval(load, 300000);
    return () => { active = false; controller.abort(); window.clearTimeout(initial); window.clearInterval(timer); };
  }, [refreshKey]);
  return <>{MONTHLY_ENERGY_TARIFFS.map((tariff, index) => {
    const result = state.charts[index] || { days: [], total: null }, days = result.days;
    const option = {
      animation: false, grid: { top: 8, left: 3, right: 3, bottom: 20 },
      tooltip: { trigger: 'axis', renderMode: 'html', appendTo: 'body', confine: false,
        valueFormatter: value => value == null ? 'Unavailable' : `${fmt(value)} kWh` },
      xAxis: { type: 'category', data: days.map(day => day.date), axisTick: { show: false },
        axisLine: { show: false }, axisLabel: { fontSize: 9, color: '#64748b', hideOverlap: true, formatter: value => String(Number(value.slice(8))) } },
      yAxis: { type: 'value', show: false, min: 0, max: ({ max }) => Math.max(1, max * 1.1) },
      series: [{ name: `${tariff.name} energy`, type: 'bar', barMaxWidth: 12,
        itemStyle: { color: tariff.color, borderRadius: [3, 3, 0, 0] }, data: days.map(day => day.value),
        markLine: days.some(day => day.value != null) ? {
          symbol: 'none', lineStyle: { type: 'dotted', color: '#64748b', width: 1.5 },
          label: { show: true, position: 'insideEndTop', fontSize: 9, color: '#64748b',
            formatter: params => `Avg ${fmt(params.value)} kWh` },
          data: [{ type: 'average', name: 'Average of available daily bars' }],
        } : undefined,
      }],
    };
    return <div key={tariff.key} className="energy-mini-card energy-month-tariff-card">
      <div className="energy-mini-card-header"><div className="energy-mini-title">This Month · {tariff.name}</div>
        {result.error && <Tooltip title={result.error}><WarningOutlined className="energy-mini-warning" /></Tooltip>}</div>
      {state.loading ? <Skeleton active title={false} paragraph={{ rows: 3 }} /> : <>
        <ReactECharts option={option} notMerge opts={{ renderer: 'svg' }} style={{ height: 110, width: '100%' }} />
        <div className="energy-mini-total">{result.total == null ? '—' : fmt(result.total)} kWh</div>
        <div className="energy-month-tariff-caption">{state.month} · {tariff.start}–{tariff.end}</div>
      </>}
    </div>;
  })}</>;
}
