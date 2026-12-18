/**
 * Per-client DCC integrations: mission scope (external / internal / all), API key
 * issuing + signing, endpoint resolution, scoped callbacks, status updates and the
 * retry outbox. Prisma, fetch, SSRF check and token encryption are mocked.
 *
 * Run:  npm test -- dcc-integrations
 */

jest.mock('@/lib/prisma', () => ({
  prisma: {
    client: { findFirst: jest.fn(), findMany: jest.fn() },
    dcc_client_endpoints: { findUnique: jest.fn(), findMany: jest.fn(), upsert: jest.fn(), updateMany: jest.fn(), deleteMany: jest.fn() },
    dcc_callback_outbox: { create: jest.fn(), findMany: jest.fn(), update: jest.fn(), updateMany: jest.fn(), findFirst: jest.fn() },
    pilot_mission: { findUnique: jest.fn() },
    flight_requests: { findFirst: jest.fn() },
    dcc_vpn_config: { findUnique: jest.fn() },
  },
}));
jest.mock('@/backend/utils/token-encryption', () => ({
  encryptToken: jest.fn((v: string) => `enc(${v})`),
  decryptToken: jest.fn((v: string) => {
    if (v === 'corrupt') throw new Error('bad ciphertext');
    return v.replace(/^enc\(|\)$/g, '');
  }),
}));
jest.mock('@/lib/safe-url', () => ({ assertSafeCallbackUrl: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@/backend/services/auditLog/audit-log', () => ({ logEvent: jest.fn() }));

import { createHmac } from 'crypto';
import { decryptToken, encryptToken } from '@/backend/utils/token-encryption';
import { assertSafeCallbackUrl } from '@/lib/safe-url';
import { prisma } from '@/lib/prisma';
import { buildDccAuthHeaders, isRetryableResult } from '@/backend/services/mission/dcc-http';
import { resolveDccEndpoint, scopeAllows } from '@/backend/services/mission/dcc-settings-service';
import {
  listClientEndpoints,
  notifyClientMissionStatus,
  rotateClientEndpointKey,
  upsertClientEndpoint,
} from '@/backend/services/mission/dcc-client-status-service';
import {
  notifyDccBulkCancellation,
  notifyDccExecutionForRequest,
  notifyDccMissionCreation,
} from '@/backend/services/mission/dcc-callback-service';
import { processDccOutbox, resendDccOutboxItem } from '@/backend/services/mission/dcc-outbox-service';

const db = prisma as any;
const fetchMock = jest.fn();
(global as any).fetch = fetchMock;

const endpoint = (over: Record<string, unknown> = {}) => ({
  callback_url: 'https://dcc.client-a.test/api',
  status_url: 'https://dcc.client-a.test/status',
  active: true,
  mission_scope: 'ALL',
  api_key_encrypted: 'enc(dcckey_secret1)',
  ...over,
});

beforeEach(() => {
  jest.resetAllMocks();
  (encryptToken as jest.Mock).mockImplementation((v: string) => `enc(${v})`);
  (decryptToken as jest.Mock).mockImplementation((v: string) => {
    if (v === 'corrupt') throw new Error('bad ciphertext');
    return v.replace(/^enc\(|\)$/g, '');
  });
  (assertSafeCallbackUrl as jest.Mock).mockResolvedValue(undefined);
  fetchMock.mockResolvedValue({ ok: true, status: 200, text: async () => '' });
  db.dcc_callback_outbox.create.mockResolvedValue({});
});

describe('scopeAllows', () => {
  it.each([
    ['ALL', 'EXTERNAL', true],
    ['ALL', 'INTERNAL', true],
    ['EXTERNAL', 'EXTERNAL', true],
    ['EXTERNAL', 'INTERNAL', false],
    ['INTERNAL', 'INTERNAL', true],
    ['INTERNAL', 'EXTERNAL', false],
    ['garbage', 'EXTERNAL', false],
    ['', 'INTERNAL', false],
  ])('scope %s + origin %s → %s', (scope, origin, expected) => {
    expect(scopeAllows(scope, origin as any)).toBe(expected);
  });
});

describe('buildDccAuthHeaders', () => {
  it('sends the key and a verifiable HMAC signature when a key exists', () => {
    const h = buildDccAuthHeaders('dcckey_secret1', '{"a":1}');
    expect(h['X-API-Key']).toBe('dcckey_secret1');
    const expected = createHmac('sha256', 'dcckey_secret1').update(`${h['X-Readi-Timestamp']}.{"a":1}`).digest('hex');
    expect(h['X-Readi-Signature']).toBe(`sha256=${expected}`);
    expect(h.Authorization).toBeUndefined();
  });

  it('signs an empty body (calls without a body)', () => {
    const h = buildDccAuthHeaders('k', '');
    const expected = createHmac('sha256', 'k').update(`${h['X-Readi-Timestamp']}.`).digest('hex');
    expect(h['X-Readi-Signature']).toBe(`sha256=${expected}`);
  });

  it('falls back to Basic auth for integrations without a key', () => {
    const h = buildDccAuthHeaders(null, 'x');
    expect(h.Authorization).toMatch(/^Basic /);
    expect(h['X-API-Key']).toBeUndefined();
  });
});

describe('resolveDccEndpoint', () => {
  it('refuses a mission with no client (no org-wide fallback)', async () => {
    const r = await resolveDccEndpoint(1, null, 'INTERNAL');
    expect(r.ok).toBe(false);
    expect(db.dcc_client_endpoints.findUnique).not.toHaveBeenCalled();
  });

  it('refuses when the client has no integration', async () => {
    db.dcc_client_endpoints.findUnique.mockResolvedValue(null);
    expect((await resolveDccEndpoint(1, 5, 'EXTERNAL')).ok).toBe(false);
  });

  it('refuses an inactive integration or one without a callback URL', async () => {
    db.dcc_client_endpoints.findUnique.mockResolvedValueOnce(endpoint({ active: false }));
    expect((await resolveDccEndpoint(1, 5, 'EXTERNAL')).ok).toBe(false);
    db.dcc_client_endpoints.findUnique.mockResolvedValueOnce(endpoint({ callback_url: null }));
    expect((await resolveDccEndpoint(1, 5, 'EXTERNAL')).ok).toBe(false);
  });

  it('refuses a mission outside the integration scope', async () => {
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint({ mission_scope: 'INTERNAL' }));
    const r = await resolveDccEndpoint(1, 5, 'EXTERNAL');
    expect(r.ok).toBe(false);
    expect((r as any).reason).toMatch(/internal/);
  });

  it('returns the URL and the decrypted key', async () => {
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint());
    const r = await resolveDccEndpoint(1, 5, 'EXTERNAL');
    expect(r).toEqual({ ok: true, endpoint: { url: 'https://dcc.client-a.test/api', apiKey: 'dcckey_secret1', proxyKey: null } });
  });

  it('works for a legacy integration with no key', async () => {
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint({ api_key_encrypted: null }));
    const r = await resolveDccEndpoint(1, 5, 'INTERNAL');
    expect(r).toMatchObject({ ok: true, endpoint: { apiKey: null } });
  });

  it('looks the integration up by owner AND client (no cross-owner leakage)', async () => {
    db.dcc_client_endpoints.findUnique.mockResolvedValue(null);
    await resolveDccEndpoint(7, 5, 'INTERNAL');
    expect(db.dcc_client_endpoints.findUnique.mock.calls[0][0].where).toEqual({
      fk_owner_id_fk_client_id: { fk_owner_id: 7, fk_client_id: 5 },
    });
  });
});

