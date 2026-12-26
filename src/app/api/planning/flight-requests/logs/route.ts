import { env } from '@/backend/config/env';
import { notifyDccLogging } from '@/backend/services/mission/dcc-callback-service';
import {
  findScopedFlightRequest,
  getFlightRequestById,
  getLatestFlightLogForMission,
  resolveMissionIdForRequest,
} from '@/backend/services/mission/flight-request-service';
import { attachFlytbaseFlightLog } from '@/backend/services/operation/flight-log-service';
import { actorFromUser, logFlightRequestEvent } from '@/backend/services/mission/flight-request-audit';
import { flightRequestClientScope } from '@/backend/services/mission/flight-request-pic-service';
import { apiError, internalError, zodError } from '@/lib/api-error';
import { requireFeatureAccess } from '@/lib/auth/api-auth';
import { E } from '@/lib/error-codes';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

const LinkSchema = z.object({
  action:     z.literal('link'),
  request_id: z.number().int().positive(),
  flight_id:  z.string().min(1, 'flight_id is required'),
});

const PushSchema = z.object({
  action:     z.literal('push'),
  request_id: z.number().int().positive(),
});

const Schema = z.discriminatedUnion('action', [LinkSchema, PushSchema]);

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
    const scoped = await findScopedFlightRequest(parsed.data.request_id, user.ownerId, flightRequestClientScope(user));
    const fr = scoped ? await getFlightRequestById(parsed.data.request_id, user.ownerId) : null;

    if (!fr) return apiError(E.NF021, 404);
    if (!fr.fk_pilot_mission_id && !fr.fk_planning_id) return apiError(E.BL003, 422);

    // The linked mission ("Link to Mission"), or the legacy planning's mission.
    const missionId = await resolveMissionIdForRequest(fr);
    if (!missionId) return apiError(E.NF003, 404);

    // LINK: archive GUTMA to S3, record in mission_flight_logs
    if (parsed.data.action === 'link') {
      await attachFlytbaseFlightLog(missionId, user.userId, user.ownerId, parsed.data.flight_id);
      logFlightRequestEvent({
        eventType: 'UPDATE',
        requestId: parsed.data.request_id,
        ownerId: user.ownerId,
        description: `Flight request ${scoped!.external_mission_id}: FlytBase flight log archived for mission #${missionId}`,
        actor: actorFromUser(user),
        metadata: { mission_id: missionId, flight_id: parsed.data.flight_id },
      });
      return NextResponse.json({ code: 1, message: 'Flight log archived to S3' });
    }

    // PUSH: notify DCC using already-stored log 
    const storedLog = await getLatestFlightLogForMission(missionId);

    if (!storedLog?.flytbase_flight_id) {
      return NextResponse.json(
        { code: 0, message: 'No archived FlytBase log found for this mission. Archive a log first.' },
        { status: 422 },
      );
    }

    const logUri = `${env.FLYTBASE_URL ?? ''}/v2/flight/report/download/gutma?flightIds=${encodeURIComponent(storedLog.flytbase_flight_id)}`;
    const dcc = await notifyDccLogging(user.ownerId, missionId, logUri);

    logFlightRequestEvent({
      eventType: 'UPDATE',
      requestId: parsed.data.request_id,
      ownerId: user.ownerId,
      description: `Flight request ${scoped!.external_mission_id}: flight log pushed to the client's Control Center (${dcc?.outcome ?? 'unknown'})`,
      actor: actorFromUser(user),
      metadata: { mission_id: missionId, flight_id: storedLog.flytbase_flight_id, dcc_outcome: dcc?.outcome ?? null },
    });

    return NextResponse.json({ code: 1, message: 'Flight log pushed to DCC', dcc });
  } catch (err: any) {
    console.error('[flight-requests/logs] POST error:', err);
    const message = err instanceof Error ? err.message : 'Unknown error';
    if (err?.code === 'MISSION_NOT_FOUND') return apiError(E.NF003, 404);
    if (err?.code === 'MISSION_LOCKED') return apiError(E.BL003, 422);
    if (message.startsWith('No system is present')) {
      return NextResponse.json({ code: 0, message }, { status: 400 });
    }
    return internalError(E.SV001, err);
  }
}
