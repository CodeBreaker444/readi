import { notifyDccDenial } from '@/backend/services/mission/dcc-callback-service';
import { actorFromUser, logFlightRequestEvent } from '@/backend/services/mission/flight-request-audit';
import { flightRequestClientScope } from '@/backend/services/mission/flight-request-pic-service';
import { DENIABLE_STATUSES, denyFlightRequest, findScopedFlightRequest } from '@/backend/services/mission/flight-request-service';
import { requireFeatureAccess, requirePermission } from '@/lib/auth/api-auth';
import { apiError, internalError, zodError } from '@/lib/api-error';
import { E } from '@/lib/error-codes';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

const Schema = z.object({
  request_id: z.number().int().positive(),
  note:        z.string().max(500).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const { session, error } = await requirePermission('view_planning_advanced');
    if (error) return error;

    const { error: featureError } = await requireFeatureAccess('operation_flight_requests', 'edit');
    if (featureError) return featureError;

    const body = await req.json().catch(() => null);
    const parsed = Schema.safeParse(body);
    if (!parsed.success) {
      return zodError(E.VL001, parsed.error);
    }

    const { request_id } = parsed.data;
    const note = parsed.data.note?.trim() || null;
    const user = session!.user;

    const fr = await findScopedFlightRequest(request_id, user.ownerId, flightRequestClientScope(user));
    if (!fr) {
      return apiError(E.NF021, 404);
    }

    // Only a request nobody has scheduled yet can be denied; checked again atomically in the update.
    if (!DENIABLE_STATUSES.includes(fr.dcc_status) || !(await denyFlightRequest(request_id, user.ownerId, note))) {
      return apiError(E.BL003, 422);
    }

    logFlightRequestEvent({
      eventType: 'UPDATE',
      requestId: request_id,
      ownerId: user.ownerId,
      description: `Flight request ${fr.external_mission_id} denied${note ? ` — ${note}` : ''}`,
      actor: actorFromUser(user),
      metadata: { previous_status: fr.dcc_status, note },
    });

    const dcc = await notifyDccDenial(user.ownerId, fr.external_mission_id, note ?? undefined, fr.fk_client_id, {
      requestId: request_id,
      source: 'MANUAL',
    });

    return NextResponse.json({ code: 1, message: 'Flight request denied', dcc });
  } catch (err) {
    return internalError(E.SV001, err);
  }
}
