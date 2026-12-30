'use client';

import { OpmApprovalBadge } from '@/components/operation/OpmApprovalBadge';
import { TablePagination } from '@/components/tables/Pagination';
import { useKeepTablePage } from '@/components/tables/useKeepTablePage';
import { applyFresh, REFRESH_MS, useAutoRefresh } from '@/components/useAutoRefresh';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { showDFlightErrorToast } from '@/lib/dflight-toast';
import { autoApprovalText, parseAutoApproval } from '@/lib/opm-auto-approval';
import { useTimezone } from '@/components/TimezoneProvider';
import { cn, formatDateTimeInTz } from '@/lib/utils';
import { ColumnDef, getCoreRowModel, getPaginationRowModel, PaginationState, useReactTable } from '@tanstack/react-table';
import axios from 'axios';
import { Check, CheckCheck, Inbox, Loader2, Repeat, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

export interface InternalFlightRequest {
  request_id: number;
  mission_ids: number[];
  mission_code: string | null;
  mission_name: string | null;
  mission_type: string | null;
  op_type: string | null;
  location: string | null;
  scheduled_start: string | null;
  occurrences: number;
  pilot_name: string | null;
  requested_by_name: string | null;
  department: string | null;
  tool_code: string | null;
  notes: string | null;
  approval_status: 'PENDING' | 'APPROVED' | 'DENIED';
  requested_at: string | null;
  decided_at: string | null;
  decided_by_name: string | null;
  decided_by_admin?: boolean;
  decision_note: string | null;
}

const COLUMNS = ['mission', 'pilot', 'schedule', 'department', 'status', 'actions'] as const;

interface Props {
  isDark: boolean;
  filter: string;
  onFilterChange: (filter: string) => void;
  refreshKey: number;
  onPendingCountChange?: (count: number) => void;
}

const PAGE_SIZE = 8;
const PAGING_COLUMNS: ColumnDef<InternalFlightRequest>[] = [{ id: 'request', accessorKey: 'request_id' }];
const FILTERS = ['ALL', 'PENDING', 'APPROVED', 'DENIED'];

export function InternalFlightRequests({ isDark, filter, onFilterChange, refreshKey, onPendingCountChange }: Props) {
  const { t } = useTranslation();
  const { timezone } = useTimezone();
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: PAGE_SIZE });
  const [items, setItems] = useState<InternalFlightRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  // A single request, or BULK to deny every selected request with one reason.
  const [denyTarget, setDenyTarget] = useState<InternalFlightRequest | 'BULK' | null>(null);
  const [denyNote, setDenyNote] = useState('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await axios.get('/api/operation/approvals', { params: { status: filter } });
      const list: InternalFlightRequest[] = data.items ?? [];
      setItems(list);
      setSelected(new Set());
      setPagination((p) => ({ ...p, pageIndex: 0 }));
      if (filter === 'PENDING') onPendingCountChange?.(list.length);
    } catch {
      toast.error(t('operations.opmApproval.requests.loadError'));
    } finally {
      setLoading(false);
    }
  }, [filter, onPendingCountChange, t]);

  useEffect(() => { load(); }, [load, refreshKey]);

  useAutoRefresh(async (isCurrent) => {
    const { data } = await axios.get('/api/operation/approvals', { params: { status: filter } });
    const list: InternalFlightRequest[] | undefined = data.items;
    if (!Array.isArray(list) || !isCurrent()) return;
    applyFresh(setItems, list);
    // Requests someone else decided meanwhile can no longer be selected.
    const pending = new Set(list.filter((r) => r.approval_status === 'PENDING').map((r) => r.request_id));
    setSelected((prev) => ([...prev].every((id) => pending.has(id)) ? prev : new Set([...prev].filter((id) => pending.has(id)))));
  }, REFRESH_MS.live, { isBusy: () => loading || bulkBusy || busyId !== null });

  const table = useReactTable({
    data: items,
    columns: PAGING_COLUMNS,
    getRowId: (r) => String(r.request_id),
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    state: { pagination },
    onPaginationChange: setPagination,
    autoResetPageIndex: false,
  });
  useKeepTablePage(table);
  const pageItems = table.getRowModel().rows.map((row) => row.original);
  const pagePendingIds = pageItems.filter((r) => r.approval_status === 'PENDING').map((r) => r.request_id);
  const pageSelectedCount = pagePendingIds.filter((id) => selected.has(id)).length;
  const headerChecked: boolean | 'indeterminate' =
    pagePendingIds.length > 0 && pageSelectedCount === pagePendingIds.length ? true : pageSelectedCount > 0 ? 'indeterminate' : false;

  function toggleOne(id: number, checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id); else next.delete(id);
      return next;
    });
  }

  function togglePage(checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      pagePendingIds.forEach((id) => (checked ? next.add(id) : next.delete(id)));
      return next;
    });
  }

  async function decideSelected(decision: 'APPROVED' | 'DENIED', note?: string) {
    const ids = [...selected];
    if (!ids.length) return;
    setBulkBusy(true);
    try {
      const { data } = await axios.post('/api/operation/approvals/decide-bulk', {
        mission_ids: ids,
        decision,
        ...(note?.trim() ? { note: note.trim() } : {}),
      });
      const doneCount: number = data.decided?.length ?? 0;
      const failed: { mission_id: number; error: string }[] = data.failed ?? [];
      const approved = decision === 'APPROVED';
      if (doneCount > 0) {
        toast.success(t(approved ? 'operations.opmApproval.requests.bulkApprovedToast' : 'operations.opmApproval.requests.bulkDeniedToast', { count: doneCount }));
      }
      if (failed.length > 0) {
        const codes = failed.map((f) => items.find((i) => i.request_id === f.mission_id)?.mission_code ?? f.mission_id).join(', ');
        toast.error(
          t(approved ? 'operations.opmApproval.requests.bulkFailedToast' : 'operations.opmApproval.requests.bulkDenyFailedToast', { count: failed.length }),
          { description: `${codes}: ${failed[0].error}` },
        );
      }
      (data.dflight_errors ?? []).forEach((e: { missionCode: string; message: string }) =>
        showDFlightErrorToast(t('operations.newOperation.toast.dflightAuthError', { missionCode: e.missionCode }), e.message),
      );
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? t('operations.opmApproval.requests.decideError'));
    } finally {
      // The reload clears the selection, so the bulk deny dialog is closed either way.
      setDenyTarget(null);
      setDenyNote('');
      setBulkBusy(false);
      await load();
    }
  }

  async function decide(req: InternalFlightRequest, decision: 'APPROVED' | 'DENIED', note?: string) {
    setBusyId(req.request_id);
    try {
      const { data } = await axios.post('/api/operation/approvals/decide', {
        mission_id: req.request_id,
        decision,
        ...(note?.trim() ? { note: note.trim() } : {}),
      });
      toast.success(t(decision === 'APPROVED' ? 'operations.opmApproval.requests.approvedToast' : 'operations.opmApproval.requests.deniedToast'));
      (data.dflight_errors ?? []).forEach((e: { missionCode: string; message: string }) =>
        showDFlightErrorToast(t('operations.newOperation.toast.dflightAuthError', { missionCode: e.missionCode }), e.message),
      );
      setDenyTarget(null);
      setDenyNote('');
      await load();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? t('operations.opmApproval.requests.decideError'));
      await load();
    } finally {
      setBusyId(null);
    }
  }

  const card = isDark ? 'bg-[#0c0f1a] border-slate-800' : 'bg-white border-gray-200';
  const muted = isDark ? 'text-slate-500' : 'text-gray-400';
  const thCls = `px-4 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider ${muted}`;
  const tdCls = `px-4 py-3 text-xs align-top ${isDark ? 'text-slate-300' : 'text-gray-700'}`;

  return (
    <div className="max-w-[1600px] mx-auto w-full px-6 py-6">
      <div className="flex items-center gap-1.5 mb-4">
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => onFilterChange(f)}
            className={cn(
              'h-7 rounded-full px-3 text-xs font-medium border cursor-pointer transition-colors',
              filter === f
                ? 'bg-violet-600 border-violet-600 text-white'
                : isDark ? 'border-slate-700 text-slate-400 hover:bg-slate-800' : 'border-gray-200 text-gray-600 hover:bg-gray-50',
            )}
          >
            {t(`operations.opmApproval.requests.filters.${f}`)}
          </button>
        ))}
        {selected.size > 0 && (
          <div className="ml-auto flex items-center gap-2">
            <span className={`text-xs ${muted}`}>{t('operations.opmApproval.requests.selectedCount', { count: selected.size })}</span>
            <Button
              size="sm"
              variant="ghost"
              disabled={bulkBusy}
              onClick={() => setSelected(new Set())}
              className={cn('h-7 text-xs cursor-pointer', isDark && 'text-slate-300 hover:bg-slate-800')}
            >
              {t('operations.opmApproval.requests.clearSelection')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={bulkBusy || busyId !== null}
              onClick={() => { setDenyTarget('BULK'); setDenyNote(''); }}
              className="h-7 gap-1 text-xs border-red-500/40 text-red-500 hover:bg-red-500/10 cursor-pointer"
            >
              <X className="h-3 w-3" />
              {t('operations.opmApproval.requests.denySelected', { count: selected.size })}
            </Button>
            <Button
              size="sm"
              disabled={bulkBusy || busyId !== null}
              onClick={() => decideSelected('APPROVED')}
              className="h-7 gap-1 text-xs bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
            >
              {bulkBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCheck className="h-3 w-3" />}
              {t('operations.opmApproval.requests.approveSelected', { count: selected.size })}
            </Button>
          </div>
        )}
      </div>
      <div className={`rounded-xl border shadow-sm ${card}`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px]">
            <thead className={isDark ? 'bg-slate-800' : 'bg-gray-50/80'}>
              <tr>
                <th className="w-10 pl-4 py-2.5 text-left">
                  <Checkbox
                    aria-label={t('operations.opmApproval.requests.selectAll')}
                    checked={headerChecked}
                    disabled={loading || bulkBusy || pagePendingIds.length === 0}
                    onCheckedChange={(v) => togglePage(v === true)}
                    className="cursor-pointer"
                  />
                </th>
                {COLUMNS.map((c) => <th key={c} className={thCls}>{t(`operations.opmApproval.requests.columns.${c}`)}</th>)}
              </tr>
            </thead>
            <tbody className={`divide-y ${isDark ? 'divide-slate-800' : 'divide-gray-50'}`}>
              {loading ? (
                Array.from({ length: 8 }).map((_, i) => (
                  <tr key={i}>
                    <td className="pl-4 py-3"><Skeleton className="h-4 w-4 rounded" /></td>
                    {COLUMNS.map((c) => <td key={c} className="px-4 py-3"><Skeleton className="h-4 w-full rounded" /></td>)}
                  </tr>
                ))
              ) : items.length === 0 ? (
                <tr>
                  <td
                    colSpan={COLUMNS.length + 1}
                    style={{ height: PAGE_SIZE * 56 }}
                    className={`text-center align-middle text-sm ${muted}`}
                  >
                    <Inbox className="h-8 w-8 mx-auto mb-2 opacity-20" />
                    {t('operations.opmApproval.requests.empty')}
                  </td>
                </tr>
              ) : pageItems.map((r) => (
                <tr
                  key={r.request_id}
                  className={cn(
                    isDark ? 'hover:bg-slate-700/20' : 'hover:bg-gray-50/80',
                    selected.has(r.request_id) && (isDark ? 'bg-violet-500/10' : 'bg-violet-50/60'),
                  )}
                >
                  <td className="w-10 pl-4 py-3 align-top">
                    {r.approval_status === 'PENDING' && (
                      <Checkbox
                        aria-label={t('operations.opmApproval.requests.selectRow', { code: r.mission_code })}
                        checked={selected.has(r.request_id)}
                        disabled={bulkBusy || busyId === r.request_id}
                        onCheckedChange={(v) => toggleOne(r.request_id, v === true)}
                        className="cursor-pointer"
                      />
                    )}
                  </td>
                  <td className={tdCls}>
                    <div className="font-semibold">{r.mission_code}</div>
                    <div className={muted}>{r.mission_name || r.mission_type || '—'}</div>
                    {r.location && <div className={muted}>{r.location}</div>}
                    {r.occurrences > 1 && (
                      <span className="mt-1 inline-flex items-center gap-1 text-[10px] text-violet-500">
                        <Repeat className="h-3 w-3" /> {t('operations.opmApproval.requests.occurrences', { count: r.occurrences })}
                      </span>
                    )}
                  </td>
                  <td className={tdCls}>
                    <div>{r.pilot_name ?? '—'}</div>
                    {r.requested_by_name && r.requested_by_name !== r.pilot_name && (
                      <div className={muted}>{t('operations.opmApproval.requests.requestedBy', { name: r.requested_by_name })}</div>
                    )}
                  </td>
                  <td className={tdCls}>
                    {r.scheduled_start ? formatDateTimeInTz(r.scheduled_start, timezone) : '—'}
                    {r.tool_code && <div className={muted}>{r.tool_code}</div>}
                  </td>
                  <td className={tdCls}>{r.department ?? '—'}</td>
                  <td className={tdCls}>
                    {(() => {
                      const auto = r.approval_status === 'APPROVED' ? parseAutoApproval(r.decision_note) : null;
                      return (
                        <>
                          <OpmApprovalBadge status={r.approval_status} decidedByAdmin={r.decided_by_admin} autoApproved={!!auto} isDark={isDark} />
                          {r.approval_status !== 'PENDING' && (r.decided_by_name || auto) && (
                            <div className={`mt-1 ${muted}`}>
                              {[r.decided_by_name, r.decided_at ? formatDateTimeInTz(r.decided_at, timezone) : null].filter(Boolean).join(' · ')}
                            </div>
                          )}
                          {auto ? (
                            <div className={`mt-0.5 italic ${muted}`}>{autoApprovalText(t, auto)}</div>
                          ) : r.decision_note && (
                            <div className={`mt-0.5 italic ${muted}`}>&ldquo;{r.decision_note}&rdquo;</div>
                          )}
                        </>
                      );
                    })()}
                  </td>
                  <td className={tdCls}>
                    {r.approval_status === 'PENDING' && (
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          disabled={bulkBusy || busyId === r.request_id}
                          onClick={() => decide(r, 'APPROVED')}
                          className="h-7 gap-1 text-xs bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                        >
                          {busyId === r.request_id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
                          {t('operations.opmApproval.requests.approve')}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={bulkBusy || busyId === r.request_id}
                          onClick={() => { setDenyTarget(r); setDenyNote(''); }}
                          className="h-7 gap-1 text-xs border-red-500/40 text-red-500 hover:bg-red-500/10 cursor-pointer"
                        >
                          <X className="h-3 w-3" /> {t('operations.opmApproval.requests.deny')}
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <TablePagination table={table} />

      <Dialog open={!!denyTarget} onOpenChange={(open) => { if (!open && !bulkBusy) setDenyTarget(null); }}>
        <DialogContent className={isDark ? 'bg-[#0c0f1a] border-slate-800 text-slate-100' : ''}>
          <DialogHeader>
            <DialogTitle>
              {denyTarget === 'BULK'
                ? t('operations.opmApproval.requests.denySelectedTitle', { count: selected.size })
                : t('operations.opmApproval.requests.denyTitle', { code: denyTarget?.mission_code })}
            </DialogTitle>
            <DialogDescription>
              {t(denyTarget === 'BULK' ? 'operations.opmApproval.requests.denySelectedDesc' : 'operations.opmApproval.requests.denyDesc')}
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={denyNote}
            maxLength={500}
            onChange={(e) => setDenyNote(e.target.value)}
            placeholder={t('operations.opmApproval.requests.denyPlaceholder')}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setDenyTarget(null)} className="cursor-pointer">{t('common.cancel')}</Button>
            <Button
              disabled={busyId !== null || bulkBusy}
              onClick={() => {
                if (denyTarget === 'BULK') decideSelected('DENIED', denyNote);
                else if (denyTarget) decide(denyTarget, 'DENIED', denyNote);
              }}
              className="bg-red-600 hover:bg-red-700 text-white cursor-pointer"
            >
              {(busyId !== null || bulkBusy) && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
              {t('operations.opmApproval.requests.deny')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
