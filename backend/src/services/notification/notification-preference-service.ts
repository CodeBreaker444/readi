 
import { prisma } from '@/lib/prisma';
import {
  getNotificationEvent,
  isEventVisibleTo,
  visibleSections,
  eventDescriptionFor,
  type NotificationChannel,
  type NotificationViewer,
} from '@/config/notification-preferences';
import { MAINTENANCE_EVENTS, OPERATIONS_EVENTS, TRAINING_EVENTS } from '@/config/types/email-notification';
import { isModuleFlagEnabled } from '@/backend/services/settings/module-email-config';

export class NotificationPreferenceError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = 'NotificationPreferenceError';
  }
}

export interface NotificationPreferenceValue {
  platform: boolean;
  email: boolean;
}

export interface NotificationPreferenceUpdate {
  key: string;
  platform?: boolean;
  email?: boolean;
}

export interface NotificationPreferencesView {
  sections: Array<{
    id: string;
    title: string;
    description: string;
    events: Array<{
      key: string;
      label: string;
      description: string;
      channels: NotificationChannel[];
      locked: boolean;
      platform: boolean;
      email: boolean;
      /** False when the company has this email turned off: the switch is shown disabled. */
      emailAvailable: boolean;
    }>;
  }>;
}

interface Viewer extends NotificationViewer {
  userId: number;
  /** When given, email switches the company turned off are reported unavailable. */
  ownerId?: number;
}

/** Emails sent whatever the company's email switches (they have none today). */
const EMAIL_WITHOUT_COMPANY_SWITCH = new Set([
  'slot.request_submitted', 'slot.approval_reminder', 'slot.group_published', 'slot.request_confirmation',
  'slot.approved', 'slot.assigned', 'slot.rejected', 'slot.changed',
  'maintenance.insurance_expiring',
  'flight_request.received', 'flight_request.pic_assigned', 'flight_request.assigned_to_you',
]);

const MODULE_EVENT_TYPES: Record<string, ReadonlySet<string>> = {
  maintenance: new Set(MAINTENANCE_EVENTS.map((e) => e.eventType)),
  operations: new Set(OPERATIONS_EVENTS.map((e) => e.eventType)),
  training: new Set(TRAINING_EVENTS.map((e) => e.eventType)),
};

/**
 * Whether the company would send each event's email, mirroring the senders:
 *  - module emails (mission, calendar, training, maintenance tickets/alerts): the module's company switch
 *    AND the event's switch in Settings → Email notifications;
 *  - slot booking and insurance emails: always (no company switch);
 *  - every other email: the company-wide email switch.
 * Without an ownerId everything is available.
 */
export async function getEmailAvailability(ownerId: number | undefined): Promise<(eventKey: string) => boolean> {
  if (!ownerId) return () => true;
  const [owner, configs] = await Promise.all([
    prisma.owner.findUnique({
      where: { owner_id: ownerId },
      select: {
        email_notifications_enabled: true,
        operation_email_enabled: true,
        system_email_enabled: true,
        training_email_enabled: true,
      },
    }),
    prisma.module_email_notification_config.findMany({
      where: { fk_owner_id: ownerId, is_enabled: true },
      select: { module_name: true, event_type: true },
    }),
  ]);
  const enabledEvents = new Set(configs.map((c) => `${c.module_name}.${c.event_type}`));

  return (eventKey) => {
    if (EMAIL_WITHOUT_COMPANY_SWITCH.has(eventKey)) return true;
    if (!owner) return false;
    const [moduleName, eventType] = eventKey.split('.');
    if (MODULE_EVENT_TYPES[moduleName]?.has(eventType)) {
      return isModuleFlagEnabled(owner, moduleName) && enabledEvents.has(eventKey);
    }
    return owner.email_notifications_enabled === true;
  };
}

/** Sections and events the user sees, with their current values (defaults filled in). */
export async function getNotificationPreferences(viewer: Viewer): Promise<NotificationPreferencesView> {
  const rows = await prisma.user_notification_preference.findMany({
    where: { fk_user_id: viewer.userId },
    select: { event_key: true, platform_enabled: true, email_enabled: true },
  });
  const stored = new Map(rows.map((r) => [r.event_key, r]));
  const emailAvailable = await getEmailAvailability(viewer.ownerId);

  return {
    sections: visibleSections(viewer).map((s) => ({
      id: s.id,
      title: s.title,
      description: s.description,
      events: s.events.map((e) => {
        const row = e.locked ? undefined : stored.get(e.key);
        return {
          key: e.key,
          label: e.label,
          description: eventDescriptionFor(e, viewer.role),
          channels: [...e.channels],
          locked: !!e.locked,
          platform: e.channels.includes('platform') ? (row?.platform_enabled ?? true) : false,
          email: e.channels.includes('email') ? (row?.email_enabled ?? true) : false,
          emailAvailable: e.channels.includes('email') && emailAvailable(e.key),
        };
      }),
    })),
  };
}

