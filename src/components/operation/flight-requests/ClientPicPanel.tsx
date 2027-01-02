'use client';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import axios from 'axios';
import { Info } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

interface ClientRow { client_id: number; client_name: string; pic_id: number | null; pic_name: string | null }
interface PicRow { user_id: number; name: string }

const NONE = 'NONE';

export function ClientPicPanel({ isDark, onSaved }: {
  isDark: boolean;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [pics, setPics] = useState<PicRow[]>([]);
  const [draft, setDraft] = useState<Record<number, string>>({});
  const [saving, setSaving] = useState<number | null>(null);
  // Starts true so the skeleton shows from the first render, before the list is requested.
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await axios.get('/api/planning/flight-requests/client-pic');
      setClients(data.clients ?? []);
      setPics(data.pics ?? []);
      setDraft({});
    } catch {
      toast.error(t('planning.flightRequests.clientPic.loadError', 'Could not load clients and pilots'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { load(); }, [load]);

  async function save(c: ClientRow) {
    const value = draft[c.client_id] ?? (c.pic_id ? String(c.pic_id) : NONE);
    setSaving(c.client_id);
    try {
      const { data } = await axios.post('/api/planning/flight-requests/client-pic', {
        client_id: c.client_id,
        pic_id: value === NONE ? null : Number(value),
      });
      toast.success(value === NONE
        ? t('planning.flightRequests.clientPic.cleared', 'Pilot mapping removed')
        : t('planning.flightRequests.clientPic.saved', 'Client mapped to pilot ({{count}} open request(s) assigned)', { count: data.mapped ?? 0 }));
      await load();
      onSaved();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? t('planning.flightRequests.clientPic.saveError', 'Could not save'));
    } finally {
      setSaving(null);
    }
  }

  const showSkeleton = loading && clients.length === 0;

  return (
    <div className="space-y-3">
        <div className={cn('flex gap-2 rounded-lg border px-3 py-2 text-xs', isDark ? 'border-sky-500/30 bg-sky-500/10 text-sky-200' : 'border-sky-200 bg-sky-50 text-sky-800')}>
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            {t('planning.flightRequests.clientPic.scopeNote', 'Only requests not linked to a mission yet (New or Acknowledged) are assigned now, plus every new request. Requests already assigned to a mission, in progress, completed, rejected or cancelled are not changed, and existing missions keep their pilot.')}
          </span>
        </div>
        <div className="space-y-3">
          {showSkeleton && Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className={cn('flex flex-col gap-2 rounded-lg border p-2.5 sm:flex-row sm:items-center sm:border-0 sm:p-0', isDark ? 'border-slate-800' : 'border-gray-200')}>
              <Skeleton className="h-4 w-2/3 flex-1 sm:w-auto" />
              <div className="flex items-center gap-2">
                <Skeleton className="h-9 flex-1 sm:h-8 sm:w-48 sm:flex-none" />
                <Skeleton className="h-9 w-16 sm:h-8" />
              </div>
            </div>
          ))}
          {!loading && clients.length === 0 && (
            <p className={cn('text-xs', isDark ? 'text-slate-400' : 'text-gray-500')}>{t('planning.flightRequests.clientPic.noClients', 'No clients')}</p>
          )}
          {clients.map((c) => {
            const current = c.pic_id ? String(c.pic_id) : NONE;
            const value = draft[c.client_id] ?? current;
            return (
              <div key={c.client_id} className={cn('flex flex-col gap-2 rounded-lg border p-2.5 sm:flex-row sm:items-center sm:border-0 sm:p-0', isDark ? 'border-slate-800' : 'border-gray-200')}>
                <span className={cn('min-w-0 flex-1 break-words text-sm font-medium', isDark ? 'text-slate-100' : 'text-slate-900')}>{c.client_name}</span>
                <div className="flex items-center gap-2">
                <Select value={value} onValueChange={(v) => setDraft((d) => ({ ...d, [c.client_id]: v }))}>
                  <SelectTrigger className={cn('h-9 min-w-0 flex-1 text-xs sm:h-8 sm:w-48 sm:flex-none', isDark ? 'bg-slate-800 border-slate-700 text-slate-200' : 'bg-gray-50 border-gray-200 text-slate-800')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className={isDark ? 'bg-[#0c0f1a] border-slate-800 text-slate-200' : ''}>
                    <SelectItem value={NONE}>{t('planning.flightRequests.clientPic.none', 'No fixed pilot')}</SelectItem>
                    {pics.map((p) => <SelectItem key={p.user_id} value={String(p.user_id)}>{p.name}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Button size="sm" className="h-9 bg-violet-600 text-xs text-white hover:bg-violet-500 disabled:opacity-40 sm:h-8" disabled={value === current || saving === c.client_id} onClick={() => save(c)}>
                  {t('common.save', 'Save')}
                </Button>
                </div>
              </div>
            );
          })}
        </div>
    </div>
  );
}
