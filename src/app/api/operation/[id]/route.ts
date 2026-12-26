import { logEvent } from '@/backend/services/auditLog/audit-log';
import { notifyDccAcceptance } from '@/backend/services/mission/dcc-callback-service';
import { notifyClientMissionStatus, type MissionStatusName } from '@/backend/services/mission/dcc-client-status-service';
import { syncFlightRequestsForMission } from '@/backend/services/mission/flight-request-mission-service';
import { notifyPilotAssignment } from '@/backend/services/notification/notification-service';
import {
  sendCalendarEventUpdatedModuleEmail,
  sendMissionCompletedModuleEmail,
  sendMissionStartedModuleEmail,
} from '@/backend/services/settings/module-email-notification-service';
import { deleteOperation, getOperation, MissionLinkError, updateOperation } from '@/backend/services/operation/operation-service';
import { prisma } from '@/lib/prisma';
import { revertMissionMaintenance } from '@/backend/services/operation/maintenance-cycle-service';
import { DFLIGHT_CIRCLE_MAX_RADIUS_M, UpdateOperationSchema } from '@/config/types/operation';
import { apiError, dbError, internalError, notFound, zodError } from '@/lib/api-error';
import { requireFeatureAccess, requirePermission } from '@/lib/auth/api-auth';
import { canChangePilot, canModifyMission } from '@/lib/auth/pilot-assignment';
import { logPilotRuleRejected } from '@/backend/services/operation/pilot-rule-audit';
import { getUserName } from '@/backend/services/shared/entity-names';
import { getUserSession } from '@/lib/auth/server-session';
import { E } from '@/lib/error-codes';
import type { DccCallbackResult } from '@/types/dcc-callback';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

const flexibleDatetime = z.string().refine(
  (val) => !isNaN(Date.parse(val)),
  { message: 'Invalid datetime string' }
);

const updateOperationSchema = z.object({
  mission_code: z.string().max(50).min(1).optional(),
  mission_name: z.string().max(255).optional(),
  mission_description: z.string().nullable().optional(),
  scheduled_start: flexibleDatetime.nullable().optional(),
  actual_start: flexibleDatetime.nullable().optional(),
  actual_end: flexibleDatetime.nullable().optional(),
  flight_duration: z.number().int().nonnegative().nullable().optional(),
  location: z.string().nullable().optional(),
  location_latitude: z.number().min(-90).max(90).nullable().optional(),
  location_longitude: z.number().min(-180).max(180).nullable().optional(),
  location_pseudo_name: z.string().max(255).nullable().optional(),
  notes: z.string().nullable().optional(),
  abort_reason: z.string().max(1000).nullable().optional(),
  fk_pilot_user_id: z.number().int().positive().optional(),
  fk_tool_id: z.number().int().positive().nullable().optional(),
  fk_client_id: z.number().int().positive().nullable().optional(),
  fk_planning_id: z.number().int().positive().nullable().optional(),
  fk_mission_planning_id: z.number().int().positive().nullable().optional(),
  fk_mission_status_id: z.number().int().positive().optional(),
  fk_mission_type_id: z.number().int().positive().nullable().optional(),
  fk_mission_category_id: z.number().int().positive().nullable().optional(),
  status_name: z.enum(['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'ABORTED']).optional(),
  distance_flown: z.number().nonnegative().nullable().optional(),
  max_altitude: z.number().nonnegative().nullable().optional(),
  fk_erp_group_id: z.number().int().positive().nullable().optional(),
  flight_mode: z.enum(['RC', 'DOCK']).nullable().optional(),
  op_type: z.enum(['OPEN', 'PDRA', 'STS-01', 'STS-02', 'NO-STD']).nullable().optional(),
  mission_group_label: z.string().nullable().optional(),
  uspace_id: z.string().nullable().optional(),
  dflight_skip_authorization: z.boolean().optional(),
  visual_observer_ids: z.array(z.number().int().positive()).optional(),
  dflight_trajectory_data: z.object({
    type: z.literal('circle'),
    center: z.object({ lat: z.number(), lng: z.number() }),
    radius_m: z.number(),
  }).nullable().optional(),
});

interface Params {
  params: Promise<{ id: string }>;
}

export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const { error } = await requirePermission('view_operations');
    if (error) return error;

    const id = parseInt((await params).id, 10);
    if (isNaN(id)) return zodError(E.VL002, { flatten: () => ({ fieldErrors: {} }) });

    const operation = await getOperation(id);
    if (!operation) return notFound(E.NF004);

    return NextResponse.json(operation);
  } catch (err) {
    return internalError(E.SV001, err);
  }
}

