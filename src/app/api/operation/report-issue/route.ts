import { logEvent } from '@/backend/services/auditLog/audit-log';
import { sendNotificationToRoles } from '@/backend/services/notification/notification-service';
import { getComponentsForMaintenanceCycle } from '@/backend/services/operation/maintenance-cycle-service';
import { assertComponentsTicketable, assertNoOpenTicketForTool, hasOpenTicketForTool } from '@/backend/services/system/maintenance-ticket-guards';
import { createTicket } from '@/backend/services/system/maintenance-ticket';
import { getComponentStatusesForTool, getTicketBlockedComponentIds, setComponentsOperationalStatus, setSystemOperationalStatus } from '@/backend/services/system/maintenance-ticket-components';import { requirePermission } from '@/lib/auth/api-auth';
import { apiError, internalError } from '@/lib/api-error';
import { E } from '@/lib/error-codes';
import { NextRequest, NextResponse } from 'next/server';

export async function GET(req: NextRequest) {
  try {
    const { session, error } = await requirePermission('view_operations');
    if (error) return error;

    const toolId = Number(req.nextUrl.searchParams.get('tool_id'));
    if (!toolId) return NextResponse.json({ has_open_ticket: false, components: [] });

    const [hasOpen, systemData] = await Promise.all([
      hasOpenTicketForTool(toolId),
      getComponentsForMaintenanceCycle(toolId, session!.user.ownerId).catch(() => null),
    ]);

    const [statuses, ticketBlocked] = await Promise.all([
      getComponentStatusesForTool(toolId),
      getTicketBlockedComponentIds(toolId),
    ]);

    return NextResponse.json({
      has_open_ticket: hasOpen,
      components: (systemData?.components ?? []).map((c) => ({
        ...c,
        component_status: statuses.get(c.component_id) ?? 'OPERATIONAL',
        ticket_blocked: ticketBlocked.has(c.component_id),
      })),
    });
  } catch (err) {
    return internalError(E.SV001, err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { session, error } = await requirePermission('view_operations');
    if (error) return error;

    const body = await req.json();
    const { fk_tool_id, issue_description, priority, selected_component_ids } = body;

    if (!fk_tool_id || typeof fk_tool_id !== 'number') {
      return apiError(E.VL001, 400, { fk_tool_id: ['fk_tool_id is required'] });
    }

    if (!issue_description || typeof issue_description !== 'string' || !issue_description.trim()) {
      return apiError(E.VL001, 400, { issue_description: ['issue_description is required'] });
    }

    try {
      await assertNoOpenTicketForTool(fk_tool_id);
    } catch (err: any) {
      return apiError(E.BL005, 409);
    }

    const selectedIds: number[] = Array.isArray(selected_component_ids) ? selected_component_ids : [];
    try {
      await assertComponentsTicketable(fk_tool_id, selectedIds);
    } catch (err: any) {
      return NextResponse.json({ status: 'ERROR', message: err.message }, { status: 400 });
    }

    const ticket_id = await createTicket({
      fk_owner_id: session!.user.ownerId,
      fk_tool_id,
      components: selectedIds,
      type: 'STANDARD',
      priority,
      opened_by: session!.user.fullname,
      fk_user_id: session!.user.userId,
      reporter_name: session!.user.fullname,
      reporter_email: session!.user.email,
      note: issue_description.trim(),
    });

    // Mark system as NOT_OPERATIONAL
    await setSystemOperationalStatus(fk_tool_id, 'NOT_OPERATIONAL');

    const componentIds: number[] = Array.isArray(selected_component_ids) ? selected_component_ids : [];
    if (componentIds.length > 0) {
      await setComponentsOperationalStatus(componentIds, 'NOT_OPERATIONAL');
    }

    const systemData = await getComponentsForMaintenanceCycle(fk_tool_id, session!.user.ownerId).catch(() => null);
    const systemCode = (systemData as any)?.tool_code ?? `System #${fk_tool_id}`;

    logEvent({
      eventType: 'CREATE',
      entityType: 'maintenance_ticket',
      entityId: ticket_id,
      description: `Issue reported on ${systemCode} by ${session!.user.fullname}: ${issue_description.trim().slice(0, 120)}`,
      userId: session!.user.userId,
      userName: session!.user.fullname,
      userEmail: session!.user.email,
      userRole: session!.user.role,
      ownerId: session!.user.ownerId,
      metadata: { fk_tool_id, priority, component_ids: componentIds },
    });

    const notifTitle = `Issue Reported — ${systemCode}`;
    const notifMsg = `${session!.user.fullname} reported an issue on ${systemCode}: ${issue_description.trim().slice(0, 120)}`;
    sendNotificationToRoles(
      session!.user.ownerId,
      ['ADMIN', 'OPM'],
      notifTitle,
      notifMsg,
      '/systems/maintenance-tickets',
      'maintenance.ticket_created'
    ).catch(() => { });

    return NextResponse.json({ status: 'OK', ticket_id });
  } catch (err) {
    console.error('[POST /api/operation/report-issue]', err);
    return internalError(E.SV001, err);
  }
}
