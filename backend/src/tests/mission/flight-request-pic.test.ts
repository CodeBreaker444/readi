/**
 * Client ↔ PIC mapping of external flight requests: the automatic assignment on intake
 * and the OPM mapping a client to one pilot, with their audit log entries.
 * Prisma, notifications and the audit log are mocked.
 *
 * Run:  npm test -- flight-request-pic
 */

const prismaMock: Record<string, any> = {
  flight_requests: { findFirst: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
  client: { findFirst: jest.fn(), findMany: jest.fn(), update: jest.fn() },
  public_users: { findFirst: jest.fn(), findMany: jest.fn() },
  flight_request_roster_schedule: { findMany: jest.fn() },
  pilot_mission: { findFirst: jest.fn(), updateMany: jest.fn() },
};
jest.mock('@/lib/prisma', () => ({ prisma: prismaMock }));
jest.mock('next/server', () => ({ after: (task: () => Promise<void>) => { void task(); } }));
jest.mock('@/backend/services/slot-booking/slot-booking-service', () => ({
  notify: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@/backend/services/auditLog/audit-log', () => ({ logEvent: jest.fn() }));

import { logEvent } from '@/backend/services/auditLog/audit-log';
import { applyScheduledPicToMission, clientOpmTargets, flightRequestScope, handleNewExternalRequest, setClientDefaultPic } from '@/backend/services/mission/flight-request-pic-service';

const OWNER = 7;
const CLIENT = 42;
const PIC = { user_id: 11, email: 'pic@x.test', first_name: 'Ada', last_name: 'Pilot' };
const BY = { userId: 1, name: 'Olga OPM', email: 'olga@x.test', role: 'OPM' };

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.public_users.findMany.mockResolvedValue([]);
  prismaMock.flight_requests.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.client.update.mockResolvedValue({});
  prismaMock.flight_request_roster_schedule.findMany.mockResolvedValue([]);
});

describe('flightRequestScope', () => {
  it('limits a PIC to their own requests, ignoring the client attached to them', async () => {
    prismaMock.public_users.findMany.mockResolvedValue([{ user_id: PIC.user_id }, { user_id: 99 }]);
    prismaMock.client.findMany.mockResolvedValue([{ client_id: CLIENT, fk_default_pic_id: PIC.user_id }, { client_id: 19, fk_default_pic_id: 99 }]);
    const scope = await flightRequestScope({ userId: PIC.user_id, ownerId: OWNER, role: 'PIC', clientId: 5 });
    expect(prismaMock.client.findMany.mock.calls[0][0].where).toEqual({ fk_owner_id: OWNER, fk_default_pic_id: { in: [PIC.user_id, 99] } });
    // Only active PICs count: a client mapped to anyone else is unmapped.
    expect(prismaMock.public_users.findMany.mock.calls[0][0].where).toEqual({ fk_owner_id: OWNER, user_active: 'Y', user_role: 'PIC' });
    expect(scope).toEqual({
      OR: [
        // Not when another pilot flies the mission of the request.
        {
          fk_assigned_pic_id: PIC.user_id,
          OR: [
            { fk_pilot_mission_id: null },
            { pilot_mission: { is: { fk_pilot_user_id: null } } },
            { pilot_mission: { is: { fk_pilot_user_id: PIC.user_id } } },
          ],
        },
        { fk_assigned_pic_id: null, fk_pilot_mission_id: null, fk_client_id: { in: [CLIENT] } },
        {
          pilot_mission: { is: { fk_pilot_user_id: PIC.user_id } },
          OR: [{ dcc_status: { notIn: ['NEW', 'ACKNOWLEDGED'] } }, { fk_client_id: null }, { fk_client_id: { notIn: [19] } }],
        },
      ],
    });
  });

  it('keeps the client limit for other roles', async () => {
    expect(await flightRequestScope({ userId: 1, ownerId: OWNER, role: 'OPM', clientId: CLIENT })).toEqual({ fk_client_id: CLIENT });
    expect(await flightRequestScope({ userId: 1, ownerId: OWNER, role: 'ADMIN', clientId: CLIENT })).toEqual({});
  });
});

describe('clientOpmTargets', () => {
  const opm = [{ user_id: 90, email: 'opm@x.test' }];
  const wheres = () => prismaMock.public_users.findMany.mock.calls.map(([q]: any) => [q.where.user_role, q.where.fk_client_id]);

  it("tells only the client's own OPMs when it has some", async () => {
    prismaMock.public_users.findMany.mockResolvedValueOnce(opm);
    await expect(clientOpmTargets(OWNER, CLIENT)).resolves.toEqual([{ userId: 90, email: 'opm@x.test' }]);
    expect(wheres()).toEqual([['OPM', CLIENT]]);
  });

  it("falls back to OPMs attached to no client, never to another client's OPMs", async () => {
    prismaMock.public_users.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce(opm);
    await expect(clientOpmTargets(OWNER, CLIENT)).resolves.toHaveLength(1);
    expect(wheres()).toEqual([['OPM', CLIENT], ['OPM', null]]);
  });

  it('falls back to the admins when every OPM is attached to another client', async () => {
    await clientOpmTargets(OWNER, CLIENT);
    expect(wheres()).toEqual([['OPM', CLIENT], ['OPM', null], ['ADMIN', undefined]]);
  });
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

  it('prefers the PIC scheduled for the requested start time', async () => {
    prismaMock.flight_requests.findFirst.mockResolvedValue({
      external_mission_id: 'EXT-1', fk_client_id: CLIENT,
      // Monday 08:30 in Rome.
      start_datetime: new Date('2027-01-04T07:30:00Z'), created_at: new Date('2027-01-02T12:00:00Z'),
    });
    prismaMock.flight_request_roster_schedule.findMany.mockResolvedValue([{
      start_date: new Date('2027-01-04'), end_date: new Date('2027-01-10'), weekdays: [1], timezone: 'Europe/Rome',
      roster: { roster_name: 'FR-1', slots: [{ start: '08:00', end: '09:00', pic_id: 12 }] },
    }]);
    prismaMock.public_users.findFirst.mockImplementation(async ({ where }: any) => ({ ...PIC, user_id: where.user_id }));
    await handleNewExternalRequest(3, OWNER);
    expect(prismaMock.flight_requests.updateMany.mock.calls[0][0].data).toMatchObject({ fk_assigned_pic_id: 12, pic_schedule: 'FR-1 08:00–09:00' });
    expect(logEvent).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({ pic_id: 12, source: 'roster' }),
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

describe('removing a client mapping', () => {
  it('leaves requests a schedule gave to another pilot', async () => {
    prismaMock.client.findFirst.mockResolvedValue({ client_name: 'Acme', client_active: 'Y', fk_default_pic_id: PIC.user_id });
    prismaMock.public_users.findFirst.mockResolvedValue(PIC);
    prismaMock.flight_requests.findMany.mockResolvedValue([]);
    await setClientDefaultPic(OWNER, CLIENT, null, BY);
    expect(prismaMock.flight_requests.findMany.mock.calls[0][0].where).toMatchObject({ fk_assigned_pic_id: PIC.user_id, pic_schedule: null });
  });
});

describe('with a PIC schedule', () => {
  const { notify } = jest.requireMock('@/backend/services/slot-booking/slot-booking-service');
  const OPM = { userId: 1, role: 'OPM' };
  const SCHEDULED = 12;
  const OLD = 20;
  /** [title, recipients] of every notification that has recipients. */
  const sent = () => notify.mock.calls
    .filter((c: any) => c[1].length)
    .map((c: any) => [c[2], c[1].map((u: any) => u.userId)]);
  const request = (extra = {}) => ({
    external_mission_id: 'EXT-1', fk_client_id: CLIENT, fk_assigned_pic_id: OLD,
    start_datetime: new Date('2027-01-04T07:30:00Z'), created_at: new Date('2027-01-02T12:00:00Z'), ...extra,
  });
  const mission = (extra = {}) => ({ mission_code: 'M-1', status_name: 'PLANNED', fk_pilot_user_id: OLD, mission_metadata: null, ...extra });
  const apply = async (user: { userId: number; role: string } = OPM) => {
    const name = await applyScheduledPicToMission({ requestId: 3, missionId: 50, ownerId: OWNER, user });
    await new Promise((r) => setImmediate(r));
    return name;
  };

  beforeEach(() => {
    prismaMock.flight_requests.findFirst.mockResolvedValue(request());
    prismaMock.pilot_mission.findFirst.mockResolvedValue(mission());
    prismaMock.pilot_mission.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.client.findFirst.mockResolvedValue({ client_name: 'Acme', fk_default_pic_id: null });
    prismaMock.flight_request_roster_schedule.findMany.mockResolvedValue([{
      start_date: new Date('2027-01-04'), end_date: new Date('2027-01-10'), weekdays: [1], timezone: 'Europe/Rome',
      roster: { roster_name: 'FR-1', slots: [{ start: '08:00', end: '09:00', pic_id: SCHEDULED }] },
    }]);
    prismaMock.public_users.findFirst.mockImplementation(async ({ where }: any) => ({ ...PIC, user_id: where.user_id }));
    prismaMock.public_users.findMany.mockImplementation(async ({ where }: any) =>
      (where.user_id?.in ?? []).map((id: number) => ({ user_id: id, email: `${id}@x.test` })));
  });

  it('replaces the pilot of the linked mission and tells both pilots', async () => {
    await expect(apply()).resolves.toBe('Ada Pilot');
    expect(prismaMock.pilot_mission.updateMany).toHaveBeenCalledWith({
      where: { pilot_mission_id: 50, fk_owner_id: OWNER, status_name: 'PLANNED', fk_pilot_user_id: OLD },
      data: expect.objectContaining({ fk_pilot_user_id: SCHEDULED }),
    });
    expect(prismaMock.flight_requests.updateMany.mock.calls[0][0].data).toMatchObject({ fk_assigned_pic_id: SCHEDULED, pic_schedule: 'FR-1 08:00–09:00' });
    expect(sent()).toEqual([['Mission assigned to you', [SCHEDULED]], ['Mission no longer assigned to you', [OLD]]]);
    expect(notify.mock.calls.every((c: any) => !c[4].skipEmail)).toBe(true);
  });

  it('also tells the PIC the request was assigned to, when not the old pilot', async () => {
    prismaMock.flight_requests.findFirst.mockResolvedValue(request({ fk_assigned_pic_id: 30 }));
    await apply();
    expect(sent()).toContainEqual(['Flight request no longer assigned to you', [30]]);
  });

  it('drops the new pilot from the visual observers', async () => {
    prismaMock.pilot_mission.findFirst.mockResolvedValue(mission({
      mission_metadata: { op_type: 'OPEN', visual_observers: [{ user_id: SCHEDULED }, { user_id: 31 }] },
    }));
    await apply();
    expect(prismaMock.pilot_mission.updateMany.mock.calls[0][0].data.mission_metadata)
      .toEqual({ op_type: 'OPEN', visual_observers: [{ user_id: 31 }] });
  });

  it.each([
    ['the mission is already flying', () => prismaMock.pilot_mission.findFirst.mockResolvedValue(mission({ status_name: 'IN_PROGRESS' })), OPM],
    ['no slot covers the request', () => prismaMock.flight_request_roster_schedule.findMany.mockResolvedValue([]), OPM],
    ['the scheduled pilot is inactive', () => prismaMock.public_users.findFirst.mockResolvedValue(null), OPM],
    ['a PIC would set another pilot', () => {}, { userId: OLD, role: 'PIC' }],
  ])('keeps the pilot when %s', async (_name, arrange, user) => {
    arrange();
    await expect(apply(user)).resolves.toBeNull();
    expect(prismaMock.pilot_mission.updateMany).not.toHaveBeenCalled();
    expect(sent()).toEqual([]);
  });

  it('says nothing when the scheduled PIC already flies the mission', async () => {
    prismaMock.flight_requests.findFirst.mockResolvedValue(request({ fk_assigned_pic_id: SCHEDULED }));
    prismaMock.pilot_mission.findFirst.mockResolvedValue(mission({ fk_pilot_user_id: SCHEDULED }));
    await expect(apply()).resolves.toBeNull();
    expect(sent()).toEqual([]);
  });

  it('moves a re-sent request to the PIC of its new start time', async () => {
    await handleNewExternalRequest(3, OWNER, true);
    expect(prismaMock.flight_requests.updateMany.mock.calls.at(-1)[0].data.fk_assigned_pic_id).toBe(SCHEDULED);
    expect(sent()).toContainEqual(['Flight request no longer assigned to you', [OLD]]);
    expect(sent()).toContainEqual(['Flight request assigned to you', [SCHEDULED]]);
  });

  it('does nothing for a re-sent request that stays with the same PIC', async () => {
    prismaMock.flight_requests.findFirst.mockResolvedValue(request({ fk_assigned_pic_id: SCHEDULED, pic_schedule: 'FR-1 08:00–09:00' }));
    await handleNewExternalRequest(3, OWNER, true);
    expect(prismaMock.flight_requests.updateMany).not.toHaveBeenCalled();
    expect(sent()).toEqual([]);
  });
});
