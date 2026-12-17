import { logEvent } from '@/backend/services/auditLog/audit-log';
import { updateTool } from '@/backend/services/system/system-service';
import { requireFeatureAccess, requirePermission } from '@/lib/auth/api-auth';
import { internalError, notFound, zodError } from '@/lib/api-error';
import { zDateString } from '@/lib/zod-date';
import { E } from '@/lib/error-codes';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

const schema = z.object({
  tool_code:               z.string().min(1).max(50),
  tool_desc:               z.string().optional().nullable(),
  tool_status:             z.string().optional().nullable(),
  tool_active:             z.string().default('Y'),
  fk_client_id:            z.number().int().positive(),
  tool_latitude:           z.number().optional().nullable(),
  tool_longitude:          z.number().optional().nullable(),
  location_pseudo_name:    z.string().max(255).optional().nullable(),
  date_activation:         zDateString().optional().nullable(),
  location:                z.string().optional().nullable(),
  tool_maintenance_logbook: z.string().optional().nullable(),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
   const { session, error } = await requirePermission('view_config');
       if (error) return error;

    const { error: featureError } = await requireFeatureAccess('systems_manage', 'edit');
    if (featureError) return featureError;

    const { id } = await params;
    const body = await request.json();

    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return zodError(E.VL001, parsed.error);
    }

    const toolId = Number(id);
    if (!Number.isInteger(toolId)) return notFound(E.NF008);

    const result = await updateTool(session!.user.ownerId, toolId, parsed.data);
    if (!result) return notFound(E.NF008);

    if (result.code === 1) {
      const lat = parsed.data.tool_latitude;
      const lng = parsed.data.tool_longitude;
      const hasCoords = lat != null && lng != null;
      const hasOldPosition = result.oldPosition && (result.oldPosition.latitude != null || result.oldPosition.longitude != null);
      const isPositionUpdate = hasCoords || (result.oldPosition && (result.oldPosition.latitude != null || result.oldPosition.longitude != null));
      
      let positionPart = '';
      if (hasCoords && hasOldPosition) {
        const oldLat = result.oldPosition.latitude ?? '—';
        const oldLng = result.oldPosition.longitude ?? '—';
        positionPart = ` — position: ${oldLat}, ${oldLng} → ${lat}, ${lng}`;
      } else if (hasCoords) {
        positionPart = ` — position: ${lat}, ${lng}${parsed.data.location ? ` (${parsed.data.location})` : ''}`;
      } else if (parsed.data.location) {
        positionPart = ` — location: ${parsed.data.location}`;
      }
      
      const statusChanged = result.oldStatus !== result.newStatus;
      const statusPart = statusChanged
        ? `, status: ${result.oldStatus} → ${result.newStatus} — by ${session!.user.fullname} (${session!.user.email})`
        : parsed.data.tool_status ? `, status: ${parsed.data.tool_status}` : '';

      const metadata: Record<string, unknown> = {};
      if (isPositionUpdate && result.oldPosition) {
        metadata.oldPosition = result.oldPosition;
      }
      if (statusChanged) {
        metadata.statusChange = { from: result.oldStatus, to: result.newStatus };
        metadata.changedBy = { userId: session!.user.userId, name: session!.user.fullname, email: session!.user.email };
      }

      logEvent({
        eventType: 'UPDATE',
        entityType: 'system',
        entityId: Number(id),
        description: `Updated system '${parsed.data.tool_code}'${positionPart}${statusPart}`,
        userId: session!.user.userId,
        userName: session!.user.fullname,
        userEmail: session!.user.email,
        userRole: session!.user.role,
        ownerId: session!.user.ownerId,
        metadata: Object.keys(metadata).length > 0 ? metadata : undefined,
      });
    }

    return NextResponse.json(result);
  } catch (err) {
    return internalError(E.SV001, err);
  }
}
