'use client';

import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Loader2, Play, RotateCcw } from 'lucide-react';
import type { StatusTheme } from './theme';
import type { TFn } from './types';

interface Props {
  theme: StatusTheme;
  running: boolean;
  updatedLabel: string | null;
  monitoringEnabled: boolean | null;
  togglingMonitoring: boolean;
  onToggleMonitoring: (enabled: boolean) => void;
  onRefresh: () => void;
  onRunNow: () => void;
  t: TFn;
}

export default function StatusHeader({
  theme,
  running,
  updatedLabel,
  monitoringEnabled,
  togglingMonitoring,
  onToggleMonitoring,
  onRefresh,
  onRunNow,
  t,
}: Props) {
  return (
    <div className={`px-6 py-4 sticky top-0 z-30 backdrop-blur-md border-b ${theme.isDark ? 'bg-[#0c0f1a] border-slate-800' : 'bg-white/80 border-gray-200'}`}>
      <div className="max-w-[1600px] mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-1 h-6 rounded-full bg-violet-600" />
          <div>
            <h1 className={`font-semibold text-base ${theme.strong}`}>{t('statusPage.title')}</h1>
            <p className={`text-xs ${theme.muted}`}>{t('statusPage.subtitle')}</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {updatedLabel && (
            <span className={`hidden md:inline text-[11px] ${theme.muted}`}>
              {t('statusPage.autoRefresh', { time: updatedLabel })}
            </span>
          )}
          {monitoringEnabled !== null && (
            <label
              className={`flex h-8 cursor-pointer items-center gap-2 rounded-md border px-2.5 text-xs ${theme.border} ${theme.body}`}
              title={t('statusPage.monitoring.hint')}
            >
              <Switch
                size="sm"
                checked={monitoringEnabled}
                disabled={togglingMonitoring}
                onCheckedChange={onToggleMonitoring}
                className="data-[state=checked]:bg-violet-600"
              />
              {monitoringEnabled ? t('statusPage.monitoring.on') : t('statusPage.monitoring.off')}
            </label>
          )}
          <Button variant="outline" size="sm" onClick={onRefresh} className={theme.outlineBtn}>
            <RotateCcw className="h-3.5 w-3.5" /> {t('statusPage.refresh')}
          </Button>
          <Button size="sm" onClick={onRunNow} disabled={running} className="h-8 gap-1.5 text-xs bg-violet-600 hover:bg-violet-700 text-white">
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            {running ? t('statusPage.running') : t('statusPage.runNow')}
          </Button>
        </div>
      </div>
    </div>
  );
}
