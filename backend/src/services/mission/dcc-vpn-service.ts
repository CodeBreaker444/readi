import 'server-only';

import { createHash, timingSafeEqual } from 'crypto';
import { prisma } from '@/lib/prisma';
import { decryptToken, encryptToken } from '@/backend/utils/token-encryption';

 
export const PROXY_KEY_PATTERN = /^[\x21-\x7E]+$/;
export const PROXY_KEY_MIN = 8;
export const PROXY_KEY_MAX = 512;
export const PROXY_SOURCE_MAX = 100;
export const PROXY_EVENT_ID_MAX = 255;

export class DccVpnConfigError extends Error {}

export interface DccVpnSettings {
  enabled: boolean;
  /** Whether a key is stored (it is never returned, only its last 4 characters). */
  has_key: boolean;
  key_last4: string | null;
  updated_at: string | null;
  /** Proxy addresses, taken from the origins of the clients' callback / status URLs (DCC config). */
  proxy_urls: string[];
}

export async function getDccVpnSettings(ownerId: number): Promise<DccVpnSettings> {
  const row = await prisma.dcc_vpn_config.findUnique({
    where: { fk_owner_id: ownerId },
    select: { enabled: true, proxy_key_encrypted: true, proxy_key_last4: true, updated_at: true },
  });
  return {
    enabled: !!row?.enabled && !!row.proxy_key_encrypted,
    has_key: !!row?.proxy_key_encrypted,
    key_last4: row?.proxy_key_encrypted ? row.proxy_key_last4 ?? null : null,
    updated_at: row?.updated_at?.toISOString() ?? null,
    proxy_urls: (await getConfiguredProxyTargets(ownerId)).map((t) => t.origin),
  };
}

 
/**
 * Trims a proxy key and checks its format. Returns the key, or null when blank.
 * Throws DccVpnConfigError for a malformed key.
 */
export function validateProxyKeyFormat(proxyKey: string | null | undefined): string | null {
  const key = proxyKey?.trim() || null;
  if (!key) return null;
  if (key.length < PROXY_KEY_MIN || key.length > PROXY_KEY_MAX) {
    throw new DccVpnConfigError(`The proxy key must be between ${PROXY_KEY_MIN} and ${PROXY_KEY_MAX} characters`);
  }
  if (!PROXY_KEY_PATTERN.test(key)) {
    throw new DccVpnConfigError('The proxy key may not contain spaces or special characters outside printable ASCII');
  }
  return key;
}

/**
 * Checks the VPN fields of a NEW company before anything is created: enabling needs a valid key.
 * Throws DccVpnConfigError.
 */
export function validateNewCompanyVpn(input: { enabled?: boolean | null; proxyKey?: string | null }): void {
  if (!input.enabled) return;
  if (!validateProxyKeyFormat(input.proxyKey)) {
    throw new DccVpnConfigError('Enter the X-Proxy-Key to enable the VPN');
  }
}

export async function updateDccVpnSettings(
  ownerId: number,
  input: { enabled: boolean; proxyKey?: string | null },
): Promise<DccVpnSettings> {
  const newKey = validateProxyKeyFormat(input.proxyKey);

  const existing = await prisma.dcc_vpn_config.findUnique({
    where: { fk_owner_id: ownerId },
    select: { proxy_key_encrypted: true },
  });
  if (input.enabled && !newKey && !existing?.proxy_key_encrypted) {
    throw new DccVpnConfigError('Enter the X-Proxy-Key to enable the VPN');
  }

  const keyData = newKey ? { proxy_key_encrypted: encryptToken(newKey), proxy_key_last4: newKey.slice(-4) } : {};
  if (existing) {
    await prisma.dcc_vpn_config.update({
      where: { fk_owner_id: ownerId },
      data: { enabled: input.enabled, ...keyData, updated_at: new Date() },
    });
  } else {
    await prisma.dcc_vpn_config.create({
      data: { fk_owner_id: ownerId, enabled: input.enabled, ...keyData },
    });
  }
  return getDccVpnSettings(ownerId);
}

