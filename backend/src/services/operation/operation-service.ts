import { clientLoginActivation, isClientNotActivated } from '@/backend/services/client/client-service';
import { seedLucProcedureProgressFromSteps } from '@/backend/services/operation/luc-procedure-progress';
import { assertMissionEditable, assertDFlightAuthorized, assertOpmApproved } from '@/backend/services/operation/mission-lock';
import { AttachmentUploadResponse, CreateOperationSchema, ListOperationsQuerySchema, Operation, OperationAttachment, OperationsListResponse, UpdateOperationSchema } from '@/config/types/operation';
import { getAdminDecidedMissionIds } from '@/backend/services/operation/mission-approval-service';
import { unlinkFlightRequestsForMission } from '@/backend/services/mission/flight-request-mission-service';
import { planSkipsOpmApproval } from '@/backend/services/mission/mission-plan-zone-service';
import { prisma } from '@/lib/prisma';
import { hasZones, readOperationZones } from '@/lib/operation-zones';
import { buildS3Url, deleteFileFromS3, getPresignedDownloadUrl, REGION, uploadFileToS3 } from '@/lib/s3Client';
import { sendMissionCreatedModuleEmail, sendMissionAssignedModuleEmail } from '../settings/module-email-notification-service';
import { notifyPilotAssignment } from '@/backend/services/notification/notification-service';
import { giveRequestsToMissionPilot } from '@/backend/services/mission/flight-request-pic-service';
import { dateConversionUtcToLocal } from '@/backend/utils/date-utils';
import { GEOFENCE_AUTO_APPROVAL_NOTE, parseAutoApproval } from '@/lib/opm-auto-approval';

const STATUS_NAME_TO_ID: Record<string, number> = {
  PLANNED: 1,
  IN_PROGRESS: 2,
  COMPLETED: 3,
  CANCELLED: 4,
  ABORTED: 5,
};

function asUtc(ts: Date | string | null | undefined): string | null {
  if (!ts) return null;
  const s = ts instanceof Date ? ts.toISOString() : ts;
  return s.endsWith('Z') || s.includes('+') ? s : s + 'Z';
}

