'use client';

import { Operation } from '@/app/operations/table/page';
import { FeatureGate } from '@/components/permissions/FeatureGate';
import { SystemCell } from '@/components/tables/SystemCell';
import { OpmApprovalBadge } from '@/components/operation/OpmApprovalBadge';
import { MissionCompleteModal } from '@/components/operation/MissionCompleteModal';
import { MissionLucProcedureModal } from '@/components/operation/MissionLucProcedureModal';
import { ReportIssueModal } from '@/components/operation/ReportIssueModal';
import { useTimezone } from '@/components/TimezoneProvider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
    Sheet,
    SheetContent,
    SheetHeader,
    SheetTitle,
} from '@/components/ui/sheet';
import { cn, formatDateTimeInTz } from '@/lib/utils';
import {
    Activity,
    AlertTriangle,
    Ban,
    Briefcase,
    CheckCircle2,
    ClipboardList,
    Clock,
    FileText,
    Layers,
    MapPin,
    Navigation,
    Pencil,
    Tag,
    User,
    Users,
    Wrench,
    XCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FaArrowsRotate } from 'react-icons/fa6';

const STATUS_BADGE: Record<string, { className: string }> = {
  PLANNED: { className: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30' },
  IN_PROGRESS: { className: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-500/30' },
  COMPLETED: { className: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30' },
  CANCELLED: { className: 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-800' },
  ABORTED: { className: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30' },
};

const DFLIGHT_BADGE: Record<string, { className: string; label: string }> = {
  ACCEPTED: { className: 'bg-emerald-50 text-emerald-700 border-emerald-200', label: 'D-Flight: Accepted' },
  REJECTED: { className: 'bg-red-50 text-red-700 border-red-200', label: 'D-Flight: Rejected' },
  WITHDRAWN: { className: 'bg-red-50 text-red-700 border-red-200', label: 'D-Flight: Withdrawn' },
};


function DetailRow({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      <div className="mt-0.5 p-1.5 rounded-md bg-muted text-muted-foreground shrink-0">
        {icon}
      </div>
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="text-sm font-medium truncate">{value || '—'}</p>
      </div>
    </div>
  );
}

function getProcedureStatus(op: Operation) {
  const hasLuc = !!op.fk_luc_procedure_id;
  if (!hasLuc || !op.luc_procedure_progress) {
    return {
      hasLuc, assignmentDone: false, checklistDone: false, communicationDone: false,
      assignmentTotal: 0, assignmentComplete: 0, checklistTotal: 0, checklistComplete: 0,
      communicationTotal: 0, communicationComplete: 0,
    };
  }
  const progress = op.luc_procedure_progress;
  const assignmentEntries = Object.values(progress.assignment ?? {});
  const checklistEntries = Object.values(progress.checklist ?? {});
  const communicationEntries = Object.values(progress.communication ?? {});
  const assignmentComplete = assignmentEntries.filter(v => v === 'Y').length;
  const checklistComplete = checklistEntries.filter(v => v === 'Y').length;
  const communicationComplete = communicationEntries.filter(v => v === 'Y').length;
  return {
    hasLuc,
    assignmentDone: assignmentEntries.length === 0 || assignmentComplete === assignmentEntries.length,
    checklistDone: checklistEntries.length === 0 || checklistComplete === checklistEntries.length,
    communicationDone: communicationEntries.length === 0 || communicationComplete === communicationEntries.length,
    assignmentTotal: assignmentEntries.length,
    assignmentComplete,
    checklistTotal: checklistEntries.length,
    checklistComplete,
    communicationTotal: communicationEntries.length,
    communicationComplete,
  };
}

interface OperationDetailSheetProps {
  isDark: boolean;
  operation: Operation | null;
  onClose: () => void;
  onEdit?: (op: Operation) => void;
}

export function OperationDetailSheet({
  isDark,
  operation,
  onClose,
  onEdit,
}: OperationDetailSheetProps) {
  const { t } = useTranslation();
  const [maintenanceOpen, setMaintenanceOpen] = useState(false);
  const [reportIssueOpen, setReportIssueOpen] = useState(false);
  const [procedureOperation, setProcedureOperation] = useState<Operation | null>(null);
  const [primaryComponent, setPrimaryComponent] = useState<string | null>(null);

  useEffect(() => {
    if (!operation?.fk_tool_id) { setPrimaryComponent(null); return; }
    fetch('/api/system/component/list', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool_id: operation.fk_tool_id }),
    })
      .then(r => r.json())
      .then(data => {
        const primary = (data.data ?? []).find((c: any) => c.is_primary);
        setPrimaryComponent(primary ? (primary.component_code || primary.component_name || null) : null);
      })
      .catch(() => setPrimaryComponent(null));
  }, [operation?.fk_tool_id]);

  const { timezone } = useTimezone();
  const isCompleted = operation?.status_name === 'COMPLETED';
  const isAborted = operation?.status_name === 'ABORTED';

  const statusLabel = operation?.status_name
    ? t(`operations.table.status.${
        operation.status_name === 'IN_PROGRESS'
          ? 'inProgress'
          : operation.status_name.toLowerCase()
      }`)
    : '';

  const proc = operation ? getProcedureStatus(operation) : null;
  const procAllDone = proc ? proc.assignmentDone && proc.checklistDone && proc.communicationDone : false;
  const lucCompleted = !!operation?.luc_completed_at;

  return (
    <>
      <Sheet open={!!operation} onOpenChange={(open) => { if (!open) onClose(); }}>
        <SheetContent
          className={`w-full sm:max-w-md overflow-y-auto p-6 ${
            isDark ? 'bg-[#0c0f1a] border-slate-800 text-slate-100' : 'bg-white'
          }`}
          side="right"
        >
          {operation && (
            <>
              <SheetHeader className="mb-6 pb-4 border-b">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs text-muted-foreground bg-muted px-2 py-1 rounded">
                      {operation.mission_code}
                    </span>
                    {operation.status_name && STATUS_BADGE[operation.status_name] && (
                      <Badge
                        variant="outline"
                        className={cn('text-xs', STATUS_BADGE[operation.status_name].className)}
                      >
                        {statusLabel}
                      </Badge>
                    )}
                    {operation.dflight_mission_id && (
                      <Badge
                        variant="outline"
                        className={cn(
                          'text-xs',
                          operation.dflight_flight_authorisation_status && DFLIGHT_BADGE[operation.dflight_flight_authorisation_status]
                            ? DFLIGHT_BADGE[operation.dflight_flight_authorisation_status].className
                            : 'bg-amber-50 text-amber-700 border-amber-200',
                        )}
                      >
                        {operation.dflight_flight_authorisation_status && DFLIGHT_BADGE[operation.dflight_flight_authorisation_status]
                          ? DFLIGHT_BADGE[operation.dflight_flight_authorisation_status].label
                          : 'D-Flight: Pending'}
                      </Badge>
                    )}
                    <OpmApprovalBadge status={operation.opm_approval_status} decidedByAdmin={operation.opm_approval_decided_by_admin} autoApproved={operation.opm_approval_auto} isDark={isDark} />
                    {(operation.mission_group_label || operation.is_recurrent) && (
                      <Badge variant="secondary" className="px-1.5 py-0 text-[10px] font-normal">
                        {operation.mission_group_label && <Tag className="mr-0.5 h-2.5 w-2.5" />}
                        {operation.mission_group_label}
                        {operation.is_recurrent && (
                          <FaArrowsRotate className={cn('h-2.5 w-2.5', operation.mission_group_label && 'ml-1')} />
                        )}
                      </Badge>
                    )}
                  </div>
                  {onEdit && (
                    <FeatureGate feature="operation_mission_table" require="edit">
                      <Button
                        variant="outline"
                        size="sm"
                        className="gap-1.5 h-7 text-xs"
                        disabled={isAborted}
                        title={isAborted ? 'Aborted missions cannot be edited' : undefined}
                        onClick={() => { onEdit(operation); onClose(); }}
                      >
                        <Pencil className="h-3 w-3" />
                        {t('operations.actions.edit')}
                      </Button>
                    </FeatureGate>
                  )}
                </div>
                <SheetTitle className="text-left text-base mt-1">
                  {operation.mission_name}
                </SheetTitle>
                {operation.mission_description && (
                  <p className="text-sm text-muted-foreground text-left">
                    {operation.mission_description}
                  </p>
                )}
                {operation.opm_approval_status && operation.opm_approval_status !== 'APPROVED' && (
                  <p className="text-xs text-muted-foreground text-left">
                    {operation.opm_approval_status === 'PENDING'
                      ? t('operations.opmApproval.detail.pending', { department: operation.opm_approval_department ?? '—' })
                      : t(operation.opm_approval_decided_by_admin
                        ? 'operations.opmApproval.detail.adminDenied'
                        : 'operations.opmApproval.detail.denied')}
                    {operation.opm_approval_note ? ` — ${operation.opm_approval_note}` : ''}
                  </p>
                )}
                {isAborted && (
                  <div className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-950/20 px-3 py-2 mt-2">
                    <Ban className="h-3.5 w-3.5 text-red-600 dark:text-red-400 shrink-0" />
                    <p className="text-xs text-red-700 dark:text-red-400">
                      This mission was automatically aborted and is locked from further edits.
                    </p>
                  </div>
                )}
              </SheetHeader>

              <div className="space-y-6">
                {/* Procedure Status */}
                {proc?.hasLuc && (
                  <section className="space-y-3">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                      <ClipboardList className="h-3.5 w-3.5" />
                      {t('operations.table.detail.procedure')}
                    </h3>
                    <div className={cn('rounded-lg border p-3 space-y-2',
                      lucCompleted
                        ? isDark ? 'bg-emerald-950/20 border-emerald-700' : 'bg-emerald-50 border-emerald-200'
                        : !procAllDone
                          ? isDark ? 'bg-amber-950/20 border-amber-700' : 'bg-amber-50 border-amber-200'
                          : isDark ? 'bg-[#0c0f1a] border-slate-800' : 'bg-muted/30'
                    )}>
                      <div className="flex items-center gap-2">
                        {lucCompleted
                          ? <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                          : !procAllDone
                            ? <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" />
                            : <CheckCircle2 className="h-4 w-4 text-slate-400 shrink-0" />
                        }
                        <p className={cn('text-sm font-medium',
                          lucCompleted ? 'text-emerald-700 dark:text-emerald-300'
                            : !procAllDone ? 'text-amber-800 dark:text-amber-300'
                            : 'text-foreground')}>
                          {lucCompleted
                            ? t('operations.table.detail.procedureCompleted')
                            : !procAllDone
                              ? t('operations.table.detail.stepsPending')
                              : t('operations.table.detail.stepsCompleteNotFinalized')}
                        </p>
                      </div>
                      <div className="grid grid-cols-3 gap-2 pt-1">
                        <div className="flex items-center gap-1.5 text-xs">
                          {proc.assignmentDone
                            ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                            : <XCircle className="h-3.5 w-3.5 text-amber-500" />}
                          <span className="text-muted-foreground">
                            {t('operations.table.detail.assignment')}{proc.assignmentTotal > 0 ? ` (${proc.assignmentComplete}/${proc.assignmentTotal})` : ''}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-xs">
                          {proc.checklistDone
                            ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                            : <XCircle className="h-3.5 w-3.5 text-amber-500" />}
                          <span className="text-muted-foreground">
                            {t('operations.table.detail.checklist')}{proc.checklistTotal > 0 ? ` (${proc.checklistComplete}/${proc.checklistTotal})` : ''}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-xs">
                          {proc.communicationDone
                            ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                            : <XCircle className="h-3.5 w-3.5 text-amber-500" />}
                          <span className="text-muted-foreground">
                            {t('operations.table.detail.communication')}{proc.communicationTotal > 0 ? ` (${proc.communicationComplete}/${proc.communicationTotal})` : ''}
                          </span>
                        </div>
                      </div>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full gap-2 text-xs"
                      disabled={isAborted}
                      title={isAborted ? 'Aborted missions cannot be edited' : undefined}
                      onClick={() => { setProcedureOperation(operation); onClose(); }}
                    >
                      <ClipboardList className="h-3.5 w-3.5" />
                      {t('operations.table.detail.manageProcedure')}
                    </Button>
                  </section>
                )}

                {proc?.hasLuc && <div className="h-px bg-border" />}

                {/* Timeline */}
                <section className="space-y-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t('operations.table.detail.timeline')}
                  </h3>
                  <div className="grid grid-cols-1 gap-2">
                    <div className={`rounded-lg border p-3 space-y-1 ${isDark ? 'bg-[#0c0f1a] border-slate-800' : 'bg-muted/30'}`}>
                      <p className="text-xs text-muted-foreground flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {t('operations.table.detail.plannedDate')}
                      </p>
                      <p className="text-sm font-medium">{formatDateTimeInTz(operation.scheduled_start, timezone)}</p>
                    </div>
                    <div className={`rounded-lg border p-3 space-y-1 ${isDark ? 'bg-[#0c0f1a] border-slate-800' : 'bg-muted/30'}`}>
                      <p className="text-xs text-muted-foreground flex items-center gap-1">
                        <Clock className="h-3 w-3 text-amber-500" />
                        {t('operations.table.detail.officialStart')}
                      </p>
                      <p className="text-sm font-medium">{formatDateTimeInTz(operation.actual_start, timezone)}</p>
                    </div>
                    <div className={`rounded-lg border p-3 space-y-1 ${isDark ? 'bg-[#0c0f1a] border-slate-800' : 'bg-muted/30'}`}>
                      <p className="text-xs text-muted-foreground flex items-center gap-1">
                        <Clock className="h-3 w-3 text-emerald-500" />
                        {t('operations.table.detail.officialEnd')}
                      </p>
                      <p className="text-sm font-medium">{formatDateTimeInTz(operation.actual_end, timezone)}</p>
                    </div>
                  </div>
                </section>

                <div className="h-px bg-border" />

                {/* Personnel & Equipment */}
                <section className="space-y-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t('operations.table.detail.personnelEquipment')}
                  </h3>
                  <div className="space-y-2">
                    <DetailRow
                      icon={<User className="h-3.5 w-3.5" />}
                      label={t('operations.table.detail.pilotInCommand')}
                      value={operation.pilot_name}
                    />
                    {operation.visual_observer_ids && operation.visual_observer_ids.length > 0 && (
                      <DetailRow
                        icon={<Users className="h-3.5 w-3.5" />}
                        label={t('operations.table.detail.visualObservers')}
                        value={operation.visual_observer_ids.map(o => o.name).join(', ')}
                      />
                    )}
                    <DetailRow
                      icon={<Wrench className="h-3.5 w-3.5" />}
                      label={t('operations.table.detail.droneSystem')}
                      value={<SystemCell code={operation.tool_code} name={operation.tool_name} />}
                    />
                    {primaryComponent && (
                      <DetailRow
                        icon={<Layers className="h-3.5 w-3.5" />}
                        label={t('operations.table.detail.primaryComponent')}
                        value={primaryComponent}
                      />
                    )}
                    {operation.location && (
                      <DetailRow
                        icon={<MapPin className="h-3.5 w-3.5" />}
                        label={t('operations.table.detail.location')}
                        value={operation.location_pseudo_name ? `${operation.location} (${operation.location_pseudo_name})` : operation.location}
                      />
                    )}
                  </div>
                </section>

                <div className="h-px bg-border" />

                {/* Mission Details */}
                <section className="space-y-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t('operations.table.detail.missionDetails')}
                  </h3>
                  <div className="space-y-2">
                    {operation.client_name && (
                      <DetailRow
                        icon={<Users className="h-3.5 w-3.5" />}
                        label={t('operations.table.detail.client')}
                        value={operation.client_name}
                      />
                    )}
                    {operation.planning_name && (
                      <DetailRow
                        icon={<Briefcase className="h-3.5 w-3.5" />}
                        label={t('operations.table.detail.missionPlan')}
                        value={operation.planning_name}
                      />
                    )}
                    {operation.category_name && (
                      <DetailRow
                        icon={<Layers className="h-3.5 w-3.5" />}
                        label={t('operations.table.detail.category')}
                        value={operation.category_name}
                      />
                    )}
                    {operation.type_name && (
                      <DetailRow
                        icon={<Tag className="h-3.5 w-3.5" />}
                        label={t('operations.table.detail.type')}
                        value={operation.type_name}
                      />
                    )}
                    <DetailRow
                      icon={<Briefcase className="h-3.5 w-3.5" />}
                      label={t('operations.table.detail.missionId')}
                      value={`#${operation.pilot_mission_id}`}
                    />
                  </div>
                </section>

                {/* Flight Results */}
                <>
                  <div className="h-px bg-border" />
                  <section className="space-y-3">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {t('operations.table.detail.flightResults')}
                    </h3>
                    <div className="grid grid-cols-1 gap-3">
                      <div className={cn('rounded-lg border p-3 space-y-1',
                        isCompleted
                          ? 'bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800'
                          : isDark ? 'bg-[#0c0f1a] border-slate-800' : 'bg-muted/30')}>
                        <p className="text-xs text-muted-foreground flex items-center gap-1">
                          <Navigation className="h-3 w-3" />
                          {t('operations.table.detail.distance')}
                        </p>
                        <p className={cn('text-lg font-bold tabular-nums',
                          isCompleted ? 'text-emerald-700 dark:text-emerald-400' : 'text-foreground')}>
                          {operation.distance_flown != null
                            ? `${operation.distance_flown.toLocaleString()} m`
                            : '—'}
                        </p>
                      </div>
                      {operation.max_altitude != null && (
                        <div className="rounded-lg border bg-muted/30 p-3 space-y-1">
                          <p className="text-xs text-muted-foreground flex items-center gap-1">
                            <Activity className="h-3 w-3" />
                            {t('operations.table.detail.maxAltitude')}
                          </p>
                          <p className="text-sm font-bold tabular-nums">
                            {operation.max_altitude} m
                          </p>
                        </div>
                      )}
                    </div>
                  </section>
                </>

                {/* Pilot Notes */}
                {operation.notes && (
                  <>
                    <div className="h-px bg-border" />
                    <section className="space-y-3">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                        <FileText className="h-3.5 w-3.5" />
                        {t('operations.table.detail.pilotNotes')}
                      </h3>
                      <div
                        className={`rounded-lg border p-3 ${
                          isDark ? 'bg-[#0c0f1a] border-slate-800' : 'bg-muted/30'
                        }`}
                      >
                        <p className="text-sm text-foreground whitespace-pre-wrap">
                          {operation.notes}
                        </p>
                      </div>
                    </section>
                  </>
                )}

                {/* Maintenance */}
                <>
                  <div className="h-px bg-border" />
                  <section className="space-y-3">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                      <Wrench className="h-3.5 w-3.5" />
                      {t('operations.table.detail.maintenance')}
                    </h3>
                    {isCompleted && (
                      <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/20 p-3 flex items-start gap-3">
                        <Ban className="h-4 w-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-amber-800 dark:text-amber-300">
                            {t('operations.table.detail.updateMaintenanceCycles')}
                          </p>
                          <p className="text-xs text-amber-600 dark:text-amber-500 mt-0.5">
                            {t('operations.table.detail.logFlightsHours', {
                              code: operation.tool_code,
                            })}
                          </p>
                        </div>
                      </div>
                    )}
                    <FeatureGate feature="operation_mission_table" require="edit">
                      <Button
                        className="w-full gap-2 bg-violet-600 hover:bg-violet-500 text-white"
                        onClick={() => setMaintenanceOpen(true)}
                      >
                        <Wrench className="h-4 w-4" />
                        {t('operations.table.detail.updateMaintenance')}
                      </Button>
                    </FeatureGate>
                    <Button
                      variant="outline"
                      className="w-full gap-2 border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700 dark:bg-red-500/10 dark:border-red-500/40 dark:text-red-300 dark:hover:bg-red-500/20 dark:hover:border-red-400/60 dark:hover:text-red-200"
                      onClick={() => setReportIssueOpen(true)}
                    >
                      <AlertTriangle className="h-4 w-4" />
                      {t('operations.table.detail.reportIssue')}
                    </Button>
                  </section>
                </>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      {procedureOperation && (
        <MissionLucProcedureModal
          mission={{
            mission_id: procedureOperation.pilot_mission_id,
            fk_owner_id: procedureOperation.fk_pilot_user_id,
          } as any}
          isDark={isDark}
          onClose={() => setProcedureOperation(null)}
        />
      )}

      {operation?.fk_tool_id && (
        <MissionCompleteModal
          open={maintenanceOpen}
          onClose={() => setMaintenanceOpen(false)}
          toolId={operation.fk_tool_id}
          missionId={operation.pilot_mission_id}
          isDark={isDark}
        />
      )}

      {operation?.fk_tool_id && (
        <ReportIssueModal
          open={reportIssueOpen}
          onClose={() => setReportIssueOpen(false)}
          toolId={operation.fk_tool_id}
          toolCode={operation.tool_code ?? ''}
          missionId={operation.pilot_mission_id}
          isDark={isDark}
        />
      )}
    </>
  );
}
