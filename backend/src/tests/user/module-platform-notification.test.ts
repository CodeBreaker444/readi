/**
 * In-app notifications for module events (mission created/started/completed, calendar, training).
 * Prisma is mocked.
 *
 * Run:  npm test -- module-platform-notification
 */

const prismaMock: Record<string, any> = {
  module_email_notification_config: { findUnique: jest.fn() },
  public_users: { findMany: jest.fn() },
  notification: { createMany: jest.fn() },
  user_notification_preference: { findMany: jest.fn() },
};
jest.mock('@/lib/prisma', () => ({ prisma: prismaMock }));

import { dispatchModulePlatformNotification } from '@/backend/services/settings/module-platform-notification';

const n = { title: 'T', message: 'M', actionUrl: '/x' };
const ENABLED_EMPTY = { is_enabled: true, notification_roles: [], notification_user_ids: [] };

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.user_notification_preference.findMany.mockResolvedValue([]);
  prismaMock.public_users.findMany.mockResolvedValue([{ user_id: 1 }, { user_id: 2 }]);
});

it('uses the configured roles and users', async () => {
  prismaMock.module_email_notification_config.findUnique.mockResolvedValue({
    notification_roles: ['TM'], notification_user_ids: [9], is_enabled: true,
  });
  await dispatchModulePlatformNotification(7, 'training', 'training_created', n);
  expect(prismaMock.public_users.findMany.mock.calls[0][0].where).toMatchObject({
    fk_owner_id: 7,
    OR: [{ user_role: { in: ['TM'] } }, { user_id: { in: [9] } }],
  });
  expect(prismaMock.notification.createMany).toHaveBeenCalledTimes(1);
});

it('is sent even when the email is switched off, to the default roles when nothing is set up', async () => {
  prismaMock.module_email_notification_config.findUnique.mockResolvedValue(null);
  await dispatchModulePlatformNotification(7, 'operations', 'mission_created', n);
  expect(prismaMock.public_users.findMany.mock.calls[0][0].where.OR).toEqual([
    { user_role: { in: ['OPM', 'ADMIN', 'PIC'] } },
  ]);
  expect(prismaMock.notification.createMany).toHaveBeenCalledTimes(1);
});

it('uses the configured recipients even when the email event is switched off', async () => {
  prismaMock.module_email_notification_config.findUnique.mockResolvedValue({
    notification_roles: ['TM'], notification_user_ids: [], is_enabled: false,
  });
  await dispatchModulePlatformNotification(7, 'training', 'training_created', n);
  expect(prismaMock.public_users.findMany.mock.calls[0][0].where.OR).toEqual([{ user_role: { in: ['TM'] } }]);
  expect(prismaMock.notification.createMany).toHaveBeenCalledTimes(1);
});

it("falls back to the event's default roles when no recipients are configured", async () => {
  prismaMock.module_email_notification_config.findUnique.mockResolvedValue(ENABLED_EMPTY);
  await dispatchModulePlatformNotification(7, 'operations', 'mission_created', n);
  expect(prismaMock.public_users.findMany.mock.calls[0][0].where.OR).toEqual([
    { user_role: { in: ['OPM', 'ADMIN', 'PIC'] } },
  ]);
});

it('adds extra users such as the course owner', async () => {
  prismaMock.module_email_notification_config.findUnique.mockResolvedValue(ENABLED_EMPTY);
  await dispatchModulePlatformNotification(7, 'training', 'training_updated', { ...n, extraUserIds: [42, null] });
  expect(prismaMock.public_users.findMany.mock.calls[0][0].where.OR).toContainEqual({ user_id: { in: [42] } });
});

it('skips users who turned the platform notification off', async () => {
  prismaMock.module_email_notification_config.findUnique.mockResolvedValue(ENABLED_EMPTY);
  prismaMock.user_notification_preference.findMany.mockResolvedValue([{ fk_user_id: 2 }]);
  await dispatchModulePlatformNotification(7, 'operations', 'mission_started', n);
  const rows = prismaMock.notification.createMany.mock.calls[0][0].data;
  expect(rows.map((r: any) => r.fk_user_id)).toEqual([1]);
  expect(rows[0]).toMatchObject({ notification_type: 'OPERATIONS', notification_title: 'T', action_url: '/x' });
});

it('never throws', async () => {
  prismaMock.module_email_notification_config.findUnique.mockRejectedValue(new Error('db down'));
  jest.spyOn(console, 'error').mockImplementation(() => {});
  await expect(dispatchModulePlatformNotification(7, 'operations', 'mission_started', n)).resolves.toBeUndefined();
});
