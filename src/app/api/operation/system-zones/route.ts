import { getSystemZones } from '@/backend/services/system/system-service';
import { internalError } from '@/lib/api-error';
import { requirePermission } from '@/lib/auth/api-auth';
import { E } from '@/lib/error-codes';
import { NextRequest, NextResponse } from 'next/server';

/** Read-only operation zones of a mission's system, for the daily board / operations table map. */
export async function GET(request: NextRequest) {
  try {
    const { session, error } = await requirePermission('view_operations');
    if (error) return error;

    const toolId = Number(request.nextUrl.searchParams.get('tool_id'));
    if (!Number.isInteger(toolId) || toolId <= 0) {
      return NextResponse.json({ code: 0, message: 'Invalid system' }, { status: 400 });
    }

    const result = await getSystemZones(toolId, session!.user.ownerId);
    return NextResponse.json(result);
  } catch (err) {
    return internalError(E.SV001, err);
  }
}
