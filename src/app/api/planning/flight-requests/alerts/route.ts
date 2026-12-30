import { acknowledgeAlert, listPendingAlerts } from '@/backend/services/mission/flight-request-alert-service';
import { requireFeatureAccess } from '@/lib/auth/api-auth';
import { apiError, internalError, zodError } from '@/lib/api-error';
import { E } from '@/lib/error-codes';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

const Schema = z.object({ request_id: z.number().int().positive() });

export async function GET() {
  try {
    const { session, error } = await requireFeatureAccess('operation_flight_requests', 'edit');
    if (error) return error;
    return NextResponse.json({ code: 1, items: await listPendingAlerts(session!.user) });
  } catch (err) {
    return internalError(E.SV001, err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { session, error } = await requireFeatureAccess('operation_flight_requests', 'edit');
    if (error) return error;

    const parsed = Schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return zodError(E.VL001, parsed.error);

    const found = await acknowledgeAlert(session!.user, parsed.data.request_id);
    if (!found) return apiError(E.NF021, 404);
    return NextResponse.json({ code: 1 });
  } catch (err) {
    return internalError(E.SV001, err);
  }
}
