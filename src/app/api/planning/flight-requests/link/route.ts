import { FlightRequestLinkError, linkFlightRequestToMission } from '@/backend/services/mission/flight-request-mission-service';
import { applyScheduledPicToMission, flightRequestScope, giveRequestsToMissionPilot } from '@/backend/services/mission/flight-request-pic-service';
import { findScopedFlightRequest } from '@/backend/services/mission/flight-request-service';
import { apiError, internalError, zodError } from '@/lib/api-error';
import { requireFeatureAccess } from '@/lib/auth/api-auth';
import { E } from '@/lib/error-codes';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

const Schema = z.object({
  request_id: z.number().int().positive(),
  mission_id: z.number().int().positive(),
});

/** Links an acknowledged flight request to an existing scheduled mission. */
export async function POST(req: NextRequest) {
  try {
    const { session, error } = await requireFeatureAccess('operation_flight_requests', 'edit');
    if (error) return error;

    const parsed = Schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return zodError(E.VL001, parsed.error);

    const user = session!.user;
    // A user attached to a client acts only on that client's requests (as the list shows).
    if (!(await findScopedFlightRequest(parsed.data.request_id, user.ownerId, await flightRequestScope(user)))) return apiError(E.NF021, 404);
    const result = await linkFlightRequestToMission({
      requestId: parsed.data.request_id,
      missionId: parsed.data.mission_id,
      ownerId: user.ownerId,
      userId: user.userId,
      userName: user.fullname,
      userEmail: user.email,
      userRole: user.role,
    });

    // Only here: for a mission created from the request, the pilot was just chosen in the form.
    const scheduledPilot = await applyScheduledPicToMission({
      requestId: parsed.data.request_id,
      missionId: parsed.data.mission_id,
      ownerId: user.ownerId,
      user,
    });
    // The schedule did not decide: the request goes to whoever flies the mission.
    await giveRequestsToMissionPilot(user.ownerId, [parsed.data.mission_id], user.userId);

    return NextResponse.json({ code: 1, message: 'Flight request linked to mission', ...result, scheduledPilot });
  } catch (err) {
    if (err instanceof FlightRequestLinkError) {
      return NextResponse.json({ code: 0, error: err.message }, { status: err.status });
    }
    return internalError(E.SV001, err);
  }
}
