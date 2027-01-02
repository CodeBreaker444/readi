'use client';

import { ClientPicPanel } from '@/components/operation/flight-requests/ClientPicPanel';
import { useTimezone } from '@/components/TimezoneProvider';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { findOverlap, isValidSlot, type RosterSlot } from '@/lib/flight-request-roster';
import { cn } from '@/lib/utils';
import axios from 'axios';
import { AlertTriangle, ArrowLeft, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

interface Roster { roster_id: number; name: string; slots: RosterSlot[] }
interface Schedule { schedule_id: number; roster_id: number; client_id: number; start_date: string; end_date: string; weekdays: number[]; timezone: string }
interface Data {
  rosters: Roster[];
  schedules: Schedule[];
  clients: { client_id: number; client_name: string }[];
  pics: { user_id: number; name: string }[];
}
interface DraftSlot { start: string; end: string; pic: string }
interface Draft { rosterId: number | null; name: string; slots: DraftSlot[] }

const API = '/api/planning/flight-requests/roster';
const EMPTY: Data = { rosters: [], schedules: [], clients: [], pics: [] };
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const newDraft = (): Draft => ({ rosterId: null, name: '', slots: [{ start: '08:00', end: '09:00', pic: '' }] });
const dayName = (day: number, lang: string) =>
  new Intl.DateTimeFormat(lang, { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2023, 0, 1 + day)));

 