describe('upsertClientEndpoint / rotate', () => {
  it('returns null for a client outside the owner', async () => {
    db.client.findFirst.mockResolvedValue(null);
    expect(await upsertClientEndpoint(1, 99, { callbackUrl: 'https://x.test' }, true)).toBeNull();
    expect(db.dcc_client_endpoints.upsert).not.toHaveBeenCalled();
  });

  it('issues a key on creation: encrypted in the DB, last 6 stored, plaintext returned once; scope defaults to ALL', async () => {
    db.client.findFirst.mockResolvedValue({ client_id: 5 });
    db.dcc_client_endpoints.findUnique.mockResolvedValue(null);
    const r = await upsertClientEndpoint(1, 5, { callbackUrl: 'https://x.test' }, true);
    expect(r?.created).toBe(true);
    expect(r?.apiKey).toMatch(/^dcckey_[0-9a-f]{48}$/);
    const call = db.dcc_client_endpoints.upsert.mock.calls[0][0];
    expect(call.create.api_key_encrypted).toBe(`enc(${r!.apiKey})`);
    expect(call.create.api_key_last6).toBe(r!.apiKey!.slice(-6));
    expect(call.create.mission_scope).toBe('ALL');
    expect(JSON.stringify(call)).not.toContain(`"${r!.apiKey}"`); // plaintext never persisted
  });

  it('does NOT regenerate the key when editing an integration that already has one', async () => {
    db.client.findFirst.mockResolvedValue({ client_id: 5 });
    db.dcc_client_endpoints.findUnique.mockResolvedValue({ id: 1, api_key_encrypted: 'enc(old)' });
    const r = await upsertClientEndpoint(1, 5, { missionScope: 'EXTERNAL' }, true);
    expect(r).toEqual({ created: false, apiKey: null });
    const call = db.dcc_client_endpoints.upsert.mock.calls[0][0];
    expect(call.update.api_key_encrypted).toBeUndefined();
    expect(call.update.mission_scope).toBe('EXTERNAL');
  });

  it('issues a key to a legacy integration that has none', async () => {
    db.client.findFirst.mockResolvedValue({ client_id: 5 });
    db.dcc_client_endpoints.findUnique.mockResolvedValue({ id: 1, api_key_encrypted: null });
    const r = await upsertClientEndpoint(1, 5, { callbackUrl: 'https://x.test' }, true);
    expect(r?.created).toBe(false);
    expect(r?.apiKey).toBeTruthy();
  });

  it('leaves untouched fields alone on update (undefined) and clears with null', async () => {
    db.client.findFirst.mockResolvedValue({ client_id: 5 });
    db.dcc_client_endpoints.findUnique.mockResolvedValue({ id: 1, api_key_encrypted: 'enc(k)' });
    await upsertClientEndpoint(1, 5, { statusUrl: null }, true);
    const u = db.dcc_client_endpoints.upsert.mock.calls[0][0].update;
    expect(u.status_url).toBeNull();
    expect('callback_url' in u).toBe(false);
  });

  it('rotate returns a new key whose last 6 are stored, and null when there is no integration', async () => {
    db.dcc_client_endpoints.updateMany.mockResolvedValueOnce({ count: 1 });
    const r = await rotateClientEndpointKey(1, 5);
    expect(r!.last6).toBe(r!.apiKey.slice(-6));
    expect(db.dcc_client_endpoints.updateMany.mock.calls[0][0].where).toEqual({ fk_owner_id: 1, fk_client_id: 5 });
    db.dcc_client_endpoints.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await rotateClientEndpointKey(1, 99)).toBeNull();
  });

  it('list never exposes the encrypted key and tolerates a missing scope', async () => {
    db.dcc_client_endpoints.findMany.mockResolvedValue([
      { id: 1, fk_client_id: 5, status_url: null, callback_url: 'https://x.test', mission_scope: undefined, api_key_encrypted: 'enc(k)', api_key_last6: 'abc123', active: true },
    ]);
    db.client.findMany.mockResolvedValue([{ client_id: 5, client_name: 'Acme' }]);
    const [row] = await listClientEndpoints(1);
    expect(row.mission_scope).toBe('ALL');
    expect(row.api_key_last6).toBe('abc123');
    expect(JSON.stringify(row)).not.toContain('enc(');
  });
});

