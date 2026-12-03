import { getFlightLogWaypoints } from '@/backend/services/operation/flight-log-service';
import { requirePermission } from '@/lib/auth/api-auth';
import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  try {
    const { session, error } = await requirePermission('view_operations');
    if (error) return error;

    const missionId = Number(req.nextUrl.searchParams.get('mission_id'));
    if (!missionId || missionId <= 0) {
      return NextResponse.json({ code: 0, message: 'mission_id is required' }, { status: 400 });
    }

    const result = await getFlightLogWaypoints(missionId, session!.user.ownerId);
    return NextResponse.json({ code: 1, data: result });
  } catch (err: any) {
    if (err?.code === 'MISSION_NOT_FOUND') {
      return NextResponse.json({ code: 0, message: 'Mission not found' }, { status: 404 });
    }
    console.error('[flight-logs/waypoints] GET error:', err);
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json({ code: 0, message }, { status: 500 });
  }
}