function generateRecurringGroupId(): string {
  return `RG-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}

function getRecurringDates(anchor: Date, endDate: string, daysOfWeek: number[]): Date[] {
  const dates: Date[] = [];
  const current = new Date(anchor);
  current.setHours(0, 0, 0, 0);
  const end = new Date(endDate);
  end.setHours(23, 59, 59, 999);

  while (current <= end) {
    if (daysOfWeek.includes(current.getDay())) {
      dates.push(new Date(current));
    }
    current.setDate(current.getDate() + 1);
  }

  return dates;
}

export async function listOperations(
  params: ListOperationsQuerySchema,
  ownerId: number,
  restrictToPilotId?: number
): Promise<OperationsListResponse> {
  const { page, pageSize, status, search, pilot_id, tool_id, client_id, date_start, date_end, group_label } = params;
  const skip = (page - 1) * pageSize;

  const where: any = {
    fk_owner_id: ownerId,
    ...(restrictToPilotId && {
      AND: [{
        OR: [
          { fk_pilot_user_id: restrictToPilotId },
          { fk_pilot_user_id: null },
          { mission_metadata: { path: ['visual_observers'], array_contains: [{ user_id: restrictToPilotId }] } },
        ],
      }],
    }),
    ...((date_start || date_end) && {
      scheduled_start: {
        ...(date_start && { gte: new Date(date_start) }),
        ...(date_end && { lte: new Date(date_end + 'T23:59:59') }),
      },
    }),
    ...(status && { status_name: status }),
    ...(pilot_id && { fk_pilot_user_id: pilot_id }),
    ...(tool_id && { fk_tool_id: tool_id }),
    ...(client_id && { planning: { fk_client_id: client_id } }),
    ...(group_label && { mission_group_label: group_label }),
    ...(search && {
      OR: [
        { mission_code: { contains: search, mode: 'insensitive' } },
        { mission_name: { contains: search, mode: 'insensitive' } },
        { location: { contains: search, mode: 'insensitive' } },
      ],
    }),
  };

  const [data, total] = await Promise.all([
    prisma.pilot_mission.findMany({
      where,
      skip,
      take: pageSize,
      orderBy: { created_at: 'desc' },
      select: {
        pilot_mission_id: true,
        mission_code: true,
        mission_name: true,
        mission_description: true,
        scheduled_start: true,
        actual_start: true,
        actual_end: true,
        flight_duration: true,
        location: true,
        distance_flown: true,
        notes: true,
        fk_pilot_user_id: true,
        fk_client_id: true,
        fk_tool_id: true,
        fk_mission_status_id: true,
        fk_planning_id: true,
        fk_mission_planning_id: true,
        fk_erp_group_id: true,
        fk_mission_type_id: true,
        fk_mission_category_id: true,
        fk_luc_procedure_id: true,
        luc_procedure_progress: true,
        luc_completed_at: true,
        mission_metadata: true,
        mission_group_label: true,
        recurring_group_id: true,
        fk_owner_id: true,
        status_name: true,
        dflight_mission_id: true,
        dflight_flight_authorisation_status: true,
        dflight_skip_authorization: true,
opm_approval_status: true,
        opm_approval_department: true,
        opm_approval_note: true,
        opm_approval_decided_at: true,
        opm_approval_decided_by_user_id: true,
        dflight_trajectory_data: true,
        created_at: true,
        updated_at: true,
        users: { select: { first_name: true, last_name: true } },
        tool: { select: { tool_code: true, tool_name: true, tool_metadata: true } },
        pilot_mission_category: { select: { category_name: true } },
        pilot_mission_type: { select: { type_name: true } },
        planning: { select: { planning_name: true, client: { select: { client_name: true } } } },
        client: { select: { client_name: true } },
      },
    }),
    prisma.pilot_mission.count({ where }),
  ]);

  const adminDecided = await getAdminDecidedMissionIds(data);

  const operations = data.map((row) => ({
    ...row,
    // tool_metadata can be large; only the "has zones" flag goes to the client.
    tool: row.tool ? { tool_code: row.tool.tool_code, tool_name: row.tool.tool_name } : null,
    has_operation_zones: row.tool ? hasZones(readOperationZones(row.tool.tool_metadata)) : false,
    opm_approval_decided_by_admin: adminDecided.has(row.pilot_mission_id),
    opm_approval_auto: row.opm_approval_status === 'APPROVED' && !!parseAutoApproval(row.opm_approval_note),
    actual_start: asUtc(row.actual_start),
    actual_end: asUtc(row.actual_end),
    pilot_name: row.users
      ? `${row.users.first_name ?? ''} ${row.users.last_name ?? ''}`.trim()
      : null,
    tool_code: row.tool?.tool_code ?? null,
    tool_name: row.tool?.tool_name ?? null,
    category_name: row.pilot_mission_category?.category_name ?? null,
    type_name: row.pilot_mission_type?.type_name ?? null,
    planning_name: row.planning?.planning_name ?? null,
    client_name: row.planning?.client?.client_name ?? row.client?.client_name ?? null,
    visual_observer_ids: (row.mission_metadata as any)?.visual_observers ?? null,
    flight_mode: (row.mission_metadata as any)?.flight_mode ?? null,
    op_type: (row.mission_metadata as any)?.op_type ?? null,
    uspace_id: (row.mission_metadata as any)?.uspace_id ?? null,
    location_latitude: (row.mission_metadata as any)?.location_latitude ?? null,
    location_longitude: (row.mission_metadata as any)?.location_longitude ?? null,
    location_pseudo_name: (row.mission_metadata as any)?.location_pseudo_name ?? null,
    is_recurrent: !!row.recurring_group_id
      || !!(row.mission_metadata as any)?.is_recurrent
      || !!(row.mission_metadata as any)?.recurring_group_id,
    recurrent_days_of_week: (row.mission_metadata as any)?.recurrent_days_of_week ?? null,
    recurrent_end_date: (row.mission_metadata as any)?.recurrent_end_date ?? null,
    is_imported: !!(row.mission_metadata as any)?.is_imported,
  })) as unknown as Operation[];

  const toolIds = [...new Set(operations.filter((op) => op.fk_tool_id).map((op) => op.fk_tool_id as number))];
  if (toolIds.length > 0) {
    const [primaryComps, expiredComps] = await Promise.all([
      prisma.tool_component.findMany({
        where:  { fk_tool_id: { in: toolIds }, component_metadata: { path: ['is_primary'], equals: true } },
        select: { fk_tool_id: true, component_code: true, component_name: true },
      }),
      prisma.tool_component.findMany({
        where:  { fk_tool_id: { in: toolIds }, component_active: 'Y', expiration_date: { lte: new Date(), not: null } },
        select: { fk_tool_id: true },
      }),
    ]);

    const primaryMap = new Map<number, string>();
    primaryComps.forEach((c) => {
      if (c.fk_tool_id != null) primaryMap.set(c.fk_tool_id, c.component_code ?? c.component_name ?? '');
    });
    const nonOpSet = new Set<number>(expiredComps.filter((c) => c.fk_tool_id != null).map((c) => c.fk_tool_id as number));

    operations.forEach(op => {
      (op as any).primary_component_code = op.fk_tool_id ? (primaryMap.get(op.fk_tool_id) ?? null) : null;
      (op as any).tool_status = op.fk_tool_id && nonOpSet.has(op.fk_tool_id) ? 'NOT_OPERATIONAL' : null;
    });
  }

  return { data: operations, total, page, pageSize };
}

export async function getOperation(id: number): Promise<Operation | null> {
  const data = await prisma.pilot_mission.findUnique({
    where: { pilot_mission_id: id },
    include: {
      users: { select: { first_name: true, last_name: true } },
      tool: { select: { tool_code: true } },
      client: { select: { client_name: true } },
      planning: { select: { planning_name: true, client: { select: { client_name: true } } } },
      pilot_mission_category: { select: { category_name: true } },
      pilot_mission_type: { select: { type_name: true } },
    },
  });

  if (!data) return null;

  return {
    ...data,
    actual_start: asUtc(data.actual_start),
    actual_end: asUtc(data.actual_end),
    pilot_name: data.users
      ? `${data.users.first_name ?? ''} ${data.users.last_name ?? ''}`.trim()
      : null,
    tool_code: data.tool?.tool_code ?? null,
    client_name: data.planning?.client?.client_name ?? data.client?.client_name ?? null,
    planning_name: data.planning?.planning_name ?? null,
    category_name: data.pilot_mission_category?.category_name ?? null,
    type_name: data.pilot_mission_type?.type_name ?? null,
    visual_observer_ids: (data.mission_metadata as any)?.visual_observers ?? null,
    flight_mode: (data.mission_metadata as any)?.flight_mode ?? null,
    op_type: (data.mission_metadata as any)?.op_type ?? null,
    uspace_id: (data.mission_metadata as any)?.uspace_id ?? null,
    location_latitude: (data.mission_metadata as any)?.location_latitude ?? null,
    location_longitude: (data.mission_metadata as any)?.location_longitude ?? null,
    location_pseudo_name: (data.mission_metadata as any)?.location_pseudo_name ?? null,
    recurrent_days_of_week: (data.mission_metadata as any)?.recurrent_days_of_week ?? null,
    recurrent_end_date: (data.mission_metadata as any)?.recurrent_end_date ?? null,
    is_imported: !!(data.mission_metadata as any)?.is_imported,
  } as unknown as Operation;
}

/** The system or mission plan chosen for a mission does not exist or belongs to another company. */
export class MissionLinkError extends Error {}

/** A mission can only use a system and a mission plan of its own company. */
async function assertOwnedLinks(ownerId: number, toolId?: number | null, missionPlanningId?: number | null) {
  if (toolId) {
    const tool = await prisma.tool.findFirst({ where: { tool_id: toolId, fk_owner_id: ownerId }, select: { tool_id: true } });
    if (!tool) throw new MissionLinkError('The selected system was not found.');
  }
  if (missionPlanningId) {
    const plan = await prisma.planning_logbook.findFirst({
      where: { mission_planning_id: missionPlanningId, fk_owner_id: ownerId },
      select: { mission_planning_id: true },
    });
    if (!plan) throw new MissionLinkError('The selected mission plan was not found.');
  }
}

export async function createOperation(
  input: CreateOperationSchema,
  ownerId: number,
  creatorUserId?: number,
  approval?: Record<string, unknown> | null,
): Promise<Operation> {
  const codeToChild = input.mission_code;

  const existing = await prisma.pilot_mission.findFirst({
    where: { mission_code: codeToChild, fk_owner_id: ownerId },
    select: { pilot_mission_id: true },
  });

  if (existing) {
    throw new Error(`An operation with code ${codeToChild} already exists.`);
  }

  await assertOwnedLinks(ownerId, input.fk_tool_id, (input as any).fk_mission_planning_id);

  const fkLuc = input.fk_luc_procedure_id;
  if (!fkLuc) throw new Error('Procedure is required');

  const procRow = await prisma.luc_procedure.findFirst({
    where: {
      procedure_id: fkLuc,
      fk_owner_id: ownerId,
      procedure_status: 'MISSION',
      procedure_active: 'Y',
    },
    select: { procedure_steps: true },
  });

  if (!procRow) throw new Error('Procedure not found or not available for missions');

  const luc_procedure_progress =
    seedLucProcedureProgressFromSteps(procRow.procedure_steps) ?? {
      checklist: {},
      communication: {},
      assignment: {},
    };

  const rawObserverIds: number[] | null = (input as any).visual_observer_ids ?? null;
  let visualObservers: { user_id: number; name: string }[] | null = null;
  if (rawObserverIds?.length) {
    const observerUsers = await prisma.public_users.findMany({
      where: { user_id: { in: rawObserverIds } },
      select: { user_id: true, first_name: true, last_name: true },
    });
    if (observerUsers.length) {
      visualObservers = observerUsers.map((u) => ({
        user_id: u.user_id,
        name: `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim(),
      }));
    }
  }

  const isRecurrent = (input as any).is_recurrent === true;
  const recurrentDays: number[] = Array.isArray((input as any).recurrent_days_of_week)
    ? (input as any).recurrent_days_of_week
    : [];
  const recurrentEndDate = (input as any).recurrent_end_date;
  // The mission's own start date/time is the anchor for the recurring series —
  // there is no separate "recurrent start date" field.
  const anchorStart = input.scheduled_start ? new Date(input.scheduled_start) : null;

  if (isRecurrent && (!anchorStart || !recurrentEndDate || !recurrentDays.length)) {
    throw new Error('Recurrent mission requires a start date, days of the week, and an end date');
  }

  const missionMetadata: Record<string, unknown> = {};
  if (visualObservers?.length) missionMetadata.visual_observers = visualObservers;
  if ((input as any).flight_mode) missionMetadata.flight_mode = (input as any).flight_mode;
  if ((input as any).op_type) missionMetadata.op_type = (input as any).op_type;
  if ((input as any).uspace_id) missionMetadata.uspace_id = (input as any).uspace_id;
  if ((input as any).location_latitude != null) missionMetadata.location_latitude = (input as any).location_latitude;
  if ((input as any).location_longitude != null) missionMetadata.location_longitude = (input as any).location_longitude;
  if ((input as any).location_pseudo_name) missionMetadata.location_pseudo_name = (input as any).location_pseudo_name;
  if (isRecurrent) {
    missionMetadata.is_recurrent = true;
    missionMetadata.recurrent_days_of_week = recurrentDays;
    missionMetadata.recurrent_end_date = recurrentEndDate;
  }

  // Determine the dates to create missions for
  const datesToProcess: Date[] = isRecurrent && anchorStart
    ? getRecurringDates(anchorStart, recurrentEndDate, recurrentDays)
    : [new Date()]; // Single mission for non-recurrent

  const recurringGroupId = isRecurrent ? generateRecurringGroupId() : null;
  const insertedIds: number[] = [];

  // A mission awaiting OPM approval can never be created already started/finished:
  // whatever status the client sent, it begins as PLANNED until an OPM approves it.
  const awaitingApproval = !!approval?.opm_approval_status && approval.opm_approval_status !== 'APPROVED';
  const initialStatusName = awaitingApproval ? 'PLANNED' : input.status_name;

  // Get planned_date from planning if available (do this once before the loop)
  let planningPlannedDate: Date | null = null;
  if (input.fk_planning_id && !input.scheduled_start) {
    const planning = await prisma.planning.findUnique({
      where: { planning_id: input.fk_planning_id },
      select: { planned_date: true },
    });
    if (planning?.planned_date) {
      planningPlannedDate = new Date(planning.planned_date);
    }
  }

  // Process each date
  for (let dateIndex = 0; dateIndex < datesToProcess.length; dateIndex++) {
    const currentDate = datesToProcess[dateIndex];
    
    // Generate mission code with index for recurrent missions
    const missionCode = isRecurrent && datesToProcess.length > 1
      ? `${codeToChild}-${dateIndex + 1}`
      : codeToChild;

    // Check for duplicate mission code
    const existing = await prisma.pilot_mission.findFirst({
      where: { mission_code: missionCode, fk_owner_id: ownerId },
      select: { pilot_mission_id: true },
    });

    if (existing) {
      throw new Error(`An operation with code ${missionCode} already exists.`);
    }

    // Calculate scheduled start time based on the mission's own start time or planning planned_date
    let scheduledStart: Date | null = null;
    if (isRecurrent && anchorStart) {
      scheduledStart = new Date(currentDate);
      scheduledStart.setHours(anchorStart.getHours(), anchorStart.getMinutes(), 0, 0);
    } else if (input.scheduled_start) {
      scheduledStart = new Date(input.scheduled_start);
    } else if (planningPlannedDate) {
      // Use the planned_date from planning if no scheduled_start provided
      // For recurrent missions, combine planning date with the mission's start time
      if (isRecurrent && anchorStart) {
        scheduledStart = new Date(currentDate);
        scheduledStart.setHours(anchorStart.getHours(), anchorStart.getMinutes(), 0, 0);
      } else {
        scheduledStart = planningPlannedDate;
      }
    }

    const baseInsert: any = {
      mission_code: missionCode,
      mission_name: input.mission_name,
      mission_description: input.mission_description ?? null,
      status_name: initialStatusName,
      fk_mission_status_id: STATUS_NAME_TO_ID[initialStatusName] ?? 1,
      scheduled_start: scheduledStart,
      actual_end: !awaitingApproval && input.actual_end ? new Date(input.actual_end) : null,
      location: input.location ?? null,
      notes: input.notes ?? null,
      fk_owner_id: ownerId,
      fk_pilot_user_id: input.fk_pilot_user_id,
      fk_tool_id: (input as any).fk_tool_id ?? null,
      fk_client_id: (input as any).fk_client_id ?? null,
      fk_planning_id: input.fk_planning_id ?? null,
      fk_mission_planning_id: (input as any).fk_mission_planning_id ?? null,
      fk_mission_type_id: (input as any).fk_mission_type_id ?? null,
      fk_mission_category_id: (input as any).fk_mission_category_id ?? null,
      fk_luc_procedure_id: fkLuc,
      fk_erp_group_id: (input as any).fk_erp_group_id ?? null,
      mission_group_label: (input as any).mission_group_label || null,
      luc_procedure_progress: luc_procedure_progress as any,
      luc_completed_at: null,
      dflight_trajectory_data: (input as any).dflight_trajectory_data ?? null,
      dflight_skip_authorization: (input as any).dflight_skip_authorization === true,
      ...(approval ?? {}),
      ...(Object.keys(missionMetadata).length && { mission_metadata: { ...missionMetadata, recurring_group_id: recurringGroupId } }),
    };

    const inserted = await prisma.pilot_mission.create({
      data: baseInsert,
      select: { pilot_mission_id: true },
    });

    insertedIds.push(inserted.pilot_mission_id);
  }

  // For returning, we'll return the first mission created
  const firstInsertedId = insertedIds[0];

  // Send mission created email notification (for the first mission only)
  try {
    // console.log('[createOperation] Attempting to send mission created email for ownerId:', ownerId, 'missionCode:', codeToChild);
    
    const missionType = input.fk_mission_type_id 
      ? await prisma.pilot_mission_type.findUnique({
          where: { mission_type_id: input.fk_mission_type_id },
          select: { type_name: true },
        })
      : null;
    
    const user = await prisma.public_users.findUnique({
      where: { user_id: creatorUserId || input.fk_pilot_user_id || 0 },
      select: { first_name: true, last_name: true, user_timezone: true },
    });

    const createdBy = user
      ? `${user.first_name} ${user.last_name}`.trim()
      : 'System';

    // Use the first mission's scheduled start date for email
    const firstMission = await prisma.pilot_mission.findUnique({
      where: { pilot_mission_id: firstInsertedId },
      select: { scheduled_start: true },
    });

    await sendMissionCreatedModuleEmail(ownerId, {
      missionCode: codeToChild,
      missionType: missionType?.type_name || 'Unknown',
      createdBy,
      scheduledDate: firstMission?.scheduled_start
        ? dateConversionUtcToLocal(firstMission.scheduled_start, user?.user_timezone || 'UTC')
        : input.scheduled_start,
      description: input.notes || undefined,
    });


    // Send mission assigned email to pilot
    if (input.fk_pilot_user_id) {
      try {
        const pilotUser = await prisma.public_users.findUnique({
          where: { user_id: input.fk_pilot_user_id },
          select: { first_name: true, last_name: true, user_timezone: true },
        });

        if (pilotUser) {
          await sendMissionAssignedModuleEmail(ownerId, {
            missionCode: codeToChild,
            missionType: missionType?.type_name || 'Unknown',
            assignedBy: createdBy,
            assignedTo: `${pilotUser.first_name} ${pilotUser.last_name}`.trim(),
            role: 'Pilot',
            scheduledDate: firstMission?.scheduled_start
              ? dateConversionUtcToLocal(firstMission.scheduled_start, pilotUser.user_timezone || 'UTC')
              : input.scheduled_start,
            description: input.notes || undefined,
          }, [input.fk_pilot_user_id]);
          // console.log('[createOperation] Mission assigned email sent to pilot:', pilotUser.first_name, pilotUser.last_name);
        }
      } catch (pilotEmailError) {
        console.error('[createOperation] Failed to send mission assigned email to pilot:', pilotEmailError);
      }
    }

    // Send mission assigned emails to visual observers
    if (visualObservers?.length) {
      const observerIds = visualObservers.map(o => o.user_id);
      const observerUsers = await prisma.public_users.findMany({
        where: { user_id: { in: observerIds } },
        select: { user_id: true, user_timezone: true },
      });
      const observerTimezoneMap = new Map(observerUsers.map(o => [o.user_id, o.user_timezone]));
      for (const observer of visualObservers) {
        try {
          await sendMissionAssignedModuleEmail(ownerId, {
            missionCode: codeToChild,
            missionType: missionType?.type_name || 'Unknown',
            assignedBy: createdBy,
            assignedTo: observer.name,
            role: 'Observer',
            scheduledDate: firstMission?.scheduled_start
              ? dateConversionUtcToLocal(firstMission.scheduled_start, observerTimezoneMap.get(observer.user_id) || 'UTC')
              : input.scheduled_start,
            description: input.notes || undefined,
          }, [observer.user_id]);
          // console.log('[createOperation] Mission assigned email sent to observer:', observer.name);
        } catch (observerEmailError) {
          console.error('[createOperation] Failed to send mission assigned email to observer:', observer.name, observerEmailError);
        }
      }
    }
  } catch (emailError) {
    console.error('[createOperation] Failed to send mission created email:', emailError);
    // Don't fail the operation creation if email fails
  }

  // In-app notification for visual observers (the pilot's is sent by the calling route).
  if (visualObservers?.length) {
    await notifyPilotAssignment(visualObservers.map((o) => ({
      pilotUserId: o.user_id,
      missionId: firstInsertedId,
      missionCode: codeToChild || `#${firstInsertedId}`,
      fromUserId: creatorUserId ?? 0,
      role: 'Observer' as const,
    })));
  }

  const full = await getOperation(firstInsertedId);
  if (!full) throw new Error('Failed to fetch created operation');
  return full;
}

