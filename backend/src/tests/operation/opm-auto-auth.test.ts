/**
 * OPM Auto Auth: a pilot's mission is created already approved, in the OPM's name, when the
 * pilot's department has an active OPM with Auto Auth enabled. Otherwise it waits (PENDING).
 * Prisma, e-mail, D-Flight and env are mocked.
 *
 * Run:  npm test -- opm-auto-auth
 */

const prismaMock: Record<string, any> = {
  public_users: { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn() },
  notification: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
  owner: { findUnique: jest.fn().mockResolvedValue({ email_notifications_enabled: false }) },
};
jest.mock('@/lib/prisma', () => ({ prisma: prismaMock }));
jest.mock('@/backend/config/env', () => ({ env: { APP_URL: 'https://app.test' } }));
jest.mock('@/backend/services/integrations/dflight-mission-authorization-service', () => ({
  authorizeMissionWithDFlight: jest.fn(),
  isReportableDFlightFailure: jest.fn(() => false),
}));
jest.mock('../../../../lib/resend/mail', () => ({ sendNotificationEmail: jest.fn() }), { virtual: true });

import {
  autoAuthDeciderId,
  buildInitialApproval,
  findAutoAuthOpm,
  getApprovalEligibility,
  isAwaitingApproval,
  notifyAutoAuthApproved,
} from '@/backend/services/operation/mission-approval-service';
import { autoApprovalText, opmAutoAuthApprovalNote, parseAutoApproval } from '@/lib/opm-auto-approval';

const pilot = { userId: 5, ownerId: 1, role: 'PIC', isManager: false, fullname: 'Pia Pilot' } as any;
const AUTO_OPM = { user_id: 42, email: 'opm@test', first_name: 'Olga', last_name: 'Manager', username: 'olga' };

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.public_users.findUnique.mockResolvedValue({ department: 'North' });
  prismaMock.public_users.findFirst.mockResolvedValue(null);
  prismaMock.public_users.findMany.mockResolvedValue([{ user_id: 7, email: 'other@test' }]);
});

describe('findAutoAuthOpm', () => {
  it('looks only for active OPMs of the department with Auto Auth on', async () => {
    prismaMock.public_users.findFirst.mockResolvedValue(AUTO_OPM);
    const opm = await findAutoAuthOpm(1, 'North');
    expect(opm).toEqual({ user_id: 42, email: 'opm@test', name: 'Olga Manager' });
    expect(prismaMock.public_users.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { fk_owner_id: 1, user_active: 'Y', user_role: { in: ['OPM'] }, department: 'North', opm_auto_auth: true },
    }));
  });

  it('returns null without a department (no query)', async () => {
    expect(await findAutoAuthOpm(1, null)).toBeNull();
    expect(prismaMock.public_users.findFirst).not.toHaveBeenCalled();
  });
});

describe('buildInitialApproval', () => {
  it('is PENDING when no OPM of the department has Auto Auth', async () => {
    const approval = await buildInitialApproval(pilot);
    expect(approval).toMatchObject({ opm_approval_status: 'PENDING', opm_approval_department: 'North', opm_approval_requested_by_user_id: 5 });
    expect(isAwaitingApproval(approval)).toBe(true);
    expect(autoAuthDeciderId(approval)).toBeNull();
  });

  it('is APPROVED in the Auto Auth OPM’s name, with the auto note', async () => {
    prismaMock.public_users.findFirst.mockResolvedValue(AUTO_OPM);
    const approval = await buildInitialApproval(pilot);
    expect(approval).toMatchObject({
      opm_approval_status: 'APPROVED',
      opm_approval_department: 'North',
      opm_approval_requested_by_user_id: 5,
      opm_approval_decided_by_user_id: 42,
      opm_approval_note: 'Auto-approved: Auto Auth is enabled for OPM Olga Manager.',
    });
    expect((approval as { opm_approval_decided_at?: Date }).opm_approval_decided_at).toBeInstanceOf(Date);
    expect(isAwaitingApproval(approval)).toBe(false);
    expect(autoAuthDeciderId(approval)).toBe(42);
  });

  it('is null for roles that need no approval', async () => {
    expect(await buildInitialApproval({ ...pilot, role: 'OPM' })).toBeNull();
    expect(prismaMock.public_users.findFirst).not.toHaveBeenCalled();
  });
});

describe('getApprovalEligibility', () => {
  it('reports no approval needed and names the Auto Auth OPM', async () => {
    prismaMock.public_users.findFirst.mockResolvedValue(AUTO_OPM);
    expect(await getApprovalEligibility(pilot)).toEqual({ required: false, department: 'North', opmCount: 0, autoAuthOpm: 'Olga Manager' });
  });

  it('still requires approval otherwise', async () => {
    expect(await getApprovalEligibility(pilot)).toEqual({ required: true, department: 'North', opmCount: 1 });
  });
});

describe('notifyAutoAuthApproved', () => {
  it('notifies only the Auto Auth OPM', async () => {
    prismaMock.public_users.findUnique.mockResolvedValue({ user_id: 42, email: 'opm@test' });
    await notifyAutoAuthApproved(pilot, 42, [{ pilot_mission_id: 9, mission_code: 'M-9' }]);
    const { data } = prismaMock.notification.createMany.mock.calls[0][0];
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({ fk_user_id: 42, notification_title: 'Mission auto-approved' });
  });
});

describe('auto-approval note', () => {
  it('round-trips and translates', () => {
    const parsed = parseAutoApproval(opmAutoAuthApprovalNote('Olga Manager'));
    expect(parsed).toEqual({ kind: 'opm_auto_auth', opmName: 'Olga Manager' });
    const t = jest.fn((k: string, o?: Record<string, unknown>) => `${k}:${o?.name}`);
    expect(autoApprovalText(t, parsed!)).toBe('operations.opmApproval.autoNote.opmAutoAuth:Olga Manager');
  });
});
