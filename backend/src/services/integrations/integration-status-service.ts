import 'server-only';
import { prisma } from '@/lib/prisma';
import { env } from '@/backend/config/env';
import { encryptToken, decryptToken } from '@/backend/utils/token-encryption';
import { fetchLatestFlights, verifyFlytbaseTokenAndGetUser } from '@/backend/services/integrations/flytbase-service';
import { fetchFlytrelayFlights, fetchFlytrelayGutma } from '@/backend/services/integrations/flytrelay-flights-service';
import { getDFlightIntegration } from '@/backend/services/integrations/dflight-settings-service';
import { getDFlightToken, getDFlightUserInfo } from '@/lib/dflight-service';
import { sendNotificationEmailWithResult } from '../../../../lib/resend/mail';

/**
 * Super-admin integration status monitor.
 *
 * Runs a set of health checks against external services, stores the current
 * state + history, and emails the configured recipients when a check goes
 * DOWN or recovers. Scheduling: every 60 min while everything is green, every
 * 10 min while anything is down (the cron fires every 10 min and decides).
 */

export type CheckStatus = 'UP' | 'DOWN' | 'NOT_CONFIGURED' | 'PAUSED';
export type ServiceKey = 'flytbase' | 'dflight' | 'dflight_pw' | 'flytrelay';

const HEALTHY_INTERVAL_MS = 60 * 60 * 1000;
const DEGRADED_INTERVAL_MS = 10 * 60 * 1000;
const SCHEDULE_SLACK_MS = 60 * 1000;
const HISTORY_RETENTION_DAYS = 30;
const CHECK_TIMEOUT_MS = 30_000;

export const CHECK_DEFINITIONS: { key: string; service: ServiceKey; label: string }[] = [
  { key: 'flytbase.auth', service: 'flytbase', label: 'Authentication' },
  { key: 'flytbase.list_logs', service: 'flytbase', label: 'List flight logs' },
  { key: 'flytbase.fetch_log', service: 'flytbase', label: 'Fetch one flight log (GUTMA)' },
  { key: 'dflight.auth', service: 'dflight', label: 'Authentication (token)' },
  { key: 'dflight.userinfo', service: 'dflight', label: 'User info API' },
  { key: 'dflight_pw.auth', service: 'dflight_pw', label: 'Authentication (token)' },
  { key: 'dflight_pw.userinfo', service: 'dflight_pw', label: 'User info API' },
  { key: 'flytrelay.list_logs', service: 'flytrelay', label: 'List flight logs' },
  { key: 'flytrelay.fetch_log', service: 'flytrelay', label: 'Fetch one flight log (GUTMA)' },
];

interface CheckResult {
  key: string;
  service: ServiceKey;
  status: CheckStatus;
  latencyMs: number | null;
  message: string | null;
}

// ─── Encryption helpers ──────────────────────────────────────────────────────

function enc(value: string | null | undefined): string | null {
  return value ? encryptToken(value) : null;
}

function dec(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    return decryptToken(value);
  } catch {
    return null;
  }
}

function mask(value: string | null): string | null {
  if (!value) return null;
  return value.length <= 4 ? '••••' : `••••${value.slice(-4)}`;
}

// ─── Config ──────────────────────────────────────────────────────────────────

async function getConfigRow() {
  // A plain read in the common case; the upsert (a write) only runs if the row was never seeded.
  const row = await prisma.integration_status_config.findUnique({ where: { id: 1 } });
  return (
    row ??
    prisma.integration_status_config.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} })
  );
}

interface FlytbaseCreds {
  orgId: string;
  token: string;
  ownerId: number | null;
  source: string;
}

interface DFlightCreds {
  base_url: string;
  username: string;
  password: string | null;
  client_id: string;
  pfx_content: string | null;
  pfx_password: string | null;
  source: string;
}

async function ownerName(ownerId: number): Promise<string> {
  const o = await prisma.owner.findUnique({ where: { owner_id: ownerId }, select: { owner_name: true } });
  return o?.owner_name ?? `#${ownerId}`;
}

