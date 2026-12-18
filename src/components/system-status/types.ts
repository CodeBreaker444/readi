import type { useTranslation } from 'react-i18next';

export type CheckStatus = 'UP' | 'DOWN' | 'NOT_CONFIGURED' | 'PAUSED';
export type ServiceKey = 'flytbase' | 'dflight' | 'dflight_pw' | 'flytrelay';
export type EditableService = 'flytbase' | 'dflight' | 'dflight_pw';
export type TFn = ReturnType<typeof useTranslation>['t'];

export interface HistoryPoint {
  status: CheckStatus;
  latencyMs: number | null;
  at: string;
}

export interface CheckView {
  key: string;
  service: ServiceKey;
  label: string;
  status: CheckStatus | null;
  latencyMs: number | null;
  message: string | null;
  lastCheckedAt: string | null;
  statusSince: string | null;
  history: HistoryPoint[];
}

export interface DFlightConfigView {
  custom: boolean;
  base_url: string | null;
  username: string | null;
  client_id: string | null;
  has_password: boolean;
  has_pfx: boolean;
  source: string | null;
}

export interface ConfigView {
  flytbase: { custom: boolean; org_id: string | null; token_masked: string | null; source: string | null };
  /** Certificate-based D-Flight monitor. */
  dflight: DFlightConfigView;
  /** Password-only D-Flight monitor (no certificate). */
  dflight_pw: DFlightConfigView;
  flytrelay: { base_url: string | null; source: string };
  notify_emails: string[];
  monitoring_enabled: boolean;
  paused_services: ServiceKey[];
}

export interface StatusData {
  monitoringEnabled: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  anyDown: boolean;
  checks: CheckView[];
  config: ConfigView;
}

export const SERVICES: ServiceKey[] = ['flytbase', 'dflight', 'dflight_pw', 'flytrelay'];

export const SERVICE_NAMES: Record<ServiceKey, string> = {
  flytbase: 'FlytBase',
  dflight: 'D-Flight (certificate)',
  dflight_pw: 'D-Flight (password)',
  flytrelay: 'FlytRelay',
};

export const CHECK_LABEL_KEYS: Record<string, string> = {
  'flytbase.auth': 'statusPage.checks.auth',
  'flytbase.list_logs': 'statusPage.checks.listLogs',
  'flytbase.fetch_log': 'statusPage.checks.fetchLog',
  'dflight.auth': 'statusPage.checks.auth',
  'dflight.userinfo': 'statusPage.checks.userInfo',
  'dflight_pw.auth': 'statusPage.checks.auth',
  'dflight_pw.userinfo': 'statusPage.checks.userInfo',
  'flytrelay.list_logs': 'statusPage.checks.listLogs',
  'flytrelay.fetch_log': 'statusPage.checks.fetchLog',
};

/** Worst-of status for a group of checks. */
export function aggregateStatus(checks: CheckView[]): CheckStatus | null {
  if (checks.some((c) => c.status === 'DOWN')) return 'DOWN';
  if (checks.some((c) => c.status === 'UP')) return 'UP';
  if (checks.some((c) => c.status === 'NOT_CONFIGURED')) return 'NOT_CONFIGURED';
  if (checks.some((c) => c.status === 'PAUSED')) return 'PAUSED';
  return null;
}

/** UP / (UP + DOWN) over the given points, as a percentage; null when there is nothing to measure. */
export function uptimePercent(points: { status: CheckStatus }[]): number | null {
  const measured = points.filter((p) => p.status === 'UP' || p.status === 'DOWN');
  if (!measured.length) return null;
  const up = measured.filter((p) => p.status === 'UP').length;
  return (up / measured.length) * 100;
}

export function formatPercent(value: number | null): string {
  if (value == null) return '—';
  return value === 100 ? '100%' : `${value.toFixed(1)}%`;
}

export function formatDateTime(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString() : '—';
}

/** "5 minutes ago" / "in 50 minutes", localized. */
export function relativeTime(iso: string | null, now: number, lang: string): string {
  if (!iso) return '—';
  const diff = new Date(iso).getTime() - now;
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
  if (abs < 60_000) return rtf.format(Math.round(diff / 1000), 'second');
  if (abs < 3_600_000) return rtf.format(Math.round(diff / 60_000), 'minute');
  if (abs < 86_400_000) return rtf.format(Math.round(diff / 3_600_000), 'hour');
  return rtf.format(Math.round(diff / 86_400_000), 'day');
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function apiMessage(err: unknown, fallback: string): string {
  const data = (err as { response?: { data?: { message?: string; errors?: Record<string, string[]> } } })?.response?.data;
  const fieldErr = data?.errors ? Object.values(data.errors).flat()[0] : undefined;
  return fieldErr ?? data?.message ?? fallback;
}
