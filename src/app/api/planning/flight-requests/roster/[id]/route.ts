import { deleteRoster, saveRoster } from '@/backend/services/mission/flight-request-roster-service';
import { zodError } from '@/lib/api-error';
import { E } from '@/lib/error-codes';
import { NextRequest } from 'next/server';
import { asManager, RosterSchema, routeId } from '../shared';

type Context = { params: Promise<{ id: string }> };

export async function PUT(req: NextRequest, { params }: Context) {
  const parsed = RosterSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return zodError(E.VL001, parsed.error);
  const { id } = await params;
  return asManager('edit', (ownerId, actor) => saveRoster(ownerId, { ...parsed.data, rosterId: routeId(id) }, actor));
}

export async function DELETE(_req: NextRequest, { params }: Context) {
  const { id } = await params;
  return asManager('edit', (ownerId, actor) => deleteRoster(ownerId, routeId(id), actor));
}
