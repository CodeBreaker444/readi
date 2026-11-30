import { logEvent } from "@/backend/services/auditLog/audit-log";
import { getMissionLabel, getToolName, getUserName } from "@/backend/services/shared/entity-names";
import type { DccCallbackResult } from "@/types/dcc-callback";
import { isMissionRequestedByDcc, notifyDccExecution, notifyDccTermination } from "@/backend/services/mission/dcc-callback-service";
import { notifyClientMissionStatus } from "@/backend/services/mission/dcc-client-status-service";
import { syncFlightRequestsForMission } from "@/backend/services/mission/flight-request-mission-service";
import { updateMissionStatus } from "@/backend/services/operation/operation-board-service";
import { checkDailyDeclaration } from "@/backend/services/operation/pilot-declaration-service";
import { hasOpenTicketForTool } from "@/backend/services/system/maintenance-ticket-guards";
import { apiError, internalError } from "@/lib/api-error";
import { requireFeatureAccess, requirePermission } from "@/lib/auth/api-auth";
import { E } from "@/lib/error-codes";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const bodySchema = z.object({
  mission_id: z.number().int().positive(),
  vehicle_id: z.number().int().positive().nullable(),
  status_id: z.number().int(),
  workflow_mission_status: z.enum(["_START", "_END", "_REVERT"]),
  pilot_id: z.number().int().positive().nullable(),
});

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ code: 0, message: "Invalid JSON body" }, { status: 400 });
  }

  const { session, error } = await requirePermission('view_operations');
  if (error) return error;

  const { error: featureError } = await requireFeatureAccess('operation_daily_board', 'edit');
  if (featureError) return featureError;

  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { code: 0, message: "Validation error", errors: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    if (parsed.data.workflow_mission_status === "_START") {
      const hasDeclared = await checkDailyDeclaration(session!.user.userId);
      if (!hasDeclared) {
        return NextResponse.json(
          { code: 0, message: "Daily declaration not found", check_daily_declaration: "N" },
          { status: 422 }
        );
      }

      if (parsed.data.vehicle_id) {
        const inMaintenance = await hasOpenTicketForTool(parsed.data.vehicle_id);
        if (inMaintenance) {
          return NextResponse.json(
            { code: 0, message: "Drone is currently in maintenance. Close the maintenance ticket before starting this mission." },
            { status: 409 }
          );
        }
      }
    }

    const result = await updateMissionStatus({ ...parsed.data, owner_id: session!.user.ownerId });

    let dcc: DccCallbackResult | undefined;

    if (result.code === 1) {
      const actionMap: Record<string, string> = {
        _START: 'started',
        _END: 'completed',
        _REVERT: 'reverted to in-progress',
      };

      const [missionLabel, vehicleName, pilotName] = await Promise.all([
        getMissionLabel(parsed.data.mission_id),
        parsed.data.vehicle_id ? getToolName(parsed.data.vehicle_id) : Promise.resolve(null),
        parsed.data.pilot_id ? getUserName(parsed.data.pilot_id) : Promise.resolve(null),
      ]);

      logEvent({
        eventType: 'UPDATE',
        entityType: 'operation',
        entityId: parsed.data.mission_id,
        description: `Mission ${missionLabel} ${actionMap[parsed.data.workflow_mission_status] ?? 'status updated'}${vehicleName ? ` — ${vehicleName}` : ''}${pilotName ? `, pilot: ${pilotName}` : ''}`,
        userId: session!.user.userId,
        userName: session!.user.fullname,
        userEmail: session!.user.email,
        userRole: session!.user.role,
        ownerId: session!.user.ownerId,
      });

      // Flight requests linked to this mission follow its status (and notify the client's DCC).
      await syncFlightRequestsForMission(parsed.data.mission_id);

      // Per-client status URL (independent of whether DCC requested the mission).
      void notifyClientMissionStatus(
        parsed.data.mission_id,
        parsed.data.workflow_mission_status === '_END' ? 'COMPLETED' : 'IN_PROGRESS',
      );

      // if (parsed.data.workflow_mission_status === '_START' || parsed.data.workflow_mission_status === '_END') {
      //   const requestedByDcc = await isMissionRequestedByDcc(parsed.data.mission_id);
      //   if (requestedByDcc) {
      //     dcc = parsed.data.workflow_mission_status === '_START'
      //       ? await notifyDccExecution(parsed.data.mission_id)
      //       : await notifyDccTermination(parsed.data.mission_id, 1);
      //   }
      // }
    }

    return NextResponse.json(
      dcc ? { ...result, dcc } : result,
      { status: result.code === 1 ? 200 : 422 },
    );
  } catch (err: any) {
    if (err?.code === 'MISSION_LOCKED') return apiError(E.BL003, 422);
    if (err?.code === 'DFLIGHT_NOT_AUTHORIZED' || err?.code === 'DFLIGHT_ABORTED' || err?.code === 'OPM_APPROVAL_REQUIRED') {
      return NextResponse.json({ code: 0, message: err.message, errorCode: err.code }, { status: 422 });
    }
    return internalError(E.SV001, err);
  }
}