/**
 * Catalog of user-configurable notifications (Profile -> Notification settings).
 *
 * Each event can be delivered on two channels:
 *   - platform: the in-app bell / Notifications page
 *   - email:    the notification email
 *
 */

import type { FeatureKey } from '@/lib/auth/feature-permissions-types';

export type NotificationChannel = 'platform' | 'email';

export interface NotificationEventDef {
  key: string;
  label: string;
  description: string;
  /** Description shown instead to these roles. */
  roleDescriptions?: Readonly<Partial<Record<string, string>>>;
  /** Channels this event is actually delivered on. */
  channels: readonly NotificationChannel[];
  /** Roles that see this setting. Omitted = every role. */
  roles?: readonly string[];
  /** Also shown to users flagged as department managers, whatever their role. */
  managers?: boolean;
  /** Pages (feature keys) this event is about: shown only to users who can open at least one.
   *  Omitted for messages sent directly to a person, which anyone can receive. */
  pages?: readonly FeatureKey[];
  /** Safety-critical: always delivered, shown read-only. */
  locked?: boolean;
}

export interface NotificationSectionDef {
  id: string;
  title: string;
  description: string;
  events: readonly NotificationEventDef[];
}

const BOTH = ['platform', 'email'] as const;

const MISSIONS = ['operation_mission_table'] as const;
const FLIGHT_REQUESTS = ['operation_flight_requests'] as const;
const SLOT_BOOKING = ['operation_slot_booking'] as const;
const CALENDAR = ['operation_calendar'] as const;
const TICKETS = ['systems_maintenance_tickets'] as const;
const MAINTENANCE_DASHBOARD = ['systems_maintenance_dashboard'] as const;
const SYSTEMS = ['systems_manage'] as const;
const TRAINING = ['training_courses', 'training_calendar'] as const;

const SLOT_MANAGERS = ['OPM', 'ADMIN', 'SUPERADMIN'] as const;
const SLOT_PILOTS = ['PIC'] as const;

