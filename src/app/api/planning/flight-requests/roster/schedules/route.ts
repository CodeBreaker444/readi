import { scheduleRoster } from '@/backend/services/mission/flight-request-roster-service';
import { zodError } from '@/lib/api-error';
import { E } from '@/lib/error-codes';
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { asManager } from '../shared';

const Schema = z.object({
  roster_id: z.number().int().positive(),
  client_id: z.number().int().positive(),
  start_date: z.iso.date(),
  weeks: z.number().int().min(1).max(52),
  weekdays: z.array(z.number().int().min(0).max(6)).min(1),
  timezone: z.string().min(1).max(64),
});

/** Applies a saved configuration to a client. */
export async function POST(req: NextRequest) {
  const parsed = Schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return zodError(E.VL001, parsed.error);
  const d = parsed.data;
  return asManager('edit', (ownerId, actor) => scheduleRoster(ownerId, {
    rosterId: d.roster_id,
    clientId: d.client_id,
    startDate: d.start_date,
    weeks: d.weeks,
    weekdays: d.weekdays,
    timezone: d.timezone,
  }, actor));
}
