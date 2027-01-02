import { removeSchedule } from '@/backend/services/mission/flight-request-roster-service';
import { NextRequest } from 'next/server';
import { asManager, routeId } from '../../shared';

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return asManager('edit', (ownerId, actor) => removeSchedule(ownerId, routeId(id), actor));
}
