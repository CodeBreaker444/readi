'use client';

import { usePermissions } from '@/components/permissions/PermissionsProvider';
import axios from 'axios';
import { format } from 'date-fns';
import { BellRing, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

interface Alert {
  request_id: number;
  external_mission_id: string;
  priority: string | null;
  created_at: string;
}

/** Tells an already open flight requests page to show the external list. */
export const SHOW_EXTERNAL_EVENT = 'flight-requests:show-external';

const POLL_MS = 4000;
const URL = '/api/planning/flight-requests/alerts';

/**
 * Alerts for new external flight requests, shown on every page.
 * They never close by themselves: only the OK button removes one, and the click is stored.
 */
export function FlightRequestAlerts({ isDark }: { isDark: boolean }) {
  const { t } = useTranslation();
  const { canEdit, role } = usePermissions();
  const enabled = role !== null && role !== 'CLIENT' && canEdit('operation_flight_requests');
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [saving, setSaving] = useState<number[]>([]);
  // Bumped by every OK click, so an older poll cannot bring a closed alert back.
  const version = useRef(0);
  const polling = useRef(false);

  const poll = useCallback(async () => {
    if (document.hidden || polling.current) return;
    polling.current = true;
    const seen = version.current;
    try {
      const { data } = await axios.get(URL, { timeout: 15000 });
      if (seen === version.current) setAlerts(data.items);
    } catch {
      // Keep what is on screen; the next poll tries again.
    } finally {
      polling.current = false;
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    poll();
    const id = window.setInterval(poll, POLL_MS);
    document.addEventListener('visibilitychange', poll);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', poll);
    };
  }, [enabled, poll]);

  async function ok(requestId: number) {
    setSaving((prev) => [...prev, requestId]);
    try {
      await axios.post(URL, { request_id: requestId });
      version.current += 1;
      setAlerts((prev) => prev.filter((a) => a.request_id !== requestId));
    } catch {
      toast.error(t('planning.flightRequests.alert.okFailed'));
    } finally {
      setSaving((prev) => prev.filter((id) => id !== requestId));
    }
  }

  if (!enabled || alerts.length === 0) return null;

  return (
    <div className="pointer-events-auto fixed bottom-4 right-4 z-[9998] flex w-80 max-w-[calc(100vw-2rem)] max-h-[60vh] flex-col gap-2 overflow-y-auto">
      {alerts.map((a) => (
        <div
          key={a.request_id}
          role="alert"
          className={`shrink-0 rounded-xl border-2 p-3 shadow-2xl ${isDark ? 'border-yellow-500/70 bg-slate-900 text-slate-100' : 'border-yellow-400 bg-yellow-50 text-slate-900'}`}
        >
          <div className="flex items-start gap-2">
            <BellRing className="h-4 w-4 shrink-0 text-yellow-500" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold">{t('planning.flightRequests.alert.title')}</p>
              <p className="text-xs break-words">
                <span className="font-mono">{a.external_mission_id}</span>
                {a.priority ? ` · ${a.priority}` : ''}
              </p>
              <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>{format(new Date(a.created_at), 'dd MMM yyyy HH:mm')}</p>
            </div>
          </div>
          <div className="mt-2 flex items-center justify-end gap-3">
            <Link
              href="/operations/flight-requests?tab=external"
              onClick={() => window.dispatchEvent(new Event(SHOW_EXTERNAL_EVENT))}
              className="text-xs underline">{t('planning.flightRequests.alert.view')}</Link>
            <button
              type="button"
              onClick={() => ok(a.request_id)}
              disabled={saving.includes(a.request_id)}
              className="flex h-7 min-w-16 cursor-pointer items-center justify-center rounded-lg bg-violet-600 px-4 text-xs font-medium text-white hover:bg-violet-500 disabled:opacity-60"
            >
              {saving.includes(a.request_id) ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t('planning.flightRequests.alert.ok')}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
