'use client';

import StatusPill from './StatusPill';
import UptimeBar from './UptimeBar';
import type { StatusTheme } from './theme';
import {
  CHECK_LABEL_KEYS,
  formatDateTime,
  formatPercent,
  relativeTime,
  uptimePercent,
  type CheckView,
  type TFn,
} from './types';

interface Props {
  check: CheckView;
  theme: StatusTheme;
  now: number;
  lang: string;
  t: TFn;
  dimmed?: boolean;
}

export default function CheckRow({ check, theme, now, lang, t, dimmed }: Props) {
  const isDown = check.status === 'DOWN';

  return (
    <tr className={`${theme.rowHover} ${dimmed ? 'opacity-50' : ''}`}>
      <td className={`${theme.td} pl-6 max-w-[22rem]`}>
        <div className="font-medium">{t(CHECK_LABEL_KEYS[check.key] ?? check.label)}</div>
        {check.message && (
          <div
            className={`mt-0.5 text-[11px] line-clamp-2 break-words ${isDown ? 'text-red-500' : 'text-slate-400'}`}
            title={check.message}
          >
            {check.message}
          </div>
        )}
      </td>
      <td className={theme.td}>
        <StatusPill status={check.status} reason={check.message} t={t} />
        {isDown && check.statusSince && (
          <div className="mt-1 text-[11px] text-red-500/80" title={formatDateTime(check.statusSince)}>
            {t('statusPage.downSince', { time: relativeTime(check.statusSince, now, lang) })}
          </div>
        )}
      </td>
      <td className={theme.td}>
        <span className="font-mono text-[11px]">{check.latencyMs != null ? `${check.latencyMs} ms` : '—'}</span>
      </td>
      <td className={theme.td}>
        <span className="text-[11px]" title={formatDateTime(check.lastCheckedAt)}>
          {check.lastCheckedAt ? relativeTime(check.lastCheckedAt, now, lang) : '—'}
        </span>
      </td>
      <td className={theme.td}>
        <UptimeBar history={check.history} theme={theme} t={t} />
      </td>
      <td className={`${theme.td} text-right`}>
        <span className="font-mono font-semibold text-[11px]">{formatPercent(uptimePercent(check.history))}</span>
      </td>
    </tr>
  );
}
