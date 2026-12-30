import { createClientPortalFlightRequest } from '@/backend/services/client/client-portal-service';
import { actorFromUser, logFlightRequestEvent } from '@/backend/services/mission/flight-request-audit';
import { requireAuth } from '@/lib/auth/api-auth';
import { internalError } from '@/lib/api-error';
import { E } from '@/lib/error-codes';
import { readRequestedLocation, waypointSchema } from '@/lib/flight-request-area';
import { NextRequest, NextResponse } from 'next/server';

export async function POST(req: NextRequest) {
  try {
    const { session, error } = await requireAuth();
    if (error) return error;

    const { clientId, ownerId } = session!.user;
    if (!clientId) {
      return NextResponse.json({ error: 'No client associated with this account' }, { status: 400 });
    }

    const body = await req.json().catch(() => ({}));
    const { mission_type, target, start_datetime, priority, notes, operator, localization, waypoint } = body;

    if (!mission_type && !target) {
      return NextResponse.json({ error: 'Mission type or target is required' }, { status: 400 });
    }

    if (waypoint?.type === 'Polygon') {
      const parsed = waypointSchema.safeParse(waypoint);
      if (!parsed.success) {
        return NextResponse.json({ error: `Invalid waypoint: ${parsed.error.issues[0].message}` }, { status: 400 });
      }
    } else if (waypoint != null && !readRequestedLocation(waypoint)) {
      return NextResponse.json({ error: 'Invalid waypoint: latitude must be between -90 and 90 and longitude between -180 and 180' }, { status: 400 });
    }

    const result = await createClientPortalFlightRequest({
      owner_id: ownerId,
      client_id: clientId,
      mission_type,
      target,
      start_datetime,
      priority,
      notes,
      operator,
      localization,
      waypoint,
    });

    logFlightRequestEvent({
      eventType: 'CREATE',
      requestId: result.request_id,
      ownerId,
      description: `Flight request submitted from the client portal (status ${result.dcc_status})`,
      actor: actorFromUser(session!.user),
      metadata: { client_id: clientId, status: result.dcc_status, mission_type: mission_type ?? null, target: target ?? null },
    });

    // Stored as REJECTED when the location is outside every operation zone of the client's systems.
    return NextResponse.json({
      code: 1,
      request_id: result.request_id,
      status: result.dcc_status,
      ...(result.reason ? { reason: result.reason } : {}),
    });
  } catch (err) {
    return internalError(E.SV001, err);
  }
}
