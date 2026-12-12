import { env } from '@/backend/config/env';
import { AdminPasswordChangedEmail } from '@/components/email-template/AdminPasswordChangedEmail';
import { CalendarEventCreatedEmail } from '@/components/email-template/CalendarEventCreatedEmail';
import { CalendarEventUpdatedEmail } from '@/components/email-template/CalendarEventUpdatedEmail';
import { EventReportedEmail, type EventReportedEmailProps } from '@/components/email-template/EventReportedEmail';
import { InsuranceExpiryEmail } from '@/components/email-template/InsuranceExpiryEmail';
import { InterventionEndedEmail } from '@/components/email-template/InterventionEndedEmail';
import { InterventionStartedEmail } from '@/components/email-template/InterventionStartedEmail';
import { MaintenanceAlertEmail } from '@/components/email-template/MaintenanceAlertEmail';
import { MaintenanceDueEmail } from '@/components/email-template/MaintenanceDueEmail';
import { MissionAssignedEmail } from '@/components/email-template/MissionAssignedEmail';
import { MissionCompletedEmail } from '@/components/email-template/MissionCompletedEmail';
import { MissionCreatedEmail } from '@/components/email-template/MissionCreatedEmail';
import { MissionStartedEmail } from '@/components/email-template/MissionStartedEmail';
import { NotificationEmail } from '@/components/email-template/NotificationEmail';
import { TicketAssignedEmail } from '@/components/email-template/TicketAssignedEmail';
import { TicketClosedEmail } from '@/components/email-template/TicketClosedEmail';
import { TicketCreatedEmail } from '@/components/email-template/TicketCreatedEmail';
import { TrainingCreatedEmail } from '@/components/email-template/TrainingCreatedEmail';
import { TrainingUpdatedEmail } from '@/components/email-template/TrainingUpdatedEmail';
import { TrainingDeletedEmail } from '@/components/email-template/TrainingDeletedEmail';
import { TrainingCertificationExpiringEmail } from '@/components/email-template/TrainingCertificationExpiringEmail';
import { UserActivationEmail } from '@/components/email-template/UserActivationEmail';
import { render } from '@react-email/components';
import { Resend } from 'resend';
import { isDailyEmailLimitReached, incrementDailyEmailCount } from '@/backend/services/email/email-limit-service';

const resend = new Resend(env.RESEND_API_KEY);

interface ActivationEmailData {
  organization: string;
  username: string;
  passcode: string;
  loginlink: string;
}

export const sendUserActivationEmail = async (
  email: string,
  fullname: string,
  emailData: ActivationEmailData
) => {
  const emailHtml = await render(
    UserActivationEmail({
      organization: emailData.organization,
      username: emailData.username,
      passcode: emailData.passcode,
      loginlink: emailData.loginlink,
      fullname: fullname,
    })
  );

  const { data, error } = await resend.emails.send({
    from: 'ReADI <no-reply@readi.theun1t.com>',
    to: [email],
    subject: `ReADI Control Center Account for: ${fullname}`,
    html: emailHtml,
  });

  if (error) {
    console.error('[Resend] sendUserActivationEmail failed:', JSON.stringify(error));
    throw new Error(`Email delivery failed: ${(error as any).message ?? JSON.stringify(error)}`);
  }

  console.log('[Resend] activation email sent — id:', data?.id, '→', email);
  return {
    data,
    error: null,
    message: `Email sent successfully to ${email}`,
  };
};
export const sendTicketClosedEmail = async (
  emails: string[],
  systemCode: string,
  ticketTitle: string,
  ticketId: number,
  note?: string | null
) => {
  if (!emails.length) {
    console.log('[sendTicketClosedEmail] No emails provided, skipping');
    return;
  }
  try {
    const emailHtml = await render(
      TicketClosedEmail({ systemCode, ticketTitle, ticketId, note })
    );

    const emailPayload = {
      from: 'ReADI <no-reply@readi.theun1t.com>',
      to: emails,
      subject: `Maintenance Complete — ${systemCode}`,
      html: emailHtml,
    };

    const { data, error } = await resend.emails.send(emailPayload);
    
    if (error) {
      console.error('[sendTicketClosedEmail] Resend API error:', JSON.stringify(error));
    } else {
      console.log('[sendTicketClosedEmail] Email sent successfully. Resend ID:', data?.id);
    }
  } catch (err) {
    console.error('[sendTicketClosedEmail] Exception:', err);
  }
};