export const NOTIFICATION_SECTIONS: readonly NotificationSectionDef[] = [
  {
    id: 'missions',
    title: 'Missions',
    description: 'Mission assignment, approval and progress.',
    events: [
      {
        key: 'operations.mission_assigned',
        label: 'Mission assigned to you',
        description: 'You are assigned as pilot or observer of a mission.',
        channels: BOTH,
        pages: MISSIONS,
        roles: ['PIC'],
      },
      {
        key: 'mission.approval_requested',
        label: 'Mission approval requested',
        description: 'A pilot of your department submits a mission that needs your approval.',
        roleDescriptions: {
          ADMIN: 'A pilot of your department, or with no department, submits a mission that needs your approval.',
          SUPERADMIN: 'A pilot of your department, or with no department, submits a mission that needs your approval.',
        },
        channels: BOTH,
        pages: FLIGHT_REQUESTS,
        roles: ['OPM', 'ADMIN', 'SUPERADMIN'],
        managers: true,
      },
      {
        key: 'mission.approval_decided',
        label: 'Mission approved or denied',
        description: 'An OPM approves or denies a mission you submitted.',
        channels: BOTH,
        pages: MISSIONS,
        roles: ['PIC'],
      },
      {
        key: 'mission.auto_approved',
        label: 'Mission auto-approved for you',
        description: 'A mission is approved automatically because Auto Auth is on for you.',
        channels: BOTH,
        pages: FLIGHT_REQUESTS,
        roles: ['OPM'],
      },
      {
        key: 'mission.dflight_abort',
        label: 'D-Flight abort or withdrawal',
        description: 'D-Flight aborts a mission you fly, or withdraws its authorization while you are in flight.',
        channels: BOTH,
        pages: MISSIONS,
        roles: ['PIC'],
        locked: true,
      },
      {
        key: 'operations.mission_created',
        label: 'Mission created',
        description: 'A new mission is created.',
        channels: BOTH,
        pages: MISSIONS,
      },
      {
        key: 'operations.mission_started',
        label: 'Mission started',
        description: 'A mission begins.',
        channels: BOTH,
        pages: MISSIONS,
      },
      {
        key: 'operations.mission_completed',
        label: 'Mission completed',
        description: 'A mission is completed.',
        channels: BOTH,
        pages: MISSIONS,
      },
    ],
  },
  {
    id: 'flight_requests',
    title: 'External flight requests',
    description: 'Flight requests received from your clients.',
    events: [
      {
        key: 'flight_request.received',
        label: 'New external flight request',
        description: 'A client sends a flight request: assign a pilot to it.',
        channels: BOTH,
        pages: FLIGHT_REQUESTS,
        roles: ['OPM', 'ADMIN', 'SUPERADMIN'],
      },
      {
        key: 'flight_request.pic_assigned',
        label: 'Client requests mapped to a pilot',
        description: 'A client flight request is assigned to a pilot, or a client is mapped to a single pilot.',
        channels: BOTH,
        pages: FLIGHT_REQUESTS,
        roles: ['OPM', 'ADMIN', 'SUPERADMIN'],
      },
      {
        key: 'flight_request.assigned_to_you',
        label: 'Flight requests assigned to you',
        description: 'A client flight request is assigned to you, or a client\'s requests are taken off you.',
        channels: BOTH,
        pages: FLIGHT_REQUESTS,
        roles: ['PIC'],
      },
    ],
  },
  {
    id: 'slot_booking',
    title: 'Slot booking',
    description: 'Slot requests, approvals and changes.',
    events: [
      {
        key: 'slot.request_submitted',
        label: 'New or moved slot request',
        description: 'A pilot requests a slot or moves a request.',
        channels: BOTH,
        pages: SLOT_BOOKING,
        roles: SLOT_MANAGERS,
      },
      {
        key: 'slot.approval_reminder',
        label: 'Approval day reminder',
        description: 'Reminder on approval days of the requests awaiting your decision.',
        channels: BOTH,
        pages: SLOT_BOOKING,
        roles: SLOT_MANAGERS,
      },
      {
        key: 'slot.group_published',
        label: 'Slot group open for requests',
        description: 'A slot group opens and you can request slots.',
        channels: BOTH,
        pages: SLOT_BOOKING,
        roles: SLOT_PILOTS,
      },
      {
        key: 'slot.request_confirmation',
        label: 'Request received',
        description: 'Confirmation that your slot request is pending approval.',
        channels: BOTH,
        pages: SLOT_BOOKING,
        roles: SLOT_PILOTS,
      },
      {
        key: 'slot.approved',
        label: 'Slot approved',
        description: 'The OPM approves your slot request.',
        channels: BOTH,
        pages: SLOT_BOOKING,
        roles: SLOT_PILOTS,
      },
      {
        key: 'slot.assigned',
        label: 'Slot assigned to you',
        description: 'The OPM assigns you a slot directly.',
        channels: BOTH,
        pages: SLOT_BOOKING,
        roles: SLOT_PILOTS,
      },
      {
        key: 'slot.rejected',
        label: 'Slot request rejected or not selected',
        description: 'The OPM rejects your request, or gives the slot to another pilot.',
        channels: BOTH,
        pages: SLOT_BOOKING,
        roles: SLOT_PILOTS,
      },
      {
        key: 'slot.changed',
        label: 'Slot changed or cancelled',
        description: 'A slot you requested or were assigned is changed, closed, removed or deleted.',
        channels: BOTH,
        pages: SLOT_BOOKING,
        roles: SLOT_PILOTS,
      },
    ],
  },
  {
    id: 'planning',
    title: 'Tasks & communications',
    description: 'Tasks and messages sent to you.',
    events: [
      {
        key: 'planning.assignment',
        label: 'Task assigned to you',
        description: 'A planning, evaluation or mission procedure task is assigned to you.',
        channels: BOTH,
      },
      {
        key: 'communication.message',
        label: 'New communication',
        description: 'Someone sends you a mission, planning or evaluation communication.',
        channels: BOTH,
      },
    ],
  },
  {
    id: 'calendar',
    title: 'Calendar',
    description: 'Operations calendar events.',
    events: [
      {
        key: 'operations.calendar_event_created',
        label: 'Calendar event created',
        description: 'A new calendar event is created.',
        channels: BOTH,
        pages: CALENDAR,
      },
      {
        key: 'operations.calendar_event_updated',
        label: 'Calendar event updated',
        description: 'A calendar event is updated.',
        channels: BOTH,
        pages: CALENDAR,
      },
    ],
  },
  {
    id: 'maintenance',
    title: 'Systems & maintenance',
    description: 'Maintenance tickets, alerts and expiries.',
    events: [
      {
        key: 'maintenance.ticket_created',
        label: 'Ticket created or issue reported',
        description: 'A maintenance ticket is opened or an issue is reported on a system.',
        channels: BOTH,
        pages: TICKETS,
      },
      {
        key: 'maintenance.ticket_assigned',
        label: 'Ticket assigned',
        description: 'A maintenance ticket is assigned to you or to a technician.',
        channels: BOTH,
        pages: TICKETS,
      },
      {
        key: 'maintenance.ticket_closed',
        label: 'Ticket closed',
        description: 'A maintenance ticket is closed and the system is operational again.',
        channels: BOTH,
        pages: TICKETS,
      },
      {
        key: 'maintenance.intervention_started',
        label: 'Intervention started',
        description: 'A maintenance intervention begins.',
        channels: BOTH,
        pages: TICKETS,
      },
      {
        key: 'maintenance.intervention_ended',
        label: 'Intervention ended',
        description: 'A maintenance intervention ends and awaits closure.',
        channels: BOTH,
        pages: TICKETS,
      },
      {
        key: 'maintenance.maintenance_alert',
        label: 'Maintenance alert',
        description: 'A component approaches its maintenance limit.',
        channels: BOTH,
        pages: MAINTENANCE_DASHBOARD,
      },
      {
        key: 'maintenance.maintenance_due',
        label: 'Maintenance due',
        description: 'A component reaches its maintenance limit.',
        channels: BOTH,
        pages: MAINTENANCE_DASHBOARD,
      },
      {
        key: 'maintenance.component_expired',
        label: 'Component expired',
        description: 'A component expires and its system becomes not operational.',
        channels: BOTH,
        pages: SYSTEMS,
        roles: ['OPM', 'RM', 'ADMIN'],
      },
      {
        key: 'maintenance.insurance_expiring',
        label: 'Insurance expiring',
        description: 'A D-Flight insurance is about to expire.',
        channels: BOTH,
        pages: SYSTEMS,
      },
    ],
  },
  {
    id: 'training',
    title: 'Training',
    description: 'Training records and certifications.',
    events: [
      {
        key: 'training.training_created',
        label: 'Training created',
        description: 'A new training record is created.',
        channels: BOTH,
        pages: TRAINING,
      },
      {
        key: 'training.training_updated',
        label: 'Training updated',
        description: 'A training record is updated.',
        channels: BOTH,
        pages: TRAINING,
      },
      {
        key: 'training.training_deleted',
        label: 'Training deleted',
        description: 'A training record is deleted.',
        channels: BOTH,
        pages: TRAINING,
      },
      {
        key: 'training.training_certification_expiring',
        label: 'Certification expiring',
        description: 'A certification is about to expire.',
        channels: BOTH,
        pages: TRAINING,
      },
    ],
  },
];

