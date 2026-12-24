'use client';

import { Operation } from '@/app/operations/table/page';
import { FeatureGate } from '@/components/permissions/FeatureGate';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SystemCell } from '@/components/tables/SystemCell';
import { OpmApprovalBadge } from '@/components/operation/OpmApprovalBadge';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn, formatDateTimeInTz } from '@/lib/utils';
import { ColumnDef } from '@tanstack/react-table';
import { TFunction } from 'i18next';
import {
    AlertCircle,
    Calendar,
    CheckCircle2,
    Clock,
    Download,
    Eye,
    Loader2,
    Pencil,
    Tag,
    Trash2,
    XCircle
} from 'lucide-react';
import { FaArrowsRotate } from 'react-icons/fa6';
import { MissionZonesButton } from '@/components/operation/MissionZonesModal';

function formatDuration(minutes: number | null | undefined): string {
  if (!minutes) return '—';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export interface OperationTableMeta {
  onEdit: (op: Operation) => void;
  onAttach: (op: Operation) => void;
  onDelete: (op: Operation) => void;
  onViewDetails: (op: Operation) => void;
  onViewZones: (op: Operation) => void;
  onDownloadReport: (op: Operation) => void;
  onSubmitDFlightAuth: (op: Operation) => void;
  submittingDFlightAuthId?: number | null;
  dFlightEnabled?: boolean;
  /** False for missions the user may only view (a PIC on another pilot's mission they observe). */
  canModify?: (op: Operation) => boolean;
}

const STATUS_CONFIG: Record<string, { label: string; light: string; dark: string; icon: React.ReactNode }> = {
  SCHEDULED: {
    label: 'Scheduled',
    light: 'bg-sky-100 text-sky-700 border-sky-300',
    dark: 'bg-sky-900/50 text-sky-300 border-sky-600',
    icon: <Calendar className="h-3 w-3" />,
  },
  PLANNED: {
    label: 'Planned',
    light: 'bg-blue-100 text-blue-700 border-blue-300',
    dark: 'bg-blue-900/50 text-blue-300 border-blue-600',
    icon: <Calendar className="h-3 w-3" />,
  },
  IN_PROGRESS: {
    label: 'In Progress',
    light: 'bg-violet-100 text-violet-700 border-violet-300',
    dark: 'bg-violet-900/50 text-violet-300 border-violet-600',
    icon: <Loader2 className="h-3 w-3 animate-spin" />,
  },
  COMPLETED: {
    label: 'Completed',
    light: 'bg-emerald-100 text-emerald-700 border-emerald-300',
    dark: 'bg-emerald-900/50 text-emerald-300 border-emerald-600',
    icon: <CheckCircle2 className="h-3 w-3" />,
  },
  CANCELLED: {
    label: 'Cancelled',
    light: 'bg-slate-100 text-slate-600 border-slate-300',
    dark: 'bg-slate-800 text-slate-300 border-slate-500',
    icon: <XCircle className="h-3 w-3" />,
  },
  ABORTED: {
    label: 'Aborted',
    light: 'bg-red-100 text-red-700 border-red-300',
    dark: 'bg-red-900/50 text-red-300 border-red-600',
    icon: <XCircle className="h-3 w-3" />,
  },
};

const DFLIGHT_STATUS_CONFIG: Record<string, { label: string; light: string; dark: string }> = {
  ACCEPTED: { label: 'D-Flight: Accepted', light: 'bg-emerald-100 text-emerald-700 border-emerald-300', dark: 'bg-emerald-900/50 text-emerald-300 border-emerald-600' },
  REJECTED: { label: 'D-Flight: Rejected', light: 'bg-red-100 text-red-700 border-red-300', dark: 'bg-red-900/50 text-red-300 border-red-600' },
  WITHDRAWN: { label: 'D-Flight: Withdrawn', light: 'bg-red-100 text-red-700 border-red-300', dark: 'bg-red-900/50 text-red-300 border-red-600' },
};

function DFlightBadge({ dflightMissionId, authorisationStatus, opmStatus, dFlightEnabled, isDark }: { dflightMissionId?: string | null; authorisationStatus?: string | null; opmStatus?: string | null; dFlightEnabled?: boolean; isDark: boolean }) {
  if (!dflightMissionId) {
    // D-Flight is only requested after OPM approval, so there is no request to show yet.
    const label = !dFlightEnabled ? null
      : opmStatus === 'PENDING' ? 'D-Flight: Awaiting OPM approval'
      : opmStatus === 'APPROVED' ? 'D-Flight: Not submitted'
      : null;
    if (!label) return null;
    return (
      <span className={cn('inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium', isDark ? 'bg-[#0c0f1a] text-slate-400 border-slate-700' : 'bg-slate-100 text-slate-600 border-slate-300')}>
        {label}
      </span>
    );
  }
  const cfg = authorisationStatus ? DFLIGHT_STATUS_CONFIG[authorisationStatus.toUpperCase()] : undefined;
  const label = cfg?.label ?? 'D-Flight: Pending';
  const classes = cfg ? (isDark ? cfg.dark : cfg.light)
    : (isDark ? 'bg-amber-900/50 text-amber-300 border-amber-600' : 'bg-amber-100 text-amber-700 border-amber-300');
  return (
    <span className={cn('inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium', classes)}>
      {label}
    </span>
  );
}

function StatusBadge({ status, t, isDark }: { status?: string | null; t: TFunction; isDark: boolean }) {
  if (!status) return <span className="text-muted-foreground text-xs">—</span>;
  const key = status.toUpperCase();
  const cfg = STATUS_CONFIG[key];
  if (!cfg) return <Badge variant="outline">{status}</Badge>;
  const label = key === 'IN_PROGRESS'
    ? t('operations.table.status.inProgress')
    : t(`operations.table.status.${key.toLowerCase()}`);
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium', isDark ? cfg.dark : cfg.light)}>
      {cfg.icon}
      {label}
    </span>
  );
}

