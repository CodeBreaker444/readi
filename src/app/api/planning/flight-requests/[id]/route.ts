import { actorFromUser, logFlightRequestEvent } from '@/backend/services/mission/flight-request-audit';
import { flightRequestClientScope } from '@/backend/services/mission/flight-request-pic-service';
import { deleteFlightRequest, findScopedFlightRequest } from '@/backend/services/mission/flight-request-service';
import { apiError, internalError } from '@/lib/api-error';
import { requireFeatureAccess } from '@/lib/auth/api-auth';
import { E } from '@/lib/error-codes';
import { NextRequest, NextResponse } from 'next/server';

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const { session, error } = await requireFeatureAccess('operation_flight_requests', 'delete');
    if (error) return error;

    const id = Number(params.id);
    if (!Number.isInteger(id) || id <= 0) return apiError(E.VL001, 400);

    const user = session!.user;
    const fr = await findScopedFlightRequest(id, user.ownerId, flightRequestClientScope(user));
    if (!fr) return apiError(E.NF021, 404);

    await deleteFlightRequest(id, user.ownerId);

    logFlightRequestEvent({
      eventType: 'DELETE',
      requestId: id,
      ownerId: user.ownerId,
      description: `Flight request ${fr.external_mission_id} deleted`,
      actor: actorFromUser(user),
      metadata: { status: fr.dcc_status, client_id: fr.fk_client_id, mission_id: fr.fk_pilot_mission_id },
    });

    return NextResponse.json({ code: 1, message: 'Flight request deleted' });
  } catch (err) {
    return internalError(E.SV001, err);
  }
}
