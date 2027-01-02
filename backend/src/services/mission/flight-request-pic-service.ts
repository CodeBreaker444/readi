import { prisma } from '@/lib/prisma';
import type { Prisma } from '@prisma/client';
import { after } from 'next/server';
import { logEvent } from '@/backend/services/auditLog/audit-log';
import { logFlightRequestEvent, type FlightRequestActor } from '@/backend/services/mission/flight-request-audit';
import { clientsScheduledWithPic, scheduledPic } from '@/backend/services/mission/flight-request-roster-service';
import { canChangePilot } from '@/lib/auth/pilot-assignment';
import { notify, type NotifyTarget } from '@/backend/services/slot-booking/slot-booking-service';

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
 * A PIC gets only their own, whatever client is attached to their account. Once a mission with a
 * pilot flies the request, that pilot owns it (as the PIC column shows), not the PIC assigned before:
 *  - requests assigned to them, unless another pilot flies the mission,
 *  - requests of a client mapped to them that no other PIC is assigned to and no mission flies,
 *  - requests flown by their mission. While the request is still open, not when the client is mapped
 *    to another PIC: a mapping never takes away older requests.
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
      {
        fk_assigned_pic_id: user.userId,
        OR: [
          { fk_pilot_mission_id: null },
          { pilot_mission: { is: { fk_pilot_user_id: null } } },
          { pilot_mission: { is: { fk_pilot_user_id: user.userId } } },
        ],
      },
      { fk_assigned_pic_id: null, fk_pilot_mission_id: null, fk_client_id: { in: mine } },
      {
        pilot_mission: { is: { fk_pilot_user_id: user.userId } },
        // A request without a client has to be matched separately: NOT IN skips NULL.
        OR: [{ dcc_status: { notIn: OPEN_STATUSES } }, { fk_client_id: null }, { fk_client_id: { notIn: others } }],
      },
    ],
  };
}

/** Notifies (and maps to the client's PIC) a new external request that passed the zone check. */
export function queueNewExternalRequest(requestId: number, ownerId: number): void {
  runAfterResponse(() => handleNewExternalRequest(requestId, ownerId));
}

/** Routes an open request again after its client re-sent it with another start time. */
export function queueRescheduledRequest(requestId: number, ownerId: number): void {
  runAfterResponse(() => handleNewExternalRequest(requestId, ownerId, true));
}

/**
 * External flight requests ↔ pilots (PIC). Internal requests are not touched.
 *
 *  - A new external request notifies the OPMs attached to its client (fallback: the OPMs attached to no client),
 *    who assign a pilot — the pilot is then notified through the mission assignment.
 *  - An OPM can schedule PICs per time slot (see flight-request-roster-service): the request goes to
 *    the PIC of the slot its requested start time (else its arrival time) falls in.
 *  - An OPM can map a client to a single PIC: every external request of that client is
 *    assigned to that pilot, and the pilot and the OPMs are notified.
 */

const ACTION_URL = '/operations/flight-requests';
/** Requests that are still open: mapped when the client's PIC is set. */
const OPEN_STATUSES = ['NEW', 'ACKNOWLEDGED'];

/**
 * OPMs attached to the client (Team personnel). When none is: the OPMs attached to no client,
 * else the admins. An OPM attached to another client cannot see the request, so is never told.
 */
export async function clientOpmTargets(ownerId: number, clientId: number | null): Promise<NotifyTarget[]> {
  const find = (where: Prisma.public_usersWhereInput) =>
    prisma.public_users.findMany({
      where: { fk_owner_id: ownerId, user_active: 'Y', ...where },
      select: { user_id: true, email: true },
    });
  let rows = clientId ? await find({ user_role: 'OPM', fk_client_id: clientId }) : [];
  if (!rows.length) rows = await find({ user_role: 'OPM', fk_client_id: null });
  if (!rows.length) rows = await find({ user_role: 'ADMIN' });
  return rows.map((r) => ({ userId: r.user_id, email: r.email }));
}

/** Stored on the request as `pic_schedule`, to show that a schedule chose the pilot. */
function slotLabel(slot: { roster: string; start: string; end: string }): string {
  return `${slot.roster} ${slot.start}–${slot.end}`;
}