/**
 * The decrypted X-Proxy-Key to send with outbound DCC calls, or null when the VPN is off.
 * Throws if the stored key cannot be decrypted (callers already treat that as a failed call).
 */
export async function getDccVpnProxyKey(ownerId: number): Promise<string | null> {
  const row = await prisma.dcc_vpn_config.findUnique({
    where: { fk_owner_id: ownerId },
    select: { enabled: true, proxy_key_encrypted: true },
  });
  if (!row?.enabled || !row.proxy_key_encrypted) return null;
  return decryptToken(row.proxy_key_encrypted);
}

function safeEqual(a: string, b: string): boolean {
  // Hash first so both buffers have the same length and the comparison is constant-time.
  const ha = createHash('sha256').update(a, 'utf8').digest();
  const hb = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(ha, hb);
}

export type InboundProxyCheck =
  | { required: false }
  | { required: true; ok: true }
  | { required: true; ok: false; reason: 'missing' | 'invalid' | 'not_configured' };

/** Checks the X-Proxy-Key of an inbound request for this company. Never throws. */
export async function verifyInboundProxyKey(ownerId: number, presented: string | null | undefined): Promise<InboundProxyCheck> {
  const row = await prisma.dcc_vpn_config.findUnique({
    where: { fk_owner_id: ownerId },
    select: { enabled: true, proxy_key_encrypted: true },
  });
  if (!row?.enabled) return { required: false };
  if (!row.proxy_key_encrypted) return { required: true, ok: false, reason: 'not_configured' };

  const value = presented?.trim();
  if (!value) return { required: true, ok: false, reason: 'missing' };

  let expected: string;
  try {
    expected = decryptToken(row.proxy_key_encrypted);
  } catch (err: any) {
    console.error(`[DCC VPN] owner ${ownerId}: stored proxy key cannot be decrypted: ${err?.message ?? err}`);
    return { required: true, ok: false, reason: 'not_configured' };
  }
  return safeEqual(value, expected) ? { required: true, ok: true } : { required: true, ok: false, reason: 'invalid' };
}

/** Trims a proxy header value, caps its length to the column size, and maps blank to null. */
export function cleanProxyHeader(value: string | null | undefined, max: number): string | null {
  const v = value?.trim();
  if (!v) return null;
  return v.length <= max ? v : v.slice(0, max);
}

export interface DccProxyTarget {
  origin: string;
  clients: string[];
}

/**
 * The proxy addresses of a company, read from its DCC config: the origins of the callback and
 * status URLs of its active client integrations. That config is the single source of truth for
 * where DCC traffic goes; there is no separate proxy URL setting.
 */
export async function getConfiguredProxyTargets(ownerId: number): Promise<DccProxyTarget[]> {
  const rows = await prisma.dcc_client_endpoints.findMany({
    where: { fk_owner_id: ownerId, active: true },
    select: { fk_client_id: true, callback_url: true, status_url: true },
    orderBy: { id: 'asc' },
  });
  if (rows.length === 0) return [];

  const clients = await prisma.client.findMany({
    where: { client_id: { in: rows.map((r) => r.fk_client_id) }, fk_owner_id: ownerId },
    select: { client_id: true, client_name: true },
  });
  const names = new Map(clients.map((c) => [c.client_id, c.client_name]));

  const byOrigin = new Map<string, Set<string>>();
  for (const r of rows) {
    const name = names.get(r.fk_client_id) ?? `Client #${r.fk_client_id}`;
    for (const raw of [r.callback_url, r.status_url]) {
      if (!raw) continue;
      let origin: string;
      try {
        origin = new URL(raw).origin;
      } catch {
        continue;
      }
      if (!byOrigin.has(origin)) byOrigin.set(origin, new Set());
      byOrigin.get(origin)!.add(name);
    }
  }
  return [...byOrigin.entries()].map(([origin, set]) => ({ origin, clients: [...set] }));
}
