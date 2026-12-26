/**
 * Client ↔ PIC mapping of external flight requests: the automatic assignment on intake
 * and the OPM mapping a client to one pilot, with their audit log entries.
 * Prisma, notifications and the audit log are mocked.
 *
 * Run:  npm test -- flight-request-pic
 */

const prismaMock: Record<string, any> = {
  flight_requests: { findFirst: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
  client: { findFirst: jest.fn(), update: jest.fn() },
  public_users: { findFirst: jest.fn(), findMany: jest.fn() },
};
jest.mock('@/lib/prisma', () => ({ prisma: prismaMock }));
jest.mock('next/server', () => ({ after: (task: () => Promise<void>) => { void task(); } }));
jest.mock('@/backend/services/slot-booking/slot-booking-service', () => ({
  managerTargets: jest.fn().mockResolvedValue([{ userId: 90, email: 'opm@x.test' }]),
  notify: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@/backend/services/auditLog/audit-log', () => ({ logEvent: jest.fn() }));

import { logEvent } from '@/backend/services/auditLog/audit-log';
import { handleNewExternalRequest, setClientDefaultPic } from '@/backend/services/mission/flight-request-pic-service';

const OWNER = 7;
const CLIENT = 42;
const PIC = { user_id: 11, email: 'pic@x.test', first_name: 'Ada', last_name: 'Pilot' };
const BY = { userId: 1, name: 'Olga OPM', email: 'olga@x.test', role: 'OPM' };

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.public_users.findMany.mockResolvedValue([]);
  prismaMock.flight_requests.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.client.update.mockResolvedValue({});
});

describe('handleNewExternalRequest', () => {
  beforeEach(() => {
    prismaMock.flight_requests.findFirst.mockResolvedValue({ external_mission_id: 'EXT-1', fk_client_id: CLIENT });
    prismaMock.client.findFirst.mockResolvedValue({ client_name: 'Acme', fk_default_pic_id: PIC.user_id });
    prismaMock.public_users.findFirst.mockResolvedValue(PIC);
  });

  it("assigns the client's PIC only while the request is open, and audits it", async () => {
    await handleNewExternalRequest(3, OWNER);
    expect(prismaMock.flight_requests.updateMany).toHaveBeenCalledWith({
      where: { request_id: 3, fk_owner_id: OWNER, dcc_status: { in: ['NEW', 'ACKNOWLEDGED'] } },
      data: expect.objectContaining({ fk_assigned_pic_id: PIC.user_id }),
    });
    expect(logEvent).toHaveBeenCalledWith(expect.objectContaining({
      entityType: 'flight_request',
      entityId: 3,
      metadata: expect.objectContaining({ pic_id: PIC.user_id, source: 'client_default_pic' }),
    }));
  });

  it('neither audits nor notifies when the request was closed meanwhile', async () => {
    prismaMock.flight_requests.updateMany.mockResolvedValue({ count: 0 });
    const { notify } = jest.requireMock('@/backend/services/slot-booking/slot-booking-service');
    await handleNewExternalRequest(3, OWNER);
    expect(logEvent).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });
});

describe('setClientDefaultPic', () => {
  beforeEach(() => {
    prismaMock.client.findFirst.mockResolvedValue({ client_name: 'Acme', client_active: 'Y', fk_default_pic_id: null });
    prismaMock.public_users.findFirst.mockResolvedValue(PIC);
  });

  it('audits the client mapping and each open request it reassigns, with the acting user', async () => {
    prismaMock.flight_requests.findMany.mockResolvedValue([
      { request_id: 3, external_mission_id: 'EXT-3', fk_assigned_pic_id: null },
      { request_id: 4, external_mission_id: 'EXT-4', fk_assigned_pic_id: 12 },
    ]);
    prismaMock.flight_requests.updateMany.mockResolvedValue({ count: 2 });

    await expect(setClientDefaultPic(OWNER, CLIENT, PIC.user_id, BY)).resolves.toEqual({ mapped: 2 });

    expect(prismaMock.flight_requests.updateMany).toHaveBeenCalledWith({
      where: { request_id: { in: [3, 4] }, dcc_status: { in: ['NEW', 'ACKNOWLEDGED'] } },
      data: expect.objectContaining({ fk_assigned_pic_id: PIC.user_id }),
    });
    expect(logEvent).toHaveBeenCalledWith(expect.objectContaining({
      entityType: 'client', entityId: CLIENT, userName: 'Olga OPM', userEmail: 'olga@x.test',
      metadata: expect.objectContaining({ request_ids: [3, 4], mapped_requests: 2 }),
    }));
    expect(logEvent).toHaveBeenCalledWith(expect.objectContaining({
      entityType: 'flight_request', entityId: 4, userName: 'Olga OPM',
      metadata: expect.objectContaining({ pic_id: PIC.user_id, previous_pic_id: 12 }),
    }));
    expect(logEvent).toHaveBeenCalledTimes(3);
  });

  it('clears the PIC of open requests when the mapping is removed', async () => {
    prismaMock.client.findFirst.mockResolvedValue({ client_name: 'Acme', client_active: 'Y', fk_default_pic_id: PIC.user_id });
    prismaMock.flight_requests.findMany.mockResolvedValue([{ request_id: 3, external_mission_id: 'EXT-3', fk_assigned_pic_id: PIC.user_id }]);

    await expect(setClientDefaultPic(OWNER, CLIENT, null, BY)).resolves.toEqual({ mapped: 0 });
    expect(prismaMock.flight_requests.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ fk_assigned_pic_id: null }),
    }));
    expect(logEvent).toHaveBeenCalledWith(expect.objectContaining({ entityType: 'flight_request', entityId: 3 }));
  });

  it("refuses a user attached to another client", async () => {
    await expect(setClientDefaultPic(OWNER, CLIENT, PIC.user_id, { ...BY, clientId: 99 })).rejects.toThrow(/your own client/);
    expect(prismaMock.client.update).not.toHaveBeenCalled();
  });
});
