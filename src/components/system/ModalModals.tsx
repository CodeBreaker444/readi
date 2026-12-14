'use client';

import LocationPicker from '@/components/system/LocationPicker';
import { Button } from '@/components/ui/button';
import { useTranslation } from 'react-i18next';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import type {
  ComponentOption,
  DroneOption,
  TicketEvent,
  TicketPriority,
  TicketType,
  UserOption,
} from '@/config/types/maintenance';
import { useTimezone } from '@/components/TimezoneProvider';
import { cn, formatDateTimeInTz } from '@/lib/utils';
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Loader2, Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import axios from 'axios';
import type { NewTicketForm, ReportForm } from './useMaintenance';

const DRONES_PER_PAGE = 8;


export const inputCls =
  'w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-violet-400 focus:border-transparent transition dark:bg-white/[0.06] dark:border-white/[0.08] dark:text-slate-100';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mb-4">
      <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide mb-1.5">
        {label}
      </label>
      {children}
    </div>
  );
}

interface StyledSelectOption {
  value: string;
  label: React.ReactNode;
  dot?: string;
  muted?: boolean;
}

function StyledSelect({
  value, onChange, options, isDark,
}: {
  value: string;
  onChange: (value: string) => void;
  options: StyledSelectOption[];
  isDark?: boolean;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger
        className={`h-10 w-full rounded-lg px-3 text-sm transition focus-visible:ring-2 focus-visible:ring-violet-500/40 ${
          isDark
            ? 'bg-white/[0.06] border-white/[0.08] text-slate-100 hover:bg-white/[0.09]'
            : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-white'
        }`}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent
        className={`rounded-xl border p-1 shadow-xl ${
          isDark ? 'bg-[#0f1320] border-white/[0.08] text-slate-200 shadow-black/50' : 'bg-white border-slate-200'
        }`}
      >
        {options.map((o) => (
          <SelectItem
            key={o.value}
            value={o.value}
            className={`cursor-pointer rounded-lg py-2 text-sm ${
              isDark
                ? 'focus:bg-violet-500/15 focus:text-violet-200 data-[state=checked]:text-violet-300'
                : 'focus:bg-violet-50 focus:text-violet-800 data-[state=checked]:text-violet-700'
            } ${o.muted ? 'text-slate-400' : ''}`}
          >
            <span className="flex items-center gap-2">
              {o.dot && <span className={`h-2 w-2 shrink-0 rounded-full ${o.dot}`} />}
              {o.label}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function ModalFooter({
  onCancel,
  onConfirm,
  confirmLabel,
  confirmClass,
  isDark,
  loading,
}: {
  onCancel: () => void;
  onConfirm: () => void;
  confirmLabel: string;
  confirmClass: string;
  isDark?: boolean;
  loading?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex justify-end gap-3 pt-2 mt-4 border-t border-slate-100 dark:border-white/[0.08]">
      <button
        type="button"
        onClick={onCancel}
        disabled={loading}
        className={`px-4 py-2 text-sm rounded-lg transition cursor-pointer disabled:opacity-50 ${
          isDark
            ? 'text-slate-300 hover:text-slate-100 hover:bg-white/[0.06]'
            : 'text-slate-600 hover:text-slate-800 hover:bg-slate-100'
        }`}
      >
        {t('common.cancel')}
      </button>
      <button
        type="button"
        onClick={onConfirm}
        disabled={loading}
        className={`px-5 py-2 cursor-pointer text-white text-sm bg-violet-600 hover:bg-violet-700 rounded-sm transition disabled:opacity-70 disabled:cursor-not-allowed flex items-center gap-2 ${confirmClass}`}
      >
        {loading && (
          <svg className="w-4 h-4 animate-spin" viewBox="0 0 24 24" fill="none">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
          </svg>
        )}
        {confirmLabel}
      </button>
    </div>
  );
}

function Modal({
  title,
  open,
  onClose,
  children,
  isDark,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  isDark?: boolean;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div
        className={`relative z-10 rounded-xl shadow-2xl border border-black/5 dark:border-white/[0.08] w-full max-w-lg flex flex-col ${
          isDark ? 'bg-[#0f1320] text-slate-100' : 'bg-white text-slate-900'
        }`}
        style={{ height: 'min(90vh, 580px)' }}
      >
        <div className={`flex items-center justify-between px-6 py-4 border-b shrink-0 ${isDark ? 'border-white/[0.08]' : 'border-slate-100'}`}>
          <h2 className="text-base font-semibold">{title}</h2>
          <button
            onClick={onClose}
            className={`cursor-pointer transition-colors ${isDark ? 'text-slate-400 hover:text-slate-100' : 'text-slate-400 hover:text-slate-600'}`}
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="overflow-y-auto flex-1 px-6 py-4">
          {children}
        </div>
      </div>
    </div>
  );
}

function ModalSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-4 py-2">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="space-y-1.5">
          <Skeleton className="h-3 w-20 rounded" />
          <Skeleton className="h-9 w-full rounded-lg" />
        </div>
      ))}
      <div className="flex justify-end gap-3 pt-2 mt-4 border-t border-slate-100 dark:border-white/[0.08]">
        <Skeleton className="h-9 w-20 rounded-lg" />
        <Skeleton className="h-9 w-28 rounded-sm" />
      </div>
    </div>
  );
}


