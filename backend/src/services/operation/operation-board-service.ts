import { Mission, MissionBoardData, MissionStatusCode, UpdateMissionStatusPayload } from '@/config/types/operation';
import { prisma } from '@/lib/prisma';
import { hasZones, readOperationZones } from '@/lib/operation-zones';
import { addDaysIso, todayInZone, zonedMidnight } from '@/lib/slot-booking-utils';
import { autoAbortStaleMissions } from './auto-abort-service';
import { getToolMaintenanceStatusBatch } from './tool-maintenance-status';
import { getAdminDecidedMissionIds } from './mission-approval-service';
import { assertMissionEditable, assertDFlightAuthorized, assertDFlightNotStopped, assertOpmApproved } from './mission-lock';
import { sendMissionStartedModuleEmail, sendMissionCompletedModuleEmail } from '../settings/module-email-notification-service';
import { parseAutoApproval } from '@/lib/opm-auto-approval';

// Local timezone conversion function
function dateConversionUtcToLocal(utcDate: string | Date, timezone: string = 'UTC'): string {
  try {
    const date = new Date(utcDate);
    
    return date.toLocaleString('en-GB', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
  } catch (error) {
    console.error('Error converting date:', error);
    return new Date(utcDate).toISOString();
  }
}

const BOARD_STATUS_ID_TO_CODE: Record<number, MissionStatusCode> = {
  1: '00',
  2: '05',
  3: '10',
};

const STATUS_NAME_TO_CODE: Record<string, MissionStatusCode> = {
  PLANNED: '00',
  IN_PROGRESS: '05',
  COMPLETED: '10',
  CANCELLED: '99',
  ABORTED: '99',
};

// pilot_mission_status is customizable per owner with globally auto-incrementing
// IDs, so status_id 2/3 don't reliably mean "in progress"/"completed" outside the
// owner these were originally seeded for. Resolve the real status_id by matching
// the owner's own status_code first, falling back to the old hardcoded IDs only
// when that owner has no matching status defined (keeps prior behavior for them).
const IN_PROGRESS_STATUS_CODE_ALIASES = ['IN_PROGRESS', 'IN_FLIGHT', 'IN ESECUZIONE'];
export const COMPLETED_STATUS_CODE_ALIASES =['COMPLETED', 'COMPLETATA'];

export async function resolveOwnerStatusId(
  ownerId: number,
  codeAliases: string[],
  fallbackId: number
): Promise<number> {
  const match = await prisma.pilot_mission_status.findFirst({
    where: {
      fk_owner_id: ownerId,
      is_active: true,
      status_code: { in: codeAliases, mode: 'insensitive' },
    },
    select: { status_id: true },
  });
  return match?.status_id ?? fallbackId;
}

const MISSION_INCLUDE = {
  users: { select: { first_name: true, last_name: true } },
  tool: { select: { tool_code: true, tool_name: true, tool_id: true, tool_metadata: true } },
  pilot_mission_status: { select: { status_code: true, status_name: true, status_order: true } },
  pilot_mission_type: { select: { type_name: true, type_code: true } },
  pilot_mission_category: { select: { category_name: true } },
  client: { select: { client_name: true, client_id: true } },
  planning_logbook: {
    select: {
      mission_planning_id: true,
      mission_planning_code: true,
      mission_planning_desc: true,
      mission_planning_limit_json: true,
    },
  },
  planning: {
    select: {
      fk_owner_id: true,
      fk_client_id: true,
      client: { select: { client_name: true, client_id: true } },
      planning_logbook: {
        select: {
          mission_planning_id: true,
          mission_planning_code: true,
          mission_planning_desc: true,
          mission_planning_limit_json: true,
        },
        take: 1,
      },
    },
  },
} as const;

async function getLastClosedTicketPerTool(
  toolIds: number[]
): Promise<Record<number, Mission['last_closed_ticket']>> {
  const data = await prisma.maintenance_ticket.findMany({
    where: {
      fk_tool_id: { in: toolIds },
      ticket_status: 'CLOSED',
      closed_at: { not: null },
    },
    orderBy: { closed_at: 'desc' },
    select: {
      ticket_id: true,
      fk_tool_id: true,
      closed_at: true,
      // The closing note lives in the CLOSED event; resolution_notes keeps the original issue description
      maintenance_ticket_event: {
        where: { event_type: 'CLOSED' },
        orderBy: { created_at: 'desc' },
        take: 1,
        select: { event_description: true },
      },
    },
  });

  const map: Record<number, Mission['last_closed_ticket']> = {};
  for (const row of data) {
    const toolId = row.fk_tool_id!;
    if (!map[toolId]) {
      map[toolId] = {
        ticket_id: row.ticket_id,
        closed_at: row.closed_at?.toISOString() ?? '',
        note: row.maintenance_ticket_event[0]?.event_description ?? null,
      };
    }
  }
  return map;
}

/**
 * "Today" on the board is the viewer's own calendar day in `timeZone` (their profile zone), not the UTC day, so a
 * mission planned at 03:00 in India shows on that day and not on the previous one. Defaults to UTC.
 */
export async function getMissionBoard(
  ownerId: number,
  userId: number,
  userProfileCode: string,
  timeZone: string = 'UTC',
  now: Date = new Date(),
): Promise<MissionBoardData> {
  await autoAbortStaleMissions(ownerId, now);

  const pilotFilter = userProfileCode === 'PIC' ? userId : null;
  const today = todayInZone(timeZone, now);
  const todayStart = new Date(zonedMidnight(today, timeZone));
  const todayEnd = new Date(zonedMidnight(addDaysIso(today, 1), timeZone) - 1);

  // When the owner has D-Flight enabled, a mission only belongs on the
  // "Scheduled" column once D-Flight has accepted its flight authorization —
  // otherwise nobody preps for a flight that isn't cleared yet. Missions
  // that haven't been accepted (including ones that never went through
  // D-Flight at all) are held off the board until they are. Owners without
  // D-Flight enabled are unaffected.
  const owner = await prisma.owner.findUnique({
    where: { owner_id: ownerId },
    select: { d_flight_enabled: true },
  });
  const dflightGateActive = !!owner?.d_flight_enabled;

  // updateMissionStatus writes the owner-specific status_id (not always 2/3), so the
  // board must query by those same resolved ids or moved missions vanish from it.
  const [inProgressStatusId, completedStatusId] = await Promise.all([
    resolveOwnerStatusId(ownerId, IN_PROGRESS_STATUS_CODE_ALIASES, 2),
    resolveOwnerStatusId(ownerId, COMPLETED_STATUS_CODE_ALIASES, 3),
  ]);
  const inProgressIds = [...new Set([2, inProgressStatusId])];
  const completedIds = [...new Set([3, completedStatusId])];

  const [scheduledData, inProgressData, doneData] = await Promise.all([
    prisma.pilot_mission.findMany({
      where: {
        fk_owner_id: ownerId,
        fk_mission_status_id: 1,
        mission_metadata: {
          not: {
            is_imported: true
          }
        },
        ...(pilotFilter && { fk_pilot_user_id: pilotFilter }),
        AND: [
          {
            OR: [
              { scheduled_start: null },
              { scheduled_start: { gte: todayStart, lte: todayEnd } },
            ],
          },
          // Skipped missions bypass the D-Flight gate.
          ...(dflightGateActive ? [{ OR: [{ dflight_skip_authorization: true }, { dflight_flight_authorisation_status: 'ACCEPTED' }] }] : []),
          // Pilot-created missions only appear once an OPM approved them.
          { OR: [{ opm_approval_status: null }, { opm_approval_status: 'APPROVED' }] },
        ],
      },
      orderBy: { scheduled_start: { sort: 'desc', nulls: 'first' } },
      take: 100,
      include: MISSION_INCLUDE,
    }),
    prisma.pilot_mission.findMany({
      where: {
        fk_owner_id: ownerId,
        fk_mission_status_id: { in: inProgressIds },
        mission_metadata: {
          not: {
            is_imported: true
          }
        },
        ...(pilotFilter && { fk_pilot_user_id: pilotFilter }),
      },
      orderBy: { actual_start: { sort: 'desc', nulls: 'first' } },
      take: 100,
      include: MISSION_INCLUDE,
    }),
    prisma.pilot_mission.findMany({
      where: {
        fk_owner_id: ownerId,
        fk_mission_status_id: { in: completedIds },
        status_name: { not: 'IN_PROGRESS' },
        mission_metadata: {
          not: {
            is_imported: true
          }
        },
        actual_end: { gte: todayStart, lte: todayEnd },
        ...(pilotFilter
          ? { fk_pilot_user_id: pilotFilter }
          : { fk_pilot_user_id: { gt: 0 } }),
      },
      orderBy: { actual_end: 'desc' },
      take: 100,
      include: MISSION_INCLUDE,
    }),
  ]);

  const scheduled = scheduledData.map(transformMissionRow).filter((m): m is Mission => m !== null);
  const in_progress = inProgressData.map(transformMissionRow).filter((m): m is Mission => m !== null);
  const done = doneData.map(transformMissionRow).filter((m): m is Mission => m !== null);

  const adminDecided = await getAdminDecidedMissionIds(
    [...scheduledData, ...inProgressData, ...doneData].map((r) => ({
      pilot_mission_id: r.pilot_mission_id,
      opm_approval_decided_by_user_id: r.opm_approval_decided_by_user_id,
    })),
  );
  for (const m of [...scheduled, ...in_progress, ...done]) {
    m.opm_approval_decided_by_admin = adminDecided.has(m.mission_id);
  }

  const allMissions = [...scheduled, ...in_progress, ...done];
  const uniqueToolIds = [...new Set(allMissions.map(m => m.fk_vehicle_id).filter(Boolean))];

  let statusMap: Record<number, string> = {};
  try {
    statusMap = await getToolMaintenanceStatusBatch(uniqueToolIds);
  } catch {
    // leave statusMap empty; missing entries fall back to 'OK' below
  }

  for (const m of allMissions) {
    m.maintenance_status = (statusMap[m.fk_vehicle_id] as Mission['maintenance_status']) ?? 'OK';
  }

  const scheduledToolIds = [...new Set(scheduled.map(m => m.fk_vehicle_id).filter(Boolean))];
  if (scheduledToolIds.length > 0) {
    const lastClosedMap = await getLastClosedTicketPerTool(scheduledToolIds);
    for (const m of scheduled) {
      m.last_closed_ticket = lastClosedMap[m.fk_vehicle_id] ?? null;
    }
  }

  return { scheduled, in_progress, done };
}

type MissionRow = Awaited<ReturnType<typeof prisma.pilot_mission.findFirst>> & {
  users?: { first_name: string | null; last_name: string | null } | null;
  tool?: { tool_code: string | null; tool_name: string | null; tool_id: number; tool_metadata?: unknown } | null;
  pilot_mission_status?: { status_code: string; status_name: string; status_order: number | null } | null;
  pilot_mission_type?: { type_name: string; type_code: string } | null;
  pilot_mission_category?: { category_name: string } | null;
  client?: { client_name: string; client_id: number } | null;
  planning_logbook?: {
    mission_planning_id: number;
    mission_planning_code: string | null;
    mission_planning_desc: string | null;
    mission_planning_limit_json: any;
  } | null;
  planning?: {
    fk_owner_id: number;
    fk_client_id: number | null;
    client?: { client_name: string; client_id: number } | null;
    planning_logbook?: Array<{
      mission_planning_id: number;
      mission_planning_code: string | null;
      mission_planning_desc: string | null;
      mission_planning_limit_json: any;
    }>;
  } | null;
};

function transformMissionRow(row: MissionRow | null): Mission | null {
  if (!row) return null;
  try {
    const user = row.users;
    const tool = row.tool;
    const status = row.pilot_mission_status;
    const missionType = row.pilot_mission_type;
    const category = row.pilot_mission_category;
    const planning = row.planning;
    const client = row.client ?? planning?.client;
    const logbook = row.planning_logbook ?? planning?.planning_logbook?.[0];

    const scheduledStart = row.scheduled_start?.toISOString() ?? null;
    const actualStart = row.actual_start?.toISOString() ?? null;
    const actualEnd = row.actual_end?.toISOString() ?? null;

    const startSource = scheduledStart ?? actualStart;
    const startDt = startSource ? new Date(startSource) : null;
    const endDt = actualEnd ? new Date(actualEnd) : null;

    const fkMissionStatusId = row.fk_mission_status_id ?? 0;
    const codeFromName = STATUS_NAME_TO_CODE[(row.status_name ?? '').toUpperCase()];
    const codeFromBoardColumn = BOARD_STATUS_ID_TO_CODE[fkMissionStatusId];
    const codeFromJoin = status?.status_code as MissionStatusCode | undefined;
    const mission_status_code: MissionStatusCode = codeFromName ?? codeFromBoardColumn ?? codeFromJoin ?? '00';

    return {
      mission_id: row.pilot_mission_id,
      mission_code: row.mission_code ?? null,
      mission_name: row.mission_name ?? null,
      op_type: (row.mission_metadata as any)?.op_type ?? null,
      planned_at: scheduledStart,
      official_start: actualStart,
      official_end: actualEnd,
      fk_owner_id: planning?.fk_owner_id ?? 0,
      fk_vehicle_id: tool?.tool_id ?? 0,
      fk_pic_id: row.fk_pilot_user_id ?? 0,
      fk_status_id: fkMissionStatusId,
      fk_mission_type_id: row.fk_mission_type_id ?? 0,
      fk_mission_category_id: row.fk_mission_category_id ?? 0,
      fk_result_id: 0,
      fk_client_id: client?.client_id ?? 0,
      fk_mission_planning_id: logbook?.mission_planning_id ?? 0,
      mission_status_code,
      mission_status_desc: status?.status_name ?? '',
      mission_type_desc: missionType?.type_name ?? '',
      mission_category_desc: category?.category_name ?? '',
      mission_result_desc: '',
      mission_planning_code: logbook?.mission_planning_code ?? '',
      mission_planning_desc: logbook?.mission_planning_desc ?? '',
      mission_planning_limit_json: logbook?.mission_planning_limit_json
        ? JSON.stringify(logbook.mission_planning_limit_json)
        : '{}',
      pic_fullname: user ? `${user.first_name} ${user.last_name}` : 'Unassigned',
      client_name: client?.client_name ?? '',
      vehicle_code: tool?.tool_code ?? '',
      vehicle_desc: tool?.tool_name ?? '',
      has_operation_zones: tool ? hasZones(readOperationZones(tool.tool_metadata)) : false,
      date_start: startDt ? startDt.toLocaleDateString('en-GB') : '',
      time_start: startDt ? startDt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '',
      date_end: endDt ? endDt.toLocaleDateString('en-GB') : null,
      time_end: endDt ? endDt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : null,
      flown_time: row.flight_duration ?? null,
      flown_meter: row.distance_flown ? Number(row.distance_flown) : null,
      mission_notes: row.notes ?? null,
      mission_group_label: row.mission_group_label ?? null,
      recurring_group_id: row.recurring_group_id ?? null,
      mission_waypoint: null,
      incident_flag: 0,
      rth_unplanned: 0,
      link_loss: 0,
      deviation_flag: 0,
      fk_luc_procedure_id: row.fk_luc_procedure_id ?? null,
      luc_procedure_progress: (row.luc_procedure_progress as Mission['luc_procedure_progress']) ?? null,
      luc_completed_at: row.luc_completed_at?.toISOString() ?? null,
      dflight_mission_id: row.dflight_mission_id ?? null,
      dflight_mission_status: row.dflight_mission_status ?? null,
      dflight_flight_authorisation_status: row.dflight_flight_authorisation_status ?? null,
      dflight_flight_clearance_status: row.dflight_flight_clearance_status ?? null,
      opm_approval_status: (row.opm_approval_status as Mission['opm_approval_status']) ?? null,
      opm_approval_decided_at: row.opm_approval_decided_at?.toISOString() ?? null,
      opm_approval_auto: row.opm_approval_status === 'APPROVED' && !!parseAutoApproval(row.opm_approval_note),
    };
  } catch {
    return null;
  }
}


export async function updateMissionStatus(
  payload: UpdateMissionStatusPayload
): Promise<{ code: number; message: string; check_daily_declaration?: string }> {
  const current = await prisma.pilot_mission.findUnique({
    where: { pilot_mission_id: payload.mission_id },
    select: {
      status_name: true,
      dflight_mission_id: true,
      dflight_skip_authorization: true,
      dflight_flight_authorisation_status: true,
      dflight_mission_status: true,
      dflight_flight_clearance_status: true,
      opm_approval_status: true,
    },
  });
  assertMissionEditable(current?.status_name);
  assertOpmApproved(current?.opm_approval_status);

  let updateFields: Record<string, unknown>;

  if (payload.workflow_mission_status === '_START') {
    assertDFlightAuthorized(
      current?.dflight_skip_authorization ? null : current?.dflight_mission_id,
      current?.dflight_flight_authorisation_status,
      current?.dflight_mission_status,
      current?.dflight_flight_clearance_status,
    );
    const statusId = await resolveOwnerStatusId(payload.owner_id, IN_PROGRESS_STATUS_CODE_ALIASES, 2);
    updateFields = { fk_mission_status_id: statusId, status_name: 'IN_PROGRESS', actual_start: new Date() };
  } else if (payload.workflow_mission_status === '_END') {
    assertDFlightNotStopped(
      current?.dflight_skip_authorization ? null : current?.dflight_mission_id,
      current?.dflight_flight_authorisation_status,
      current?.dflight_mission_status,
      current?.dflight_flight_clearance_status,
    );
    const statusId = await resolveOwnerStatusId(payload.owner_id, COMPLETED_STATUS_CODE_ALIASES, 3);
    updateFields = { fk_mission_status_id: statusId, status_name: 'COMPLETED', actual_end: new Date() };
  } else {
    assertDFlightNotStopped(
      current?.dflight_skip_authorization ? null : current?.dflight_mission_id,
      current?.dflight_flight_authorisation_status,
      current?.dflight_mission_status,
      current?.dflight_flight_clearance_status,
    );
    const statusId = await resolveOwnerStatusId(payload.owner_id, IN_PROGRESS_STATUS_CODE_ALIASES, 2);
    updateFields = { fk_mission_status_id: statusId, status_name: 'IN_PROGRESS', actual_end: null };
  }

  await prisma.pilot_mission.update({
    where: { pilot_mission_id: payload.mission_id },
    data: updateFields,
  });

  (async () => {
    const mission = await prisma.pilot_mission.findUnique({
      where: { pilot_mission_id: payload.mission_id },
      select: {
        mission_code: true,
        fk_mission_type_id: true,
        fk_owner_id: true,
        actual_start: true,
        actual_end: true,
        notes: true,
        mission_name: true,
      },
    });

    if (!mission) return;

    const missionType = mission.fk_mission_type_id
      ? await prisma.pilot_mission_type.findUnique({
          where: { mission_type_id: mission.fk_mission_type_id },
          select: { type_name: true },
        })
      : null;

    const user = payload.pilot_id
      ? await prisma.public_users.findUnique({
          where: { user_id: payload.pilot_id },
          select: { first_name: true, last_name: true, user_timezone: true },
        })
      : null;

    const userName = user
      ? `${user.first_name} ${user.last_name}`.trim()
      : 'System';

    const userTimezone = user?.user_timezone || 'UTC';

    if (payload.workflow_mission_status === '_START') {
      const startTime = mission.actual_start
        ? dateConversionUtcToLocal(mission.actual_start, userTimezone)
        : dateConversionUtcToLocal(new Date(), userTimezone);

      await sendMissionStartedModuleEmail(mission.fk_owner_id, {
        missionCode: mission.mission_code || '',
        missionType: missionType?.type_name || 'Unknown',
        startedBy: userName,
        startTime,
        pilot: userName,
      });
    } else if (payload.workflow_mission_status === '_END') {
      // Calculate duration if both start and end times are available
      let duration: string | undefined;
      if (mission.actual_start && mission.actual_end) {
        const start = new Date(mission.actual_start);
        const end = new Date(mission.actual_end);
        const diffMs = end.getTime() - start.getTime();
        const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
        const diffMins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
        duration = `${diffHours}h ${diffMins}m`;
      }

      const completionTime = mission.actual_end
        ? dateConversionUtcToLocal(mission.actual_end, userTimezone)
        : dateConversionUtcToLocal(new Date(), userTimezone);

      await sendMissionCompletedModuleEmail(mission.fk_owner_id, {
        missionCode: mission.mission_code || '',
        missionType: missionType?.type_name || 'Unknown',
        completedBy: userName,
        completionTime,
        duration,
        notes: mission.notes || undefined,
      });
    }
  })().catch((emailError) => {
    console.error('Failed to send mission status email:', emailError);
    // Don't fail the status update if email fails
  });

  return { code: 1, message: 'Mission status updated successfully' };
}


export async function getMissionDetail(missionId: number) {
  const data = await prisma.pilot_mission.findUnique({
    where: { pilot_mission_id: missionId },
    include: {
      users: { select: { first_name: true, last_name: true, email: true } },
      tool: { select: { tool_code: true, tool_name: true } },
      pilot_mission_status: { select: { status_code: true, status_name: true } },
      pilot_mission_type: { select: { type_name: true } },
      pilot_mission_category: { select: { category_name: true } },
    },
  });

  if (!data) throw new Error('Mission not found');
  return data;
}
