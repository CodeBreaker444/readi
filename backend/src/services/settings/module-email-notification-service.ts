import {
  sendMissionCreatedEmail,
  sendMissionAssignedEmail,
  sendMissionStartedEmail,
  sendMissionCompletedEmail,
  sendTicketCreatedEmail as sendTicketCreatedEmailTemplate,
  sendTicketAssignedEmail as sendTicketAssignedEmailTemplate,
  sendTicketClosedEmail as sendTicketClosedEmailTemplate,
  sendInterventionStartedEmail as sendInterventionStartedEmailTemplate,
  sendInterventionEndedEmail as sendInterventionEndedEmailTemplate,
  sendMaintenanceAlertEmail as sendMaintenanceAlertEmailTemplate,
  sendMaintenanceDueEmail as sendMaintenanceDueEmailTemplate,
  sendTrainingCreatedEmail as sendTrainingCreatedEmailTemplate,
  sendTrainingUpdatedEmail as sendTrainingUpdatedEmailTemplate,
  sendTrainingDeletedEmail as sendTrainingDeletedEmailTemplate,
  sendTrainingCertificationExpiringEmail as sendTrainingCertificationExpiringEmailTemplate,
  sendCalendarEventCreatedEmail,
  sendCalendarEventUpdatedEmail,
} from "../../../../lib/resend/mail";
import { getActiveUserEmails } from "./module-email-config";
import { dispatchModuleEmail, EmailTemplateFn } from "./module-email-dispatch";
import { dispatchModulePlatformNotification } from "./module-platform-notification";

const MISSIONS_URL = '/operations/table';
const CALENDAR_URL = '/operations/calendar';
const TRAINING_URL = '/training/courses';

/**
 * Typed module email senders (maintenance / operations / training).
 *
 * Config + recipients: module-email-config.ts   (re-exported below for existing importers)
 * Limit / counter / admin warning: module-email-dispatch.ts
 */
export {
  ModuleEmailConfigError,
  isModuleEventEmailEnabled,
  getModuleEmailConfig,
  getAllModuleEmailConfigs,
  getModuleEmailConfigs,
  updateModuleEmailConfig,
} from "./module-email-config";
export type { ModuleEmailNotificationConfig } from "./module-email-config";

export interface MaintenanceEmailData {
  systemCode: string;
  ticketId?: number;
  ticketTitle?: string;
  ticketType?: string;
  ticketPriority?: string;
  componentName?: string;
  status?: 'ALERT' | 'DUE';
  triggers?: string[];
  note?: string | null;
  technicianName?: string;
  assignedByName?: string;
  startTime?: string;
}

export interface MissionEmailData {
  missionCode: string;
  missionType: string;
  createdBy?: string;
  assignedBy?: string;
  assignedTo?: string;
  role?: 'Pilot' | 'Observer';
  startedBy?: string;
  completedBy?: string;
  scheduledDate?: string | null;
  startTime?: string;
  completionTime?: string;
  duration?: string;
  pilot?: string;
  notes?: string;
  description?: string;
}

export interface TrainingEmailData {
  trainingName: string;
  trainingType?: string | null;
  certificateType?: string | null;
  sessionDate?: string | null;
  attendeeCount?: number;
  createdBy?: string;
  updatedBy?: string;
  deletedBy?: string;
  userName?: string | null;
  expiryDate?: string;
  daysRemaining?: number;
  /** user_id of the training/course owner (training.trainer_user_id) — also notified when set */
  courseOwnerUserId?: number | null;
}

/**
 * Send maintenance module email notification
 */
async function sendMaintenanceModuleEmail(
  ownerId: number,
  eventType: string,
  emailFn: EmailTemplateFn,
  ...emailArgs: any[]
): Promise<void> {
  await dispatchModuleEmail(ownerId, 'maintenance', eventType, emailFn, emailArgs);
}

/**
 * Send maintenance alert email
 */
export async function sendMaintenanceAlertEmail(
  ownerId: number,
  data: MaintenanceEmailData
): Promise<void> {
  await sendMaintenanceModuleEmail(
    ownerId,
    'maintenance_alert',
    sendMaintenanceAlertEmailTemplate,
    data.systemCode,
    data.componentName || 'Unknown Component',
    data.status || 'ALERT',
    data.triggers || []
  );
}

