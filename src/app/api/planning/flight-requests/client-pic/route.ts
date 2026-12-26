import {
  ClientPicError,
  flightRequestClientScope,
  listClientPicMappings,
  setClientDefaultPic,
} from '@/backend/services/mission/flight-request-pic-service';
import { apiError, internalError, zodError } from '@/lib/api-error';
import { requireFeatureAccess, requireFeatureView } from '@/lib/auth/api-auth';
import { E } from '@/lib/error-codes';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

const MANAGER_ROLES = ['OPM', 'ADMIN', 'SUPERADMIN'];

const Schema = z.object({
  client_id: z.number().int().positive(),
  /** null removes the mapping. */
  pic_id: z.number().int().positive().nullable(),
});

/** Clients with their mapped PIC, and the company's PICs. */
export async function GET() {
  try {
    const { session, error } = await requireFeatureView('operation_flight_requests');
    if (error) return error;
    if (!MANAGER_ROLES.includes(session!.user.role)) return apiError(E.PX006, 403);

    const data = await listClientPicMappings(session!.user.ownerId, flightRequestClientScope(session!.user));
    return NextResponse.json({ code: 1, ...data });
  } catch (err) {
    return internalError(E.SV001, err);
  }
}

/** Maps every external flight request of a client to a single PIC. */
export async function POST(req: NextRequest) {
  try {
    const { session, error } = await requireFeatureAccess('operation_flight_requests', 'edit');
    if (error) return error;
    if (!MANAGER_ROLES.includes(session!.user.role)) return apiError(E.PX006, 403);

    const parsed = Schema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return zodError(E.VL001, parsed.error);

    const u = session!.user;
    const result = await setClientDefaultPic(u.ownerId, parsed.data.client_id, parsed.data.pic_id, {
      userId: u.userId,
      name: u.fullname,
      email: u.email,
      role: u.role,
      clientId: flightRequestClientScope(u),
    });
    return NextResponse.json({ code: 1, ...result });
  } catch (err) {
    if (err instanceof ClientPicError) return NextResponse.json({ code: 0, error: err.message }, { status: err.status });
    return internalError(E.SV001, err);
  }
}