/**
 * Save the user's changes. Each update must name an event the user sees, that is not locked, and
 * only channels that event is delivered on. Fields left out keep their current value.
 */
export async function updateNotificationPreferences(
  viewer: Viewer,
  updates: NotificationPreferenceUpdate[],
): Promise<void> {
  const emailAvailable = updates.some((u) => u.email !== undefined)
    ? await getEmailAvailability(viewer.ownerId)
    : () => true;
  for (const u of updates) {
    const event = getNotificationEvent(u.key);
    if (!event || !isEventVisibleTo(event, viewer)) {
      throw new NotificationPreferenceError(`Unknown notification: ${u.key}`);
    }
    if (event.locked) {
      throw new NotificationPreferenceError(`“${event.label}” cannot be turned off`);
    }
    if (u.platform !== undefined && !event.channels.includes('platform')) {
      throw new NotificationPreferenceError(`“${event.label}” has no platform notification`);
    }
    if (u.email !== undefined && !event.channels.includes('email')) {
      throw new NotificationPreferenceError(`“${event.label}” has no email notification`);
    }
    if (u.email !== undefined && !emailAvailable(u.key)) {
      throw new NotificationPreferenceError(`Email for “${event.label}” is turned off by your company`);
    }
  }

  const now = new Date();
  await prisma.$transaction(
    updates
      .filter((u) => u.platform !== undefined || u.email !== undefined)
      .map((u) =>
        prisma.user_notification_preference.upsert({
          where: { fk_user_id_event_key: { fk_user_id: viewer.userId, event_key: u.key } },
          create: {
            fk_user_id: viewer.userId,
            event_key: u.key,
            platform_enabled: u.platform ?? true,
            email_enabled: u.email ?? true,
            updated_at: now,
          },
          update: {
            ...(u.platform !== undefined && { platform_enabled: u.platform }),
            ...(u.email !== undefined && { email_enabled: u.email }),
            updated_at: now,
          },
        }),
      ),
  );
}

/** Reset every stored preference of the user to the defaults. */
export async function resetNotificationPreferences(userId: number): Promise<void> {
  await prisma.user_notification_preference.deleteMany({ where: { fk_user_id: userId } });
}

// ───────────────────────── Delivery filters ─────────────────────────

function isLocked(eventKey: string): boolean {
  return getNotificationEvent(eventKey)?.locked === true;
}

/** User ids (of the given ones) who turned this event off on this channel. */
async function optedOutUserIds(
  userIds: number[],
  eventKey: string,
  channel: NotificationChannel,
): Promise<Set<number>> {
  const rows = await prisma.user_notification_preference.findMany({
    where: {
      fk_user_id: { in: userIds },
      event_key: eventKey,
      ...(channel === 'platform' ? { platform_enabled: false } : { email_enabled: false }),
    },
    select: { fk_user_id: true },
  });
  return new Set(rows.map((r) => r.fk_user_id));
}

/**
 * Keep the recipients who want this event on this channel. `getUserId` picks the user id from
 * each item, so it works for plain id lists and for recipient objects alike.
 */
export async function filterRecipients<T>(
  items: T[],
  getUserId: (item: T) => number,
  eventKey: string,
  channel: NotificationChannel,
): Promise<T[]> {
  if (!items.length || isLocked(eventKey)) return items;
  try {
    const ids = [...new Set(items.map(getUserId))];
    const out = await optedOutUserIds(ids, eventKey, channel);
    return out.size ? items.filter((i) => !out.has(getUserId(i))) : items;
  } catch (err) {
    console.error(`[notification-preferences] filter failed for ${eventKey}/${channel}; sending to all:`, err);
    return items;
  }
}

/** Same as filterRecipients for a list of user ids. */
export function filterUserIds(
  userIds: number[],
  eventKey: string,
  channel: NotificationChannel,
): Promise<number[]> {
  return filterRecipients(userIds, (id) => id, eventKey, channel);
}