export async function updateOperation(id: number, input: UpdateOperationSchema, creatorUserId?: number): Promise<Operation> {
  const current = await prisma.pilot_mission.findUnique({
    where: { pilot_mission_id: id },
    select: { 
      status_name: true,
      fk_pilot_user_id: true,
      mission_metadata: true,
      mission_code: true,
      fk_mission_type_id: true,
      scheduled_start: true,
      mission_name: true,
      mission_description: true,
      fk_owner_id: true,
      dflight_mission_id: true,
      dflight_flight_authorisation_status: true,
      dflight_mission_status: true,
      dflight_flight_clearance_status: true,
      dflight_skip_authorization: true,
      opm_approval_status: true,
      fk_mission_status_id: true,
      fk_tool_id: true,
      fk_mission_planning_id: true,
    },
  });
  assertMissionEditable(current?.status_name);

  if (current?.fk_owner_id) {
    await assertOwnedLinks(current.fk_owner_id, input.fk_tool_id, (input as any).fk_mission_planning_id);
  }

  if (current?.opm_approval_status && current.opm_approval_status !== 'APPROVED') {
    const requestedStatus = (input as any).status_name as string | undefined;
    const isStopping = requestedStatus === 'CANCELLED' || requestedStatus === 'ABORTED' || requestedStatus === 'PLANNED';
    const movesStatusName = requestedStatus !== undefined && requestedStatus !== current.status_name && !isStopping;
    const movesStatusFk = input.fk_mission_status_id !== undefined
      && input.fk_mission_status_id !== current.fk_mission_status_id
      && !(isStopping && input.fk_mission_status_id === STATUS_NAME_TO_ID[requestedStatus!]);
    if (movesStatusName || movesStatusFk || input.actual_start || input.actual_end) {
      assertOpmApproved(current.opm_approval_status);
    }
  }

  if ((input as any).status_name === 'IN_PROGRESS' && current?.status_name !== 'IN_PROGRESS') {
    assertOpmApproved(current?.opm_approval_status);
    assertDFlightAuthorized(
      current?.dflight_skip_authorization ? null : current?.dflight_mission_id,
      current?.dflight_flight_authorisation_status,
      current?.dflight_mission_status,
      current?.dflight_flight_clearance_status,
    );
  }

  const updatePayload: Record<string, unknown> = {};
  if (input.mission_code !== undefined) updatePayload.mission_code = input.mission_code;
  if (input.mission_name !== undefined) updatePayload.mission_name = input.mission_name;
  if (input.mission_description !== undefined) updatePayload.mission_description = input.mission_description;
  if (input.scheduled_start !== undefined) updatePayload.scheduled_start = input.scheduled_start ? new Date(input.scheduled_start) : null;
  if (input.actual_start !== undefined) updatePayload.actual_start = input.actual_start ? new Date(input.actual_start) : null;
  if (input.actual_end !== undefined) updatePayload.actual_end = input.actual_end ? new Date(input.actual_end) : null;
  if (input.flight_duration !== undefined) updatePayload.flight_duration = input.flight_duration;
  if (input.location !== undefined) updatePayload.location = input.location;
  if (input.notes !== undefined) updatePayload.notes = input.notes;
  if ((input as any).abort_reason !== undefined) updatePayload.abort_reason = (input as any).abort_reason;
  if (input.fk_pilot_user_id !== undefined) updatePayload.fk_pilot_user_id = input.fk_pilot_user_id;
  if (input.fk_tool_id !== undefined) updatePayload.fk_tool_id = input.fk_tool_id;
  if ((input as any).fk_client_id !== undefined) updatePayload.fk_client_id = (input as any).fk_client_id;
  if (input.fk_planning_id !== undefined) updatePayload.fk_planning_id = input.fk_planning_id;
  if ((input as any).fk_mission_planning_id !== undefined) updatePayload.fk_mission_planning_id = (input as any).fk_mission_planning_id;
  if (input.fk_mission_status_id !== undefined) updatePayload.fk_mission_status_id = input.fk_mission_status_id;
  if ((input as any).fk_mission_type_id !== undefined) updatePayload.fk_mission_type_id = (input as any).fk_mission_type_id;
  if ((input as any).fk_mission_category_id !== undefined) updatePayload.fk_mission_category_id = (input as any).fk_mission_category_id;
  if ((input as any).status_name !== undefined) {
    updatePayload.status_name = (input as any).status_name;
    // Keep the FK in step with status_name: Operations reads status_name, the
    // Dashboard reads the FK, so updating only one made them disagree.
    if (input.fk_mission_status_id === undefined && STATUS_NAME_TO_ID[(input as any).status_name] !== undefined) {
      updatePayload.fk_mission_status_id = STATUS_NAME_TO_ID[(input as any).status_name];
    }
  }
  if (input.distance_flown !== undefined) updatePayload.distance_flown = input.distance_flown;
  if ((input as any).fk_erp_group_id !== undefined) updatePayload.fk_erp_group_id = (input as any).fk_erp_group_id;
  if ((input as any).mission_group_label !== undefined) updatePayload.mission_group_label = (input as any).mission_group_label;
  if ((input as any).dflight_trajectory_data !== undefined) updatePayload.dflight_trajectory_data = (input as any).dflight_trajectory_data;
  if ((input as any).dflight_skip_authorization !== undefined) updatePayload.dflight_skip_authorization = (input as any).dflight_skip_authorization;

  // Handle visual observers assignment
  const rawObserverIds: number[] | null = (input as any).visual_observer_ids ?? null;
  let visualObservers: { user_id: number; name: string }[] | null = null;
  if (rawObserverIds?.length) {
    const observerUsers = await prisma.public_users.findMany({
      where: { user_id: { in: rawObserverIds } },
      select: { user_id: true, first_name: true, last_name: true },
    });
    if (observerUsers.length) {
      visualObservers = observerUsers.map((u) => ({
        user_id: u.user_id,
        name: `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim(),
      }));
    }
  }

  const observersProvided = (input as any).visual_observer_ids !== undefined && (input as any).visual_observer_ids !== null;

  if (observersProvided || (input as any).flight_mode !== undefined || (input as any).op_type !== undefined
    || (input as any).uspace_id !== undefined || (input as any).location_latitude !== undefined
    || (input as any).location_longitude !== undefined || (input as any).location_pseudo_name !== undefined) {
    const currentMetadata = current?.mission_metadata as any ?? {};
    const nextMetadata: Record<string, unknown> = {
      ...currentMetadata,
      ...(observersProvided && visualObservers?.length && { visual_observers: visualObservers }),
      ...((input as any).flight_mode !== undefined && { flight_mode: (input as any).flight_mode }),
      ...((input as any).op_type !== undefined && { op_type: (input as any).op_type }),
      ...((input as any).uspace_id !== undefined && { uspace_id: (input as any).uspace_id }),
      ...((input as any).location_latitude !== undefined && { location_latitude: (input as any).location_latitude }),
      ...((input as any).location_longitude !== undefined && { location_longitude: (input as any).location_longitude }),
      ...((input as any).location_pseudo_name !== undefined && { location_pseudo_name: (input as any).location_pseudo_name }),
    };
    if (observersProvided && !visualObservers?.length) {
      delete nextMetadata.visual_observers;
    }
    updatePayload.mission_metadata = nextMetadata;
  }

  await prisma.pilot_mission.update({
    where: { pilot_mission_id: id },
    data: updatePayload,
  });

  if (current?.fk_owner_id && input.fk_pilot_user_id !== undefined && input.fk_pilot_user_id !== current.fk_pilot_user_id) {
    await giveRequestsToMissionPilot(current.fk_owner_id, [id], creatorUserId);
  }

  // A mission waiting for OPM approval that is moved onto a plan inside the system's geofence
  // (clear of red / unsurveyed zones) needs no approval. A denied mission stays denied.
  const linksChanged = input.fk_tool_id !== undefined || (input as any).fk_mission_planning_id !== undefined;
  if (current?.fk_owner_id && current.opm_approval_status === 'PENDING' && linksChanged) {
    const toolId = input.fk_tool_id !== undefined ? input.fk_tool_id : current.fk_tool_id;
    const planId = (input as any).fk_mission_planning_id !== undefined ? (input as any).fk_mission_planning_id : current.fk_mission_planning_id;
    if (await planSkipsOpmApproval(current.fk_owner_id, toolId, planId)) {
      await prisma.pilot_mission.updateMany({
        where: { pilot_mission_id: id, opm_approval_status: 'PENDING' },
        data: {
          opm_approval_status: 'APPROVED',
          opm_approval_decided_at: new Date(),
          opm_approval_note: GEOFENCE_AUTO_APPROVAL_NOTE,
        },
      });
    }
  }

  // Send mission assignment emails if pilot or observers changed
  const ownerId = current?.fk_owner_id;
  if (ownerId) {
    try {
      const missionType = current?.fk_mission_type_id
        ? await prisma.pilot_mission_type.findUnique({
            where: { mission_type_id: current.fk_mission_type_id },
            select: { type_name: true },
          })
        : null;

      // Get the creator user for "assignedBy" field
      const user = await prisma.public_users.findUnique({
        where: { user_id: creatorUserId || 0 },
        select: { first_name: true, last_name: true },
      });

      const assignedBy = user 
        ? `${user.first_name} ${user.last_name}`.trim() 
        : 'System';

      // Check if pilot changed
      if (input.fk_pilot_user_id !== undefined && input.fk_pilot_user_id !== current?.fk_pilot_user_id) {
        const pilotUser = await prisma.public_users.findUnique({
          where: { user_id: input.fk_pilot_user_id },
          select: { first_name: true, last_name: true, user_timezone: true },
        });

        if (pilotUser) {
          await sendMissionAssignedModuleEmail(ownerId, {
            missionCode: current?.mission_code || '',
            missionType: missionType?.type_name || 'Unknown',
            assignedBy,
            assignedTo: `${pilotUser.first_name} ${pilotUser.last_name}`.trim(),
            role: 'Pilot',
            scheduledDate: current?.scheduled_start
              ? dateConversionUtcToLocal(current.scheduled_start, pilotUser.user_timezone || 'UTC')
              : undefined,
            description: current?.mission_name || current?.mission_description || undefined,
          }, [input.fk_pilot_user_id]);
        }
      }

      // Check if observers changed
      const currentObservers = (current?.mission_metadata as any)?.visual_observers || [];
      const currentObserverIds = new Set(currentObservers.map((o: any) => o.user_id));
      const newObserverIds = new Set(visualObservers?.map((o) => o.user_id) || []);

      // Find newly added observers
      const newlyAddedObservers = (visualObservers || []).filter((o) => !currentObserverIds.has(o.user_id));
      const newObserverUsers = await prisma.public_users.findMany({
        where: { user_id: { in: newlyAddedObservers.map((o) => o.user_id) } },
        select: { user_id: true, user_timezone: true },
      });
      const newObserverTimezoneMap = new Map(newObserverUsers.map(o => [o.user_id, o.user_timezone]));

      for (const observer of newlyAddedObservers) {
        await sendMissionAssignedModuleEmail(ownerId, {
          missionCode: current?.mission_code || '',
          missionType: missionType?.type_name || 'Unknown',
          assignedBy,
          assignedTo: observer.name,
          role: 'Observer',
          scheduledDate: current?.scheduled_start
            ? dateConversionUtcToLocal(current.scheduled_start, newObserverTimezoneMap.get(observer.user_id) || 'UTC')
            : undefined,
          description: current?.mission_name || current?.mission_description || undefined,
        }, [observer.user_id]);
      }
    } catch (emailError) {
      console.error('[updateOperation] Failed to send mission assignment email:', emailError);
      // Don't fail the operation update if email fails
    }
  }

  // In-app notification for newly added visual observers (the pilot's is sent by the calling route).
  if (observersProvided && visualObservers?.length) {
    const previousIds = new Set(((current?.mission_metadata as any)?.visual_observers ?? []).map((o: any) => o.user_id));
    const added = visualObservers.filter((o) => !previousIds.has(o.user_id));
    if (added.length) {
      await notifyPilotAssignment(added.map((o) => ({
        pilotUserId: o.user_id,
        missionId: id,
        missionCode: current?.mission_code || `#${id}`,
        fromUserId: creatorUserId ?? 0,
        role: 'Observer' as const,
      })));
    }
  }

  const full = await getOperation(id);
  if (!full) throw new Error('OPERATION_NOT_FOUND');
  return full;
}


