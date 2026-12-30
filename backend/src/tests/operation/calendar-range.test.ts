/**
 * The operations calendar loads only the dates on screen; callers that send no dates still get every mission.
 *
 * Run:  npm test -- calendar-range
 */

const findMany = jest.fn();
jest.mock('@/lib/prisma', () => ({ prisma: { pilot_mission: { findMany: (...args: unknown[]) => findMany(...args) } } }));
jest.mock('@/backend/database/database', () => ({ supabase: {} }));
jest.mock('@/lib/auth/api-auth', () => ({
  requirePermission: jest.fn().mockResolvedValue({ session: { user: { ownerId: 7 } }, error: null }),
}));

import { GET } from '@/app/api/operation/calendar/route';
import { NextRequest } from 'next/server';

const call = (query: string) => GET(new NextRequest(`http://localhost/api/operation/calendar${query}`));

beforeEach(() => {
  findMany.mockReset().mockResolvedValue([]);
});

it('returns every scheduled mission when no dates are given', async () => {
  expect((await call('')).status).toBe(200);
  expect(findMany.mock.calls[0][0].where).toEqual({ fk_owner_id: 7, scheduled_start: { not: null } });
});

it('returns only missions that touch the dates on screen, including one still running when they begin', async () => {
  expect((await call('?from=2026-11-15T00:00:00.000Z&to=2026-11-22T00:00:00.000Z')).status).toBe(200);
  expect(findMany.mock.calls[0][0].where).toEqual({
    fk_owner_id: 7,
    scheduled_start: { lt: new Date('2026-11-22T00:00:00Z') },
    OR: [
      { scheduled_start: { gte: new Date('2026-11-14T23:00:00Z') } },
      { actual_end: { gt: new Date('2026-11-15T00:00:00Z') } },
    ],
  });
});

it.each(['?from=2026-11-15T00:00:00Z', '?from=nope&to=2026-11-22', '?from=2026-11-22&to=2026-11-15'])(
  'rejects bad dates: %s',
  async (query) => {
    expect((await call(query)).status).toBe(400);
    expect(findMany).not.toHaveBeenCalled();
  },
);
