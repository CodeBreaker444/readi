"use client";

import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuthorization } from "@/components/authorization/AuthorizationProvider";
import { FeatureGate } from "@/components/permissions/FeatureGate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import type { MissionTestRow, PilotUser } from "@/config/types/evaluation-planning";
import axios from "axios";
import { getRequestErrorMessage } from "@/lib/api-error-message";
import { Loader2, Pause, Play, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

interface MissionTestLogbookModalProps {
    isDark: boolean
    open: boolean;
    onOpenChange: (open: boolean) => void;
    missionPlanningId: number;
    planningId: number;
    evaluationId: number;
    missionPlanningActive: string;
    onStatusChanged?: () => void;
}

export default function MissionTestLogbookModal({
    isDark,
    open,
    onOpenChange,
    missionPlanningId,
    planningId,
    evaluationId,
    missionPlanningActive,
    onStatusChanged,
}: MissionTestLogbookModalProps) {
    const { t } = useTranslation();
    const { requireAuthorization } = useAuthorization();
    const fileInputRef = useRef<HTMLInputElement>(null);

    const [tests, setTests] = useState<MissionTestRow[]>([]);
    const [pilots, setPilots] = useState<PilotUser[]>([]);
    const [loading, setLoading] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [activeStatus, setActiveStatus] = useState(missionPlanningActive);

    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const [testIdToDelete, setTestIdToDelete] = useState<number | null>(null);
    const [updatingStatus, setUpdatingStatus] = useState<boolean>(false);

    const [form, setForm] = useState({
        fk_pic_id: "",
        fk_observer_id: "",
        mission_test_code: "",
        mission_test_date_start: "",
        mission_test_date_end: "",
        mission_test_result: "error",
    });
    const [errors, setErrors] = useState<Record<string, string>>({});

    const loadData = useCallback(async () => {
        if (!missionPlanningId) return;
        setLoading(true);
        try {
            const [testsRes, pilotsRes] = await Promise.all([
                axios.post("/api/evaluation/mission/list", {
                    mission_planning_id: missionPlanningId,
                }),
                axios.get("/api/evaluation/planning/pilot"),
            ]);
            setTests(testsRes.data.data ?? []);
            setPilots((pilotsRes.data.data ?? []).filter((p: PilotUser) => p.userActive === 'Y'));
        } catch (err) {
            toast.error(t("planning.testLogbook.loadError"));
        } finally {
            setLoading(false);
        }
    }, [missionPlanningId, t]);

    useEffect(() => {
        if (open) {
            loadData();
            setActiveStatus(missionPlanningActive);
        }
    }, [open, loadData, missionPlanningActive]);

    const handleFieldChange = (field: string, value: string) => {
        setForm((prev) => {
            const updated = { ...prev, [field]: value };
            // Clear observer if PIC is set to the same value
            if (field === "fk_pic_id" && value === prev.fk_observer_id) {
                updated.fk_observer_id = "";
            }
            // Clear PIC if observer is set to the same value
            if (field === "fk_observer_id" && value === prev.fk_pic_id) {
                updated.fk_pic_id = "";
            }
            return updated;
        });
        setErrors((prev) => ({ ...prev, [field]: "" }));
    };

    const availablePilots = pilots.filter((p: PilotUser) => String(p.user_id) !== form.fk_observer_id);
    const availableObservers = pilots.filter((p: PilotUser) => String(p.user_id) !== form.fk_pic_id);

    const validateForm = (): boolean => {
        const newErrors: Record<string, string> = {};

        if (!form.fk_pic_id || form.fk_pic_id === "0")
            newErrors.fk_pic_id = t("planning.testLogbook.picRequired");
        if (!form.fk_observer_id || form.fk_observer_id === "0")
            newErrors.fk_observer_id = t("planning.testLogbook.observerRequired");
        if (!form.mission_test_code.trim())
            newErrors.mission_test_code = t("planning.testLogbook.testCodeRequired");
        if (!form.mission_test_date_start)
            newErrors.mission_test_date_start = t("planning.testLogbook.startDateRequired");
        if (!form.mission_test_date_end)
            newErrors.mission_test_date_end = t("planning.testLogbook.endDateRequired");
        if (
            form.mission_test_date_start &&
            form.mission_test_date_end &&
            form.mission_test_date_end < form.mission_test_date_start
        )
            newErrors.mission_test_date_end = t("planning.testLogbook.endDateBeforeStart");

        setErrors(newErrors);
        return Object.keys(newErrors).length === 0;
    };

    const handleAddTest = async () => {
        if (!validateForm()) return;

        setSubmitting(true);
        try {
            const formData = new FormData();
            formData.append("fk_mission_planning_id", String(missionPlanningId));
            formData.append("fk_planning_id", String(planningId));
            formData.append("fk_evaluation_id", String(evaluationId));
            formData.append("fk_pic_id", form.fk_pic_id);
            formData.append("fk_observer_id", form.fk_observer_id);
            formData.append("mission_test_code", form.mission_test_code);
            formData.append("mission_test_date_start", form.mission_test_date_start);
            formData.append("mission_test_date_end", form.mission_test_date_end);
            formData.append("mission_test_result", form.mission_test_result);

            if (fileInputRef.current?.files?.[0]) {
                formData.append("mission_planning_test_file", fileInputRef.current.files[0]);
            }

            const res = await axios.post("/api/evaluation/mission/mission-test", formData);

            if (res.data.success) {
                toast.success(t("planning.testLogbook.addSuccess"));
                setForm({
                    fk_pic_id: "",
                    fk_observer_id: "",
                    mission_test_code: "",
                    mission_test_date_start: "",
                    mission_test_date_end: "",
                    mission_test_result: "error",
                });
                if (fileInputRef.current) fileInputRef.current.value = "";
                await loadData();
            }
        } catch (err: any) {
            toast.error(getRequestErrorMessage(err, t("testLogbook.addFailed")));
        } finally {
            setSubmitting(false);
        }
    };

    const handleDeleteTest = async () => {
        if (testIdToDelete === null) return;

        try {
            await requireAuthorization({
                actionType: 'delete',
                entityType: 'mission_test',
                entityId: String(testIdToDelete),
                label: `Delete Test Logbook Entry: #${testIdToDelete}`,
            });
        } catch {
            return;
        }

        try {
            await axios.post("/api/evaluation/mission/delete-test", {
                test_id: testIdToDelete,
            });
            toast.success(t("planning.testLogbook.deleteSuccess"));
            setTests((prev) => prev.filter((t) => t.test_id !== testIdToDelete));
        } catch (err) {
            toast.error(t("planning.testLogbook.deleteFailed"));
        } finally {
            setTestIdToDelete(null);
            setDeleteDialogOpen(false);
        }
    };

    const handleToggleActive = async () => {
        const newStatus = activeStatus === "Y" ? "N" : "Y";
        setUpdatingStatus(true);
        try {
            await axios.post("/api/evaluation/mission/update-status", {
                mission_planning_id: missionPlanningId,
                status: newStatus,
            });
            setActiveStatus(newStatus);
            toast.success(newStatus === "Y" ? t("planning.testLogbook.setActive") : t("planning.testLogbook.setHold"));
            onStatusChanged?.();
        } catch (err) {
            toast.error(t("planning.testLogbook.statusFailed"));
        } finally {
            setUpdatingStatus(false);
        }
    };

    const handleClose = (isOpen: boolean) => {
        onOpenChange(isOpen);
        if (!isOpen) onStatusChanged?.();
    };

    return (
        <>
            <Dialog open={open} onOpenChange={handleClose}>
                <DialogContent className={`w-[95vw] sm:max-w-[95vw] lg:max-w-screen-xl h-[95vh] sm:h-[90vh] flex flex-col p-0 overflow-hidden ${isDark ? "bg-slate-950 border-slate-800 [&>[data-slot=dialog-close]]:text-slate-200 [&>[data-slot=dialog-close]]:opacity-100 [&>[data-slot=dialog-close]]:hover:bg-slate-800 [&>[data-slot=dialog-close]]:p-1.5 [&>[data-slot=dialog-close]]:rounded-md" : ""}`}>

                    <DialogHeader className={`p-4 sm:p-6 border-b shrink-0 ${isDark ? "bg-[#0c0f1a] border-slate-800" : "bg-muted/20"}`}>
                        <div className="flex flex-wrap justify-between items-center gap-3">
                            <div>
                                <DialogTitle className={`text-lg sm:text-xl font-bold tracking-tight ${isDark ? "text-slate-100" : ""}`}>
                                    {t("planning.testLogbook.title")}
                                </DialogTitle>
                                <DialogDescription className={`text-sm ${isDark ? "text-slate-400" : ""}`}>
                                    {t("planning.testLogbook.subtitlePrefix")}{missionPlanningId}
                                </DialogDescription>
                            </div>
                            <Badge variant="outline" className={`px-4 py-1 rounded-sm text-xs font-semibold border-none ${activeStatus === 'N'
                                ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400'
                                : 'bg-green-100 text-green-700 dark:bg-emerald-900/30 dark:text-emerald-400'
                                }`}>
                                {activeStatus === 'N' ? t("planning.testLogbook.putOnHold") : t("planning.testLogbook.activateMission")}
                            </Badge>
                        </div>
                    </DialogHeader>

                    <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-8">
                        {loading ? (
                            <div className="max-w-7xl mx-auto space-y-8 animate-in fade-in duration-500">
                                {/* Skeleton content omitted for brevity, same logic applies */}
                            </div>
                        ) : (
                            <div className="max-w-7xl mx-auto space-y-8">
                                <FeatureGate feature="logbook_planned_mission" require="edit">
                                <section className={`rounded-xl border shadow-sm p-6 ${isDark ? "bg-slate-950 border-slate-800" : "bg-card"}`}>
                                    <div className={`flex items-center gap-2 mb-6 border-b pb-4 ${isDark ? "border-slate-800" : ""}`}>
                                        <h4 className={`text-md font-semibold uppercase tracking-tight ${isDark ? "text-slate-300" : "text-muted-foreground"}`}>{t("planning.testLogbook.addNewTest")}</h4>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                                        <div className="space-y-2">
                                            <Label className={isDark ? "text-slate-300" : ""}>{t("planning.testLogbook.pilotInCommand")} <span className="text-red-500">*</span></Label>
                                            <Select value={form.fk_pic_id} onValueChange={(val) => handleFieldChange("fk_pic_id", val)}>
                                                <SelectTrigger className={`h-11 ${errors.fk_pic_id ? "border-red-500" : ""} ${isDark ? "bg-slate-950 border-slate-800 text-slate-100" : ""}`}>
                                                    <SelectValue placeholder={t("planning.testLogbook.selectPic")} />
                                                </SelectTrigger>
                                                <SelectContent className={isDark ? "bg-slate-950 border-slate-800 text-slate-100 [&_[data-slot=select-item]]:focus:bg-slate-800 [&_[data-slot=select-item]]:focus:text-slate-50" : ""}>
                                                    {availablePilots.map((p: PilotUser) => (
                                                        <SelectItem key={p.user_id} value={String(p.user_id)}>
                                                            {p.fullname}
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                            {errors.fk_pic_id && <p className="text-xs text-red-500">{errors.fk_pic_id}</p>}
                                        </div>

                                        <div className="space-y-2">
                                            <Label className={isDark ? "text-slate-300" : ""}>{t("planning.testLogbook.observer")} <span className="text-red-500">*</span></Label>
                                            <Select value={form.fk_observer_id} onValueChange={(val) => handleFieldChange("fk_observer_id", val)}>
                                                <SelectTrigger className={`h-11 ${errors.fk_observer_id ? "border-red-500" : ""} ${isDark ? "bg-slate-950 border-slate-800 text-slate-100" : ""}`}>
                                                    <SelectValue placeholder={t("planning.testLogbook.selectObserver")} />
                                                </SelectTrigger>
                                                <SelectContent className={isDark ? "bg-slate-950 border-slate-800 text-slate-100 [&_[data-slot=select-item]]:focus:bg-slate-800 [&_[data-slot=select-item]]:focus:text-slate-50" : ""}>
                                                    {availableObservers.map((p: PilotUser) => (
                                                        <SelectItem key={p.user_id} value={String(p.user_id)}>
                                                            {p.fullname}
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                            {errors.fk_observer_id && <p className="text-xs text-red-500">{errors.fk_observer_id}</p>}
                                        </div>

                                        <div className="space-y-2">
                                            <Label className={isDark ? "text-slate-300" : ""}>{t("planning.testLogbook.testCode")} <span className="text-red-500">*</span></Label>
                                            <Input
                                                className={`h-11 font-mono ${errors.mission_test_code ? "border-red-500" : ""} ${isDark ? "bg-slate-950 border-slate-800 text-slate-100 scheme-dark" : ""}`}
                                                value={form.mission_test_code}
                                                onChange={(e) => handleFieldChange("mission_test_code", e.target.value)}
                                                placeholder={t("planning.testLogbook.testCodePlaceholder")}
                                            />
                                            {errors.mission_test_code && <p className="text-xs text-red-500">{errors.mission_test_code}</p>}
                                        </div>

                                        <div className="space-y-2">
                                            <Label className={isDark ? "text-slate-300" : ""}>{t("planning.testLogbook.testResult")}</Label>
                                            <Select value={form.mission_test_result} onValueChange={(val) => handleFieldChange("mission_test_result", val)}>
                                                <SelectTrigger className={`h-11 ${isDark ? "bg-slate-950 border-slate-800 text-slate-100 scheme-dark" : ""}`}><SelectValue /></SelectTrigger>
                                                <SelectContent className={isDark ? "bg-slate-950 border-slate-800 text-slate-100 [&_[data-slot=select-item]]:focus:bg-slate-800 [&_[data-slot=select-item]]:focus:text-slate-50" : ""}>
                                                    <SelectItem value="success">{t("planning.testLogbook.positive")}</SelectItem>
                                                    <SelectItem value="error">{t("planning.testLogbook.negative")}</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </div>

                                        <div className="space-y-2">
                                            <Label className={isDark ? "text-slate-300" : ""}>{t("planning.testLogbook.startDate")} <span className="text-red-500">*</span></Label>
                                            <Input type="date" className={`h-11 ${errors.mission_test_date_start ? "border-red-500" : ""} ${isDark ? "bg-slate-950 border-slate-800 text-slate-100 scheme-dark" : ""}`} value={form.mission_test_date_start} onChange={(e) => handleFieldChange("mission_test_date_start", e.target.value)} />
                                            {errors.mission_test_date_start && <p className="text-xs text-red-500">{errors.mission_test_date_start}</p>}
                                        </div>

                                        <div className="space-y-2">
                                            <Label className={isDark ? "text-slate-300" : ""}>{t("planning.testLogbook.endDate")} <span className="text-red-500">*</span></Label>
                                            <Input type="date" min={form.mission_test_date_start || undefined} className={`h-11 ${errors.mission_test_date_end ? "border-red-500" : ""} ${isDark ? "bg-slate-950 border-slate-800 text-slate-100 scheme-dark" : ""}`} value={form.mission_test_date_end} onChange={(e) => handleFieldChange("mission_test_date_end", e.target.value)} />
                                            {errors.mission_test_date_end && <p className="text-xs text-red-500">{errors.mission_test_date_end}</p>}
                                        </div>

                                        <div className="space-y-2 lg:col-span-2">
                                            <Label className={isDark ? "text-slate-300" : ""}>{t("planning.testLogbook.artifact")}</Label>
                                            <Input type="file" className={`h-11 cursor-pointer pt-2 ${isDark ? "bg-slate-950 border-slate-800 text-slate-300 file:text-slate-200" : ""}`} ref={fileInputRef} />
                                        </div>
                                    </div>

                                    <div className={`mt-8 flex justify-end border-t pt-6 ${isDark ? "border-slate-800" : ""}`}>
                                        <Button onClick={handleAddTest} disabled={submitting} size="lg" className="bg-violet-600 hover:bg-violet-700 text-white px-12 transition-all">
                                            {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />} {t("planning.testLogbook.addEntry")}
                                        </Button>
                                    </div>
                                </section>
                                </FeatureGate>

                                <div className={`rounded-xl border shadow-sm overflow-hidden ${isDark ? "bg-slate-950 border-slate-800" : "bg-card"}`}>
                                    <div className={`bg-muted/30 px-6 py-4 border-b ${isDark ? "bg-[#0c0f1a] border-slate-800" : ""}`}>
                                        <h4 className={`font-semibold ${isDark ? "text-slate-300" : "text-muted-foreground"}`}>{t("planning.testLogbook.historicalLogs")}</h4>
                                    </div>
                                    <Table>
                                        <TableHeader className={isDark ? "bg-[#0c0f1a] text-slate-300" : "bg-muted/10"}>
                                            <TableRow className={isDark ? "border-slate-800 hover:bg-transparent" : ""}>
                                                <TableHead className={`w-[15%] ${isDark ? "border-slate-800 text-slate-300" : ""}`}>{t("planning.testLogbook.testCode")}</TableHead>
                                                <TableHead className={`w-[25%] ${isDark ? "border-slate-800 text-slate-300" : ""}`}>{t("planning.testLogbook.staffCol")}</TableHead>
                                                <TableHead className={`w-[30%] text-center ${isDark ? "border-slate-800 text-slate-300" : ""}`}>{t("planning.testLogbook.duration")}</TableHead>
                                                <TableHead className={`w-[15%] ${isDark ? "border-slate-800 text-slate-300" : ""}`}>{t("planning.testLogbook.result")}</TableHead>
                                                <TableHead className={`w-[15%] text-right ${isDark ? "border-slate-800 text-slate-300" : ""}`}>{t("planning.table.actions")}</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {tests.length === 0 ? (
                                                <TableRow>
                                                    <TableCell colSpan={5} className="h-32 text-center text-muted-foreground">
                                                        {t("planning.testLogbook.noTests")}
                                                    </TableCell>
                                                </TableRow>
                                            ) : (
                                                tests.map((test: MissionTestRow) => (
                                                    <TableRow key={test.test_id} className={`transition-colors ${isDark ? "border-slate-800 text-slate-200 hover:bg-slate-800/40" : "hover:bg-muted/50"}`}>
                                                        <TableCell className="font-mono font-medium text-violet-500">{test.test_code}</TableCell>
                                                        <TableCell>
                                                            <div className="flex flex-col">
                                                                <span className={`text-sm font-medium ${isDark ? "text-slate-200" : ""}`}>{test.pic_name}</span>
                                                                <span className={`text-xs italic ${isDark ? "text-slate-400" : "text-muted-foreground"}`}>{t("planning.testLogbook.obsLabel")} {test.observer_name}</span>
                                                            </div>
                                                        </TableCell>
                                                        <TableCell className={`text-center text-xs ${isDark ? "text-slate-400" : "text-slate-500"}`}>
                                                            {test.mission_test_date_start} <span className="mx-1">→</span> {test.mission_test_date_end}
                                                        </TableCell>
                                                        <TableCell>
                                                            <Badge className={test.mission_test_result === "success" ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/20" : "bg-red-500/10 text-red-500 border-red-500/20"} variant="outline">
                                                                {test.mission_test_result === "success" ? t("planning.testLogbook.positive") : t("planning.testLogbook.negative")}
                                                            </Badge>
                                                        </TableCell>
                                                        <TableCell className="text-right">
                                                            <FeatureGate feature="logbook_planned_mission" require="delete">
                                                                <Button variant="ghost" size="icon" className="text-destructive hover:bg-destructive/10" onClick={() => { setTestIdToDelete(test.test_id); setDeleteDialogOpen(true); }}>
                                                                    <Trash2 className="h-4 w-4" />
                                                                </Button>
                                                            </FeatureGate>
                                                        </TableCell>
                                                    </TableRow>
                                                ))
                                            )}
                                        </TableBody>
                                    </Table>
                                </div>

                                <div className="flex flex-col-reverse sm:flex-row sm:justify-between sm:items-center gap-3 pt-4 border-t border-dashed">
                                    <div>
                                        <FeatureGate feature="logbook_planned_mission" require="edit">
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                disabled={updatingStatus}
                                                className={`w-full sm:w-auto transition-all ${activeStatus === "N"
                                                    ? "border-emerald-600/50 text-emerald-600 hover:bg-emerald-600/10"
                                                    : "border-amber-500/50 text-amber-500 hover:bg-amber-500/10"
                                                    }`}
                                                onClick={handleToggleActive}
                                            >
                                                {updatingStatus ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : activeStatus === "N" ? <Play className="mr-2 h-4 w-4" /> : <Pause className="mr-2 h-4 w-4" />}
                                                {activeStatus === "N" ? t("planning.testLogbook.activateMission") : t("planning.testLogbook.putOnHold")}
                                            </Button>
                                        </FeatureGate>
                                    </div>

                                    <Button variant="secondary" className="w-full sm:w-auto px-8 bg-violet-600 hover:bg-violet-700 text-white" onClick={() => handleClose(false)}>
                                        {t("planning.testLogbook.finishClose")}
                                    </Button>
                                </div>
                            </div>
                        )}
                    </div>
                </DialogContent>
            </Dialog>

            <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
                <AlertDialogContent className={isDark ? "bg-slate-950 border-slate-800" : ""}>
                    <AlertDialogHeader>
                        <AlertDialogTitle className={isDark ? "text-slate-100" : ""}>{t("planning.testLogbook.confirmTitle")}</AlertDialogTitle>
                        <AlertDialogDescription className={isDark ? "text-slate-400" : ""}>
                            {t("planning.testLogbook.confirmDesc")}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel className={isDark ? "bg-[#0c0f1a] border-slate-800 text-slate-300" : ""}>{t("planning.form.no")}</AlertDialogCancel>
                        <AlertDialogAction onClick={handleDeleteTest} className="bg-red-600 hover:bg-red-700 text-white">
                            {t("planning.actions.delete")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}