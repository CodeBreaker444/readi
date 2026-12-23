/**
 * Profile notification settings: catalog invariants, read/save validation, and the delivery filters.
 * Prisma is mocked.
 *
 * Run:  npm test -- notification-preferences
 */

const prismaMock: Record<string, any> = {
  user_notification_preference: {
    findMany: jest.fn(),
    upsert: jest.fn((args) => args),
    deleteMany: jest.fn(),
  },
  $transaction: jest.fn(async (ops) => ops),
  module_email_notification_config: { findMany: jest.fn() },
  training: { count: jest.fn() },
  pilot_group_member: { count: jest.fn() },
  owner: { findUnique: jest.fn() },
};
jest.mock('@/lib/prisma', () => ({ prisma: prismaMock }));

import {
  filterEmailRecipients,
  filterRecipients,
  filterUserIds,
  getEmailAvailability,
  getNotificationPreferences,
  getReceivedEventKeys,
  NotificationPreferenceError,
  updateNotificationPreferences,
} from '@/backend/services/notification/notification-preference-service';
import { MAINTENANCE_EVENTS, OPERATIONS_EVENTS, TRAINING_EVENTS } from '@/config/types/email-notification';
import { NOTIFICATION_SECTIONS, visibleSections } from '@/config/notification-preferences';

const findMany = prismaMock.user_notification_preference.findMany as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  findMany.mockResolvedValue([]);
});

describe('catalog', () => {
  const allKeys = NOTIFICATION_SECTIONS.flatMap((s) => s.events.map((e) => e.key));

  it('has unique keys', () => {
    expect(new Set(allKeys).size).toBe(allKeys.length);
  });

  it('covers every module email event with the key the dispatcher builds', () => {
    const moduleKeys = [
      ...MAINTENANCE_EVENTS.map((e) => `maintenance.${e.eventType}`),
      ...OPERATIONS_EVENTS.map((e) => `operations.${e.eventType}`),
      ...TRAINING_EVENTS.map((e) => `training.${e.eventType}`),
    ];
    for (const key of moduleKeys) {
      const event = NOTIFICATION_SECTIONS.flatMap((s) => s.events).find((e) => e.key === key);
      expect(event).toBeDefined();
      expect(event!.channels).toContain('email');
    }
  });

  it('shows slot approval events to pilots and request events to OPMs only', () => {
    const keys = (role: string) => visibleSections({ role }).flatMap((s) => s.events.map((e) => e.key));
    expect(keys('PIC')).toEqual(expect.arrayContaining(['slot.approved', 'slot.rejected']));
    expect(keys('PIC')).not.toContain('slot.request_submitted');
    expect(keys('OPM')).toContain('slot.request_submitted');
    expect(keys('OPM')).not.toContain('slot.approved');
  });

  it('shows approval requests to everyone who receives them: OPMs, admins, superadmins and department managers', () => {
    const keys = (role: string, mgr = false) => visibleSections({ role, isManager: mgr }).flatMap((s) => s.events.map((e) => e.key));
    for (const role of ['OPM', 'ADMIN', 'SUPERADMIN']) expect(keys(role)).toContain('mission.approval_requested');
    expect(keys('SM', true)).toContain('mission.approval_requested');
    expect(keys('SM', false)).not.toContain('mission.approval_requested');
  });

  it('shows a setting to a user who receives it, whatever their role or pages', () => {
    const viewer = { role: 'VM', pages: new Set<any>(), receives: new Set(['operations.mission_created', 'slot.assigned']) };
    const keys = visibleSections(viewer).flatMap((s) => s.events.map((e) => e.key));
    expect(keys).toEqual(expect.arrayContaining(['operations.mission_created', 'slot.assigned']));
    expect(keys).not.toContain('operations.mission_started');
  });

  it('shows direct messages (tasks, communications) to everyone', () => {
    const keys = visibleSections({ role: 'VM', pages: new Set() }).flatMap((s) => s.events.map((e) => e.key));
    expect(keys).toEqual(['planning.assignment', 'communication.message']);
  });

  it('shows mission assigned and mission approved/denied to PICs only', () => {
    const keys = (role: string) => visibleSections({ role }).flatMap((s) => s.events.map((e) => e.key));
    expect(keys('PIC')).toEqual(expect.arrayContaining(['operations.mission_assigned', 'mission.approval_decided']));
    for (const role of ['ADMIN', 'OPM', 'SM', 'AM', 'RM', 'TM']) {
      expect(keys(role)).not.toContain('operations.mission_assigned');
      expect(keys(role)).not.toContain('mission.approval_decided');
    }
  });

  it('has no D-Flight setting', () => {
    expect(NOTIFICATION_SECTIONS.flatMap((s) => s.events).some((e) => e.key === 'mission.dflight_alert')).toBe(false);
  });

  it('every event except direct messages names the pages it is about', () => {
    const direct = ['planning.assignment', 'communication.message'];
    for (const e of NOTIFICATION_SECTIONS.flatMap((s) => s.events)) {
      if (direct.includes(e.key)) expect(e.pages).toBeUndefined();
      else expect(e.pages?.length).toBeGreaterThan(0);
    }
  });

  it('hides settings for pages the user cannot open', () => {
    const keys = (pages: string[]) =>
      visibleSections({ role: 'PIC', pages: new Set(pages) as any }).flatMap((s) => s.events.map((e) => e.key));
    const onlySlots = keys(['operation_slot_booking']);
    expect(onlySlots).toContain('slot.approved');
    expect(onlySlots).not.toContain('operations.mission_assigned');
    expect(onlySlots).not.toContain('maintenance.ticket_created');
    expect(onlySlots).not.toContain('training.training_created');
    expect(visibleSections({ role: 'PIC', pages: new Set() }).map((s) => s.id)).toEqual(['planning']);
  });

  it('shows a setting when the user can open any one of its pages', () => {
    const keys = visibleSections({ role: 'PIC', pages: new Set(['planning_dashboard']) as any })
      .flatMap((s) => s.events.map((e) => e.key));
    expect(keys).toEqual(expect.arrayContaining(['planning.assignment', 'communication.message']));
  });
});

