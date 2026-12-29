'use client';

import { useAuthorization } from '@/components/authorization/AuthorizationProvider';
import { usePermissions } from '@/components/permissions/PermissionsProvider';
import type { DFlightTrajectoryCircle } from '@/config/types/operation';
import GeneralCommunicationDialog from '@/components/operation/GeneralCommunicationDialog';
import ImportOperationDialog from '@/components/operation/ImportOperationDialog';
import ReportComponentsDialog from '@/components/operation/ReportComponentsDialog';
import { NewOperationModal, type FlightRequestMissionContext } from '@/components/operation/NewOperationModal';
import {
  AttachmentsDialog,
  DeleteDialog,
} from '@/components/operation/OperationDialogs';
import { OperationDetailSheet } from '@/components/operation/table/OperationDetailSheet';
import MissionZonesModal from '@/components/operation/MissionZonesModal';
import { OperationsBatchBar } from '@/components/operation/table/OperationsBatchBar';
import { OperationsFilters } from '@/components/operation/table/OperationsFilters';
import { OperationsPageHeader } from '@/components/operation/table/OperationsPageHeader';
import { OperationsStats } from '@/components/operation/table/OperationsStats';
import { OperationsTable } from '@/components/operation/table/OperationsTable';
import { getOperationColumns, OperationTableMeta } from '@/components/tables/OperationColumn';
import { useTimezone } from '@/components/TimezoneProvider';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useTheme } from '@/components/useTheme';
import { applyFresh, REFRESH_MS, useAutoRefresh } from '@/components/useAutoRefresh';
import { useKeepTablePage } from '@/components/tables/useKeepTablePage';
import { showDFlightErrorToast } from '@/lib/dflight-toast';
import { generateMissionReport } from '@/lib/generateMissionReport';
import {
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  RowSelectionState,
  SortingState,
  useReactTable,
} from '@tanstack/react-table';
import axios from 'axios';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useDebouncedValue } from '@/components/useDebouncedValue';
import { canModifyMission } from '@/lib/auth/pilot-assignment';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

export interface Operation {
  pilot_mission_id: number;
  mission_code: string;
  mission_name: string;
  mission_description?: string | null;
  scheduled_start?: string | null;
  actual_start?: string | null;
  actual_end?: string | null;
  flight_duration?: number | null;
  location?: string | null;
  location_latitude?: number | null;
  location_longitude?: number | null;
  location_pseudo_name?: string | null;
  distance_flown?: number | null;
  max_altitude?: number | null;
  notes?: string | null;
  fk_pilot_user_id: number;
  fk_client_id?: number | null;
  fk_tool_id?: number | null;
  fk_mission_status_id?: number | null;
  fk_planning_id?: number | null;
  fk_mission_planning_id?: number | null;
  fk_mission_type_id?: number | null;
  fk_mission_category_id?: number | null;
  fk_luc_procedure_id?: number | null;
  fk_erp_group_id?: number | null;
  luc_procedure_progress?: Record<string, Record<string, string>> | null;
  luc_completed_at?: string | null;
  pilot_name?: string | null;
  tool_code?: string | null;
  tool_name?: string | null;
  primary_component_code?: string | null;
  tool_status?: string | null;
  status_name?: string | null;
  client_name?: string | null;
  category_name?: string | null;
  type_name?: string | null;
  planning_name?: string | null;
  visual_observer_ids?: Array<{ user_id: number; name: string }> | null;
  flight_mode?: string | null;
  op_type?: string | null;
  mission_group_label?: string | null;
  is_recurrent?: boolean | null;
  recurrent_days_of_week?: number[] | null;
  recurrent_end_date?: string | null;
  uspace_id?: string | null;
  dflight_mission_id?: string | null;
  dflight_flight_authorisation_status?: string | null;
  dflight_skip_authorization?: boolean | null;
  opm_approval_status?: 'PENDING' | 'APPROVED' | 'DENIED' | null;
  opm_approval_department?: string | null;
  opm_approval_note?: string | null;
  opm_approval_decided_at?: string | null;
  opm_approval_decided_by_admin?: boolean;
  opm_approval_auto?: boolean;
  dflight_trajectory_data?: DFlightTrajectoryCircle | null;
  is_imported?: boolean;
  created_at: string;
  updated_at: string;
}

