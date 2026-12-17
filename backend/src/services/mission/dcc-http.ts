import 'server-only';

import type { DccCallbackResult } from '@/types/dcc-callback';
import { createHmac } from 'crypto';
import { assertSafeCallbackUrl } from '@/lib/safe-url';

const BODY_PREVIEW = 800;
const PROXY_ERROR_PREVIEW = 500;

export const PROXY_KEY_HEADER = 'X-Proxy-Key';
export const DESTINATION_URL_HEADER = 'X-Destination-Url';
export const PROXY_ERROR_HEADER = 'x-proxy-error';

function truncateBody(text: string): string {
  const t = text.trim();
  if (t.length <= BODY_PREVIEW) return t;
  return `${t.slice(0, BODY_PREVIEW)}…`;
}


export function readProxyError(res: { headers?: { get?: (name: string) => string | null } } | null | undefined): string | null {
  const raw = res?.headers?.get?.(PROXY_ERROR_HEADER);
  if (raw == null) return null;
  const value = String(raw).trim();
  // An empty header still means the proxy flagged an error.
  if (!value) return 'Unknown VPN proxy error';
  return value.length <= PROXY_ERROR_PREVIEW ? value : `${value.slice(0, PROXY_ERROR_PREVIEW)}…`;
}

/** Reported when the proxy refuses the X-Proxy-Key itself. */
export const PROXY_KEY_REJECTED = 'unauthorized, the VPN proxy rejected the X-Proxy-Key';


export function isProxyKeyRejection(status: number, bodyText: string): boolean {
  if (status !== 401 || !bodyText) return false;
  try {
    const j = JSON.parse(bodyText);
    return !!j && typeof j === 'object' && j.ok === false && j.error === 'unauthorized';
  } catch {
    return false;
  }
}

const GATEWAY_STATUSES = new Set([502, 503, 504]);

/** Message shown when the VPN proxy rejected the call: makes clear the client's server is not at fault. */
export function vpnProxyErrorMessage(proxyError: string): string {
  return `VPN proxy error: ${proxyError}. The request was stopped on the VPN side and did not reach the client's server.`;
}

/**
 * Network failures, timeouts, 408, 429 and 5xx are worth retrying; other 4xx are the DCC saying "no".
 * 401/403 are retried too: right after an API key is rotated the client's server rejects the old key
 * until it is updated, and those updates should still arrive once it is.
 * Errors raised by the VPN proxy are retried too: they are usually a tunnel or proxy outage.
 */
export function isRetryableResult(r: DccCallbackResult): boolean {
  if (r.outcome === 'network_error') return true;
  if (r.outcome !== 'http_error') return false;
  if (r.proxyError) return true;
  const s = r.httpStatus ?? 0;
  return s === 401 || s === 403 || s === 408 || s === 429 || s >= 500;
}

/**
 * Auth headers for a call to a client's server.
 */
export function buildDccAuthHeaders(apiKey: string | null | undefined, bodyText: string): Record<string, string> {
  if (apiKey) {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = createHmac('sha256', apiKey).update(`${timestamp}.${bodyText}`).digest('hex');
    return {
      'X-API-Key': apiKey,
      'X-Readi-Timestamp': timestamp,
      'X-Readi-Signature': `sha256=${signature}`,
    };
  }
  const authUser = process.env.DCC_AUTH_USERNAME ?? 'dcc';
  const authPass = process.env.DCC_AUTH_PASSWORD ?? 'dcc';
  return { Authorization: `Basic ${Buffer.from(`${authUser}:${authPass}`).toString('base64')}` };
}

/**
 * POSTs to a client's server. Never throws.
 *
 * `proxyKey` is set when the company has the VPN enabled: the call then carries `X-Proxy-Key` and `X-Destination-Url` (the full DCC URL of the call),
 * and an `x-proxy-error` response header is reported as a VPN-side failure.
 */
export async function sendDccRequest(
  url: string,
  path: string,
  body?: unknown,
  apiKey?: string | null,
  proxyKey?: string | null,
): Promise<DccCallbackResult> {
  const viaVpn = !!proxyKey;
  const vpnFlag = viaVpn ? { viaVpn: true } : {};

  try {
    await assertSafeCallbackUrl(url);
  } catch (err: any) {
    console.error(`[DCC] ${path} → blocked: ${err?.message}`);
    return { path, outcome: 'skipped', message: `Callback URL rejected: ${err?.message ?? 'unsafe address'}`, ...vpnFlag };
  }

  try {
    const bodyText = body !== undefined ? JSON.stringify(body) : '';
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildDccAuthHeaders(apiKey, bodyText),
        // With the VPN on, the proxy is told the full DCC URL (callback URL + path, or the status URL) of this call.
        ...(proxyKey ? { [PROXY_KEY_HEADER]: proxyKey, [DESTINATION_URL_HEADER]: url } : {}),
      },
      body: body !== undefined ? bodyText : undefined,
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    });

    const text = await res.text().catch(() => '');
    const responseBody = text ? truncateBody(text) : undefined;

    // The proxy flags its own failures with a header; whatever the status, the client never answered.
    const proxyError =
      readProxyError(res) ?? (viaVpn && isProxyKeyRejection(res.status, text) ? PROXY_KEY_REJECTED : null);
    if (proxyError) {
      console.error(`[DCC] ${path} → VPN proxy error (HTTP ${res.status}): ${proxyError}`);
      return {
        path,
        outcome: 'http_error',
        message: vpnProxyErrorMessage(proxyError),
        httpStatus: res.status,
        responseBody,
        viaVpn: true,
        proxyError,
      };
    }

    // redirect: 'manual' surfaces 3xx as a non-ok response (or opaque status 0 in some runtimes)
    if (!res.ok) {
      console.error(`[DCC] ${path} → HTTP ${res.status}: ${text.slice(0, 300)}`);
      return {
        path,
        outcome: 'http_error',
        message: res.status >= 300 && res.status < 400
          ? 'DCC redirected the request (not followed)'
          : viaVpn && GATEWAY_STATUSES.has(res.status)
            ? `No answer from the client's server through the VPN (HTTP ${res.status}). The VPN tunnel or the client's server may be down.`
            : 'DCC returned an error',
        httpStatus: res.status,
        responseBody,
        ...vpnFlag,
      };
    }

    console.info(`[DCC] ${path} → OK`);
    return { path, outcome: 'success', message: 'DCC accepted the callback', httpStatus: res.status, responseBody, ...vpnFlag };
  } catch (err: any) {
    const message = err?.message ?? String(err);
    console.error(`[DCC] ${path} → fetch error${viaVpn ? ' (via VPN proxy)' : ''}: ${message}`);
    return {
      path,
      outcome: 'network_error',
      message: viaVpn
        ? `Request through the VPN proxy failed: ${message}. The VPN proxy or tunnel may be unreachable.`
        : `Request failed: ${message}`,
      ...vpnFlag,
    };
  }
}
