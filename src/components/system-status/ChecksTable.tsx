'use client';

import ServiceGroup from './ServiceGroup';
import type { StatusTheme } from './theme';
import { SERVICES, type EditableService, type ServiceKey, type StatusData, type TFn } from './types';

interface Props {
  data: StatusData;
  theme: StatusTheme;
  now: number;
  lang: string;
  t: TFn;
  onEdit: (service: EditableService) => void;
  onReset: (service: EditableService) => void;
  onTogglePause: (service: ServiceKey, paused: boolean) => void;
  togglingServices: ServiceKey[];
}

const COLUMNS = ['check', 'status', 'response', 'lastChecked', 'history', 'uptime'] as const;

/** All checks in one table, grouped by service; services with a failing check come first. */
export default function ChecksTable({ data, theme, now, lang, t, onEdit, onReset, onTogglePause, togglingServices }: Props) {
  const groups = SERVICES.map((service) => ({
    service,
    checks: data.checks.filter((c) => c.service === service),
  })).sort(
    (a, b) =>
      Number(b.checks.some((c) => c.status === 'DOWN')) - Number(a.checks.some((c) => c.status === 'DOWN')),
  );

  return (
    <div className={theme.card}>
      <div className="overflow-x-auto rounded-xl">
        <table className="w-full min-w-[860px]">
          <thead className={theme.isDark ? 'bg-slate-950' : 'bg-gray-50'}>
            <tr>
              {COLUMNS.map((col) => (
                <th key={col} className={`${theme.th} ${col === 'check' ? 'pl-6' : ''} ${col === 'uptime' ? 'text-right' : ''}`}>
                  {t(`statusPage.columns.${col}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className={`divide-y ${theme.divide}`}>
            {groups.map(({ service, checks }) => (
              <ServiceGroup
                key={service}
                service={service}
                checks={checks}
                config={data.config}
                theme={theme}
                now={now}
                lang={lang}
                t={t}
                onEdit={onEdit}
                onReset={onReset}
                onTogglePause={onTogglePause}
                toggling={togglingServices.includes(service)}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