interface FilterState {
  search: string;
  statusFilter: string;
  pilotFilter: string;
  droneFilter: string;
  clientFilter: string;
  groupLabelFilter: string;
  dateStart: string;
  dateEnd: string;
}

const DEFAULT_FILTERS: FilterState = {
  search: '',
  statusFilter: 'ALL',
  pilotFilter: 'ALL',
  droneFilter: 'ALL',
  clientFilter: 'ALL',
  groupLabelFilter: 'ALL',
  dateStart: '',
  dateEnd: '',
};

export default function OperationsPage() {
  const { isDark } = useTheme();
  const { timezone } = useTimezone();
  const { t } = useTranslation();
  const { requireAuthorization } = useAuthorization();
  const { role: currentRole, userId: currentUserId } = usePermissions();
  // A PIC sees missions they only observe, but may not edit, delete or batch-change them (the API refuses with PX009).
  const canModifyOp = useCallback(
    (op: Operation) => canModifyMission({ role: currentRole, userId: currentUserId ?? -1 }, op.fk_pilot_user_id),
    [currentRole, currentUserId],
  );

  const [operations, setOperations] = useState<Operation[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [createOpen, setCreateOpen] = useState(false);
  // Set when arriving from Flight Requests → Link to Mission → Create new mission (?flightRequest=<id>).
  const [flightRequestCtx, setFlightRequestCtx] = useState<FlightRequestMissionContext | null>(null);

  useEffect(() => {
    // window.location instead of useSearchParams: this page is not wrapped in a Suspense boundary.
    const id = Number(new URLSearchParams(window.location.search).get('flightRequest'));
    if (!Number.isInteger(id) || id <= 0) return;
    axios.get(`/api/planning/flight-requests/${id}/context`)
      .then(({ data }) => {
        if (data?.context) {
          setFlightRequestCtx(data.context);
          setCreateOpen(true);
        }
      })
      .catch((err) => toast.error(err?.response?.data?.error ?? t('operations.flightRequestMission.loadError')))
      .finally(() => window.history.replaceState(null, '', window.location.pathname));
  }, []);
  const [importOpen, setImportOpen] = useState(false);
  const [commOpen, setCommOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<Operation | null>(null);

  const handleReportConfirm = async (selectedComponentIds: number[]) => {
    const op = reportTarget;
    if (!op) return;
    setReportTarget(null);
    const toastId = toast.loading(t('operations.table.toast.reportGenerating', { missionCode: op.mission_code }));
    try {
      await generateMissionReport(op, timezone, selectedComponentIds);
      toast.success(t('operations.table.toast.reportDownloaded'), { id: toastId });
    } catch {
      toast.error(t('operations.table.toast.reportFailed'), { id: toastId });
    }
  };
  const [editTarget, setEditTarget] = useState<Operation | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Operation | null>(null);
  const [attachTarget, setAttachTarget] = useState<Operation | null>(null);
  const [detailTarget, setDetailTarget] = useState<Operation | null>(null);
  const [zonesTarget, setZonesTarget] = useState<Operation | null>(null);
  const [submittingDFlightAuthId, setSubmittingDFlightAuthId] = useState<number | null>(null);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [batchDeleting, setBatchDeleting] = useState(false);
  const [batchUpdating, setBatchUpdating] = useState(false);
  const [batchSettingPilot, setBatchSettingPilot] = useState(false);
  const [batchAutofilling, setBatchAutofilling] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
  const [pilots, setPilots] = useState<
    { user_id: number; first_name: string; last_name: string }[]
  >([]);
  const [tools, setTools] = useState<{ tool_id: number; tool_name: string; tool_code: string }[]>([]);
  const [clients, setClients] = useState<{ client_id: number; client_name: string; client_active?: string | null; not_activated?: boolean }[]>([]);
  const [groupLabels, setGroupLabels] = useState<string[]>([]);
  const [optionsLoaded, setOptionsLoaded] = useState(false);
  const [dFlightEnabled, setDFlightEnabled] = useState(false);

  useEffect(() => {
    axios.get('/api/operation/dflight/status')
      .then((res) => setDFlightEnabled(!!res.data.enabled))
      .catch(() => setDFlightEnabled(false));
  }, []);

  const debouncedSearch = useDebouncedValue(filters.search, 300);
  const effectiveSearch = filters.search === '' ? '' : debouncedSearch;
  const { search: _search, ...nonSearchFilters } = filters;
  const nonSearchFiltersKey = JSON.stringify(nonSearchFilters);

  const buildListUrl = () => {
    const params = new URLSearchParams();
    if (effectiveSearch) params.set('search', effectiveSearch);
    if (filters.statusFilter !== 'ALL') params.set('status', filters.statusFilter);
    if (filters.pilotFilter !== 'ALL') params.set('pilot_id', filters.pilotFilter);
    if (filters.droneFilter !== 'ALL') params.set('tool_id', filters.droneFilter);
    if (filters.clientFilter !== 'ALL') params.set('client_id', filters.clientFilter);
    if (filters.groupLabelFilter !== 'ALL') params.set('group_label', filters.groupLabelFilter);
    if (filters.dateStart) params.set('date_start', filters.dateStart);
    if (filters.dateEnd) params.set('date_end', filters.dateEnd);
    return `/api/operation?${params.toString()}`;
  };

  useAutoRefresh(async (isCurrent) => {
    const res = await axios.get(buildListUrl());
    const list: Operation[] | undefined = res.data.data;
    if (!Array.isArray(list) || !isCurrent()) return;
    applyFresh(setOperations, list);
    // A mission that left the list must not come back already selected.
    const ids = new Set(list.map((o) => String(o.pilot_mission_id)));
    setRowSelection((prev) => (Object.keys(prev).every((id) => ids.has(id)) ? prev : Object.fromEntries(Object.entries(prev).filter(([id]) => ids.has(id)))));
  }, REFRESH_MS.live, {
    isBusy: () => loading || batchDeleting || batchUpdating || batchSettingPilot || batchAutofilling || submittingDFlightAuthId !== null,
  });

  useEffect(() => {
    // Ignore responses from a request that a newer filter change has superseded.
    let stale = false;
    const fetchOperations = async () => {
      setLoading(true);
      try {
        const [opsRes, optRes] = await Promise.all([
          axios.get(buildListUrl()),
          optionsLoaded ? Promise.resolve(null) : axios.get('/api/operation/options'),
        ]);
        if (stale) return;

        setOperations(opsRes.data.data ?? []);

        if (optRes) {
          setPilots(optRes.data.pilots ?? []);
          setTools(optRes.data.tools ?? []);
          setClients(optRes.data.clients ?? []);
          setGroupLabels(optRes.data.groupLabels ?? []);
          setOptionsLoaded(true);
        }
      } catch (e) {
        if (!stale) toast.error(e instanceof Error ? e.message : t('common.error'));
      } finally {
        if (!stale) setLoading(false);
      }
    };
    fetchOperations();
    return () => { stale = true; };
  }, [nonSearchFiltersKey, effectiveSearch, refreshKey]);

const columns = useMemo(() => getOperationColumns(t, isDark, timezone), [t, isDark, timezone]);

const tableMeta = useMemo<OperationTableMeta>(
  () => ({
    onEdit: (op) => setEditTarget(op),
    onAttach: (op) => setAttachTarget(op),
    onDelete: (op) => setDeleteTarget(op),
    onViewDetails: (op) => setDetailTarget(op),
    onViewZones: (op) => setZonesTarget(op),
    onDownloadReport: (op) => setReportTarget(op),
    onSubmitDFlightAuth: async (op) => {
      setSubmittingDFlightAuthId(op.pilot_mission_id);
      try {
        const res = await axios.post(`/api/operation/${op.pilot_mission_id}/dflight/authorize`);
        const { create, operation } = res.data;
        if (operation) {
          setOperations((prev) =>
            prev.map((o) => (o.pilot_mission_id === op.pilot_mission_id ? { ...o, ...operation } : o))
          );
        }
        if (create?.outcome === 'success') {
          toast.success(t('operations.table.toast.dflightAuthSuccess', { missionCode: op.mission_code }));
        } else if (create?.outcome === 'skipped') {
          showDFlightErrorToast(
            t('operations.table.toast.dflightAuthError', { missionCode: op.mission_code }),
            create.message ?? t('operations.table.toast.dflightAuthSkipped'),
          );
        } else {
          showDFlightErrorToast(t('operations.table.toast.dflightAuthError', { missionCode: op.mission_code }), create?.message ?? '');
        }
      } catch (e: any) {
        toast.error(t('operations.table.toast.dflightAuthError', { missionCode: op.mission_code }), {
          description: e.response?.data?.error ?? e.message,
          duration: 10000,
        });
      } finally {
        setSubmittingDFlightAuthId(null);
      }
    },
    submittingDFlightAuthId,
    dFlightEnabled,
    canModify: canModifyOp,
  }),
  [timezone, t, submittingDFlightAuthId, dFlightEnabled, canModifyOp]
);

const table = useReactTable({
  data: operations,
  columns: columns,
  state: { sorting, rowSelection },
  initialState: { pagination: { pageSize: 8 } },
  onSortingChange: setSorting,
  onRowSelectionChange: setRowSelection,
  // Missions a PIC only observes can't be picked for batch actions.
  enableRowSelection: (row) => canModifyOp(row.original),
  autoResetPageIndex: false,
  getCoreRowModel: getCoreRowModel(),
  getSortedRowModel: getSortedRowModel(),
  getPaginationRowModel: getPaginationRowModel(),
  getRowId: (row) => String(row.pilot_mission_id),
  meta: tableMeta,
});

  useKeepTablePage(table);

  useEffect(() => {
    table.setPageIndex(0);
  }, [filters, sorting]);

  const selectedRows = table.getSelectedRowModel().rows.map((r) => r.original);
  // A PIC (managers included) can only assign themselves; the API enforces the same rule.
  const batchPilots = currentRole === 'PIC'
    ? pilots.filter((p) => p.user_id === currentUserId)
    : pilots;

  async function handleBatchDelete() {
    if (!selectedRows.length) return;

    try {
      await requireAuthorization({
        actionType: 'delete',
        entityType: 'operation',
        label: `Delete ${selectedRows.length} Operation(s)`,
        details: { pilot_mission_ids: selectedRows.map((op) => op.pilot_mission_id) },
      });
    } catch {
      return;
    }

    setBatchDeleting(true);
    try {
      await Promise.all(
        selectedRows.map((op) => axios.delete(`/api/operation/${op.pilot_mission_id}`))
      );
      setOperations((prev) =>
        prev.filter((o) => !selectedRows.some((s) => s.pilot_mission_id === o.pilot_mission_id))
      );
      setRowSelection({});
      toast.success(t('operations.table.toast.deleteSuccess', { count: selectedRows.length }));
    } catch {
      toast.error(t('operations.table.toast.deleteError'));
    } finally {
      setBatchDeleting(false);
    }
  }

  async function handleBatchStatus(status: string) {
    if (!selectedRows.length) return;
    const eligibleRows = selectedRows.filter((r) => r.status_name !== 'ABORTED');
    const skipped = selectedRows.length - eligibleRows.length;
    if (!eligibleRows.length) {
      toast.warning(t('operations.table.toast.abortedCannotUpdate'));
      return;
    }
    // Aborting asks for a reason; it is stored on the mission and sent to the client's status URL.
    let abortReason: string | undefined;
    if (status === 'ABORTED') {
      const input = window.prompt(t('operations.table.toast.abortPrompt'));
      if (input === null) return; // cancelled
      abortReason = input.trim() || undefined;
    }
    setBatchUpdating(true);
    try {
      await Promise.all(
        eligibleRows.map((op) =>
          axios.put(`/api/operation/${op.pilot_mission_id}`, {
            status_name: status,
            ...(abortReason ? { abort_reason: abortReason } : {}),
          })
        )
      );
      setOperations((prev) =>
        prev.map((o) =>
          eligibleRows.some((s) => s.pilot_mission_id === o.pilot_mission_id)
            ? { ...o, status_name: status }
            : o
        )
      );
      setRowSelection({});
      toast.success(
        t('operations.table.toast.statusSuccess', { count: eligibleRows.length, status }) +
          (skipped > 0 ? ` ${skipped} aborted mission(s) skipped.` : '')
      );
    } catch {
      toast.error(t('operations.table.toast.statusError'));
    } finally {
      setBatchUpdating(false);
    }
  }

  async function handleBatchSetPilot(pilotId: string) {
    if (!pilotId) return;
    const plannedRows = selectedRows.filter((r) => r.status_name === 'PLANNED');
    if (!plannedRows.length) {
      toast.warning(t('operations.table.toast.pilotWarning'));
      return;
    }
    setBatchSettingPilot(true);
    try {
      const res = await axios.post('/api/operation/batch/set-pilot', {
        mission_ids: plannedRows.map((r) => r.pilot_mission_id),
        pilot_id: Number(pilotId),
      });
      const pilot = pilots.find((p) => p.user_id === Number(pilotId));
      const pilotName = pilot ? `${pilot.first_name} ${pilot.last_name}`.trim() : '';
      const updatedIds: number[] = res.data.updated_ids ?? [];
      setOperations((prev) =>
        prev.map((o) =>
          updatedIds.includes(o.pilot_mission_id)
            ? { ...o, fk_pilot_user_id: Number(pilotId), pilot_name: pilotName }
            : o
        )
      );
      setRowSelection({});
      const skipped = selectedRows.length - plannedRows.length;
      toast.success(
        t('operations.table.toast.pilotSuccess', { count: res.data.updated }) +
          (skipped > 0 ? ` ${t('operations.table.toast.pilotSkipped', { count: skipped })}` : '')
      );
    } catch {
      toast.error(t('operations.table.toast.pilotError'));
    } finally {
      setBatchSettingPilot(false);
    }
  }

  async function handleBatchAutofill() {
    const eligible = selectedRows.filter(
      (r) => r.status_name === 'COMPLETED' && r.fk_pilot_user_id
    );
    if (!eligible.length) {
      toast.warning(t('operations.table.toast.autofillWarning'));
      return;
    }
    setBatchAutofilling(true);
    try {
      const res = await axios.post('/api/operation/batch/autofill', {
        mission_ids: eligible.map((r) => r.pilot_mission_id),
      });
      setRowSelection({});
      setRefreshKey((k) => k + 1);
      const skipped = selectedRows.length - eligible.length;
      toast.success(
        t('operations.table.toast.autofillSuccess', { count: res.data.processed }) +
          (skipped > 0
            ? ` ${t('operations.table.toast.autofillSkipped', { count: skipped })}`
            : '')
      );
    } catch {
      toast.error(t('operations.table.toast.autofillError'));
    } finally {
      setBatchAutofilling(false);
    }
  }

  function handleSaved(op: Operation) {
    setOperations((prev) => {
      const idx = prev.findIndex((o) => o.pilot_mission_id === op.pilot_mission_id);
      if (idx !== -1) {
        const next = [...prev];
        next[idx] = { ...next[idx], ...op };
        return next;
      }
      return [op, ...prev];
    });
  }

  function handleDeleted(id: number) {
    setOperations((prev) => prev.filter((o) => o.pilot_mission_id !== id));
  }

  const stats = {
    total: operations.length,
    planned: operations.filter((o) => o.status_name === 'PLANNED').length,
    inProgress: operations.filter((o) => o.status_name === 'IN_PROGRESS').length,
    completed: operations.filter((o) => o.status_name === 'COMPLETED').length,
  };

  return (
    <TooltipProvider>
      <div
        className={`min-h-screen transition-colors duration-300 ${
          isDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'
        }`}
      >
        <div
          className={`border-b ${
            isDark ? 'bg-[#0c0f1a] border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          <div className="mx-auto">
            <OperationsPageHeader
              isDark={isDark}
              onCommunication={() => setCommOpen(true)}
              onImport={() => setImportOpen(true)}
              onCreate={() => setCreateOpen(true)}
            />
            <OperationsStats
              isDark={isDark}
              loading={loading}
              total={stats.total}
              planned={stats.planned}
              inProgress={stats.inProgress}
              completed={stats.completed}
            />
          </div>
        </div>

        <OperationsFilters
          isDark={isDark}
          loading={loading}
          filters={filters}
          pilots={pilots}
          tools={tools}
          clients={clients}
          groupLabels={groupLabels}
          operationsCount={operations.length}
          onFilterChange={setFilters}
          onReset={() => setFilters(DEFAULT_FILTERS)}
          showPilotFilter={currentRole !== 'PIC'}
        />

        {selectedRows.length > 0 && (
          <OperationsBatchBar
            isDark={isDark}
            selectedCount={selectedRows.length}
            pilots={batchPilots}
            batchDeleting={batchDeleting}
            batchUpdating={batchUpdating}
            batchSettingPilot={batchSettingPilot}
            batchAutofilling={batchAutofilling}
            onBatchDelete={handleBatchDelete}
            onBatchStatus={handleBatchStatus}
            onBatchSetPilot={handleBatchSetPilot}
            onBatchAutofill={handleBatchAutofill}
            onClearSelection={() => setRowSelection({})}
          />
        )}
        <OperationsTable isDark={isDark} loading={loading} table={table} />
      </div>

      <MissionZonesModal
        open={!!zonesTarget}
        toolId={zonesTarget?.fk_tool_id ?? null}
        title={zonesTarget?.tool_code ?? undefined}
        onClose={() => setZonesTarget(null)}
      />

      <OperationDetailSheet
        isDark={isDark}
        operation={detailTarget}
        onClose={() => setDetailTarget(null)}
        onEdit={detailTarget && canModifyOp(detailTarget)
          ? (op) => { setDetailTarget(null); setEditTarget(op); }
          : undefined}
      />

      <NewOperationModal
        open={createOpen || !!editTarget}
        onClose={() => { setCreateOpen(false); setEditTarget(null); setFlightRequestCtx(null); }}
        onSuccess={() => { setRefreshKey((k) => k + 1); setCreateOpen(false); setEditTarget(null); setFlightRequestCtx(null); }}
        isDark={isDark}
        editOperation={editTarget}
        flightRequest={editTarget ? null : flightRequestCtx}
        onSaved={handleSaved}
      />
      <DeleteDialog
        open={!!deleteTarget}
        operation={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={handleDeleted}
      />
      {attachTarget && (
        <AttachmentsDialog
          open={!!attachTarget}
          operationId={attachTarget.pilot_mission_id}
          operationName={attachTarget.mission_name}
          onClose={() => setAttachTarget(null)}
        />
      )}
      <ImportOperationDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onSaved={handleSaved}
      />
      <ReportComponentsDialog
        open={!!reportTarget}
        missionId={reportTarget?.pilot_mission_id ?? null}
        missionCode={reportTarget?.mission_code}
        onClose={() => setReportTarget(null)}
        onConfirm={handleReportConfirm}
      />
      <GeneralCommunicationDialog
        open={commOpen}
        onClose={() => setCommOpen(false)}
      />
    </TooltipProvider>
  );
}