/**
 * Remove addresses of users who turned this event's email off. For senders that only have email
 * addresses (module emails, insurance alerts). Addresses that are not a user's are kept.
 */
export async function filterEmailRecipients(emails: string[], eventKey: string): Promise<string[]> {
  if (!emails.length || isLocked(eventKey)) return emails;
  try {
    const rows = await prisma.user_notification_preference.findMany({
      where: {
        event_key: eventKey,
        email_enabled: false,
        users: { email: { in: emails, mode: 'insensitive' } },
      },
      select: { users: { select: { email: true } } },
    });
    if (!rows.length) return emails;
    const out = new Set(rows.map((r) => r.users.email?.trim().toLowerCase()).filter(Boolean));
    return emails.filter((e) => !out.has(e.trim().toLowerCase()));
  } catch (err) {
    console.error(`[notification-preferences] email filter failed for ${eventKey}; sending to all:`, err);
    return emails;
  }
}

// ───────────────────────── Who receives what ─────────────────────────

const MODULE_DEFAULT_ROLES: Record<string, ReadonlyArray<{ eventType: string; defaultRoles: string[] }>> = {
  maintenance: MAINTENANCE_EVENTS,
  operations: OPERATIONS_EVENTS,
  training: TRAINING_EVENTS,
};

/** Module events that also send an in-app notification, independent of the email switches. */
const IN_APP_MODULE_EVENTS = new Set([
  'operations.mission_created', 'operations.mission_started', 'operations.mission_completed',
  'operations.calendar_event_created', 'operations.calendar_event_updated',
  'training.training_created', 'training.training_updated', 'training.training_deleted',
  'training.training_certification_expiring',
]);

/** Slot events for pilots that a non-PIC pilot-group member can receive (slots can be assigned to them). */
const SLOT_PILOT_EVENT_KEYS = ['slot.group_published', 'slot.assigned', 'slot.approved', 'slot.rejected', 'slot.changed'];

/**
 * Settings the user actually receives notifications for, whatever their role or page access,
 * so every recipient gets a switch:
 *  - module events set up for the user's role or for the user directly (or for the event's default
 *    roles when nobody is set). Events with an in-app notification (mission created/started/completed,
 *    calendar, training) count whatever the email switches; the others are email only, so they count
 *    only when the company switched the event on;
 *  - training events, for the owner of a training course;
 *  - the pilot slot events, for members of a pilot group (an OPM can assign them slots).
 * Fails soft: on error, returns what it has.
 */
export async function getReceivedEventKeys(user: { userId: number; ownerId: number; role: string }): Promise<Set<string>> {
  const keys = new Set<string>();
  const add = (key: string) => { if (getNotificationEvent(key)) keys.add(key); };
  try {
    const [configs, trainerCount, groupCount] = await Promise.all([
      prisma.module_email_notification_config.findMany({
        where: { fk_owner_id: user.ownerId },
        select: { module_name: true, event_type: true, is_enabled: true, notification_roles: true, notification_user_ids: true },
      }),
      prisma.training.count({ where: { trainer_user_id: user.userId } }),
      prisma.pilot_group_member.count({ where: { fk_user_id: user.userId } }),
    ]);

    const byKey = new Map(configs.map((c) => [`${c.module_name}.${c.event_type}`, c]));
    for (const [moduleName, events] of Object.entries(MODULE_DEFAULT_ROLES)) {
      for (const e of events) {
        const key = `${moduleName}.${e.eventType}`;
        const c = byKey.get(key);
        if (!IN_APP_MODULE_EVENTS.has(key) && c?.is_enabled !== true) continue;
        const configured = !!c && (c.notification_roles.length > 0 || c.notification_user_ids.length > 0);
        const roles = configured ? c!.notification_roles : e.defaultRoles;
        if (roles.includes(user.role) || (configured && c!.notification_user_ids.includes(user.userId))) add(key);
      }
    }
    if (trainerCount > 0) {
      for (const e of TRAINING_EVENTS) add(`training.${e.eventType}`);
    }
    if (groupCount > 0) {
      for (const key of SLOT_PILOT_EVENT_KEYS) add(key);
    }
  } catch (err) {
    console.error('[notification-preferences] could not resolve received events:', err);
  }
  return keys;
}
