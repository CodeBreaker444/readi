const findMany = jest.fn();
const ackFindMany = jest.fn();
const createMany = jest.fn();
const findScoped = jest.fn();
const logEvent = jest.fn();

jest.mock('@/lib/prisma', () => ({
  prisma: {
    flight_requests: { findMany: (a: unknown) => findMany(a) },
    flight_request_alert_ack: { findMany: (a: unknown) => ackFindMany(a), createMany: (a: unknown) => createMany(a) },
  },
}));
jest.mock('@/backend/services/mission/flight-request-service', () => ({ findScopedFlightRequest: (...a: unknown[]) => findScoped(...a) }));
jest.mock('@/backend/services/mission/flight-request-pic-service', () => ({
  flightRequestScope: async (u: { userId: number; role: string }) => (u.role === 'PIC' ? { fk_assigned_pic_id: u.userId } : {}),
}));
jest.mock('@/backend/services/mission/flight-request-audit', () => ({
  actorFromUser: (u: { userId: number }) => ({ userId: u.userId }),
  logFlightRequestEvent: (a: unknown) => logEvent(a),
}));

import { acknowledgeAlert, listPendingAlerts } from '../../services/mission/flight-request-alert-service';

const opm = { userId: 7, ownerId: 1, role: 'OPM', fullname: 'Test Opm', email: 'opm@example.com' };
const row = (id: number) => ({ request_id: id, external_mission_id: `EXT-${id}`, priority: 'HIGH', created_at: new Date('2026-12-28T10:00:00Z') });

beforeEach(() => jest.clearAllMocks());

describe('flight request alerts', () => {
  it('lists NEW requests the user has not clicked OK on', async () => {
    findMany.mockResolvedValue([row(1), row(2)]);
    ackFindMany.mockResolvedValue([{ fk_request_id: 1 }]);
    const items = await listPendingAlerts(opm);
    expect(items.map((i) => i.request_id)).toEqual([2]);
    expect(findMany.mock.calls[0][0].where).toEqual({ fk_owner_id: 1, dcc_status: 'NEW' });
  });

  it('applies the user scope to the alerts', async () => {
    findMany.mockResolvedValue([]);
    await listPendingAlerts({ ...opm, role: 'PIC' });
    expect(findMany.mock.calls[0][0].where.fk_assigned_pic_id).toBe(7);
  });

  it('stores who clicked and writes one audit entry', async () => {
    findScoped.mockResolvedValue({ external_mission_id: 'EXT-2' });
    createMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    expect(await acknowledgeAlert(opm, 2)).toBe(true);
    expect(await acknowledgeAlert(opm, 2)).toBe(true);
    expect(createMany.mock.calls[0][0].data[0]).toEqual({ fk_request_id: 2, fk_user_id: 7, fk_owner_id: 1, user_email: 'opm@example.com' });
    expect(logEvent).toHaveBeenCalledTimes(1);
    expect(logEvent.mock.calls[0][0].description).toBe('Test Opm clicked OK on the new flight request alert for EXT-2');
  });

  it('refuses a request outside the user scope', async () => {
    findScoped.mockResolvedValue(null);
    expect(await acknowledgeAlert(opm, 99)).toBe(false);
    expect(createMany).not.toHaveBeenCalled();
  });
});
