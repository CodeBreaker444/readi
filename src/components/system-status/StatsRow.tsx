'use client';

import { Gauge, Layers, ListChecks, TrendingUp, type LucideIcon } from 'lucide-react';
import type { StatusTheme } from './theme';
import { aggregateStatus, formatPercent, SERVICES, uptimePercent, type StatusData, type TFn } from './types';

interface Props {
  data: StatusData;
  theme: StatusTheme;
  t: TFn;
}

/** Same tile style as the Flight Requests stats row. */
export default function StatsRow({ data, theme, t }: Props) {
  const serviceStates = SERVICES.map((s) => aggregateStatus(data.checks.filter((c) => c.service === s)));
  const servicesUp = serviceStates.filter((s) => s === 'UP').length;
  const activeServices = serviceStates.filter((s) => s !== 'PAUSED' && s !== 'NOT_CONFIGURED').length;

  const measured = data.checks.filter((c) => c.status === 'UP' || c.status === 'DOWN');
  const checksUp = measured.filter((c) => c.status === 'UP').length;

  const latencies = data.checks
    .filter((c) => c.status === 'UP' && c.latencyMs != null)
    .map((c) => c.latencyMs as number);
  const avgLatency = latencies.length ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null;

  const uptime = uptimePercent(data.checks.flatMap((c) => c.history));

  const stats: { key: string; value: string; icon: LucideIcon; color: string }[] = [
    {
      key: 'services',
      value: activeServices ? `${servicesUp}/${activeServices}` : '—',
      icon: Layers,
      color: 'text-violet-500',
    },
    {
      key: 'checks',
      value: measured.length ? `${checksUp}/${measured.length}` : '—',
      icon: ListChecks,
      color: checksUp < measured.length ? 'text-red-500' : 'text-green-500',
    },
    { key: 'latency', value: avgLatency != null ? `${avgLatency} ms` : '—', icon: Gauge, color: 'text-blue-500' },
    {
      key: 'uptime',
      value: formatPercent(uptime),
      icon: TrendingUp,
      color: uptime != null && uptime < 99 ? 'text-yellow-500' : 'text-green-500',
    },
  ];

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
      {stats.map(({ key, value, icon: Icon, color }) => (
        <div key={key} className={`${theme.card} p-4 flex items-center gap-3`}>
          <Icon className={`h-5 w-5 shrink-0 ${color}`} />
          <div className="min-w-0">
            <p className={`text-lg font-bold ${theme.strong}`}>{value}</p>
            <p className={`text-[11px] ${theme.muted}`}>{t(`statusPage.stats.${key}`)}</p>
          </div>
        </div>
      ))}
    </div>
  );
}
