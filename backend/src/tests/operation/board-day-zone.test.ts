/**
 * Daily Board day and auto-abort follow time zones: "today" is the viewer's calendar day (not the UTC day), and a
 * mission is only auto-aborted once its day is over in every zone, so an early-morning mission in a zone ahead of UTC
 * is never aborted in the middle of its own day. Prisma and the board's side services are mocked.
 *
 * Run:  npm test -- board-day-zone
 */

const prismaMock: Record<string, any> = {
  pilot_mission: { findMany: jest.fn(), updateMany: jest.fn() },
  owner: { findUnique: jest.fn() },
  pilot_mission_status: { findFirst: jest.fn() },
  maintenance_ticket: { findMany: jest.fn() },
};
jest.mock('@/lib/prisma', () => ({ prisma: prismaMock }));
jest.mock('@/backend/services/auditLog/audit-log', () => ({ logEvent: jest.fn() }));
jest.mock('@/backend/services/operation/tool-maintenance-status', () => ({ getToolMaintenanceStatusBatch: jest.fn().mockResolvedValue({}) }));
jest.mock('@/backend/services/operation/mission-approval-service', () => ({ getAdminDecidedMissionIds: jest.fn().mockResolvedValue(new Set()) }));
jest.mock('@/backend/services/settings/module-email-notification-service', () => ({
  sendMissionStartedModuleEmail: jest.fn(),
  sendMissionCompletedModuleEmail: jest.fn(),
}));

const notifyMock = jest.fn();
const syncMock = jest.fn();
jest.mock('@/backend/services/mission/dcc-client-status-service', () => ({
  ...jest.requireActual('@/backend/services/mission/dcc-client-status-service'),
  notifyClientMissionStatus: (...args: unknown[]) => notifyMock(...args),
}));
jest.mock('@/backend/services/mission/flight-request-mission-service', () => ({
  ...jest.requireActual('@/backend/services/mission/flight-request-mission-service'),
  syncFlightRequestsForMission: (...args: unknown[]) => syncMock(...args),
}));

import { logEvent } from '@/backend/services/auditLog/audit-log';
import { AUTO_ABORT_GRACE_HOURS, autoAbortStaleMissions } from '@/backend/services/operation/auto-abort-service';
import { getMissionBoard } from '@/backend/services/operation/operation-board-service';

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.pilot_mission.findMany.mockResolvedValue([]);
  prismaMock.owner.findUnique.mockResolvedValue({ d_flight_enabled: false });
  prismaMock.pilot_mission_status.findFirst.mockResolvedValue(null);
});

// 06:00 on 17 Nov in India = 00:30 UTC. 03:00 India that day = 21:30 UTC on 16 Nov, which is "yesterday" in UTC.
const NOW = new Date('2026-11-17T00:30:00Z');
const THREE_AM_IST = new Date('2026-11-16T21:30:00Z');

describe('auto-abort', () => {
  it('only looks at missions scheduled more than the grace period ago, so an early-morning mission in India is safe', async () => {
    await autoAbortStaleMissions(7, NOW);

    const before: Date = prismaMock.pilot_mission.findMany.mock.calls[0][0].where.scheduled_start.lt;
    expect(AUTO_ABORT_GRACE_HOURS).toBe(25);
    expect(before.toISOString()).toBe('2026-11-15T23:30:00.000Z');
    // The old rule used UTC midnight (17 Nov 00:00Z), which would have aborted the 03:00 India mission at 06:00 India.
    expect(THREE_AM_IST.getTime()).toBeGreaterThan(before.getTime());
    expect(THREE_AM_IST.getTime()).toBeLessThan(Date.parse('2026-11-17T00:00:00Z'));
  });

  it('still aborts a planned mission that is older than any zone could call today', async () => {
    prismaMock.pilot_mission.findMany.mockResolvedValue([{ pilot_mission_id: 1, mission_code: 'M-1', mission_name: 'old' }]);
    prismaMock.pilot_mission.updateMany.mockResolvedValue({ count: 1 });

    await expect(autoAbortStaleMissions(7, NOW)).resolves.toEqual({ aborted: 1 });
    expect(prismaMock.pilot_mission.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status_name: 'ABORTED', fk_mission_status_id: 5 }) }),
    );
  });

  it('checks again while aborting, so a mission started or aborted a moment ago is left alone and not notified', async () => {
    prismaMock.pilot_mission.findMany.mockResolvedValue([
      { pilot_mission_id: 1, mission_code: 'M-1', mission_name: 'taken' },
      { pilot_mission_id: 2, mission_code: 'M-2', mission_name: 'no-show' },
    ]);
    prismaMock.pilot_mission.updateMany.mockImplementation(async ({ where }: any) => ({ count: where.pilot_mission_id === 2 ? 1 : 0 }));

    await expect(autoAbortStaleMissions(7, NOW)).resolves.toEqual({ aborted: 1 });

    const listed = prismaMock.pilot_mission.findMany.mock.calls[0][0].where;
    expect(prismaMock.pilot_mission.updateMany.mock.calls.map((c: any[]) => c[0].where)).toEqual([
      { ...listed, pilot_mission_id: 1 },
      { ...listed, pilot_mission_id: 2 },
    ]);
    expect(listed).toMatchObject({ fk_owner_id: 7, fk_mission_status_id: 1, actual_start: null, actual_end: null });
    expect(notifyMock.mock.calls.map((c) => c[0])).toEqual([2]);
    expect(syncMock.mock.calls).toEqual([[2]]);
    expect(logEvent).toHaveBeenCalledTimes(1);
  });

  it('never aborts an in-progress mission: only PLANNED missions are looked at', async () => {
    await autoAbortStaleMissions(7, NOW);

    expect(prismaMock.pilot_mission.findMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.pilot_mission.findMany.mock.calls[0][0].where.fk_mission_status_id).toBe(1);
  });
});

