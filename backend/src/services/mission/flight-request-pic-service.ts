import { prisma } from '@/lib/prisma';
import type { Prisma } from '@prisma/client';
import { after } from 'next/server';
import { logEvent } from '@/backend/services/auditLog/audit-log';
import { logFlightRequestEvent, type FlightRequestActor } from '@/backend/services/mission/flight-request-audit';
import { managerTargets, notify, type NotifyTarget } from '@/backend/services/slot-booking/slot-booking-service';

/**
 * Runs a notification task once the response is sent, without delaying it (a DCC retries on timeout).
 * `after` keeps a serverless function alive for the task; outside a request (scripts, tests) it just runs.
 */
function runAfterResponse(task: () => Promise<void>): void {
  try {
    after(task);
  } catch {
    void task();
  }
}

/** Roles that see and manage every client's flight requests, even when a client is attached to them. */
const ALL_CLIENTS_ROLES = ['ADMIN', 'SUPERADMIN'];

/**
 * The client a user's flight request access is limited to: the client attached to them
 * (Team personnel), or null for no limit (no client attached, or Admin / Superadmin).
 */
export function flightRequestClientScope(user: { role: string; clientId?: number | null }): number | null {
  if (ALL_CLIENTS_ROLES.includes(user.role)) return null;
  return user.clientId || null;
}

/**
 * Filter for the external flight requests a user may see and act on.
 * A PIC gets only their own, whatever client is attached to their account:
 *  - requests assigned to them,
 *  - requests of a client mapped to them that no other PIC is assigned to and no mission flies,
 *  - requests flown by their mission, unless another PIC is assigned or the client is mapped to another PIC.
 * Every other role is limited by flightRequestClientScope.
 */
export async function flightRequestScope(user: {
  userId: number;
  ownerId: number;
  role: string;
  clientId?: number | null;
}): Promise<Prisma.flight_requestsWhereInput> {
  if (user.role !== 'PIC') {
    const clientId = flightRequestClientScope(user);
    return clientId ? { fk_client_id: clientId } : {};
  }
  // A mapped PIC who is no longer active counts as unmapped, as in listClientPicMappings.
  const activePics = await prisma.public_users.findMany({
    where: { fk_owner_id: user.ownerId, user_active: 'Y', user_role: 'PIC' },
    select: { user_id: true },
  });
  const mapped = await prisma.client.findMany({
    where: { fk_owner_id: user.ownerId, fk_default_pic_id: { in: activePics.map((p) => p.user_id) } },
    select: { client_id: true, fk_default_pic_id: true },
  });
  const mine = mapped.filter((c) => c.fk_default_pic_id === user.userId).map((c) => c.client_id);
  const others = mapped.filter((c) => c.fk_default_pic_id !== user.userId).map((c) => c.client_id);
  return {
    OR: [
      { fk_assigned_pic_id: user.userId },
      { fk_assigned_pic_id: null, fk_pilot_mission_id: null, fk_client_id: { in: mine } },
      {
        fk_assigned_pic_id: null,
        pilot_mission: { is: { fk_pilot_user_id: user.userId } },
        // A request without a client has to be matched separately: NOT IN skips NULL.
        OR: [{ fk_client_id: null }, { fk_client_id: { notIn: others } }],
      },
    ],
  };
}

/** Notifies (and maps to the client's PIC) a new external request that passed the zone check. */
export function queueNewExternalRequest(requestId: number, ownerId: number): void {
  runAfterResponse(() => handleNewExternalRequest(requestId, ownerId));
}

/**
 * External flight requests ↔ pilots (PIC). Internal requests are not touched.
 *
 *  - A new external request notifies the OPMs attached to its client (fallback: every OPM),
 *    who assign a pilot — the pilot is then notified through the mission assignment.
 *  - An OPM can map a client to a single PIC: every external request of that client is
 *    assigned to that pilot, and the pilot and the OPMs are notified.
 */

const ACTION_URL = '/operations/flight-requests';
/** Requests that are still open: mapped when the client's PIC is set. */
const OPEN_STATUSES = ['NEW', 'ACKNOWLEDGED'];

/** OPMs attached to the client (Team personnel); every OPM of the company when none is. */
export async function clientOpmTargets(ownerId: number, clientId: number | null): Promise<NotifyTarget[]> {
  if (clientId) {
    const rows = await prisma.public_users.findMany({
      where: { fk_owner_id: ownerId, fk_client_id: clientId, user_active: 'Y', user_role: 'OPM' },
      select: { user_id: true, email: true },
    });
    if (rows.length) return rows.map((r) => ({ userId: r.user_id, email: r.email }));
  }
  return managerTargets(ownerId);
}

function displayName(u: { user_id: number; email: string | null; first_name: string | null; last_name: string | null }): string {
  return [u.first_name, u.last_name].filter(Boolean).join(' ') || u.email || `#${u.user_id}`;
}

