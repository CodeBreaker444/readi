import { prisma } from '@/lib/prisma';
import type { Prisma } from '@prisma/client';
import { logEvent } from '@/backend/services/auditLog/audit-log';
import {
  addDays, findClash, findOverlap, isValidSlot, isValidTimezone, slotAt,
  type RosterPeriod, type RosterSlot,
} from '@/lib/flight-request-roster';

/**
 * Scheduled PIC assignment of external flight requests.
 * A roster is a saved set of time slots with one PIC each; a schedule applies it to a client
 * over a date range. A client never has two PICs for the same moment.
 */

export class RosterError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export interface RosterActor {
  userId: number;
  name?: string;
  email?: string;
  role?: string;
  /** Set for a user attached to a client: they manage only that client. */
  clientId?: number | null;
}

type Tx = Prisma.TransactionClient;

const isoDate = (d: Date) => d.toISOString().slice(0, 10);
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
/** A schedule that ended before this is over in every timezone. */
const yesterday = () => asDate(addDays(isoDate(new Date()), -1));
const readSlots = (value: Prisma.JsonValue) => value as unknown as RosterSlot[];

function periodOf(s: { start_date: Date; end_date: Date; weekdays: number[] }): RosterPeriod {
  return { startDate: isoDate(s.start_date), endDate: isoDate(s.end_date), weekdays: s.weekdays };
}

/** Serialises roster writes of one company, so two OPMs cannot both pass the conflict check. */
function locked<T>(ownerId: number, write: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(64, ${ownerId}::int)`;
    return write(tx);
  });
}

function audit(ownerId: number, by: RosterActor, eventType: 'CREATE' | 'UPDATE' | 'DELETE', entityId: number, description: string, metadata?: Record<string, unknown>) {
  logEvent({
    eventType,
    entityType: 'flight_request_roster',
    entityId,
    description,
    ownerId,
    userId: by.userId,
    userName: by.name,
    userEmail: by.email,
    userRole: by.role,
    metadata,
  });
}

/** Throws when the client already has a PIC scheduled for any moment of these slots and days. */
async function assertFree(
  tx: Tx,
  ownerId: number,
  clientId: number,
  candidate: RosterPeriod & { timezone: string; slots: RosterSlot[] },
  ignoreRosterId?: number,
): Promise<void> {
  const others = await tx.flight_request_roster_schedule.findMany({
    where: {
      fk_owner_id: ownerId,
      fk_client_id: clientId,
      // One day of margin: dates in different timezones can touch the same moment.
      start_date: { lte: asDate(addDays(candidate.endDate, 1)) },
      end_date: { gte: asDate(addDays(candidate.startDate, -1)) },
      ...(ignoreRosterId ? { fk_roster_id: { not: ignoreRosterId } } : {}),
    },
    include: { roster: { select: { roster_name: true, slots: true } } },
  });
  for (const o of others) {
    const clash = findClash(candidate, { ...periodOf(o), timezone: o.timezone, slots: readSlots(o.roster.slots) });
    if (clash) {
      const zone = o.timezone === candidate.timezone ? '' : ` (${o.timezone})`;
      throw new RosterError(`This client already has a pilot for ${clash.start}–${clash.end}${zone} in "${o.roster.roster_name}". Only one pilot per slot is allowed.`, 409);
    }
  }
}

async function activePics(ownerId: number) {
  const rows = await prisma.public_users.findMany({
    where: { fk_owner_id: ownerId, user_active: 'Y', user_role: 'PIC' },
    select: { user_id: true, first_name: true, last_name: true, email: true },
    orderBy: { first_name: 'asc' },
  });
  return rows.map((p) => ({
    user_id: p.user_id,
    name: [p.first_name, p.last_name].filter(Boolean).join(' ') || p.email || `#${p.user_id}`,
  }));
}

/** Saved rosters, their schedules that have not ended, and what is needed to edit them. */
export async function listRosters(ownerId: number, onlyClientId?: number | null) {
  const [rosters, schedules, clients, pics] = await Promise.all([
    prisma.flight_request_roster.findMany({ where: { fk_owner_id: ownerId }, orderBy: { roster_name: 'asc' } }),
    prisma.flight_request_roster_schedule.findMany({
      where: {
        fk_owner_id: ownerId,
        end_date: { gte: yesterday() },
        ...(onlyClientId ? { fk_client_id: onlyClientId } : {}),
      },
      orderBy: [{ start_date: 'asc' }, { schedule_id: 'asc' }],
    }),
    prisma.client.findMany({
      where: { fk_owner_id: ownerId, client_active: 'Y', ...(onlyClientId ? { client_id: onlyClientId } : {}) },
      select: { client_id: true, client_name: true },
      orderBy: { client_name: 'asc' },
    }),
    activePics(ownerId),
  ]);
  return {
    rosters: rosters.map((r) => ({ roster_id: r.roster_id, name: r.roster_name, slots: readSlots(r.slots) })),
    schedules: schedules.map((s) => ({
      schedule_id: s.schedule_id,
      roster_id: s.fk_roster_id,
      client_id: s.fk_client_id,
      start_date: isoDate(s.start_date),
      end_date: isoDate(s.end_date),
      weekdays: s.weekdays,
      timezone: s.timezone,
    })),
    clients,
    pics,
  };
}

