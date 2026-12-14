import { notifyDccAcceptance, notifyDccAcceptanceForMission } from '@/backend/services/mission/dcc-callback-service';
import type { DccCallbackResult } from '@/types/dcc-callback';
import { assignFlightRequest } from '@/backend/services/mission/flight-request-service';
import { requireFeatureAccess } from '@/lib/auth/api-auth';
import { internalError, zodError } from '@/lib/api-error';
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

    const body = await req.json();
    const parsed = Schema.safeParse(body);
    if (!parsed.success) {
      return zodError(E.VL001, parsed.error);
    }

    const assigned = await assignFlightRequest(
      parsed.data.request_id,
      session!.user.ownerId,
      session!.user.userId,
      parsed.data.planning_id,
    );
    if (!assigned) {
      return NextResponse.json(
        { code: 0, error: parsed.data.planning_id ? 'Only new or acknowledged flight requests can be assigned.' : 'Only new flight requests can be acknowledged.' },
        { status: 409 },
      );
    }

    let dcc: DccCallbackResult | undefined;
    if (parsed.data.planning_id) {
      dcc = await notifyDccAcceptance(
        session!.user.ownerId,
        parsed.data.planning_id,
        undefined,
        parsed.data.mission_planning_id,
        parsed.data.request_id,
      );
    } else {
      dcc = await notifyDccAcceptanceForMission(session!.user.ownerId, parsed.data.request_id, null);
    }

    return NextResponse.json({ code: 1, message: 'Flight request updated', ...(dcc ? { dcc } : {}) });
  } catch (err) {
    return internalError(E.SV001, err);
  }
}