async function picTarget(ownerId: number, picId: number): Promise<{ target: NotifyTarget; name: string } | null> {
  const u = await prisma.public_users.findFirst({
    where: { user_id: picId, fk_owner_id: ownerId, user_active: 'Y', user_role: 'PIC' },
    select: { user_id: true, email: true, first_name: true, last_name: true },
  });
  return u ? { target: { userId: u.user_id, email: u.email }, name: displayName(u) } : null;
}

async function clientName(ownerId: number, clientId: number | null): Promise<string> {
  if (!clientId) return 'a client';
  const c = await prisma.client.findFirst({ where: { client_id: clientId, fk_owner_id: ownerId }, select: { client_name: true } });
  return c?.client_name ?? 'a client';
}

/**
 * Called for a newly received external request that passed the zone check.
 * Maps it to the client's PIC (when set) and notifies the OPMs, and the PIC.
 * Never throws.
 */
export async function handleNewExternalRequest(requestId: number, ownerId: number): Promise<void> {
  try {
    const req = await prisma.flight_requests.findFirst({
      where: { request_id: requestId, fk_owner_id: ownerId },
      select: { external_mission_id: true, fk_client_id: true },
    });
    if (!req) return;
    const [opms, cname] = await Promise.all([clientOpmTargets(ownerId, req.fk_client_id), clientName(ownerId, req.fk_client_id)]);
    const label = `${req.external_mission_id} (${cname})`;
    const data = { request_id: requestId, client_id: req.fk_client_id };

    const client = req.fk_client_id
      ? await prisma.client.findFirst({ where: { client_id: req.fk_client_id, fk_owner_id: ownerId }, select: { fk_default_pic_id: true } })
      : null;
    const pic = client?.fk_default_pic_id ? await picTarget(ownerId, client.fk_default_pic_id) : null;

    if (!pic) {
      await notify(ownerId, opms, 'New flight request',
        `Flight request ${label} was received. Assign a pilot to it.`,
        { event: 'flight_request.received', actionUrl: ACTION_URL, data });
      return;
    }

    // Only while still open: a request denied or cancelled meanwhile is left alone.
    const assigned = await prisma.flight_requests.updateMany({
      where: { request_id: requestId, fk_owner_id: ownerId, dcc_status: { in: OPEN_STATUSES } },
      data: { fk_assigned_pic_id: pic.target.userId, updated_at: new Date() },
    });
    if (assigned.count === 0) return;
    logFlightRequestEvent({
      eventType: 'UPDATE',
      requestId,
      ownerId,
      description: `Flight request ${label} automatically assigned to PIC ${pic.name} (client's default pilot)`,
      metadata: { pic_id: pic.target.userId, client_id: req.fk_client_id, source: 'client_default_pic' },
    });
    await Promise.all([
      notify(ownerId, opms, 'Flight request assigned to a pilot',
        `Flight request ${label} was received and assigned to ${pic.name}.`,
        { event: 'flight_request.pic_assigned', actionUrl: ACTION_URL, data }),
      notify(ownerId, [pic.target], 'Flight request assigned to you',
        `Flight request ${label} was assigned to you.`,
        { event: 'flight_request.assigned_to_you', actionUrl: ACTION_URL, data }),
    ]);
  } catch (err) {
    console.error('[flight-request pic] notification failed for request', requestId, err);
  }
}

export interface ClientPicMapping {
  client_id: number;
  client_name: string;
  pic_id: number | null;
  pic_name: string | null;
}

/** `onlyClientId`: a user attached to a client manages only that client. */
export async function listClientPicMappings(ownerId: number, onlyClientId?: number | null) {
  const [clients, pics] = await Promise.all([
    prisma.client.findMany({
      where: { fk_owner_id: ownerId, client_active: 'Y', ...(onlyClientId ? { client_id: onlyClientId } : {}) },
      select: { client_id: true, client_name: true, fk_default_pic_id: true },
      orderBy: { client_name: 'asc' },
    }),
    prisma.public_users.findMany({
      where: { fk_owner_id: ownerId, user_active: 'Y', user_role: 'PIC' },
      select: { user_id: true, first_name: true, last_name: true, email: true },
      orderBy: { first_name: 'asc' },
    }),
  ]);
  const picName = new Map(pics.map((p) => [p.user_id, displayName(p)]));
  return {
    clients: clients.map<ClientPicMapping>((c) => ({
      client_id: c.client_id,
      client_name: c.client_name,
      // A mapped PIC who is no longer active counts as unmapped.
      pic_id: c.fk_default_pic_id && picName.has(c.fk_default_pic_id) ? c.fk_default_pic_id : null,
      pic_name: c.fk_default_pic_id ? picName.get(c.fk_default_pic_id) ?? null : null,
    })),
    pics: pics.map((p) => ({ user_id: p.user_id, name: picName.get(p.user_id)! })),
  };
}

export class ClientPicError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

/**
 * Maps all external requests of a client to one PIC (or clears the mapping with `picId = null`).
 * Open requests received so far are mapped too; the PIC and the client's OPMs are notified.
 */