function formatShortDate(val: string | null | undefined, tz: string): string {
  return formatDateTimeInTz(val, tz);
}

function getProcedureStatus(op: Operation): { assignmentDone: boolean; checklistDone: boolean; communicationDone: boolean; hasLuc: boolean } {
  const hasLuc = !!op.fk_luc_procedure_id;
  if (!hasLuc || !op.luc_procedure_progress) {
    return { hasLuc, assignmentDone: false, checklistDone: false, communicationDone: false };
  }
  const progress = op.luc_procedure_progress;
  const assignmentEntries = Object.values(progress.assignment ?? {});
  const checklistEntries = Object.values(progress.checklist ?? {});
  const communicationEntries = Object.values(progress.communication ?? {});
  const assignmentDone = assignmentEntries.length === 0 || assignmentEntries.every(v => v === 'Y');
  const checklistDone = checklistEntries.length === 0 || checklistEntries.every(v => v === 'Y');
  const communicationDone = communicationEntries.length === 0 || communicationEntries.every(v => v === 'Y');
  return { hasLuc, assignmentDone, checklistDone, communicationDone };
}

function ProcedureBadge({ op, isDark, t }: { op: Operation; isDark: boolean; t: TFunction }) {
  const { hasLuc, assignmentDone, checklistDone, communicationDone } = getProcedureStatus(op);

  if (!hasLuc) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className={cn('inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium cursor-default',
            isDark ? 'bg-[#0c0f1a] text-slate-400 border-slate-700' : 'bg-slate-100 text-slate-400 border-slate-200')}>
            <AlertCircle className="h-3 w-3" />
            {t('operations.table.procedureBadge.noLuc')}
          </span>
        </TooltipTrigger>
        <TooltipContent>{t('operations.table.procedureBadge.noLucTooltip')}</TooltipContent>
      </Tooltip>
    );
  }

  const allDone = !!op.luc_completed_at || (assignmentDone && checklistDone && communicationDone);

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className={cn('inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium cursor-default',
          allDone
            ? isDark ? 'bg-emerald-900/50 text-emerald-300 border-emerald-600' : 'bg-emerald-100 text-emerald-700 border-emerald-300'
            : isDark ? 'bg-amber-900/50 text-amber-300 border-amber-600' : 'bg-amber-100 text-amber-700 border-amber-300')}>
          {allDone ? <CheckCircle2 className="h-3 w-3" /> : <AlertCircle className="h-3 w-3" />}
          {allDone ? t('operations.table.procedureBadge.done') : t('operations.table.procedureBadge.pending')}
        </span>
      </TooltipTrigger>
      <TooltipContent>
        <div className="text-xs space-y-0.5">
          <p>{t('operations.table.procedureBadge.assignment')}: {assignmentDone ? t('operations.table.procedureBadge.complete') : t('operations.table.procedureBadge.incomplete')}</p>
          <p>{t('operations.table.procedureBadge.checklist')}: {checklistDone ? t('operations.table.procedureBadge.complete') : t('operations.table.procedureBadge.incomplete')}</p>
          <p>{t('operations.table.procedureBadge.communication')}: {communicationDone ? t('operations.table.procedureBadge.complete') : t('operations.table.procedureBadge.incomplete')}</p>
        </div>
      </TooltipContent>
    </Tooltip>
  );
}