export async function deleteOperation(id: number): Promise<void> {
  // Flight requests linked to this mission go back to ACKNOWLEDGED so they can be linked again.
  await unlinkFlightRequestsForMission(id);

  const attachments = await prisma.operation_attachment.findMany({
    where: { fk_operation_id: id },
    select: { file_key: true },
  });

  if (attachments.length) {
    await Promise.allSettled(attachments.map((a) => deleteFileFromS3(a.file_key)));
    await prisma.operation_attachment.deleteMany({ where: { fk_operation_id: id } });
  }

  await prisma.pilot_mission.delete({ where: { pilot_mission_id: id } });
}

function buildOperationS3Key(operationId: number, originalName: string): string {
  const safe = originalName.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `operations/${operationId}/${Date.now()}_${safe}`;
}

export async function uploadOperationAttachment(
  operationId: number,
  file: File,
  description?: string,
  uploadedBy?: string
): Promise<AttachmentUploadResponse> {
  const op = await prisma.pilot_mission.findUnique({
    where: { pilot_mission_id: operationId },
    select: { pilot_mission_id: true },
  });

  if (!op) throw new Error('Operation not found');

  const key = buildOperationS3Key(operationId, file.name);
  await uploadFileToS3(key, file);
  const s3Url = buildS3Url(key);

  const data = await prisma.operation_attachment.create({
    data: {
      fk_operation_id: operationId,
      file_name: file.name,
      file_key: key,
      file_type: file.type || null,
      file_size: BigInt(file.size),
      file_description: description ?? null,
      s3_region: REGION,
      s3_url: s3Url,
      uploaded_by: uploadedBy ?? 'web',
    },
  });

  const presignedDownloadUrl = await getPresignedDownloadUrl(key);
  return { attachment: serializeOperationAttachment(data), presignedDownloadUrl };
}