describe('scoped DCC callbacks', () => {
  it('external request (client key) is skipped when the integration is INTERNAL only', async () => {
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint({ mission_scope: 'INTERNAL' }));
    const r = await notifyDccExecutionForRequest(1, 'M-1', 5);
    expect(r.outcome).toBe('skipped');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.dcc_callback_outbox.create).not.toHaveBeenCalled(); // skipped is never queued for retry
  });

  it('external request is sent with the key + signature when scope allows', async () => {
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint({ mission_scope: 'EXTERNAL' }));
    const r = await notifyDccExecutionForRequest(1, 'M-1', 5);
    expect(r.outcome).toBe('success');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://dcc.client-a.test/api/dcc/missions/M-1/execution');
    expect(init.headers['X-API-Key']).toBe('dcckey_secret1');
    expect(init.headers['X-Readi-Signature']).toMatch(/^sha256=[0-9a-f]{64}$/);
  });

  it('trailing slash on the callback URL does not double the slash', async () => {
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint({ callback_url: 'https://dcc.client-a.test/api/' }));
    await notifyDccExecutionForRequest(1, 'M-1', 5);
    expect(fetchMock.mock.calls[0][0]).toBe('https://dcc.client-a.test/api/dcc/missions/M-1/execution');
  });

  it('internal mission creation is skipped for an EXTERNAL-only integration, sent for INTERNAL and ALL', async () => {
    const payload = { type: 'ON-DEMAND', missions: [{ missionId: 'A', startDateTime: 'x' }] };
    db.dcc_client_endpoints.findUnique.mockResolvedValueOnce(endpoint({ mission_scope: 'EXTERNAL' }));
    expect((await notifyDccMissionCreation(1, payload, 5)).outcome).toBe('skipped');
    db.dcc_client_endpoints.findUnique.mockResolvedValueOnce(endpoint({ mission_scope: 'INTERNAL' }));
    expect((await notifyDccMissionCreation(1, payload, 5)).outcome).toBe('success');
    db.dcc_client_endpoints.findUnique.mockResolvedValueOnce(endpoint({ mission_scope: 'ALL' }));
    expect((await notifyDccMissionCreation(1, payload, 5)).outcome).toBe('success');
  });

  it('a mission with no client sends nothing and does not throw (cancel + create)', async () => {
    expect((await notifyDccMissionCreation(1, { type: 'ON-DEMAND', missions: [] }, null)).outcome).toBe('skipped');
    expect((await notifyDccBulkCancellation(1, ['A'], undefined)).outcome).toBe('skipped');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a failing client is queued for retry and its key is not leaked into the queue', async () => {
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint());
    fetchMock.mockResolvedValue({ ok: false, status: 503, text: async () => 'down' });
    const r = await notifyDccExecutionForRequest(1, 'M-1', 5);
    expect(r.outcome).toBe('http_error');
    const row = db.dcc_callback_outbox.create.mock.calls[0][0].data;
    expect(row.status).toBe('PENDING');
    expect(row.strict).toBe(true);
    expect(JSON.stringify(row)).not.toContain('dcckey_');
  });

  it('a corrupt stored key does not throw out of the notifier', async () => {
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint({ api_key_encrypted: 'corrupt' }));
    const r = await notifyDccExecutionForRequest(1, 'M-1', 5);
    expect(r.outcome).toBe('network_error');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('notifyClientMissionStatus scope', () => {
  const mission = { fk_owner_id: 1, fk_client_id: 5, fk_planning_id: 10, mission_code: 'OP-1', mission_name: 'N', scheduled_start: null, actual_start: null, actual_end: null, abort_reason: 'wind' };

  it('external mission (flight request linked) is skipped for INTERNAL-only', async () => {
    db.pilot_mission.findUnique.mockResolvedValue(mission);
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint({ mission_scope: 'INTERNAL' }));
    db.flight_requests.findFirst.mockResolvedValue({ external_mission_id: 'EXT-1' });
    await notifyClientMissionStatus(1, 'IN_PROGRESS');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('internal mission is skipped for EXTERNAL-only (both URLs)', async () => {
    db.pilot_mission.findUnique.mockResolvedValue({ ...mission, fk_planning_id: null });
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint({ mission_scope: 'EXTERNAL' }));
    await notifyClientMissionStatus(1, 'COMPLETED');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('internal mission: status URL gets the simple payload AND the callback URL gets the DCC call, both with the key', async () => {
    db.pilot_mission.findUnique.mockResolvedValue({ ...mission, fk_planning_id: null });
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint({ mission_scope: 'INTERNAL' }));
    await notifyClientMissionStatus(1, 'ABORTED');
    const calls = fetchMock.mock.calls;
    const cb = calls.find((c: any[]) => c[0] === 'https://dcc.client-a.test/api/dcc/missions/OP-1/termination');
    const st = calls.find((c: any[]) => c[0] === 'https://dcc.client-a.test/status');
    expect(cb).toBeTruthy();
    expect(JSON.parse(cb![1].body)).toEqual({ result: 0, note: 'wind' });
    expect(cb![1].headers['X-API-Key']).toBe('dcckey_secret1');
    expect(st![1].headers['X-API-Key']).toBe('dcckey_secret1');
    expect(JSON.parse(st![1].body)).toMatchObject({ missionId: 'OP-1', status: 'ABORTED', note: 'wind' });
  });

  it.each([
    ['IN_PROGRESS', '/dcc/missions/OP-1/execution', undefined],
    ['COMPLETED', '/dcc/missions/OP-1/termination', { result: 1, note: '' }],
  ])('internal %s with ONLY a callback URL reaches the client in DCC format', async (status, path, body) => {
    db.pilot_mission.findUnique.mockResolvedValue({ ...mission, fk_planning_id: null, abort_reason: null });
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint({ status_url: null, mission_scope: 'INTERNAL' }));
    await notifyClientMissionStatus(1, status as any);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://dcc.client-a.test/api' + path);
    expect(init.body === undefined ? undefined : JSON.parse(init.body)).toEqual(body);
  });

  it('PLANNED / CANCELLED have no DCC-format equivalent and send nothing to the callback URL', async () => {
    db.pilot_mission.findUnique.mockResolvedValue({ ...mission, fk_planning_id: null });
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint({ status_url: null }));
    await notifyClientMissionStatus(1, 'PLANNED');
    await notifyClientMissionStatus(1, 'CANCELLED');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('external missions are NOT repeated on the callback URL from the board (flight-request flow owns them)', async () => {
    db.pilot_mission.findUnique.mockResolvedValue(mission);
    db.flight_requests.findFirst.mockResolvedValue({ external_mission_id: 'EXT-1' });
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint({ mission_scope: 'ALL' }));
    await notifyClientMissionStatus(1, 'COMPLETED');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('https://dcc.client-a.test/status');
  });

  it('a failing status URL does not stop the callback call, and a failing callback is queued for retry', async () => {
    db.pilot_mission.findUnique.mockResolvedValue({ ...mission, fk_planning_id: null });
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint());
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith('/execution') ? { ok: false, status: 503, text: async () => '' } : { ok: true, status: 200, text: async () => '' });
    await notifyClientMissionStatus(1, 'IN_PROGRESS');
    expect(db.dcc_callback_outbox.create).toHaveBeenCalledTimes(1);
    expect(db.dcc_callback_outbox.create.mock.calls[0][0].data.path).toBe('/dcc/missions/OP-1/execution');
    expect(fetchMock.mock.calls.some((c: any[]) => c[0].endsWith('/status'))).toBe(true);
  });

  it('does nothing for an inactive integration, one with no URLs, or a mission without a client — and never throws', async () => {
    db.pilot_mission.findUnique.mockResolvedValue({ ...mission, fk_planning_id: null });
    db.dcc_client_endpoints.findUnique.mockResolvedValueOnce(endpoint({ status_url: null, callback_url: null }));
    await notifyClientMissionStatus(1, 'COMPLETED');
    db.dcc_client_endpoints.findUnique.mockResolvedValueOnce(endpoint({ active: false }));
    await notifyClientMissionStatus(1, 'COMPLETED');
    db.pilot_mission.findUnique.mockResolvedValueOnce({ ...mission, fk_client_id: null });
    await notifyClientMissionStatus(1, 'COMPLETED');
    db.pilot_mission.findUnique.mockRejectedValueOnce(new Error('db down'));
    await expect(notifyClientMissionStatus(1, 'COMPLETED')).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('retryable statuses', () => {
  it.each([
    [401, true], [403, true], [408, true], [429, true], [500, true], [503, true],
    [400, false], [404, false], [422, false],
  ])('HTTP %i retryable=%s', (httpStatus, expected) => {
    expect(isRetryableResult({ path: '/x', outcome: 'http_error', message: '', httpStatus })).toBe(expected);
  });

  it('a 403 from a rotated-away key is queued as PENDING (retry), not FAILED', async () => {
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint());
    fetchMock.mockResolvedValue({ ok: false, status: 403, text: async () => 'bad key' });
    await notifyDccExecutionForRequest(1, 'M-1', 5);
    expect(db.dcc_callback_outbox.create.mock.calls[0][0].data.status).toBe('PENDING');
  });
});

describe('outbox', () => {
  const row = (over: Record<string, unknown> = {}) => ({
    id: 1, fk_owner_id: 1, fk_client_id: 5, strict: true, path: '/dcc/missions/M-1/execution', body: null,
    status: 'PENDING', attempts: 1, next_attempt_at: new Date(Date.now() - 1000), ...over,
  });

  it('retries use the integration current URL and key', async () => {
    db.dcc_callback_outbox.findMany.mockResolvedValue([row()]);
    db.dcc_callback_outbox.updateMany.mockResolvedValue({ count: 1 });
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint({ callback_url: 'https://new.client-a.test', api_key_encrypted: 'enc(rotated)' }));
    const r = await processDccOutbox();
    expect(r).toEqual({ processed: 1, succeeded: 1 });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://new.client-a.test/dcc/missions/M-1/execution');
    expect(init.headers['X-API-Key']).toBe('rotated');
  });

  it('a row whose integration was removed or re-scoped is marked FAILED, not retried forever', async () => {
    db.dcc_callback_outbox.findMany.mockResolvedValue([row()]);
    db.dcc_callback_outbox.updateMany.mockResolvedValue({ count: 1 });
    db.dcc_client_endpoints.findUnique.mockResolvedValue(null);
    await processDccOutbox();
    expect(db.dcc_callback_outbox.update.mock.calls[0][0].data).toMatchObject({ status: 'FAILED', next_attempt_at: null });
  });

  it('one row with a corrupt key does not abort the rest of the batch', async () => {
    db.dcc_callback_outbox.findMany.mockResolvedValue([row({ id: 1 }), row({ id: 2, fk_client_id: 6 })]);
    db.dcc_callback_outbox.updateMany.mockResolvedValue({ count: 1 });
    db.dcc_client_endpoints.findUnique
      .mockResolvedValueOnce(endpoint({ api_key_encrypted: 'corrupt' }))
      .mockResolvedValueOnce(endpoint());
    const r = await processDccOutbox();
    expect(r).toEqual({ processed: 2, succeeded: 1 });
  });

  it('manual resend of a corrupt-key row reports a result instead of throwing', async () => {
    db.dcc_callback_outbox.findFirst.mockResolvedValue(row());
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint({ api_key_encrypted: 'corrupt' }));
    const r = await resendDccOutboxItem(1, 1);
    expect(r?.outcome).toBe('skipped');
  });

  it('Undelivered callbacks: a VPN-failed row keeps retrying with the VPN message, then succeeds once the key is fixed', async () => {
    const headers = { get: (n: string) => (n.toLowerCase() === 'x-proxy-error' ? 'proxy rejected the system' : null) };
    db.dcc_callback_outbox.findMany.mockResolvedValue([row({ attempts: 2 })]);
    db.dcc_callback_outbox.updateMany.mockResolvedValue({ count: 1 });
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint());
    db.dcc_vpn_config.findUnique.mockResolvedValue({ enabled: true, proxy_key_encrypted: 'enc(pk_bad)' });
    fetchMock.mockResolvedValueOnce({ ok: false, status: 403, text: async () => '', headers });
    await processDccOutbox();
    expect(db.dcc_callback_outbox.update.mock.calls[0][0].data).toMatchObject({
      status: 'PENDING', attempts: 3, last_http_status: 403,
      last_error: expect.stringMatching(/VPN proxy error: proxy rejected the system/),
    });

    // Key fixed: the next retry goes out with the new key and is delivered.
    db.dcc_callback_outbox.update.mockClear();
    db.dcc_vpn_config.findUnique.mockResolvedValue({ enabled: true, proxy_key_encrypted: 'enc(pk_good)' });
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, text: async () => '' });
    const r = await processDccOutbox();
    expect(r.succeeded).toBe(1);
    expect(fetchMock.mock.calls[1][1].headers['X-Proxy-Key']).toBe('pk_good');
    expect(db.dcc_callback_outbox.update.mock.calls[0][0].data).toMatchObject({ status: 'SUCCESS', last_error: null });
  });

  it('Undelivered callbacks: a VPN failure on the last attempt is marked FAILED (kept for manual resend)', async () => {
    db.dcc_callback_outbox.findMany.mockResolvedValue([row({ attempts: 5 })]);
    db.dcc_callback_outbox.updateMany.mockResolvedValue({ count: 1 });
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint());
    db.dcc_vpn_config.findUnique.mockResolvedValue({ enabled: true, proxy_key_encrypted: 'enc(pk)' });
    fetchMock.mockResolvedValue({ ok: false, status: 401, text: async () => '{"ok":false,"error":"unauthorized"}' });
    await processDccOutbox();
    expect(db.dcc_callback_outbox.update.mock.calls[0][0].data).toMatchObject({ status: 'FAILED', attempts: 6, next_attempt_at: null });
  });

  it('Undelivered callbacks: manual Resend returns the VPN error so the page can show it', async () => {
    db.dcc_callback_outbox.findFirst.mockResolvedValue(row({ status: 'FAILED' }));
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint());
    db.dcc_vpn_config.findUnique.mockResolvedValue({ enabled: true, proxy_key_encrypted: 'enc(pk)' });
    fetchMock.mockResolvedValue({ ok: false, status: 401, text: async () => '{"ok":false,"error":"unauthorized"}' });
    const r = await resendDccOutboxItem(1, 1);
    expect(r).toMatchObject({ outcome: 'http_error', viaVpn: true });
    expect(r!.message).toMatch(/VPN side/);
    expect(db.dcc_callback_outbox.update.mock.calls[0][0].data.status).toBe('FAILED'); // manual: no auto re-schedule
  });

  it('Undelivered callbacks: if the VPN is switched off meanwhile, the retry goes out without X-Proxy-Key', async () => {
    db.dcc_callback_outbox.findMany.mockResolvedValue([row()]);
    db.dcc_callback_outbox.updateMany.mockResolvedValue({ count: 1 });
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint());
    db.dcc_vpn_config.findUnique.mockResolvedValue({ enabled: false, proxy_key_encrypted: 'enc(pk)' });
    await processDccOutbox();
    expect(fetchMock.mock.calls[0][1].headers['X-Proxy-Key']).toBeUndefined();
  });

  it('retries carry the CURRENT VPN proxy key (looked up again, never stored in the queue)', async () => {
    db.dcc_callback_outbox.findMany.mockResolvedValue([row()]);
    db.dcc_callback_outbox.updateMany.mockResolvedValue({ count: 1 });
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint());
    db.dcc_vpn_config.findUnique.mockResolvedValue({ enabled: true, proxy_key_encrypted: 'enc(pk_rotated)' });
    await processDccOutbox();
    expect(fetchMock.mock.calls[0][1].headers['X-Proxy-Key']).toBe('pk_rotated');
  });
});

