'use client';

import { useAuthorization } from '@/components/authorization/AuthorizationProvider';
import { usePermissions } from '@/components/permissions/PermissionsProvider';
import { ClientPicDialog } from '@/components/operation/flight-requests/ClientPicDialog';
import { RosterDialog } from '@/components/operation/flight-requests/RosterDialog';
import { SHOW_EXTERNAL_EVENT } from '@/components/operation/flight-requests/FlightRequestAlerts';
import { FlightRequestDetailModal } from '@/components/operation/flight-requests/FlightRequestDetailModal';
import { FlightRequestsHeader } from '@/components/operation/flight-requests/FlightRequestsHeader';
import { FlightRequestsLogModal } from '@/components/operation/flight-requests/FlightRequestsLogModal';
import { FlightRequestLinkMissionModal } from '@/components/operation/flight-requests/FlightRequestLinkMissionModal';
import { FlightRequestsStats } from '@/components/operation/flight-requests/FlightRequestsStats';
import { InternalFlightRequests } from '@/components/operation/flight-requests/InternalFlightRequests';
import { FlightRequest, createFlightRequestColumns } from '@/components/tables/flightRequestsColumns';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { REFRESH_MS, useAutoRefresh } from '@/components/useAutoRefresh';
import { toastAfterDccAction } from '@/lib/dcc-toast';
import { cn } from '@/lib/utils';
import type { DccCallbackResult } from '@/types/dcc-callback';
import { flexRender, getCoreRowModel, getPaginationRowModel, useReactTable } from '@tanstack/react-table';
import axios from 'axios';
import { MapPin } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { TablePagination } from '../tables/Pagination';
import { useTheme } from '../useTheme';

const INTERNAL_FILTERS = ['PENDING', 'APPROVED', 'DENIED', 'ALL'];
// How often the external requests are re-fetched in the background.
const POLL_MS = 4000;

