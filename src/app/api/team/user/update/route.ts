import { logEvent } from '@/backend/services/auditLog/audit-log';
import { updateUser } from '@/backend/services/user/user-management';
import { requireFeatureAccess, requirePermission } from '@/lib/auth/api-auth';
import { apiError, dbError, internalError, notFound, zodError } from '@/lib/api-error';
import { E } from '@/lib/error-codes';
import { prisma } from '@/lib/prisma';
import { NextRequest, NextResponse } from 'next/server';
import z from 'zod';

const AUTO_AUTH_EDITORS = ['ADMIN', 'SUPERADMIN'];

const UpdateUserSchema = z.object({
  user_id: z.number().int().positive('Invalid user ID'),
  fullname: z.string().min(1, 'Full name is required').optional(),
  email: z.string().max(255).email('Invalid email address').optional(),
  user_phone: z.string().optional().nullable(),
  phone: z.string().max(50).optional().nullable(),
  fk_user_profile_id: z.number().int().positive().optional(),
  profile_id: z.number().int().positive().optional(),
  fk_territorial_unit: z.number().int().optional().nullable(),
  territorial_id: z.number().int().optional().nullable(),
  fk_client_id: z.number().int().optional().nullable(),
  user_type: z.enum(['EMPLOYEE', 'EXTERNAL']).optional(),
  active: z.number().int().min(0).max(1).optional(),
  is_viewer: z.enum(['Y', 'N']).optional(),
  is_manager: z.enum(['Y', 'N']).optional(),
  user_viewer: z.enum(['Y', 'N']).optional(),
  user_manager: z.enum(['Y', 'N']).optional(),
  owner_id: z.number().int().positive().optional(),
  user_image: z.string().optional().nullable(),
  user_signature: z.string().optional().nullable(),
  flytrelay_access: z.boolean().optional(),
  opm_auto_auth: z.boolean().optional(),
  department: z.string().max(100).optional().nullable(),
  timezone: z.string().max(64).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const { session, error } = await requirePermission('manage_users');
    if (error) return error;

    const { error: featureError } = await requireFeatureAccess('team_personnel', 'edit');
    if (featureError) return featureError;

    const user = session!.user;
    const body = await request.json();

    const parsed = UpdateUserSchema.safeParse(body);
    if (!parsed.success) return zodError(E.VL014, parsed.error);

    const d = parsed.data;

    // Auto Auth approves requests in the OPM's name, so only an Admin can switch it, and only
    // for an OPM. Anyone else sending the field leaves it unchanged.
    let opmAutoAuth: boolean | undefined;
    let autoAuthBefore: { opm_auto_auth: boolean; first_name: string | null; last_name: string | null } | null = null;
    if (d.opm_auto_auth !== undefined && AUTO_AUTH_EDITORS.includes(user.role)) {
      const target = await prisma.public_users.findFirst({
        where: { user_id: d.user_id, ...(user.role === 'SUPERADMIN' ? {} : { fk_owner_id: user.ownerId }) },
        select: { user_role: true, opm_auto_auth: true, first_name: true, last_name: true },
      });
      if (target?.user_role === 'OPM') {
        opmAutoAuth = d.opm_auto_auth;
        autoAuthBefore = target;
      }
    }

    const result = await updateUser({
      user_id: d.user_id,
      owner_id: d.owner_id || user.ownerId,
      fullname: d.fullname,
      email: d.email!,
      user_phone: d.user_phone || d.phone || undefined,
      fk_user_profile_id: d.fk_user_profile_id || d.profile_id || 0,
      fk_territorial_unit: (d.fk_territorial_unit ?? d.territorial_id) ?? undefined,
      fk_client_id: d.fk_client_id ?? undefined,
      user_type: d.user_type || 'EMPLOYEE',
      active: d.active ?? 1,
      is_viewer: d.is_viewer || d.user_viewer || 'N',
      is_manager: d.is_manager || d.user_manager || 'N',
      user_image: d.user_image || undefined,
      user_signature: d.user_signature || undefined,
      flytrelay_access: d.flytrelay_access,
      opm_auto_auth: opmAutoAuth,
      department: d.department,
      timezone: d.timezone,
    });

    if (autoAuthBefore && opmAutoAuth !== undefined && autoAuthBefore.opm_auto_auth !== opmAutoAuth) {
      const name = `${autoAuthBefore.first_name ?? ''} ${autoAuthBefore.last_name ?? ''}`.trim() || `#${d.user_id}`;
      logEvent({
        eventType: 'UPDATE',
        entityType: 'user',
        entityId: d.user_id,
        description: `${opmAutoAuth ? 'Enabled' : 'Disabled'} Auto Auth for OPM '${name}'`,
        userId: user.userId,
        userName: user.fullname,
        userEmail: user.email,
        userRole: user.role,
        ownerId: user.ownerId,
        metadata: { opm_auto_auth: opmAutoAuth },
      });
    }

    return NextResponse.json({
      code: 1,
      status: 'SUCCESS',
      message: 'User updated successfully',
    });
  } catch (err: any) {
    const msg = err instanceof Error ? err.message : '';
    if (msg === 'User not found or does not belong to this organization') return notFound(E.NF001);
    const supaErr = err as { code?: string };
    if (supaErr?.code === '23505') return dbError(E.DB003, err);
    if (supaErr?.code === '23503') return dbError(E.DB003, err);
    return internalError(E.SV001, err);
  }
}