describe('status URL updates in Undelivered callbacks', () => {
  const internalMission = { fk_owner_id: 1, fk_client_id: 5, fk_planning_id: null, mission_code: 'OP-1', mission_name: 'N', scheduled_start: null, actual_start: null, actual_end: null, abort_reason: null };
  const statusRow = (over: Record<string, unknown> = {}) => ({
    id: 9, fk_owner_id: 1, fk_client_id: 5, strict: false, target: 'STATUS', path: '[status URL] IN_PROGRESS · OP-1',
    body: { missionId: 'OP-1', status: 'IN_PROGRESS' }, status: 'PENDING', attempts: 1, next_attempt_at: new Date(Date.now() - 1000), ...over,
  });

  it('a failing status update is queued as a STATUS row (label, payload, PENDING) — key never stored', async () => {
    db.pilot_mission.findUnique.mockResolvedValue(internalMission);
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint({ callback_url: null }));
    fetchMock.mockResolvedValue({ ok: false, status: 503, text: async () => 'down' });
    await notifyClientMissionStatus(1, 'IN_PROGRESS');
    const row = db.dcc_callback_outbox.create.mock.calls[0][0].data;
    expect(row).toMatchObject({
      target: 'STATUS', path: '[status URL] IN_PROGRESS · OP-1', status: 'PENDING', strict: false,
      fk_owner_id: 1, fk_client_id: 5, last_http_status: 503,
    });
    expect(row.body).toMatchObject({ missionId: 'OP-1', status: 'IN_PROGRESS' });
    expect(JSON.stringify(row)).not.toContain('dcckey_');
  });

  it('an external mission is queued with strict = true (scope re-checked as EXTERNAL on retry)', async () => {
    db.pilot_mission.findUnique.mockResolvedValue({ ...internalMission, fk_planning_id: 10 });
    db.flight_requests.findFirst.mockResolvedValue({ external_mission_id: 'EXT-1' });
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint());
    fetchMock.mockResolvedValue({ ok: false, status: 500, text: async () => '' });
    await notifyClientMissionStatus(1, 'COMPLETED');
    expect(db.dcc_callback_outbox.create.mock.calls[0][0].data).toMatchObject({ strict: true, target: 'STATUS', path: '[status URL] COMPLETED · EXT-1' });
  });

  it('a VPN proxy error on the status URL is queued with the VPN message', async () => {
    db.pilot_mission.findUnique.mockResolvedValue(internalMission);
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint({ callback_url: null }));
    db.dcc_vpn_config.findUnique.mockResolvedValue({ enabled: true, proxy_key_encrypted: 'enc(pk)' });
    fetchMock.mockResolvedValue({ ok: false, status: 401, text: async () => '{"ok":false,"error":"unauthorized"}' });
    await notifyClientMissionStatus(1, 'IN_PROGRESS');
    expect(db.dcc_callback_outbox.create.mock.calls[0][0].data.last_error).toMatch(/VPN proxy error/);
  });

  it('a newer status supersedes the older queued ones for the same mission, BEFORE sending', async () => {
    db.pilot_mission.findUnique.mockResolvedValue(internalMission);
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint({ callback_url: null }));
    db.dcc_callback_outbox.updateMany.mockResolvedValue({ count: 1 });
    await notifyClientMissionStatus(1, 'COMPLETED');
    const call = db.dcc_callback_outbox.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({
      fk_owner_id: 1, fk_client_id: 5, target: 'STATUS', status: { in: ['PENDING', 'FAILED'] },
      body: { path: ['missionId'], equals: 'OP-1' },
    });
    expect(call.data).toMatchObject({ status: 'SUPERSEDED', next_attempt_at: null });
    expect(db.dcc_callback_outbox.updateMany.mock.invocationCallOrder[0]).toBeLessThan(fetchMock.mock.invocationCallOrder[0]);
  });

  it('success and a skipped (unsafe URL) status update are not queued', async () => {
    db.pilot_mission.findUnique.mockResolvedValue(internalMission);
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint({ callback_url: null }));
    await notifyClientMissionStatus(1, 'IN_PROGRESS');
    (assertSafeCallbackUrl as jest.Mock).mockRejectedValue(new Error('private address'));
    await notifyClientMissionStatus(1, 'IN_PROGRESS');
    expect(db.dcc_callback_outbox.create).not.toHaveBeenCalled();
  });

  it('retry: posts to the status URL as is (no path appended) with current key + VPN key; guarded against SUPERSEDED', async () => {
    db.dcc_callback_outbox.findMany.mockResolvedValue([statusRow()]);
    db.dcc_callback_outbox.updateMany.mockResolvedValue({ count: 1 });
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint({ status_url: 'https://dcc.client-a.test/status', api_key_encrypted: 'enc(rotated)' }));
    db.dcc_vpn_config.findUnique.mockResolvedValue({ enabled: true, proxy_key_encrypted: 'enc(pk_now)' });
    const r = await processDccOutbox();
    expect(r).toEqual({ processed: 1, succeeded: 1 });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://dcc.client-a.test/status');
    expect(init.headers['X-API-Key']).toBe('rotated');
    expect(init.headers['X-Proxy-Key']).toBe('pk_now');
    expect(JSON.parse(init.body)).toEqual({ missionId: 'OP-1', status: 'IN_PROGRESS' });
    // claim + result: the result write never overwrites a SUPERSEDED row
    const resultWrite = db.dcc_callback_outbox.updateMany.mock.calls[1][0];
    expect(resultWrite.where).toEqual({ id: 9, status: { not: 'SUPERSEDED' } });
    expect(resultWrite.data).toMatchObject({ status: 'SUCCESS' });
    expect(db.dcc_callback_outbox.update).not.toHaveBeenCalled();
  });

  it('retry: status URL removed meanwhile → FAILED, nothing sent', async () => {
    db.dcc_callback_outbox.findMany.mockResolvedValue([statusRow()]);
    db.dcc_callback_outbox.updateMany.mockResolvedValue({ count: 1 });
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint({ status_url: null }));
    await processDccOutbox();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.dcc_callback_outbox.updateMany.mock.calls[1][0].data).toMatchObject({ status: 'FAILED', last_error: 'No status URL configured for this client' });
  });

  it('manual Resend of a STATUS row works the same way', async () => {
    db.dcc_callback_outbox.findFirst.mockResolvedValue(statusRow({ status: 'FAILED' }));
    db.dcc_callback_outbox.updateMany.mockResolvedValue({ count: 1 });
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint());
    const r = await resendDccOutboxItem(1, 9);
    expect(r?.outcome).toBe('success');
    expect(fetchMock.mock.calls[0][0]).toBe('https://dcc.client-a.test/status');
  });

  it('callback-URL rows are unchanged: URL + path, written with update', async () => {
    db.dcc_callback_outbox.findMany.mockResolvedValue([statusRow({ target: 'CALLBACK', path: '/dcc/missions/M-1/execution', body: null })]);
    db.dcc_callback_outbox.updateMany.mockResolvedValue({ count: 1 });
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint());
    await processDccOutbox();
    expect(fetchMock.mock.calls[0][0]).toBe('https://dcc.client-a.test/api/dcc/missions/M-1/execution');
    expect(db.dcc_callback_outbox.update.mock.calls[0][0].data).toMatchObject({ status: 'SUCCESS' });
  });
});