/** Custom monitor credentials, else the first existing company FlytBase organization. */
async function resolveFlytbaseCreds(
  cfg: Awaited<ReturnType<typeof getConfigRow>>,
): Promise<FlytbaseCreds | null> {
  const customToken = dec(cfg.flytbase_api_token);
  if (cfg.flytbase_org_id && customToken) {
    return { orgId: cfg.flytbase_org_id, token: customToken, ownerId: null, source: 'custom' };
  }
  const customUnreadable = !!(cfg.flytbase_org_id && cfg.flytbase_api_token);
  const row = await prisma.flytbase_organizations.findFirst({
    where: { api_token: { not: '' }, org_id: { not: '' } },
    orderBy: { id: 'asc' },
    select: { org_id: true, api_token: true, fk_owner_id: true, name: true },
  });
  if (!row) return null;
  return {
    orgId: row.org_id,
    token: row.api_token,
    ownerId: row.fk_owner_id,
    source: `${customUnreadable ? 'custom token unreadable, using ' : ''}company: ${await ownerName(row.fk_owner_id)} (${row.name})`,
  };
}

/** Custom monitor credentials, else the first existing company D-Flight integration. */
async function resolveDFlightCreds(
  cfg: Awaited<ReturnType<typeof getConfigRow>>,
): Promise<DFlightCreds | null> {
  const hasCustom = !!(cfg.dflight_base_url && cfg.dflight_username && cfg.dflight_client_id);
  const unreadable =
    (!!cfg.dflight_password && dec(cfg.dflight_password) === null) ||
    (!!cfg.dflight_pfx_password && dec(cfg.dflight_pfx_password) === null);
  if (cfg.dflight_base_url && cfg.dflight_username && cfg.dflight_client_id && !unreadable) {
    return {
      base_url: cfg.dflight_base_url,
      username: cfg.dflight_username,
      password: dec(cfg.dflight_password),
      client_id: cfg.dflight_client_id,
      pfx_content: cfg.dflight_pfx_content,
      pfx_password: dec(cfg.dflight_pfx_password),
      source: 'custom',
    };
  }
  const row = await prisma.d_flight_integrations.findFirst({
    orderBy: { id: 'asc' },
    select: { fk_owner_id: true },
  });
  if (!row) return null;
  const integ = await getDFlightIntegration(row.fk_owner_id);
  if (!integ) return null;
  return {
    base_url: integ.base_url,
    username: integ.username,
    password: integ.password,
    client_id: integ.client_id,
    pfx_content: integ.pfx_content,
    pfx_password: integ.pfx_password,
    source: `${hasCustom ? 'custom credentials unreadable, using ' : ''}company: ${await ownerName(row.fk_owner_id)}`,
  };
}

/** Password-only D-Flight monitor: custom credentials only, never a certificate, no company fallback. */
function resolveDFlightPwCreds(cfg: Awaited<ReturnType<typeof getConfigRow>>): DFlightCreds | null {
  if (!cfg.dflight_pw_base_url || !cfg.dflight_pw_username || !cfg.dflight_pw_client_id) return null;
  const password = dec(cfg.dflight_pw_password);
  if (!password) return null;
  return {
    base_url: cfg.dflight_pw_base_url,
    username: cfg.dflight_pw_username,
    password,
    client_id: cfg.dflight_pw_client_id,
    pfx_content: null,
    pfx_password: null,
    source: 'custom',
  };
}