export async function PUT(req: NextRequest, { params }: Params) {
  try {
    const { session, error } = await requirePermission('view_operations');
    if (error) return error;

    const { error: featureError } = await requireFeatureAccess('operation_mission_table', 'edit');
    if (featureError) return featureError;

    const id = parseInt((await params).id, 10);
    if (isNaN(id)) return apiError(E.VL002, 400);

    const body = await req.json();
    const parsed = updateOperationSchema.safeParse(body);
    if (!parsed.success) return zodError(E.VL011, parsed.error);

    const validated = parsed.data as UpdateOperationSchema;

    if (['OPEN', 'STS-01', 'STS-02', 'NO-STD'].includes(validated.op_type ?? '') && validated.dflight_trajectory_data
      && validated.dflight_trajectory_data.radius_m > DFLIGHT_CIRCLE_MAX_RADIUS_M) {
      return NextResponse.json(
        { error: `dflight_trajectory_data.radius_m exceeds the ${DFLIGHT_CIRCLE_MAX_RADIUS_M}m limit for this mission type` },
        { status: 400 },
      );
    }

    // Companies without D-Flight always skip, so the flag can't be cleared for them.
    if (validated.dflight_skip_authorization === false) {
      const owner = await prisma.owner.findUnique({
        where: { owner_id: session!.user.ownerId },
        select: { d_flight_enabled: true },
      });
      if (!owner?.d_flight_enabled) validated.dflight_skip_authorization = true;
    }

    const user = session!.user;
    const currentSession = session || await getUserSession();
    const before = await prisma.pilot_mission.findFirst({
      where: { pilot_mission_id: id, fk_owner_id: user.ownerId },
      select: {
        mission_name: true, mission_code: true, scheduled_start: true, location: true, status_name: true,
        fk_pilot_user_id: true, mission_metadata: true,
      },
    });
    if (!before) return notFound(E.NF004);
    const missionLabel = `'${before.mission_code}'${before.mission_name ? ` — ${before.mission_name}` : ''}`;

    // A PIC (managers included) may only change their own missions or pilot-less ones;
    // missions where they are only a visual observer are read-only.
    if (!canModifyMission(user, before.fk_pilot_user_id)) {
      logPilotRuleRejected(user, {
        code: 'PX009',
        entityId: id,
        description: `Refused edit of operation ${missionLabel}: it is flown by another pilot`,
      });
      return apiError(E.PX009, 403);
    }

    // A PIC may not set another pilot; sending the unchanged pilot, or themselves on a pilot-less mission, is fine.
    if (validated.fk_pilot_user_id !== undefined
      && !canChangePilot(user, validated.fk_pilot_user_id, before.fk_pilot_user_id)) {
      const target = await getUserName(validated.fk_pilot_user_id);
      logPilotRuleRejected(user, {
        code: 'PX007',
        entityId: id,
        description: `Refused setting pilot of operation ${missionLabel} to ${target ?? `user #${validated.fk_pilot_user_id}`}`,
        metadata: { requestedPilotId: validated.fk_pilot_user_id, currentPilotId: before.fk_pilot_user_id },
      });
      return apiError(E.PX007, 403);
    }

    const updated = await updateOperation(id, validated, currentSession?.user.userId);

    // Audit what changed in who flies / observes the mission, not only that it was saved.
    const pilotChanged = validated.fk_pilot_user_id !== undefined
      && validated.fk_pilot_user_id !== before.fk_pilot_user_id;
    const details: string[] = [];
    if (pilotChanged) {
      const [fromName, toName] = await Promise.all([
        before.fk_pilot_user_id ? getUserName(before.fk_pilot_user_id) : Promise.resolve(null),
        getUserName(validated.fk_pilot_user_id!),
      ]);
      details.push(`pilot: ${fromName ?? 'none'} → ${toName ?? `#${validated.fk_pilot_user_id}`}`);
    }
    const prevObservers: { user_id: number; name: string }[] = (before.mission_metadata as any)?.visual_observers ?? [];
    const nextObserverIds = parsed.data.visual_observer_ids;
    if (nextObserverIds !== undefined) {
      const prevIds = new Set(prevObservers.map((o) => o.user_id));
      const nextIds = new Set(nextObserverIds);
      const added = nextObserverIds.filter((uid) => !prevIds.has(uid));
      const removed = prevObservers.filter((o) => !nextIds.has(o.user_id));
      if (added.length || removed.length) {
        const addedNames = await Promise.all(added.map(async (uid) => (await getUserName(uid)) ?? `#${uid}`));
        if (addedNames.length) details.push(`observers added: ${addedNames.join(', ')}`);
        if (removed.length) details.push(`observers removed: ${removed.map((o) => o.name).join(', ')}`);
      }
    }

    logEvent({
      eventType: 'UPDATE',
      entityType: 'operation',
      entityId: id,
      description: `Updated operation ${missionLabel}${details.length ? ` (${details.join('; ')})` : ''}`,
      userId: user.userId,
      userName: user.fullname,
      userEmail: user.email,
      userRole: user.role,
      ownerId: user.ownerId,
      ...(details.length && {
        metadata: {
          ...(pilotChanged && { previousPilotId: before.fk_pilot_user_id, newPilotId: validated.fk_pilot_user_id }),
          ...(nextObserverIds !== undefined && {
            previousObserverIds: prevObservers.map((o) => o.user_id),
            newObserverIds: nextObserverIds,
          }),
        },
      }),
    });

    // Non-fatal: notification failure must not roll back a successful save.
    // Only the newly assigned pilot is told; re-saving with the same pilot sends nothing.
    if (pilotChanged && validated.fk_pilot_user_id) {
      notifyPilotAssignment({
        pilotUserId: validated.fk_pilot_user_id,
        missionId:   id,
        missionCode: (updated as any).mission_code ?? `#${id}`,
        fromUserId:  session!.user.userId,
      }).catch((notifyErr) => console.error('[operation/update] pilot notification failed:', notifyErr));
    }

    // Calendar: tell people when what they see on the calendar (name, start, location) changed.
    const after = before && await prisma.pilot_mission.findFirst({
      where: { pilot_mission_id: id, fk_owner_id: session!.user.ownerId },
      select: { mission_name: true, mission_code: true, scheduled_start: true, location: true },
    });
    if (before && after) {
      const changes: string[] = [];
      if ((after.mission_name ?? '') !== (before.mission_name ?? '')) changes.push('name');
      if ((after.scheduled_start?.getTime() ?? null) !== (before.scheduled_start?.getTime() ?? null)) changes.push('start time');
      if ((after.location ?? '') !== (before.location ?? '')) changes.push('location');
      if (changes.length) {
        sendCalendarEventUpdatedModuleEmail(session!.user.ownerId, {
          title: after.mission_name || after.mission_code || `#${id}`,
          missionCode: after.mission_code,
          by: session!.user.fullname,
          changes,
          startDate: after.scheduled_start?.toISOString() ?? null,
          location: after.location,
        }).catch((err) => console.error('[operation/update] calendar notification failed:', err));
      }
    }

    const newStatus = (validated as any).status_name as MissionStatusName | undefined;

    // Started / completed from the edit form (the daily board sends its own).
    if (before && newStatus && newStatus !== before.status_name && (newStatus === 'IN_PROGRESS' || newStatus === 'COMPLETED')) {
      const m = await prisma.pilot_mission.findFirst({
        where: { pilot_mission_id: id, fk_owner_id: session!.user.ownerId },
        select: { mission_code: true, actual_start: true, actual_end: true, notes: true, pilot_mission_type: { select: { type_name: true } } },
      });
      const base = { missionCode: m?.mission_code || `#${id}`, missionType: m?.pilot_mission_type?.type_name || 'Unknown' };
      const send = newStatus === 'IN_PROGRESS'
        ? sendMissionStartedModuleEmail(session!.user.ownerId, {
            ...base, startedBy: session!.user.fullname, startTime: (m?.actual_start ?? new Date()).toISOString(),
          })
        : sendMissionCompletedModuleEmail(session!.user.ownerId, {
            ...base, completedBy: session!.user.fullname, completionTime: (m?.actual_end ?? new Date()).toISOString(),
            notes: m?.notes || undefined,
          });
      send.catch((err) => console.error('[operation/update] mission status notification failed:', err));
    }
    if (newStatus) {
      // Linked flight requests follow the mission status.
      await syncFlightRequestsForMission(id);
      void notifyClientMissionStatus(
        id,
        newStatus,
        newStatus === 'ABORTED' ? (validated as any).abort_reason : null,
      );
    }

    let dcc: DccCallbackResult | undefined;
    const planningId = (updated as any)?.fk_planning_id ?? validated.fk_planning_id;
    if (validated.fk_tool_id && planningId) {
      try {
        dcc = await notifyDccAcceptance(session!.user.ownerId, planningId);
      } catch (dccErr) {
        console.error('[operation/update] DCC callback failed:', dccErr);
      }
    }

    return NextResponse.json({ ...updated, ...(dcc ? { dcc } : {}) });
  } catch (err: any) {
    const msg = err instanceof Error ? err.message : '';
    if (msg === 'OPERATION_NOT_FOUND') return notFound(E.NF004);
    if (err instanceof MissionLinkError) return NextResponse.json({ error: msg }, { status: 400 });
    const pgCode: string | undefined = err?.code;
    if (pgCode === 'MISSION_LOCKED') return apiError(E.BL003, 422);
    if (pgCode === 'DFLIGHT_NOT_AUTHORIZED' || pgCode === 'DFLIGHT_ABORTED' || pgCode === 'OPM_APPROVAL_REQUIRED') return NextResponse.json({ code: 0, error: msg, errorCode: pgCode }, { status: 422 });
    if (pgCode === '23505') return apiError({ code: 'DB005', category: 'Database', message: 'Mission code is already in use by another operation', detail: 'Unique constraint violation on pilot_mission.mission_code during UPDATE.' }, 409);
    if (pgCode === '23503') return dbError(E.DB003, err);
    return internalError(E.SV001, err);
  }
}

export async function DELETE(req: NextRequest, { params }: Params) {
  try {
    const { error: featureError } = await requireFeatureAccess('operation_mission_table', 'delete');
    if (featureError) return featureError;

    const id = parseInt((await params).id, 10);
    if (isNaN(id)) return zodError(E.VL002, { flatten: () => ({ fieldErrors: {} }) });

    const session = await getUserSession();
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    // Only missions of the user's own company can be deleted.
    const opInfo = await prisma.pilot_mission.findFirst({
      where: { pilot_mission_id: id, fk_owner_id: session.user.ownerId },
      select: { mission_code: true, mission_name: true, fk_pilot_user_id: true },
    });
    if (!opInfo) return notFound(E.NF004);
    const missionLabel = `'${opInfo.mission_code}'${opInfo.mission_name ? ` — ${opInfo.mission_name}` : ''}`;

    // A PIC (managers included) may not delete a mission flown by another pilot, e.g. one they only observe.
    if (!canModifyMission(session.user, opInfo.fk_pilot_user_id)) {
      logPilotRuleRejected(session.user, {
        code: 'PX009',
        entityId: id,
        description: `Refused deletion of operation ${missionLabel}: it is flown by another pilot`,
      });
      return apiError(E.PX009, 403);
    }

    const revertMaintenance = req.nextUrl.searchParams.get('revert_maintenance') === '1';
    if (revertMaintenance) {
      await revertMissionMaintenance(id, session.user.ownerId);
    }

    await deleteOperation(id);

    logEvent({
      eventType: 'DELETE',
      entityType: 'operation',
      entityId: id,
      description: `Deleted operation ${missionLabel} (ID ${id})`,
      userId: session.user.userId,
      userName: session.user.fullname,
      userEmail: session.user.email,
      userRole: session.user.role,
      ownerId: session.user.ownerId,
    });

    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return internalError(E.SV001, err);
  }
}