// file_size is BigInt in Prisma, which JSON.stringify cannot serialize.
function serializeOperationAttachment<T extends { file_size: bigint | null }>(row: T): OperationAttachment {
  return { ...row, file_size: row.file_size != null ? Number(row.file_size) : null } as unknown as OperationAttachment;
}

export async function listOperationAttachments(
  operationId: number
): Promise<OperationAttachment[]> {
  const data = await prisma.operation_attachment.findMany({
    where: { fk_operation_id: operationId },
    orderBy: { uploaded_at: 'desc' },
  });

  return data.map(serializeOperationAttachment);
}

export async function fetchOperationAttachment(attId: number, opId: number) {
  const data = await prisma.operation_attachment.findFirst({
    where: { attachment_id: attId, fk_operation_id: opId },
    select: { file_key: true },
  });

  if (!data) throw new Error('Attachment not found');
  return data.file_key;
}

export async function deleteOperationAttachment(attachmentId: number): Promise<void> {
  const data = await prisma.operation_attachment.findUnique({
    where: { attachment_id: attachmentId },
    select: { file_key: true },
  });

  if (!data) throw new Error('Attachment not found');

  await deleteFileFromS3(data.file_key);

  await prisma.operation_attachment.delete({ where: { attachment_id: attachmentId } });
}

