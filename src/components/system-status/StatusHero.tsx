'use client';

import { AlertTriangle, CheckCircle2, CircleDashed, PauseCircle } from 'lucide-react';
import type { StatusTheme } from './theme';
import { aggregateStatus, formatDateTime, relativeTime, type StatusData, type TFn } from './types';

interface Props {
  data: StatusData;
  theme: StatusTheme;
  now: number;
  lang: string;
  t: TFn;
}

/** Slim overall-status banner above the stats. */
export default function StatusHero({ data, theme, now, lang, t }: Props) {
  const overall = aggregateStatus(data.checks);
  const failing = data.checks.filter((c) => c.status === 'DOWN').length;

  const variant = !data.monitoringEnabled
    ? {
        Icon: PauseCircle,
        box: 'bg-amber-500/10 border-amber-500/30',
        icon: 'text-amber-500',
        headline: t('statusPage.monitoring.offHeadline'),
      }
    : overall === 'PAUSED'
      ? {
          Icon: PauseCircle,
          box: 'bg-amber-500/10 border-amber-500/30',
          icon: 'text-amber-500',
          headline: t('statusPage.monitoring.allPaused'),
        }
      : overall === 'DOWN'
      ? { Icon: AlertTriangle, box: 'bg-red-500/10 border-red-500/30', icon: 'text-red-500', headline: t('statusPage.hero.failing', { count: failing }) }
      : overall === 'UP'
        ? { Icon: CheckCircle2, box: 'bg-green-500/10 border-green-500/30', icon: 'text-green-600', headline: t('statusPage.overall.up') }
        : { Icon: CircleDashed, box: theme.isDark ? 'bg-[#0c0f1a] border-slate-800' : 'bg-white border-gray-200', icon: theme.muted, headline: t('statusPage.overall.unknown') };

  const nextDue = data.nextRunAt && new Date(data.nextRunAt).getTime() > now;
  const nextLabel = !data.monitoringEnabled
    ? t('statusPage.monitoring.noSchedule')
    : nextDue
      ? relativeTime(data.nextRunAt, now, lang)
      : t('statusPage.nextRunSoon');

  return (
    <div className={`rounded-xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-3 ${variant.box}`}>
      <variant.Icon className={`h-5 w-5 shrink-0 ${variant.icon}`} />
      <div className="flex-1 min-w-0">
        <p className={`text-sm font-semibold ${theme.strong}`}>{variant.headline}</p>
        <p className={`text-[11px] ${theme.muted}`}>
          <span title={formatDateTime(data.lastRunAt)}>
            {t('statusPage.lastRun')}: {data.lastRunAt ? relativeTime(data.lastRunAt, now, lang) : '—'}
          </span>
          <span className="mx-1.5">·</span>
          <span title={formatDateTime(data.nextRunAt)}>
            {t('statusPage.nextRun')}: {nextLabel}
          </span>
        </p>
      </div>
      <span
        className={`self-start sm:self-center inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold border ${
          !data.monitoringEnabled
            ? 'bg-amber-500/10 text-amber-600 border-amber-500/30'
            : data.anyDown ? 'bg-yellow-500/10 text-yellow-600 border-yellow-500/30' : 'bg-violet-500/10 text-violet-500 border-violet-500/30'
        }`}
      >
        {!data.monitoringEnabled
          ? t('statusPage.monitoring.offBadge')
          : data.anyDown
            ? t('statusPage.scheduleDegraded')
            : t('statusPage.scheduleHealthy')}
      </span>
    </div>
  );
}
