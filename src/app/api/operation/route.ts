import { logEvent } from '@/backend/services/auditLog/audit-log';
import { getToolName, getUserName } from '@/backend/services/shared/entity-names';
import { notifyDccMissionCreation } from '@/backend/services/mission/dcc-callback-service';
import { authorizeMissionWithDFlight, isReportableDFlightFailure } from '@/backend/services/integrations/dflight-mission-authorization-service';
import { notifyPilotAssignment } from '@/backend/services/notification/notification-service';
import { createOperation, deleteOperation, listOperations } from '@/backend/services/operation/operation-service';
import { autoAuthDeciderId, buildInitialApproval, isAwaitingApproval, notifyApprovalRequested, notifyAutoAuthApproved } from '@/backend/services/operation/mission-approval-service';
import {
  assertRequestLinkable,
  assertToolAllowedForRequest,
  requestSkipsOpmApproval,
  FlightRequestLinkError,
  linkFlightRequestToMission,
} from '@/backend/services/mission/flight-request-mission-service';
import { planSkipsOpmApproval } from '@/backend/services/mission/mission-plan-zone-service';
import { assertToolNotInMaintenance, assertToolNotNonOperational } from '@/backend/services/system/maintenance-ticket-guards';
import { CreateOperationSchema, DFLIGHT_CIRCLE_MAX_RADIUS_M, ListOperationsQuerySchema } from '@/config/types/operation';
import { apiError, internalError } from '@/lib/api-error';
import { requireFeatureAccess, requirePermission } from '@/lib/auth/api-auth';
import { flightRequestScope, giveRequestsToMissionPilot } from '@/backend/services/mission/flight-request-pic-service';
import { findScopedFlightRequest } from '@/backend/services/mission/flight-request-service';
import { canChangePilot } from '@/lib/auth/pilot-assignment';
import { logPilotRuleRejected } from '@/backend/services/operation/pilot-rule-audit';
import { getUserSession } from '@/lib/auth/server-session';
import { E } from '@/lib/error-codes';
import { prisma } from '@/lib/prisma';
import { NextRequest, NextResponse } from 'next/server';
import { ZodError, z } from 'zod';
import { zDateString } from '@/lib/zod-date';



const listOperationsQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  status: z.enum(['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'ABORTED']).optional(),
  search: z.string().optional(),
  pilot_id: z.coerce.number().int().positive().optional(),
  tool_id: z.coerce.number().int().positive().optional(),
  client_id: z.coerce.number().int().positive().optional(),
  date_start: z.string().optional(),
  date_end: z.string().optional(),
  group_label: z.string().optional(),
});
const createOperationSchema = z.object({
  mission_name: z.string().max(255).nullable().optional(),
  mission_code: z.string().max(50).min(1),
  status_name: z.enum(['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'ABORTED']),
  mission_description: z.string().nullable().optional(),
  scheduled_start: z.string().refine(
    (val) => !isNaN(Date.parse(val)),
    { message: 'Invalid datetime string' }
  ).nullable().optional(),
  location: z.string().nullable().optional(),
  location_latitude: z.number().min(-90).max(90).nullable().optional(),
  location_longitude: z.number().min(-180).max(180).nullable().optional(),
  location_pseudo_name: z.string().max(255).nullable().optional(),
  notes: z.string().nullable().optional(),
  fk_pilot_user_id: z.number().int().positive(),
  fk_tool_id: z.number().int().positive().nullable().optional(),
  fk_client_id: z.number().int().positive().nullable().optional(),
  fk_planning_id: z.number().int().positive().nullable().optional(),
  fk_mission_planning_id: z.number().int().positive().nullable().optional(),
  fk_mission_type_id: z.number().int().positive().nullable().optional(),
  fk_mission_category_id: z.number().int().positive().nullable().optional(),
  fk_luc_procedure_id: z.number().int().positive(),
  actual_end: zDateString().nullable().optional(),
  visual_observer_ids: z.array(z.number().int().positive()).optional().nullable(),
  fk_erp_group_id: z.number().int().positive().nullable().optional(),
  flight_mode: z.enum(['RC', 'DOCK']).nullable().optional(),
  op_type: z.enum(['OPEN', 'PDRA', 'STS-01', 'STS-02', 'NO-STD']).nullable().optional(),
  mission_group_label: z.string().nullable().optional(),
  is_recurrent: z.boolean().optional(),
  recurrent_days_of_week: z.array(z.number().int().min(0).max(6)).nullable().optional(),
  recurrent_end_date: zDateString().nullable().optional(),
  uspace_id: z.string().nullable().optional(),
  dflight_skip_authorization: z.boolean().optional(),
  dflight_trajectory_data: z.object({
    type: z.literal('circle'),
    center: z.object({ lat: z.number(), lng: z.number() }),
    radius_m: z.number(),
  }).nullable().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const { session, error } = await requirePermission('view_operations');
    if (error) return error;

    const ownerId = session!.user.ownerId;

    const { searchParams } = new URL(req.url);
    const query = listOperationsQuerySchema.parse({
      page: searchParams.get('page') ?? undefined,
      pageSize: searchParams.get('pageSize') ?? undefined,
      status: searchParams.get('status') ?? undefined,
      search: searchParams.get('search') ?? undefined,
      pilot_id: searchParams.get('pilot_id') ?? undefined,
      tool_id: searchParams.get('tool_id') ?? undefined,
      client_id: searchParams.get('client_id') ?? undefined,
      date_start: searchParams.get('date_start') ?? undefined,
      date_end: searchParams.get('date_end') ?? undefined,
      group_label: searchParams.get('group_label') ?? undefined,
    });

    const result = await listOperations(
      query as ListOperationsQuerySchema,
      ownerId,
      // Every PIC (managers included) sees only their own missions.
      session!.user.role === 'PIC' ? session!.user.userId : undefined,
    );
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json({ error: 'Validation failed', details: err.issues }, { status: 400 });
    }
    console.error('[GET /api/operation]', err);
       return internalError(E.SV001, err);  
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getUserSession()
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const ownerId = session?.user.ownerId;

    const body = await req.json();

    const validated = createOperationSchema.parse(body) as CreateOperationSchema;

    // Mission created from the Flight Requests page ("Link to Mission" → create new).
    const rawFlightRequestId = Number(body?.flight_request_id);
    const flightRequestId = Number.isInteger(rawFlightRequestId) && rawFlightRequestId > 0 ? rawFlightRequestId : null;
    if (flightRequestId) {
      // Same rights as "Link to Mission": edit access to flight requests, and only the user's own client's requests.
      const { error: featureError } = await requireFeatureAccess('operation_flight_requests', 'edit');
      if (featureError) return featureError;
      if (!(await findScopedFlightRequest(flightRequestId, ownerId, await flightRequestScope(session.user)))) {
        return apiError(E.NF021, 404);
      }
      try {
        const request = await assertRequestLinkable(flightRequestId, ownerId);
        // Refuse before anything is created, so a failed link never leaves an orphan mission.
        await assertToolAllowedForRequest(request, validated.fk_tool_id, ownerId);
      } catch (linkErr) {
        if (linkErr instanceof FlightRequestLinkError) {
          return NextResponse.json({ error: linkErr.message }, { status: linkErr.status });
        }
        throw linkErr;
      }
    }

    // A PIC (managers included) can only create missions they fly themselves; other PICs join as visual observers.
    if (!canChangePilot(session.user, validated.fk_pilot_user_id, null)) {
      const target = await getUserName(validated.fk_pilot_user_id);
      logPilotRuleRejected(session.user, {
        code: 'PX007',
        description: `Refused creating operation '${validated.mission_code}' with pilot ${target ?? `user #${validated.fk_pilot_user_id}`}`,
        metadata: { requestedPilotId: validated.fk_pilot_user_id },
      });
      return apiError(E.PX007, 403);
    }

    if (['OPEN', 'STS-01', 'STS-02', 'NO-STD'].includes(validated.op_type ?? '') && validated.dflight_trajectory_data
      && validated.dflight_trajectory_data.radius_m > DFLIGHT_CIRCLE_MAX_RADIUS_M) {
      return NextResponse.json(
        { error: `dflight_trajectory_data.radius_m exceeds the ${DFLIGHT_CIRCLE_MAX_RADIUS_M}m limit for this mission type` },
        { status: 400 },
      );
    }

    // Companies without D-Flight always skip; D-Flight companies skip only when the user ticked the box.
    const owner = await prisma.owner.findUnique({
      where: { owner_id: ownerId },
      select: { d_flight_enabled: true },
    });
    validated.dflight_skip_authorization = !owner?.d_flight_enabled || validated.dflight_skip_authorization === true;

    if (validated.fk_tool_id) {
      try {
        await assertToolNotNonOperational(validated.fk_tool_id);
        await assertToolNotInMaintenance(validated.fk_tool_id);
      } catch (err: any) {
        return NextResponse.json({ error: err.message }, { status: 400 });
      }
    }

    let operation;
    let approvalRequired = false;
    let autoAuthOpmId: number | null = null;
    let allOperations: any[] = [];
    try {
     // Pilot-created missions require OPM approval, except validated flight requests within the selected system's zones.
      const zoneValidated = flightRequestId
        ? await requestSkipsOpmApproval(flightRequestId, ownerId, validated.fk_tool_id)
        : false;
      // An internal mission whose plan is inside the system's geofence and clear of red /
      // unsurveyed zones needs none either. No plan (open mission) => approval applies.
      const planValidated = !zoneValidated && !flightRequestId
        ? await planSkipsOpmApproval(ownerId, validated.fk_tool_id, validated.fk_mission_planning_id)
        : false;
      // A pilot whose department has an OPM with Auto Auth on gets the mission approved at once.
      const approval = zoneValidated || planValidated ? null : await buildInitialApproval(session.user);
      approvalRequired = isAwaitingApproval(approval);
      autoAuthOpmId = autoAuthDeciderId(approval);
      operation = await createOperation({ ...validated }, ownerId, session.user.userId, approval);
      
      // If this is a recurrent mission, fetch all created missions with the same recurring group
      if (validated.is_recurrent && operation.mission_metadata?.recurring_group_id) {
        const recurringGroupId = operation.mission_metadata.recurring_group_id;
        const allMissions = await prisma.pilot_mission.findMany({
          where: {
            fk_owner_id: ownerId,
            mission_metadata: {
              path: ['recurring_group_id'],
              equals: recurringGroupId,
            },
          },
          select: {
            pilot_mission_id: true,
            mission_code: true,
            mission_name: true,
            scheduled_start: true,
          },
        });
        
        allOperations = allMissions;
      } else {
        allOperations = [operation];
      }
    } catch (appErr: any) {
      // Database errors carry internals (queries, constraint names): log them, show a plain message.
      const isDbError = typeof appErr?.name === 'string' && appErr.name.startsWith('PrismaClient')
        || /^Pd{4}$/.test(String(appErr?.code ?? '')) || appErr?.code === '23503';
      if (isDbError) {
        console.error('[POST /api/operation] create failed:', appErr);
        return NextResponse.json({ error: 'The mission could not be created. Check the selected system, plan and other fields.' }, { status: 400 });
      }
      return NextResponse.json({ error: appErr.message }, { status: 400 });
    }

    // A mission flying a client's flight request is linked to it; the client's
    // DCC gets an acceptance for its own mission id instead of a new mission.
    let flightRequestLink: Awaited<ReturnType<typeof linkFlightRequestToMission>> | null = null;
    let flightRequestLinkError: string | null = null;
    if (flightRequestId) {
      try {
        flightRequestLink = await linkFlightRequestToMission({
          requestId: flightRequestId,
          missionId: allOperations[0].pilot_mission_id,
          ownerId,
          userId: session.user.userId,
          userName: session.user.fullname,
          userEmail: session.user.email,
          userRole: session.user.role,
        });
        await giveRequestsToMissionPilot(ownerId, [allOperations[0].pilot_mission_id], session.user.userId);
      } catch (linkErr: any) {
        console.error('[POST /api/operation] flight request link failed:', linkErr);
        flightRequestLinkError = linkErr?.message ?? 'Linking the flight request failed';
      }
    }

    const dcc = flightRequestId ? (flightRequestLink?.dcc ?? { path: '', outcome: 'skipped' as const, message: 'Flight request mission' }) : await notifyDccMissionCreation(ownerId, {
      type: 'ON-DEMAND',
      target: validated.mission_name,
      missions: allOperations.map(op => ({
        missionId: op.mission_code,
        startDateTime: op.scheduled_start ?? new Date().toISOString(),
      })),
      notes: validated.notes ?? undefined,
      operator: session.user.email ?? undefined,
    }, validated.fk_client_id);

    if (dcc.outcome === 'http_error' || dcc.outcome === 'network_error') {
      console.warn('[POST /api/operation] DCC notification failed (non-fatal):', dcc.message);
    }

    const dflightErrors: Array<{ missionCode: string; message: string }> = [];
    // Awaiting OPM approval: D-Flight authorization is requested once approved.
    for (const op of approvalRequired ? [] : allOperations) {
      const { create, watch } = await authorizeMissionWithDFlight(op.pilot_mission_id, ownerId);
      if (isReportableDFlightFailure(create)) {
        console.warn('[POST /api/operation] D-Flight authorization failed (non-fatal):', create.message);
        if (validated.op_type && ['PDRA', 'OPEN', 'STS-01', 'STS-02', 'NO-STD'].includes(validated.op_type)) {
          dflightErrors.push({ missionCode: op.mission_code, message: create.message });
        }
      }
      if (watch?.outcome === 'error') {
        console.warn('[POST /api/operation] flytrelay watch registration failed (non-fatal):', watch.message);
      }
    }

    // Send pilot assignment notifications for all created missions
    if (validated.fk_pilot_user_id) {
      for (const op of allOperations) {
        await notifyPilotAssignment({
          pilotUserId: validated.fk_pilot_user_id,
          missionId:   op.pilot_mission_id,
          missionCode: op.mission_code,
          fromUserId:  session.user.userId,
        });
      }
    }

    if (approvalRequired) {
      try {
        await notifyApprovalRequested(session.user, allOperations);
      } catch (notifyErr) {
        console.error('[POST /api/operation] approval notification failed (non-fatal):', notifyErr);
      }
    } else if (autoAuthOpmId) {
      try {
        await notifyAutoAuthApproved(session.user, autoAuthOpmId, allOperations);
      } catch (notifyErr) {
        console.error('[POST /api/operation] auto-auth notification failed (non-fatal):', notifyErr);
      }
    }

    const [systemName, pilotName, observerNames] = await Promise.all([
      validated.fk_tool_id ? getToolName(validated.fk_tool_id) : Promise.resolve(null),
      validated.fk_pilot_user_id ? getUserName(validated.fk_pilot_user_id) : Promise.resolve(null),
      Promise.all((((validated as any).visual_observer_ids ?? []) as number[]).map((uid) => getUserName(uid))),
    ]);

    // Log creation of all missions (especially for recurrent missions)
    const missionCount = allOperations.length;
    const details = `status: ${validated.status_name}${systemName ? `, system: ${systemName}` : ''}${pilotName ? `, pilot: ${pilotName}` : ''}${observerNames.length ? `, observers: ${observerNames.join(', ')}` : ''}`;
    const description = missionCount > 1
      ? `Created ${missionCount} recurrent operations '${validated.mission_code}'${validated.mission_name ? ` — ${validated.mission_name}` : ''} (${details})`
      : `Created operation '${validated.mission_code}'${validated.mission_name ? ` — ${validated.mission_name}` : ''} (${details})`;

    logEvent({
      eventType: 'CREATE',
      entityType: 'operation',
      description: autoAuthOpmId ? `${description} — auto-approved (OPM Auto Auth)` : description,
      userId: session.user.userId,
      userName: session.user.fullname,
      userEmail: session.user.email,
      userRole: session.user.role,
      ownerId,
    });

    return NextResponse.json({
      success: true,
      ...operation,
      dcc,
      created_missions: allOperations.length > 1 ? allOperations : undefined,
      dflight_errors: dflightErrors.length > 0 ? dflightErrors : undefined,
      approval_required: approvalRequired,
      auto_approved: !!autoAuthOpmId,
      ...(flightRequestId && {
        flight_request: {
          request_id: flightRequestId,
          linked: !!flightRequestLink,
          dcc_status: flightRequestLink?.dcc_status ?? null,
          error: flightRequestLinkError,
        },
      }),
    }, { status: 201 });
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json({ error: 'Validation failed', details: err.issues }, { status: 400 });
    }
    console.error('[POST /api/operation]', err);
    return internalError(E.SV001, err);  
  }
}