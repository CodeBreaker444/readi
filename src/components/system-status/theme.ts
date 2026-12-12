import type { CheckStatus } from './types';

/**
 * Shared class names. Typography and surfaces mirror the Flight Requests (external) table:
 * 10px uppercase headings, text-xs cells, 11px secondary text, font-mono for ids/numbers.
 */
export function statusTheme(isDark: boolean) {
  return {
    isDark,
    page: isDark ? 'bg-slate-950' : 'bg-gray-50',
    card: `rounded-xl border shadow-sm ${isDark ? 'bg-[#0c0f1a] border-slate-800' : 'bg-white border-gray-200'}`,
    border: isDark ? 'border-slate-800' : 'border-gray-200',
    divide: isDark ? 'divide-slate-800' : 'divide-gray-100',
    groupRow: isDark ? 'bg-slate-950/60' : 'bg-gray-50',
    rowHover: isDark ? 'hover:bg-slate-700/20' : 'hover:bg-gray-50/80',
    inset: isDark ? 'bg-slate-800/60' : 'bg-gray-50',
    th: `px-2.5 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider ${isDark ? 'text-slate-500' : 'text-gray-400'}`,
    td: `px-2.5 py-3 text-xs ${isDark ? 'text-slate-300' : 'text-gray-700'}`,
    label: `text-[10px] font-semibold uppercase tracking-wider ${isDark ? 'text-slate-500' : 'text-gray-400'}`,
    strong: isDark ? 'text-slate-100' : 'text-slate-900',
    body: isDark ? 'text-slate-300' : 'text-gray-700',
    muted: isDark ? 'text-slate-500' : 'text-gray-400',
    outlineBtn: `h-8 gap-1.5 text-xs ${isDark ? 'border-slate-700 text-slate-400 hover:bg-slate-800 bg-transparent' : ''}`,
    smallBtn: `h-7 gap-1 text-xs ${isDark ? 'border-slate-600 text-slate-300 hover:bg-slate-700 bg-transparent' : ''}`,
    input: `h-8 text-xs ${isDark ? 'bg-slate-800 border-slate-700 text-slate-200' : 'bg-gray-50 border-gray-200'}`,
    emptyTick: isDark ? 'bg-slate-800' : 'bg-gray-200',
  };
}

export type StatusTheme = ReturnType<typeof statusTheme>;

type StatusKey = CheckStatus | 'PENDING';

/** Pill styles match the Flight Requests status badges. */
export const STATUS_META: Record<StatusKey, { dot: string; pill: string; labelKey: string }> = {
  UP: {
    dot: 'bg-green-500',
    pill: 'bg-green-500/10 text-green-600 border-green-500/30',
    labelKey: 'statusPage.status.up',
  },
  DOWN: {
    dot: 'bg-red-500',
    pill: 'bg-red-500/10 text-red-500 border-red-500/30',
    labelKey: 'statusPage.status.down',
  },
  NOT_CONFIGURED: {
    dot: 'bg-slate-400',
    pill: 'bg-slate-500/10 text-slate-500 border-slate-500/30',
    labelKey: 'statusPage.status.notConfigured',
  },
  PAUSED: {
    dot: 'bg-amber-400',
    pill: 'bg-amber-500/10 text-amber-600 border-amber-500/30',
    labelKey: 'statusPage.status.paused',
  },
  PENDING: {
    dot: 'bg-slate-300',
    pill: 'bg-slate-500/10 text-slate-400 border-slate-500/20',
    labelKey: 'statusPage.status.pending',
  },
};

export function statusMeta(status: CheckStatus | null) {
  return STATUS_META[status ?? 'PENDING'];
}