/**
 * Send maintenance due email
 */
export async function sendMaintenanceDueEmail(
  ownerId: number,
  data: MaintenanceEmailData
): Promise<void> {
  await sendMaintenanceModuleEmail(
    ownerId,
    'maintenance_due',
    sendMaintenanceDueEmailTemplate,
    data.systemCode,
    data.componentName || 'Unknown Component',
    data.triggers || []
  );
}

/**
 * Send ticket created email
 */
export async function sendTicketCreatedEmail(
  ownerId: number,
  data: MaintenanceEmailData
): Promise<void> {
  await sendMaintenanceModuleEmail(
    ownerId,
    'ticket_created',
    sendTicketCreatedEmailTemplate,
    data.systemCode,
    data.ticketTitle || 'Untitled Ticket',
    data.ticketId || 0,
    data.technicianName,
    data.note
  );
}

/**
 * Send ticket closed email
 */
export async function sendTicketClosedEmail(
  ownerId: number,
  data: MaintenanceEmailData
): Promise<void> {
  await sendMaintenanceModuleEmail(
    ownerId,
    'ticket_closed',
    sendTicketClosedEmailTemplate,
    data.systemCode,
    data.ticketTitle || 'Untitled Ticket',
    data.ticketId || 0,
    data.note
  );
}

/**
 * Send ticket assigned email directly to assigned user
 */
export async function sendTicketAssignedEmail(
  ownerId: number,
  data: MaintenanceEmailData,
  assignedUserId?: number
): Promise<void> {
  // With a user id: that user only. Without: the configured roles/users for the event.
  // Both go through the dispatcher (enabled check, limit, counter, admin warnings).
  await dispatchModuleEmail(
    ownerId,
    'maintenance',
    'ticket_assigned',
    sendTicketAssignedEmailTemplate,
    [
      data.systemCode,
      data.ticketTitle || 'Untitled Ticket',
      data.ticketId || 0,
      data.technicianName || 'Unknown Technician',
      data.assignedByName || 'System',
      data.note || 'No description provided',
      data.ticketType,
      data.ticketPriority,
    ],
    { directUserIds: assignedUserId ? [assignedUserId] : undefined }
  );
}

/**
 * Send intervention started email
 */
export async function sendInterventionStartedEmail(
  ownerId: number,
  data: MaintenanceEmailData
): Promise<void> {
  await sendMaintenanceModuleEmail(
    ownerId,
    'intervention_started',
    sendInterventionStartedEmailTemplate,
    data.systemCode,
    data.ticketTitle || 'Untitled Ticket',
    data.ticketId || 0,
    data.technicianName || 'Unknown Technician',
    undefined, // startTime
    data.note,
    data.ticketType,
    data.ticketPriority
  );
}

/**
 * Send intervention ended email
 */
export async function sendInterventionEndedEmail(
  ownerId: number,
  data: MaintenanceEmailData
): Promise<void> {
  await sendMaintenanceModuleEmail(
    ownerId,
    'intervention_ended',
    sendInterventionEndedEmailTemplate,
    data.systemCode,
    data.ticketTitle || 'Untitled Ticket',
    data.ticketId || 0,
    data.technicianName || 'Unknown Technician',
    data.note,
    data.ticketType,
    data.ticketPriority
  );
}

/**
 * Send operations module email notification
 */
async function sendOperationsModuleEmail(
  ownerId: number,
  eventType: string,
  emailFn: EmailTemplateFn,
  ...emailArgs: any[]
): Promise<void> {
  await dispatchModuleEmail(ownerId, 'operations', eventType, emailFn, emailArgs);
}

/**
 * Send mission created email
 */
export async function sendMissionCreatedModuleEmail(
  ownerId: number,
  data: MissionEmailData
): Promise<void> {
  await dispatchModulePlatformNotification(ownerId, 'operations', 'mission_created', {
    title: `Mission created — ${data.missionCode}`,
    message: `${data.createdBy || 'Someone'} created mission ${data.missionCode}${data.scheduledDate ? ` scheduled for ${data.scheduledDate}` : ''}.`,
    actionUrl: MISSIONS_URL,
    data: { task_code: data.missionCode },
  });
  await sendOperationsModuleEmail(
    ownerId,
    'mission_created',
    sendMissionCreatedEmail,
    data.missionCode,
    data.missionType,
    data.createdBy || 'System',
    data.scheduledDate,
    data.description
  );
}

