"use client";

import { useAuthorization } from "@/components/authorization/AuthorizationProvider";
import { usePermissions } from "@/components/permissions/PermissionsProvider";
import { SystemCell } from "@/components/tables/SystemCell";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Mission, MissionBoardData } from "@/config/types/operation";
import { toastAfterDccAction } from "@/lib/dcc-toast";
import { useTimezone } from "@/components/TimezoneProvider";
import { cn, formatDateTimeInTz } from "@/lib/utils";
import type { DccCallbackResult } from "@/types/dcc-callback";
import axios from "axios";
import { Activity, AlertTriangle, Calendar, CheckCircle2, ClipboardList, Clock, Crosshair, FileText, MapPin, Navigation, Tag, User, Wrench, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useTheme } from "../useTheme";
import { applyFresh, REFRESH_MS, useAutoRefresh } from "@/components/useAutoRefresh";
import { BoardHeader } from "./BoardHeader";
import { DailyDeclarationModal } from "./DailyDeclarationModal";
import { KanbanColumn } from "./KanbanColumn";
import MissionZonesModal from "./MissionZonesModal";
import { MaintenanceCycleModal } from "./MaintenanceCycleModal";
import { MissionCompleteModal } from "./MissionCompleteModal";
import { MissionLucProcedureModal } from "./MissionLucProcedureModal";

type ColumnId = "scheduled" | "in_progress" | "done";

const COLUMN_STATUS_MAP: Record<ColumnId, number> = {
    scheduled: 1,
    in_progress: 2,
    done: 3,
};

const VALID_TRANSITIONS: Record<string, ColumnId[]> = {
    scheduled: ["in_progress"],
    in_progress: ["done"],
    done: [],
};

