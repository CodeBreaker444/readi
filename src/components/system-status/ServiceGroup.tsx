'use client';

import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Pencil, RotateCcw } from 'lucide-react';
import { Fragment } from 'react';
import CheckRow from './CheckRow';
import StatusPill from './StatusPill';
import type { StatusTheme } from './theme';
import {
  aggregateStatus,
  SERVICE_NAMES,
  type CheckView,
  type ConfigView,
  type EditableService,
  type ServiceKey,
  type TFn,
} from './types';

export const COLUMN_COUNT = 6;

interface Props {
  service: ServiceKey;
  checks: CheckView[];
  config: ConfigView;
  theme: StatusTheme;
  now: number;
  lang: string;
  t: TFn;
  onEdit: (service: EditableService) => void;
  onReset: (service: EditableService) => void;
  onTogglePause: (service: ServiceKey, paused: boolean) => void;
  toggling: boolean;
}

/** A service heading row followed by one row per check. */
export default function ServiceGroup({
  service,
  checks,
  config,
  theme,
  now,
  lang,
  t,
  onEdit,
  onReset,
  onTogglePause,
  toggling,
}: Props) {
  const editable = service !== 'flytrelay';
  const paused = config.paused_services.includes(service);

  return (
    <Fragment>
      <tr className={theme.groupRow}>
        <td colSpan={COLUMN_COUNT} className="px-2.5 py-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className={`text-xs font-semibold ${theme.strong}`}>{SERVICE_NAMES[service]}</span>
              <StatusPill status={aggregateStatus(checks)} t={t} />
              <CredentialInfo service={service} config={config} theme={theme} t={t} />
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <label
                className={`mr-1 flex cursor-pointer items-center gap-1.5 text-[11px] ${theme.muted}`}
                title={t('statusPage.monitoring.serviceHint')}
              >
                <Switch
                  size="sm"
                  checked={!paused}
                  disabled={toggling}
                  onCheckedChange={(on) => onTogglePause(service, !on)}
                  className="data-[state=checked]:bg-violet-600"
                />
                {paused ? t('statusPage.monitoring.paused') : t('statusPage.monitoring.monitored')}
              </label>
            {editable && (
              <>
                {config[service].custom && (
                  <Button
                    variant="outline"
                    size="sm"
                    title={t('statusPage.useDefault')}
                    onClick={() => onReset(service)}
                    className={`${theme.smallBtn} w-7 p-0`}
                  >
                    <RotateCcw className="h-3 w-3" />
                  </Button>
                )}
                <Button variant="outline" size="sm" onClick={() => onEdit(service)} className={theme.smallBtn}>
                  <Pencil className="h-3 w-3" />
                  {t('statusPage.editCredentials')}
                </Button>
              </>
            )}
            </div>
          </div>
        </td>
      </tr>
      {checks.map((c) => (
        <CheckRow key={c.key} check={c} theme={theme} now={now} lang={lang} t={t} dimmed={paused} />
      ))}
    </Fragment>
  );
}

function CredentialInfo({ service, config, theme, t }: { service: ServiceKey; config: ConfigView; theme: StatusTheme; t: TFn }) {
  let detail: string | null;
  let source: string | null;
  if (service === 'flytbase') {
    detail = config.flytbase.org_id ? `${config.flytbase.org_id} · ${config.flytbase.token_masked ?? ''}` : null;
    source = config.flytbase.source;
  } else if (service === 'dflight' || service === 'dflight_pw') {
    const df = config[service];
    detail = df.username ? `${df.username} @ ${df.base_url}` : null;
    source = df.source;
  } else {
    detail = config.flytrelay.base_url;
    source = 'env';
  }

  const sourceLabel =
    source === 'custom' ? t('statusPage.sourceCustom') : source === 'env' ? t('statusPage.sourceEnv') : source;

  return (
    <>
      <span className={`font-mono text-[11px] truncate max-w-[20rem] ${theme.muted}`} title={detail ?? undefined}>
        {detail ?? t('statusPage.notConfigured')}
      </span>
      {sourceLabel && (
        <span
          className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold border truncate max-w-[16rem] ${
            theme.isDark ? 'bg-slate-800 text-slate-300 border-slate-700' : 'bg-gray-100 text-gray-600 border-gray-200'
          }`}
          title={sourceLabel}
        >
          {sourceLabel}
        </span>
      )}
    </>
  );
}
