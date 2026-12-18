'use client';

import ChecksTable from '@/components/system-status/ChecksTable';
import DFlightCredentialsDialog from '@/components/system-status/DFlightCredentialsDialog';
import FlytbaseCredentialsDialog from '@/components/system-status/FlytbaseCredentialsDialog';
import NotifyCard from '@/components/system-status/NotifyCard';
import ScheduleCard from '@/components/system-status/ScheduleCard';
import StatsRow from '@/components/system-status/StatsRow';
import StatusHeader from '@/components/system-status/StatusHeader';
import StatusHero from '@/components/system-status/StatusHero';
import StatusSkeleton from '@/components/system-status/StatusSkeleton';
import { statusTheme } from '@/components/system-status/theme';
import {
  apiMessage,
  relativeTime,
  type EditableService,
  type ServiceKey,
  type StatusData,
} from '@/components/system-status/types';
import { useTheme } from '@/components/useTheme';
import axios from 'axios';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

const REFRESH_MS = 60_000;

export default function SystemStatusPage() {
  const { isDark } = useTheme();
  const { t, i18n } = useTranslation();
  const theme = useMemo(() => statusTheme(isDark), [isDark]);

  const [data, setData] = useState<StatusData | null>(null);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [editing, setEditing] = useState<EditableService | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [togglingMonitoring, setTogglingMonitoring] = useState(false);
  const [togglingServices, setTogglingServices] = useState<ServiceKey[]>([]);

  const load = useCallback(async () => {
    try {
      const res = await axios.get('/api/admin/status');
      if (res.data.code === 1) {
        setData(res.data.data);
        setFetchedAt(new Date().toISOString());
      }
    } catch (err) {
      toast.error(apiMessage(err, t('statusPage.toast.loadFailed')));
    }
  }, [t]);

  useEffect(() => {
    load();
    const refresh = setInterval(load, REFRESH_MS);
    const tick = setInterval(() => setNow(Date.now()), 15_000);
    return () => {
      clearInterval(refresh);
      clearInterval(tick);
    };
  }, [load]);

  const runNow = async () => {
    setRunning(true);
    try {
      const res = await axios.post('/api/admin/status');
      if (res.data.code === 1) {
        const s = res.data.data.summary;
        if (s?.ran === false) toast.info(s.reason);
        else toast.success(t('statusPage.toast.runDone'));
        await load();
      }
    } catch (err) {
      toast.error(apiMessage(err, t('statusPage.toast.runFailed')));
    } finally {
      setRunning(false);
    }
  };

  const resetSection = async (section: EditableService) => {
    try {
      await axios.delete(`/api/admin/status/config?section=${section}`);
      toast.success(t('statusPage.toast.resetDone'));
      await load();
    } catch (err) {
      toast.error(apiMessage(err, t('statusPage.toast.saveFailed')));
    }
  };

  const toggleMonitoring = async (enabled: boolean) => {
    setTogglingMonitoring(true);
    try {
      await axios.put('/api/admin/status/config', { section: 'monitoring', enabled });
      toast.success(enabled ? t('statusPage.monitoring.turnedOn') : t('statusPage.monitoring.turnedOff'));
      await load();
    } catch (err) {
      toast.error(apiMessage(err, t('statusPage.toast.saveFailed')));
    } finally {
      setTogglingMonitoring(false);
    }
  };

  const toggleServicePause = async (service: ServiceKey, paused: boolean) => {
    if (togglingServices.includes(service)) return;
    setTogglingServices((s) => [...s, service]);
    try {
      await axios.put('/api/admin/status/config', { section: 'service', service, paused });
      toast.success(t(paused ? 'statusPage.monitoring.servicePaused' : 'statusPage.monitoring.serviceResumed'));
      await load();
    } catch (err) {
      toast.error(apiMessage(err, t('statusPage.toast.saveFailed')));
    } finally {
      setTogglingServices((s) => s.filter((x) => x !== service));
    }
  };

  const setNotifyEmails = (emails: string[]) =>
    setData((d) => (d ? { ...d, config: { ...d.config, notify_emails: emails } } : d));

  const closeDialog = () => setEditing(null);
  const lang = i18n.language;

  return (
    <div className={`min-h-screen ${theme.page}`}>
      <StatusHeader
        theme={theme}
        running={running}
        updatedLabel={fetchedAt ? relativeTime(fetchedAt, now, lang) : null}
        monitoringEnabled={data ? data.monitoringEnabled : null}
        togglingMonitoring={togglingMonitoring}
        onToggleMonitoring={toggleMonitoring}
        onRefresh={load}
        onRunNow={runNow}
        t={t}
      />

      <main className="mx-auto max-w-[1600px] px-6 py-6">
        {!data ? (
          <StatusSkeleton theme={theme} />
        ) : (
          <div className="space-y-6">
            <StatusHero data={data} theme={theme} now={now} lang={lang} t={t} />
            <StatsRow data={data} theme={theme} t={t} />

            <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem] items-start">
              <div className="min-w-0">
                <ChecksTable
                  data={data}
                  theme={theme}
                  now={now}
                  lang={lang}
                  t={t}
                  onEdit={setEditing}
                  onReset={resetSection}
                  onTogglePause={toggleServicePause}
                  togglingServices={togglingServices}
                />
              </div>
              <aside className="space-y-6 xl:sticky xl:top-6">
                <NotifyCard emails={data.config.notify_emails} theme={theme} t={t} onSaved={setNotifyEmails} />
                <ScheduleCard theme={theme} t={t} />
              </aside>
            </div>
          </div>
        )}
      </main>

      {data && editing === 'flytbase' && (
        <FlytbaseCredentialsDialog config={data.config} t={t} onClose={closeDialog} onSaved={load} />
      )}
      {data && editing === 'dflight' && (
        <DFlightCredentialsDialog config={data.config} t={t} onClose={closeDialog} onSaved={load} />
      )}
      {data && editing === 'dflight_pw' && (
        <DFlightCredentialsDialog mode="password" config={data.config} t={t} onClose={closeDialog} onSaved={load} />
      )}
    </div>
  );
}
