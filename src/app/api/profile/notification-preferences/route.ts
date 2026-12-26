import {
  getNotificationPreferences,
  getReceivedEventKeys,
  NotificationPreferenceError,
  resetNotificationPreferences,
  updateNotificationPreferences,
} from '@/backend/services/notification/notification-preference-service';
import { forbidden, internalError } from '@/lib/api-error';
import { requireAuth } from '@/lib/auth/api-auth';
import { getSessionEffectivePermissions } from '@/lib/auth/feature-permissions';
import type { FeatureKey } from '@/lib/auth/feature-permissions-types';
import { E } from '@/lib/error-codes';
import { NextRequest, NextResponse } from 'next/server';
import z from 'zod';

const updateSchema = z.object({
  updates: z
    .array(
      z.object({
        key: z.string().min(1).max(100),
        platform: z.boolean().optional(),
        email: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(200),
});

/** The user and the pages they can open, so only settings for those pages are shown. */
async function viewerOf(session: NonNullable<Awaited<ReturnType<typeof requireAuth>>['session']>) {
  const [permissions, receives] = await Promise.all([
    getSessionEffectivePermissions(session.user),
    getReceivedEventKeys({ userId: session.user.userId, ownerId: session.user.ownerId, role: session.user.role }),
  ]);
  const pages = new Set(
    (Object.keys(permissions) as FeatureKey[]).filter((key) => permissions[key] != null),
  );
  return { userId: session.user.userId, ownerId: session.user.ownerId, role: session.user.role, isManager: session.user.isManager, pages, receives };
}

/** The signed-in user's notification settings, grouped by section. */
export async function GET() {
  try {
    const { session, error } = await requireAuth();
    if (error) return error;
    // Client-portal users have no notification settings page.
    if (session!.user.role === 'CLIENT') return forbidden(E.PX001);
    const data = await getNotificationPreferences(await viewerOf(session!));
    return NextResponse.json({ success: true, data });
  } catch (err) {
    return internalError(E.SV001, err);
  }
}

/** Save changed settings: `{ updates: [{ key, platform?, email? }] }`. Returns the new settings. */
export async function PUT(req: NextRequest) {
  try {
    const { session, error } = await requireAuth();
    if (error) return error;
    // Client-portal users have no notification settings page.
    if (session!.user.role === 'CLIENT') return forbidden(E.PX001);

    const parsed = updateSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, errors: parsed.error.flatten().fieldErrors },
        { status: 400 },
      );
    }

    const viewer = await viewerOf(session!);
    await updateNotificationPreferences(viewer, parsed.data.updates);
    const data = await getNotificationPreferences(viewer);
    return NextResponse.json({ success: true, data });
  } catch (err) {
    if (err instanceof NotificationPreferenceError) {
      return NextResponse.json({ success: false, message: err.message }, { status: err.status });
    }
    return internalError(E.SV001, err);
  }
}

/** Reset every setting to the default (all on). */
export async function DELETE() {
  try {
    const { session, error } = await requireAuth();
    if (error) return error;
    // Client-portal users have no notification settings page.
    if (session!.user.role === 'CLIENT') return forbidden(E.PX001);
    const viewer = await viewerOf(session!);
    await resetNotificationPreferences(viewer.userId);
    const data = await getNotificationPreferences(viewer);
    return NextResponse.json({ success: true, data });
  } catch (err) {
    return internalError(E.SV001, err);
  }
}
