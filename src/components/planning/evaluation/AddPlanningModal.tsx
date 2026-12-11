'use client';

import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuthorization } from '@/components/authorization/AuthorizationProvider';
import { useTheme } from '@/components/useTheme';
import { cn } from '@/lib/utils';
import axios from 'axios';
import { CalendarDays, ClipboardPlus, FileText, Loader2, User } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

interface LucProcedure {
    luc_procedure_id: number;
    luc_procedure_code: string;
    luc_procedure_desc?: string;
}

interface PilotUser {
    user_id: number;
    fullname: string;
    user_profile_code?: string;
    userActive?: string;
}

interface AddPlanningModalProps {
    open: boolean;
    evaluationId: number;
    clientId: number;
    onClose: () => void;
    onCreated?: (planningId: number) => void;
}


export function AddPlanningModal({
    open,
    evaluationId,
    clientId,
    onClose,
    onCreated,
}: AddPlanningModalProps) {
    const { t } = useTranslation();
    const { isDark } = useTheme();
    const fieldCls = isDark ? 'bg-slate-950 border-slate-600 text-slate-100 placeholder:text-slate-400 [&::-webkit-calendar-picker-indicator]:invert focus-visible:border-violet-500 focus-visible:ring-violet-500/40' : '';
    const triggerCls = cn(fieldCls, isDark && 'hover:bg-slate-900 data-[placeholder]:text-slate-400 [&_svg]:text-slate-400');
    const contentCls = isDark ? 'bg-[#0c0f1a] border-slate-500 text-slate-100' : '';
    const itemCls = isDark ? 'text-slate-200 focus:bg-slate-800 focus:text-white' : '';
    const labelCls = cn('text-xs font-medium flex items-center gap-1', isDark ? 'text-slate-200' : '');
    const { requireAuthorization } = useAuthorization();
    const currentYear = new Date().getFullYear();

    const [lucProcedureId, setLucProcedureId] = useState('');
    const [pilotId, setPilotId] = useState('');
    const [planningStatus] = useState('NEW');
    const [requestDate, setRequestDate] = useState(() =>
        new Date().toISOString().split('T')[0]
    );
    const [planningYear, setPlanningYear] = useState(String(currentYear));
    const [planningDesc, setPlanningDesc] = useState('');
    const [planningType, setPlanningType] = useState('');

    const [procedures, setProcedures] = useState<LucProcedure[]>([]);
    const [pilots, setPilots] = useState<PilotUser[]>([]);
    const [loadingDropdowns, setLoadingDropdowns] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [evaluationYear, setEvaluationYear] = useState<number | null>(null);

    useEffect(() => {
        if (!open) return;
        async function loadDropdowns() {
            try {
                setLoadingDropdowns(true);
                const [procRes, pilotRes, evalRes] = await Promise.all([
                    axios.get("/api/evaluation/luc-procedures?sector=PLANNING"),
                    axios.get('/api/evaluation/planning/pilot'),
                    axios.get(`/api/evaluation/${evaluationId}`),
                ]);

                setProcedures(procRes.data.data ?? []);
                setPilots(pilotRes.data.data ?? []);
                
                // Set planning year from evaluation year reference
                if (evalRes.data?.data?.evaluation_year) {
                    setEvaluationYear(evalRes.data.data.evaluation_year);
                    setPlanningYear(String(evalRes.data.data.evaluation_year));
                }
            } catch {
                toast.error(t('planning.toast.loadFormError'));
            } finally {
                setLoadingDropdowns(false);
            }
        }
        loadDropdowns();
    }, [open, evaluationId]);

    function handleClose() {
        setLucProcedureId('');
        setPilotId('');
        setRequestDate(new Date().toISOString().split('T')[0]);
        setPlanningYear(String(currentYear));
        setPlanningDesc('');
        setPlanningType('');
        setEvaluationYear(null);
        onClose();
    }

    function validate(): string | null {
        if (!lucProcedureId || lucProcedureId === '0')
            return t('planning.validation.selectLucProcedure');
        if (!pilotId || pilotId === '0')
            return t('planning.validation.selectPic');
        if (!planningDesc.trim()) return t('planning.validation.descriptionRequired');
        if (!requestDate) return t('planning.validation.requestDateRequired');
        return null;
    }

    async function handleSubmit() {
        const error = validate();
        if (error) {
            toast.error(error);
            return;
        }

        try {
            await requireAuthorization({
                actionType: 'planning_create',
                entityType: 'evaluation',
                entityId:   String(evaluationId),
                label:      `Create Planning from Evaluation #${evaluationId}`,
                details: {
                    evaluation_id: evaluationId,
                    client_id:     clientId,
                    planning_type: planningType || 'standard',
                },
            });
        } catch {
            return;
        }

        const payload = {
            fk_evaluation_id: evaluationId,
            fk_client_id: clientId,
            fk_luc_procedure_id: Number(lucProcedureId),
            assigned_to_user_id: Number(pilotId),
            planning_desc: planningDesc.trim(),
            planning_status: planningStatus,
            planning_request_date: requestDate,
            planning_year: planningYear, // Send as string, backend will handle validation
            planning_type: planningType.trim(),
            planning_result: 'PROGRESS',
        };

        try {
            setSubmitting(true);
            const res = await axios.post('/api/evaluation/planning', payload);
            if (res.data.code === 1) {
                toast.success(t('planning.toast.createPlanningSuccess'));
                onCreated?.(res.data.data.planning_id);
                handleClose();
            } else {
                toast.error(res.data.message ?? t('planning.toast.createPlanningFailed'));
            }
        } catch (err: any) {
            const msg =
                err?.response?.data?.message ?? t('planning.toast.createPlanningFailed');
            toast.error(msg);
        } finally {
            setSubmitting(false);
        }
    }

    const yearOptions = [
        currentYear - 1,
        currentYear,
        currentYear + 1,
        currentYear + 2,
    ];

    return (
        <Dialog open={open} onOpenChange={(v) => !v && handleClose()}>
            <DialogContent className={cn("!max-w-[1100px] w-[95vw] sm:w-[92vw] max-h-[95vh] sm:max-h-[90vh] flex flex-col overflow-hidden p-0 gap-0", isDark && "bg-[#0c0f1a] border-slate-600 text-slate-100")}>
                <DialogHeader className="px-4 sm:px-6 pt-5 sm:pt-6 pb-4 shrink-0">
                    <div className="flex items-center gap-2">
                        <div className={cn("flex items-center justify-center w-8 h-8 rounded-lg shrink-0", isDark ? "bg-violet-500/20" : "bg-violet-100")}>
                            <ClipboardPlus className={cn("w-4 h-4", isDark ? "text-violet-300" : "text-violet-600")} />
                        </div>
                        <div>
                            <DialogTitle className={cn("text-base font-semibold", isDark && "text-slate-100")}>
                                {t('planning.modal.addPlanningTitle')}
                            </DialogTitle>
                            <DialogDescription className={cn("text-xs mt-0.5", isDark && "text-slate-400")}>
                                {t('planning.modal.addPlanningSubtitle')}
                            </DialogDescription>
                        </div>
                    </div>
                </DialogHeader>

                <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4">
                {loadingDropdowns ? (
                    <div className="space-y-5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-2">
                                <Skeleton className={cn("h-3 w-20", isDark && "bg-slate-800")} />
                                <Skeleton className={cn("h-9 w-full", isDark && "bg-slate-800")} />
                            </div>
                            <div className="space-y-2">
                                <Skeleton className={cn("h-3 w-28", isDark && "bg-slate-800")} />
                                <Skeleton className={cn("h-9 w-full", isDark && "bg-slate-800")} />
                            </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                            {Array.from({ length: 4 }).map((_, i) => (
                                <div key={i} className="space-y-2">
                                    <Skeleton className={cn("h-3 w-12", isDark && "bg-slate-800")} />
                                    <Skeleton className={cn("h-9 w-full", isDark && "bg-slate-800")} />
                                </div>
                            ))}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-2">
                                <Skeleton className={cn("h-3 w-16", isDark && "bg-slate-800")} />
                                <Skeleton className={cn("h-9 w-full", isDark && "bg-slate-800")} />
                            </div>
                            <div className="space-y-2">
                                <Skeleton className={cn("h-3 w-10", isDark && "bg-slate-800")} />
                                <Skeleton className={cn("h-9 w-full", isDark && "bg-slate-800")} />
                            </div>
                        </div>

                        <Skeleton className={cn("h-10 w-full rounded-lg", isDark && "bg-slate-800")} />
                    </div>
                ) : (
                    <div className="space-y-5 py-2">

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-1.5">
                                <Label htmlFor="luc_procedure" className={labelCls}>
                                    <FileText className="w-3 h-3 text-slate-400" />
                                    {t('planning.form.lucProcedure')}
                                    <span className="text-red-500 ml-0.5">*</span>
                                </Label>
                                <Select value={lucProcedureId} onValueChange={setLucProcedureId}>
                                    <SelectTrigger id="luc_procedure" className={cn("h-9 text-sm", triggerCls)}>
                                        <SelectValue placeholder={t('planning.form.selectLucProcedure')} />
                                    </SelectTrigger>
                                    <SelectContent className={contentCls}>
                                        {procedures.length === 0 ? (
                                            <SelectItem value="__empty" disabled className={itemCls}>
                                                {t('planning.form.noProc')}
                                            </SelectItem>
                                        ) : (
                                            procedures.map((p) => (
                                                <SelectItem
                                                    className={itemCls}
                                                    key={p.luc_procedure_id}
                                                    value={String(p.luc_procedure_id)}
                                                >
                                                    {p.luc_procedure_code}
                                                    {p.luc_procedure_desc ? ` — ${p.luc_procedure_desc}` : ''}
                                                </SelectItem>
                                            ))
                                        )}
                                    </SelectContent>
                                </Select>
                            </div>

                            <div className="space-y-1.5">
                                <Label htmlFor="pilot" className={labelCls}>
                                    <User className="w-3 h-3 text-slate-400" />
                                    {t('planning.form.pic')}
                                    <span className="text-red-500 ml-0.5">*</span>
                                </Label>
                                <Select value={pilotId} onValueChange={setPilotId}>
                                    <SelectTrigger id="pilot" className={cn("h-9 text-sm", triggerCls)}>
                                        <SelectValue placeholder={t('planning.form.selectPic')} />
                                    </SelectTrigger>
                                    <SelectContent className={contentCls}>
                                        {pilots.length === 0 ? (
                                            <SelectItem value="__empty" disabled className={itemCls}>
                                                {t('planning.form.noPilots')}
                                            </SelectItem>
                                        ) : (
                                            pilots.map((p) => {
                                                const isInactive = p.userActive !== undefined && p.userActive !== 'Y';
                                                return (
                                                    <SelectItem
                                                        className={itemCls}
                                                        key={p.user_id}
                                                        value={String(p.user_id)}
                                                        disabled={isInactive}
                                                    >
                                                        {p.fullname}
                                                        {p.user_profile_code
                                                            ? ` [${p.user_profile_code}]`
                                                            : ''}
                                                        {isInactive && (
                                                            <span className="text-red-500 ml-1">
                                                                ({t('common.inactive')})
                                                            </span>
                                                        )}
                                                    </SelectItem>
                                                );
                                            })
                                        )}
                                    </SelectContent>
                                </Select>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                            <div className="space-y-1.5">
                                <Label className={labelCls}>{t('planning.form.status')}</Label>
                                <Input
                                    className={cn("h-9 text-sm", isDark ? "bg-slate-950 border-slate-800 text-slate-400 disabled:opacity-100" : "bg-slate-50")}
                                    value={t('planning.status.newTask')}
                                    readOnly
                                    disabled
                                />
                            </div>

                            <div className="space-y-1.5">
                                <Label htmlFor="req_date" className={labelCls}>
                                    <CalendarDays className="w-3 h-3 text-slate-400" />
                                    {t('planning.form.requestDate')}
                                    <span className="text-red-500 ml-0.5">*</span>
                                </Label>
                                <Input
                                    id="req_date"
                                    type="date"
                                    className={cn("h-9 text-sm", fieldCls)}
                                    value={requestDate}
                                    onChange={(e) => setRequestDate(e.target.value)}
                                />
                            </div>

                            <div className="space-y-1.5">
                                <Label htmlFor="year" className={labelCls}>
                                    {t('planning.form.yearReference')}
                                </Label>
                                <Select value={planningYear} onValueChange={setPlanningYear}>
                                    <SelectTrigger id="year" className={cn("h-9 text-sm", triggerCls)}>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent className={contentCls}>
                                        {yearOptions.map((y) => (
                                            <SelectItem key={y} value={String(y)} className={itemCls}>
                                                {y}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-1.5 col-span-1">
                                <Label htmlFor="desc" className={labelCls}>
                                    {t('planning.form.description')}
                                    <span className="text-red-500 ml-0.5">*</span>
                                </Label>
                                <Input
                                    id="desc"
                                    className={cn("h-9 text-sm", fieldCls)}
                                    placeholder={t('planning.form.planningDescription')}
                                    value={planningDesc}
                                    onChange={(e) => setPlanningDesc(e.target.value)}
                                    maxLength={500}
                                />
                            </div>

                            <div className="space-y-1.5">
                                <Label htmlFor="type" className={labelCls}>
                                    {t('planning.form.type')}
                                </Label>
                                <Input
                                    id="type"
                                    className={cn("h-9 text-sm", fieldCls)}
                                    placeholder={t('planning.form.typePlaceholder')}
                                    value={planningType}
                                    onChange={(e) => setPlanningType(e.target.value)}
                                    maxLength={100}
                                />
                            </div>
                        </div>

                        <div className={cn("rounded-lg border px-3 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5", isDark ? "bg-slate-950 border-slate-600" : "bg-slate-50 border-slate-200")}>
                            <div className={cn("text-xs", isDark ? "text-slate-400" : "text-slate-500")}>
                                <span className={cn("font-medium", isDark ? "text-slate-200" : "text-slate-700")}>{t('planning.evaluation.detailTitle')}:</span>{' '}
                                <span className={cn("font-mono", isDark ? "text-violet-300" : "text-violet-600")}>EVAL_{evaluationId}</span>
                            </div>
                            <div className={cn("hidden sm:block h-3 w-px", isDark ? "bg-slate-600" : "bg-slate-300")} />
                            <div className={cn("text-xs", isDark ? "text-slate-400" : "text-slate-500")}>
                                <span className={cn("font-medium", isDark ? "text-slate-200" : "text-slate-700")}>{t('planning.form.clientId')}:</span>{' '}
                                <span className={cn("font-mono", isDark && "text-slate-200")}>{clientId}</span>
                            </div>
                            <div className={cn("hidden sm:block h-3 w-px", isDark ? "bg-slate-600" : "bg-slate-300")} />
                            <div className={cn("text-xs", isDark ? "text-slate-400" : "text-slate-500")}>
                                <span className={cn("font-medium", isDark ? "text-slate-200" : "text-slate-700")}>{t('planning.form.result')}:</span>{' '}
                                <span className={cn("font-mono", isDark ? "text-emerald-300" : "text-emerald-600")}>PROGRESS</span>
                            </div>
                        </div>
                    </div>
                )}
                </div>

                <DialogFooter className={cn("shrink-0 px-4 sm:px-6 py-4 border-t gap-2 flex-col-reverse sm:flex-row", isDark && "border-slate-600")}>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={handleClose}
                        disabled={submitting}
                        className={cn("w-full sm:w-auto", isDark && "bg-slate-800 border-slate-500 text-slate-100 hover:bg-slate-600 hover:text-white")}
                    >
                        {t('common.cancel')}
                    </Button>
                    <Button
                        size="sm"
                        className="bg-violet-600 hover:bg-violet-700 text-white gap-1.5 w-full sm:w-auto"
                        onClick={handleSubmit}
                        disabled={submitting || loadingDropdowns}
                    >
                        {submitting ? (
                            <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                {t('planning.actions.creating')}
                            </>
                        ) : (
                            <>
                                <ClipboardPlus className="h-3.5 w-3.5" />
                                {t('planning.actions.addNewPlanning')}
                            </>
                        )}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}