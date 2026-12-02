import { prisma } from '@/lib/prisma';
import { hashApiKey } from '@/backend/services/mission/flight-request-service';
import {
  cleanProxyHeader,
  PROXY_EVENT_ID_MAX,
  PROXY_SOURCE_MAX,
  verifyInboundProxyKey,
} from '@/backend/services/mission/dcc-vpn-service';
import { NextRequest, NextResponse } from 'next/server';

/** Headers added by the VPN proxy to requests it forwards (only for companies with the VPN on). */
export interface ProxyRequestMeta {
  /** X-Proxy-Source, e.g. "movyon" */
  source: string | null;
  /** X-Proxy-Event-Id */
  eventId: string | null;
}

export interface ApiKeySession {
  api_key_id: number;
  owner_id: number;
  key_name: string;
  key_scope: string;
  client_id: number | null;
  /** Set when the company has the VPN enabled (the request then passed the X-Proxy-Key check). */
  proxy: ProxyRequestMeta | null;
}

export interface ApiKeyAuthResult {
  session: ApiKeySession | null;
  error: NextResponse | null;
}

const PROXY_KEY_ERRORS = {
  missing: 'Missing X-Proxy-Key header. Requests for this company must come through the VPN proxy.',
  invalid: 'Invalid X-Proxy-Key header.',
  not_configured: 'The VPN proxy is not configured correctly for this company. Contact the administrator.',
} as const;

export async function requireApiKey(req: NextRequest): Promise<ApiKeyAuthResult> {
  const rawKey = req.headers.get('X-API-KEY') ?? req.headers.get('x-api-key');

  if (!rawKey) {
    return {
      session: null,
      error: NextResponse.json(
        { code: 0, status: 'ERROR', error: 'Missing X-API-KEY header' },
        { status: 401 }
      ),
    };
  }

  const keyHash = hashApiKey(rawKey);

  const data = await prisma.api_keys.findUnique({
    where: { key_value: keyHash },
    select: {
      api_key_id: true,
      fk_owner_id: true,
      key_name: true,
      key_scope: true,
      fk_client_id: true,
      is_active: true,
      expires_at: true,
    },
  });

  if (!data) {
    return {
      session: null,
      error: NextResponse.json(
        { code: 0, status: 'ERROR', error: 'Invalid API key' },
        { status: 401 }
      ),
    };
  }

  if (!data.is_active) {
    return {
      session: null,
      error: NextResponse.json(
        { code: 0, status: 'ERROR', error: 'This API key has been revoked. Generate a new key from the Security Settings page.' },
        { status: 403 }
      ),
    };
  }

  if (data.expires_at && new Date(data.expires_at) < new Date()) {
    return {
      session: null,
      error: NextResponse.json(
        {
          code: 0,
          status: 'ERROR',
          error: `This API key expired on ${new Date(data.expires_at).toISOString().slice(0, 10)}. Generate a new key from the Security Settings page.`,
        },
        { status: 403 }
      ),
    };
  }

  // VPN layer: a company with the VPN enabled only accepts requests that came through the proxy.
  const vpn = await verifyInboundProxyKey(data.fk_owner_id, req.headers.get('x-proxy-key'));
  if (vpn.required && !vpn.ok) {
    console.warn(`[API key auth] owner ${data.fk_owner_id}, key ${data.api_key_id}: X-Proxy-Key ${vpn.reason}`);
    return {
      session: null,
      error: NextResponse.json(
        { code: 0, status: 'ERROR', error: PROXY_KEY_ERRORS[vpn.reason] },
        { status: 403 }
      ),
    };
  }

  // Fire-and-forget last_used_at update
  prisma.api_keys
    .update({ where: { api_key_id: data.api_key_id }, data: { last_used_at: new Date() } })
    .then(() => {})
    .catch(() => {});

  return {
    session: {
      api_key_id: data.api_key_id,
      owner_id:   data.fk_owner_id,
      key_name:   data.key_name,
      key_scope:  data.key_scope,
      client_id:  data.fk_client_id,
      proxy: vpn.required
        ? {
            source:  cleanProxyHeader(req.headers.get('x-proxy-source'), PROXY_SOURCE_MAX),
            eventId: cleanProxyHeader(req.headers.get('x-proxy-event-id'), PROXY_EVENT_ID_MAX),
          }
        : null,
    },
    error: null,
  };
}