export default function FlightRequestsTable() {
  const { isDark } = useTheme();
  const { t } = useTranslation();
  const { requireAuthorization } = useAuthorization();
  const { role, canEdit, loading: permissionsLoading } = usePermissions();
  const getsAlerts = canEdit('operation_flight_requests');
  // A ref, so the list is not reloaded when the permissions arrive.
  const getsAlertsRef = useRef(getsAlerts);
  useEffect(() => { getsAlertsRef.current = getsAlerts; }, [getsAlerts]);
  // Only OPM-level roles decide internal approvals; a PIC only has the External tab.
  const canSeeInternal = role !== null && ['OPM', 'ADMIN', 'SUPERADMIN'].includes(role);
  const [selectedTab, setTab] = useState<'internal' | 'external'>('internal');
  const tab = canSeeInternal ? selectedTab : 'external';
  const [internalPending, setInternalPending] = useState(0);
  const [internalFilter, setInternalFilter] = useState('PENDING');
  const [internalRefresh, setInternalRefresh] = useState(0);
  // Every status is fetched and filtered here, so a new request is noticed whatever filter is selected.
  const [allRequests, setAllRequests] = useState<FlightRequest[]>([]);
  const [lastSync, setLastSync] = useState<Date | null>(null);
  const [syncFailed, setSyncFailed] = useState(false);
  // Requests that arrived while the page was open and have not been acknowledged by the user yet.
  const [newIds, setNewIds] = useState<number[]>([]);
  const fetchSeq = useRef(0);
  const inFlight = useRef(0);
  const knownIds = useRef<Set<number> | null>(null);
  const lastPayload = useRef('');
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [assigning, setAssigning] = useState<number | null>(null);
  const [denying, setDenying] = useState<number | null>(null);
  const [denyTarget, setDenyTarget] = useState<number | null>(null);
  const [denyNote, setDenyNote] = useState('');
  const [deleting, setDeleting] = useState<number | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<number | null>(null);

  const [selectedRequest, setSelectedRequest] = useState<FlightRequest | null>(null);

  const [logModal, setLogModal] = useState<{ request_id: number; mission_id: string } | null>(null);

  const [logStatus, setLogStatus] = useState<
    { has_log: boolean; logs: Array<{ log_id: number; original_filename: string; flytbase_flight_id: string | null; uploaded_at: string }>; reason?: string } | null
  >(null);
  const [logStatusLoading, setLogStatusLoading] = useState(false);

  const [availableFlights, setAvailableFlights] = useState<Array<{ flight_id: string; flight_name?: string; start_time?: number; drone_name?: string }>>([]);
  const [flightsLoading, setFlightsLoading] = useState(false);
  const [selectedFlightId, setSelectedFlightId] = useState('');

  const [archiving, setArchiving] = useState(false);
  const [pushingLog, setPushingLog] = useState(false);

  const [filterClient, setFilterClient] = useState('ALL');
  const [clientPicOpen, setClientPicOpen] = useState(false);
  const [rosterOpen, setRosterOpen] = useState(false);
  // Request picked for "Link to Mission".
  const [linkTarget, setLinkTarget] = useState<FlightRequest | null>(null);
  const statusOptions = ['ALL', 'NEW', 'ACKNOWLEDGED', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'ISSUE', 'REJECTED', 'CANCELLED'];

  const fetchRequests = useCallback(async (background: boolean) => {
    // Only the latest fetch may apply its result, so a slow poll cannot undo a newer state.
    const seq = ++fetchSeq.current;
    inFlight.current += 1;
    if (!background) setLoading(true);
    try {
      const { data } = await axios.post('/api/planning/flight-requests', { status: 'ALL' }, { timeout: 15000 });
      if (seq !== fetchSeq.current) return;
      const items: FlightRequest[] = data.items;
      setLastSync(new Date());
      setSyncFailed(false);

      const known = knownIds.current;
      const arrived = known ? items.filter((r) => !known.has(r.request_id)) : [];
      knownIds.current = new Set([...(known ?? []), ...items.map((r) => r.request_id)]);
      if (arrived.length > 0) {
        setNewIds((prev) => [...prev, ...arrived.map((r) => r.request_id)]);
        if (!getsAlertsRef.current) toast.info(t('planning.flightRequests.live.newRequest', { ids: arrived.map((r) => r.external_mission_id).join(', ') }));
      }

      // Unchanged data is not applied again, so the table and the open modal are left alone.
      const payload = JSON.stringify(items);
      if (payload === lastPayload.current) return;
      lastPayload.current = payload;
      setAllRequests(items);
      // A request that is gone (deleted, or no longer visible to this user) is not counted as new.
      setNewIds((prev) => prev.filter((id) => items.some((r) => r.request_id === id)));
      setSelectedRequest((open) => {
        const next = open && items.find((r) => r.request_id === open.request_id);
        if (!open || !next || JSON.stringify(next) === JSON.stringify(open)) return open;
        // Keep the same waypoint object when it has not changed, so the map is not rebuilt.
        const sameWaypoint = JSON.stringify(next.waypoint) === JSON.stringify(open.waypoint);
        return sameWaypoint ? { ...next, waypoint: open.waypoint } : next;
      });
    } catch {
      if (seq !== fetchSeq.current) return;
      setSyncFailed(true);
      if (!background) toast.error(t('planning.flightRequests.loadError'));
    } finally {
      inFlight.current -= 1;
      if (seq === fetchSeq.current) setLoading(false);
    }
  }, [t]);

  const load = useCallback(() => fetchRequests(false), [fetchRequests]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const poll = () => {
      if (!document.hidden && inFlight.current === 0) fetchRequests(true);
    };
    const id = window.setInterval(poll, POLL_MS);
    // Catch up as soon as the browser tab is shown again.
    document.addEventListener('visibilitychange', poll);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', poll);
    };
  }, [fetchRequests]);

  const requests = useMemo(
    () => (filterStatus === 'ALL' ? allRequests : allRequests.filter((r) => r.dcc_status === filterStatus)),
    [allRequests, filterStatus],
  );

  // "View" on a new-request alert: show the external list unfiltered, from this page or any other.
  useEffect(() => {
    const showExternal = () => {
      setTab('external');
      setFilterStatus('ALL');
      setFilterClient('ALL');
    };
    if (new URLSearchParams(window.location.search).get('tab') === 'external') showExternal();
    window.addEventListener(SHOW_EXTERNAL_EVENT, showExternal);
    return () => window.removeEventListener(SHOW_EXTERNAL_EVENT, showExternal);
  }, []);

  // Pending badge on the Internal pill — also shown while the External tab is open.
  useEffect(() => {
    if (!canSeeInternal) return;
    axios.get('/api/operation/approvals', { params: { status: 'PENDING' } })
      .then(({ data }) => setInternalPending((data.items ?? []).length))
      .catch(() => {});
  }, [canSeeInternal]);

  useAutoRefresh(async (isCurrent) => {
    const { data } = await axios.get('/api/operation/approvals', { params: { status: 'PENDING' } });
    if (Array.isArray(data.items) && isCurrent()) setInternalPending(data.items.length);
  }, REFRESH_MS.live, { enabled: canSeeInternal });

  // Deny opens a dialog so the OPM can add a reason, which is sent to the client's DCC as `note`.
  function handleDeny(request_id: number) {
    setDenyNote('');
    setDenyTarget(request_id);
  }

  async function confirmDeny() {
    if (denyTarget === null) return;
    const request_id = denyTarget;
    const note = denyNote.trim();
    setDenyTarget(null);
    setDenying(request_id);
    try {
      const { data } = await axios.post<{ code: number; dcc?: DccCallbackResult }>(
        '/api/planning/flight-requests/deny',
        { request_id, ...(note ? { note } : {}) },
      );
      toastAfterDccAction(t('planning.flightRequests.denied'), data.dcc);
      setSelectedRequest(null);
      await load();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? t('planning.flightRequests.linkError'));
    } finally {
      setDenying(null);
    }
  }

  async function handleAcknowledge(request_id: number) {
    setAssigning(request_id);
    try {
      const { data } = await axios.post<{ code: number; dcc?: DccCallbackResult }>(
        '/api/planning/flight-requests/assign',
        { request_id },
      );
      toastAfterDccAction(t('planning.flightRequests.acknowledged2'), data.dcc);
      setSelectedRequest(null);
      await load();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? t('planning.flightRequests.acknowledgeError'));
    } finally {
      setAssigning(null);
    }
  }

  async function handleDelete() {
    if (!deleteConfirm) return;
    const request_id = deleteConfirm;

    try {
      await requireAuthorization({
        actionType: 'delete',
        entityType: 'flight_request',
        entityId: String(request_id),
        label: `Delete Flight Request: #${request_id}`,
      });
    } catch {
      return;
    }

    setDeleteConfirm(null);
    setDeleting(request_id);
    try {
      await axios.delete(`/api/planning/flight-requests/${request_id}`);
      toast.success(t('planning.flightRequests.deleteSuccess'));
      // Drop any poll still in flight, which could bring the deleted row back.
      fetchSeq.current += 1;
      lastPayload.current = '';
      setAllRequests((prev) => prev.filter((r) => r.request_id !== request_id));
      setNewIds((prev) => prev.filter((id) => id !== request_id));
      setLoading(false);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? t('planning.flightRequests.deleteError'));
    } finally {
      setDeleting(null);
    }
  }

  async function openLogModal(request_id: number, mission_id: string) {
    setLogModal({ request_id, mission_id });
    setLogStatus(null);
    setSelectedFlightId('');
    setAvailableFlights([]);

    // Check if a log is already linked
    setLogStatusLoading(true);
    try {
      const { data } = await axios.get(`/api/planning/flight-requests/${request_id}/log-status`);
      setLogStatus({ has_log: data.has_log, logs: data.logs ?? [], reason: data.reason });
    } catch {
      setLogStatus({ has_log: false, logs: [] });
    } finally {
      setLogStatusLoading(false);
    }

    // Load FlytBase flights in parallel for the picker
    setFlightsLoading(true);
    try {
      const { data } = await axios.get('/api/flytbase/flights?mode=latest');
      setAvailableFlights(data.flights ?? []);
    } catch (err: any) {
      toast.error(err)
    } finally {
      setFlightsLoading(false);
    }
  }

  async function handleArchiveLog() {
    if (!logModal || !selectedFlightId) return;
    setArchiving(true);
    try {
      await axios.post('/api/planning/flight-requests/logs', {
        action: 'link',
        request_id: logModal.request_id,
        flight_id: selectedFlightId,
      });
      toast.success(t('planning.flightRequests.archiveSuccess'));
      const { data } = await axios.get(`/api/planning/flight-requests/${logModal.request_id}/log-status`);
      setLogStatus({ has_log: data.has_log, logs: data.logs ?? [] });
      setSelectedFlightId('');
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? t('planning.flightRequests.archiveError'));
    } finally {
      setArchiving(false);
    }
  }

  async function handlePushLog() {
    if (!logModal) return;
    setPushingLog(true);
    try {
      const { data } = await axios.post<{ code: number; dcc?: DccCallbackResult }>(
        '/api/planning/flight-requests/logs',
        { action: 'push', request_id: logModal.request_id },
      );
      toastAfterDccAction(t('planning.flightRequests.pushSuccess'), data.dcc);
      setLogModal(null);
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? t('planning.flightRequests.pushError'));
    } finally {
      setPushingLog(false);
    }
  }

  const columns = useMemo(() => createFlightRequestColumns({
    deleting,
    isDark,
    t,
    onView: (request) => {
      setNewIds((prev) => prev.filter((id) => id !== request.request_id));
      setSelectedRequest(request);
    },
    onDelete: (id) => setDeleteConfirm(id),
  }), [deleting, isDark, t]);

  const clientOptions = useMemo(
    () => [...new Set(requests.map((r) => r.client_name).filter((n): n is string => !!n))].sort((a, b) => a.localeCompare(b)),
    [requests],
  );
  const hasUnassignedClient = useMemo(() => requests.some((r) => !r.client_name), [requests]);
  const visibleRequests = useMemo(() => {
    if (filterClient === 'ALL') return requests;
    if (filterClient === 'NONE') return requests.filter((r) => !r.client_name);
    return requests.filter((r) => `name:${r.client_name}` === filterClient);
  }, [requests, filterClient]);

  const table = useReactTable({
    data: visibleRequests,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 8 } },
    // Background refreshes must not send the user back to the first page.
    autoResetPageIndex: false,
  });

  useEffect(() => { table.setPageIndex(0); }, [table, filterStatus, filterClient]);

  const pageCount = table.getPageCount();
  const { pageIndex } = table.getState().pagination;
  useEffect(() => {
    if (pageCount > 0 && pageIndex >= pageCount) table.setPageIndex(pageCount - 1);
  }, [table, pageCount, pageIndex]);

  const card = isDark ? 'bg-[#0c0f1a] border-slate-800' : 'bg-white border-gray-200';
  const thCls = `px-2.5 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider ${isDark ? 'text-slate-500' : 'text-gray-400'}`;
  const tdCls = `px-2.5 py-3 text-xs ${isDark ? 'text-slate-300' : 'text-gray-700'}`;
  // The Actions column stays pinned to the right edge, so it is never scrolled out of view.
  // Opaque equivalents of the translucent card/row colours, so the pinned cell blends in.
  const stickyBg = isDark ? 'bg-[#0c0f1a] group-hover:bg-slate-900' : 'bg-white group-hover:bg-[#fafafb]';
  const stickyCls = `sticky right-0 z-10 shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.25)] ${stickyBg}`;

  return (
    <div className={`flex flex-col min-h-screen w-full ${isDark ? 'bg-slate-950' : 'bg-gray-50'}`}>

      <FlightRequestsHeader
        isDark={isDark}
        filterStatus={tab === 'internal' ? internalFilter : filterStatus}
        statuses={tab === 'internal' ? INTERNAL_FILTERS : statusOptions}
        getStatusLabel={(status) => tab === 'internal'
          ? t(`operations.opmApproval.requests.filters.${status}`)
          : t(`planning.flightRequests.statuses.${status}`)}
        tab={tab}
        hideFilter={tab === 'internal'}
        onTabChange={setTab}
        clients={clientOptions}
        hasUnassignedClient={hasUnassignedClient}
        filterClient={filterClient}
        onClientChange={role === 'PIC' ? undefined : setFilterClient}
        internalPending={internalPending}
        showInternal={canSeeInternal}
        onFilterChange={tab === 'internal' ? setInternalFilter : setFilterStatus}
        onRefresh={tab === 'internal' ? () => setInternalRefresh((n) => n + 1) : load}
        newCount={newIds.length}
        lastSync={lastSync}
        syncFailed={syncFailed}
        onShowNew={() => {
          // Newest first: with no filters the new requests are at the top of the first page.
          setFilterStatus('ALL');
          setFilterClient('ALL');
          table.setPageIndex(0);
          setNewIds([]);
        }}
        onAssignClients={canSeeInternal ? () => setClientPicOpen(true) : undefined}
        onSchedule={canSeeInternal ? () => setRosterOpen(true) : undefined}
      />
      <ClientPicDialog open={clientPicOpen} isDark={isDark} onClose={() => setClientPicOpen(false)} onSaved={load} />
      <RosterDialog open={rosterOpen} isDark={isDark} onClose={() => setRosterOpen(false)} />

      {permissionsLoading ? (
        // The role decides which tab opens, so neither tab's layout is shown before it is known.
        <div className="max-w-[1600px] mx-auto w-full px-6 pb-8">
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      ) : tab === 'internal' ? (
        <InternalFlightRequests
          isDark={isDark}
          filter={internalFilter}
          onFilterChange={setInternalFilter}
          refreshKey={internalRefresh}
          onPendingCountChange={setInternalPending}
        />
      ) : (
      <>
      <FlightRequestsStats isDark={isDark} requests={requests} />

      <div className="max-w-[1600px] mx-auto w-full px-6 pb-8">
        <div className={`rounded-xl border shadow-sm ${card}`}>
          <div className="overflow-x-auto rounded-xl">
            <table className="w-full min-w-[1000px]">
              <thead className={isDark ? 'bg-slate-950' : 'bg-gray-50'}>
                {table.getHeaderGroups().map((hg) => (
                  <tr key={hg.id}>
                    {hg.headers.map((header) => (
                      <th key={header.id} className={`${thCls} ${header.column.id === 'actions' ? `${stickyCls} ${isDark ? '!bg-slate-950' : '!bg-gray-50'}` : ''}`}>
                        {flexRender(header.column.columnDef.header, header.getContext())}
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody className={`divide-y ${isDark ? 'divide-slate-800' : 'divide-gray-50'}`}>
                {loading ? (
                  Array.from({ length: 8 }).map((_, i) => (
                    <tr key={i}>
                      {Array.from({ length: columns.length }).map((_, j) => (
                        <td key={j} className="px-4 py-3"><Skeleton className="h-4 w-full rounded" /></td>
                      ))}
                    </tr>
                  ))
                ) : table.getRowModel().rows.length === 0 ? (
                  <tr>
                    <td colSpan={columns.length} className={`py-14 text-center text-sm ${isDark ? 'text-slate-500' : 'text-gray-400'}`}>
                      <MapPin className="h-8 w-8 mx-auto mb-2 opacity-20" />
                      {t('planning.flightRequests.noRequests')}
                    </td>
                  </tr>
                ) : (
                  table.getRowModel().rows.map((row) => (
                    <tr key={row.id} className={`group ${isDark ? 'hover:bg-slate-700/20' : 'hover:bg-gray-50/80'}`}>
                      {row.getVisibleCells().map((cell) => (
                        <td key={cell.id} className={`${tdCls} ${cell.column.id === 'actions' ? stickyCls : ''}`}>
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
        <TablePagination table={table} />
      </div>
      </>
      )}

      <FlightRequestDetailModal
        request={selectedRequest}
        isDark={isDark}
        assigning={assigning}
        denying={denying}
        onClose={() => setSelectedRequest(null)}
        onAcknowledge={handleAcknowledge}
        onDeny={handleDeny}
        onOpenLinkModal={(r) => setLinkTarget(r)}
        onOpenLogModal={openLogModal}
      />

      <AlertDialog open={denyTarget !== null} onOpenChange={(open) => { if (!open) setDenyTarget(null); }}>
        <AlertDialogContent className={isDark ? 'bg-[#0c0f1a] border-slate-800 text-slate-100' : ''}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('planning.flightRequests.denyTitle')}</AlertDialogTitle>
            <AlertDialogDescription className={isDark ? 'text-slate-400' : ''}>
              {t('planning.flightRequests.denyDesc')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Textarea
            value={denyNote}
            onChange={(e) => setDenyNote(e.target.value)}
            maxLength={500}
            rows={3}
            placeholder={t('planning.flightRequests.denyNotePlaceholder')}
            className={isDark ? 'bg-slate-950 border-slate-800 text-slate-100' : ''}
          />
          <AlertDialogFooter>
            <AlertDialogCancel className={isDark ? 'border-slate-700 text-slate-300 hover:bg-slate-800 bg-transparent cursor-pointer' : 'cursor-pointer'}>
              {t('common.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction onClick={confirmDeny} className="bg-red-600 cursor-pointer hover:bg-red-500 text-white">
              {t('planning.flightRequests.denyConfirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deleteConfirm !== null} onOpenChange={(open) => { if (!open) setDeleteConfirm(null); }}>
        <AlertDialogContent className={isDark ? 'bg-[#0c0f1a] border-slate-800 text-slate-100' : ''}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('planning.flightRequests.deleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription className={isDark ? 'text-slate-400' : ''}>
              {t('planning.flightRequests.deleteDesc')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className={isDark ? 'border-slate-700 text-slate-300 hover:bg-slate-800 bg-transparent cursor-pointer' : 'cursor-pointer'}>
              {t('common.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-red-600 cursor-pointer hover:bg-red-500 text-white">
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <FlightRequestsLogModal
        isDark={isDark}
        logModal={logModal}
        logStatus={logStatus}
        logStatusLoading={logStatusLoading}
        flightsLoading={flightsLoading}
        availableFlights={availableFlights}
        selectedFlightId={selectedFlightId}
        archiving={archiving}
        pushingLog={pushingLog}
        onSelectFlight={setSelectedFlightId}
        onArchive={handleArchiveLog}
        onPush={handlePushLog}
        onClose={() => setLogModal(null)}
      />

      <FlightRequestLinkMissionModal
        request={linkTarget}
        isDark={isDark}
        onClose={() => setLinkTarget(null)}
        onLinked={load}
      />
    </div>
  );
}
