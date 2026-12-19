import { logEvent } from '@/backend/services/auditLog/audit-log';
import { assignTicket } from '@/backend/services/system/maintenance-ticket';
import { TicketAssignError } from '@/backend/services/system/maintenance-ticket-errors';
import { getTechnicianName } from '@/backend/services/system/maintenance-ticket-queries';
import { requireAnyPermission, requireFeatureAccess } from '@/lib/auth/api-auth';
import { apiError, internalError, zodError } from '@/lib/api-error';
import { E } from '@/lib/error-codes';
import { NextRequest, NextResponse } from 'next/server';
import z from 'zod';

const assignTicketSchema = z.object({
  ticket_id: z.number().int(),
  assigned_to: z.number(),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
      const { session, error } = await requireAnyPermission('view_config', 'view_maintenance_tickets');
      if (error) return error;

    const { error: featureError } = await requireFeatureAccess('systems_maintenance_tickets', 'edit');
    if (featureError) return featureError;

    const validation = assignTicketSchema.safeParse(body);
    if (!validation.success) {
      return zodError(E.VL001, validation.error);
    }

    const techName = await getTechnicianName(validation.data.assigned_to);

    await assignTicket({
      ticket_id: validation.data.ticket_id,
      assigned_to: validation.data.assigned_to,
      technician_name: techName,
      assigned_by_name: session!.user.fullname,
      assigned_by_user_id: Number(session!.user.userId),
      assigned_by_email: session!.user.email,
    });

    logEvent({
      eventType: 'UPDATE',
      entityType: 'maintenance_ticket',
      entityId: validation.data.ticket_id,
      description: `Assigned maintenance ticket #${validation.data.ticket_id} to ${techName}`,
      userId: session!.user.userId,
      userName: session!.user.fullname,
      userEmail: session!.user.email,
      userRole: session!.user.role,
      ownerId: session!.user.ownerId,
    });

    return NextResponse.json({ status: 'OK' });
  } catch (err) {
    if (err instanceof TicketAssignError) {
      return apiError({ ...E.BL003, message: err.message }, err.httpStatus);
    }
    console.error('[POST /api/maintenance/tickets/assign]', err);
    return internalError(E.SV001, err);
  }
}
