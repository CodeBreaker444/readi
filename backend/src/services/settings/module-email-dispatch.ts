/**
 * Sends a module email through the company's daily email limit.
 *
 * Flow (identical for maintenance / operations / training, configured or direct recipients):
 *   1. event enabled for the company?          (module-email-config.ts)
 *   2. resolve recipients                      (module-email-config.ts)
 *   3. daily limit reached?  -> warn admins once per day, do NOT send
 *   4. send, increment the counter
 *   5. if that send used the last slot -> warn admins once per day
 *
 * Notification email is a side effect: this function never throws, so a mail-provider or
 * limit-service failure can't fail the business action (ticket, mission, training) that triggered it.
 */
import { prisma } from "@/lib/prisma";
import { getDailyEmailStats, incrementDailyEmailCount } from "@/backend/services/email/email-limit-service";
import { claimEmailLimitNotification, notifyAdminsOnEmailLimitReached } from "@/backend/services/email/admin-notification-service";
import { filterEmailRecipients } from "@/backend/services/notification/notification-preference-service";
import {
  getActiveUserEmails,
  getEnabledModuleEmailConfig,
  resolveConfiguredRecipientEmails,
} from "./module-email-config";

export type EmailTemplateFn = (emails: string[], ...args: any[]) => Promise<void>;

/** Tell the company admins the daily limit is reached (at most once per day, even under concurrency). */
async function warnAdminsLimitReached(ownerId: number, limit: number, count: number): Promise<void> {
  try {
    if (!(await claimEmailLimitNotification(ownerId))) return;

    const owner = await prisma.owner.findUnique({
      where: { owner_id: ownerId },
      select: { owner_name: true },
    });
    if (!owner) return;

    await notifyAdminsOnEmailLimitReached({
      ownerId,
      ownerName: owner.owner_name,
      dailyLimit: limit,
      currentCount: count,
    });
  } catch (error) {
    console.error('[dispatchModuleEmail] Failed to warn admins about email limit:', error);
  }
}

export interface DispatchOptions {
  /**
   * Send to these users (active users of the company only) instead of the configured
   * roles / users. The event must still be enabled, and the daily limit still applies.
   */
  directUserIds?: number[];
  /** Extra recipients added after the resolved ones (e.g. training course owner). */
  extraRecipientEmails?: (resolved: string[]) => Promise<string[]>;
}

export async function dispatchModuleEmail(
  ownerId: number,
  moduleName: string,
  eventType: string,
  emailFn: EmailTemplateFn,
  emailArgs: any[],
  options: DispatchOptions = {}
): Promise<void> {
  const logTag = `[dispatchModuleEmail:${moduleName}/${eventType}]`;

  try {
    const config = await getEnabledModuleEmailConfig(ownerId, moduleName, eventType);
    if (!config) return;

    let emails = options.directUserIds && options.directUserIds.length > 0
      ? await getActiveUserEmails(ownerId, options.directUserIds)
      : await resolveConfiguredRecipientEmails(ownerId, config);
    if (options.extraRecipientEmails) {
      emails = await options.extraRecipientEmails(emails);
    }
    // Drop users who turned this email off in their profile notification settings.
    emails = await filterEmailRecipients(emails, `${moduleName}.${eventType}`);
    if (emails.length === 0) return;

    // Also covers "owner not found" (null) by not sending.
    const stats = await getDailyEmailStats(ownerId);
    if (!stats) return;

    if (stats.count >= stats.limit) {
      console.warn(logTag, 'Daily email limit reached for owner', ownerId);
      await warnAdminsLimitReached(ownerId, stats.limit, stats.count);
      return;
    }

    try {
      await emailFn(emails, ...emailArgs);
    } catch (error) {
      console.error(logTag, 'Failed to send email:', error);
      return;
    }

    const newCount = await incrementDailyEmailCount(ownerId);

    // Did this send use the last slot?
    if (newCount >= stats.limit) {
      console.warn(logTag, 'Daily email limit just reached for owner', ownerId);
      await warnAdminsLimitReached(ownerId, stats.limit, newCount);
    }
  } catch (error) {
    console.error(logTag, 'Unexpected error while dispatching email:', error);
  }
}
