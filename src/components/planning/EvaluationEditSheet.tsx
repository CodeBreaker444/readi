'use client';

import { useAuthorization } from '@/components/authorization/AuthorizationProvider';
import { zodResolver } from '@hookform/resolvers/zod';
import axios from 'axios';
import { Loader2, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
    Form,
    FormControl,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from '@/components/ui/sheet';
import { useTheme } from '@/components/useTheme';
import { Evaluation } from '@/config/types/evaluation';
import { cn } from '@/lib/utils';
import type { Resolver } from 'react-hook-form';
import z from 'zod';
import { ResultBadge, StatusBadge } from './StatusBadge';

interface EvaluationEditSheetProps {
    evaluation: Evaluation | null;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onUpdated?: (updated: Evaluation) => void;  
}
const EvaluationStatusEnum = z.enum([
  'NEW',
  'PROGRESS',
  'REVIEW',
  'SUSPENDED',
  'DONE',
]);

export const EvaluationResultEnum = z.enum([
  'PROCESSING',
  'RESULT_POSITIVE',
  'RESULT_NEGATIVE',
]);

const updateEvaluationSchema = z.object({
  evaluation_id: z.number().int().positive('Invalid evaluation ID'),
  fk_owner_id: z.number().int().positive('Invalid owner ID'),
  fk_client_id: z.number().int().positive('Invalid client ID'),
  evaluation_status: EvaluationStatusEnum,
  evaluation_result: EvaluationResultEnum,
  evaluation_request_date: z.string().min(1, 'Request date is required'),
  evaluation_year: z.number().int().min(2000).max(2100),
  evaluation_desc: z.string().max(500).default(''),
  evaluation_offer: z.string().max(100).default(''),
  evaluation_sale_manager: z.string().max(100).default(''),
  evaluation_folder: z.string().default(''),
  fk_luc_procedure_id: z.number().int().positive().optional(),
});

type UpdateEvaluationFormValues = z.infer<typeof updateEvaluationSchema>;

export function EvaluationEditSheet({
    evaluation,
    open,
    onOpenChange,
    onUpdated,
}: EvaluationEditSheetProps) {
    const { t } = useTranslation();
    const { isDark } = useTheme();
    const fieldCls = isDark ? "bg-slate-950 border-slate-600 text-slate-100 placeholder:text-slate-400 data-[placeholder]:text-slate-400 hover:bg-slate-900 [&::-webkit-calendar-picker-indicator]:invert focus-visible:border-violet-500 focus-visible:ring-violet-500/40 [&_svg]:text-slate-400" : "";
    const itemCls = isDark ? "text-slate-200 focus:bg-slate-800 focus:text-white" : "";
    const contentCls = isDark ? "bg-[#0c0f1a] border-slate-500 text-slate-100" : "";
    const labelCls = isDark ? "text-slate-200" : "";
    const { requireAuthorization } = useAuthorization();
    const [isUpdating, setIsUpdating] = useState(false);

const form = useForm<UpdateEvaluationFormValues>({
        resolver: zodResolver(updateEvaluationSchema) as unknown as Resolver<UpdateEvaluationFormValues>,
        defaultValues: {
            evaluation_id: 0,
            fk_owner_id: 0,
            fk_client_id: 0,
            evaluation_status: 'NEW',
            evaluation_result: 'PROCESSING',
            evaluation_request_date: '',
            evaluation_year: new Date().getFullYear(),
            evaluation_desc: '',
            evaluation_offer: '',
            evaluation_sale_manager: '',
            evaluation_folder: '',
            fk_luc_procedure_id: undefined,
        },
    });

    useEffect(() => {
        if (evaluation) {
            const rawStatus = evaluation.evaluation_status as string;
            const normalizedStatus: z.infer<typeof EvaluationStatusEnum> =
                rawStatus === 'IN_PROGRESS' ? 'PROGRESS' :
                rawStatus === 'COMPLETED'   ? 'DONE'     :
                EvaluationStatusEnum.safeParse(rawStatus).success
                    ? (rawStatus as z.infer<typeof EvaluationStatusEnum>)
                    : 'NEW';

            const normalizedResult: z.infer<typeof EvaluationResultEnum> =
                EvaluationResultEnum.safeParse(evaluation.evaluation_result).success
                    ? (evaluation.evaluation_result as z.infer<typeof EvaluationResultEnum>)
                    : 'PROCESSING';

            form.reset({
                evaluation_id: evaluation.evaluation_id,
                fk_owner_id: evaluation.fk_owner_id,
                fk_client_id: evaluation.fk_client_id,
                fk_luc_procedure_id: evaluation.fk_luc_procedure_id,
                evaluation_status: normalizedStatus,
                evaluation_result: normalizedResult,
                evaluation_request_date: evaluation.evaluation_request_date ?? '',
                evaluation_year: evaluation.evaluation_year ?? new Date().getFullYear(),
                evaluation_desc: evaluation.evaluation_desc ?? '',
                evaluation_offer: evaluation.evaluation_offer ?? '',
                evaluation_sale_manager: evaluation.evaluation_sale_manager ?? '',
                evaluation_folder: evaluation.evaluation_folder ?? '',
            });
        }
    }, [evaluation, form]);

   async function onSubmit(values: UpdateEvaluationFormValues) {
        const prevStatus = evaluation?.evaluation_status;
        const authRequired = (values.evaluation_status === 'DONE' || values.evaluation_status === 'REVIEW')
            && values.evaluation_status !== prevStatus;

        if (authRequired) {
            try {
                await requireAuthorization({
                    actionType: values.evaluation_status === 'DONE' ? 'evaluation_done' : 'evaluation_review',
                    entityType: 'evaluation',
                    entityId:   String(values.evaluation_id),
                    label:      `Set Evaluation ${values.evaluation_status}: EVAL_${values.evaluation_id}`,
                    details: {
                        evaluation_id: values.evaluation_id,
                        from:          prevStatus,
                        to:            values.evaluation_status,
                    },
                });
            } catch {
                return;
            }
        }

        try {
            setIsUpdating(true);
            const response = await axios.put(
                `/api/evaluation/${values.evaluation_id}`,
                values
            );

            toast.success(t('planning.evaluation.updated'));

            const updatedEvaluation: Evaluation = response.data?.data ?? (values as unknown as Evaluation);
            if (onUpdated) onUpdated(updatedEvaluation);

            onOpenChange(false);
        } catch (err) {
            const message = axios.isAxiosError(err)
                ? err.response?.data?.message
                : t('planning.evaluation.updateFailed');
            toast.error(message);
        } finally {
            setIsUpdating(false);
        }
    }

    if (!evaluation) return null;

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent className={cn("sm:max-w-xl overflow-y-auto", isDark && "bg-[#0c0f1a] border-slate-600 text-slate-100")}>
                <SheetHeader className="pb-4">
                    <SheetTitle className="flex items-center gap-2">
                        <span className="font-mono text-sm text-slate-400">
                            EVAL_{evaluation.evaluation_id}
                        </span>
                        <StatusBadge status={evaluation.evaluation_status} />
                    </SheetTitle>
                    <SheetDescription className={cn("text-sm", isDark ? "text-slate-400" : "text-slate-500")}>
                        {evaluation.client_name} · {evaluation.evaluation_year}
                    </SheetDescription>
                </SheetHeader>

                <Separator className={cn("mb-5", isDark && "bg-slate-600")} />

                <Form {...form}>
                    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
                        <div className="space-y-1.5">
                            <label className={cn("text-sm font-medium", isDark ? "text-slate-200" : "text-slate-700")}>{t('planning.form.client')}</label>
                            <div className={cn("rounded-md border px-3 py-2 text-sm", isDark ? "border-slate-600 bg-slate-950 text-slate-300" : "border-slate-200 bg-slate-50 text-slate-600")}>
                                {evaluation.client_name}
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                            <FormField
                                control={form.control}
                                name="evaluation_request_date"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel className={labelCls}>{t('planning.form.requestDate')}</FormLabel>
                                        <FormControl>
                                            <Input type="date" className={fieldCls} {...field} />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />
                            <FormField
                                control={form.control}
                                name="evaluation_year"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel className={labelCls}>{t('planning.form.year')}</FormLabel>
                                        <FormControl>
                                            <Input
                                                type="number"
                                                className={fieldCls}
                                                {...field}
                                                onChange={(e) => field.onChange(Number(e.target.value))}
                                            />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />
                        </div>

                        <FormField
                            control={form.control}
                            name="evaluation_desc"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel className={labelCls}>{t('planning.form.description')}</FormLabel>
                                    <FormControl>
                                        <Input className={fieldCls} placeholder={t('planning.form.descriptionPlaceholder')} {...field} />
                                    </FormControl>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />

                        <div className="grid grid-cols-2 gap-4">
                            <FormField
                                control={form.control}
                                name="evaluation_offer"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel className={labelCls}>{t('planning.form.offerRef')}</FormLabel>
                                        <FormControl>
                                            <Input className={fieldCls} placeholder={t('planning.form.offerRefPlaceholder')} {...field} />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />
                            <FormField
                                control={form.control}
                                name="evaluation_sale_manager"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel className={labelCls}>{t('planning.form.salesManager')}</FormLabel>
                                        <FormControl>
                                            <Input className={fieldCls} placeholder={t('planning.form.namePlaceholder')} {...field} />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />
                        </div>

                        <Separator className={isDark ? "bg-slate-600" : ""} />

                        <div className="grid grid-cols-2 gap-4">
                            <FormField
                                control={form.control}
                                name="evaluation_status"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel className={labelCls}>{t('planning.form.status')}</FormLabel>
                                        <Select onValueChange={field.onChange} value={field.value}>
                                            <FormControl>
                                                <SelectTrigger className={fieldCls}>
                                                    <SelectValue />
                                                </SelectTrigger>
                                            </FormControl>
                                            <SelectContent className={contentCls}>
                                                <SelectItem value="NEW" className={itemCls}>{t('planning.status.newTask')}</SelectItem>
                                                <SelectItem value="PROGRESS" className={itemCls}>{t('planning.status.inProgress')}</SelectItem>
                                                <SelectItem value="REVIEW" className={itemCls}>{t('planning.status.feedbackRequest')}</SelectItem>
                                                <SelectItem value="SUSPENDED" className={itemCls}>{t('planning.status.suspended')}</SelectItem>
                                                <SelectItem value="DONE" className={itemCls}>{t('planning.status.done')}</SelectItem>
                                            </SelectContent>
                                        </Select>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />

                            <FormField
                                control={form.control}
                                name="evaluation_result"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel className={labelCls}>{t('planning.form.result')}</FormLabel>
                                        <Select onValueChange={field.onChange} value={field.value}>
                                            <FormControl>
                                                <SelectTrigger className={fieldCls}>
                                                    <SelectValue />
                                                </SelectTrigger>
                                            </FormControl>
                                            <SelectContent className={contentCls}>
                                                <SelectItem value="PROCESSING" className={itemCls}>{t('planning.status.processing')}</SelectItem>
                                                <SelectItem value="RESULT_POSITIVE" className={itemCls}>{t('planning.status.completedPositive')}</SelectItem>
                                                <SelectItem value="RESULT_NEGATIVE" className={itemCls}>{t('planning.status.completedRefused')}</SelectItem>
                                            </SelectContent>
                                        </Select>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />
                        </div>

                        <div className="flex items-center justify-between pt-4">
                            <div className="flex flex-col gap-1">
                                <span className={cn("text-[10px] uppercase font-semibold", isDark ? "text-slate-400" : "text-slate-400")}>
                                    {t('planning.form.lastUpdate')} {evaluation.last_update ?? '—'}
                                </span>
                                <ResultBadge result={form.watch("evaluation_result")} />
                            </div>
                            <Button type="submit" disabled={isUpdating} className="gap-2 min-w-[120px]">
                                {isUpdating ? (
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                    <Save className="w-4 h-4" />
                                )}
                                {t('planning.actions.saveChanges')}
                            </Button>
                        </div>
                    </form>
                </Form>
            </SheetContent>
        </Sheet>
    );
}