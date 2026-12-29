'use client';

import '@/lib/i18n/config';
import {
  EMPTY_EVENT_FILTERS,
  EventFilterPanel,
  FILTER_ALL,
  type EventFilters,
} from '@/components/logbook/event/EventFilterPanel';
import { EventDetailDialog } from '@/components/logbook/event/EventDetailDialog';
import { EventLogbookTable } from '@/components/logbook/event/EventLogbookTable';
import { useEventDeepLink } from '@/components/logbook/event/useEventDeepLink';
import { eventUi } from '@/components/logbook/event/event-ui';
import { useTheme } from '@/components/useTheme';
import { applyFresh, REFRESH_MS, useAutoRefresh } from '@/components/useAutoRefresh';
import type { EventLogbookItem } from '@/config/types/event-logbook';
import { cn } from '@/lib/utils';
import axios from 'axios';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

// Defined once so the dialog does not reload the event on every render.
const clientDetailUrl = (id: number) => `/api/client-portal/events/${id}`;

export default function ClientEventsPage() {
  const { isDark } = useTheme();
  const { eventId, open: openEvent, close: closeEvent } = useEventDeepLink();
  const { t } = useTranslation();
  const ui = eventUi(isDark);

  const [filters, setFilters] = useState<EventFilters>(EMPTY_EVENT_FILTERS);
  const [data, setData] = useState<EventLogbookItem[]>([]);
  const [loading, setLoading] = useState(true);

  // The last search as sent, so a refresh does not apply filters that are still being chosen.
  const lastQuery = useRef<Record<string, unknown> | null>(null);

  const fetchData = useCallback(
    async (f: EventFilters) => {
      setLoading(true);
      try {
        const query = {
          event_type_id: f.type === FILTER_ALL ? undefined : Number(f.type),
          date_start: f.from ? new Date(`${f.from}T00:00:00`).toISOString() : undefined,
          date_end: f.to ? new Date(`${f.to}T23:59:59.999`).toISOString() : undefined,
        };
        lastQuery.current = query;
        const res = await axios.post('/api/client-portal/events', query);
        setData(res.data.data ?? []);
      } catch (err: any) {
        toast.error(err?.response?.data?.error ?? t('logbooks.eventLogbook.loadError'));
        setData([]);
      } finally {
        setLoading(false);
      }
    },
    [t],
  );

  useEffect(() => {
    fetchData(EMPTY_EVENT_FILTERS);
  }, []);

  useAutoRefresh(async (isCurrent) => {
    if (!lastQuery.current) return;
    const res = await axios.post('/api/client-portal/events', lastQuery.current);
    if (isCurrent()) applyFresh(setData, res.data.data);
  }, REFRESH_MS.slow, { isBusy: () => loading });

  return (
    <div className="flex min-h-screen flex-col">
      <div
        className={cn(
          'sticky top-0 z-30 mb-6 px-4 py-4 backdrop-blur-md transition-colors sm:px-6',
          isDark ? 'border-b border-slate-800 bg-slate-900/80 text-slate-100' : 'border-b border-slate-200 bg-white/80 text-slate-900',
        )}
      >
        <div className="mx-auto flex max-w-[1800px] items-center gap-3">
          <div className="h-6 w-1 shrink-0 rounded-full bg-violet-600" />
          <div>
            <h1 className="text-base font-semibold tracking-tight">{t('logbooks.eventLogbook.title')}</h1>
            <p className={cn('text-xs', ui.faint)}>{t('logbooks.eventLogbook.clientSubtitle')}</p>
          </div>
        </div>
      </div>

      <div className="mx-auto w-full max-w-[1800px] flex-1 space-y-4 px-4 pb-8 sm:px-6">
        <EventFilterPanel
          filters={filters}
          onChange={setFilters}
          onSearch={() => fetchData(filters)}
          onReset={() => {
            setFilters(EMPTY_EVENT_FILTERS);
            fetchData(EMPTY_EVENT_FILTERS);
          }}
          isDark={isDark}
        />
        <EventLogbookTable
          data={data}
          loading={loading}
          showPilot={false}
          isDark={isDark}
          attachmentsUrl={(id) => `/api/client-portal/events/${id}/attachments`}
          onView={openEvent}
        />
      </div>

      <EventDetailDialog eventId={eventId} onClose={closeEvent} onChanged={() => fetchData(filters)} isDark={isDark} detailUrl={clientDetailUrl} />
    </div>
  );
}
