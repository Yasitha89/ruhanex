import { useEffect, useState } from 'react';
import { Skeleton } from 'antd';
import { getTodayMaximumDemand, getMonthlyMaximumDemand } from '../api/energyApi';
import { colomboNow, formatColomboApiTime } from '../utils/energyTime';

export default function TodayMaximumDemand({ refreshKey = 0 }) {
  const [state, setState] = useState({ loading: true, today: null, month: null });
  useEffect(() => {
    let active = true, busy = false;
    const controller = new AbortController();
    const load = async () => {
      if (busy) return;
      busy = true;
      try {
        const [month, today] = await Promise.allSettled([
          getMonthlyMaximumDemand(controller.signal), getTodayMaximumDemand(controller.signal),
        ]);
        if (active) setState({ loading: false,
          month: month.status === 'fulfilled' ? month.value : null,
          today: today.status === 'fulfilled' ? today.value : null });
      } finally { busy = false; }
    };
    const initial = window.setTimeout(load, 0), timer = window.setInterval(load, 300000);
    return () => { active = false; controller.abort(); window.clearTimeout(initial); window.clearInterval(timer); };
  }, [refreshKey]);
  const now = colomboNow();
  const month = state.month?.month === now.format('YYYY-MM') ? state.month : null;
  const today = state.today?.date === now.format('YYYY-MM-DD') ? state.today : null;
  const fmt = value => value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  const period = (result, date = false) => `${formatColomboApiTime(result.maximumInterval.from, date ? 'DD MMM · HH:mm' : 'HH:mm')}–${formatColomboApiTime(result.maximumInterval.to, 'HH:mm')}`;
  return <section className="energy-maximum-demand" aria-label="Monthly and today maximum 15-minute demand">
    <div className="energy-demand-heading">Maximum Demand (Approx.) · This Month</div>
    {state.loading ? <Skeleton active title={false} paragraph={{ rows: 2 }} /> : <>
      <div className="energy-demand-value">{month?.available ? fmt(month.maximumAverageKva) : '—'} <small>kVA</small></div>
      {month?.available && <div className="energy-demand-time">{period(month, true)}</div>}
      <div className="energy-demand-caption">15-minute average</div>
      <div className="energy-demand-today">Today: <strong>{today?.available ? fmt(today.maximumAverageKva) : '—'} kVA</strong>
        {today?.available && <span> · {period(today)}</span>}</div>
    </>}
  </section>;
}