export async function setClientDefaultPic(
  ownerId: number,
  clientId: number,
  picId: number | null,
  by: { userId: number; name?: string; email?: string; role?: string; clientId?: number | null },
): Promise<{ mapped: number }> {
  const client = await prisma.client.findFirst({
    where: { client_id: clientId, fk_owner_id: ownerId },
    select: { client_name: true, client_active: true, fk_default_pic_id: true },
  });
  if (!client) throw new ClientPicError('Client not found.', 404);
  if (by.clientId && by.clientId !== clientId) throw new ClientPicError('You can only manage the pilot of your own client.', 403);
  if (picId && client.client_active !== 'Y') throw new ClientPicError('A pilot cannot be assigned to an inactive client.', 422);

  const pic = picId ? await picTarget(ownerId, picId) : null;
  if (picId && !pic) throw new ClientPicError('The pilot must be an active PIC of your company.', 422);

  await prisma.client.update({ where: { client_id: clientId }, data: { fk_default_pic_id: picId, updated_at: new Date() } });

  // Open requests whose PIC changes, listed first so each one gets its own audit entry.
  const affected = await prisma.flight_requests.findMany({
    where: {
      fk_owner_id: ownerId,
      fk_client_id: clientId,
      dcc_status: { in: OPEN_STATUSES },
      ...(pic
        ? { OR: [{ fk_assigned_pic_id: null }, { fk_assigned_pic_id: { not: pic.target.userId } }] }
        : { fk_assigned_pic_id: { not: null } }),
    },
    select: { request_id: true, external_mission_id: true, fk_assigned_pic_id: true },
  });

  let mapped = 0;
  if (affected.length) {
    // The status is checked again: a request that moved on (linked, denied, cancelled) meanwhile is not touched.
    const res = await prisma.flight_requests.updateMany({
      where: { request_id: { in: affected.map((r) => r.request_id) }, dcc_status: { in: OPEN_STATUSES } },
      data: { fk_assigned_pic_id: pic ? pic.target.userId : null, updated_at: new Date() },
    });
    mapped = pic ? res.count : 0;
  }

  logEvent({
    eventType: 'UPDATE',
    entityType: 'client',
    entityId: clientId,
    description: pic
      ? `Client ${client.client_name}: external flight requests mapped to PIC ${pic.name}`
      : `Client ${client.client_name}: external flight request PIC mapping removed`,
    userId: by.userId,
    userName: by.name,
    userEmail: by.email,
    userRole: by.role,
    ownerId,
    metadata: {
      pic_id: picId,
      previous_pic_id: client.fk_default_pic_id,
      mapped_requests: mapped,
      request_ids: affected.map((r) => r.request_id),
    },
  });

  const actor: FlightRequestActor = { userId: by.userId, userName: by.name, userEmail: by.email, userRole: by.role };
  for (const r of affected) {
    logFlightRequestEvent({
      eventType: 'UPDATE',
      requestId: r.request_id,
      ownerId,
      description: pic
        ? `Flight request ${r.external_mission_id} assigned to PIC ${pic.name} (client ${client.client_name} mapped to this pilot)`
        : `Flight request ${r.external_mission_id}: PIC unassigned (client ${client.client_name} PIC mapping removed)`,
      actor,
      metadata: { pic_id: picId, previous_pic_id: r.fk_assigned_pic_id, client_id: clientId, source: 'client_pic_mapping' },
    });
  }

  const previousPicId = client.fk_default_pic_id;
  if (previousPicId !== picId) {
    const data = { client_id: clientId };
    // The pilot the client was mapped to before (still an active PIC): told the requests are no longer theirs.
    const previous = previousPicId ? await picTarget(ownerId, previousPicId) : null;
    const opms = pic ? await clientOpmTargets(ownerId, clientId) : [];
    const openText = mapped > 0 ? ` ${mapped} open request${mapped === 1 ? ' was' : 's were'} assigned now.` : '';
    runAfterResponse(async () => {
      await Promise.all([
        pic && notify(ownerId, opms, 'Client mapped to a pilot',
          `All external flight requests of ${client.client_name} are now assigned to ${pic.name}.${openText}`,
          { event: 'flight_request.pic_assigned', actionUrl: ACTION_URL, data }),
        pic && notify(ownerId, [pic.target], 'Flight requests assigned to you',
          `All external flight requests of ${client.client_name} are now assigned to you.${openText}`,
          { event: 'flight_request.assigned_to_you', actionUrl: ACTION_URL, data }),
        previous && notify(ownerId, [previous.target], 'Flight requests no longer assigned to you',
          pic
            ? `External flight requests of ${client.client_name} are no longer assigned to you: they are now assigned to ${pic.name}.`
            : `External flight requests of ${client.client_name} are no longer assigned to you: the OPM assigns a pilot to each request.`,
          { event: 'flight_request.assigned_to_you', actionUrl: ACTION_URL, data }),
      ]);
    });
  }

  return { mapped };
}