/** Super-admin view of the config: secrets are masked, never returned. */
export async function getStatusConfigView() {
  const cfg = await getConfigRow();
  const [fb, df] = await Promise.all([resolveFlytbaseCreds(cfg), resolveDFlightCreds(cfg)]);
  const dfPw = resolveDFlightPwCreds(cfg);
  return {
    flytbase: {
      // Stored custom credentials (even unreadable ones, so they can be replaced or reset).
      custom: !!(cfg.flytbase_org_id && cfg.flytbase_api_token),
      org_id: fb?.orgId ?? null,
      token_masked: mask(fb?.token ?? null),
      source: fb?.source ?? null,
    },
    dflight: {
      custom: !!(cfg.dflight_base_url && cfg.dflight_username && cfg.dflight_client_id),
      base_url: df?.base_url ?? null,
      username: df?.username ?? null,
      client_id: df?.client_id ?? null,
      has_password: !!df?.password,
      has_pfx: !!df?.pfx_content,
      source: df?.source ?? null,
    },
    dflight_pw: {
      // Stored values count as custom even when the password is unreadable, so they can be replaced or reset.
      custom: !!(cfg.dflight_pw_base_url && cfg.dflight_pw_username && cfg.dflight_pw_client_id),
      base_url: cfg.dflight_pw_base_url ?? null,
      username: cfg.dflight_pw_username ?? null,
      client_id: cfg.dflight_pw_client_id ?? null,
      has_password: !!dfPw?.password,
      has_pfx: false,
      source: cfg.dflight_pw_base_url ? 'custom' : null,
    },
    flytrelay: {
      base_url: env.FLYTRELAY_BASE_URL ?? null,
      source: 'env',
    },
    notify_emails: cfg.notify_emails,
    monitoring_enabled: cfg.monitoring_enabled,
    paused_services: cfg.paused_services,
  };
}

/** Master switch. Off = no scheduled runs and no alert emails (manual runs still work). */
export async function setMonitoringEnabled(enabled: boolean) {
  await getConfigRow();
  await prisma.integration_status_config.update({
    where: { id: 1 },
    data: { monitoring_enabled: enabled, updated_at: new Date() },
  });
}

/**
 * Pause or resume one service. Pausing marks its checks PAUSED right away and drops any open
 * alert (no "back up" email); resuming clears them so they show as pending until the next run.
 */
export async function setServicePaused(service: ServiceKey, paused: boolean) {
  await getConfigRow();
  // One statement each, so two quick toggles (or two admins) can't overwrite each other's change.
  if (paused) {
    await prisma.$executeRaw`
      UPDATE public.integration_status_config
      SET paused_services = array_append(array_remove(paused_services, ${service}), ${service}), updated_at = now()
      WHERE id = 1`;
  } else {
    await prisma.$executeRaw`
      UPDATE public.integration_status_config
      SET paused_services = array_remove(paused_services, ${service}), updated_at = now()
      WHERE id = 1`;
  }

  const keys = CHECK_DEFINITIONS.filter((d) => d.service === service).map((d) => d.key);
  if (paused) {
    const now = new Date();
    const message = 'Monitoring paused for this service';
    await prisma.integration_status.updateMany({
      where: { check_key: { in: keys }, status: { not: 'PAUSED' } },
      data: { status: 'PAUSED', message, latency_ms: null, status_since: now, down_alerted_at: null },
    });
    // Checks that have never run have no row yet: create them so they show as Paused, not Pending.
    await prisma.integration_status.createMany({
      data: keys.map((key) => ({ check_key: key, service, status: 'PAUSED', message, last_checked_at: now, status_since: now })),
      skipDuplicates: true,
    });
  } else {
    await prisma.integration_status.deleteMany({ where: { check_key: { in: keys }, status: 'PAUSED' } });
  }
}

export async function updateFlytbaseMonitorConfig(data: { org_id: string; api_token?: string | null } | null) {
  await getConfigRow();
  if (data === null) {
    await prisma.integration_status_config.update({
      where: { id: 1 },
      data: { flytbase_org_id: null, flytbase_api_token: null, updated_at: new Date() },
    });
    return;
  }
  const cfg = await getConfigRow();
  // Blank token = keep the stored one (if any).
  const token = data.api_token?.trim() ? enc(data.api_token.trim()) : cfg.flytbase_api_token;
  if (!token) throw new Error('API token is required');
  await prisma.integration_status_config.update({
    where: { id: 1 },
    data: { flytbase_org_id: data.org_id.trim(), flytbase_api_token: token, updated_at: new Date() },
  });
}