describe('Daily Board day', () => {
  // call 0 is the auto-abort lookup; then scheduled, in progress and done
  const scheduledWindow = () => prismaMock.pilot_mission.findMany.mock.calls[1][0].where.AND[0].OR[1].scheduled_start;
  const doneWindow = () => prismaMock.pilot_mission.findMany.mock.calls[3][0].where.actual_end;

  it("uses the viewer's calendar day: India's 17 Nov runs from 16 Nov 18:30 UTC to 17 Nov 18:29:59.999 UTC", async () => {
    await getMissionBoard(7, 11, 'PIC', 'Asia/Kolkata', NOW);

    for (const w of [scheduledWindow(), doneWindow()]) {
      expect(w.gte.toISOString()).toBe('2026-11-16T18:30:00.000Z');
      expect(w.lte.toISOString()).toBe('2026-11-17T18:29:59.999Z');
    }
    // so the 03:00 India mission is on today's board
    expect(THREE_AM_IST.getTime()).toBeGreaterThanOrEqual(scheduledWindow().gte.getTime());
  });

  it('keeps the UTC day when no zone is given', async () => {
    await getMissionBoard(7, 11, 'PIC', undefined, NOW);

    expect(scheduledWindow().gte.toISOString()).toBe('2026-11-17T00:00:00.000Z');
    expect(scheduledWindow().lte.toISOString()).toBe('2026-11-17T23:59:59.999Z');
  });
});

describe('Daily Board in-progress column', () => {
  it('shows in-progress missions whatever day they were scheduled for', async () => {
    await getMissionBoard(7, 1, 'ADMIN', 'UTC', NOW);

    const inProgress = prismaMock.pilot_mission.findMany.mock.calls[2][0].where;
    expect(inProgress.fk_mission_status_id.in).toEqual(expect.arrayContaining([2]));
    expect(inProgress.OR).toBeUndefined();
    expect(inProgress.scheduled_start).toBeUndefined();
    expect(inProgress.actual_start).toBeUndefined();
  });
});

describe('Daily Board in-progress column with owner-specific status ids', () => {
  it('queries by the owner-specific in-progress id so a started mission does not vanish', async () => {
    prismaMock.pilot_mission_status.findFirst.mockImplementation(async ({ where }: any) =>
      where.status_code.in.includes('IN_PROGRESS') ? { status_id: 47 } : { status_id: 48 });

    await getMissionBoard(7, 1, 'ADMIN', 'UTC', NOW);

    const wheres = prismaMock.pilot_mission.findMany.mock.calls.map((c: any[]) => c[0].where);
    const inProgress = wheres.find((w: any) => w.fk_mission_status_id?.in?.includes(47));
    const done = wheres.find((w: any) => w.fk_mission_status_id?.in?.includes(48));
    expect(inProgress.fk_mission_status_id.in).toEqual(expect.arrayContaining([2, 47]));
    expect(done.fk_mission_status_id.in).toEqual(expect.arrayContaining([3, 48]));
  });
});
