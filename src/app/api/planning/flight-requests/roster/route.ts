import { listRosters, saveRoster } from '@/backend/services/mission/flight-request-roster-service';
import { zodError } from '@/lib/api-error';
import { E } from '@/lib/error-codes';
import { NextRequest } from 'next/server';
import { asManager, RosterSchema } from './shared';

/** Saved configurations, their schedules, and the clients and PICs to choose from. */
export async function GET() {
  return asManager('view', (ownerId, actor) => listRosters(ownerId, actor.clientId));
}

/** Saves a new configuration. */
export async function POST(req: NextRequest) {
  const parsed = RosterSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return zodError(E.VL001, parsed.error);
  return asManager('edit', (ownerId, actor) => saveRoster(ownerId, parsed.data, actor));
}
