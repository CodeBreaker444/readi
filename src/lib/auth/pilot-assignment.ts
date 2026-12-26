/**
 * Every PIC (managers included) is self-assign only: they may be a mission's pilot
 * themselves, or add themselves to a pilot-less mission, but never set another pilot.
 * Other PICs can still be added as visual observers.
 */
export function isSelfAssignOnly(user: { role: string | null | undefined }): boolean {
  return user.role === 'PIC';
}

/**
 * True when `user` may set `newPilotId` on a mission whose current pilot is `currentPilotId`
 * (`null` for a new mission). Restricted users: unchanged is fine, and filling an empty slot
 * with themselves is fine; nothing else.
 */
export function canChangePilot(
  user: { role: string | null | undefined; userId: number },
  newPilotId: number,
  currentPilotId: number | null | undefined,
): boolean {
  if (!isSelfAssignOnly(user)) return true;
  if (newPilotId === (currentPilotId ?? null)) return true;
  return currentPilotId == null && newPilotId === user.userId;
}

/**
 * Pilot for a new mission created by `user`. A PIC always flies their own missions: a missing
 * pilot becomes themselves, and any other pilot is refused (`null`). Other roles keep what they sent.
 */
export function resolveNewMissionPilot(
  user: { role: string | null | undefined; userId: number },
  requestedPilotId: number | null | undefined,
): { ok: true; pilotId: number | null } | { ok: false } {
  const requested = requestedPilotId || null;
  if (!isSelfAssignOnly(user)) return { ok: true, pilotId: requested };
  if (requested == null) return { ok: true, pilotId: user.userId };
  return requested === user.userId ? { ok: true, pilotId: requested } : { ok: false };
}

/**
 * True when `user` may edit or delete a mission flown by `pilotId`. A PIC may only change
 * their own missions and pilot-less ones (to pick them up); missions where they are only
 * a visual observer are read-only to them.
 */
export function canModifyMission(
  user: { role: string | null | undefined; userId: number },
  pilotId: number | null | undefined,
): boolean {
  if (!isSelfAssignOnly(user)) return true;
  return pilotId == null || pilotId === user.userId;
}
