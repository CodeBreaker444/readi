/** Time-slot rules of the scheduled PIC assignment, shared by the server and the dialog. */

export interface RosterSlot {
  /** "HH:mm", inclusive. */
  start: string;
  /** "HH:mm", exclusive; "00:00" means midnight at the end of the day. */
  end: string;
  pic_id: number;
}

export interface RosterPeriod {
  /** "YYYY-MM-DD", both inclusive. */
  startDate: string;
  endDate: string;
  /** 0 = Sunday ... 6 = Saturday. */
  weekdays: number[];
}

export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY_MS = 86_400_000;

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const endMinutes = (hhmm: string) => minutes(hhmm) || 24 * 60;

export function isValidSlot(s: { start: string; end: string }): boolean {
  return TIME_RE.test(s.start) && TIME_RE.test(s.end) && minutes(s.start) < endMinutes(s.end);
}

export function slotsOverlap(a: { start: string; end: string }, b: { start: string; end: string }): boolean {
  return minutes(a.start) < endMinutes(b.end) && minutes(b.start) < endMinutes(a.end);
}

/** First pair of overlapping slots, or null. */
export function findOverlap<T extends { start: string; end: string }>(slots: T[]): [T, T] | null {
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      if (slotsOverlap(slots[i], slots[j])) return [slots[i], slots[j]];
    }
  }
  return null;
}

const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY_MS;
const weekdayOf = (day: number) => new Date(day * DAY_MS).getUTCDay();

export function addDays(date: string, days: number): string {
  return new Date((dayNumber(date) + days) * DAY_MS).toISOString().slice(0, 10);
}

/** True when both periods are active on at least one same calendar day. */
export function periodsShareDay(a: RosterPeriod, b: RosterPeriod): boolean {
  const from = Math.max(dayNumber(a.startDate), dayNumber(b.startDate));
  // A week covers every weekday, so there is no need to look further.
  const to = Math.min(dayNumber(a.endDate), dayNumber(b.endDate), from + 6);
  for (let day = from; day <= to; day++) {
    const wd = weekdayOf(day);
    if (a.weekdays.includes(wd) && b.weekdays.includes(wd)) return true;
  }
  return false;
}

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

/** Calendar date, weekday and minute of day of an instant in a timezone. */
export function localMoment(instant: Date, timeZone: string): { date: string; weekday: number; minute: number } {
  const parts = Object.fromEntries(
    formatterFor(timeZone).formatToParts(instant).map((p) => [p.type, p.value]),
  );
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  return { date, weekday: weekdayOf(dayNumber(date)), minute: Number(parts.hour) * 60 + Number(parts.minute) };
}

/** The slot of a schedule that covers an instant, or null. */
export function slotAt(
  instant: Date,
  schedule: RosterPeriod & { timezone: string; slots: RosterSlot[] },
): RosterSlot | null {
  const m = localMoment(instant, schedule.timezone);
  if (m.date < schedule.startDate || m.date > schedule.endDate || !schedule.weekdays.includes(m.weekday)) return null;
  return schedule.slots.find((s) => m.minute >= minutes(s.start) && m.minute < endMinutes(s.end)) ?? null;
}

export interface RosterScheduleSlots extends RosterPeriod {
  timezone: string;
  slots: RosterSlot[];
}

/** The instant of a local day (see dayNumber) and minute in a timezone. */
function instantOf(day: number, minute: number, timeZone: string): number {
  const wall = day * DAY_MS + minute * 60_000;
  const offsetAt = (t: number) => {
    const m = localMoment(new Date(t), timeZone);
    return dayNumber(m.date) * DAY_MS + m.minute * 60_000 - t;
  };
  // Twice: the offset may differ between the guess and the real instant around a clock change.
  return wall - offsetAt(wall - offsetAt(wall));
}

/** A slot of `other` that is active at the same moment as a slot of `candidate`, or null. */
export function findClash(candidate: RosterScheduleSlots, other: RosterScheduleSlots): RosterSlot | null {
  if (candidate.timezone === other.timezone) {
    if (!periodsShareDay(candidate, other)) return null;
    return other.slots.find((o) => candidate.slots.some((c) => slotsOverlap(c, o))) ?? null;
  }
  // Different timezones: when two slots overlap, one of them starts inside the other.
  const from = Math.max(dayNumber(candidate.startDate), dayNumber(other.startDate)) - 1;
  const to = Math.min(dayNumber(candidate.endDate), dayNumber(other.endDate)) + 1;
  for (const [a, b] of [[candidate, other], [other, candidate]]) {
    const first = Math.max(from, dayNumber(a.startDate));
    const last = Math.min(to, dayNumber(a.endDate));
    for (let day = first; day <= last; day++) {
      if (!a.weekdays.includes(weekdayOf(day))) continue;
      for (const slot of a.slots) {
        const hit = slotAt(new Date(instantOf(day, minutes(slot.start), a.timezone)), b);
        if (hit) return a === other ? slot : hit;
      }
    }
  }
  return null;
}