export async function batchSetPilot(
  missionIds: number[],
  pilotId: number,
  ownerId: number,
  /** When true, only missions with no pilot yet (or already this pilot) may be set — an existing pilot is never replaced. */
  onlyUnassigned = false,
  byUserId?: number,
): Promise<{ updated: number[]; skipped: number[]; pilotName: string; updatedMissions: { id: number; code: string }[] }> {
  const missions = await prisma.pilot_mission.findMany({
    where: { pilot_mission_id: { in: missionIds }, fk_owner_id: ownerId },
    select: { pilot_mission_id: true, status_name: true, mission_code: true, fk_pilot_user_id: true },
  });

  const canSet = (m: (typeof missions)[number]) =>
    m.status_name === 'PLANNED' && (!onlyUnassigned || m.fk_pilot_user_id == null || m.fk_pilot_user_id === pilotId);
  const planned = missions.filter(canSet);
  const skipped = missions.filter((m) => !canSet(m)).map((m) => m.pilot_mission_id);

  if (planned.length === 0) return { updated: [], skipped, pilotName: '', updatedMissions: [] };

  const ids = planned.map((m) => m.pilot_mission_id);
  await prisma.pilot_mission.updateMany({
    where: { pilot_mission_id: { in: ids } },
    data: { fk_pilot_user_id: pilotId, updated_at: new Date() },
  });
  await giveRequestsToMissionPilot(ownerId, ids, byUserId);

  const pilotUser = await prisma.public_users.findUnique({
    where: { user_id: pilotId },
    select: { username: true },
  });
  const pilotName = pilotUser?.username ?? '';
  const updatedMissions = planned.map((m) => ({ id: m.pilot_mission_id, code: m.mission_code ?? '' }));

  return { updated: ids, skipped, pilotName, updatedMissions };
}

