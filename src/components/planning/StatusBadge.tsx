'use client';

import { Badge } from '@/components/ui/badge';
import { EvaluationResult, EvaluationStatus } from '@/config/types/evaluation';
import { cn } from '@/lib/utils';
import { useTranslation } from 'react-i18next';

const STATUS_CLASS: Record<EvaluationStatus, string> = {
  NEW:       'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30',
  PROGRESS:  'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
  REVIEW:    'bg-violet-100 text-violet-800 border-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-500/30',
  SUSPENDED: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  DONE:      'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
};

const RESULT_CLASS: Record<EvaluationResult, string> = {
  PROCESSING:      'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30',
  RESULT_POSITIVE: 'bg-green-100 text-green-800 border-green-200 dark:bg-green-500/15 dark:text-green-300 dark:border-green-500/30',
  RESULT_NEGATIVE: 'bg-red-100 text-red-800 border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30',
};

export function StatusBadge({
  status,
  className,
}: {
  status: EvaluationStatus;
  className?: string;
}) {
  const { t } = useTranslation();
  const labelMap: Record<EvaluationStatus, string> = {
    NEW:       t('planning.status.newTask'),
    PROGRESS:  t('planning.status.inProgress'),
    REVIEW:    t('planning.status.feedback'),
    SUSPENDED: t('planning.status.suspended'),
    DONE:      t('planning.status.done'),
  };
  const label = labelMap[status] ?? status;
  const cls = STATUS_CLASS[status] ?? '';
  return (
    <Badge
      variant="outline"
      className={cn('text-xs font-medium px-2 py-0.5', cls, className)}
    >
      {label}
    </Badge>
  );
}

export function ResultBadge({
  result,
  className,
}: {
  result: EvaluationResult;
  className?: string;
}) {
  const { t } = useTranslation();
  const labelMap: Record<EvaluationResult, string> = {
    PROCESSING:      t('planning.status.processing'),
    RESULT_POSITIVE: t('planning.status.positive'),
    RESULT_NEGATIVE: t('planning.status.refused'),
  };
  const label = labelMap[result] ?? result;
  const cls = RESULT_CLASS[result] ?? '';
  return (
    <Badge
      variant="outline"
      className={cn('text-xs font-medium px-2 py-0.5', cls, className)}
    >
      {label}
    </Badge>
  );
}

type BadgeCfg = { labelKey?: string; dot: string; bg: string; text: string };

// Planning badges — same palette as the evaluation table (EvaluationColumn.tsx)
const STATUS_LIGHT: Record<string, BadgeCfg> = {
  NEW:          { labelKey: "planning.status.newTask",    dot: "bg-sky-400",     bg: "bg-sky-50 border-sky-200",         text: "text-sky-700"     },
  DRAFT:        {                                         dot: "bg-sky-400",     bg: "bg-sky-50 border-sky-200",         text: "text-sky-700"     },
  PROGRESS:     { labelKey: "planning.status.inProgress", dot: "bg-amber-400",   bg: "bg-amber-50 border-amber-200",     text: "text-amber-700"   },
  PROCESSING:   { labelKey: "planning.status.processing", dot: "bg-amber-400",   bg: "bg-amber-50 border-amber-200",     text: "text-amber-700"   },
  TESTING:      {                                         dot: "bg-blue-400",    bg: "bg-blue-50 border-blue-200",       text: "text-blue-700"    },
  REVIEW:       { labelKey: "planning.status.feedback",   dot: "bg-violet-400",  bg: "bg-violet-50 border-violet-200",   text: "text-violet-700"  },
  REQ_FEEDBACK: { labelKey: "planning.status.feedback",   dot: "bg-violet-400",  bg: "bg-violet-50 border-violet-200",   text: "text-violet-700"  },
  DONE:         { labelKey: "planning.status.done",       dot: "bg-emerald-400", bg: "bg-emerald-50 border-emerald-200", text: "text-emerald-700" },
  SUSPENDED:    { labelKey: "planning.status.suspended",  dot: "bg-orange-400",  bg: "bg-orange-50 border-orange-200",   text: "text-orange-700"  },
};