export async function updateDFlightMonitorConfig(
  data: {
    base_url: string;
    username: string;
    client_id: string;
    password?: string | null;
    pfx_content?: string | null;
    pfx_password?: string | null;
  } | null,
) {
  await getConfigRow();
  if (data === null) {
    await prisma.integration_status_config.update({
      where: { id: 1 },
      data: {
        dflight_base_url: null,
        dflight_username: null,
        dflight_password: null,
        dflight_client_id: null,
        dflight_pfx_content: null,
        dflight_pfx_password: null,
        updated_at: new Date(),
      },
    });
    return;
  }
  const cfg = await getConfigRow();
  await prisma.integration_status_config.update({
    where: { id: 1 },
    data: {
      dflight_base_url: data.base_url.trim(),
      dflight_username: data.username.trim(),
      dflight_client_id: data.client_id.trim(),
      // Blank secret fields keep the stored value.
      dflight_password: data.password ? enc(data.password) : cfg.dflight_password,
      dflight_pfx_content: data.pfx_content ? data.pfx_content : cfg.dflight_pfx_content,
      dflight_pfx_password: data.pfx_password ? enc(data.pfx_password) : cfg.dflight_pfx_password,
      updated_at: new Date(),
    },
  });
}

export async function updateDFlightPwMonitorConfig(
  data: { base_url: string; username: string; client_id: string; password?: string | null } | null,
) {
  const cfg = await getConfigRow();
  if (data === null) {
    await prisma.integration_status_config.update({
      where: { id: 1 },
      data: {
        dflight_pw_base_url: null,
        dflight_pw_username: null,
        dflight_pw_password: null,
        dflight_pw_client_id: null,
        updated_at: new Date(),
      },
    });
    return;
  }
  // Blank password = keep the stored one (if any).
  const password = data.password ? enc(data.password) : cfg.dflight_pw_password;
  if (!password) throw new Error('Password is required for password-based D-Flight monitoring');
  await prisma.integration_status_config.update({
    where: { id: 1 },
    data: {
      dflight_pw_base_url: data.base_url.trim(),
      dflight_pw_username: data.username.trim(),
      dflight_pw_client_id: data.client_id.trim(),
      dflight_pw_password: password,
      updated_at: new Date(),
    },
  });
}

export async function updateNotifyEmails(emails: string[]) {
  const unique = Array.from(new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean)));
  await prisma.integration_status_config.upsert({
    where: { id: 1 },
    create: { id: 1, notify_emails: unique },
    update: { notify_emails: unique, updated_at: new Date() },
  });
  return unique;
}

// ─── Checks ──────────────────────────────────────────────────────────────────

function errMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.length > 500 ? `${msg.slice(0, 500)}…` : msg;
}

