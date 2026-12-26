import type {
  MarkReadPayload,
  Notification,
  NotificationListFilters,
} from "@/config/types/notification";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { revalidateTag, unstable_cache } from "next/cache";
import { sendNotificationEmail } from "../../../../lib/resend/mail";
import { filterRecipients, filterUserIds } from "./notification-preference-service";
import { incrementDailyEmailCount, isDailyEmailLimitReached } from "@/backend/services/email/email-limit-service";
import { env } from "@/backend/config/env";


const MAX_LIST_LIMIT = 500;

const NOTIFICATION_SELECT = {
  notification_id: true,
  notification_message: true,
  notification_title: true,
  notification_type: true,
  notification_data: true,
  is_read: true,
  read_at: true,
  created_at: true,
  action_url: true,
} satisfies Prisma.notificationSelect;

type NotificationRow = Prisma.notificationGetPayload<{ select: typeof NOTIFICATION_SELECT }>;

/** Single mapper shared by the cached unread poll and the filtered list so both return identical shapes. */
function mapNotificationRow(row: NotificationRow): Notification {
  const notifData = (row.notification_data ?? {}) as Record<string, any>;
  const senderFullname: string | null =
    notifData.sender_fullname ??
    (notifData.sender_first_name || notifData.sender_last_name
      ? `${notifData.sender_first_name ?? ""} ${notifData.sender_last_name ?? ""}`.trim()
      : null);

  return {
    notification_id: row.notification_id,
    message: row.notification_message ?? row.notification_title ?? "",
    procedure_name: row.notification_type ?? "",
    is_read: row.is_read ? "Y" : "N",
    created_at: row.created_at?.toISOString() ?? "",
    read_at: row.read_at?.toISOString() ?? null,
    sender_fullname: senderFullname,
    sender_profile: notifData.sender_profile ?? null,
    sender_profile_code: notifData.sender_profile_code ?? null,
    communication_general_id: notifData.communication_general_id ?? null,
    action_url: row.action_url ?? null,
  };
}

function unreadTag(userId: number): string {
  return `notifications-unread-${userId}`;
}

/** Expire the user's cached unread poll immediately so the next read reflects the change. */
function invalidateUnreadCache(userId: number): void {
  revalidateTag(unreadTag(userId), { expire: 0 });
}