/**
 * Send mission assigned email directly to specific user IDs
 */
export async function sendMissionAssignedModuleEmail(
  ownerId: number,
  data: MissionEmailData,
  recipientUserIds?: number[]
): Promise<void> {
  // With user ids: those users only. Without: the configured roles/users for the event.
  // Both go through the dispatcher (enabled check, limit, counter, admin warnings).
  await dispatchModuleEmail(
    ownerId,
    'operations',
    'mission_assigned',
    sendMissionAssignedEmail,
    [
      data.missionCode,
      data.missionType,
      data.assignedBy || 'System',
      data.assignedTo || 'Unknown',
      data.role || 'Pilot',
      data.scheduledDate ?? undefined,
      data.description,
    ],
    { directUserIds: recipientUserIds }
  );
}

/**
 * Send mission started email
 */
export async function sendMissionStartedModuleEmail(
  ownerId: number,
  data: MissionEmailData
): Promise<void> {
  await dispatchModulePlatformNotification(ownerId, 'operations', 'mission_started', {
    title: `Mission started — ${data.missionCode}`,
    message: `Mission ${data.missionCode} has started${data.pilot ? ` (pilot: ${data.pilot})` : ''}.`,
    actionUrl: MISSIONS_URL,
    data: { task_code: data.missionCode },
  });
  await sendOperationsModuleEmail(
    ownerId,
    'mission_started',
    sendMissionStartedEmail,
    data.missionCode,
    data.missionType,
    data.startedBy || 'System',
    data.startTime || new Date().toISOString(),
    data.pilot
  );
}

/**
 * Send mission completed email
 */
export async function sendMissionCompletedModuleEmail(
  ownerId: number,
  data: MissionEmailData
): Promise<void> {
  await dispatchModulePlatformNotification(ownerId, 'operations', 'mission_completed', {
    title: `Mission completed — ${data.missionCode}`,
    message: `Mission ${data.missionCode} was completed${data.completedBy ? ` by ${data.completedBy}` : ''}.`,
    actionUrl: MISSIONS_URL,
    data: { task_code: data.missionCode },
  });
  await sendOperationsModuleEmail(
    ownerId,
    'mission_completed',
    sendMissionCompletedEmail,
    data.missionCode,
    data.missionType,
    data.completedBy || 'System',
    data.completionTime || new Date().toISOString(),
    data.duration,
    data.notes
  );
}

/**
 * Send training module email notification
 */
async function sendTrainingModuleEmail(
  ownerId: number,
  eventType: string,
  courseOwnerUserId: number | null | undefined,
  emailFn: EmailTemplateFn,
  ...emailArgs: any[]
): Promise<void> {
  const [name] = emailArgs as [string];
  const platform: Record<string, { title: string; message: string }> = {
    training_created: { title: `Training created — ${name}`, message: `The training “${name}” was created.` },
    training_updated: { title: `Training updated — ${name}`, message: `The training “${name}” was updated.` },
    training_deleted: { title: `Training deleted — ${name}`, message: `The training “${name}” was deleted.` },
    training_certification_expiring: {
      title: `Certification expiring — ${name}`,
      message: `The certification for “${name}”${emailArgs[3] ? ` of ${emailArgs[3]}` : ''} expires in ${emailArgs[2]} day(s)${emailArgs[1] ? ` (${emailArgs[1]})` : ''}.`,
    },
  };
  if (platform[eventType]) {
    await dispatchModulePlatformNotification(ownerId, 'training', eventType, {
      ...platform[eventType],
      actionUrl: TRAINING_URL,
      extraUserIds: [courseOwnerUserId],
    });
  }
  await dispatchModuleEmail(ownerId, 'training', eventType, emailFn, emailArgs, {
    // Course owner (training.trainer_user_id) is always notified for enabled
    // training events, independent of the configured roles/user list.
    extraRecipientEmails: async (emails) => {
      if (!courseOwnerUserId) return emails;
      // Company-scoped + active only; case-insensitive de-dup; doesn't mutate the input list.
      const [ownerEmail] = await getActiveUserEmails(ownerId, [courseOwnerUserId]);
      if (!ownerEmail) return emails;
      const exists = emails.some((e) => e.toLowerCase() === ownerEmail.toLowerCase());
      return exists ? emails : [...emails, ownerEmail];
    },
  });
}

