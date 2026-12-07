/**
 * Per-company email configuration: which module events send email and to whom.
 *
 *  - owner-level module switches (operation / system / training / default)
 *  - per-event config rows (module_email_notification_config)
 *  - recipient resolution (roles + specific users)
 *
 * Sending (daily limit, counters, admin warnings) lives in module-email-dispatch.ts.
 */
import {
  AVAILABLE_ROLES,
  MAINTENANCE_EVENTS,
  OPERATIONS_EVENTS,
  TRAINING_EVENTS,
} from "@/config/types/email-notification";
import { prisma } from "@/lib/prisma";
import type { module_email_notification_config } from "@prisma/client";

/** Derived from the Prisma model so schema changes can't drift from it. */
export type ModuleEmailNotificationConfig = module_email_notification_config;

/** Thrown for invalid config input (unknown module/event/role, or users outside the company). */
export class ModuleEmailConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModuleEmailConfigError';
  }
}

const MODULE_EVENT_TYPES: Record<string, readonly string[]> = {
  maintenance: MAINTENANCE_EVENTS.map((e) => e.eventType),
  operations: OPERATIONS_EVENTS.map((e) => e.eventType),
  training: TRAINING_EVENTS.map((e) => e.eventType),
};

export interface OwnerEmailFlags {
  email_notifications_enabled: boolean | null;
  operation_email_enabled: boolean | null;
  system_email_enabled: boolean | null;
  training_email_enabled: boolean | null;
}

/**
 * Which owner-level switch controls a module.
 * 'maintenance' is controlled by system_email_enabled (NOT a maintenance_* flag).
 */
export function isModuleFlagEnabled(owner: OwnerEmailFlags, moduleName: string): boolean {
  if (moduleName === 'operations') return owner.operation_email_enabled === true;
  if (moduleName === 'maintenance') return owner.system_email_enabled === true;
  if (moduleName === 'training') return owner.training_email_enabled === true;
  // For other modules, use the default email flag
  return owner.email_notifications_enabled === true;
}

/**
 * Pure recipient merge: role users first, then specific users not already included.
 * Users without an email address are skipped. Duplicates are removed by user_id and by
 * email address (case-insensitive), so two users sharing an address get one email.
 */
export function mergeRecipientEmails(
  roleUsers: { user_id: number; email: string | null }[],
  specificUsers: { user_id: number; email: string | null }[]
): string[] {
  const emails: string[] = [];
  const userIds = new Set<number>();
  const seenEmails = new Set<string>();

  for (const user of [...roleUsers, ...specificUsers]) {
    if (!user.email || userIds.has(user.user_id)) continue;
    const key = user.email.trim().toLowerCase();
    if (!key || seenEmails.has(key)) continue;
    userIds.add(user.user_id);
    seenEmails.add(key);
    emails.push(user.email);
  }

  return emails;
}

/**
 * Returns the event's config row only if email is enabled for it: the company-level module
 * flag is on AND the event itself is enabled. Otherwise null. The owner flags and the config
 * row are fetched in parallel, once, so callers don't need to re-query the config.
 */
export async function getEnabledModuleEmailConfig(
  ownerId: number,
  moduleName: string,
  eventType: string
): Promise<ModuleEmailNotificationConfig | null> {
  const [owner, config] = await Promise.all([
    prisma.owner.findUnique({
      where: { owner_id: ownerId },
      select: {
        email_notifications_enabled: true,
        operation_email_enabled: true,
        system_email_enabled: true,
        training_email_enabled: true,
      },
    }),
    getModuleEmailConfig(ownerId, moduleName, eventType),
  ]);

  if (!owner || !isModuleFlagEnabled(owner, moduleName)) return null;
  return config?.is_enabled === true ? config : null;
}

/**
 * Check if email notifications are enabled for a specific module event
 */
export async function isModuleEventEmailEnabled(
  ownerId: number,
  moduleName: string,
  eventType: string
): Promise<boolean> {
  return (await getEnabledModuleEmailConfig(ownerId, moduleName, eventType)) !== null;
}

/**
 * Get email notification configuration for a specific module event
 */
export async function getModuleEmailConfig(
  ownerId: number,
  moduleName: string,
  eventType: string
): Promise<ModuleEmailNotificationConfig | null> {
  return await prisma.module_email_notification_config.findUnique({
    where: {
      fk_owner_id_module_name_event_type: {
        fk_owner_id: ownerId,
        module_name: moduleName,
        event_type: eventType,
      },
    },
  });
}

/**
 * Get all email notification configurations for a company
 */
