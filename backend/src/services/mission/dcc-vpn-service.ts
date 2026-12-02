import 'server-only';

import { createHash, timingSafeEqual } from 'crypto';
import { prisma } from '@/lib/prisma';
import { decryptToken, encryptToken } from '@/backend/utils/token-encryption';
import { PROXY_KEY_HEADER, readProxyError, vpnProxyErrorMessage } from './dcc-http';
import { env } from '@/backend/config/env';

 
export const PROXY_KEY_PATTERN = /^[\x21-\x7E]+$/;
export const PROXY_KEY_MIN = 8;
export const PROXY_KEY_MAX = 512;
export const PROXY_SOURCE_MAX = 100;
export const PROXY_EVENT_ID_MAX = 255;

export class DccVpnConfigError extends Error {}

export const DEFAULT_DCC_VPN_PROXY_URL = 'https://vpn-proxy.theun1t.com';

/** Base URL of the proxy (no trailing slash). Overridable with DCC_VPN_PROXY_URL. */
export function getDccVpnProxyBaseUrl(): string {
  // Fallback so a missing env var can never crash the settings / test endpoints.
  const raw = env.DCC_VPN_PROXY_URL?.trim() || DEFAULT_DCC_VPN_PROXY_URL;
  return raw.replace(/\/+$/, '');
}

export interface DccVpnSettings {
  enabled: boolean;
  /** Whether a key is stored (it is never returned, only its last 4 characters). */
  has_key: boolean;
  key_last4: string | null;
  updated_at: string | null;
  proxy_url: string;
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
    proxy_url: getDccVpnProxyBaseUrl(),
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

export interface DccVpnTestResult {
  ok: boolean;
  url: string;
  httpStatus?: number;
  message: string;
  proxyError?: string;
  responseBody?: string;
}

/**
 * Calls GET {proxy}/v1/status with the company's stored key. 200 means the VPN proxy accepts
 * the key. Works while the VPN is still switched off, so a key can be checked before going live.
 */
export async function testDccVpnConnection(ownerId: number): Promise<DccVpnTestResult> {
  const url = `${getDccVpnProxyBaseUrl()}/v1/status`;

  const row = await prisma.dcc_vpn_config.findUnique({
    where: { fk_owner_id: ownerId },
    select: { proxy_key_encrypted: true },
  });
  if (!row?.proxy_key_encrypted) {
    return { ok: false, url, message: 'No proxy key is saved for this company' };
  }

  let key: string;
  try {
    key = decryptToken(row.proxy_key_encrypted);
  } catch {
    return { ok: false, url, message: 'The stored proxy key cannot be read. Save the key again.' };
  }

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { [PROXY_KEY_HEADER]: key, Accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
      cache: 'no-store',
    });
    const text = (await res.text().catch(() => '')).trim();
    const responseBody = text ? (text.length <= 800 ? text : `${text.slice(0, 800)}…`) : undefined;

    const proxyError = readProxyError(res);
    if (proxyError) {
      return { ok: false, url, httpStatus: res.status, message: vpnProxyErrorMessage(proxyError), proxyError, responseBody };
    }
    if (res.status === 200) {
      return { ok: true, url, httpStatus: 200, message: 'The VPN proxy accepted the key', responseBody };
    }
    return {
      ok: false,
      url,
      httpStatus: res.status,
      message: res.status === 401 || res.status === 403
        ? 'The VPN proxy rejected the key'
        : `The VPN proxy answered HTTP ${res.status}`,
      responseBody,
    };
  } catch (err: any) {
    return { ok: false, url, message: `Could not reach the VPN proxy: ${err?.message ?? err}` };
  }
}
