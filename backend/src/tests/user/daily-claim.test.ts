/**
 * Once-a-day claims used by the cron alerts so an alert is not repeated when recipients turned
 * the in-app notification off. Prisma is mocked.
 *
 * Run:  npm test -- daily-claim
 */

const prismaMock: Record<string, any> = { notification_daily_claim: { create: jest.fn() } };
jest.mock('@/lib/prisma', () => ({ prisma: prismaMock }));

import { claimDaily } from '@/backend/services/notification/daily-claim';

const create = prismaMock.notification_daily_claim.create as jest.Mock;
const dup = Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });

beforeEach(() => jest.clearAllMocks());

it('claims new keys for the UTC day', async () => {
  create.mockResolvedValue({});
  const out = await claimDaily(7, ['a', 'b', 'a'], new Date('2026-12-23T22:30:00Z'));
  expect([...out]).toEqual(['a', 'b']);
  expect(create).toHaveBeenCalledTimes(2);
  expect(create.mock.calls[0][0].data).toEqual({
    fk_owner_id: 7, claim_key: 'a', claim_day: new Date('2026-12-23T00:00:00.000Z'),
  });
});

it('leaves out keys already claimed today', async () => {
  create.mockResolvedValueOnce({}).mockRejectedValueOnce(dup);
  const out = await claimDaily(7, ['a', 'b']);
  expect([...out]).toEqual(['a']);
});

it('fails open on other errors so the alert is still sent', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  create.mockRejectedValue(new Error('relation does not exist'));
  const out = await claimDaily(7, ['a']);
  expect([...out]).toEqual(['a']);
});
