import { addReport, uploadAttachment } from '@/backend/services/system/maintenance-ticket';
import { getTicketAssignee } from '@/backend/services/system/maintenance-ticket-queries';
import { requireAuth, requireFeatureAccess, userHasSubRole } from '@/lib/auth/api-auth';
import { roleHasPermission } from '@/lib/auth/roles';
import { TicketRuleError } from '@/backend/services/system/maintenance-ticket-errors';
import { apiError, forbidden, internalError, zodError, ruleError } from '@/lib/api-error';
import { E } from '@/lib/error-codes';
import { NextRequest, NextResponse } from 'next/server';
import z from 'zod';

const CLOSE_TICKET_ROLES = ['RM', 'ADMIN', 'SUPERADMIN'];

const addReportSchema = z.object({
  ticket_id: z.coerce.number().int(),
  report_text: z.string().min(1, "Report text is required"),
  work_start: z.string().optional(),
  work_end: z.string().optional(),
  report_by: z.string().optional(),
  close_report: z.enum(['Y']).optional(),
});

const MAX_SIZE_BYTES = 10 * 1024 * 1024;

export async function POST(req: NextRequest) {
  try {
    const { session, error } = await requireAuth();
    if (error) return error;

    const { error: featureError } = await requireFeatureAccess('systems_maintenance_tickets', 'edit');
    if (featureError) return featureError;

    const formData = await req.formData();

    const validation = addReportSchema.safeParse({
      ticket_id:    formData.get('ticket_id'),
      report_text:  formData.get('report_text'),
      work_start:   formData.get('work_start') || undefined,
      work_end:     formData.get('work_end') || undefined,
      report_by:    formData.get('report_by') || undefined,
      close_report: formData.get('close_report') || undefined,
    });

    if (!validation.success) {
      return zodError(E.VL001, validation.error);
    }

    const userId = session!.user.userId;
    const role = session!.user.role;
    const hasConfig = roleHasPermission(role, 'view_config');

    if (!hasConfig) {
      // PIC_TECHNICIAN assigned to this ticket may submit reports but cannot close
      const [assignee, hasTechSubRole] = await Promise.all([
        getTicketAssignee(validation.data.ticket_id),
        userHasSubRole(userId, 'PIC_TECHNICIAN'),
      ]);
      if (assignee !== userId || !hasTechSubRole) {
        return forbidden(E.PX001);
      }
      if (validation.data.close_report === 'Y') {
        return forbidden(E.PX001);
      }
    } else if (validation.data.close_report === 'Y' && !CLOSE_TICKET_ROLES.includes(role ?? '')) {
      return forbidden(E.PX001);
    }

    await addReport({
      ticket_id:      validation.data.ticket_id,
      report_text:    validation.data.report_text,
      work_start:     validation.data.work_start,
      work_end:       validation.data.work_end,
      report_by:      validation.data.report_by ?? 'web',
      reporter_email:   session!.user.email,
      reporter_user_id: session!.user.userId,
      close_report:     validation.data.close_report,
    });

    const file = formData.get('file');
    if (file instanceof File && file.size > 0) {
      if (file.size > MAX_SIZE_BYTES) {
        return apiError(E.VL007, 413);
      }
      await uploadAttachment(
        validation.data.ticket_id,
        file,
        'Intervention report attachment',
        validation.data.report_by ?? 'web',
        session!.user.userId,
      );
    }

    return NextResponse.json({ status: 'OK' });
  } catch (err) {
    if (err instanceof TicketRuleError) {
      return ruleError(err);
    }
    console.error('[POST /api/maintenance/tickets/report]', err);
    return internalError(E.SV001, err);
  }
}