export const sendTicketCreatedEmail = async (
  emails: string[],
  systemCode: string,
  ticketTitle: string,
  ticketId: number,
  createdBy?: string,
  description?: string
) => {
  if (!emails.length) return;
  try {
    const emailHtml = await render(
      TicketCreatedEmail({ systemCode, ticketTitle, ticketId, createdBy, description })
    );

    const { error } = await resend.emails.send({
      from: 'ReADI <no-reply@readi.theun1t.com>',
      to: emails,
      subject: `New Maintenance Ticket — ${systemCode}`,
      html: emailHtml,
    });
    if (error) console.error('sendTicketCreatedEmail error:', error);
  } catch (err) {
    console.error('sendTicketCreatedEmail exception:', err);
  }
};

export const sendTicketAssignedEmail = async (
  emails: string[],
  systemCode: string,
  ticketTitle: string,
  ticketId: number,
  technicianName: string,
  assignedBy?: string,
  description?: string,
  ticketType?: string,
  ticketPriority?: string
) => {
  if (!emails.length) return;
  try {
    const emailHtml = await render(
      TicketAssignedEmail({ systemCode, ticketTitle, ticketId, ticketType, ticketPriority, technicianName, assignedBy, description })
    );

    const { error } = await resend.emails.send({
      from: 'ReADI <no-reply@readi.theun1t.com>',
      to: emails,
      subject: `Ticket Assigned — ${systemCode}`,
      html: emailHtml,
    });
    if (error) console.error('sendTicketAssignedEmail error:', error);
  } catch (err) {
    console.error('sendTicketAssignedEmail exception:', err);
  }
};

export const sendInterventionStartedEmail = async (
  emails: string[],
  systemCode: string,
  ticketTitle: string,
  ticketId: number,
  technicianName: string,
  startTime?: string,
  description?: string,
  ticketType?: string,
  ticketPriority?: string
) => {
  if (!emails.length) return;
  try {
    const emailHtml = await render(
      InterventionStartedEmail({ systemCode, ticketTitle, ticketId, technicianName, startTime, description, ticketType, ticketPriority })
    );

    const { error } = await resend.emails.send({
      from: 'ReADI <no-reply@readi.theun1t.com>',
      to: emails,
      subject: `Maintenance In Progress — ${systemCode}`,
      html: emailHtml,
    });
    if (error) console.error('sendInterventionStartedEmail error:', error);
  } catch (err) {
    console.error('sendInterventionStartedEmail exception:', err);
  }
};

export const sendInterventionEndedEmail = async (
  emails: string[],
  systemCode: string,
  ticketTitle: string,
  ticketId: number,
  technicianName: string,
  endTime?: string,
  notes?: string,
  ticketType?: string,
  ticketPriority?: string
) => {
  if (!emails.length) return;
  try {
    const emailHtml = await render(
      InterventionEndedEmail({ systemCode, ticketTitle, ticketId, technicianName, endTime, notes, ticketType, ticketPriority })
    );

    const { error } = await resend.emails.send({
      from: 'ReADI <no-reply@readi.theun1t.com>',
      to: emails,
      subject: `Intervention Ended — ${systemCode}`,
      html: emailHtml,
    });
    if (error) console.error('sendInterventionEndedEmail error:', error);
  } catch (err) {
    console.error('sendInterventionEndedEmail exception:', err);
  }
};