describe('getNotificationPreferences', () => {
  it('words approval requests for admins to include pilots with no department', async () => {
    const desc = async (role: string) => (await getNotificationPreferences({ userId: 1, role }))
      .sections.flatMap((s) => s.events).find((e) => e.key === 'mission.approval_requested')!.description;
    expect(await desc('OPM')).toBe('A pilot of your department submits a mission that needs your approval.');
    expect(await desc('ADMIN')).toBe('A pilot of your department, or with no department, submits a mission that needs your approval.');
  });

  it('defaults to on and applies stored opt-outs', async () => {
    findMany.mockResolvedValue([{ event_key: 'slot.approved', platform_enabled: true, email_enabled: false }]);
    const view = await getNotificationPreferences({ userId: 5, role: 'PIC' });
    const events = view.sections.flatMap((s) => s.events);
    expect(events.find((e) => e.key === 'slot.approved')).toMatchObject({ platform: true, email: false });
    expect(events.find((e) => e.key === 'slot.rejected')).toMatchObject({ platform: true, email: true });
  });

  it('offers both channels for every event', async () => {
    const view = await getNotificationPreferences({ userId: 5, role: 'ADMIN' });
    for (const e of view.sections.flatMap((s) => s.events)) {
      expect(e).toMatchObject({ channels: ['platform', 'email'], platform: true, email: true, locked: false });
    }
  });
});

describe('updateNotificationPreferences', () => {
  const pic = { userId: 5, role: 'PIC', pages: new Set(['operation_mission_table', 'operation_slot_booking'] as const) };

  it('upserts only the channels given', async () => {
    await updateNotificationPreferences(pic, [{ key: 'slot.approved', email: false }]);
    const call = prismaMock.user_notification_preference.upsert.mock.calls[0][0];
    expect(call.where).toEqual({ fk_user_id_event_key: { fk_user_id: 5, event_key: 'slot.approved' } });
    expect(call.create).toMatchObject({ platform_enabled: true, email_enabled: false });
    expect(call.update).not.toHaveProperty('platform_enabled');
    expect(call.update).toMatchObject({ email_enabled: false });
  });

  it.each([
    ['unknown key', { key: 'nope', email: false }],
    ['event hidden from the role', { key: 'slot.request_submitted', email: false }],
    ['event for a page the user cannot open', { key: 'maintenance.ticket_closed', email: false }],
    ['D-Flight alert (not a setting)', { key: 'mission.dflight_alert', platform: false }],
  ])('rejects %s', async (_label, update) => {
    await expect(updateNotificationPreferences(pic, [update])).rejects.toBeInstanceOf(NotificationPreferenceError);
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });
});

describe('delivery filters', () => {
  it('drops users who opted out of the channel', async () => {
    findMany.mockResolvedValue([{ fk_user_id: 2 }]);
    await expect(filterUserIds([1, 2, 3], 'slot.approved', 'email')).resolves.toEqual([1, 3]);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { fk_user_id: { in: [1, 2, 3] }, event_key: 'slot.approved', email_enabled: false },
    }));
  });

  it('works on recipient objects', async () => {
    findMany.mockResolvedValue([{ fk_user_id: 1 }]);
    const out = await filterRecipients([{ userId: 1 }, { userId: 2 }], (t) => t.userId, 'slot.approved', 'platform');
    expect(out).toEqual([{ userId: 2 }]);
  });


  it('fails open when preferences cannot be read', async () => {
    findMany.mockRejectedValue(new Error('db down'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    await expect(filterUserIds([1, 2], 'slot.approved', 'email')).resolves.toEqual([1, 2]);
  });

  it('filters email addresses case-insensitively and keeps non-users', async () => {
    findMany.mockResolvedValue([{ users: { email: 'Pilot@Example.com' } }]);
    const out = await filterEmailRecipients(['pilot@example.com', 'external@example.com'], 'maintenance.ticket_created');
    expect(out).toEqual(['external@example.com']);
  });
});

