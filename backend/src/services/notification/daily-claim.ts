import { prisma } from '@/lib/prisma';

/**
 * Claims today's (UTC) send of each key for an owner and returns the keys this call claimed.
 * A key already claimed today, by this or an overlapping run, is left out.
 *
 * Fails open: if a claim cannot be recorded for any reason other than "already claimed"
 * , the key is returned so the alert is still sent.
 */
export async function claimDaily(ownerId: number, keys: string[], now = new Date()): Promise<Set<string>> {
  const day = new Date(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`);
  const claimed = new Set<string>();
  for (const key of new Set(keys)) {
    try {
      await prisma.notification_daily_claim.create({
        data: { fk_owner_id: ownerId, claim_key: key.slice(0, 150), claim_day: day },
      });
      claimed.add(key);
    } catch (err: any) {
      if (err?.code === 'P2002') continue;
      console.error(`[claimDaily] could not record ${key}; sending anyway:`, err?.message ?? err);
      claimed.add(key);
    }
  }
  return claimed;
}
