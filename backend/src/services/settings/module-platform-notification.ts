import { prisma } from "@/lib/prisma";
import {
  MAINTENANCE_EVENTS,
  OPERATIONS_EVENTS,
  TRAINING_EVENTS,
} from "@/config/types/email-notification";
import { filterUserIds } from "@/backend/services/notification/notification-preference-service";
import { getModuleEmailConfig } from "./module-email-config";

const DEFAULT_ROLES: Record<string, ReadonlyArray<{ eventType: string; defaultRoles: string[] }>> = {
  maintenance: MAINTENANCE_EVENTS,
  operations: OPERATIONS_EVENTS,
  training: TRAINING_EVENTS,
};

export interface ModulePlatformNotification {
  title: string;
  message: string;
  actionUrl?: string;
  data?: Record<string, unknown>;
  /** Always notified in addition to the configured recipients (e.g. the course owner). */
  extraUserIds?: (number | null | undefined)[];
}

export async function dispatchModulePlatformNotification(
  ownerId: number,
  moduleName: string,
  eventType: string,
  n: ModulePlatformNotification,
): Promise<void> {
  try {
    const config = await getModuleEmailConfig(ownerId, moduleName, eventType);
    // Only events the company switched on in Settings -> Email notifications. The company-wide
    // email switch is not checked: it is about email, not the in-app notification.
    if (config?.is_enabled !== true) return;
    const configured = !!config && (config.notification_roles.length > 0 || config.notification_user_ids.length > 0);
    const roles = configured
      ? config!.notification_roles
      : DEFAULT_ROLES[moduleName]?.find((e) => e.eventType === eventType)?.defaultRoles ?? [];
    const userIds = [
      ...(configured ? config!.notification_user_ids : []),
      ...(n.extraUserIds ?? []).filter((id): id is number => typeof id === "number" && id > 0),
    ];
    if (!roles.length && !userIds.length) return;

    const users = await prisma.public_users.findMany({
      where: {
        fk_owner_id: ownerId,
        user_active: "Y",
        OR: [
          ...(roles.length ? [{ user_role: { in: roles } }] : []),
          ...(userIds.length ? [{ user_id: { in: userIds } }] : []),
        ],
      },
      select: { user_id: true },
    });
    const recipients = await filterUserIds(
      [...new Set(users.map((u) => u.user_id))],
      `${moduleName}.${eventType}`,
      "platform",
    );
    if (!recipients.length) return;

    await prisma.notification.createMany({
      data: recipients.map((userId) => ({
        fk_user_id: userId,
        notification_type: moduleName.toUpperCase(),
        notification_title: n.title,
        notification_message: n.message,
        notification_data: { event: eventType, ...(n.data ?? {}) } as object,
        priority: "normal",
        is_read: false,
        action_url: n.actionUrl ?? null,
        created_at: new Date(),
      })),
    });
  } catch (error) {
    console.error(`[dispatchModulePlatformNotification:${moduleName}/${eventType}] failed:`, error);
  }
}