export async function getAllModuleEmailConfigs(
  ownerId: number
): Promise<ModuleEmailNotificationConfig[]> {
  return await prisma.module_email_notification_config.findMany({
    where: { fk_owner_id: ownerId },
    orderBy: [{ module_name: 'asc' }, { event_type: 'asc' }],
  });
}

/**
 * Get all email notification configurations for a specific module
 */
export async function getModuleEmailConfigs(
  ownerId: number,
  moduleName: string
): Promise<ModuleEmailNotificationConfig[]> {
  return await prisma.module_email_notification_config.findMany({
    where: {
      fk_owner_id: ownerId,
      module_name: moduleName,
    },
    orderBy: { event_type: 'asc' },
  });
}

/**
 * Update email notification configuration for a specific module event
 */
export async function updateModuleEmailConfig(
  ownerId: number,
  moduleName: string,
  eventType: string,
  data: {
    is_enabled: boolean;
    notification_roles: string[];
    notification_user_ids: number[];
  }
): Promise<ModuleEmailNotificationConfig> {
  const allowedEvents = MODULE_EVENT_TYPES[moduleName];
  if (!allowedEvents) {
    throw new ModuleEmailConfigError(`Unknown module "${moduleName}"`);
  }
  if (!allowedEvents.includes(eventType)) {
    throw new ModuleEmailConfigError(`Unknown event "${eventType}" for module "${moduleName}"`);
  }

  const roles = [...new Set(data.notification_roles)];
  const invalidRoles = roles.filter((r) => !AVAILABLE_ROLES.includes(r));
  if (invalidRoles.length > 0) {
    throw new ModuleEmailConfigError(`Unknown role(s): ${invalidRoles.join(', ')}`);
  }

  // Specific recipients must belong to this company, otherwise another company's users could be emailed.
  const userIds = [...new Set(data.notification_user_ids)];
  if (userIds.length > 0) {
    const found = await prisma.public_users.count({
      where: { user_id: { in: userIds }, fk_owner_id: ownerId },
    });
    if (found !== userIds.length) {
      throw new ModuleEmailConfigError('One or more selected users do not belong to this company');
    }
  }

  return await prisma.module_email_notification_config.upsert({
    where: {
      fk_owner_id_module_name_event_type: {
        fk_owner_id: ownerId,
        module_name: moduleName,
        event_type: eventType,
      },
    },
    update: {
      is_enabled: data.is_enabled,
      notification_roles: roles,
      notification_user_ids: userIds,
      updated_at: new Date(),
    },
    create: {
      fk_owner_id: ownerId,
      module_name: moduleName,
      event_type: eventType,
      is_enabled: data.is_enabled,
      notification_roles: roles,
      notification_user_ids: userIds,
    },
  });
}

/**
 * Emails of active users of this company, from an explicit list of user ids.
 * Ids that belong to another company, or to inactive users, are ignored.
 */
export async function getActiveUserEmails(ownerId: number, userIds: number[]): Promise<string[]> {
  if (userIds.length === 0) return [];
  const users = await prisma.public_users.findMany({
    where: { user_id: { in: userIds }, fk_owner_id: ownerId, user_active: 'Y' },
    select: { user_id: true, email: true },
  });
  return mergeRecipientEmails([], users);
}

/**
 * Get recipient email addresses for a module event based on configuration
 */
export async function getRecipientEmails(
  ownerId: number,
  moduleName: string,
  eventType: string
): Promise<string[]> {
  const config = await getModuleEmailConfig(ownerId, moduleName, eventType);
  if (!config || !config.is_enabled) return [];
  return resolveConfiguredRecipientEmails(ownerId, config);
}

/**
 * Resolve recipients for an already-loaded config row: users with the configured roles
 * plus the specifically selected users, all restricted to this company's active users.
 */
export async function resolveConfiguredRecipientEmails(
  ownerId: number,
  config: ModuleEmailNotificationConfig
): Promise<string[]> {
  // Users from specified roles
  const roleUsers = config.notification_roles.length > 0
    ? await prisma.public_users.findMany({
        where: {
          fk_owner_id: ownerId,
          user_active: 'Y',
          user_role: { in: config.notification_roles },
        },
        select: { user_id: true, email: true },
      })
    : [];

  // Specific user IDs
  const specificUsers = config.notification_user_ids.length > 0
    ? await prisma.public_users.findMany({
        where: {
          user_id: { in: config.notification_user_ids },
          fk_owner_id: ownerId,
          user_active: 'Y',
        },
        select: { user_id: true, email: true },
      })
    : [];

  return mergeRecipientEmails(roleUsers, specificUsers);
}