/** Creates a roster, or updates `rosterId`. */
export async function saveRoster(
  ownerId: number,
  input: { rosterId?: number; name: string; slots: RosterSlot[] },
  by: RosterActor,
): Promise<{ roster_id: number }> {
  const name = input.name.trim();
  const slots = [...input.slots].sort((a, b) => a.start.localeCompare(b.start));
  if (!name) throw new RosterError('Give the configuration a name.');
  if (!slots.length) throw new RosterError('Add at least one time slot.');
  if (!slots.every(isValidSlot)) throw new RosterError('Each slot must end after it starts. Split a night shift at midnight.');
  const overlap = findOverlap(slots);
  if (overlap) {
    throw new RosterError(`Slots ${overlap[0].start}–${overlap[0].end} and ${overlap[1].start}–${overlap[1].end} overlap. Only one pilot per slot is allowed.`, 409);
  }

  const pics = new Set((await activePics(ownerId)).map((p) => p.user_id));
  if (!slots.every((s) => pics.has(s.pic_id))) throw new RosterError('Every pilot must be an active PIC of your company.', 422);

  const rosterId = await locked(ownerId, async (tx) => {
    // Compared here: a case-insensitive match in the database treats "_" and "%" as wildcards.
    const saved = await tx.flight_request_roster.findMany({
      where: { fk_owner_id: ownerId },
      select: { roster_id: true, roster_name: true },
    });
    if (saved.some((r) => r.roster_id !== input.rosterId && r.roster_name.toLowerCase() === name.toLowerCase())) throw new RosterError(`A configuration named "${name}" already exists.`, 409);

    const data = { roster_name: name, slots: slots as unknown as Prisma.InputJsonValue };
    if (!input.rosterId) {
      const row = await tx.flight_request_roster.create({
        data: { ...data, fk_owner_id: ownerId, created_by_user_id: by.userId },
        select: { roster_id: true },
      });
      return row.roster_id;
    }

    const existing = await tx.flight_request_roster.findFirst({
      where: { roster_id: input.rosterId, fk_owner_id: ownerId },
      // Ended schedules no longer matter.
      include: { schedules: { where: { end_date: { gte: yesterday() } } } },
    });
    if (!existing) throw new RosterError('Configuration not found.', 404);
    if (by.clientId && existing.schedules.some((s) => s.fk_client_id !== by.clientId)) {
      throw new RosterError('This configuration is used by other clients. Save it under a new name.', 403);
    }
    for (const s of existing.schedules) {
      await assertFree(tx, ownerId, s.fk_client_id, { ...periodOf(s), timezone: s.timezone, slots }, input.rosterId);
    }
    await tx.flight_request_roster.update({ where: { roster_id: input.rosterId }, data: { ...data, updated_at: new Date() } });
    return input.rosterId;
  });

  audit(ownerId, by, input.rosterId ? 'UPDATE' : 'CREATE', rosterId,
    `Flight request schedule configuration "${name}" ${input.rosterId ? 'updated' : 'created'}`, { slots });
  return { roster_id: rosterId };
}

/** Deletes a roster and its schedules. */
export async function deleteRoster(ownerId: number, rosterId: number, by: RosterActor): Promise<void> {
  const roster = await prisma.flight_request_roster.findFirst({
    where: { roster_id: rosterId, fk_owner_id: ownerId },
    include: { schedules: { where: { end_date: { gte: yesterday() } }, select: { fk_client_id: true } } },
  });
  if (!roster) throw new RosterError('Configuration not found.', 404);
  if (by.clientId && roster.schedules.some((s) => s.fk_client_id !== by.clientId)) {
    throw new RosterError('This configuration is used by other clients and cannot be deleted.', 403);
  }
  await prisma.flight_request_roster.delete({ where: { roster_id: rosterId } });
  audit(ownerId, by, 'DELETE', rosterId, `Flight request schedule configuration "${roster.roster_name}" deleted`);
}

