'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Evaluation, EvaluationResult, EvaluationStatus } from '@/config/types/evaluation';
import { useTheme } from '@/components/useTheme';
import { cn } from '@/lib/utils';
import axios from 'axios';
import { Loader2, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

interface Props {
  evaluation: Evaluation | null;
  onUpdated?: (ev: Evaluation) => void;
}

type FieldErrors = Record<string, string>;

function toDateOnly(value?: string | null): string {
  if (!value) return '';
  return value.slice(0, 10);
}

const VALID_STATUSES: EvaluationStatus[] = ['NEW', 'PROGRESS', 'REVIEW', 'SUSPENDED', 'DONE'];
const VALID_RESULTS: EvaluationResult[] = ['PROCESSING', 'RESULT_POSITIVE', 'RESULT_NEGATIVE'];

function normalizeStatus(raw?: string | null): EvaluationStatus {
  if (raw === 'IN_PROGRESS') return 'PROGRESS';
  if (raw === 'COMPLETED') return 'DONE';
  return VALID_STATUSES.includes(raw as EvaluationStatus) ? (raw as EvaluationStatus) : 'NEW';
}

function normalizeResult(raw?: string | null): EvaluationResult {
  return VALID_RESULTS.includes(raw as EvaluationResult) ? (raw as EvaluationResult) : 'PROCESSING';
}

export function EditEvaluationForm({ evaluation, onUpdated }: Props) {
  const { t } = useTranslation();
  const { isDark } = useTheme();
  const labelCls = cn('text-xs font-medium', isDark ? 'text-slate-300' : 'text-slate-500');
  const fieldCls = isDark ? 'bg-slate-950 border-slate-600 text-slate-100 placeholder:text-slate-400 [&::-webkit-calendar-picker-indicator]:invert focus-visible:border-violet-500 focus-visible:ring-violet-500/40' : '';
  const selectContentCls = isDark ? 'bg-[#0c0f1a] border-slate-500 text-slate-100' : '';
  const itemCls = isDark ? 'text-slate-200 focus:bg-slate-800 focus:text-white' : '';
  const [form, setForm] = useState({
    evaluation_request_date: '',
    evaluation_year: '',
    evaluation_desc: '',
    evaluation_offer: '',
    evaluation_sale_manager: '',
    evaluation_status: 'NEW' as EvaluationStatus,
    evaluation_result: 'PROCESSING' as EvaluationResult,
  });
  const [isSaving, setIsSaving] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});

  useEffect(() => {
    if (!evaluation) return;
    setErrors({});
    setForm({
      evaluation_request_date: toDateOnly(evaluation.evaluation_request_date),
      evaluation_year: String(evaluation.evaluation_year ?? ''),
      evaluation_desc: evaluation.evaluation_desc ?? '',
      evaluation_offer: evaluation.evaluation_offer ?? '',
      evaluation_sale_manager: evaluation.evaluation_sale_manager ?? '',
      evaluation_status: normalizeStatus(evaluation.evaluation_status),
      evaluation_result: normalizeResult(evaluation.evaluation_result),
    });
  }, [evaluation]);

  function handleChange(field: string, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const { [field]: _removed, ...rest } = prev;
      return rest;
    });
  }

  function validate(): FieldErrors {
    const next: FieldErrors = {};
    const year = form.evaluation_year.trim();

    if (!form.evaluation_request_date) {
      next.evaluation_request_date = t('planning.evaluation.validation.requestDateRequired');
    }
    if (!year) {
      next.evaluation_year = t('planning.evaluation.validation.yearRequired');
    } else if (!/^\d{4}$/.test(year) || Number(year) < 2000 || Number(year) > 2100) {
      next.evaluation_year = t('planning.evaluation.validation.yearInvalid');
    }
    if (form.evaluation_desc.length > 500) {
      next.evaluation_desc = t('planning.evaluation.validation.descTooLong');
    }
    if (form.evaluation_offer.length > 255) {
      next.evaluation_offer = t('planning.evaluation.validation.offerTooLong');
    }
    if (form.evaluation_sale_manager.length > 255) {
      next.evaluation_sale_manager = t('planning.evaluation.validation.salesManagerTooLong');
    }
    return next;
  }

  function isDirty(): boolean {
    if (!evaluation) return false;
    return (
      form.evaluation_request_date !== toDateOnly(evaluation.evaluation_request_date) ||
      form.evaluation_year.trim() !== String(evaluation.evaluation_year ?? '') ||
      form.evaluation_desc !== (evaluation.evaluation_desc ?? '') ||
      form.evaluation_offer !== (evaluation.evaluation_offer ?? '') ||
      form.evaluation_sale_manager !== (evaluation.evaluation_sale_manager ?? '') ||
      form.evaluation_status !== normalizeStatus(evaluation.evaluation_status) ||
      form.evaluation_result !== normalizeResult(evaluation.evaluation_result)
    );
  }

  function errorText(field: string) {
    return errors[field] ? <p className="text-xs text-red-500">{errors[field]}</p> : null;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!evaluation) return;

    const validationErrors = validate();
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      toast.error(t('planning.evaluation.validationFailed'));
      return;
    }
    if (!isDirty()) {
      toast.info(t('planning.evaluation.noChanges'));
      return;
    }

    try {
      setIsSaving(true);
      const response = await axios.put(`/api/evaluation/${evaluation.evaluation_id}`, {
        evaluation_id: evaluation.evaluation_id,
        fk_owner_id: evaluation.fk_owner_id,
        fk_client_id: evaluation.fk_client_id,
        evaluation_folder: evaluation.evaluation_folder,
        ...form,
        evaluation_year: Number(form.evaluation_year),
      });
      toast.success(t('planning.evaluation.updated'));
      const updated: Evaluation = response.data?.data ?? {
        ...evaluation,
        ...form,
        evaluation_year: Number(form.evaluation_year),
      };
      onUpdated?.(updated);
    } catch (err) {
      const data = axios.isAxiosError(err) ? err.response?.data : undefined;
      const serverFieldErrors: Record<string, string[] | undefined> | undefined = data?.errors;
      if (serverFieldErrors) {
        const mapped: FieldErrors = {};
        for (const [field, msgs] of Object.entries(serverFieldErrors)) {
          if (msgs?.length) mapped[field] = msgs[0];
        }
        setErrors(mapped);
      }
      toast.error(data?.message ?? data?.error ?? t('planning.evaluation.updateFailed'));
    } finally {
      setIsSaving(false);
    }
  }

  if (!evaluation) return null;

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="space-y-1.5 sm:col-span-2">
          <Label className={labelCls}>{t('planning.form.client')}</Label>
          <Input
            value={evaluation.client_name ?? ''}
            disabled
            className={cn('h-8 text-sm', isDark ? 'bg-[#0c0f1a] border-slate-800 text-slate-400 disabled:opacity-100' : 'bg-slate-50')}
          />
        </div>
        <div className="space-y-1.5">
          <Label className={labelCls}>{t('planning.form.requestDate')}</Label>
          <Input
            type="date"
            value={form.evaluation_request_date}
            onChange={(e) => handleChange('evaluation_request_date', e.target.value)}
            aria-invalid={!!errors.evaluation_request_date}
            className={cn('h-8 text-sm', fieldCls, errors.evaluation_request_date && 'border-red-500')}
          />
          {errorText('evaluation_request_date')}
        </div>
        <div className="space-y-1.5">
          <Label className={labelCls}>{t('planning.form.yearReference')}</Label>
          <Input
            value={form.evaluation_year}
            onChange={(e) => handleChange('evaluation_year', e.target.value)}
            inputMode="numeric"
            maxLength={4}
            aria-invalid={!!errors.evaluation_year}
            className={cn('h-8 text-sm', fieldCls, errors.evaluation_year && 'border-red-500')}
          />
          {errorText('evaluation_year')}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="space-y-1.5">
          <Label className={labelCls}>{t('planning.form.description')}</Label>
          <Input
            value={form.evaluation_desc}
            onChange={(e) => handleChange('evaluation_desc', e.target.value)}
            aria-invalid={!!errors.evaluation_desc}
            className={cn('h-8 text-sm', fieldCls, errors.evaluation_desc && 'border-red-500')}
          />
          {errorText('evaluation_desc')}
        </div>
        <div className="space-y-1.5">
          <Label className={labelCls}>{t('planning.form.offerRef')}</Label>
          <Input
            value={form.evaluation_offer}
            onChange={(e) => handleChange('evaluation_offer', e.target.value)}
            aria-invalid={!!errors.evaluation_offer}
            className={cn('h-8 text-sm', fieldCls, errors.evaluation_offer && 'border-red-500')}
          />
          {errorText('evaluation_offer')}
        </div>
        <div className="space-y-1.5">
          <Label className={labelCls}>{t('planning.form.salesManager')}</Label>
          <Input
            value={form.evaluation_sale_manager}
            onChange={(e) => handleChange('evaluation_sale_manager', e.target.value)}
            aria-invalid={!!errors.evaluation_sale_manager}
            className={cn('h-8 text-sm', fieldCls, errors.evaluation_sale_manager && 'border-red-500')}
          />
          {errorText('evaluation_sale_manager')}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <Label className={labelCls}>{t('planning.form.status')}</Label>
          <Select
            value={form.evaluation_status}
            onValueChange={(v) => handleChange('evaluation_status', v)}
          >
            <SelectTrigger className={cn('h-8 text-sm', fieldCls, isDark && 'hover:bg-slate-800 [&_svg]:text-slate-400')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className={selectContentCls}>
              <SelectItem value="NEW" className={itemCls}>{t('planning.status.newTask')}</SelectItem>
              <SelectItem value="PROGRESS" className={itemCls}>{t('planning.status.inProgress')}</SelectItem>
              <SelectItem value="REVIEW" className={itemCls}>{t('planning.status.feedbackRequest')}</SelectItem>
              <SelectItem value="SUSPENDED" className={itemCls}>{t('planning.status.suspended')}</SelectItem>
              <SelectItem value="DONE" className={itemCls}>{t('planning.status.done')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label className={labelCls}>{t('planning.form.result')}</Label>
          <Select
            value={form.evaluation_result}
            onValueChange={(v) => handleChange('evaluation_result', v)}
          >
            <SelectTrigger className={cn('h-8 text-sm', fieldCls, isDark && 'hover:bg-slate-800 [&_svg]:text-slate-400')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className={selectContentCls}>
              <SelectItem value="PROCESSING" className={itemCls}>{t('planning.status.processing')}</SelectItem>
              <SelectItem value="RESULT_POSITIVE" className={itemCls}>{t('planning.status.completedPositive')}</SelectItem>
              <SelectItem value="RESULT_NEGATIVE" className={itemCls}>{t('planning.status.completedRefused')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="flex justify-end pt-2">
        <Button type="submit" size="sm" disabled={isSaving} className="gap-1.5 bg-violet-600 hover:bg-violet-700 text-white">
          {isSaving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          {t('planning.actions.update')}
        </Button>
      </div>
    </form>
  );
}