export const getOperationColumns = (t: TFunction, isDark = false, timezone = 'Europe/Berlin'): ColumnDef<any>[] => [
  {
    id: 'select',
    size: 40,
    header: ({ table }) => (
      <Checkbox
        checked={table.getIsAllPageRowsSelected()}
        onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
        aria-label="Select all"
      />
    ),
    cell: ({ row }) => (
      <Checkbox
        checked={row.getIsSelected()}
        disabled={!row.getCanSelect()}
        onCheckedChange={(value) => row.toggleSelected(!!value)}
        onClick={(e) => e.stopPropagation()}
        aria-label="Select row"
      />
    ),
  },
  {
    accessorKey: 'mission_code',
    header: t('operations.table.detail.missionId'),
    size: 170,
    cell: ({ getValue, row, table }) => {
      const meta = table.options.meta as any;
      const groupLabel = (row.original as Operation).mission_group_label;
      const isRecurrent = (row.original as Operation).is_recurrent;
      return (
        <div className="flex items-center gap-1.5 whitespace-nowrap">
          <button
            className="font-mono text-xs text-violet-600 dark:text-violet-400 hover:underline cursor-pointer shrink-0"
            onClick={(e) => { e.stopPropagation(); meta.onViewDetails(row.original); }}
          >
            {getValue<string>()}
          </button>
          {(groupLabel || isRecurrent) && (
            <Badge variant="secondary" className="px-1.5 py-0 text-[10px] font-normal shrink-0 whitespace-nowrap">
              {groupLabel && <Tag className="mr-0.5 h-2.5 w-2.5" />}
              {groupLabel}
              {isRecurrent && <FaArrowsRotate className={cn('h-2.5 w-2.5', groupLabel && 'ml-1')} />}
            </Badge>
          )}
        </div>
      );
    },
  },
  {
    accessorKey: 'scheduled_start',
    header: t('planning.operationLogbook.columns.start'),
    cell: ({ getValue }) => (
      <span className="text-xs text-muted-foreground whitespace-nowrap">
        {formatShortDate(getValue<string>(), timezone)}
      </span>
    ),
  },
  {
    accessorKey: 'actual_end',
    header: t('planning.operationLogbook.columns.end'),
    cell: ({ getValue }) => (
      <span className="text-xs text-muted-foreground whitespace-nowrap">
        {formatShortDate(getValue<string>(), timezone)}
      </span>
    ),
  },
  {
    accessorKey: 'pilot_name',
    header: 'PIC',
    cell: ({ getValue }) => <span className="text-xs">{getValue<string>() || '—'}</span>,
  },
  {
    accessorKey: 'tool_code',
    header: t('operations.table.detail.droneSystem'),
    cell: ({ getValue, row }) => (
      <SystemCell
        code={getValue<string>()}
        name={row.original.tool_name}
        primaryDrone={row.original.primary_component_code}
        size="sm"
        toolStatus={row.original.tool_status}
      />
    ),
  },
  {
    accessorKey: 'distance_flown',
    header: t('operations.table.detail.distance'),
    cell: ({ getValue, row }) => {
      const val = getValue<number | null>();
      return (
        <div className="flex flex-col gap-0.5">
          <span className="text-xs tabular-nums text-muted-foreground">
            {val != null ? `${val.toLocaleString()} m` : '—'}
          </span>
          <span className="text-[11px] tabular-nums text-muted-foreground/70 flex items-center gap-0.5">
            <Clock className="h-2.5 w-2.5" />
            {formatDuration(row.original.flight_duration)}
          </span>
        </div>
      );
    },
  },
  {
    accessorKey: 'status_name',
    header: t('planning.form.status'),
    cell: ({ getValue, row, table }) => (
      <div className="flex flex-col items-start gap-1">
        <StatusBadge status={getValue<string>()} t={t} isDark={isDark} />
        <OpmApprovalBadge status={row.original.opm_approval_status} decidedByAdmin={row.original.opm_approval_decided_by_admin} autoApproved={row.original.opm_approval_auto} isDark={isDark} />
        <DFlightBadge
          dflightMissionId={row.original.dflight_mission_id}
          authorisationStatus={row.original.dflight_flight_authorisation_status}
          opmStatus={row.original.opm_approval_status}
          dFlightEnabled={!!(table.options.meta as any)?.dFlightEnabled && !row.original.dflight_skip_authorization}
          isDark={isDark}
        />
      </div>
    ),
  },
  {
    id: 'procedure',
    header: 'Procedure',
    cell: ({ row }) => <ProcedureBadge op={row.original} isDark={isDark} t={t} />,
  },
  {
    id: 'actions',
    header: t('planning.table.actions'),
    cell: ({ row, table }) => {
      const meta = table.options.meta as any;
      const op = row.original;
      const isCompleted = op.status_name === 'COMPLETED';
      const isAborted = op.status_name === 'ABORTED';
      const isCancelled = op.status_name === 'CANCELLED';
      const needsDFlightAuth = !!meta.dFlightEnabled
        && !op.dflight_skip_authorization
        && !op.is_imported
        && !isAborted && !isCancelled
        && (!op.opm_approval_status || op.opm_approval_status === 'APPROVED')
        && op.dflight_flight_authorisation_status !== 'ACCEPTED'
        && !(isCompleted && !!op.dflight_flight_authorisation_status);
      const submittingAuth = meta.submittingDFlightAuthId === op.pilot_mission_id;
      // Missions a PIC only observes are view-only: no edit, delete or D-Flight submission.
      const canModify = meta.canModify ? meta.canModify(op) : true;
      return (
        <div className="flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => meta.onViewDetails(op)}>
                <Eye className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('operations.actions.view')}</TooltipContent>
          </Tooltip>
          <MissionZonesButton
            hasSystem={!!op.fk_tool_id}
            hasZones={!!op.has_operation_zones}
            onClick={() => meta.onViewZones(op)}
          />
          {needsDFlightAuth && canModify && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-10 rounded-md border"
                  disabled={submittingAuth}
                  onClick={(e) => { e.stopPropagation(); meta.onSubmitDFlightAuth(op); }}
                >
                  {submittingAuth
                    ? <Loader2 className="h-4 w-4 animate-spin" />
                    : <img src="/dflight_logo.png" alt="D-Flight" className="h-8 w-8 object-contain" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t('operations.actions.submitDFlightAuth')}</TooltipContent>
            </Tooltip>
          )}
          {canModify && <FeatureGate feature="operation_mission_table" require="edit">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="h-7 w-7" disabled={isAborted} onClick={() => meta.onEdit(op)}>
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{isAborted ? 'Aborted missions cannot be edited' : t('operations.actions.edit')}</TooltipContent>
            </Tooltip>
          </FeatureGate>}
          {isCompleted && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:text-emerald-300 dark:hover:bg-emerald-500/15"
                  onClick={(e) => { e.stopPropagation(); meta.onDownloadReport(op); }}
                >
                  <Download className="h-3.5 w-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Download Mission Report</TooltipContent>
            </Tooltip>
          )}
          {canModify && <FeatureGate feature="operation_mission_table" require="delete">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => meta.onDelete(op)}>
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t('operations.actions.delete')}</TooltipContent>
            </Tooltip>
          </FeatureGate>}
        </div>
      );
    },
  },
];