/** Applies a roster to a client from `startDate`, on the chosen weekdays, repeated for `weeks` weeks. */
export async function scheduleRoster(
  ownerId: number,
  input: { rosterId: number; clientId: number; startDate: string; weeks: number; weekdays: number[]; timezone: string },
  by: RosterActor,
): Promise<{ schedule_id: number }> {
  if (by.clientId && by.clientId !== input.clientId) throw new RosterError('You can only schedule pilots for your own client.', 403);
  if (!isValidTimezone(input.timezone)) throw new RosterError('Unknown timezone.');
  const weekdays = [...new Set(input.weekdays)].sort();
  const period: RosterPeriod = {
    startDate: input.startDate,
    endDate: addDays(input.startDate, input.weeks * 7 - 1),
    weekdays,
  };
  if (period.endDate < addDays(isoDate(new Date()), -1)) throw new RosterError('The schedule would already be over.');

  const client = await prisma.client.findFirst({
    where: { client_id: input.clientId, fk_owner_id: ownerId, client_active: 'Y' },
    select: { client_name: true },
  });
  if (!client) throw new RosterError('Client not found.', 404);

  const { scheduleId, name } = await locked(ownerId, async (tx) => {
    const roster = await tx.flight_request_roster.findFirst({ where: { roster_id: input.rosterId, fk_owner_id: ownerId } });
    if (!roster) throw new RosterError('Configuration not found.', 404);
    await assertFree(tx, ownerId, input.clientId, { ...period, timezone: input.timezone, slots: readSlots(roster.slots) });
    const row = await tx.flight_request_roster_schedule.create({
      data: {
        fk_owner_id: ownerId,
        fk_roster_id: input.rosterId,
        fk_client_id: input.clientId,
        start_date: asDate(period.startDate),
        end_date: asDate(period.endDate),
        weekdays,
        timezone: input.timezone,
      },
      select: { schedule_id: true },
    });
    return { scheduleId: row.schedule_id, name: roster.roster_name };
  });

  audit(ownerId, by, 'UPDATE', input.rosterId,
    `Configuration "${name}" scheduled for client ${client.client_name} from ${period.startDate} to ${period.endDate}`,
    { client_id: input.clientId, schedule_id: scheduleId, weekdays, timezone: input.timezone });
  return { schedule_id: scheduleId };
}

export async function removeSchedule(ownerId: number, scheduleId: number, by: RosterActor): Promise<void> {
  const row = await prisma.flight_request_roster_schedule.findFirst({
    where: { schedule_id: scheduleId, fk_owner_id: ownerId, ...(by.clientId ? { fk_client_id: by.clientId } : {}) },
    include: { roster: { select: { roster_name: true } } },
  });
  if (!row) throw new RosterError('Schedule not found.', 404);
  await prisma.flight_request_roster_schedule.delete({ where: { schedule_id: scheduleId } });
  audit(ownerId, by, 'UPDATE', row.fk_roster_id, `Schedule of configuration "${row.roster.roster_name}" removed`,
    { client_id: row.fk_client_id, schedule_id: scheduleId });
}

/**
 * The PIC scheduled for a client at an instant, or null.
 * Never throws: a request must still be received where migration 064 has not been run yet.
 */
export async function scheduledPic(
  ownerId: number,
  clientId: number,
  instant: Date,
): Promise<{ picId: number; roster: string; start: string; end: string } | null> {
  try {
    const rows = await prisma.flight_request_roster_schedule.findMany({
      where: {
        fk_owner_id: ownerId,
        fk_client_id: clientId,
        start_date: { lte: new Date(instant.getTime() + 86_400_000) },
        end_date: { gte: new Date(instant.getTime() - 2 * 86_400_000) },
      },
      include: { roster: { select: { roster_name: true, slots: true } } },
    });
    for (const r of rows) {
      const slot = slotAt(instant, { ...periodOf(r), timezone: r.timezone, slots: readSlots(r.roster.slots) });
      if (slot) return { picId: slot.pic_id, roster: r.roster.roster_name, start: slot.start, end: slot.end };
    }
  } catch (err) {
    console.error('[flight-request roster] lookup failed for client', clientId, err);
  }
  return null;
}

/** Clients with a current or upcoming schedule that uses this pilot, and the names of those rosters. */
export async function clientsScheduledWithPic(ownerId: number, picId: number): Promise<Map<number, string[]>> {
  const rows = await prisma.flight_request_roster_schedule.findMany({
    where: { fk_owner_id: ownerId, end_date: { gte: yesterday() } },
    include: { roster: { select: { roster_name: true, slots: true } } },
  });
  const clients = new Map<number, string[]>();
  for (const row of rows) {
    if (!readSlots(row.roster.slots).some((s) => s.pic_id === picId)) continue;
    const names = clients.get(row.fk_client_id) ?? [];
    if (!names.includes(row.roster.roster_name)) names.push(row.roster.roster_name);
    clients.set(row.fk_client_id, names);
  }
  return clients;
}
