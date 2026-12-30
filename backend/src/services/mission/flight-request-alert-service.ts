import { actorFromUser, logFlightRequestEvent } from '@/backend/services/mission/flight-request-audit';
import { flightRequestScope } from '@/backend/services/mission/flight-request-pic-service';
import { findScopedFlightRequest } from '@/backend/services/mission/flight-request-service';
import { prisma } from '@/lib/prisma';

export interface FlightRequestAlertUser {
  userId: number;
  ownerId: number;
  role: string;
  clientId?: number | null;
  fullname?: string;
  email?: string;
}

export interface FlightRequestAlert {
  request_id: number;
  external_mission_id: string;
  priority: string | null;
  created_at: string;
}

/**
 * New requests this user has not clicked OK on yet.
 * A PIC is alerted only about their own requests (see flightRequestScope).
 */
export async function listPendingAlerts(user: FlightRequestAlertUser): Promise<FlightRequestAlert[]> {
  const scope = await flightRequestScope(user);
  const rows = await prisma.flight_requests.findMany({
    where: {
      fk_owner_id: user.ownerId,
      dcc_status: 'NEW',
      ...scope,
    },
    select: { request_id: true, external_mission_id: true, priority: true, created_at: true },
    orderBy: { created_at: 'desc' },
  });
  if (rows.length === 0) return [];
  const acked = await prisma.flight_request_alert_ack.findMany({
    where: { fk_user_id: user.userId, fk_request_id: { in: rows.map((r) => r.request_id) } },
    select: { fk_request_id: true },
  });
  const done = new Set(acked.map((a) => a.fk_request_id));
  return rows
    .filter((r) => !done.has(r.request_id))
    .map((r) => ({ ...r, created_at: r.created_at.toISOString() }));
}

/** Stores the OK click once per user. Returns false when the request is not visible to the user. */
export async function acknowledgeAlert(user: FlightRequestAlertUser, requestId: number): Promise<boolean> {
  const request = await findScopedFlightRequest(requestId, user.ownerId, await flightRequestScope(user));
  if (!request) return false;

  const { count } = await prisma.flight_request_alert_ack.createMany({
    data: [{ fk_request_id: requestId, fk_user_id: user.userId, fk_owner_id: user.ownerId, user_email: user.email ?? null }],
    skipDuplicates: true,
  });
  // A repeated click (second browser tab) keeps the first time and is not audited again.
  if (count > 0) {
    logFlightRequestEvent({
      eventType: 'UPDATE',
      requestId,
      ownerId: user.ownerId,
      description: `${user.fullname || `User #${user.userId}`} clicked OK on the new flight request alert for ${request.external_mission_id}`,
      actor: actorFromUser(user),
      metadata: { action: 'alert_ok' },
    });
  }
  return true;
}
