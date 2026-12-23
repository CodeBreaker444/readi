import { listFlightRequests } from '@/backend/services/mission/flight-request-service';
import { flightRequestClientScope } from '@/backend/services/mission/flight-request-pic-service';
import { requireFeatureView } from '@/lib/auth/api-auth';
import { internalError } from '@/lib/api-error';
import { E } from '@/lib/error-codes';
import { NextRequest, NextResponse } from 'next/server';

export async function POST(req: NextRequest) {
  try {
    const { session, error } = await requireFeatureView('operation_flight_requests');
    if (error) return error;

    const body = await req.json().catch(() => ({}));
    const status = body?.status ?? 'ALL';

    const items = await listFlightRequests(session!.user.ownerId, status, flightRequestClientScope(session!.user));
    return NextResponse.json({ code: 1, items, dataRows: items.length });
  } catch (err) {
    return internalError(E.SV001, err);
  }
}