const EVENTS_BY_KEY: ReadonlyMap<string, NotificationEventDef> = new Map(
  NOTIFICATION_SECTIONS.flatMap((s) => s.events.map((e) => [e.key, e] as const)),
);

export function getNotificationEvent(key: string): NotificationEventDef | undefined {
  return EVENTS_BY_KEY.get(key);
}

/** The event's description as worded for this role. */
export function eventDescriptionFor(event: NotificationEventDef, role: string): string {
  return event.roleDescriptions?.[role] ?? event.description;
}

export interface NotificationViewer {
  role: string;
  isManager?: boolean;
  /** Pages (feature keys) the user can open. Omitted = page access is not checked. */
  pages?: ReadonlySet<FeatureKey>;
  /** Events the user actually receives (e.g. configured as an email recipient, pilot-group member):
   *  shown whatever their role or page access, so every recipient can turn them off. */
  receives?: ReadonlySet<string>;
}

/** Whether the user sees the setting: their role is allowed and they can open one of its pages. */
export function isEventVisibleTo(event: NotificationEventDef, viewer: NotificationViewer): boolean {
  if (viewer.receives?.has(event.key)) return true;
  const roleOk = !event.roles || event.roles.includes(viewer.role) || (!!event.managers && !!viewer.isManager);
  if (!roleOk) return false;
  if (!event.pages || !viewer.pages) return true;
  return event.pages.some((p) => viewer.pages!.has(p));
}

/** Sections with only the events this user sees; empty sections are dropped. */
export function visibleSections(viewer: NotificationViewer): NotificationSectionDef[] {
  return NOTIFICATION_SECTIONS
    .map((s) => ({ ...s, events: s.events.filter((e) => isEventVisibleTo(e, viewer)) }))
    .filter((s) => s.events.length > 0);
}