describe('VPN proxy (outbound)', () => {
  const vpnOn = () => db.dcc_vpn_config.findUnique.mockResolvedValue({ enabled: true, proxy_key_encrypted: 'enc(pk_test_123)' });
  const headersWith = (h: Record<string, string>) => ({ get: (n: string) => h[n.toLowerCase()] ?? null });

  it('no X-Proxy-Key when the company has no VPN row or the VPN is off', async () => {
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint());
    await notifyDccExecutionForRequest(1, 'M-1', 5);
    db.dcc_vpn_config.findUnique.mockResolvedValue({ enabled: false, proxy_key_encrypted: 'enc(pk_test_123)' });
    await notifyDccExecutionForRequest(1, 'M-1', 5);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init.headers['X-Proxy-Key']).toBeUndefined();
      expect(init.headers['X-Destination-Url']).toBeUndefined();
    }
  });

  it('adds X-Proxy-Key next to the normal API-key auth when the VPN is on', async () => {
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint());
    vpnOn();
    const r = await notifyDccExecutionForRequest(1, 'M-1', 5);
    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers['X-Proxy-Key']).toBe('pk_test_123');
    expect(init.headers['X-Destination-Url']).toBe(fetchMock.mock.calls[0][0]);
    expect(init.headers['X-API-Key']).toBe('dcckey_secret1');
    expect(r).toMatchObject({ outcome: 'success', viaVpn: true });
    expect(db.dcc_vpn_config.findUnique.mock.calls[0][0].where).toEqual({ fk_owner_id: 1 });
  });

  it('X-Destination-Url follows the action path for callbacks and the saved URL for retries (callback + status)', async () => {
    vpnOn();
    const statusRow = (over: Record<string, unknown> = {}) => ({
      id: 9, fk_owner_id: 1, fk_client_id: 5, strict: false, target: 'STATUS', path: '[status URL] IN_PROGRESS · OP-1',
      body: { missionId: 'OP-1', status: 'IN_PROGRESS' }, status: 'PENDING', attempts: 1, next_attempt_at: new Date(Date.now() - 1000), ...over,
    });
    // Callback retry: the callback URL as currently saved + the row's action path.
    db.dcc_callback_outbox.findMany.mockResolvedValue([statusRow({ target: 'CALLBACK', path: '/dcc/missions/M-1/termination', body: null })]);
    db.dcc_callback_outbox.updateMany.mockResolvedValue({ count: 1 });
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint({ callback_url: 'https://new.client-a.test/v2/' }));
    await processDccOutbox();
    expect(fetchMock.mock.calls[0][0]).toBe('https://new.client-a.test/v2/dcc/missions/M-1/termination');
    expect(fetchMock.mock.calls[0][1].headers['X-Destination-Url']).toBe('https://new.client-a.test/v2/dcc/missions/M-1/termination');

    // Status retry: the status URL as currently saved, no path added.
    fetchMock.mockClear();
    db.dcc_callback_outbox.findMany.mockResolvedValue([statusRow()]);
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint({ status_url: 'https://new.client-a.test/state' }));
    await processDccOutbox();
    expect(fetchMock.mock.calls[0][0]).toBe('https://new.client-a.test/state');
    expect(fetchMock.mock.calls[0][1].headers['X-Destination-Url']).toBe('https://new.client-a.test/state');
  });

  it('the status URL update (in progress / completed) carries X-Proxy-Key too', async () => {
    db.pilot_mission.findUnique.mockResolvedValue({ fk_owner_id: 1, fk_client_id: 5, fk_planning_id: null, mission_code: 'OP-1', mission_name: 'N', scheduled_start: null, actual_start: null, actual_end: null, abort_reason: null });
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint({ callback_url: null }));
    vpnOn();
    await notifyClientMissionStatus(1, 'IN_PROGRESS');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://dcc.client-a.test/status');
    expect(init.headers['X-Proxy-Key']).toBe('pk_test_123');
    expect(init.headers['X-Destination-Url']).toBe('https://dcc.client-a.test/status');
    expect(init.headers['X-API-Key']).toBe('dcckey_secret1');
  });

  it('x-proxy-error is reported as a VPN-side failure (even with HTTP 200) and queued for retry', async () => {
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint());
    vpnOn();
    fetchMock.mockResolvedValue({ ok: true, status: 200, text: async () => '', headers: headersWith({ 'x-proxy-error': 'proxy rejected the system' }) });
    const r = await notifyDccExecutionForRequest(1, 'M-1', 5);
    expect(r).toMatchObject({ outcome: 'http_error', proxyError: 'proxy rejected the system', viaVpn: true, httpStatus: 200 });
    expect(r.message).toMatch(/VPN side/);
    expect(r.message).toMatch(/did not reach the client's server/);
    const queued = db.dcc_callback_outbox.create.mock.calls[0][0].data;
    expect(queued.status).toBe('PENDING');
    expect(queued.last_error).toMatch(/VPN proxy error: proxy rejected the system/);
    expect(JSON.stringify(queued)).not.toContain('pk_test_123');
  });

  it('an HTTP error WITHOUT x-proxy-error comes from the client server, not the VPN', async () => {
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint());
    vpnOn();
    fetchMock.mockResolvedValue({ ok: false, status: 422, text: async () => 'bad state', headers: headersWith({}) });
    const r = await notifyDccExecutionForRequest(1, 'M-1', 5);
    expect(r).toMatchObject({ outcome: 'http_error', httpStatus: 422, viaVpn: true });
    expect(r.proxyError).toBeUndefined();
    expect(r.message).toBe('DCC returned an error');
  });

  it('a network failure with the VPN on names the VPN proxy / tunnel', async () => {
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint());
    vpnOn();
    fetchMock.mockRejectedValue(new Error('ECONNREFUSED'));
    const r = await notifyDccExecutionForRequest(1, 'M-1', 5);
    expect(r).toMatchObject({ outcome: 'network_error', viaVpn: true });
    expect(r.message).toMatch(/VPN proxy/);
  });

  it('wrong / missing proxy key (proxy 401 {"ok":false,"error":"unauthorized"}) is blamed on the VPN, queued PENDING', async () => {
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint());
    vpnOn();
    fetchMock.mockResolvedValue({ ok: false, status: 401, text: async () => '{"ok":false,"error":"unauthorized"}', headers: headersWith({}) });
    const r = await notifyDccExecutionForRequest(1, 'M-1', 5);
    expect(r).toMatchObject({ outcome: 'http_error', httpStatus: 401, viaVpn: true });
    expect(r.proxyError).toMatch(/rejected the X-Proxy-Key/);
    const queued = db.dcc_callback_outbox.create.mock.calls[0][0].data;
    expect(queued).toMatchObject({ status: 'PENDING', last_http_status: 401, attempts: 1 });
    expect(queued.last_error).toMatch(/VPN proxy error: unauthorized, the VPN proxy rejected the X-Proxy-Key/);
  });

  it("a 401 from the client's own server (different body) is NOT blamed on the VPN", async () => {
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint());
    vpnOn();
    fetchMock.mockResolvedValue({ ok: false, status: 401, text: async () => '{"message":"bad api key"}', headers: headersWith({}) });
    const r = await notifyDccExecutionForRequest(1, 'M-1', 5);
    expect(r.proxyError).toBeUndefined();
    expect(r.message).toBe('DCC returned an error');
  });

  it('the proxy-401 body is only recognised when the call went through the VPN', async () => {
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint());
    fetchMock.mockResolvedValue({ ok: false, status: 401, text: async () => '{"ok":false,"error":"unauthorized"}', headers: headersWith({}) });
    const r = await notifyDccExecutionForRequest(1, 'M-1', 5);
    expect(r.proxyError).toBeUndefined();
    expect(r.viaVpn).toBeUndefined();
  });

  it('502/503/504 through the VPN say the tunnel or the client may be down, and are retried', async () => {
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint());
    vpnOn();
    fetchMock.mockResolvedValue({ ok: false, status: 502, text: async () => 'Bad Gateway', headers: headersWith({}) });
    const r = await notifyDccExecutionForRequest(1, 'M-1', 5);
    expect(r.message).toMatch(/through the VPN \(HTTP 502\)/);
    expect(db.dcc_callback_outbox.create.mock.calls[0][0].data.status).toBe('PENDING');
  });

  it('a proxy error on a cancellation is NOT queued (the cancellation in Readi is stopped instead)', async () => {
    db.dcc_client_endpoints.findUnique.mockResolvedValue(endpoint());
    vpnOn();
    fetchMock.mockResolvedValue({ ok: false, status: 403, text: async () => '', headers: headersWith({ 'x-proxy-error': 'denied' }) });
    const r = await notifyDccBulkCancellation(1, ['A'], 5);
    expect(r).toMatchObject({ outcome: 'http_error', proxyError: 'denied' });
    expect(db.dcc_callback_outbox.create).not.toHaveBeenCalled();
  });

  it('proxy errors are retryable whatever the status', () => {
    expect(isRetryableResult({ path: '/x', outcome: 'http_error', message: '', httpStatus: 400, proxyError: 'denied' })).toBe(true);
    expect(isRetryableResult({ path: '/x', outcome: 'http_error', message: '', httpStatus: 400 })).toBe(false);
  });
});
