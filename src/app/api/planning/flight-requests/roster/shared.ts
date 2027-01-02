import { RosterError, type RosterActor } from '@/backend/services/mission/flight-request-roster-service';
import { flightRequestClientScope } from '@/backend/services/mission/flight-request-pic-service';
import { apiError, internalError } from '@/lib/api-error';
import { requireFeatureAccess, requireFeatureView } from '@/lib/auth/api-auth';
import { E } from '@/lib/error-codes';
import { TIME_RE } from '@/lib/flight-request-roster';
import { NextResponse } from 'next/server';
import { z } from 'zod';

const MANAGER_ROLES = ['OPM', 'ADMIN', 'SUPERADMIN'];

export const RosterSchema = z.object({
  name: z.string().trim().min(1).max(100),
  slots: z.array(z.object({
    start: z.string().regex(TIME_RE),
    end: z.string().regex(TIME_RE),
    pic_id: z.number().int().positive(),
  })).min(1).max(48),
});

/** Runs a handler for an OPM-level user; `edit` also requires edit access to flight requests. */
export async function asManager(
  mode: 'view' | 'edit',
  handler: (ownerId: number, actor: RosterActor) => Promise<object | void>,
) {
  try {
    const { session, error } = mode === 'edit'
      ? await requireFeatureAccess('operation_flight_requests', 'edit')
      : await requireFeatureView('operation_flight_requests');
    if (error) return error;
    const u = session!.user;
    if (!MANAGER_ROLES.includes(u.role)) return apiError(E.PX006, 403);

    const data = await handler(u.ownerId, {
      userId: u.userId,
      name: u.fullname,
      email: u.email,
      role: u.role,
      clientId: flightRequestClientScope(u),
    });
    return NextResponse.json({ code: 1, ...data });
  } catch (err) {
    if (err instanceof RosterError) return NextResponse.json({ code: 0, error: err.message }, { status: err.status });
    return internalError(E.SV001, err);
  }
}

/** Positive integer route id, else a 404. */
export function routeId(value: string): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new RosterError('Not found.', 404);
  return id;
}