export const sendMaintenanceAlertEmail = async (
  emails: string[],
  systemCode: string,
  componentName: string,
  status: 'ALERT' | 'DUE',
  triggers: string[]
) => {
  if (!emails.length) return;
  try {
    const emailHtml = await render(
      MaintenanceAlertEmail({ systemCode, componentName, status, triggers })
    );

    const subject = status === 'DUE'
      ? `Maintenance Required — ${systemCode}`
      : `Maintenance Alert — ${systemCode}`;

    const { error } = await resend.emails.send({
      from: 'ReADI <no-reply@readi.theun1t.com>',
      to: emails,
      subject,
      html: emailHtml,
    });
    if (error) console.error('sendMaintenanceAlertEmail error:', error);
  } catch (err) {
    console.error('sendMaintenanceAlertEmail exception:', err);
  }
};

export const sendMaintenanceDueEmail = async (
  emails: string[],
  systemCode: string,
  componentName: string,
  triggers: string[]
) => {
  if (!emails.length) return;
  try {
    const emailHtml = await render(
      MaintenanceDueEmail({ systemCode, componentName, triggers })
    );

    const { error } = await resend.emails.send({
      from: 'ReADI <no-reply@readi.theun1t.com>',
      to: emails,
      subject: `Maintenance Due — ${systemCode}`,
      html: emailHtml,
    });
    if (error) console.error('sendMaintenanceDueEmail error:', error);
  } catch (err) {
    console.error('sendMaintenanceDueEmail exception:', err);
  }
};

export const sendInsuranceExpiryEmail = async (
  emails: string[],
  componentName: string,
  toolCode: string,
  expiryDate: string,
  daysRemaining: number
) => {
  if (!emails.length) return;
  try {
    const emailHtml = await render(
      InsuranceExpiryEmail({ componentName, toolCode, expiryDate, daysRemaining })
    );

    const { error } = await resend.emails.send({
      from: 'ReADI <no-reply@readi.theun1t.com>',
      to: emails,
      subject: `Insurance Expiring — ${toolCode}`,
      html: emailHtml,
    });
    if (error) console.error('sendInsuranceExpiryEmail error:', error);
  } catch (err) {
    console.error('sendInsuranceExpiryEmail exception:', err);
  }
};

export const sendAdminPasswordChangedEmail = async (
  email: string,
  fullname: string,
  username: string,
  newPassword: string,
  organization: string
) => {
  try {
    const emailHtml = await render(
      AdminPasswordChangedEmail({ organization, fullname, username, newPassword })
    );

    const { data, error } = await resend.emails.send({
      from: 'ReADI <no-reply@readi.theun1t.com>',
      to: [email],
      subject: `Your admin password has been updated — ${organization}`,
      html: emailHtml,
    });

    if (error) {
      console.error('Resend API error:', error);
      return { data: null, error, message: 'Email sending failed' };
    }

    return { data, error: null, message: `Email sent successfully to ${email}` };
  } catch (error) {
    console.error('Email sending error:', error);
    return { data: null, error, message: 'Email sending failed' };
  }
};

export const sendNotificationEmail = async (
  emails: string[],
  title: string,
  message: string,
  notificationType?: string,
  actionUrl?: string | null
) => {
  if (!emails.length) return;
  try {
    const emailHtml = await render(
      NotificationEmail({ title, message, notificationType, actionUrl })
    );

    const { error } = await resend.emails.send({
      from: 'ReADI <no-reply@readi.theun1t.com>',
      to: emails,
      subject: title,
      html: emailHtml,
    });

    if (error) console.error('sendNotificationEmail error:', error);
  } catch (err) {
    console.error('sendNotificationEmail exception:', err);
  }
};

export const sendNotificationEmailWithAttachments = async (
  emails: string[],
  title: string,
  message: string,
  notificationType?: string,
  actionUrl?: string | null,
  attachments: Array<{ filename: string; content: Buffer }> = [],
): Promise<boolean> => {
  if (!emails.length) return false;
  try {
    const emailHtml = await render(
      NotificationEmail({ title, message, notificationType, actionUrl })
    );

    const { error } = await resend.emails.send({
      from: 'ReADI <no-reply@readi.theun1t.com>',
      to: emails,
      subject: title,
      html: emailHtml,
      ...(attachments.length ? { attachments } : {}),
    });

    if (error) {
      console.error('sendNotificationEmailWithAttachments error:', error);
      return false;
    }
    return true;
  } catch (err) {
    console.error('sendNotificationEmailWithAttachments exception:', err);
    return false;
  }
};