const STATUS_DARK: Record<string, BadgeCfg> = {
  NEW:          { labelKey: "planning.status.newTask",    dot: "bg-sky-400",     bg: "bg-sky-500/15 border-sky-500/30",         text: "text-sky-400"     },
  DRAFT:        {                                         dot: "bg-sky-400",     bg: "bg-sky-500/15 border-sky-500/30",         text: "text-sky-400"     },
  PROGRESS:     { labelKey: "planning.status.inProgress", dot: "bg-amber-400",   bg: "bg-amber-500/15 border-amber-500/30",     text: "text-amber-400"   },
  PROCESSING:   { labelKey: "planning.status.processing", dot: "bg-amber-400",   bg: "bg-amber-500/15 border-amber-500/30",     text: "text-amber-400"   },
  TESTING:      {                                         dot: "bg-blue-400",    bg: "bg-blue-500/15 border-blue-500/30",       text: "text-blue-400"    },
  REVIEW:       { labelKey: "planning.status.feedback",   dot: "bg-violet-400",  bg: "bg-violet-500/15 border-violet-500/30",   text: "text-violet-400"  },
  REQ_FEEDBACK: { labelKey: "planning.status.feedback",   dot: "bg-violet-400",  bg: "bg-violet-500/15 border-violet-500/30",   text: "text-violet-400"  },
  DONE:         { labelKey: "planning.status.done",       dot: "bg-emerald-400", bg: "bg-emerald-500/15 border-emerald-500/30", text: "text-emerald-400" },
  SUSPENDED:    { labelKey: "planning.status.suspended",  dot: "bg-orange-400",  bg: "bg-orange-500/15 border-orange-500/30",   text: "text-orange-400"  },
};

type ResultCfg = Omit<BadgeCfg, "dot">;

const RESULT_LIGHT: Record<string, ResultCfg> = {
  PROGRESS:        { labelKey: "planning.status.inProgress", bg: "bg-slate-100",   text: "text-slate-500" },
  PROCESSING:      { labelKey: "planning.status.processing", bg: "bg-slate-100",   text: "text-slate-500" },
  RESULT_POSITIVE: { labelKey: "planning.status.positive",   bg: "bg-emerald-500", text: "text-white"     },
  POSITIVE_RESULT: { labelKey: "planning.status.positive",   bg: "bg-emerald-500", text: "text-white"     },
  RESULT_NEGATIVE: { labelKey: "planning.status.refused",    bg: "bg-red-500",     text: "text-white"     },
  NEGATIVE_RESULT: { labelKey: "planning.status.refused",    bg: "bg-red-500",     text: "text-white"     },
};

const RESULT_DARK: Record<string, ResultCfg> = {
  ...RESULT_LIGHT,
  PROGRESS:   { labelKey: "planning.status.inProgress", bg: "bg-slate-700", text: "text-slate-400" },
  PROCESSING: { labelKey: "planning.status.processing", bg: "bg-slate-700", text: "text-slate-400" },
};

const humanize = (v: string) => (v ? v.replace(/_/g, " ") : "—");

export function PlanStatusBadge({ status, isDark }: { status: string; isDark: boolean }) {
  const { t } = useTranslation();
  const cfg: BadgeCfg = (isDark ? STATUS_DARK : STATUS_LIGHT)[status]
    ?? (isDark
      ? { dot: "bg-slate-500", bg: "bg-slate-700/40 border-slate-600", text: "text-slate-400" }
      : { dot: "bg-slate-300", bg: "bg-slate-50 border-slate-200",     text: "text-slate-500" });
  return (
    <span className={cn("inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-medium rounded-full border", cfg.bg, cfg.text)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", cfg.dot)} />
      {cfg.labelKey ? t(cfg.labelKey) : humanize(status)}
    </span>
  );
}

export function PlanResultBadge({ result, isDark }: { result: string; isDark: boolean }) {
  const { t } = useTranslation();
  const cfg: ResultCfg = (isDark ? RESULT_DARK : RESULT_LIGHT)[result]
    ?? (isDark ? { bg: "bg-slate-700", text: "text-slate-400" } : { bg: "bg-slate-100", text: "text-slate-400" });
  return (
    <span className={cn("inline-flex items-center justify-center px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide rounded", cfg.bg, cfg.text)}>
      {cfg.labelKey ? t(cfg.labelKey) : humanize(result)}
    </span>
  );
}
