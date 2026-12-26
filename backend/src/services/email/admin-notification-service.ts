import { prisma } from '@/lib/prisma';
import { EXCLUDE_SUPPORT_ADMIN } from '../company/support-admin';
import { sendNotificationEmail } from '../../../../lib/resend/mail';
 

interface EmailLimitReachedNotificationData {
  ownerId: number;
  ownerName: string;
  dailyLimit: number;
  currentCount: number;
}

/**
 * Notify admins when daily email limit is reached
 * This function sends a notification email to all admin users of the company
 */
export async function notifyAdminsOnEmailLimitReached(data: EmailLimitReachedNotificationData): Promise<void> {
  const { ownerId, ownerName, dailyLimit, currentCount } = data;

  // Get all admin users for this company
  const adminUsers = await prisma.public_users.findMany({
    where: {
      fk_owner_id: ownerId,
      user_role: 'ADMIN',
      user_active: 'Y',
      ...EXCLUDE_SUPPORT_ADMIN,
    },
    select: {
      email: true,
      first_name: true,
      last_name: true,
    },
  });

  if (adminUsers.length === 0) {
    console.log('[AdminNotification] No admin users found for owner:', ownerId);
    return;
  }

  const adminEmails = adminUsers.map((user) => user.email).filter(Boolean) as string[];

  if (adminEmails.length === 0) {
    console.log('[AdminNotification] No email addresses found for admin users');
    return;
  }

  const title = `Daily Email Limit Reached - ${ownerName}`;
  const message = `
    Your company has reached the daily email limit of ${dailyLimit} emails.
    
    Current email count: ${currentCount}
    Daily limit: ${dailyLimit} .
    
    Email sending has been paused for the rest of the day. The counter will reset at midnight.
    
    If you need to increase this limit, please contact your system administrator.
  `;

  try {
    await sendNotificationEmail(adminEmails, title, message, 'email_limit_reached');
    console.log('[AdminNotification] Email limit notification sent to admins for owner:', ownerId);
  } catch (error) {
    console.error('[AdminNotification] Failed to send email limit notification:', error);
  }
}

/**
 * Atomically claim today's "limit reached" notification. Returns true for exactly one caller
 * per day, so concurrent sends can't notify the admins twice.
 */
export async function claimEmailLimitNotification(ownerId: number): Promise<boolean> {
  const today = new Date(new Date().toISOString().split('T')[0]);
  const { count } = await prisma.owner.updateMany({
    where: {
      owner_id: ownerId,
      OR: [
        { email_limit_notification_sent_date: null },
        { email_limit_notification_sent_date: { lt: today } },
      ],
    },
    data: { email_limit_notification_sent_date: today },
  });
  return count > 0;
}
