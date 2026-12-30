/**
 * DCC VPN proxy: per-company settings, inbound X-Proxy-Key check (403), storing
 * X-Proxy-Source / X-Proxy-Event-Id on flight requests, and the proxy addresses from the DCC config.
 * Prisma, token encryption and the flight-request service are mocked.
 *
 * Run:  npm test -- dcc-vpn
 */

jest.mock('@/lib/prisma', () => ({
  prisma: {
    dcc_vpn_config: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
    dcc_client_endpoints: { findMany: jest.fn() },
    client: { findMany: jest.fn() },
    api_keys: { findUnique: jest.fn(), update: jest.fn() },
  },
}));
jest.mock('@/backend/utils/token-encryption', () => ({
  encryptToken: jest.fn((v: string) => `enc(${v})`),
  decryptToken: jest.fn((v: string) => v.replace(/^enc\(|\)$/g, '')),
}));
jest.mock('@/backend/services/mission/flight-request-service', () => ({
  hashApiKey: jest.fn((k: string) => `hash(${k})`),
  upsertFlightRequestByExternalId: jest.fn(),
  getFlightRequestsByExternalIds: jest.fn(),
  updateFlightRequestStatus: jest.fn(),
  deleteFlightRequest: jest.fn(),
  recordFlightRequestProxyMeta: jest.fn(),
}));

import { readFileSync } from 'fs';
import { join } from 'path';
import { NextRequest } from 'next/server';
import { decryptToken, encryptToken } from '@/backend/utils/token-encryption';
import { prisma } from '@/lib/prisma';
import * as frs from '@/backend/services/mission/flight-request-service';
import {
  cleanProxyHeader,
  DccVpnConfigError,
  getConfiguredProxyTargets,
  getDccVpnSettings,
  getDccVpnProxyKey,
  updateDccVpnSettings,
  validateNewCompanyVpn,
  verifyInboundProxyKey,
} from '@/backend/services/mission/dcc-vpn-service';
import { readProxyError } from '@/backend/services/mission/dcc-http';
import { requireApiKey } from '@/lib/auth/api-key-auth';
import { DELETE, POST } from '@/app/api/missions/route';

const db = prisma as any;

// Fake key (64 hex chars, same shape as the real ones). Never put a real proxy key in the repo.
const PROXY_KEY = 'f00dfeed0123456789abcdef0123456789abcdef0123456789abcdef00002b2d';
const vpnRow = (over: Record<string, unknown> = {}) => ({ enabled: true, proxy_key_encrypted: `enc(${PROXY_KEY})`, proxy_key_last4: PROXY_KEY.slice(-4), updated_at: new Date('2026-12-01T00:00:00Z'), ...over });
const apiKeyRow = { api_key_id: 3, fk_owner_id: 7, key_name: 'movyon', key_scope: 'missions', fk_client_id: 5, is_active: true, expires_at: null };