/** Parse a YYYY-MM-DD string as a UTC date; returns null for empty or invalid input. */
function parseDay(value: string | undefined): Date | null {
  if (!value) return null;
  const d = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Notifications are a side effect and must never fail the business action that triggered them.
 * Log and swallow.
 */
async function bestEffort(label: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (error) {
    console.error(`[${label}] failed:`, error instanceof Error ? error.message : error);
  }
}

async function fetchUnreadNotifications(userId: number): Promise<Notification[]> {
  const rows = await prisma.notification.findMany({
    where: { fk_user_id: userId, is_read: false },
    select: NOTIFICATION_SELECT,
    orderBy: { created_at: "desc" },
    take: 100,
  });
  return rows.map(mapNotificationRow);
}

export async function listNotifications(
  input: NotificationListFilters,
  userId: number
): Promise<Notification[]> {
  const isLightweightPoll =
    input.status === "UNREAD" &&
    !input.search &&
    !input.procedure_name &&
    !input.date_from &&
    !input.date_to;

  if (isLightweightPoll) {
    const tag = unreadTag(userId);
    return unstable_cache(
      () => fetchUnreadNotifications(userId),
      [tag],
      { revalidate: 8, tags: [tag] },
    )();
  }

  const dateFrom = parseDay(input.date_from);
  const dateToExclusive = parseDay(input.date_to);
  // date_to is inclusive of the whole day: compare against the start of the next day.
  if (dateToExclusive) dateToExclusive.setUTCDate(dateToExclusive.getUTCDate() + 1);

  const where: Prisma.notificationWhereInput = {
    fk_user_id: userId,
    ...(input.status === "READ" && { is_read: true }),
    ...(input.status === "UNREAD" && { is_read: false }),
    // Prisma escapes % and _ in `contains`, so user input is matched literally.
    ...(input.procedure_name && {
      notification_type: { contains: input.procedure_name, mode: "insensitive" },
    }),
    ...(input.search && {
      notification_message: { contains: input.search, mode: "insensitive" },
    }),
    ...((dateFrom || dateToExclusive) && {
      created_at: {
        ...(dateFrom && { gte: dateFrom }),
        ...(dateToExclusive && { lt: dateToExclusive }),
      },
    }),
  };

  const limit = Math.min(Math.max(Math.trunc(input.limit ?? 100) || 100, 1), MAX_LIST_LIMIT);

  const rows = await prisma.notification.findMany({
    where,
    select: NOTIFICATION_SELECT,
    orderBy: { created_at: "desc" },
    take: limit,
  });
  return rows.map(mapNotificationRow);
}


export async function markNotificationRead(
  input: MarkReadPayload,
  userId: number
): Promise<void> {
  await prisma.notification.updateMany({
    where: { notification_id: input.notification_id, fk_user_id: userId },
    data: { is_read: true, read_at: new Date() },
  });
  invalidateUnreadCache(userId);
}


export async function markAllNotificationsRead(
  userId: number
): Promise<{ updated: number }> {
  const { count } = await prisma.notification.updateMany({
    where: { fk_user_id: userId, is_read: false },
    data: { is_read: true, read_at: new Date() },
  });
  invalidateUnreadCache(userId);

  return { updated: count };
}


export async function deleteNotification(
  notification_id: number,
  userId: number
): Promise<void> {
  await prisma.notification.deleteMany({
    where: { notification_id, fk_user_id: userId },
  });
}


async function isEmailNotificationsEnabled(ownerId: number): Promise<boolean> {
  const owner = await prisma.owner.findUnique({
    where: { owner_id: ownerId },
    select: { email_notifications_enabled: true },
  });
  return owner?.email_notifications_enabled === true;
}

/**
 * Fire-and-forget: send a notification to all active users of the given roles within an owner.
 */
export async function sendNotificationToRoles(
  ownerId: number,
  roles: string[],
  title: string,
  message: string,
  actionUrl?: string,
  /** Profile notification setting (config/notification-preferences.ts) that lets users opt out. */
  eventKey?: string
): Promise<void> {
  await bestEffort("sendNotificationToRoles", async () => {
    let users = await prisma.public_users.findMany({
      where: { fk_owner_id: ownerId, user_active: "Y", user_role: { in: roles } },
      select: { user_id: true, email: true },
    });
    if (eventKey) users = await filterRecipients(users, (u) => u.user_id, eventKey, "platform");

    if (!users.length) return;

    await prisma.notification.createMany({
      data: users.map((u) => ({
        fk_user_id: u.user_id,
        notification_title: title,
        notification_message: message,
        notification_type: "MAINTENANCE",
        is_read: false,
        action_url: actionUrl ?? null,
        created_at: new Date(),
      })),
    });
  });
}

export interface AssignmentNotificationPayload {
  pilotUserId: number;
  missionId: number;
  missionCode: string;
  fromUserId: number;
  /** Defaults to Pilot. */
  role?: "Pilot" | "Observer";
}

export async function notifyPilotAssignment(
  assignments: AssignmentNotificationPayload | AssignmentNotificationPayload[]
): Promise<void> {
  const wanted = await filterRecipients(
    Array.isArray(assignments) ? assignments : [assignments],
    (a) => a.pilotUserId,
    "operations.mission_assigned",
    "platform",
  );
  if (!wanted.length) return;
  const rows = wanted.map((a) => ({
    fk_user_id: a.pilotUserId,
    notification_type: "assignment",
    notification_title: "New Assignment",
    notification_message: a.role === "Observer"
      ? `You have been assigned as visual observer to operation ${a.missionCode}`
      : `You have been assigned to operation ${a.missionCode}`,
    notification_data: {
      mission_id: a.missionId,
      task_code: a.missionCode,
      from_user_id: a.fromUserId,
      role: a.role ?? "Pilot",
    },
    priority: "normal",
    is_read: false,
    created_at: new Date(),
  }));

  console.log("[notifyPilotAssignment] inserting", rows.length, "notification(s) for user", rows[0]?.fk_user_id);

  await bestEffort("notifyPilotAssignment", () => prisma.notification.createMany({ data: rows }));
}

export async function sendNotificationToClientManagers(
  toolId: number,
  ownerId: number,
  title: string,
  message: string,
  actionUrl?: string,
  eventKey?: string
): Promise<void> {
  await bestEffort("sendNotificationToClientManagers", async () => {
    const tool = await prisma.tool.findUnique({
      where: { tool_id: toolId },
      select: { assigned_client_id: true },
    });

    const clientId = tool?.assigned_client_id;
    if (!clientId) return;

    let users = await prisma.public_users.findMany({
      where: {
        fk_owner_id: ownerId,
        fk_client_id: clientId,
        user_active: 'Y',
        user_role: { in: ['AM', 'OPM'] },
      },
      select: { user_id: true, email: true },
    });
    if (eventKey) users = await filterRecipients(users, (u) => u.user_id, eventKey, 'platform');

    if (!users.length) return;

    await prisma.notification.createMany({
      data: users.map((u) => ({
        fk_user_id: u.user_id,
        notification_title: title,
        notification_message: message,
        notification_type: 'MAINTENANCE',
        is_read: false,
        action_url: actionUrl ?? null,
        created_at: new Date(),
      })),
    });
  });
}

/**
 * Fire-and-forget: send a notification to a specific user.
 */
export async function sendNotificationToUser(
  userId: number,
  title: string,
  message: string,
  actionUrl?: string,
  eventKey?: string
): Promise<void> {
  if (eventKey && !(await filterUserIds([userId], eventKey, "platform")).length) return;
  await bestEffort("sendNotificationToUser", () =>
    prisma.notification.create({
      data: {
        fk_user_id: userId,
        notification_title: title,
        notification_message: message,
        notification_type: "MAINTENANCE",
        is_read: false,
        action_url: actionUrl ?? null,
        created_at: new Date(),
      },
    }),
  );
}

/**
 * Fire-and-forget: email the given users about an event. Skipped when the company has email
 * notifications off or reached its daily limit; users who turned the event's email off are dropped.
 */
export async function sendEventEmail(args: {
  ownerId: number;
  userIds: number[];
  eventKey: string;
  title: string;
  message: string;
  notificationType: string;
  /** App path, e.g. /operations/table. */
  actionUrl?: string | null;
}): Promise<void> {
  await bestEffort("sendEventEmail", async () => {
    if (!args.userIds.length) return;
    if (!(await isEmailNotificationsEnabled(args.ownerId))) return;

    const userIds = await filterUserIds([...new Set(args.userIds)], args.eventKey, "email");
    if (!userIds.length) return;
    const users = await prisma.public_users.findMany({
      where: { user_id: { in: userIds }, fk_owner_id: args.ownerId, user_active: "Y" },
      select: { email: true },
    });
    const emails = [...new Set(users.map((u) => u.email).filter((e): e is string => !!e))];
    if (!emails.length) return;

    if (await isDailyEmailLimitReached(args.ownerId)) {
      console.warn("[sendEventEmail] daily email limit reached for owner", args.ownerId);
      return;
    }
    const url = args.actionUrl && env.APP_URL ? `${env.APP_URL.replace(/\/$/, "")}${args.actionUrl}` : args.actionUrl ?? null;
    await sendNotificationEmail(emails, args.title, args.message, args.notificationType, url);
    await incrementDailyEmailCount(args.ownerId);
  });
}
