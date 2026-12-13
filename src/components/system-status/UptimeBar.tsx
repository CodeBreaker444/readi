'use client';

import { statusMeta, type StatusTheme } from './theme';
import { formatDateTime, type HistoryPoint, type TFn } from './types';

const SLOTS = 30;

/** Last SLOTS results as ticks (oldest → newest), padded on the left when there is less history. */
export default function UptimeBar({ history, theme, t }: { history: HistoryPoint[]; theme: StatusTheme; t: TFn }) {
  const points = history.slice(-SLOTS);
  const padding = SLOTS - points.length;

  return (
    <div className="flex h-5 w-44 items-stretch gap-[2px]">
      {Array.from({ length: padding }).map((_, i) => (
        <span key={`pad-${i}`} className={`flex-1 rounded-[2px] ${theme.emptyTick}`} />
      ))}
      {points.map((p, i) => (
        <span
          key={p.at + i}
          className={`flex-1 rounded-[2px] ${statusMeta(p.status).dot} hover:opacity-70 transition-opacity`}
          title={`${formatDateTime(p.at)} · ${t(statusMeta(p.status).labelKey)}${p.latencyMs != null ? ` · ${p.latencyMs} ms` : ''}`}
        />
      ))}
    </div>
  );
}
