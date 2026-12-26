import { createAndAttachMission } from '@/backend/services/operation/mission-service';
import { autoAuthDeciderId, buildInitialApproval, isAwaitingApproval, notifyApprovalRequested, notifyAutoAuthApproved } from '@/backend/services/operation/mission-approval-service';
import { requirePermission } from '@/lib/auth/api-auth';
import { apiError, internalError } from '@/lib/api-error';
import { resolveNewMissionPilot } from '@/lib/auth/pilot-assignment';
import { logEvent } from '@/backend/services/auditLog/audit-log';
import { logPilotRuleRejected } from '@/backend/services/operation/pilot-rule-audit';
import { getUserName } from '@/backend/services/shared/entity-names';
import { E } from '@/lib/error-codes';
import { NextRequest, NextResponse } from 'next/server';

export async function POST(req: NextRequest) {
  try {
    const { session, error } = await requirePermission('view_operations');
    if (error) return error;

    const body = await req.json();
    const {
      mission_code,
      mission_name,
      scheduled_start,
      fk_pilot_user_id,
      fk_tool_id,
      fk_client_id,
      fk_mission_type_id,
      fk_mission_category_id,
      fk_planning_id,
      fk_luc_procedure_id,
      location,
      notes,
      status_name,
      actual_start,
      actual_end,
      flight_id,
      op_type,
    } = body;

    if (!mission_code || !flight_id || !fk_luc_procedure_id) {
      return NextResponse.json(
        { code: 0, message: 'Missing required fields: mission_code, flight_id, fk_luc_procedure_id' },
        { status: 400 }
      );
    }

    // A PIC (managers included) only creates missions they fly: no pilot means themselves, another pilot is refused.
    const pilot = resolveNewMissionPilot(session!.user, fk_pilot_user_id ? Number(fk_pilot_user_id) : null);
    if (!pilot.ok) {
      const target = await getUserName(Number(fk_pilot_user_id));
      logPilotRuleRejected(session!.user, {
        code: 'PX007',
        description: `Refused creating operation '${mission_code}' from a flight log with pilot ${target ?? `user #${fk_pilot_user_id}`}`,
        metadata: { requestedPilotId: Number(fk_pilot_user_id), flight_id },
      });
      return apiError(E.PX007, 403);
    }
    const pilotId = pilot.pilotId;

    const userId = session!.user.userId;
    const ownerId = session!.user.ownerId;

    // Pilots' missions need OPM approval; they cannot be created already started.
    const approval = await buildInitialApproval(session!.user);
    // An OPM with Auto Auth in the pilot's department approves it at once (status APPROVED).
    if (isAwaitingApproval(approval) && status_name === 'IN_PROGRESS') {
      return NextResponse.json(
        { code: 0, message: 'This mission needs OPM approval before it can be started.', errorCode: 'OPM_APPROVAL_REQUIRED' },
        { status: 422 }
      );
    }

    const result = await createAndAttachMission(
      {
        mission_code,
        mission_name,
        scheduled_start,
        fk_pilot_user_id: pilotId,
        fk_tool_id,
        fk_client_id,
        fk_mission_type_id,
        fk_mission_category_id,
        fk_planning_id,
        fk_luc_procedure_id,
        location,
        notes,
        status_name,
        actual_start,
        actual_end,
        flight_id,
        op_type,
      },
      userId,
      ownerId,
      approval
    );

    const pilotName = pilotId ? await getUserName(pilotId) : null;
    logEvent({
      eventType: 'CREATE',
      entityType: 'operation',
      entityId: result.mission_id,
      description: `Created operation '${result.mission_code}'${mission_name ? ` — ${mission_name}` : ''} and attached flight log${pilotName ? ` (pilot: ${pilotName})` : ''}`,
      userId,
      userName: session!.user.fullname,
      userEmail: session!.user.email,
      userRole: session!.user.role,
      ownerId,
      metadata: { flight_id },
    });

    const created = [{ pilot_mission_id: result.mission_id, mission_code: result.mission_code }];
    const autoAuthOpmId = autoAuthDeciderId(approval);
    if (isAwaitingApproval(approval)) {
      try {
        await notifyApprovalRequested(session!.user, created);
      } catch (notifyErr) {
        console.warn('[create-and-attach] approval notification failed (non-fatal):', notifyErr);
      }
    } else if (autoAuthOpmId) {
      try {
        await notifyAutoAuthApproved(session!.user, autoAuthOpmId, created);
      } catch (notifyErr) {
        console.warn('[create-and-attach] auto-auth notification failed (non-fatal):', notifyErr);
      }
    }

    return NextResponse.json({
      code: 1,
      message: 'Mission created and flight log attached successfully',
      data: result,
    });
  } catch (err) {
    console.error('[POST /api/operation/missions/create-and-attach]', err);
    const message = err instanceof Error ? err.message : 'Unknown error';
    if (message.startsWith('No system is present')) {
      return NextResponse.json({ code: 0, message }, { status: 400 });
    }
    return internalError(E.SV001, err);
  }
}