interface NewTicketProps {
  open: boolean;
  onClose: () => void;
  drones: DroneOption[];
  components: ComponentOption[];
  users: UserOption[];
  form: NewTicketForm;
  onFormChange: (updates: Partial<NewTicketForm>) => void;
  onDroneChange: (toolId: number, ticketType?: string) => void;
  onTicketTypeChange: (ticketType: string) => void;
  onSubmit: () => void;
  isDark?: boolean;
  loading?: boolean;
}

export function NewTicketModal({
  open, onClose, drones, components, users,
  form, onFormChange, onDroneChange, onTicketTypeChange, onSubmit, isDark, loading,
}: NewTicketProps) {
  const { t } = useTranslation();
  const [dronePage, setDronePage] = useState(0);
  const [droneSearch, setDroneSearch] = useState('');

  useEffect(() => {
    setDronePage(0);
    setDroneSearch('');
  }, [drones]);

  const filteredDrones = droneSearch
    ? drones.filter((d) => {
        const q = droneSearch.toLowerCase();
        return d.tool_code?.toLowerCase().includes(q) || d.tool_desc?.toLowerCase().includes(q);
      })
    : drones;
  const totalDronePages = Math.max(1, Math.ceil(filteredDrones.length / DRONES_PER_PAGE));
  const pagedDrones = filteredDrones.slice(dronePage * DRONES_PER_PAGE, dronePage * DRONES_PER_PAGE + DRONES_PER_PAGE);
  const selectedDrone = drones.find((d) => d.tool_id === form.fk_tool_id);

  const selectTriggerCls = isDark ? 'bg-white/[0.06] border-white/[0.08] text-slate-200' : '';
  const selectContentCls = isDark ? 'bg-[#0f1320] border-white/[0.08] text-slate-200' : '';

  const toggleComponent = (componentId: number) => {
    onFormChange({
      components: form.components.includes(componentId)
        ? form.components.filter((id) => id !== componentId)
        : [...form.components, componentId],
    });
  };

  return (
    <Modal title={t('systems.maintenanceLogbook.modals.newTicket.title')} open={open} onClose={onClose} isDark={isDark}>
      {loading ? (
        <ModalSkeleton rows={5} />
      ) : (
        <>
          <Field label={t('systems.maintenanceLogbook.modals.newTicket.drone')}>
            <Select
              value={form.fk_tool_id ? String(form.fk_tool_id) : ''}
              onValueChange={(v) => onDroneChange(Number(v))}
            >
              <SelectTrigger className={`w-full truncate ${selectTriggerCls}`}>
                <SelectValue placeholder={t('systems.maintenanceLogbook.modals.newTicket.selectDrone')}>
                  {selectedDrone ? (
                    <span className="block w-full truncate text-left">{selectedDrone.tool_code} — {selectedDrone.tool_desc}</span>
                  ) : null}
                </SelectValue>
              </SelectTrigger>
              <SelectContent
                position="popper"
                align="start"
                sideOffset={4}
                className={`z-50 w-(--radix-select-trigger-width) max-h-80 overflow-hidden p-0 ${selectContentCls}`}
              >
                <div className={`p-2 pb-1 border-b ${isDark ? 'border-white/[0.08]' : ''}`}>
                  <div className="relative">
                    <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                    <input
                      className={`w-full h-7 rounded-sm border pl-7 pr-2 text-xs outline-none focus:ring-1 focus:ring-violet-500/30 ${isDark ? 'bg-white/[0.06] border-white/[0.08] text-slate-200 placeholder:text-slate-400' : 'bg-background'}`}
                      placeholder={t('systems.maintenanceLogbook.modals.newTicket.searchSystems')}
                      value={droneSearch}
                      onChange={(e) => { setDroneSearch(e.target.value); setDronePage(0); }}
                      onKeyDown={(e) => e.stopPropagation()}
                    />
                  </div>
                </div>
                <div className="overflow-y-auto max-h-60">
                  {pagedDrones.length === 0 ? (
                    <div className={`px-3 py-4 text-xs text-center ${isDark ? 'text-slate-500' : 'text-muted-foreground'}`}>
                      {t('systems.maintenanceLogbook.modals.newTicket.noSystemsFound')}
                    </div>
                  ) : (
                    pagedDrones.map((d) => (
                      <SelectItem key={d.tool_id} value={String(d.tool_id)} disabled={d.tool_status === 'DISMISSED'}>
                        <span className="flex items-center justify-between gap-2 w-full">
                          <span className="truncate">{d.tool_code} — {d.tool_desc}</span>
                          <span className="text-[10px] uppercase font-semibold opacity-70 shrink-0">{d.tool_status}</span>
                        </span>
                      </SelectItem>
                    ))
                  )}
                </div>
                {filteredDrones.length > DRONES_PER_PAGE && (
                  <div className={`flex items-center justify-between px-3 py-1.5 border-t text-xs ${isDark ? 'border-white/[0.08] text-slate-400' : 'border-slate-100 text-slate-500'}`}>
                    <button
                      type="button"
                      onClick={(e) => { e.preventDefault(); setDronePage((p) => Math.max(0, p - 1)); }}
                      disabled={dronePage === 0}
                      className="flex items-center gap-1 px-2 py-1 rounded disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-500/10 cursor-pointer"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" /> {t('common.previous')}
                    </button>
                    <span>{dronePage + 1} / {totalDronePages}</span>
                    <button
                      type="button"
                      onClick={(e) => { e.preventDefault(); setDronePage((p) => Math.min(totalDronePages - 1, p + 1)); }}
                      disabled={dronePage >= totalDronePages - 1}
                      className="flex items-center gap-1 px-2 py-1 rounded disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-500/10 cursor-pointer"
                    >
                      {t('common.next')} <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </SelectContent>
            </Select>
          </Field>

          {form.fk_tool_id > 0 && (
            <Field label={t('systems.maintenanceLogbook.modals.newTicket.components')}>
              {components.length === 0 ? (
                <div className={`rounded-lg border px-3 py-2 text-sm ${isDark ? 'border-white/[0.08] text-slate-400' : 'border-slate-200 text-slate-400'}`}>
                  {t('systems.maintenanceLogbook.modals.newTicket.noComponentsFound')}
                </div>
              ) : (
                <div className={`max-h-[160px] overflow-y-auto rounded-lg border divide-y ${isDark ? 'border-white/[0.08] divide-white/[0.08]' : 'border-slate-200 divide-slate-100'}`}>
                  {components.map((c) => {
                    const blocked = c.ticket_blocked ?? ['NOT_OPERATIONAL', 'DECOMMISSIONED', 'DISMISSED'].includes(c.component_status);
                    const checked = !blocked && form.components.includes(c.tool_component_id);
                    return (
                      <label
                        key={c.tool_component_id}
                        className={`flex items-center gap-2 px-3 py-2 text-sm transition ${
                          blocked
                            ? 'opacity-50 cursor-not-allowed ' + (isDark ? 'text-slate-500 bg-[#0f1320]/40' : 'text-slate-400 bg-slate-50')
                            : checked
                              ? 'cursor-pointer ' + (isDark ? 'bg-violet-500/20 text-slate-100' : 'bg-violet-50 text-slate-900')
                              : 'cursor-pointer ' + (isDark ? 'text-slate-300 hover:bg-white/[0.06]' : 'text-slate-700 hover:bg-slate-50')
                        }`}
                      >
                        <input
                          type="checkbox"
                          className="h-4 w-4 shrink-0 rounded border-slate-300 text-violet-600 focus:ring-violet-400 cursor-pointer disabled:cursor-not-allowed dark:border-white/[0.08]"
                          checked={checked}
                          disabled={blocked}
                          onChange={() => toggleComponent(c.tool_component_id)}
                        />
                        <span className="truncate flex-1">{c.component_code || c.component_type}</span>
                        {c.component_status && c.component_status !== 'OPERATIONAL' && (
                          <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-semibold ${isDark ? 'border-white/[0.08] text-slate-400' : 'border-slate-300 text-slate-500'}`}>
                            {c.component_status.replace(/_/g, ' ')}
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
              )}
            </Field>
          )}

          <div className="grid grid-cols-2 gap-4">
            <Field label={t('systems.maintenanceLogbook.modals.newTicket.type')}>
              <StyledSelect
                isDark={isDark}
                value={form.type}
                onChange={onTicketTypeChange}
                options={[
                  { value: 'BASIC', label: t('systems.maintenanceLogbook.modals.newTicket.typeBasic') },
                  { value: 'STANDARD', label: t('systems.maintenanceLogbook.modals.newTicket.typeStandard') },
                  { value: 'EXTRAORDINARY', label: t('systems.maintenanceLogbook.modals.newTicket.typeExtraordinary') },
                ]}
              />
            </Field>
            <Field label={t('systems.maintenanceLogbook.modals.newTicket.priority')}>
              <StyledSelect
                isDark={isDark}
                value={form.priority}
                onChange={(v) => onFormChange({ priority: v as TicketPriority })}
                options={[
                  { value: 'HIGH', label: 'HIGH', dot: 'bg-red-500' },
                  { value: 'MEDIUM', label: 'MEDIUM', dot: 'bg-amber-500' },
                  { value: 'LOW', label: 'LOW', dot: 'bg-emerald-500' },
                ]}
              />
            </Field>
          </div>

          <Field label={t('systems.maintenanceLogbook.modals.newTicket.assignTo')}>
            <StyledSelect
              isDark={isDark}
              value={String(form.assigned_to)}
              onChange={(v) => onFormChange({ assigned_to: Number(v) })}
              options={[
                { value: '0', label: t('systems.maintenanceLogbook.modals.newTicket.selectTechnician'), muted: true },
                ...users.map((u) => ({ value: String(u.user_id), label: `${u.fullname} (${u.user_profile})` })),
              ]}
            />
          </Field>

          <Field label={t('systems.maintenanceLogbook.modals.newTicket.note')}>
            <textarea
              className={inputCls}
              rows={3}
              value={form.note}
              onChange={(e) => onFormChange({ note: e.target.value })}
              placeholder={t('systems.maintenanceLogbook.modals.newTicket.notePlaceholder')}
            />
          </Field>

          <Field label={t('systems.maintenanceLogbook.modals.newTicket.location')}>
            <LocationPicker
              lat={form.latitude}
              lng={form.longitude}
              onChange={(lat, lng) => onFormChange({ latitude: lat, longitude: lng })}
              isDark={isDark}
            />
          </Field>

          <Field label={t('systems.components.common.pseudoName')}>
            <input
              type="text"
              className={inputCls}
              value={form.location_pseudo_name}
              onChange={(e) => onFormChange({ location_pseudo_name: e.target.value })}
              placeholder={t('systems.components.common.pseudoNamePlaceholder')}
            />
          </Field>

          <ModalFooter
            onCancel={onClose}
            onConfirm={onSubmit}
            confirmLabel={t('systems.maintenanceLogbook.modals.newTicket.createTicket')}
            confirmClass="bg-black hover:bg-black/60 text-white"
            isDark={isDark}
          />
        </>
      )}
    </Modal>
  );
}

interface ExpiryRenewalRow {
  component_id: number;
  component_name: string | null;
  component_code: string | null;
  renewal: {
    expiration_date?: { from: string; to: string };
    expiration_flights?: { from: number; to: number };
    expiration_flight_hours?: { from: number; to: number };
  };
}

export function CloseTicketModal({
  open, onClose, note, onNoteChange, onSubmit, isDark, loading, isInProgress, ticketId,
}: {
  ticketId?: number | null;
  open: boolean;
  onClose: () => void;
  note: string;
  onNoteChange: (v: string) => void;
  onSubmit: () => void;
  isDark?: boolean;
  loading?: boolean;
  isInProgress?: boolean;
}) {
  const { t, i18n } = useTranslation();
  // Expired components (expiry not permanent) that this ticket renews when it is closed, with their new values.
  const [renewals, setRenewals] = useState<ExpiryRenewalRow[]>([]);
  useEffect(() => {
    if (!open || !ticketId) { setRenewals([]); return; }
    let cancelled = false;
    axios
      .get('/api/system/maintenance/tickets/expiry-renewals', { params: { ticket_id: ticketId } })
      .then((res) => { if (!cancelled) setRenewals(res.data?.renewals ?? []); })
      .catch(() => { if (!cancelled) setRenewals([]); }); // the preview is informational; closing still works without it
    return () => { cancelled = true; };
  }, [open, ticketId]);
  const fmtDate = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString(i18n.language);
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent
        className={cn(
          'max-w-125! w-[95vw] max-h-[85vh] overflow-hidden flex flex-col p-0',
          isDark ? 'bg-[#0f1320] border-white/[0.08]' : 'bg-white border-slate-200'
        )}
      >
        <DialogHeader
          className={cn(
            'px-6 pb-4 pt-6 shrink-0',
            isDark ? 'bg-[#0a0e1a]/60' : 'bg-slate-50 border-b border-slate-200'
          )}
        >
          <div className="flex items-center gap-3">
            <div className={cn(
              'flex h-9 w-9 items-center justify-center rounded-lg',
              isDark ? 'bg-emerald-500/10 text-emerald-400' : 'bg-emerald-50 text-emerald-600'
            )}>
              <CheckCircle2 className="h-4.5 w-4.5" />
            </div>
            <div>
              <DialogTitle className={cn('text-base font-bold', isDark ? 'text-slate-100' : 'text-slate-900')}>
                {t('systems.maintenanceLogbook.modals.closeTicket.title')}
              </DialogTitle>
              <p className={cn('mt-0.5 text-[12px]', isDark ? 'text-slate-500' : 'text-slate-400')}>
                {t('systems.maintenanceLogbook.modals.closeTicket.subtitle')}
              </p>
            </div>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          <div>
            <label className={cn('text-xs font-medium block mb-1.5', isDark ? 'text-slate-400' : 'text-slate-600')}>
              {t('systems.maintenanceLogbook.modals.closeTicket.closingNote')} <span className="text-red-500">*</span>
            </label>
            <Textarea
              value={note}
              onChange={(e) => onNoteChange(e.target.value)}
              placeholder={t('systems.maintenanceLogbook.modals.closeTicket.notePlaceholder')}
              rows={4}
              className={cn(
                'text-sm resize-none',
                isDark ? 'bg-[#0f1320] border-white/[0.08] text-slate-200 placeholder:text-slate-400' : ''
              )}
            />
          </div>

          {renewals.length > 0 && (
            <div className={cn(
              'rounded-lg px-3 py-2.5 text-[11px] border',
              isDark ? 'bg-sky-500/10 text-sky-300 border-sky-500/30' : 'bg-sky-50 text-sky-800 border-sky-200'
            )}>
              <p className="font-semibold">{t('systems.maintenanceLogbook.modals.closeTicket.expiryRenewal.title')}</p>
              <p className="mt-0.5 opacity-90">{t('systems.maintenanceLogbook.modals.closeTicket.expiryRenewal.hint')}</p>
              <ul className="mt-2 space-y-1.5">
                {renewals.map((r) => (
                  <li key={r.component_id}>
                    <span className="font-medium">{r.component_code || r.component_name || `#${r.component_id}`}</span>
                    {r.renewal.expiration_date && (
                      <span className="block">
                        {t('systems.maintenanceLogbook.modals.closeTicket.expiryRenewal.date', { from: fmtDate(r.renewal.expiration_date.from), to: fmtDate(r.renewal.expiration_date.to) })}
                      </span>
                    )}
                    {r.renewal.expiration_flights && (
                      <span className="block">
                        {t('systems.maintenanceLogbook.modals.closeTicket.expiryRenewal.flights', { from: r.renewal.expiration_flights.from, to: r.renewal.expiration_flights.to })}
                      </span>
                    )}
                    {r.renewal.expiration_flight_hours && (
                      <span className="block">
                        {t('systems.maintenanceLogbook.modals.closeTicket.expiryRenewal.flightHours', { from: r.renewal.expiration_flight_hours.from, to: r.renewal.expiration_flight_hours.to })}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {isInProgress && (
            <div className="flex items-start gap-2 rounded-lg px-3 py-2.5 text-[11px] bg-yellow-400/20 border border-yellow-400/40 text-yellow-600 dark:text-yellow-400">
              <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
              <span>This ticket is still <strong>In Progress</strong> — the technician has an active intervention that has not been ended. Closing now will override it.</span>
            </div>
          )}

          <div className={cn(
            'flex items-start gap-2 rounded-lg px-3 py-2.5 text-[11px]',
            isDark
              ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
              : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
          )}>
            <CheckCircle2 className="h-3.5 w-3.5 mt-0.5 shrink-0" />
            <span>{t('systems.maintenanceLogbook.modals.closeTicket.warningMessage')}</span>
          </div>
        </div>

        <div className={cn(
          'flex items-center justify-end gap-2 px-6 py-4 border-t shrink-0',
          isDark ? 'border-white/[0.06] bg-[#0a0e1a]/30' : 'border-slate-200 bg-slate-50'
        )}>
          <Button
            variant="outline"
            onClick={onClose}
            disabled={loading}
            className={cn('h-9 px-4 text-sm', isDark ? 'border-white/[0.08] text-slate-300 hover:bg-white/[0.06]' : '')}
          >
            {t('systems.maintenanceLogbook.modals.closeTicket.cancel')}
          </Button>
          <Button
            onClick={onSubmit}
            disabled={loading || !note.trim()}
            className="h-9 cursor-pointer px-4 text-sm bg-emerald-600 hover:bg-emerald-500 text-white"
          >
            {loading ? (
              <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />{t('systems.maintenanceLogbook.modals.closeTicket.closing')}</>
            ) : (
              t('systems.maintenanceLogbook.modals.closeTicket.closeTicket')
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}


export function AssignTicketModal({
  open, onClose, users, assignTo, onAssignChange, onSubmit, isDark, loading,
}: {
  open: boolean;
  onClose: () => void;
  users: UserOption[];
  assignTo: number;
  onAssignChange: (id: number) => void;
  onSubmit: () => void;
  isDark?: boolean;
  loading?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Modal title={t('systems.maintenanceLogbook.modals.assignTicket.title')} open={open} onClose={onClose} isDark={isDark}>
      {loading ? (
        <ModalSkeleton rows={1} />
      ) : (
        <>
          <Field label={t('systems.maintenanceLogbook.modals.assignTicket.technician')}>
            <StyledSelect
              isDark={isDark}
              value={String(assignTo)}
              onChange={(v) => onAssignChange(Number(v))}
              options={[
                { value: '0', label: t('systems.maintenanceLogbook.modals.assignTicket.selectTechnician'), muted: true },
                ...users.map((u) => ({ value: String(u.user_id), label: `${u.fullname} (${u.user_profile})` })),
              ]}
            />
          </Field>
          <ModalFooter
            onCancel={onClose}
            onConfirm={onSubmit}
            confirmLabel={t('systems.maintenanceLogbook.modals.assignTicket.assign')}
            confirmClass="bg-violet-600 hover:bg-violet-700"
            isDark={isDark}
          />
        </>
      )}
    </Modal>
  );
}


export function ReportModal({
  open, onClose, form, onFormChange, onSubmit, isDark, loading, canClose,
}: {
  open: boolean;
  onClose: () => void;
  form: ReportForm;
  onFormChange: (updates: Partial<ReportForm>) => void;
  onSubmit: (file?: File) => void;
  isDark?: boolean;
  loading?: boolean;
  canClose?: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const { t } = useTranslation();

  return (
    <Modal title={t('systems.maintenanceLogbook.modals.interventionReport.title')} open={open} onClose={onClose} isDark={isDark}>
      <div className="grid grid-cols-2 gap-4">
        <Field label={t('systems.maintenanceLogbook.modals.interventionReport.workStart')}>
          <input
            type="datetime-local"
            className={inputCls}
            value={form.work_start}
            onChange={(e) => onFormChange({ work_start: e.target.value })}
          />
        </Field>
        <Field label={t('systems.maintenanceLogbook.modals.interventionReport.workEnd')}>
          <input
            type="datetime-local"
            className={inputCls}
            value={form.work_end}
            onChange={(e) => onFormChange({ work_end: e.target.value })}
          />
        </Field>
      </div>
      <Field label={t('systems.maintenanceLogbook.modals.interventionReport.report')}>
        <textarea
          className={inputCls}
          rows={4}
          value={form.text}
          onChange={(e) => onFormChange({ text: e.target.value })}
          placeholder={t('systems.maintenanceLogbook.modals.interventionReport.reportPlaceholder')}
        />
      </Field>
      <Field label={t('systems.maintenanceLogbook.modals.interventionReport.attachment')}>
        <input ref={fileRef} type="file" className={inputCls} />
      </Field>
      {canClose && (
        <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300 cursor-pointer mb-2">
          <input
            type="checkbox"
            className="w-4 h-4 rounded text-violet-600"
            checked={form.close}
            onChange={(e) => onFormChange({ close: e.target.checked })}
          />
          {t('systems.maintenanceLogbook.modals.interventionReport.closeOnSave')}
        </label>
      )}
      <ModalFooter
        onCancel={onClose}
        onConfirm={() => onSubmit(fileRef.current?.files?.[0])}
        confirmLabel={t('systems.maintenanceLogbook.modals.interventionReport.saveReport')}
        confirmClass="bg-emerald-600 hover:bg-emerald-700"
        isDark={isDark}
        loading={loading}
      />
    </Modal>
  );
}


export function UploadModal({
  open, onClose, desc, onDescChange, onSubmit, isDark, loading,
}: {
  open: boolean;
  onClose: () => void;
  desc: string;
  onDescChange: (v: string) => void;
  onSubmit: (file: File) => void;
  isDark?: boolean;
  loading?: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const { t } = useTranslation();

  return (
    <Modal title={t('systems.maintenanceLogbook.modals.uploadAttachment.title')} open={open} onClose={onClose} isDark={isDark}>
      <Field label={t('systems.maintenanceLogbook.modals.uploadAttachment.description')}>
        <input
          className={inputCls}
          value={desc}
          onChange={(e) => onDescChange(e.target.value)}
          placeholder={t('systems.maintenanceLogbook.modals.uploadAttachment.filePlaceholder')}
        />
      </Field>
      <Field label={t('systems.maintenanceLogbook.modals.uploadAttachment.file')}>
        <input ref={fileRef} type="file" className={inputCls} />
      </Field>
      <ModalFooter
        onCancel={onClose}
        onConfirm={() => {
          const file = fileRef.current?.files?.[0];
          if (!file) { toast.error(t('systems.maintenanceLogbook.toasts.selectFile')); return; }
          onSubmit(file);
        }}
        confirmLabel={t('systems.maintenanceLogbook.modals.uploadAttachment.upload')}
        confirmClass="bg-violet-600 hover:bg-violet-700"
        isDark={isDark}
        loading={loading}
      />
    </Modal>
  );
}


export function EventsModal({
  open, onClose, ticketId, events, isDark, loading,
}: {
  open: boolean;
  onClose: () => void;
  ticketId: number | null;
  events: TicketEvent[];
  isDark?: boolean;
  loading?: boolean;
}) {
  const { t } = useTranslation();
  const { timezone } = useTimezone();
  return (
    <Modal
      title={ticketId
        ? t('systems.maintenanceLogbook.modals.eventHistory.ticketTitle', { id: ticketId })
        : t('systems.maintenanceLogbook.modals.eventHistory.title')}
      open={open}
      onClose={onClose}
      isDark={isDark}
    >
      {loading ? (
        <div className="space-y-3 py-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex gap-3 items-start ml-6">
              <div className="space-y-1.5 flex-1">
                <Skeleton className="h-5 w-20 rounded-full" />
                <Skeleton className="h-4 w-full rounded" />
                <Skeleton className="h-3 w-24 rounded" />
              </div>
            </div>
          ))}
        </div>
      ) : events.length === 0 ? (
        <p className="text-sm text-slate-400 py-6 text-center">{t('systems.maintenanceLogbook.modals.eventHistory.noEvents')}</p>
      ) : (
        <ol className="relative border-l border-violet-200 ml-3 space-y-4">
          {events.map((ev) => (
            <li key={ev.event_id} className="ml-6">
              <div className="absolute -left-1.5 mt-1.5 w-3 h-3 bg-violet-500 rounded-full border-2 border-white dark:border-white/[0.06]" />
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-violet-100 text-violet-700 mb-1">
                {ev.event_type}
              </span>
              <p className="text-sm text-slate-700 dark:text-slate-300">{ev.event_message}</p>
              <div className="flex items-center gap-2 mt-0.5">
                {ev.created_by && (
                  <span className="text-xs text-slate-500 dark:text-slate-400">{ev.created_by}</span>
                )}
                {ev.created_by && <span className="text-xs text-slate-300 dark:text-slate-400">·</span>}
                <time className="text-xs text-slate-400">{formatDateTimeInTz(ev.created_at, timezone)}</time>
              </div>
            </li>
          ))}
        </ol>
      )}
      <div className="flex justify-end mt-4">
        <button
          onClick={onClose}
          className="cursor-pointer px-4 py-2 text-sm text-slate-600 hover:text-slate-800 dark:text-slate-300 dark:hover:text-white transition"
        >
          {t('systems.maintenanceLogbook.modals.eventHistory.close')}
        </button>
      </div>
    </Modal>
  );
}