export function PicAssignmentDialog({ open, isDark, onClose, onSaved }: {
  open: boolean;
  isDark: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { timezone } = useTimezone();
  const [tab, setTab] = useState<'clients' | 'schedules' | 'configs'>('clients');
  const [data, setData] = useState<Data>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  // The draft as it was opened, to notice unsaved changes.
  const [opened, setOpened] = useState('');
  // Confirmation popup: deletes `toDelete`, or discards the draft when it is null.
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [toDelete, setToDelete] = useState<Roster | null>(null);
  const [rosterId, setRosterId] = useState('');
  const [clientId, setClientId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [weeks, setWeeks] = useState('1');
  const [weekdays, setWeekdays] = useState<number[]>(WEEK);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axios.get(API);
      setData(res.data);
    } catch {
      toast.error(t('planning.flightRequests.roster.loadError', 'Could not load the schedules'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (!open) return;
    setDraft(null);
    // en-CA formats as YYYY-MM-DD.
    setStartDate(new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date()));
    load();
  }, [open, load, timezone]);

  async function send(request: () => Promise<unknown>, success: string): Promise<boolean> {
    setBusy(true);
    try {
      await request();
      toast.success(success);
      await load();
      return true;
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? t('planning.flightRequests.roster.saveError', 'Could not save'));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const rosterOf = (id: number) => data.rosters.find((r) => r.roster_id === id);
  const clientOf = (id: number) => data.clients.find((c) => c.client_id === id)?.client_name ?? `#${id}`;
  const picOf = (id: number) => data.pics.find((p) => p.user_id === id)?.name
    ?? t('planning.flightRequests.roster.inactivePic', 'Inactive pilot');
  const slotText = (slots: RosterSlot[]) => slots.map((s) => `${s.start}–${s.end} ${picOf(s.pic_id)}`).join(' · ');

  const inactiveWarning = (slots: RosterSlot[]) => slots.some((s) => !data.pics.some((p) => p.user_id === s.pic_id)) && (
    <p className="flex items-start gap-1.5 text-xs text-amber-500">
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      {t('planning.flightRequests.roster.inactiveWarning', 'A pilot in this configuration is no longer active. Edit it and choose another pilot.')}
    </p>
  );

  const draftSlots = draft?.slots.map((s) => ({ start: s.start, end: s.end, pic_id: Number(s.pic) })) ?? [];
  const overlap = findOverlap(draftSlots.filter(isValidSlot));
  const canSave = !!draft && draft.name.trim() !== '' && draftSlots.length > 0 && !overlap
    && draftSlots.every((s) => s.pic_id > 0 && isValidSlot(s));

  const setSlot = (index: number, patch: Partial<DraftSlot>) =>
    setDraft((d) => d && { ...d, slots: d.slots.map((s, i) => (i === index ? { ...s, ...patch } : s)) });

  function openDraft(d: Draft) {
    setOpened(JSON.stringify(d));
    setDraft(d);
  }

  /** Back to the list of saved configurations. */
  function closeDraft() {
    if (draft && JSON.stringify(draft) !== opened) {
      setToDelete(null);
      setConfirmOpen(true);
      return;
    }
    setDraft(null);
  }

  function addSlot() {
    setDraft((d) => {
      if (!d) return d;
      const start = d.slots.at(-1)?.end || '08:00';
      const end = `${String((Number(start.slice(0, 2)) + 1) % 24).padStart(2, '0')}${start.slice(2)}`;
      return { ...d, slots: [...d.slots, { start, end, pic: '' }] };
    });
  }

  async function saveDraft() {
    if (!draft) return;
    const body = { name: draft.name.trim(), slots: draftSlots };
    const ok = await send(
      () => (draft.rosterId ? axios.put(`${API}/${draft.rosterId}`, body) : axios.post(API, body)),
      t('planning.flightRequests.roster.saved', 'Configuration saved'),
    );
    if (ok) setDraft(null);
  }

  function removeRoster(r: Roster) {
    setToDelete(r);
    setConfirmOpen(true);
  }

  function onConfirmed() {
    if (!toDelete) {
      setDraft(null);
      return;
    }
    send(() => axios.delete(`${API}/${toDelete.roster_id}`), t('planning.flightRequests.roster.deleted', 'Configuration deleted'));
  }

  const applySchedule = () => send(
    () => axios.post(`${API}/schedules`, {
      roster_id: Number(rosterId),
      client_id: Number(clientId),
      start_date: startDate,
      weeks: Number(weeks),
      weekdays,
      timezone,
    }),
    t('planning.flightRequests.roster.scheduled', 'Schedule saved'),
  );

  const weekCount = Number(weeks);
  const canApply = !!rosterOf(Number(rosterId)) && !!clientId && !!startDate && weekdays.length > 0
    && Number.isInteger(weekCount) && weekCount >= 1 && weekCount <= 52;

  // 16px text on phones: iOS zooms the page into smaller inputs.
  const field = cn('h-9 w-full min-w-0 text-base sm:h-8 sm:text-xs md:text-xs sm:data-[size=default]:h-8', isDark ? 'bg-slate-800 border-slate-700 text-slate-200' : 'bg-gray-50 border-gray-200 text-slate-800');
  const menu = isDark ? 'bg-[#0c0f1a] border-slate-800 text-slate-200' : '';
  const card = cn('rounded-lg border p-3', isDark ? 'border-slate-800' : 'border-gray-200');
  const muted = cn('text-xs', isDark ? 'text-slate-400' : 'text-gray-500');
  const primary = 'h-9 bg-violet-600 text-xs text-white hover:bg-violet-500 disabled:opacity-40 sm:h-8';

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className={cn('flex h-[min(760px,92dvh)] w-[calc(100vw-1.5rem)] max-w-2xl flex-col gap-3 p-4 sm:max-w-2xl sm:p-6', isDark && 'bg-[#0c0f1a] border-slate-800 text-slate-100')}>
        <DialogHeader className="shrink-0 pr-6 text-left">
          <DialogTitle>{t('planning.flightRequests.roster.title', 'PIC assignment')}</DialogTitle>
        </DialogHeader>

        <div className="flex shrink-0 flex-wrap gap-1.5">
          {(['clients', 'schedules', 'configs'] as const).map((key) => (
            <Button key={key} size="sm" variant={tab === key ? 'default' : 'outline'} className={cn('h-8 text-xs', tab === key && 'bg-violet-600 text-white hover:bg-violet-500')} onClick={() => { if (key === 'configs' && tab === 'configs') closeDraft(); setTab(key); }}>
              {key === 'clients' ? t('planning.flightRequests.roster.tabClients', 'Fixed pilots')
                : key === 'schedules' ? t('planning.flightRequests.roster.tabSchedules', 'Schedules')
                : t('planning.flightRequests.roster.tabConfigs', 'Saved configurations')}
            </Button>
          ))}
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pr-1 [scrollbar-gutter:stable]">
          <DialogDescription className={cn('text-xs', isDark && 'text-slate-400')}>
            {tab === 'clients'
              ? t('planning.flightRequests.clientPic.desc', 'All external flight requests of the client are assigned to the chosen PIC. The PIC and the client’s OPMs are notified.')
              : t('planning.flightRequests.roster.desc', 'A new external request goes to the PIC whose slot covers its requested start time (or arrival time if it has none). Outside the slots the client’s fixed pilot applies.')}
          </DialogDescription>
          <div className={tab === 'clients' ? '' : 'hidden'}>
            <ClientPicPanel isDark={isDark} onSaved={onSaved} />
          </div>
          {tab !== 'clients' && loading && data === EMPTY && <Skeleton className="h-32 w-full" />}

          {tab === 'schedules' && !(loading && data === EMPTY) && (
            <>
              {data.rosters.length === 0 ? (
                <p className={muted}>{t('planning.flightRequests.roster.needConfig', 'Save a configuration first, then schedule it for a client.')}</p>
              ) : (
                <div className={cn(card, 'space-y-2')}>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Select value={rosterId} onValueChange={setRosterId}>
                      <SelectTrigger className={field}><SelectValue placeholder={t('planning.flightRequests.roster.config', 'Configuration')} /></SelectTrigger>
                      <SelectContent className={menu}>
                        {data.rosters.map((r) => <SelectItem key={r.roster_id} value={String(r.roster_id)}>{r.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <Select value={clientId} onValueChange={setClientId}>
                      <SelectTrigger className={field}><SelectValue placeholder={t('planning.flightRequests.roster.client', 'Client')} /></SelectTrigger>
                      <SelectContent className={menu}>
                        {data.clients.map((c) => <SelectItem key={c.client_id} value={String(c.client_id)}>{c.client_name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <label className={cn(muted, 'space-y-1')}>
                      {t('planning.flightRequests.roster.startDate', 'Start date')}
                      <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={field} />
                    </label>
                    <label className={cn(muted, 'space-y-1')}>
                      {t('planning.flightRequests.roster.weeks', 'Repeat for (weeks)')}
                      <Input type="number" min={1} max={52} value={weeks} onChange={(e) => setWeeks(e.target.value)} className={field} />
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {WEEK.map((day) => {
                      const on = weekdays.includes(day);
                      return (
                        <button
                          key={day}
                          type="button"
                          aria-pressed={on}
                          onClick={() => setWeekdays((w) => (on ? w.filter((d) => d !== day) : [...w, day]))}
                          className={cn('h-9 rounded-full px-3 text-xs sm:h-7 font-medium cursor-pointer', on ? 'bg-violet-600 text-white' : isDark ? 'bg-slate-800 text-slate-400' : 'bg-gray-100 text-gray-500')}
                        >
                          {dayName(day, i18n.language)}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className={muted}>{t('planning.flightRequests.roster.timezone', 'Times are in {{timezone}}', { timezone })}</span>
                    <Button size="sm" className={primary} disabled={!canApply || busy} onClick={applySchedule}>
                      {t('planning.flightRequests.roster.apply', 'Add schedule')}
                    </Button>
                  </div>
                </div>
              )}

              {data.schedules.length === 0 && <p className={muted}>{t('planning.flightRequests.roster.noSchedules', 'No current or upcoming schedule.')}</p>}
              {data.schedules.map((s) => (
                <div key={s.schedule_id} className={cn(card, 'flex items-start gap-2')}>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="text-sm font-medium break-words">{clientOf(s.client_id)} — {rosterOf(s.roster_id)?.name}</p>
                    <p className={muted}>{s.start_date} → {s.end_date} · {WEEK.filter((d) => s.weekdays.includes(d)).map((d) => dayName(d, i18n.language)).join(', ')} · {s.timezone}</p>
                    <p className={cn(muted, 'break-words')}>{slotText(rosterOf(s.roster_id)?.slots ?? [])}</p>
                    {inactiveWarning(rosterOf(s.roster_id)?.slots ?? [])}
                  </div>
                  <Button
                    variant="ghost" size="sm" className="h-8 w-8 p-0" disabled={busy}
                    aria-label={t('planning.flightRequests.roster.removeSchedule', 'Remove schedule')}
                    onClick={() => send(() => axios.delete(`${API}/schedules/${s.schedule_id}`), t('planning.flightRequests.roster.removed', 'Schedule removed'))}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-red-500" />
                  </Button>
                </div>
              ))}
            </>
          )}

          {tab === 'configs' && !(loading && data === EMPTY) && (draft ? (
            <div className={cn(card, 'space-y-2')}>
              <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs" disabled={busy} onClick={closeDraft}>
                <ArrowLeft className="h-3.5 w-3.5" /> {t('planning.flightRequests.roster.back', 'Back to saved configurations')}
              </Button>
              <Input
                value={draft.name}
                maxLength={100}
                placeholder={t('planning.flightRequests.roster.namePlaceholder', 'Name, e.g. FR-1')}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                className={field}
              />
              {draft.slots.map((s, i) => (
                <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2 sm:grid-cols-[7rem_7rem_minmax(0,1fr)_auto]">
                  <Input type="time" value={s.start} onChange={(e) => setSlot(i, { start: e.target.value })} className={field} aria-label={t('planning.flightRequests.roster.from', 'From')} />
                  <Input type="time" value={s.end} onChange={(e) => setSlot(i, { end: e.target.value })} className={field} aria-label={t('planning.flightRequests.roster.to', 'To')} />
                  <Select value={s.pic} onValueChange={(pic) => setSlot(i, { pic })}>
                    <SelectTrigger className={cn(field, 'order-last col-span-3 sm:order-none sm:col-span-1')}><SelectValue placeholder={t('planning.flightRequests.roster.pic', 'Pilot')} /></SelectTrigger>
                    <SelectContent className={menu}>
                      {data.pics.map((p) => <SelectItem key={p.user_id} value={String(p.user_id)}>{p.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Button variant="ghost" size="sm" className="h-8 w-8 p-0" aria-label={t('planning.flightRequests.roster.removeSlot', 'Remove slot')} onClick={() => setDraft({ ...draft, slots: draft.slots.filter((_, j) => j !== i) })}>
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
              {draft.slots.some((s) => s.start && s.end && !isValidSlot(s)) && (
                <p className="text-xs text-red-500">{t('planning.flightRequests.roster.invalidSlot', 'A slot must end after it starts. Split a night shift at midnight (00:00).')}</p>
              )}
              {overlap && (
                <p className="text-xs text-red-500">{t('planning.flightRequests.roster.overlap', 'Slots overlap: only one pilot per slot.')}</p>
              )}
              <div className="flex flex-wrap justify-between gap-2">
                <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={addSlot}>
                  <Plus className="h-3.5 w-3.5" /> {t('planning.flightRequests.roster.addSlot', 'Add slot')}
                </Button>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" className="h-8 text-xs" disabled={busy} onClick={closeDraft}>{t('common.cancel', 'Cancel')}</Button>
                  <Button size="sm" className={primary} disabled={!canSave || busy} onClick={saveDraft}>{t('common.save', 'Save')}</Button>
                </div>
              </div>
            </div>
          ) : (
            <>
              <Button size="sm" className={cn(primary, 'gap-1.5')} onClick={() => openDraft(newDraft())}>
                <Plus className="h-3.5 w-3.5" /> {t('planning.flightRequests.roster.newConfig', 'New configuration')}
              </Button>
              {data.rosters.map((r) => (
                <div key={r.roster_id} className={cn(card, 'flex items-start gap-2')}>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="text-sm font-medium break-words">{r.name}</p>
                    <p className={cn(muted, 'break-words')}>{slotText(r.slots)}</p>
                    {inactiveWarning(r.slots)}
                  </div>
                  <Button
                    variant="ghost" size="sm" className="h-8 w-8 p-0"
                    aria-label={t('planning.flightRequests.roster.edit', 'Edit')}
                    onClick={() => openDraft({ rosterId: r.roster_id, name: r.name, slots: r.slots.map((s) => ({ start: s.start, end: s.end, pic: data.pics.some((p) => p.user_id === s.pic_id) ? String(s.pic_id) : '' })) })}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button variant="ghost" size="sm" className="h-8 w-8 p-0" disabled={busy} aria-label={t('planning.flightRequests.roster.delete', 'Delete')} onClick={() => removeRoster(r)}>
                    <Trash2 className="h-3.5 w-3.5 text-red-500" />
                  </Button>
                </div>
              ))}
            </>
          ))}
        </div>

        <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
          <AlertDialogContent className={isDark ? 'bg-[#0c0f1a] border-slate-800 text-slate-100' : ''}>
            <AlertDialogHeader>
              <AlertDialogTitle className="break-words">
                {toDelete
                  ? t('planning.flightRequests.roster.confirmDelete', 'Delete "{{name}}" and all its schedules?', { name: toDelete.name })
                  : t('planning.flightRequests.roster.confirmDiscard', 'Discard your unsaved changes?')}
              </AlertDialogTitle>
              <AlertDialogDescription className={isDark ? 'text-slate-400' : ''}>
                {toDelete
                  ? t('planning.flightRequests.roster.confirmDeleteDesc', 'This cannot be undone. Requests already assigned keep their pilot.')
                  : t('planning.flightRequests.roster.confirmDiscardDesc', 'What you entered in this configuration will be lost.')}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className={isDark ? 'border-slate-700 bg-transparent text-slate-300 hover:bg-slate-800' : ''}>
                {toDelete ? t('common.cancel', 'Cancel') : t('planning.flightRequests.roster.keepEditing', 'Keep editing')}
              </AlertDialogCancel>
              <AlertDialogAction className="bg-red-600 text-white hover:bg-red-500" onClick={onConfirmed}>
                {toDelete ? t('planning.flightRequests.roster.delete', 'Delete') : t('planning.flightRequests.roster.discard', 'Discard')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}