function req(url: string, method: string, headers: Record<string, string>, body?: unknown): NextRequest {
  return new NextRequest(`http://localhost${url}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

beforeEach(() => {
  jest.resetAllMocks();
  // Default DCC config: one client pointing at the proxy (callback + status on the same origin).
  db.dcc_client_endpoints.findMany.mockResolvedValue([
    { fk_client_id: 5, callback_url: 'https://vpn-proxy.theun1t.com/movyon/api', status_url: 'https://vpn-proxy.theun1t.com/movyon/status' },
  ]);
  db.client.findMany.mockResolvedValue([{ client_id: 5, client_name: 'Movyon' }]);
  (encryptToken as jest.Mock).mockImplementation((v: string) => `enc(${v})`);
  (decryptToken as jest.Mock).mockImplementation((v: string) => {
    if (v === 'corrupt') throw new Error('bad ciphertext');
    return v.replace(/^enc\(|\)$/g, '');
  });
  (frs.hashApiKey as jest.Mock).mockImplementation((k: string) => `hash(${k})`);
  db.api_keys.update.mockResolvedValue({});
  db.dcc_vpn_config.create.mockResolvedValue({});
  db.dcc_vpn_config.update.mockResolvedValue({});
});

describe('settings', () => {
  it('enabling without any key is refused', async () => {
    db.dcc_vpn_config.findUnique.mockResolvedValue(null);
    await expect(updateDccVpnSettings(7, { enabled: true })).rejects.toBeInstanceOf(DccVpnConfigError);
    await expect(updateDccVpnSettings(7, { enabled: true, proxyKey: '   ' })).rejects.toBeInstanceOf(DccVpnConfigError);
    expect(db.dcc_vpn_config.create).not.toHaveBeenCalled();
    expect(db.dcc_vpn_config.update).not.toHaveBeenCalled();
  });

  it('first save creates the row: key encrypted with its last 4; the plaintext is never persisted or returned', async () => {
    db.dcc_vpn_config.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(vpnRow());
    const s = await updateDccVpnSettings(7, { enabled: true, proxyKey: `  ${PROXY_KEY}  ` });
    expect(db.dcc_vpn_config.update).not.toHaveBeenCalled();
    const call = db.dcc_vpn_config.create.mock.calls[0][0];
    expect(call.data).toEqual({ fk_owner_id: 7, enabled: true, proxy_key_encrypted: `enc(${PROXY_KEY})`, proxy_key_last4: '2b2d' });
    // Outside its encrypted form the key appears nowhere in what is written.
    expect(JSON.stringify(call).split(`enc(${PROXY_KEY})`).join('')).not.toContain(PROXY_KEY);
    expect(s).toEqual({ enabled: true, has_key: true, key_last4: '2b2d', updated_at: '2026-12-01T00:00:00.000Z', proxy_urls: ['https://vpn-proxy.theun1t.com'] });
    expect(JSON.stringify(s)).not.toContain(PROXY_KEY);
  });

  it('a new key on an existing row updates it (no insert)', async () => {
    db.dcc_vpn_config.findUnique.mockResolvedValue(vpnRow());
    await updateDccVpnSettings(7, { enabled: true, proxyKey: 'new-proxy-key-9999' });
    expect(db.dcc_vpn_config.create).not.toHaveBeenCalled();
    const call = db.dcc_vpn_config.update.mock.calls[0][0];
    expect(call.where).toEqual({ fk_owner_id: 7 });
    expect(call.data).toMatchObject({ enabled: true, proxy_key_encrypted: 'enc(new-proxy-key-9999)', proxy_key_last4: '9999' });
  });

  it('regression: disable, then re-enable WITHOUT re-entering the key, updates the row and keeps the key', async () => {
    // Was an upsert: Postgres checked the CHECK constraint on the would-be INSERT row (enabled, no key) and failed.
    db.dcc_vpn_config.findUnique.mockResolvedValue(vpnRow({ enabled: false }));
    await updateDccVpnSettings(7, { enabled: false });
    await updateDccVpnSettings(7, { enabled: true, proxyKey: null });
    await updateDccVpnSettings(7, { enabled: true, proxyKey: '' });
    expect(db.dcc_vpn_config.create).not.toHaveBeenCalled();
    const datas = db.dcc_vpn_config.update.mock.calls.map(([arg]: any[]) => arg.data);
    expect(datas.map((d: any) => d.enabled)).toEqual([false, true, true]);
    for (const d of datas) {
      expect('proxy_key_encrypted' in d).toBe(false);
      expect('proxy_key_last4' in d).toBe(false);
    }
  });

  it.each([
    ['too short', 'abc'],
    ['contains a space', 'abcd efgh ijkl'],
    ['non-ASCII', 'clé-secrète-123'],
    ['too long', 'x'.repeat(513)],
  ])('rejects a key that is %s', async (_label, key) => {
    db.dcc_vpn_config.findUnique.mockResolvedValue(null);
    await expect(updateDccVpnSettings(7, { enabled: true, proxyKey: key })).rejects.toBeInstanceOf(DccVpnConfigError);
  });

  it('new company: VPN off needs nothing; VPN on needs a valid key', () => {
    expect(() => validateNewCompanyVpn({ enabled: false, proxyKey: null })).not.toThrow();
    expect(() => validateNewCompanyVpn({})).not.toThrow();
    expect(() => validateNewCompanyVpn({ enabled: true, proxyKey: PROXY_KEY })).not.toThrow();
    expect(() => validateNewCompanyVpn({ enabled: true, proxyKey: '' })).toThrow(DccVpnConfigError);
    expect(() => validateNewCompanyVpn({ enabled: true, proxyKey: null })).toThrow(DccVpnConfigError);
    expect(() => validateNewCompanyVpn({ enabled: true, proxyKey: 'has a space here' })).toThrow(DccVpnConfigError);
    expect(() => validateNewCompanyVpn({ enabled: true, proxyKey: 'short' })).toThrow(DccVpnConfigError);
  });

  it('a company without a row reads as disabled', async () => {
    db.dcc_vpn_config.findUnique.mockResolvedValue(null);
    expect(await getDccVpnSettings(7)).toMatchObject({ enabled: false, has_key: false, key_last4: null });
    expect(await getDccVpnProxyKey(7)).toBeNull();
  });

  it('outbound key only while enabled', async () => {
    db.dcc_vpn_config.findUnique.mockResolvedValueOnce(vpnRow()).mockResolvedValueOnce(vpnRow({ enabled: false }));
    expect(await getDccVpnProxyKey(7)).toBe(PROXY_KEY);
    expect(await getDccVpnProxyKey(7)).toBeNull();
  });

  it("proxy addresses come from the clients' DCC config: unique origins of callback + status URLs, active only", async () => {
    db.dcc_client_endpoints.findMany.mockResolvedValue([
      { fk_client_id: 5, callback_url: 'https://vpn-proxy.theun1t.com/a', status_url: 'https://vpn-proxy.theun1t.com/a/status' },
      { fk_client_id: 6, callback_url: 'https://vpn-proxy.theun1t.com/b', status_url: null },
      { fk_client_id: 7, callback_url: null, status_url: 'https://other-proxy.test:8443/s' },
      { fk_client_id: 8, callback_url: 'not a url', status_url: null },
    ]);
    db.client.findMany.mockResolvedValue([{ client_id: 5, client_name: 'Movyon' }, { client_id: 6, client_name: 'Beta' }]);
    expect(await getConfiguredProxyTargets(7)).toEqual([
      { origin: 'https://vpn-proxy.theun1t.com', clients: ['Movyon', 'Beta'] },
      { origin: 'https://other-proxy.test:8443', clients: ['Client #7'] },
    ]);
    expect(db.dcc_client_endpoints.findMany.mock.calls[0][0].where).toEqual({ fk_owner_id: 7, active: true });
  });

  it('no client config → no proxy addresses (nothing hard-coded)', async () => {
    db.dcc_client_endpoints.findMany.mockResolvedValue([]);
    db.dcc_vpn_config.findUnique.mockResolvedValue(vpnRow());
    expect((await getDccVpnSettings(7)).proxy_urls).toEqual([]);
  });
});

describe('verifyInboundProxyKey', () => {
  it('not required when the VPN is off or not configured', async () => {
    db.dcc_vpn_config.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(vpnRow({ enabled: false }));
    expect(await verifyInboundProxyKey(7, null)).toEqual({ required: false });
    expect(await verifyInboundProxyKey(7, 'anything')).toEqual({ required: false });
  });

  it('missing / blank / wrong / right key', async () => {
    db.dcc_vpn_config.findUnique.mockResolvedValue(vpnRow());
    expect(await verifyInboundProxyKey(7, null)).toEqual({ required: true, ok: false, reason: 'missing' });
    expect(await verifyInboundProxyKey(7, '  ')).toEqual({ required: true, ok: false, reason: 'missing' });
    expect(await verifyInboundProxyKey(7, `${PROXY_KEY}x`)).toEqual({ required: true, ok: false, reason: 'invalid' });
    expect(await verifyInboundProxyKey(7, PROXY_KEY.toUpperCase())).toEqual({ required: true, ok: false, reason: 'invalid' });
    expect(await verifyInboundProxyKey(7, PROXY_KEY)).toEqual({ required: true, ok: true });
    expect(await verifyInboundProxyKey(7, ` ${PROXY_KEY} `)).toEqual({ required: true, ok: true });
  });

  it('an undecryptable stored key rejects instead of throwing', async () => {
    db.dcc_vpn_config.findUnique.mockResolvedValue(vpnRow({ proxy_key_encrypted: 'corrupt' }));
    expect(await verifyInboundProxyKey(7, PROXY_KEY)).toEqual({ required: true, ok: false, reason: 'not_configured' });
  });
});

describe('helpers', () => {
  it('cleanProxyHeader trims, caps the length and maps blank to null', () => {
    expect(cleanProxyHeader(' movyon ', 100)).toBe('movyon');
    expect(cleanProxyHeader('', 100)).toBeNull();
    expect(cleanProxyHeader(null, 100)).toBeNull();
    expect(cleanProxyHeader('x'.repeat(300), 255)).toHaveLength(255);
  });

  it('readProxyError reads the header case-insensitively and tolerates missing headers', () => {
    expect(readProxyError({ headers: new Headers({ 'X-Proxy-Error': 'proxy rejected the system' }) })).toBe('proxy rejected the system');
    expect(readProxyError({ headers: new Headers() })).toBeNull();
    expect(readProxyError({} as any)).toBeNull();
    expect(readProxyError({ headers: new Headers({ 'x-proxy-error': ' ' }) })).toBe('Unknown VPN proxy error');
  });
});

describe('requireApiKey with the VPN layer', () => {
  beforeEach(() => db.api_keys.findUnique.mockResolvedValue(apiKeyRow));

  it('companies without the VPN work exactly as before (no proxy meta)', async () => {
    db.dcc_vpn_config.findUnique.mockResolvedValue(null);
    const { session, error } = await requireApiKey(req('/api/missions', 'POST', { 'X-API-KEY': 'k' }));
    expect(error).toBeNull();
    expect(session).toMatchObject({ owner_id: 7, client_id: 5, proxy: null });
  });

  it('VPN company without X-Proxy-Key → 403', async () => {
    db.dcc_vpn_config.findUnique.mockResolvedValue(vpnRow());
    const { session, error } = await requireApiKey(req('/api/missions', 'POST', { 'X-API-KEY': 'k' }));
    expect(session).toBeNull();
    expect(error!.status).toBe(403);
    expect((await error!.json()).error).toMatch(/Missing X-Proxy-Key/);
    expect(db.api_keys.update).not.toHaveBeenCalled();
  });

  it('VPN company with a wrong X-Proxy-Key → 403', async () => {
    db.dcc_vpn_config.findUnique.mockResolvedValue(vpnRow());
    const { error } = await requireApiKey(req('/api/missions', 'POST', { 'X-API-KEY': 'k', 'X-Proxy-Key': 'wrong-key-123' }));
    expect(error!.status).toBe(403);
    expect((await error!.json()).error).toMatch(/Invalid X-Proxy-Key/);
  });

  it('an invalid API key is still 401 before any VPN check', async () => {
    db.api_keys.findUnique.mockResolvedValue(null);
    const { error } = await requireApiKey(req('/api/missions', 'POST', { 'X-API-KEY': 'nope', 'X-Proxy-Key': PROXY_KEY }));
    expect(error!.status).toBe(401);
    expect(db.dcc_vpn_config.findUnique).not.toHaveBeenCalled();
  });

  it('VPN company with the right key passes and exposes X-Proxy-Source / X-Proxy-Event-Id', async () => {
    db.dcc_vpn_config.findUnique.mockResolvedValue(vpnRow());
    const { session, error } = await requireApiKey(req('/api/missions', 'POST', {
      'X-API-KEY': 'k', 'x-proxy-key': PROXY_KEY, 'X-Proxy-Source': 'movyon', 'X-Proxy-Event-Id': 'aad342fsdcs',
    }));
    expect(error).toBeNull();
    expect(session!.proxy).toEqual({ source: 'movyon', eventId: 'aad342fsdcs' });
  });

  it('VPN company: proxy headers are optional', async () => {
    db.dcc_vpn_config.findUnique.mockResolvedValue(vpnRow());
    const { session } = await requireApiKey(req('/api/missions', 'POST', { 'X-API-KEY': 'k', 'X-Proxy-Key': PROXY_KEY }));
    expect(session!.proxy).toEqual({ source: null, eventId: null });
  });
});

describe('/api/missions stores the proxy headers', () => {
  const vpnHeaders = { 'X-API-KEY': 'k', 'X-Proxy-Key': PROXY_KEY, 'X-Proxy-Source': 'movyon', 'X-Proxy-Event-Id': 'aad342fsdcs' };
  const waypoint = { type: 'Point', coordinates: [12.5, 41.9] };

  beforeEach(() => {
    db.api_keys.findUnique.mockResolvedValue(apiKeyRow);
    db.dcc_vpn_config.findUnique.mockResolvedValue(vpnRow());
    (frs.upsertFlightRequestByExternalId as jest.Mock).mockResolvedValue({ request_id: 11, created: true, dcc_status: 'NEW' });
  });

  it('POST batch: every mission gets the source and event id', async () => {
    const res = await POST(req('/api/missions', 'POST', vpnHeaders, { type: 'ON-DEMAND', missions: [{ missionId: 'A', waypoint }, { missionId: 'B', waypoint }] }));
    expect(res.status).toBe(200);
    const calls = (frs.upsertFlightRequestByExternalId as jest.Mock).mock.calls;
    expect(calls).toHaveLength(2);
    for (const [input] of calls) expect(input).toMatchObject({ proxy_source: 'movyon', proxy_event_id: 'aad342fsdcs', owner_id: 7 });
  });

  it('POST single (legacy format) stores them too', async () => {
    await POST(req('/api/missions', 'POST', vpnHeaders, { missionId: 'A', waypoint }));
    expect((frs.upsertFlightRequestByExternalId as jest.Mock).mock.calls[0][0]).toMatchObject({ proxy_source: 'movyon', proxy_event_id: 'aad342fsdcs' });
  });

  describe('area requests (GeoJSON Polygon)', () => {
    const polygon = { type: 'Polygon', coordinates: [[[12.49, 41.9, 60], [12.5, 41.9, 60], [12.5, 41.91, 60], [12.49, 41.9, 60]]] };

    it('batch and single format pass the polygon on unchanged, also mixed with points', async () => {
      const batch = await POST(req('/api/missions', 'POST', vpnHeaders, { missions: [{ missionId: 'A', waypoint: polygon }, { missionId: 'B', waypoint }] }));
      expect(batch.status).toBe(200);
      expect((await POST(req('/api/missions', 'POST', vpnHeaders, { missionId: 'C', waypoint: polygon }))).status).toBe(200);
      const sent = (frs.upsertFlightRequestByExternalId as jest.Mock).mock.calls.map(([i]) => i.waypoint);
      expect(sent).toEqual([polygon, waypoint, polygon]);
    });

    it.each(['content/docs', 'src/locales/docs/it'])('the sample request in %s is accepted', async (dir) => {
      const mdx = readFileSync(join(process.cwd(), dir, 'business-logic/dcc-integration.mdx'), 'utf8');
      const body = [...mdx.matchAll(/```json\r?\n([\s\S]*?)```/g)].map((x) => JSON.parse(x[1])).find((j) => j.missions?.[0]?.waypoint);
      const res = await POST(req('/api/missions', 'POST', vpnHeaders, body));
      expect(res.status).toBe(200);
      const sent = (frs.upsertFlightRequestByExternalId as jest.Mock).mock.calls.map(([i]) => i.waypoint.type);
      expect(sent).toEqual(['Point', 'Polygon']);
    });

    it('an invalid polygon refuses the whole batch with 400 and says why', async () => {
      const open = { type: 'Polygon', coordinates: [polygon.coordinates[0].slice(0, 3).concat([[12.4, 41.8, 60]])] };
      const res = await POST(req('/api/missions', 'POST', vpnHeaders, { missions: [{ missionId: 'A', waypoint: polygon }, { missionId: 'B', waypoint: open }] }));
      expect(res.status).toBe(400);
      expect(JSON.stringify(await res.json())).toMatch(/first and last polygon positions/);
      const wrongType = await POST(req('/api/missions', 'POST', vpnHeaders, { missionId: 'A', waypoint: { type: 'Circle', coordinates: [1, 2] } }));
      expect(wrongType.status).toBe(400);
      expect(JSON.stringify(await wrongType.json())).toMatch(/Point.* or .*Polygon/);
      expect((await POST(req('/api/missions', 'POST', vpnHeaders, { missionId: 'A' }))).status).toBe(400);
      expect(frs.upsertFlightRequestByExternalId).not.toHaveBeenCalled();
    });
  });

  it('POST without the proxy key is rejected with 403 and creates nothing', async () => {
    const { 'X-Proxy-Key': _omit, ...noKey } = vpnHeaders;
    const res = await POST(req('/api/missions', 'POST', noKey, { missionId: 'A', waypoint }));
    expect(res.status).toBe(403);
    expect(frs.upsertFlightRequestByExternalId).not.toHaveBeenCalled();
  });

  it('non-VPN company: nothing proxy-related is stored', async () => {
    db.dcc_vpn_config.findUnique.mockResolvedValue(null);
    await POST(req('/api/missions', 'POST', { 'X-API-KEY': 'k', 'X-Proxy-Source': 'spoofed' }, { missionId: 'A', waypoint }));
    expect((frs.upsertFlightRequestByExternalId as jest.Mock).mock.calls[0][0]).toMatchObject({ proxy_source: null, proxy_event_id: null });
  });

  it('DELETE: cancelled requests get the source and event id of the cancellation', async () => {
    (frs.getFlightRequestsByExternalIds as jest.Mock).mockResolvedValue([
      { request_id: 21, external_mission_id: 'A', dcc_status: 'NEW' },
      { request_id: 22, external_mission_id: 'B', dcc_status: 'ACKNOWLEDGED' },
    ]);
    (frs.recordFlightRequestProxyMeta as jest.Mock).mockResolvedValue(undefined);
    const res = await DELETE(req('/api/missions', 'DELETE', vpnHeaders, { missionIds: ['A', 'B'] }));
    expect(res.status).toBe(200);
    expect(frs.recordFlightRequestProxyMeta).toHaveBeenCalledWith([21, 22], 7, { proxy_source: 'movyon', proxy_event_id: 'aad342fsdcs' });
  });

  it('DELETE still succeeds if storing the proxy headers fails', async () => {
    (frs.getFlightRequestsByExternalIds as jest.Mock).mockResolvedValue([{ request_id: 21, external_mission_id: 'A', dcc_status: 'NEW' }]);
    (frs.recordFlightRequestProxyMeta as jest.Mock).mockRejectedValue(new Error('db down'));
    const res = await DELETE(req('/api/missions', 'DELETE', vpnHeaders, { missionIds: ['A'] }));
    expect(res.status).toBe(200);
  });

  it('DELETE for a non-VPN company does not touch the proxy columns', async () => {
    db.dcc_vpn_config.findUnique.mockResolvedValue(null);
    (frs.getFlightRequestsByExternalIds as jest.Mock).mockResolvedValue([{ request_id: 21, external_mission_id: 'A', dcc_status: 'NEW' }]);
    await DELETE(req('/api/missions', 'DELETE', { 'X-API-KEY': 'k' }, { missionIds: ['A'] }));
    expect(frs.recordFlightRequestProxyMeta).not.toHaveBeenCalled();
  });
});