export async function batchAutofill(
  missionIds: number[],
  ownerId: number
): Promise<{ processed: number[]; skipped: number[] }> {
  const missions = await prisma.pilot_mission.findMany({
    where: { pilot_mission_id: { in: missionIds }, fk_owner_id: ownerId },
    select: {
      pilot_mission_id: true,
      status_name: true,
      fk_pilot_user_id: true,
      actual_end: true,
      fk_luc_procedure_id: true,
      luc_procedure_progress: true,
    },
  });

  const eligible = missions.filter((m) => m.status_name === 'COMPLETED' && m.fk_pilot_user_id);
  const skipped = missions.filter((m) => m.status_name !== 'COMPLETED' || !m.fk_pilot_user_id).map((m) => m.pilot_mission_id);

  if (eligible.length === 0) return { processed: [], skipped };

  const now = new Date();
  const ids = eligible.map((m) => m.pilot_mission_id);

  await prisma.pilot_mission.updateMany({
    where: { pilot_mission_id: { in: ids }, actual_end: null },
    data: { actual_end: now, updated_at: now },
  });

  const uniqueProcedureIds = [...new Set(eligible.map((m) => m.fk_luc_procedure_id).filter((id): id is number => id !== null))];

  if (uniqueProcedureIds.length > 0) {
    const procedures = await prisma.luc_procedure.findMany({
      where: { procedure_id: { in: uniqueProcedureIds } },
      select: { procedure_id: true, procedure_steps: true },
    });

    const procedureMap: Record<number, any> = {};
    for (const proc of procedures) {
      procedureMap[proc.procedure_id] = proc.procedure_steps;
    }

    await Promise.all(
      eligible.map(async (m) => {
        if (!m.fk_luc_procedure_id) return;
        const steps = procedureMap[m.fk_luc_procedure_id];
        if (!steps) return;

        const tasksDef = (steps as any).tasks;
        let checklistCodes: string[] = [];
        let communicationCodes: string[] = [];
        let assignmentCodes: string[] = [];

        if (Array.isArray(tasksDef)) {
          checklistCodes = tasksDef.flatMap((t: any) => (t.checklist ?? []).map((c: any) => c.checklist_code).filter(Boolean));
          communicationCodes = tasksDef.flatMap((t: any) => (t.communication ?? []).map((c: any) => c.communication_code).filter(Boolean));
          assignmentCodes = tasksDef.flatMap((t: any) => (t.assignment ?? []).map((a: any) => a.assignment_code).filter(Boolean));
        } else if (tasksDef && typeof tasksDef === 'object') {
          checklistCodes = ((tasksDef as any).checklist ?? []).map((c: any) => c.checklist_code).filter(Boolean);
          communicationCodes = ((tasksDef as any).communication ?? []).map((c: any) => c.communication_code).filter(Boolean);
          assignmentCodes = ((tasksDef as any).assignment ?? []).map((a: any) => a.assignment_code).filter(Boolean);
        }

        const existing: Record<string, Record<string, string>> = (m.luc_procedure_progress as any) ?? {
          checklist: {},
          communication: {},
          assignment: {},
        };
        const progress: Record<string, Record<string, string>> = {
          ...existing,  
          checklist: { ...existing.checklist },
          communication: { ...existing.communication },
          assignment: { ...existing.assignment },
        };

        for (const code of checklistCodes) progress.checklist[code] = 'Y';
        for (const code of communicationCodes) progress.communication[code] = 'Y';
        for (const code of assignmentCodes) progress.assignment[code] = 'Y';

        await prisma.pilot_mission.update({
          where: { pilot_mission_id: m.pilot_mission_id },
          data: { luc_procedure_progress: progress as any, luc_completed_at: now, updated_at: now },
        });
      })
    );
  }

  return { processed: ids, skipped };
}

export async function getPilotOptions(ownerId: number) {
  return prisma.public_users.findMany({
    where: { fk_owner_id: ownerId, user_role: 'PIC', user_active: 'Y' },
    orderBy: { first_name: 'asc' },
    select: { user_id: true, first_name: true, last_name: true, department: true },
  });
}