/**
 * Send training created email
 */
export async function sendTrainingCreatedModuleEmail(
  ownerId: number,
  data: TrainingEmailData
): Promise<void> {
  await sendTrainingModuleEmail(
    ownerId,
    'training_created',
    data.courseOwnerUserId,
    sendTrainingCreatedEmailTemplate,
    data.trainingName,
    data.trainingType,
    data.certificateType,
    data.sessionDate,
    data.attendeeCount,
    data.createdBy
  );
}

/**
 * Send training updated email
 */
export async function sendTrainingUpdatedModuleEmail(
  ownerId: number,
  data: TrainingEmailData
): Promise<void> {
  await sendTrainingModuleEmail(
    ownerId,
    'training_updated',
    data.courseOwnerUserId,
    sendTrainingUpdatedEmailTemplate,
    data.trainingName,
    data.trainingType,
    data.certificateType,
    data.sessionDate,
    data.updatedBy
  );
}

/**
 * Send training deleted email
 */
export async function sendTrainingDeletedModuleEmail(
  ownerId: number,
  data: TrainingEmailData
): Promise<void> {
  await sendTrainingModuleEmail(
    ownerId,
    'training_deleted',
    data.courseOwnerUserId,
    sendTrainingDeletedEmailTemplate,
    data.trainingName,
    data.trainingType,
    data.deletedBy
  );
}

/**
 * Send training certification expiring email
 */
export async function sendTrainingCertificationExpiringModuleEmail(
  ownerId: number,
  data: TrainingEmailData
): Promise<void> {
  await sendTrainingModuleEmail(
    ownerId,
    'training_certification_expiring',
    data.courseOwnerUserId,
    sendTrainingCertificationExpiringEmailTemplate,
    data.trainingName,
    data.expiryDate || '',
    data.daysRemaining || 0,
    data.userName
  );
}

export interface CalendarEventData {
  title: string;
  missionCode?: string | null;
  eventType?: string;
  /** Who created / changed it. */
  by: string;
  startDate?: string | null;
  endDate?: string | null;
  location?: string | null;
  description?: string | null;
  /** What changed (updates only). */
  changes?: string[];
}

/** A mission was added to the operations calendar: platform notification + email. */
export async function sendCalendarEventCreatedModuleEmail(ownerId: number, data: CalendarEventData): Promise<void> {
  await dispatchModulePlatformNotification(ownerId, 'operations', 'calendar_event_created', {
    title: `Calendar event created — ${data.title}`,
    message: `${data.by} added “${data.title}” to the calendar${data.startDate ? ` on ${data.startDate}` : ''}.`,
    actionUrl: CALENDAR_URL,
    data: { task_code: data.missionCode ?? null },
  });
  await sendOperationsModuleEmail(
    ownerId,
    'calendar_event_created',
    sendCalendarEventCreatedEmail,
    data.title,
    data.eventType || 'Mission',
    data.by,
    data.startDate || '',
    data.endDate || undefined,
    data.location || undefined,
    data.description || undefined
  );
}

/** A mission on the operations calendar was changed: platform notification + email. */
export async function sendCalendarEventUpdatedModuleEmail(ownerId: number, data: CalendarEventData): Promise<void> {
  const changes = data.changes ?? [];
  await dispatchModulePlatformNotification(ownerId, 'operations', 'calendar_event_updated', {
    title: `Calendar event updated — ${data.title}`,
    message: `${data.by} updated “${data.title}”${changes.length ? ` (${changes.join(', ')})` : ''}.`,
    actionUrl: CALENDAR_URL,
    data: { task_code: data.missionCode ?? null },
  });
  await sendOperationsModuleEmail(
    ownerId,
    'calendar_event_updated',
    sendCalendarEventUpdatedEmail,
    data.title,
    data.eventType || 'Mission',
    data.by,
    changes,
    data.startDate || undefined,
    data.endDate || undefined,
    data.location || undefined
  );
}
