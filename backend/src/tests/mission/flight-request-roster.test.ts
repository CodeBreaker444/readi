/**
 * Scheduled PIC assignment: slot matching in a timezone and the one-PIC-per-slot rule.
 *
 * Run:  npm test -- flight-request-roster
 */

const tx = {
  $executeRaw: jest.fn(),
  flight_request_roster: { findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn(), update: jest.fn() },
  flight_request_roster_schedule: { findMany: jest.fn(), create: jest.fn() },
};
const prismaMock = {
  $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
  client: { findFirst: jest.fn() },
  public_users: { findMany: jest.fn() },
};
jest.mock('@/lib/prisma', () => ({ prisma: prismaMock }));
jest.mock('@/backend/services/auditLog/audit-log', () => ({ logEvent: jest.fn() }));

import { saveRoster, scheduleRoster } from '@/backend/services/mission/flight-request-roster-service';
import { findClash, findOverlap, periodsShareDay, slotAt } from '@/lib/flight-request-roster';

const OWNER = 7;
const BY = { userId: 1, role: 'OPM' };
const slot = (start: string, end: string, pic_id = 11) => ({ start, end, pic_id });
const schedule = {
  startDate: '2027-03-01', endDate: '2027-04-11', weekdays: [1, 2], timezone: 'Europe/Rome',
  slots: [slot('08:00', '09:00', 11), slot('09:00', '10:00', 12), slot('22:00', '00:00', 13)],
};

describe('slot rules', () => {
  it('treats back-to-back slots as free and overlapping ones as taken', () => {
    expect(findOverlap([slot('08:00', '09:00'), slot('09:00', '10:00')])).toBeNull();
    expect(findOverlap([slot('08:00', '09:30'), slot('09:00', '10:00')])).not.toBeNull();
  });

  it('matches the local time of the schedule, across a daylight saving change', () => {
    expect(slotAt(new Date('2027-03-01T07:00:00Z'), schedule)?.pic_id).toBe(11); // 08:00 CET
    expect(slotAt(new Date('2027-03-29T07:00:00Z'), schedule)?.pic_id).toBe(12); // 09:00 CEST
    expect(slotAt(new Date('2027-03-01T22:59:00Z'), schedule)?.pic_id).toBe(13); // 23:59
  });

  it('matches nothing outside the slots, weekdays or dates', () => {
    expect(slotAt(new Date('2027-03-01T11:00:00Z'), schedule)).toBeNull(); // no slot
    expect(slotAt(new Date('2027-03-03T07:30:00Z'), schedule)).toBeNull(); // Wednesday
    expect(slotAt(new Date('2027-04-12T06:30:00Z'), schedule)).toBeNull(); // after the last week
  });

  it('only sees two periods as clashing when they share a day', () => {
    const a = { startDate: '2027-03-01', endDate: '2027-03-14', weekdays: [1] };
    expect(periodsShareDay(a, { ...a, weekdays: [2] })).toBe(false);
    expect(periodsShareDay(a, { ...a, startDate: '2027-03-15', endDate: '2027-03-28' })).toBe(false);
    expect(periodsShareDay(a, { ...a, startDate: '2027-03-08' })).toBe(true);
  });
});

describe('findClash across timezones', () => {
  const rome = { ...schedule, weekdays: [1], slots: [slot('08:00', '09:00')] };
  const kolkata = (start: string, end: string, weekdays = [1]) => ({ ...rome, timezone: 'Asia/Kolkata', weekdays, slots: [slot(start, end, 12)] });
  it('compares the real moments, not the clock times', () => {
    expect(findClash(rome, kolkata('08:00', '09:00'))).toBeNull(); // 03:30 in Rome
    expect(findClash(rome, kolkata('12:00', '13:00'))?.pic_id).toBe(12); // 07:30 in Rome (winter)
    expect(findClash(kolkata('12:00', '13:00'), rome)?.pic_id).toBe(11);
  });
  it('finds a clash that exists only after the clock change, or only on the next local day', () => {
    expect(findClash(rome, kolkata('11:30', '12:00'))?.pic_id).toBe(12); // 08:00 in Rome, summer only
    const late = { ...rome, slots: [slot('22:00', '23:00')] };
    expect(findClash(late, kolkata('02:30', '03:30', [2]))?.pic_id).toBe(12); // Monday 22:00 is Tuesday in Kolkata
    expect(findClash(late, kolkata('02:30', '03:30', [1]))).toBeNull();
  });
});

describe('roster writes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.public_users.findMany.mockResolvedValue([{ user_id: 11 }, { user_id: 12 }]);
    prismaMock.client.findFirst.mockResolvedValue({ client_name: 'Acme' });
  });

  it('refuses two pilots for the same time in one configuration', async () => {
    await expect(saveRoster(OWNER, { name: 'FR-1', slots: [slot('08:00', '09:00', 11), slot('08:30', '10:00', 12)] }, BY))
      .rejects.toMatchObject({ status: 409 });
    expect(tx.flight_request_roster.create).not.toHaveBeenCalled();
  });

  it('refuses a name that only differs in case, but not one that only looks similar', async () => {
    tx.flight_request_roster.findMany.mockResolvedValue([{ roster_id: 1, roster_name: 'FR-1' }]);
    tx.flight_request_roster.create.mockResolvedValue({ roster_id: 2 });
    await expect(saveRoster(OWNER, { name: 'fr-1', slots: [slot('08:00', '09:00')] }, BY)).rejects.toMatchObject({ status: 409 });
    await expect(saveRoster(OWNER, { name: 'FR_1', slots: [slot('08:00', '09:00')] }, BY)).resolves.toEqual({ roster_id: 2 });
  });

  const apply = () => scheduleRoster(OWNER, {
    rosterId: 2, clientId: 42, startDate: '2099-01-05', weeks: 2, weekdays: [1], timezone: 'Europe/Rome',
  }, BY);
  const other = (start: string, end: string) => [{
    start_date: new Date('2099-01-01'), end_date: new Date('2099-01-31'), weekdays: [1], timezone: 'Europe/Rome',
    roster: { roster_name: 'FR-1', slots: [slot(start, end, 12)] },
  }];

  beforeEach(() => {
    tx.flight_request_roster.findFirst.mockResolvedValue({ roster_name: 'FR-2', slots: [slot('08:00', '09:00')] });
    tx.flight_request_roster_schedule.create.mockResolvedValue({ schedule_id: 5 });
  });

  it("refuses a schedule that clashes with the client's existing one", async () => {
    tx.flight_request_roster_schedule.findMany.mockResolvedValue(other('08:30', '09:30'));
    await expect(apply()).rejects.toMatchObject({ status: 409 });
    expect(tx.flight_request_roster_schedule.create).not.toHaveBeenCalled();
  });

  it('saves the repeated weeks when the slots are free', async () => {
    tx.flight_request_roster_schedule.findMany.mockResolvedValue(other('09:00', '10:00'));
    await expect(apply()).resolves.toEqual({ schedule_id: 5 });
    expect(tx.flight_request_roster_schedule.create.mock.calls[0][0].data.end_date).toEqual(new Date('2099-01-18'));
  });
});