async function timed(
  key: string,
  service: ServiceKey,
  fn: () => Promise<string | null | { status: CheckStatus; message: string }>,
): Promise<CheckResult> {
  const start = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const out = await Promise.race([
      fn(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Timed out after ${CHECK_TIMEOUT_MS / 1000}s`)), CHECK_TIMEOUT_MS);
      }),
    ]);
    const latencyMs = Date.now() - start;
    if (out && typeof out === 'object') return { key, service, status: out.status, latencyMs, message: out.message };
    return { key, service, status: 'UP', latencyMs, message: out };
  } catch (err) {
    return { key, service, status: 'DOWN', latencyMs: Date.now() - start, message: errMessage(err) };
  } finally {
    clearTimeout(timer);
  }
}

function notConfigured(keys: string[], service: ServiceKey, message: string): CheckResult[] {
  return keys.map((key) => ({ key, service, status: 'NOT_CONFIGURED' as const, latencyMs: null, message }));
}

async function runFlytbaseChecks(creds: FlytbaseCreds | null): Promise<CheckResult[]> {
  if (!creds) {
    return notConfigured(
      ['flytbase.auth', 'flytbase.list_logs', 'flytbase.fetch_log'],
      'flytbase',
      'No FlytBase organization/token available',
    );
  }

  const auth = await timed('flytbase.auth', 'flytbase', async () => {
    await verifyFlytbaseTokenAndGetUser(creds.token, creds.orgId);
    return `Token accepted for org ${creds.orgId}`;
  });

  let firstFlightId: string | null = null;
  const list = await timed('flytbase.list_logs', 'flytbase', async () => {
    const { flights, total } = await fetchLatestFlights(creds.token, creds.orgId, 1, 1);
    firstFlightId = flights[0]?.flight_id || null;
    return `${total} flight log(s) available`;
  });

  const fetchOne = await timed('flytbase.fetch_log', 'flytbase', async () => {
    if (list.status !== 'UP') return { status: 'NOT_CONFIGURED', message: 'Skipped: listing flight logs failed' };
    if (!firstFlightId) return { status: 'NOT_CONFIGURED', message: 'No flight logs to fetch' };
    const url = `${env.FLYTBASE_URL}/v2/flight/report/download/gutma?${new URLSearchParams({ flightIds: firstFlightId })}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${creds.token}`, 'org-id': creds.orgId },
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
    }
    await res.json();
    return `GUTMA downloaded for flight ${firstFlightId}`;
  });

  return [auth, list, fetchOne];
}

async function runDFlightChecks(creds: DFlightCreds | null, service: 'dflight' | 'dflight_pw' = 'dflight'): Promise<CheckResult[]> {
  if (!creds) {
    return notConfigured([`${service}.auth`, `${service}.userinfo`], service, 'No D-Flight credentials available');
  }
  const pfx = creds.pfx_content ?? undefined;
  const pfxPw = creds.pfx_password ?? undefined;

  let accessToken: string | null = null;
  const auth = await timed(`${service}.auth`, service, async () => {
    const tok = await getDFlightToken(
      { base_url: creds.base_url, username: creds.username, password: creds.password ?? undefined, client_id: creds.client_id },
      pfx,
      pfxPw,
    );
    accessToken = tok.access_token;
    return `Token issued for ${creds.username}`;
  });

  const userinfo = await timed(`${service}.userinfo`, service, async () => {
    if (!accessToken) return { status: 'NOT_CONFIGURED', message: 'Skipped: authentication failed' };
    const info = await getDFlightUserInfo(creds.base_url, accessToken, creds.client_id, pfx, pfxPw);
    return info.easaOperatorId ? `Operator ${info.easaOperatorId}` : 'User info returned';
  });

  return [auth, userinfo];
}

async function runFlytrelayChecks(fb: FlytbaseCreds | null): Promise<CheckResult[]> {
  if (!env.FLYTRELAY_BASE_URL) {
    return notConfigured(['flytrelay.list_logs', 'flytrelay.fetch_log'], 'flytrelay', 'FLYTRELAY_BASE_URL is not set');
  }

  // FlytRelay JWTs carry a user id; use a super admin so the monitor has a stable identity.
  const admin = await prisma.public_users.findFirst({
    where: { user_role: 'SUPERADMIN', user_active: 'Y' },
    orderBy: { user_id: 'asc' },
    select: { user_id: true },
  });
  const userId = String(admin?.user_id ?? 0);
  const companyId = fb?.ownerId != null ? String(fb.ownerId) : undefined;
  const orgs = fb ? [{ orgId: fb.orgId, token: fb.token }] : undefined;

  let firstFlightId: string | null = null;
  const list = await timed('flytrelay.list_logs', 'flytrelay', async () => {
    const { flights, total } = await fetchFlytrelayFlights(userId, companyId, undefined, 1, 1, orgs);
    firstFlightId = flights[0]?.flight_id || null;
    return `${total} flight log(s) available`;
  });

  const fetchOne = await timed('flytrelay.fetch_log', 'flytrelay', async () => {
    if (list.status !== 'UP') return { status: 'NOT_CONFIGURED', message: 'Skipped: listing flight logs failed' };
    if (!firstFlightId) return { status: 'NOT_CONFIGURED', message: 'No flight logs to fetch' };
    await fetchFlytrelayGutma(userId, firstFlightId, companyId, orgs);
    return `GUTMA fetched for flight ${firstFlightId}`;
  });

  return [list, fetchOne];
}

// ─── Run + persist + notify ─────────────────────────────────────────────────

function labelFor(key: string): string {
  const def = CHECK_DEFINITIONS.find((d) => d.key === key);
  const service = { flytbase: 'FlytBase', dflight: 'D-Flight (certificate)', dflight_pw: 'D-Flight (password)', flytrelay: 'FlytRelay' }[def?.service ?? 'flytbase'];
  return `${service} — ${def?.label ?? key}`;
}

async function notifyTransitions(
  emails: string[],
  wentDown: CheckResult[],
  recovered: CheckResult[],
): Promise<boolean> {
  if (!emails.length || (!wentDown.length && !recovered.length)) return false;

  const lines: string[] = [];
  if (wentDown.length) {
    lines.push('DOWN:');
    for (const r of wentDown) lines.push(`• ${labelFor(r.key)}: ${r.message ?? 'failed'}`);
  }
  if (recovered.length) {
    if (lines.length) lines.push('');
    lines.push('BACK UP:');
    for (const r of recovered) lines.push(`• ${labelFor(r.key)}${r.latencyMs != null ? ` (${r.latencyMs} ms)` : ''}`);
  }
  lines.push('', `Checked at ${new Date().toISOString()}`);

  const title = wentDown.length
    ? `[ReADI Status] ${wentDown.length} integration check(s) DOWN`
    : `[ReADI Status] ${recovered.length} integration check(s) back UP`;

  const publicAppUrl = env.APP_URL && /^https:\/\//.test(env.APP_URL) && !/localhost|127\.0\.0\.1/.test(env.APP_URL);
  const actionUrl = publicAppUrl ? `${env.APP_URL!.replace(/\/$/, '')}/system-status` : null;
  const { ok } = await sendNotificationEmailWithResult(emails, title, lines.join('\n'), 'integration_status', actionUrl);
  return ok;
}

export interface RunSummary {
  ran: boolean;
  reason?: string;
  results?: CheckResult[];
  wentDown?: string[];
  recovered?: string[];
  emailed?: boolean;
}

/** Whether a scheduled run is due, given the current state. */
export async function computeNextRunAt(
  lastRunAt: Date | null,
  monitoringEnabled = true,
): Promise<{ anyDown: boolean; nextRunAt: Date | null }> {
  const anyDown =
    (await prisma.integration_status.count({
      where: { status: 'DOWN', check_key: { in: CHECK_DEFINITIONS.map((d) => d.key) } },
    })) > 0;
  if (!lastRunAt || !monitoringEnabled) return { anyDown, nextRunAt: null };
  const interval = anyDown ? DEGRADED_INTERVAL_MS : HEALTHY_INTERVAL_MS;
  return { anyDown, nextRunAt: new Date(lastRunAt.getTime() + interval) };
}

/**
 * Runs all checks. With `force = false` (cron), only runs when due:
 * 60 min after the last run while everything is up, 10 min while anything is down.
 */
export async function runIntegrationStatusChecks({ force }: { force: boolean }): Promise<RunSummary> {
  const cfg = await getConfigRow();
  const now = new Date();

  if (!force) {
    if (!cfg.monitoring_enabled) return { ran: false, reason: 'Monitoring is turned off' };
    const { nextRunAt } = await computeNextRunAt(cfg.last_run_at);
    if (nextRunAt && nextRunAt.getTime() - SCHEDULE_SLACK_MS > now.getTime()) {
      return { ran: false, reason: `Not due until ${nextRunAt.toISOString()}` };
    }
  }

  // Claim the run atomically so overlapping cron invocations don't double-run / double-email.
  const claimed = await prisma.integration_status_config.updateMany({
    where: { id: 1, last_run_at: cfg.last_run_at },
    data: { last_run_at: now },
  });
  if (claimed.count === 0) return { ran: false, reason: 'Another run is in progress' };

  const [fb, df] = await Promise.all([resolveFlytbaseCreds(cfg), resolveDFlightCreds(cfg)]);
  const dfPw = resolveDFlightPwCreds(cfg);
  const paused = new Set(cfg.paused_services);
  const pausedResults = (service: ServiceKey): CheckResult[] =>
    CHECK_DEFINITIONS.filter((d) => d.service === service).map((d) => ({
      key: d.key,
      service,
      status: 'PAUSED' as const,
      latencyMs: null,
      message: 'Monitoring paused for this service',
    }));
  // Same order as the promises below, so a rejection can be mapped back to its service.
  const groupServices: ServiceKey[] = ['flytbase', 'dflight', 'dflight_pw', 'flytrelay'];
  const groups = await Promise.allSettled([
    paused.has('flytbase') ? pausedResults('flytbase') : runFlytbaseChecks(fb),
    paused.has('dflight') ? pausedResults('dflight') : runDFlightChecks(df),
    paused.has('dflight_pw') ? pausedResults('dflight_pw') : runDFlightChecks(dfPw, 'dflight_pw'),
    paused.has('flytrelay') ? pausedResults('flytrelay') : runFlytrelayChecks(fb),
  ]);
  const rawResults: CheckResult[] = groups.flatMap((g, i) => {
    if (g.status === 'fulfilled') return g.value;
    const service = groupServices[i];
    return CHECK_DEFINITIONS.filter((d) => d.service === service).map((d) => ({
      key: d.key,
      service,
      status: 'DOWN' as const,
      latencyMs: null,
      message: errMessage(g.reason),
    }));
  });

  // Checks can take ~90s; a switch flipped meanwhile wins over the settings read at the start.
  const latest = await getConfigRow();
  const pausedNow = new Set(latest.paused_services);
  const results: CheckResult[] = rawResults.flatMap((r): CheckResult[] => {
    if (pausedNow.has(r.service)) {
      return [{ ...r, status: 'PAUSED', latencyMs: null, message: 'Monitoring paused for this service' }];
    }
    // Resumed mid-run: it wasn't checked, so leave it pending for the next run.
    if (r.status === 'PAUSED') return [];
    return [r];
  });

  const previous = await prisma.integration_status.findMany();
  const prevByKey = new Map(previous.map((p) => [p.check_key, p]));
  // Alerts are driven by `down_alerted_at`, not by the status change itself: a DOWN check is
  // reported on every run until an email actually goes out (so recipients added mid-outage and
  // failed sends are covered), and a recovery is reported only for an outage that was reported.
  const wentDown: CheckResult[] = [];
  const recovered: CheckResult[] = [];

  for (const r of results) {
    const prev = prevByKey.get(r.key);
    // The flag belongs to the outage it was set in: a new outage (previous run not DOWN) is always reported.
    const alertedThisOutage = prev?.status === 'DOWN' && !!prev.down_alerted_at;
    if (r.status === 'DOWN' && !alertedThisOutage) wentDown.push(r);
    if (r.status === 'UP' && !!prev?.down_alerted_at) recovered.push(r);

    const changed = prev?.status !== r.status;
    await prisma.integration_status.upsert({
      where: { check_key: r.key },
      create: {
        check_key: r.key,
        service: r.service,
        status: r.status,
        latency_ms: r.latencyMs,
        message: r.message,
        last_checked_at: now,
        status_since: now,
      },
      update: {
        service: r.service,
        status: r.status,
        latency_ms: r.latencyMs,
        message: r.message,
        last_checked_at: now,
        ...(changed ? { status_since: now } : {}),
        // Drop a stale flag: a new outage not yet reported, an unreported outage that ended,
        // or a check that became N/A. A pending recovery keeps it until the email goes out.
        ...((r.status === 'DOWN' && wentDown.includes(r)) ||
        r.status === 'NOT_CONFIGURED' ||
        r.status === 'PAUSED' ||
        (r.status === 'UP' && !recovered.includes(r))
          ? { down_alerted_at: null }
          : {}),
      },
    });
  }

  await prisma.integration_status_history.createMany({
    data: results.filter((r) => r.status !== 'PAUSED').map((r) => ({
      check_key: r.key,
      status: r.status,
      latency_ms: r.latencyMs,
      message: r.message,
      checked_at: now,
    })),
  });
  await prisma.integration_status_history.deleteMany({
    where: { checked_at: { lt: new Date(now.getTime() - HISTORY_RETENTION_DAYS * 24 * 60 * 60 * 1000) } },
  });

  let emailed = false;
  try {
    // Manual runs while monitoring is off update the panel but never email.
    if (latest.monitoring_enabled) emailed = await notifyTransitions(latest.notify_emails, wentDown, recovered);
  } catch (err) {
    console.error('[IntegrationStatus] notification failed:', err);
  }
  // Only mark as reported once the email went out; otherwise the next run tries again.
  // With nobody to tell, a pending recovery is dropped so a later recipient doesn't get a stale "back up".
  if (!emailed && latest.monitoring_enabled && !latest.notify_emails.length && recovered.length) {
    await prisma.integration_status.updateMany({
      where: { check_key: { in: recovered.map((r) => r.key) } },
      data: { down_alerted_at: null },
    });
  }
  if (emailed) {
    await Promise.all([
      wentDown.length &&
        prisma.integration_status.updateMany({
          where: { check_key: { in: wentDown.map((r) => r.key) } },
          data: { down_alerted_at: now },
        }),
      recovered.length &&
        prisma.integration_status.updateMany({
          where: { check_key: { in: recovered.map((r) => r.key) } },
          data: { down_alerted_at: null },
        }),
    ]);
  }

  return {
    ran: true,
    results,
    wentDown: wentDown.map((r) => r.key),
    recovered: recovered.map((r) => r.key),
    emailed,
  };
}

/** Panel payload: current state per check, recent history, schedule. */
export async function getStatusOverview() {
  const [cfg, current, history] = await Promise.all([
    getConfigRow(),
    prisma.integration_status.findMany(),
    prisma.integration_status_history.findMany({
      where: { checked_at: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
      orderBy: { checked_at: 'asc' },
      select: { check_key: true, status: true, latency_ms: true, checked_at: true },
    }),
  ]);
  const byKey = new Map(current.map((c) => [c.check_key, c]));
  const { anyDown, nextRunAt } = await computeNextRunAt(cfg.last_run_at, cfg.monitoring_enabled);

  return {
    monitoringEnabled: cfg.monitoring_enabled,
    lastRunAt: cfg.last_run_at?.toISOString() ?? null,
    nextRunAt: nextRunAt?.toISOString() ?? null,
    anyDown,
    checks: CHECK_DEFINITIONS.map((d) => {
      const c = byKey.get(d.key);
      return {
        key: d.key,
        service: d.service,
        label: d.label,
        status: (c?.status ?? null) as CheckStatus | null,
        latencyMs: c?.latency_ms ?? null,
        message: c?.message ?? null,
        lastCheckedAt: c?.last_checked_at.toISOString() ?? null,
        statusSince: c?.status_since.toISOString() ?? null,
        history: history
          .filter((h) => h.check_key === d.key)
          .map((h) => ({ status: h.status, latencyMs: h.latency_ms, at: h.checked_at.toISOString() })),
      };
    }),
  };
}

/** Sends a test email to the configured recipients. */
export async function sendTestStatusEmail(): Promise<{ sent: boolean; recipients: string[]; error: string | null }> {
  const cfg = await getConfigRow();
  if (!cfg.notify_emails.length) return { sent: false, recipients: [], error: 'No saved recipients' };
  const { ok, error } = await sendNotificationEmailWithResult(
    cfg.notify_emails,
    '[ReADI Status] Test notification',
    'This is a test email from the ReADI integration status panel. You will receive alerts here when an integration goes down and when it comes back up.',
    'integration_status',
    null,
  );
  return { sent: ok, recipients: cfg.notify_emails, error };
}
