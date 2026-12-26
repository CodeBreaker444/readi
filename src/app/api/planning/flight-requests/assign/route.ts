import { notifyDccAcceptance, notifyDccAcceptanceForMission } from '@/backend/services/mission/dcc-callback-service';
import type { DccCallbackResult } from '@/types/dcc-callback';
import { assignFlightRequest, findScopedFlightRequest } from '@/backend/services/mission/flight-request-service';
import { actorFromUser, logFlightRequestEvent } from '@/backend/services/mission/flight-request-audit';
import { flightRequestClientScope } from '@/backend/services/mission/flight-request-pic-service';
import { requireFeatureAccess } from '@/lib/auth/api-auth';
import { apiError, internalError, zodError } from '@/lib/api-error';
import { E } from '@/lib/error-codes';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

const Schema = z.object({
  request_id:          z.number().int().positive(),
  planning_id:         z.number().int().positive().optional(),
  mission_planning_id: z.number().int().positive().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const { session, error } = await requireFeatureAccess('operation_flight_requests', 'edit');
    if (error) return error;

    const body = await req.json().catch(() => null);
    const parsed = Schema.safeParse(body);
    if (!parsed.success) {
      return zodError(E.VL001, parsed.error);
    }

    const user = session!.user;
    // A user attached to a client acts only on that client's requests (as the list shows).
    const fr = await findScopedFlightRequest(parsed.data.request_id, user.ownerId, flightRequestClientScope(user));
    if (!fr) return apiError(E.NF021, 404);

    const assigned = await assignFlightRequest(
      parsed.data.request_id,
      user.ownerId,
      user.userId,
      parsed.data.planning_id,
    );
    if (!assigned) {
      return NextResponse.json(
        { code: 0, error: parsed.data.planning_id ? 'Only new or acknowledged flight requests can be assigned.' : 'Only new flight requests can be acknowledged.' },
        { status: 409 },
      );
    }

    logFlightRequestEvent({
      eventType: 'UPDATE',
      requestId: parsed.data.request_id,
      ownerId: user.ownerId,
      description: parsed.data.planning_id
        ? `Flight request ${fr.external_mission_id} assigned to planning #${parsed.data.planning_id}`
        : `Flight request ${fr.external_mission_id} acknowledged`,
      actor: actorFromUser(user),
      metadata: {
        previous_status: fr.dcc_status,
        ...(parsed.data.planning_id
          ? { planning_id: parsed.data.planning_id, mission_planning_id: parsed.data.mission_planning_id ?? null }
          : {}),
      },
    });

    let dcc: DccCallbackResult | undefined;
    if (parsed.data.planning_id) {
      dcc = await notifyDccAcceptance(
        user.ownerId,
        parsed.data.planning_id,
        undefined,
        parsed.data.mission_planning_id,
        parsed.data.request_id,
      );
    } else {
      dcc = await notifyDccAcceptanceForMission(user.ownerId, parsed.data.request_id, null);
    }

    return NextResponse.json({ code: 1, message: 'Flight request updated', ...(dcc ? { dcc } : {}) });
  } catch (err) {
    return internalError(E.SV001, err);
  }
}