export async function getToolOptions(ownerId: number) {
  const allTools = await prisma.tool.findMany({
    where: { fk_owner_id: ownerId, tool_active: 'Y' },
    orderBy: { tool_name: 'asc' },
    select: { tool_id: true, tool_name: true, tool_code: true, tool_metadata: true },
  });
  // The warehouse is a stock placeholder, not a drone; soft-deleted systems are hidden too.
  const data = allTools.filter((t) => {
    const meta = t.tool_metadata as { is_warehouse?: boolean; deleted?: boolean } | null;
    return meta?.is_warehouse !== true && meta?.deleted !== true;
  });

  if (data.length === 0) return data;

  const toolIds = data.map((t) => t.tool_id);

  const [openTickets, droneComponents, maintComps, expiredComps] = await Promise.all([
    prisma.maintenance_ticket.findMany({
      where:  { fk_tool_id: { in: toolIds }, ticket_status: { not: 'CLOSED' } },
      select: { fk_tool_id: true },
    }),
    prisma.tool_component.findMany({
      where:  { fk_tool_id: { in: toolIds }, component_type: 'DRONE', component_active: 'Y' },
      select: { fk_tool_id: true, component_name: true, component_code: true, serial_number: true, component_metadata: true },
    }),
    prisma.tool_component.findMany({
      where:  { fk_tool_id: { in: toolIds }, component_active: 'Y' },
      select: {
        fk_tool_id:                  true,
        maintenance_cycle_day:       true,
        maintenance_cycle_hour:      true,
        maintenance_cycle_flight:    true,
        current_maintenance_days:    true,
        current_maintenance_hours:   true,
        current_maintenance_flights: true,
      },
    }),
    prisma.tool_component.findMany({
      where:  { fk_tool_id: { in: toolIds }, component_active: 'Y', expiration_date: { lte: new Date(), not: null } },
      select: { fk_tool_id: true },
    }),
  ]);

  const inMaintenanceSet = new Set<number>(
    openTickets.filter((t) => t.fk_tool_id != null).map((t) => t.fk_tool_id as number)
  );
  const hasDroneSet = new Set<number>(
    droneComponents.filter((c) => c.fk_tool_id != null).map((c) => c.fk_tool_id as number)
  );
  const droneSerialMap = new Map<number, string | null>();
  const droneComponentMap = new Map<number, { component_name: string; component_code: string | null; serial_number: string }[]>();
  droneComponents.forEach((c) => {
    if (c.fk_tool_id == null) return;
    if (!droneSerialMap.has(c.fk_tool_id)) {
      droneSerialMap.set(c.fk_tool_id, c.serial_number?.trim() || null);
    }
    const serial = c.serial_number?.trim();
    if (!serial) return;
    const isPrimary = (c.component_metadata as any)?.is_primary === true;
    const entry = { component_name: c.component_name, component_code: c.component_code ?? null, serial_number: serial };
    const existing = droneComponentMap.get(c.fk_tool_id);
    if (existing) {
      if (isPrimary) existing.unshift(entry);
      else existing.push(entry);
    } else {
      droneComponentMap.set(c.fk_tool_id, [entry]);
    }
  });
  const nonOperationalSet = new Set<number>(
    expiredComps.filter((c) => c.fk_tool_id != null).map((c) => c.fk_tool_id as number)
  );
  const maintenanceDueSet = new Set<number>();

  maintComps.forEach((c) => {
    if (c.fk_tool_id == null || inMaintenanceSet.has(c.fk_tool_id)) return;
    const dayDue    = Number(c.maintenance_cycle_day)    > 0 && Number(c.current_maintenance_days)    >= Number(c.maintenance_cycle_day);
    const hourDue   = Number(c.maintenance_cycle_hour)   > 0 && Number(c.current_maintenance_hours)   >= Number(c.maintenance_cycle_hour);
    const flightDue = Number(c.maintenance_cycle_flight) > 0 && Number(c.current_maintenance_flights) >= Number(c.maintenance_cycle_flight);
    if (dayDue || hourDue || flightDue) maintenanceDueSet.add(c.fk_tool_id);
  });

  return data.map((t) => ({
    ...t,
    in_maintenance:     inMaintenanceSet.has(t.tool_id),
    has_drone_component: hasDroneSet.has(t.tool_id),
    maintenance_due: maintenanceDueSet.has(t.tool_id),
    is_non_operational: nonOperationalSet.has(t.tool_id),
    is_dismissed: (t.tool_metadata as any)?.status === 'DISMISSED',
    drone_serial_number: droneSerialMap.get(t.tool_id) ?? null,
    drone_components: droneComponentMap.get(t.tool_id) ?? [],
  }));
}

export async function getMissionTypeOptions(ownerId: number) {
  return prisma.pilot_mission_type.findMany({
    where: { fk_owner_id: ownerId, is_active: true },
    orderBy: { type_name: 'asc' },
    select: { mission_type_id: true, type_name: true },
  });
}

export async function getMissionCategoryOptions(ownerId: number) {
  return prisma.pilot_mission_category.findMany({
    where: { fk_owner_id: ownerId, is_active: true },
    orderBy: { category_name: 'asc' },
    select: { category_id: true, category_name: true },
  });
}

export async function getMissionGroupLabelOptions(ownerId: number) {
  const rows = await prisma.pilot_mission.findMany({
    where: { fk_owner_id: ownerId, mission_group_label: { not: null } },
    select: { mission_group_label: true },
    distinct: ['mission_group_label'],
  });

  return rows
    .map((r) => r.mission_group_label)
    .filter((label): label is string => !!label && label.trim().length > 0)
    .sort((a, b) => a.localeCompare(b));
}

export async function getClientOptions(ownerId: number) {
  const rows = await prisma.client.findMany({
    where: { fk_owner_id: ownerId },
    orderBy: { client_name: 'asc' },
    select: { client_id: true, client_name: true, client_active: true, ...clientLoginActivation },
  });
  return rows.map(({ users, ...c }) => ({ ...c, not_activated: isClientNotActivated({ users }) }));
}

export async function getPlanningOptions(ownerId: number) {
  const data = await prisma.planning.findMany({
    where: { fk_owner_id: ownerId },
    orderBy: [{ planning_active: 'desc' }, { planning_name: 'asc' }],
    select: {
      planning_id: true,
      planning_name: true,
      fk_client_id: true,
      planning_active: true,
      client: { select: { client_name: true } },
    },
  });

  return data.map((p) => ({
    planning_id: p.planning_id,
    planning_name: p.planning_name ?? '',
    fk_client_id: p.fk_client_id,
    planning_active: ((p.planning_active ?? 'Y') as string).trim() as 'Y' | 'N',
    client_name: p.client?.client_name ?? '',
  }));
}

export async function getLucProcedureOptions(ownerId: number) {
  return prisma.luc_procedure.findMany({
    where: { fk_owner_id: ownerId, procedure_status: 'MISSION', procedure_active: 'Y' },
    orderBy: { procedure_name: 'asc' },
    select: { procedure_id: true, procedure_name: true, procedure_code: true, procedure_steps: true },
  });
}