export function displayName(u: { user_id: number; email: string | null; first_name: string | null; last_name: string | null }): string {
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
 * Maps it to the scheduled PIC, else the client's PIC (when set), and notifies the OPMs, and the PIC.
 * With `rescheduled`, the request already exists and its start time changed: it is moved to the PIC
 * of the new time, and the PIC it is taken from is told. Nothing happens when the PIC stays the same.
 * Never throws.
 */
export async function handleNewExternalRequest(requestId: number, ownerId: number, rescheduled = false): Promise<void> {
  try {
    const req = await prisma.flight_requests.findFirst({
      where: { request_id: requestId, fk_owner_id: ownerId },
      select: { external_mission_id: true, fk_client_id: true, start_datetime: true, created_at: true, fk_assigned_pic_id: true, pic_schedule: true },
    });
    if (!req) return;
    const [opms, cname] = await Promise.all([clientOpmTargets(ownerId, req.fk_client_id), clientName(ownerId, req.fk_client_id)]);
    const label = `${req.external_mission_id} (${cname})`;
    const data = { request_id: requestId, client_id: req.fk_client_id };

    const client = req.fk_client_id
      ? await prisma.client.findFirst({ where: { client_id: req.fk_client_id, fk_owner_id: ownerId }, select: { fk_default_pic_id: true } })
      : null;
    const slot = req.fk_client_id
      ? await scheduledPic(ownerId, req.fk_client_id, req.start_datetime ?? req.created_at)
      : null;
    // A scheduled pilot who is no longer active falls back to the client's default pilot.
    const onDuty = slot ? await picTarget(ownerId, slot.picId) : null;
    const pic = onDuty ?? (client?.fk_default_pic_id ? await picTarget(ownerId, client.fk_default_pic_id) : null);
    const reason = onDuty ? `schedule "${slot!.roster}", ${slot!.start}–${slot!.end}` : "client's default pilot";

    const previousId = rescheduled ? req.fk_assigned_pic_id : null;
    const scheduleLabel = onDuty ? slotLabel(slot!) : null;
    const inactiveNote = slot && !onDuty
      ? ` The pilot scheduled for this time ("${slot.roster}", ${slot.start}–${slot.end}) is no longer active: update the PIC schedule.`
      : '';
    if (rescheduled && previousId === (pic?.target.userId ?? null)) {
      // Same pilot, but maybe through another slot.
      if (req.pic_schedule !== scheduleLabel) {
        await prisma.flight_requests.updateMany({
          where: { request_id: requestId, fk_owner_id: ownerId, dcc_status: { in: OPEN_STATUSES } },
          data: { pic_schedule: scheduleLabel },
        });
      }
      return;
    }

    if (previousId) {
      const moved = await prisma.flight_requests.updateMany({
        where: { request_id: requestId, fk_owner_id: ownerId, dcc_status: { in: OPEN_STATUSES }, fk_assigned_pic_id: previousId },
        data: { fk_assigned_pic_id: null, pic_schedule: null, updated_at: new Date() },
      });
      if (moved.count === 0) return;
      logFlightRequestEvent({
        eventType: 'UPDATE',
        requestId,
        ownerId,
        description: `Flight request ${label}: PIC unassigned (the client changed the start time)`,
        metadata: { previous_pic_id: previousId, source: 'start_time_changed' },
      });
      const previous = await picTarget(ownerId, previousId);
      if (previous) {
        await notify(ownerId, [previous.target], 'Flight request no longer assigned to you',
          `The client changed the start time of flight request ${label}: it is no longer assigned to you.`,
          { event: 'flight_request.assigned_to_you', actionUrl: ACTION_URL, data });
      }
    }

    if (!pic) {
      await notify(ownerId, opms, 'New flight request',
        `Flight request ${label} was received. Assign a pilot to it.${inactiveNote}`,
        { event: 'flight_request.received', actionUrl: ACTION_URL, data });
      return;
    }

    // Only while still open: a request denied or cancelled meanwhile is left alone.
    const assigned = await prisma.flight_requests.updateMany({
      where: { request_id: requestId, fk_owner_id: ownerId, dcc_status: { in: OPEN_STATUSES } },
      data: { fk_assigned_pic_id: pic.target.userId, pic_schedule: scheduleLabel, updated_at: new Date() },
    });
    if (assigned.count === 0) return;
    logFlightRequestEvent({
      eventType: 'UPDATE',
      requestId,
      ownerId,
      description: `Flight request ${label} automatically assigned to PIC ${pic.name} (${reason})`,
      metadata: { pic_id: pic.target.userId, client_id: req.fk_client_id, source: onDuty ? 'roster' : 'client_default_pic' },
    });
    await Promise.all([
      notify(ownerId, opms, 'Flight request assigned to a pilot',
        `Flight request ${label} was received and assigned to ${pic.name}.${inactiveNote}`,
        { event: 'flight_request.pic_assigned', actionUrl: ACTION_URL, data }),
      notify(ownerId, [pic.target], 'Flight request assigned to you',
        `Flight request ${label} was assigned to you.`,
        { event: 'flight_request.assigned_to_you', actionUrl: ACTION_URL, data }),
    ]);
  } catch (err) {
    console.error('[flight-request pic] notification failed for request', requestId, err);
  }
}

/**
 * Called after a request was linked to an existing mission: when the client has a PIC scheduled for
 * the request's time, that PIC becomes the pilot of the mission. The new pilot and the one replaced
 * are notified in the app and by email.
 * Only a PLANNED mission is changed (never one that is flying), and a PIC can never set another pilot.
 * Never throws: the link is already saved. Returns the new pilot's name when the pilot changed.
 */
export async function applyScheduledPicToMission(params: {
  requestId: number;
  missionId: number;
  ownerId: number;
  user: { userId: number; role: string; fullname?: string; email?: string };
}): Promise<string | null> {
  const { requestId, missionId, ownerId, user } = params;
  try {
    const [req, mission] = await Promise.all([
      prisma.flight_requests.findFirst({
        where: { request_id: requestId, fk_owner_id: ownerId, fk_pilot_mission_id: missionId },
        select: { external_mission_id: true, fk_client_id: true, start_datetime: true, created_at: true, fk_assigned_pic_id: true, pic_schedule: true },
      }),
      prisma.pilot_mission.findFirst({
        where: { pilot_mission_id: missionId, fk_owner_id: ownerId },
        select: { mission_code: true, status_name: true, fk_pilot_user_id: true, mission_metadata: true },
      }),
    ]);
    if (!req?.fk_client_id || mission?.status_name !== 'PLANNED') return null;

    const slot = await scheduledPic(ownerId, req.fk_client_id, req.start_datetime ?? req.created_at);
    const pic = slot ? await picTarget(ownerId, slot.picId) : null;
    if (!slot || !pic) return null;
    const picId = pic.target.userId;
    const oldPilotId = mission.fk_pilot_user_id;
    if (!canChangePilot(user, picId, oldPilotId)) return null;

    const pilotChanged = oldPilotId !== picId;
    if (pilotChanged) {
      // The new pilot can no longer be one of the mission's visual observers.
      const meta = mission.mission_metadata as { visual_observers?: { user_id: number }[] } | null;
      const observers = meta?.visual_observers;
      const wasObserver = Array.isArray(observers) && observers.some((o) => o.user_id === picId);
      // Checked again: not when the mission started or got another pilot meanwhile.
      const updated = await prisma.pilot_mission.updateMany({
        where: { pilot_mission_id: missionId, fk_owner_id: ownerId, status_name: 'PLANNED', fk_pilot_user_id: oldPilotId },
        data: {
          fk_pilot_user_id: picId,
          updated_at: new Date(),
          ...(wasObserver
            ? { mission_metadata: { ...meta, visual_observers: observers.filter((o) => o.user_id !== picId) } as Prisma.InputJsonValue }
            : {}),
        },
      });
      if (updated.count === 0) return null;
    }
    const requestPicId = req.fk_assigned_pic_id;
    const scheduleLabel = slotLabel(slot);
    if (requestPicId !== picId || req.pic_schedule !== scheduleLabel) {
      await prisma.flight_requests.updateMany({
        where: { request_id: requestId, fk_owner_id: ownerId, fk_pilot_mission_id: missionId },
        data: { fk_assigned_pic_id: picId, pic_schedule: scheduleLabel, updated_at: new Date() },
      });
    }
    if (!pilotChanged && requestPicId === picId) return null;

    const code = mission.mission_code ?? `#${missionId}`;
    const actor: FlightRequestActor = { userId: user.userId, userName: user.fullname, userEmail: user.email, userRole: user.role };
    const metadata = { mission_id: missionId, pic_id: picId, previous_pilot_id: oldPilotId, previous_pic_id: requestPicId, source: 'roster' };
    const why = `schedule "${slot.roster}", ${slot.start}–${slot.end}`;
    logFlightRequestEvent({
      eventType: 'UPDATE',
      requestId,
      ownerId,
      description: `Flight request ${req.external_mission_id}: PIC ${pic.name} set on linking to mission ${code} (${why})`,
      actor,
      metadata,
    });
    if (pilotChanged) {
      logEvent({
        eventType: 'UPDATE',
        entityType: 'operation',
        entityId: missionId,
        description: `Pilot of mission ${code} changed to ${pic.name} on linking flight request ${req.external_mission_id} (${why})`,
        ownerId,
        ...actor,
        metadata,
      });
    }

    runAfterResponse(async () => {
      const data = { request_id: requestId, mission_id: missionId, client_id: req.fk_client_id };
      const opts = { event: 'flight_request.assigned_to_you', actionUrl: ACTION_URL, data };
      const losing = [...new Set([pilotChanged ? oldPilotId : null, requestPicId])]
        .filter((id): id is number => id != null && id !== picId);
      // Any role: the pilot of a mission is not always a PIC.
      const replaced = losing.length
        ? await prisma.public_users.findMany({
            where: { user_id: { in: losing }, fk_owner_id: ownerId, user_active: 'Y' },
            select: { user_id: true, email: true },
          })
        : [];
      const target = (u: { user_id: number; email: string | null }): NotifyTarget => ({ userId: u.user_id, email: u.email });
      const oldPilots = replaced.filter((u) => pilotChanged && u.user_id === oldPilotId).map(target);
      const oldRequestPics = replaced.filter((u) => !(pilotChanged && u.user_id === oldPilotId)).map(target);
      await Promise.all([
        notify(ownerId, [pic.target], 'Mission assigned to you',
          `You are the pilot of mission ${code}, linked to flight request ${req.external_mission_id}, as set by the PIC schedule.`, opts),
        notify(ownerId, oldPilots, 'Mission no longer assigned to you',
          `Mission ${code} was linked to flight request ${req.external_mission_id} and is now assigned to ${pic.name}, as set by the PIC schedule.`, opts),
        notify(ownerId, oldRequestPics, 'Flight request no longer assigned to you',
          `Flight request ${req.external_mission_id} is now assigned to ${pic.name}, as set by the PIC schedule.`, opts),
      ]);
    });
    return pilotChanged ? pic.name : null;
  } catch (err) {
    console.error('[flight-request pic] scheduled pilot not applied to mission', missionId, err);
    return null;
  }
}

/**
 * Keeps the requests of these missions with the pilot who flies them, after a mission was created or
 * linked, or its pilot changed. The PIC a request is taken from is notified in the app and by email.
 * Never throws: the mission is already saved.
 */
export async function giveRequestsToMissionPilot(ownerId: number, missionIds: number[], byUserId?: number | null): Promise<void> {
  try {
    const requests = await prisma.flight_requests.findMany({
      where: {
        fk_owner_id: ownerId,
        fk_pilot_mission_id: { in: missionIds },
        dcc_status: { in: ['ASSIGNED', 'IN_PROGRESS'] },
        pilot_mission: { is: { fk_pilot_user_id: { not: null } } },
      },
      select: {
        request_id: true, external_mission_id: true, fk_client_id: true, fk_assigned_pic_id: true, fk_pilot_mission_id: true,
        pilot_mission: { select: { mission_code: true, fk_pilot_user_id: true } },
      },
    });
    const moved = requests.filter((r) => r.pilot_mission!.fk_pilot_user_id !== r.fk_assigned_pic_id);
    if (!moved.length) return;
    const ids = new Set(moved.flatMap((r) => [r.pilot_mission!.fk_pilot_user_id, r.fk_assigned_pic_id]));
    const users = await prisma.public_users.findMany({
      where: { user_id: { in: [...ids].filter((id): id is number => id != null) }, fk_owner_id: ownerId },
      select: { user_id: true, email: true, first_name: true, last_name: true, user_active: true },
    });
    const userOf = new Map(users.map((u) => [u.user_id, u]));

    for (const r of moved) {
      const pilotId = r.pilot_mission!.fk_pilot_user_id!;
      const previousId = r.fk_assigned_pic_id;
      const updated = await prisma.flight_requests.updateMany({
        where: { request_id: r.request_id, fk_owner_id: ownerId, fk_pilot_mission_id: r.fk_pilot_mission_id, fk_assigned_pic_id: previousId },
        data: { fk_assigned_pic_id: pilotId, pic_schedule: null, updated_at: new Date() },
      });
      if (updated.count === 0 || previousId == null) continue;
      const pilot = userOf.get(pilotId);
      const pilotName = pilot ? displayName(pilot) : 'another pilot';
      const code = r.pilot_mission!.mission_code ?? `#${r.fk_pilot_mission_id}`;
      logFlightRequestEvent({
        eventType: 'UPDATE',
        requestId: r.request_id,
        ownerId,
        description: `Flight request ${r.external_mission_id} moved to ${pilotName}, the pilot of mission ${code}`,
        actor: byUserId ? { userId: byUserId } : undefined,
        metadata: { mission_id: r.fk_pilot_mission_id, pic_id: pilotId, previous_pic_id: previousId, source: 'mission_pilot' },
      });
      const previous = userOf.get(previousId);
      if (previous?.user_active !== 'Y') continue;
      runAfterResponse(() => notify(ownerId, [{ userId: previousId, email: previous.email }], 'Flight request no longer assigned to you',
        `Flight request ${r.external_mission_id} is now assigned to ${pilotName}, the pilot of mission ${code}.`,
        { event: 'flight_request.assigned_to_you', actionUrl: ACTION_URL, data: { request_id: r.request_id, mission_id: r.fk_pilot_mission_id, client_id: r.fk_client_id } }));
    }
  } catch (err) {
    console.error('[flight-request pic] requests not moved to the pilot of missions', missionIds, err);
  }
}

/** Warns the OPMs of every client whose PIC schedule still uses a pilot who was deactivated or deleted. Never throws. */
export async function warnSchedulesOfInactivePic(ownerId: number, picId: number, picName: string): Promise<void> {
  try {
    const clients = await clientsScheduledWithPic(ownerId, picId);
    for (const [clientId, rosters] of clients) {
      const [opms, cname] = await Promise.all([clientOpmTargets(ownerId, clientId), clientName(ownerId, clientId)]);
      const names = rosters.map((n) => `"${n}"`).join(', ');
      runAfterResponse(() => notify(ownerId, opms, 'PIC schedule needs a new pilot',
        `${picName} is no longer active but is still in the PIC schedule of ${cname} (${names}). Until you choose another pilot, requests in those slots go to the client's fixed pilot, or wait for you to assign one.`,
        { event: 'flight_request.pic_assigned', actionUrl: ACTION_URL, warning: true, data: { client_id: clientId, pic_id: picId } }));
    }
  } catch (err) {
    console.error('[flight-request pic] inactive pilot warning failed for user', picId, err);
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
        // Only what the mapping assigned: requests given to a pilot by a schedule stay with them.
        : { fk_assigned_pic_id: client.fk_default_pic_id ?? -1, pic_schedule: null }),
    },
    select: { request_id: true, external_mission_id: true, fk_assigned_pic_id: true },
  });

  let mapped = 0;
  if (affected.length) {
    // The status is checked again: a request that moved on (linked, denied, cancelled) meanwhile is not touched.
    const res = await prisma.flight_requests.updateMany({
      where: { request_id: { in: affected.map((r) => r.request_id) }, dcc_status: { in: OPEN_STATUSES } },
      data: { fk_assigned_pic_id: pic ? pic.target.userId : null, pic_schedule: null, updated_at: new Date() },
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