export function OperationBoard() {
    const { isDark } = useTheme();
    const { t } = useTranslation();
    const { requireAuthorization } = useAuthorization();
    const { canEdit } = usePermissions();
    const userCanUpdateMaintenance = canEdit("operation_daily_board");
    const [board, setBoard] = useState<MissionBoardData>({
        scheduled: [],
        in_progress: [],
        done: [],
    });
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [dragOverColumn, setDragOverColumn] = useState<ColumnId | null>(null);
    const [selectedMission, setSelectedMission] = useState<Mission | null>(null);
    const [zonesMission, setZonesMission] = useState<Mission | null>(null);
    const [completedMission, setCompletedMission] = useState<Mission | null>(null);
    const [maintenanceMission, setMaintenanceMission] = useState<Mission | null>(null);
    const [lucMission, setLucMission] = useState<Mission | null>(null);
    const [showDeclarationModal, setShowDeclarationModal] = useState(false);
    const [abortMission, setAbortMission] = useState<Mission | null>(null);
    const [abortReason, setAbortReason] = useState("");
    const [aborting, setAborting] = useState(false);

    const dragMeta = useRef<{
        missionId: number;
        sourceColumn: ColumnId;
    } | null>(null);
    // Status changes still being saved; the board already shows them, so a refresh must not undo them.
    const savingRef = useRef(0);
    const pendingDragRef = useRef<{
        missionId: number;
        sourceColumn: ColumnId;
        target: ColumnId;
        mission: Mission;
    } | null>(null);

    const COLUMNS: {
        id: ColumnId;
        title: string;
        accentClass: { dark: string; light: string };
    }[] = [
        {
            id: "scheduled",
            title: t("operations.board.columns.scheduled"),
            accentClass: { dark: "border-blue-500/20", light: "border-blue-400/30" },
        },
        {
            id: "in_progress",
            title: t("operations.board.columns.inProgress"),
            accentClass: { dark: "border-amber-500/20", light: "border-amber-400/30" },
        },
        {
            id: "done",
            title: t("operations.board.columns.done"),
            accentClass: { dark: "border-emerald-500/20", light: "border-emerald-400/30" },
        },
    ];

    const loadBoard = useCallback(async (silent = false) => {
        if (!silent) setLoading(true);
        else setRefreshing(true);
        try {
            const res = await axios.get(`/api/operation/board`);
            setBoard(res.data.data);
        } catch (e) {
            toast.error(t("operations.board.toast.loadError"), {
                description: e instanceof Error ? e.message : "Unknown error",
            });
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [t]);

    useEffect(() => {
        loadBoard();
    }, [loadBoard]);

    useAutoRefresh(async (isCurrent) => {
        const res = await axios.get("/api/operation/board");
        if (isCurrent()) applyFresh(setBoard, res.data.data);
    }, REFRESH_MS.live, { isBusy: () => loading || refreshing || savingRef.current > 0 });

    const handleDragStart = (e: React.DragEvent, missionId: number, sourceColumn: string) => {
        dragMeta.current = { missionId, sourceColumn: sourceColumn as ColumnId };
        e.dataTransfer.effectAllowed = "move";
    };

    const handleDragOver = (e: React.DragEvent, columnId: ColumnId) => {
        e.preventDefault();
        setDragOverColumn(columnId);
    };

    const handleDragLeave = () => setDragOverColumn(null);

    const executeMissionStatusUpdate = useCallback(async (
        missionId: number,
        sourceColumn: ColumnId,
        target: ColumnId,
        mission: Mission,
    ) => {
        const workflow = target === "in_progress" ? "_START" : "_END";
        const updatedMission = { ...mission, fk_status_id: COLUMN_STATUS_MAP[target] };

        setBoard((prev) => ({
            ...prev,
            [sourceColumn]: prev[sourceColumn].filter((m) => m.mission_id !== missionId),
            [target]: [...prev[target], updatedMission],
        }));

        if (target === "done") {
            setCompletedMission(updatedMission);
        }

        savingRef.current += 1;
        try {
            const { data } = await axios.post<{
                code: number;
                message?: string;
                dcc?: DccCallbackResult;
            }>("/api/operation/board/status", {
                mission_id: missionId,
                vehicle_id: mission.fk_vehicle_id,
                status_id: COLUMN_STATUS_MAP[target],
                workflow_mission_status: workflow,
                pilot_id: mission.fk_pic_id,
            });

            pendingDragRef.current = null;

            const mainTitle =
                target === "in_progress" ? t("operations.board.toast.missionStarted") : t("operations.board.toast.missionCompleted");
            
            const targetLabel = target === "in_progress" ? t("operations.board.columns.inProgress") : t("operations.board.columns.done");
            const moveDesc = `Mission #${missionId} → ${targetLabel}`;

            if (data.dcc) {
                toastAfterDccAction(`${mainTitle} — ${moveDesc}`, data.dcc);
            } else {
                toast.success(mainTitle, { description: moveDesc });
            }
        } catch (err: any) {
            setBoard((prev) => ({
                ...prev,
                [target]: prev[target].filter((m) => m.mission_id !== missionId),
                [sourceColumn]: [...prev[sourceColumn], mission],
            }));
            if (target === "done") {
                setCompletedMission(null);
            }

            const responseData = err?.response?.data;

            if (responseData?.check_daily_declaration === "N") {
                pendingDragRef.current = { missionId, sourceColumn, target, mission };
                setShowDeclarationModal(true);
            } else {
                toast.error(t("operations.board.toast.statusUpdateFailed"), {
                    description: responseData?.message ?? "Unknown error",
                });
            }
        } finally {
            savingRef.current -= 1;
        }
    }, [t]);

    const handleRevertMission = useCallback(async (mission: Mission) => {
        setBoard((prev) => ({
            ...prev,
            done: prev.done.filter((m) => m.mission_id !== mission.mission_id),
            in_progress: [...prev.in_progress, { ...mission, fk_status_id: COLUMN_STATUS_MAP.in_progress }],
        }));
        setCompletedMission(null);
        savingRef.current += 1;
        try {
            await axios.post('/api/operation/board/status', {
                mission_id: mission.mission_id,
                vehicle_id: mission.fk_vehicle_id,
                status_id: COLUMN_STATUS_MAP.in_progress,
                workflow_mission_status: "_REVERT",
                pilot_id: mission.fk_pic_id,
            });
            toast.warning(t("operations.board.toast.revertSuccess"), {
                description: t("operations.board.toast.revertDesc"),
            });
        } catch {
            setBoard((prev) => ({
                ...prev,
                in_progress: prev.in_progress.filter((m) => m.mission_id !== mission.mission_id),
                done: [...prev.done, mission],
            }));
            toast.error(t("operations.board.toast.revertError"));
        } finally {
            savingRef.current -= 1;
        }
    }, [t]);

    const handleConfirmAbort = useCallback(async () => {
        if (!abortMission) return;
        const mission = abortMission;
        setAborting(true);
        try {
            await axios.post("/api/operation/board/abort", {
                mission_id: mission.mission_id,
                reason: abortReason.trim() || undefined,
            });
            // Aborted missions drop off the board.
            setBoard((prev) => ({
                scheduled: prev.scheduled.filter((m) => m.mission_id !== mission.mission_id),
                in_progress: prev.in_progress.filter((m) => m.mission_id !== mission.mission_id),
                done: prev.done.filter((m) => m.mission_id !== mission.mission_id),
            }));
            toast.success(t("operations.board.toast.missionAborted"), {
                description: mission.mission_name ?? `#${mission.mission_id}`,
            });
            setAbortMission(null);
            setAbortReason("");
        } catch (err: any) {
            toast.error(t("operations.board.toast.abortFailed"), {
                description: err?.response?.data?.message ?? "Unknown error",
            });
        } finally {
            setAborting(false);
        }
    }, [abortMission, abortReason, t]);

    const handleDrop = async (e: React.DragEvent, targetColumn: string) => {
        e.preventDefault();
        setDragOverColumn(null);

        const meta = dragMeta.current;
        if (!meta) return;
        const { missionId, sourceColumn } = meta;
        dragMeta.current = null;

        await moveMission(missionId, sourceColumn, targetColumn as ColumnId);
    };

    /** Shared by drag-and-drop and the touch-friendly Start/Complete buttons. */
    const moveMission = async (missionId: number, sourceColumn: ColumnId, target: ColumnId) => {
        if (sourceColumn === target) return;

        const allowed = VALID_TRANSITIONS[sourceColumn] ?? [];
        if (!allowed.includes(target)) {
            toast.warning(t("operations.board.toast.invalidMove"), {
                description: `${sourceColumn} ⇸ ${target}`,
            });
            return;
        }

        const mission = board[sourceColumn].find((m) => m.mission_id === missionId);
        if (!mission) return;

        if (target === "in_progress" && mission.maintenance_status === "IN_MAINTENANCE") {
            toast.error(t("operations.board.toast.droneInMaintenance"), {
                description: `${mission.vehicle_code} — ${t("operations.board.toast.droneInMaintenanceDesc")}`,
            });
            return;
        }

        try {
            await requireAuthorization({
                actionType: target === "in_progress" ? "mission_start" : "mission_complete",
                entityType: "mission",
                entityId:   String(missionId),
                label:      `${target === "in_progress" ? t("operations.board.toast.missionStarted") : t("operations.board.toast.missionCompleted")}: ${mission.mission_name ?? `#${missionId}`}`,
                details: {
                    mission_id:   missionId,
                    mission_code: mission.mission_name ?? mission.mission_id,
                    from:         sourceColumn,
                    to:           target,
                },
            });
        } catch {
            return; // user cancelled or wrong PIN
        }

        await executeMissionStatusUpdate(missionId, sourceColumn, target, mission);
    };

    return (
        <div className={cn("min-h-screen transition-colors duration-300", isDark ? "bg-slate-950" : "bg-slate-50")}>
            <BoardHeader onRefresh={() => loadBoard(true)} isRefreshing={refreshing} isDark={isDark} />

            <Dialog open={!!abortMission} onOpenChange={(open) => { if (!open && !aborting) setAbortMission(null); }}>
                <DialogContent className="sm:max-w-md dark:bg-[#0c0f1a] dark:border-slate-800">
                    <DialogHeader>
                        <DialogTitle>{t("operations.board.abort.title")}</DialogTitle>
                        <DialogDescription>
                            {t("operations.board.abort.description")}
                            {abortMission && <span className="mt-1 block font-mono text-xs">{abortMission.mission_name ?? `#${abortMission.mission_id}`}</span>}
                        </DialogDescription>
                    </DialogHeader>
                    <Textarea
                        value={abortReason}
                        onChange={(e) => setAbortReason(e.target.value)}
                        maxLength={1000}
                        rows={4}
                        placeholder={t("operations.board.abort.placeholder")}
                    />
                    <DialogFooter>
                        <Button variant="outline" disabled={aborting} onClick={() => setAbortMission(null)}>
                            {t("common.cancel")}
                        </Button>
                        <Button className="bg-red-600 text-white hover:bg-red-700" disabled={aborting} onClick={handleConfirmAbort}>
                            {aborting ? t("operations.board.abort.aborting") : t("operations.board.abort.confirm")}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {loading ? (
                <BoardSkeleton isDark={isDark} />
            ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3 m-4">
                    {COLUMNS.map((col) => (
                        <KanbanColumn
                            key={col.id}
                            title={col.title}
                            count={board[col.id].length}
                            missions={board[col.id]}
                            accentClass={isDark ? col.accentClass.dark : col.accentClass.light}
                            columnId={col.id}
                            onDragStart={handleDragStart}
                            onDrop={handleDrop}
                            onAdvance={(m) => {
                                const next = VALID_TRANSITIONS[col.id]?.[0];
                                if (next) void moveMission(m.mission_id, col.id, next);
                            }}
                            onViewDetails={(m) => setSelectedMission(m)}
                            onUpdateMaintenance={userCanUpdateMaintenance ? (m) => setMaintenanceMission(m) : undefined}
                            onOpenLuc={(m) => setLucMission(m)}
                            onAbort={userCanUpdateMaintenance ? (m) => { setAbortReason(""); setAbortMission(m); } : undefined}
                            onViewZones={(m) => setZonesMission(m)}
                            isDragOver={dragOverColumn === col.id}
                            onDragOver={(e) => handleDragOver(e, col.id)}
                            onDragLeave={handleDragLeave}
                            isDark={isDark}
                        />
                    ))}
                </div>
            )}

            <MissionZonesModal
                open={!!zonesMission}
                toolId={zonesMission?.fk_vehicle_id || null}
                title={zonesMission?.vehicle_code || undefined}
                onClose={() => setZonesMission(null)}
            />

            <DailyDeclarationModal
                open={showDeclarationModal}
                onClose={() => {
                    setShowDeclarationModal(false);
                    pendingDragRef.current = null;
                }}
                onSuccess={() => {
                    setShowDeclarationModal(false);
                    const pending = pendingDragRef.current;
                    if (pending) {
                        executeMissionStatusUpdate(
                            pending.missionId,
                            pending.sourceColumn,
                            pending.target,
                            pending.mission,
                        );
                    }
                }}
                isDark={isDark}
            />

            {completedMission && (
                <MissionCompleteModal
                    open={!!completedMission}
                    onClose={() => {
                        setCompletedMission(null);
                        loadBoard(true);
                    }}
                    onSkip={async () => {
                        const mission = completedMission;
                        try {
                            await requireAuthorization({
                                actionType: "mission_revert",
                                entityType: "mission",
                                entityId:   String(mission.mission_id),
                                label:      `Revert to In Progress: ${mission.mission_id ?? `#${mission.mission_id}`}`,
                                details:    { mission_id: mission.mission_id, mission_code: mission.mission_name ?? mission.mission_id },
                            });
                        } catch {
                            return;
                        }
                        setCompletedMission(null);
                        handleRevertMission(mission);
                    }}
                    toolId={completedMission.fk_vehicle_id}
                    missionId={completedMission.mission_id}
                    isDark={isDark}
                />
            )}

            {maintenanceMission && (
                <MaintenanceCycleModal
                    open={!!maintenanceMission}
                    onClose={() => {
                        setMaintenanceMission(null);
                        loadBoard(true);
                    }}
                    toolId={maintenanceMission.fk_vehicle_id}
                    missionId={maintenanceMission.mission_id}
                    isDark={isDark}
                />
            )}

            <MissionDetailSheet
                mission={selectedMission}
                isDark={isDark}
                onClose={() => setSelectedMission(null)}
                onOpenLuc={(m) => { setSelectedMission(null); setLucMission(m); }}
                onUpdateMaintenance={(m) => { setSelectedMission(null); setMaintenanceMission(m); }}
            />

            {lucMission && (
                <MissionLucProcedureModal
                    mission={lucMission}
                    isDark={isDark}
                    onClose={() => setLucMission(null)}
                />
            )}
        </div>
    );
}

function formatBoardDate(iso: string, tz: string): string {
    return formatDateTimeInTz(iso, tz);
}

function getMissionProcedureStatus(mission: Mission) {
    const hasLuc = !!mission.fk_luc_procedure_id;
    if (!hasLuc || !mission.luc_procedure_progress) {
        return {
            hasLuc, assignmentDone: false, checklistDone: false, communicationDone: false,
            assignmentTotal: 0, assignmentComplete: 0, checklistTotal: 0, checklistComplete: 0,
            communicationTotal: 0, communicationComplete: 0,
        };
    }
    const progress = mission.luc_procedure_progress;
    const assignmentEntries = Object.values(progress.assignment ?? {});
    const checklistEntries = Object.values(progress.checklist ?? {});
    const communicationEntries = Object.values(progress.communication ?? {});
    const assignmentComplete = assignmentEntries.filter(v => v === "Y").length;
    const checklistComplete = checklistEntries.filter(v => v === "Y").length;
    const communicationComplete = communicationEntries.filter(v => v === "Y").length;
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

function MissionDetailSheet({ mission, isDark, onClose, onOpenLuc, onUpdateMaintenance }: { mission: Mission | null; isDark: boolean; onClose: () => void; onOpenLuc: (m: Mission) => void; onUpdateMaintenance?: (m: Mission) => void }) {
    const { t } = useTranslation();
    const { timezone } = useTimezone();
    const isDone = mission?.fk_status_id === 3;
    const { canEdit } = usePermissions();
    const userCanUpdateMaintenance = canEdit("operation_daily_board");

    const proc = mission ? getMissionProcedureStatus(mission) : null;
    const procAllDone = proc ? proc.assignmentDone && proc.checklistDone && proc.communicationDone : false;
    const lucCompleted = !!mission?.luc_completed_at;

    const STATUS_LABEL: Record<string, { label: string; cls: string; darkCls: string }> = {
        "00": { label: t("operations.board.status.scheduled"), cls: "bg-blue-50 text-blue-700 border-blue-200", darkCls: "bg-blue-500/10 text-blue-400 border-blue-500/30" },
        "05": { label: t("operations.board.status.inProgress"), cls: "bg-amber-50 text-amber-700 border-amber-200", darkCls: "bg-amber-500/10 text-amber-400 border-amber-500/30" },
        "10": { label: t("operations.board.status.completed"), cls: "bg-emerald-50 text-emerald-700 border-emerald-200", darkCls: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30" },
        "99": { label: t("operations.board.status.cancelled"), cls: "bg-red-50 text-red-700 border-red-200", darkCls: "bg-red-500/10 text-red-400 border-red-500/30" },
        "101": { label: t("operations.board.card.status.pending"), cls: "bg-slate-50 text-slate-600 border-slate-200", darkCls: "bg-slate-500/10 text-slate-400 border-slate-500/30" },
    };

    const statusCfg = mission ? (STATUS_LABEL[mission.mission_status_code] ?? STATUS_LABEL["00"]) : null;

    return (
        <Sheet open={!!mission} onOpenChange={(o) => { if (!o) onClose(); }}>
            <SheetContent
                className={cn("w-full sm:max-w-md overflow-y-auto p-6", isDark ? "bg-[#0c0f1a] border-slate-800 text-slate-100" : "bg-white")}
                side="right"
            >
                {mission && statusCfg && (
                    <>
                        <SheetHeader className="mb-6 pb-4 border-b">
                            <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono text-xs text-muted-foreground bg-muted px-2 py-1 rounded">
                                    #{mission.mission_id}
                                </span>
                                {mission.mission_code && (
                                    <span className="font-mono text-xs text-muted-foreground bg-muted px-2 py-1 rounded">
                                        {mission.mission_code}
                                    </span>
                                )}
                                {mission.op_type && (
                                    <Badge variant="outline" className={cn("text-xs", isDark ? "bg-fuchsia-500/10 text-fuchsia-400 border-fuchsia-500/30" : "bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200")}>
                                        {mission.op_type}
                                    </Badge>
                                )}
                                <Badge variant="outline" className={cn("text-xs", isDark ? statusCfg.darkCls : statusCfg.cls)}>
                                    {statusCfg.label}
                                </Badge>
                                {mission.maintenance_status && mission.maintenance_status !== "OK" && (
                                    <Badge variant="outline" className={cn("text-xs", isDark ? "bg-amber-500/10 text-amber-400 border-amber-500/30" : "bg-amber-50 text-amber-700 border-amber-200")}>
                                        <Wrench className="h-3 w-3 mr-1" />
                                        {mission.maintenance_status.replace("_", " ")}
                                    </Badge>
                                )}
                                {mission.mission_group_label && (
                                    <Badge variant="secondary" className="px-1.5 py-0 text-[10px] font-normal">
                                        <Tag className="mr-0.5 h-2.5 w-2.5" />
                                        {mission.mission_group_label}
                                    </Badge>
                                )}
                            </div>
                            <SheetTitle className={cn("text-left text-base mt-1", isDark ? "text-slate-100" : "")}>
                                {mission.mission_name || `${mission.vehicle_code}${mission.vehicle_desc ? ` — ${mission.vehicle_desc}` : ""}`}
                            </SheetTitle>
                        </SheetHeader>

                        <div className="space-y-6">
                            {/* Procedure Checklist */}
                            {proc?.hasLuc && (
                                <section className="space-y-3">
                                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                        <ClipboardList className="h-3.5 w-3.5" />
                                        {t("operations.table.detail.procedure")}
                                    </h3>
                                    <div className={cn("rounded-lg border p-3 space-y-2",
                                        lucCompleted
                                            ? isDark ? "bg-emerald-950/20 border-emerald-700" : "bg-emerald-50 border-emerald-200"
                                            : !procAllDone
                                                ? isDark ? "bg-amber-950/20 border-amber-700" : "bg-amber-50 border-amber-200"
                                                : isDark ? "bg-[#0c0f1a] border-slate-800" : "bg-muted/30"
                                    )}>
                                        <div className="flex items-center gap-2">
                                            {lucCompleted
                                                ? <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                                                : !procAllDone
                                                    ? <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" />
                                                    : <CheckCircle2 className="h-4 w-4 text-slate-400 shrink-0" />
                                            }
                                            <p className={cn("text-sm font-medium",
                                                lucCompleted ? "text-emerald-700 dark:text-emerald-300"
                                                    : !procAllDone ? "text-amber-800 dark:text-amber-300"
                                                    : "text-foreground")}>
                                                {lucCompleted
                                                    ? t("operations.table.detail.procedureCompleted")
                                                    : !procAllDone
                                                        ? t("operations.table.detail.stepsPending")
                                                        : t("operations.table.detail.stepsCompleteNotFinalized")}
                                            </p>
                                        </div>
                                        <div className="grid grid-cols-3 gap-2 pt-1">
                                            <div className="flex items-center gap-1.5 text-xs">
                                                {proc.assignmentDone
                                                    ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                                                    : <XCircle className="h-3.5 w-3.5 text-amber-500" />}
                                                <span className="text-muted-foreground">
                                                    {t("operations.table.detail.assignment")}{proc.assignmentTotal > 0 ? ` (${proc.assignmentComplete}/${proc.assignmentTotal})` : ""}
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-1.5 text-xs">
                                                {proc.checklistDone
                                                    ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                                                    : <XCircle className="h-3.5 w-3.5 text-amber-500" />}
                                                <span className="text-muted-foreground">
                                                    {t("operations.table.detail.checklist")}{proc.checklistTotal > 0 ? ` (${proc.checklistComplete}/${proc.checklistTotal})` : ""}
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-1.5 text-xs">
                                                {proc.communicationDone
                                                    ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                                                    : <XCircle className="h-3.5 w-3.5 text-amber-500" />}
                                                <span className="text-muted-foreground">
                                                    {t("operations.table.detail.communication")}{proc.communicationTotal > 0 ? ` (${proc.communicationComplete}/${proc.communicationTotal})` : ""}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                    {!lucCompleted && (
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            className="w-full gap-2 text-xs"
                                            onClick={() => { onClose(); onOpenLuc(mission); }}
                                        >
                                            <ClipboardList className="h-3.5 w-3.5" />
                                            {t("operations.table.detail.manageProcedure")}
                                        </Button>
                                    )}
                                </section>
                            )}

                            {proc?.hasLuc && <div className="h-px bg-border" />}

                            {/* Timeline */}
                            <section className="space-y-3">
                                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t("operations.board.detail.timeline")}</h3>
                                <div className="grid grid-cols-1 gap-2">
                                    <div className={cn("rounded-lg border p-3 space-y-1", isDark ? "bg-[#0c0f1a] border-slate-800" : "bg-muted/30")}>
                                        <p className="text-xs text-muted-foreground flex items-center gap-1"><Calendar className="h-3 w-3" /> {t("operations.board.detail.plannedDate")}</p>
                                        <p className="text-sm font-medium">
                                            {mission.planned_at
                                                ? formatBoardDate(mission.planned_at, timezone)
                                                : (mission.date_start || mission.time_start)
                                                    ? `${mission.date_start} ${mission.time_start}`.trim()
                                                    : "—"}
                                        </p>
                                    </div>
                                    <div className={cn("rounded-lg border p-3 space-y-1", isDark ? "bg-[#0c0f1a] border-slate-800" : "bg-muted/30")}>
                                        <p className="text-xs text-muted-foreground flex items-center gap-1"><Clock className="h-3 w-3 text-amber-500" /> {t("operations.board.detail.officialStart")}</p>
                                        <p className="text-sm font-medium">{mission.official_start ? formatBoardDate(mission.official_start, timezone) : "—"}</p>
                                    </div>
                                    <div className={cn("rounded-lg border p-3 space-y-1", isDark ? "bg-[#0c0f1a] border-slate-800" : "bg-muted/30")}>
                                        <p className="text-xs text-muted-foreground flex items-center gap-1"><CheckCircle2 className="h-3 w-3 text-emerald-500" /> {t("operations.board.detail.officialEnd")}</p>
                                        <p className="text-sm font-medium">{mission.official_end ? formatBoardDate(mission.official_end, timezone) : "—"}</p>
                                    </div>
                                </div>
                            </section>

                            <div className="h-px bg-border" />

                            {/* Personnel & Equipment */}
                            <section className="space-y-3">
                                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t("operations.board.detail.personnelEquipment")}</h3>
                                <div className="space-y-2">
                                    <DetailItem icon={<User className="h-3.5 w-3.5" />} label={t("operations.board.detail.pilotInCommand")} value={mission.pic_fullname} />
                                    <DetailItem icon={<Wrench className="h-3.5 w-3.5" />} label={t("operations.table.detail.droneSystem")} value={<SystemCell code={mission.vehicle_code} name={mission.vehicle_desc} />} />
                                    <DetailItem icon={<Crosshair className="h-3.5 w-3.5" />} label={t("operations.board.detail.missionType")} value={mission.mission_type_desc} />
                                    <DetailItem icon={<Tag className="h-3.5 w-3.5" />} label={t("operations.board.detail.category")} value={mission.mission_category_desc} />
                                    <DetailItem icon={<MapPin className="h-3.5 w-3.5" />} label={t("operations.board.detail.planning")} value={mission.mission_planning_code} />
                                    {mission.client_name && (
                                        <DetailItem icon={<Activity className="h-3.5 w-3.5" />} label={t("operations.table.detail.client")} value={mission.client_name} />
                                    )}
                                </div>
                            </section>

                            {/* Flight Results — always shown */}
                            <div className="h-px bg-border" />
                            <section className="space-y-3">
                                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t("operations.board.detail.flightResults")}</h3>
                                <div className="grid grid-cols-2 gap-3">
                                    <div className={cn("rounded-lg border p-3 space-y-1",
                                        isDone && mission.flown_time != null
                                            ? isDark ? "bg-emerald-950/20 border-emerald-800" : "bg-emerald-50 border-emerald-200"
                                            : isDark ? "bg-[#0c0f1a] border-slate-800" : "bg-muted/30"
                                    )}>
                                        <p className="text-xs text-muted-foreground flex items-center gap-1"><Clock className="h-3 w-3" /> {t("operations.board.detail.duration")}</p>
                                        <p className={cn("text-lg font-bold tabular-nums",
                                            isDone && mission.flown_time != null
                                                ? isDark ? "text-emerald-400" : "text-emerald-700"
                                                : "text-foreground"
                                        )}>
                                            {mission.flown_time != null ? `${mission.flown_time} min` : "—"}
                                        </p>
                                    </div>
                                    <div className={cn("rounded-lg border p-3 space-y-1",
                                        isDone && mission.flown_meter != null
                                            ? isDark ? "bg-emerald-950/20 border-emerald-800" : "bg-emerald-50 border-emerald-200"
                                            : isDark ? "bg-[#0c0f1a] border-slate-800" : "bg-muted/30"
                                    )}>
                                        <p className="text-xs text-muted-foreground flex items-center gap-1"><Navigation className="h-3 w-3" /> {t("operations.board.detail.distance")}</p>
                                        <p className={cn("text-lg font-bold tabular-nums",
                                            isDone && mission.flown_meter != null
                                                ? isDark ? "text-emerald-400" : "text-emerald-700"
                                                : "text-foreground"
                                        )}>
                                            {mission.flown_meter != null ? `${(mission.flown_meter / 1000).toFixed(1)} km` : "—"}
                                        </p>
                                    </div>
                                </div>
                            </section>

                            {mission.mission_notes && (
                                <>
                                    <div className="h-px bg-border" />
                                    <section className="space-y-3">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <FileText className="h-3.5 w-3.5" /> {t("operations.board.detail.notes")}
                                        </h3>
                                        <div className={cn("rounded-lg border p-3", isDark ? "bg-[#0c0f1a] border-slate-800" : "bg-muted/30")}>
                                            <p className="text-sm whitespace-pre-wrap">{mission.mission_notes}</p>
                                        </div>
                                    </section>
                                </>
                            )}

                            {mission.mission_group_label && (
                                <>
                                    <div className="h-px bg-border" />
                                    <DetailItem icon={<Activity className="h-3.5 w-3.5" />} label={t("operations.board.detail.missionGroup")} value={mission.mission_group_label} />
                                </>
                            )}

                            {/* Update Maintenance Button */}
                            {userCanUpdateMaintenance && onUpdateMaintenance && (
                                <>
                                    <div className="h-px bg-border" />
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={() => onUpdateMaintenance(mission)}
                                        className={cn(
                                            "w-full gap-2",
                                            isDark
                                                ? "border-violet-500/30 bg-violet-500/10 text-violet-400 hover:bg-violet-500/20"
                                                : "border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100"
                                        )}
                                    >
                                        <Wrench className="h-3.5 w-3.5" />
                                        {t("operations.board.card.updateMaintenance")}
                                    </Button>
                                </>
                            )}
                        </div>
                    </>
                )}
            </SheetContent>
        </Sheet>
    );
}

function DetailItem({ icon, label, value }: { icon: React.ReactNode; label: string; value: React.ReactNode }) {
    return (
        <div className="flex items-start gap-3">
            <div className="mt-0.5 p-1.5 rounded-md bg-muted text-muted-foreground shrink-0">{icon}</div>
            <div className="min-w-0">
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className="text-sm font-medium">{value || "—"}</p>
            </div>
        </div>
    );
}

function BoardSkeleton({ isDark }: { isDark: boolean }) {
    return (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3 m-4">
            {[0, 1, 2].map((i) => (
                <div key={i} className={cn("rounded-xl border p-3", isDark ? "border-white/6 bg-slate-950/50" : "border-slate-200 bg-white shadow-sm")}>
                    <div className={cn("mb-3 flex items-center justify-between border-b pb-3", isDark ? "border-white/6" : "border-slate-200")}>
                        <Skeleton className={cn("h-4 w-20", isDark ? "bg-white/6" : "bg-slate-100")} />
                        <Skeleton className={cn("h-5 w-5 rounded-full", isDark ? "bg-white/6" : "bg-slate-100")} />
                    </div>
                    <div className="space-y-3">
                        {[...Array(i === 1 ? 2 : 1)].map((_, j) => (
                            <Skeleton key={j} className={cn("h-44 w-full rounded-lg", isDark ? "bg-white/4" : "bg-slate-100")} />
                        ))}
                    </div>
                </div>
            ))}
        </div>
    );
}