/** Plain notification email that reports Resend's error instead of swallowing it (used by the status monitor). */
export const sendNotificationEmailWithResult = async (
  emails: string[],
  title: string,
  message: string,
  notificationType?: string,
  actionUrl?: string | null,
): Promise<{ ok: boolean; error: string | null }> => {
  if (!emails.length) return { ok: false, error: 'No recipients' };
  try {
    const emailHtml = await render(NotificationEmail({ title, message, notificationType, actionUrl }));
    const { data, error } = await resend.emails.send({
      from: 'ReADI <no-reply@readi.theun1t.com>',
      to: emails,
      subject: title,
      html: emailHtml,
    });
    if (error) {
      console.error('sendNotificationEmailWithResult error:', error);
      return { ok: false, error: error.message ?? String(error) };
    }
    console.log('sendNotificationEmailWithResult sent:', data?.id, 'to', emails.length, 'recipient(s)');
    return { ok: true, error: null };
  } catch (err) {
    console.error('sendNotificationEmailWithResult exception:', err);
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
};

/** Rich email for a newly reported event (details, map snapshot, image previews, download links, link to the event). */
export const sendEventReportedEmail = async (emails: string[], subject: string, props: EventReportedEmailProps): Promise<boolean> => {
  if (!emails.length) return false;
  try {
    const emailHtml = await render(EventReportedEmail(props));
    const { error } = await resend.emails.send({
      from: 'ReADI <no-reply@readi.theun1t.com>',
      to: emails,
      subject,
      html: emailHtml,
    });
    if (error) {
      console.error('sendEventReportedEmail error:', error);
      return false;
    }
    return true;
  } catch (err) {
    console.error('sendEventReportedEmail exception:', err);
    return false;
  }
};

export const sendMissionCreatedEmail = async (
  emails: string[],
  missionCode: string,
  missionType: string,
  createdBy: string,
  scheduledDate?: string,
  description?: string
) => {
  if (!emails.length) return;
  try {
    const emailHtml = await render(
      MissionCreatedEmail({ missionCode, missionType, createdBy, scheduledDate, description })
    );

    const { error } = await resend.emails.send({
      from: 'ReADI <no-reply@readi.theun1t.com>',
      to: emails,
      subject: `New Mission Created — ${missionCode}`,
      html: emailHtml,
    });
    if (error) console.error('sendMissionCreatedEmail error:', error);
  } catch (err) {
    console.error('sendMissionCreatedEmail exception:', err);
  }
};

export const sendMissionAssignedEmail = async (
  emails: string[],
  missionCode: string,
  missionType: string,
  assignedBy: string,
  assignedTo: string,
  role: 'Pilot' | 'Observer',
  scheduledDate?: string,
  description?: string
) => {
  if (!emails.length) return;
  try {
    const emailHtml = await render(
      MissionAssignedEmail({ missionCode, missionType, assignedBy, assignedTo, role, scheduledDate, description })
    );

    const { error } = await resend.emails.send({
      from: 'ReADI <no-reply@readi.theun1t.com>',
      to: emails,
      subject: `Mission Assignment — ${missionCode}`,
      html: emailHtml,
    });
    if (error) console.error('sendMissionAssignedEmail error:', error);
  } catch (err) {
    console.error('sendMissionAssignedEmail exception:', err);
  }
};

export const sendMissionStartedEmail = async (
  emails: string[],
  missionCode: string,
  missionType: string,
  startedBy: string,
  startTime: string,
  pilot?: string
) => {
  if (!emails.length) return;
  try {
    const emailHtml = await render(
      MissionStartedEmail({ missionCode, missionType, startedBy, startTime, pilot })
    );

    const { error } = await resend.emails.send({
      from: 'ReADI <no-reply@readi.theun1t.com>',
      to: emails,
      subject: `Mission Started — ${missionCode}`,
      html: emailHtml,
    });
    if (error) console.error('sendMissionStartedEmail error:', error);
  } catch (err) {
    console.error('sendMissionStartedEmail exception:', err);
  }
};

export const sendMissionCompletedEmail = async (
  emails: string[],
  missionCode: string,
  missionType: string,
  completedBy: string,
  completionTime: string,
  duration?: string,
  notes?: string
) => {
  if (!emails.length) return;
  try {
    const emailHtml = await render(
      MissionCompletedEmail({ missionCode, missionType, completedBy, completionTime, duration, notes })
    );

    const { error } = await resend.emails.send({
      from: 'ReADI <no-reply@readi.theun1t.com>',
      to: emails,
      subject: `Mission Completed — ${missionCode}`,
      html: emailHtml,
    });
    if (error) console.error('sendMissionCompletedEmail error:', error);
  } catch (err) {
    console.error('sendMissionCompletedEmail exception:', err);
  }
};

export const sendCalendarEventCreatedEmail = async (
  emails: string[],
  eventTitle: string,
  eventType: string,
  createdBy: string,
  startDate: string,
  endDate?: string,
  location?: string,
  description?: string
) => {
  if (!emails.length) return;
  try {
    const emailHtml = await render(
      CalendarEventCreatedEmail({ eventTitle, eventType, createdBy, startDate, endDate, location, description })
    );

    const { error } = await resend.emails.send({
      from: 'ReADI <no-reply@readi.theun1t.com>',
      to: emails,
      subject: `New Calendar Event — ${eventTitle}`,
      html: emailHtml,
    });
    if (error) console.error('sendCalendarEventCreatedEmail error:', error);
  } catch (err) {
    console.error('sendCalendarEventCreatedEmail exception:', err);
  }
};

export const sendCalendarEventUpdatedEmail = async (
  emails: string[],
  eventTitle: string,
  eventType: string,
  updatedBy: string,
  changes: string[],
  startDate?: string,
  endDate?: string,
  location?: string
) => {
  if (!emails.length) return;
  try {
    const emailHtml = await render(
      CalendarEventUpdatedEmail({ eventTitle, eventType, updatedBy, changes, startDate, endDate, location })
    );

    const { error } = await resend.emails.send({
      from: 'ReADI <no-reply@readi.theun1t.com>',
      to: emails,
      subject: `Calendar Event Updated — ${eventTitle}`,
      html: emailHtml,
    });
    if (error) console.error('sendCalendarEventUpdatedEmail error:', error);
  } catch (err) {
    console.error('sendCalendarEventUpdatedEmail exception:', err);
  }
};

export const sendTrainingCreatedEmail = async (
  emails: string[],
  trainingName: string,
  trainingType?: string | null,
  certificateType?: string | null,
  sessionDate?: string | null,
  attendeeCount?: number,
  createdBy?: string
) => {
  if (!emails.length) return;
  try {
    const emailHtml = await render(
      TrainingCreatedEmail({ trainingName, trainingType, certificateType, sessionDate, attendeeCount, createdBy })
    );

    const { error } = await resend.emails.send({
      from: 'ReADI <no-reply@readi.theun1t.com>',
      to: emails,
      subject: `New Training Record — ${trainingName}`,
      html: emailHtml,
    });
    if (error) console.error('sendTrainingCreatedEmail error:', error);
  } catch (err) {
    console.error('sendTrainingCreatedEmail exception:', err);
  }
};

export const sendTrainingUpdatedEmail = async (
  emails: string[],
  trainingName: string,
  trainingType?: string | null,
  certificateType?: string | null,
  sessionDate?: string | null,
  updatedBy?: string
) => {
  if (!emails.length) return;
  try {
    const emailHtml = await render(
      TrainingUpdatedEmail({ trainingName, trainingType, certificateType, sessionDate, updatedBy })
    );

    const { error } = await resend.emails.send({
      from: 'ReADI <no-reply@readi.theun1t.com>',
      to: emails,
      subject: `Training Record Updated — ${trainingName}`,
      html: emailHtml,
    });
    if (error) console.error('sendTrainingUpdatedEmail error:', error);
  } catch (err) {
    console.error('sendTrainingUpdatedEmail exception:', err);
  }
};

export const sendTrainingDeletedEmail = async (
  emails: string[],
  trainingName: string,
  trainingType?: string | null,
  deletedBy?: string
) => {
  if (!emails.length) return;
  try {
    const emailHtml = await render(
      TrainingDeletedEmail({ trainingName, trainingType, deletedBy })
    );

    const { error } = await resend.emails.send({
      from: 'ReADI <no-reply@readi.theun1t.com>',
      to: emails,
      subject: `Training Record Deleted — ${trainingName}`,
      html: emailHtml,
    });
    if (error) console.error('sendTrainingDeletedEmail error:', error);
  } catch (err) {
    console.error('sendTrainingDeletedEmail exception:', err);
  }
};

export const sendTrainingCertificationExpiringEmail = async (
  emails: string[],
  trainingName: string,
  expiryDate: string,
  daysRemaining: number,
  userName?: string | null
) => {
  if (!emails.length) return;
  try {
    const emailHtml = await render(
      TrainingCertificationExpiringEmail({ trainingName, userName, expiryDate, daysRemaining })
    );

    const { error } = await resend.emails.send({
      from: 'ReADI <no-reply@readi.theun1t.com>',
      to: emails,
      subject: `Certification Expiring — ${trainingName}`,
      html: emailHtml,
    });
    if (error) console.error('sendTrainingCertificationExpiringEmail error:', error);
  } catch (err) {
    console.error('sendTrainingCertificationExpiringEmail exception:', err);
  }
};

// /**
//  * Send maintenance alert email to maintenance managers (OPM / RM / ADMIN).
//  * Uncomment when MaintenanceAlertEmail template is created under
//  * src/components/email-template/MaintenanceAlertEmail.tsx.
//  */
// export const sendMaintenanceAlertEmail = async (
//   emails: string[],
//   systemCode: string,
//   componentName: string,
//   status: 'ALERT' | 'DUE',
//   triggers: string[]
// ) => {
//   if (!emails.length) return;
//   try {
//     const { MaintenanceAlertEmail } = await import('@/components/email-template/MaintenanceAlertEmail');
//     const emailHtml = await render(MaintenanceAlertEmail({ systemCode, componentName, status, triggers }));
//     const subject = status === 'DUE'
//       ? `Maintenance Required — ${systemCode}`
//       : `Maintenance Alert — ${systemCode}`;
//     const { error } = await resend.emails.send({
//       from: 'ReADI <no-reply@readi.theun1t.com>',
//       to: emails,
//       subject,
//       html: emailHtml,
//     });
//     if (error) console.error('sendMaintenanceAlertEmail error:', error);
//   } catch (err) {
//     console.error('sendMaintenanceAlertEmail exception:', err);
//   }
// };

/**
 * Send verification email
 */
// export const sendVerifyMail = async (email: string, id: string, fullName: string) => {
//   try {
//     const jwt = await import('jsonwebtoken');
//     const token = jwt.sign(
//       { email: email, id: id },
//       serverEnv.NEXTAUTH_SECRET as string,
//       { expiresIn: 3600 * 24 }
//     );
//     const verifyLink = `${serverEnv.NEXTAUTH_URL}/api/user/verifyEmail?verificationToken=${token}`;

//     const { data, error } = await resend.emails.send({
//       from: 'ReADI <no-reply@readi.theun1t.com>',
//       to: [email],
//       subject: 'Email Verification',
//       react: UserActivationEmail({
//         organization: 'ReADI',
//         username: fullName,
//         passcode: token.substring(0, 10),
//         loginlink: verifyLink,
//         fullname: fullName,
//       }) as ReactElement,
//     });
//     return { data, error };
//   } catch (error) {
//     throw error;
//   }
// };