describe('getReceivedEventKeys', () => {
  const user = { userId: 5, ownerId: 7, role: 'VM' };
  beforeEach(() => {
    prismaMock.module_email_notification_config.findMany.mockResolvedValue([]);
    prismaMock.training.count.mockResolvedValue(0);
    prismaMock.pilot_group_member.count.mockResolvedValue(0);
  });

  it('includes module events set up for the role or the user; in-app ones even when the email is off', async () => {
    prismaMock.module_email_notification_config.findMany.mockResolvedValue([
      { module_name: 'operations', event_type: 'mission_created', is_enabled: false, notification_roles: ['VM'], notification_user_ids: [] },
      { module_name: 'operations', event_type: 'mission_started', is_enabled: true, notification_roles: ['OPM'], notification_user_ids: [5] },
      { module_name: 'operations', event_type: 'mission_completed', is_enabled: true, notification_roles: ['OPM'], notification_user_ids: [] },
      { module_name: 'maintenance', event_type: 'ticket_created', is_enabled: false, notification_roles: ['VM'], notification_user_ids: [] },
      { module_name: 'maintenance', event_type: 'ticket_closed', is_enabled: true, notification_roles: ['VM'], notification_user_ids: [] },
    ]);
    const keys = await getReceivedEventKeys(user);
    expect([...keys].sort()).toEqual(['maintenance.ticket_closed', 'operations.mission_created', 'operations.mission_started']);
    expect(prismaMock.module_email_notification_config.findMany.mock.calls[0][0].where).toEqual({ fk_owner_id: 7 });
  });

  it("uses the event's default roles when nobody is set up", async () => {
    const tm = [...(await getReceivedEventKeys({ ...user, role: 'TM' }))];
    expect(tm).toEqual(expect.arrayContaining(['training.training_created', 'training.training_certification_expiring']));
    expect(tm).not.toContain('operations.mission_created');
    expect([...(await getReceivedEventKeys(user))]).toEqual([]);
  });

  it('includes training events for course owners and pilot slot events for pilot-group members', async () => {
    prismaMock.training.count.mockResolvedValue(1);
    prismaMock.pilot_group_member.count.mockResolvedValue(2);
    const keys = await getReceivedEventKeys(user);
    expect([...keys]).toEqual(expect.arrayContaining(['training.training_created', 'slot.assigned', 'slot.group_published']));
    expect([...keys]).not.toContain('slot.request_submitted');
  });

  it('returns nothing rather than failing', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    prismaMock.module_email_notification_config.findMany.mockRejectedValue(new Error('db down'));
    await expect(getReceivedEventKeys(user)).resolves.toEqual(new Set());
  });
});

describe('email availability (company switches)', () => {
  const owner = (o: Partial<Record<string, boolean>>) => ({
    email_notifications_enabled: true, operation_email_enabled: true, system_email_enabled: true, training_email_enabled: true, ...o,
  });
  const enabled = (...keys: string[]) => keys.map((k) => ({ module_name: k.split('.')[0], event_type: k.split('.')[1] }));

  beforeEach(() => {
    prismaMock.owner.findUnique.mockResolvedValue(owner({}));
    prismaMock.module_email_notification_config.findMany.mockResolvedValue(enabled('operations.mission_created'));
  });

  it('needs both the module switch and the event switch for module emails', async () => {
    let available = await getEmailAvailability(7);
    expect(available('operations.mission_created')).toBe(true);
    expect(available('operations.mission_started')).toBe(false);

    prismaMock.owner.findUnique.mockResolvedValue(owner({ operation_email_enabled: false }));
    available = await getEmailAvailability(7);
    expect(available('operations.mission_created')).toBe(false);
  });

  it('uses the company-wide switch for other emails, and none for slot and insurance emails', async () => {
    prismaMock.owner.findUnique.mockResolvedValue(owner({ email_notifications_enabled: false }));
    const available = await getEmailAvailability(7);
    expect(available('mission.approval_requested')).toBe(false);
    expect(available('communication.message')).toBe(false);
    expect(available('slot.approved')).toBe(true);
    expect(available('maintenance.insurance_expiring')).toBe(true);
  });

  it('marks unavailable emails in the settings view but keeps the stored choice', async () => {
    findMany.mockResolvedValue([{ event_key: 'operations.mission_created', platform_enabled: true, email_enabled: false }]);
    const view = await getNotificationPreferences({ userId: 5, ownerId: 7, role: 'ADMIN' });
    const events = view.sections.flatMap((s) => s.events);
    expect(events.find((e) => e.key === 'operations.mission_created')).toMatchObject({ email: false, emailAvailable: true });
    expect(events.find((e) => e.key === 'operations.mission_started')).toMatchObject({ email: true, emailAvailable: false });
  });

  it('refuses to change an email the company turned off', async () => {
    const admin = { userId: 5, ownerId: 7, role: 'ADMIN' };
    await expect(updateNotificationPreferences(admin, [{ key: 'operations.mission_started', email: false }]))
      .rejects.toThrow('turned off by your company');
    await expect(updateNotificationPreferences(admin, [{ key: 'operations.mission_started', platform: false }]))
      .resolves.toBeUndefined();
  });
});
