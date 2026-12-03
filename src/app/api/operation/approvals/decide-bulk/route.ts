import { logEvent } from '@/backend/services/auditLog/audit-log';
import { getMissionLabel } from '@/backend/services/shared/entity-names';
import { ApprovalError, canDecideApproval, decideMissionApproval } from '@/backend/services/operation/mission-approval-service';
import { internalError, zodError } from '@/lib/api-error';
import { requireFeatureAccess, requirePermission } from '@/lib/auth/api-auth';
import { E } from '@/lib/error-codes';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

const Schema = z.object({
  mission_ids: z.array(z.number().int().positive()).min(1).max(100),
  decision: z.enum(['APPROVED', 'DENIED']),
  note: z.string().max(500).optional(),
});

/**
 * Approve or deny several internal flight requests in one call. Each request goes through the
 * same checks as a single decision (department, first-come-wins, D-Flight on approval, pilot
 * notification); one request failing does not stop the others. A note (deny reason) applies to all.
 */
export async function POST(req: NextRequest) {
  try {
    const { session, error } = await requirePermission('view_operations_full');
    if (error) return error;

    const { error: featureError } = await requireFeatureAccess('operation_flight_requests', 'edit');
    if (featureError) return featureError;

    if (!canDecideApproval(session!.user)) {
      return NextResponse.json({ code: 0, error: 'Only an OPM can decide on mission approvals.' }, { status: 403 });
    }

    const parsed = Schema.safeParse(await req.json());
    if (!parsed.success) return zodError(E.VL001, parsed.error);

    const { decision, note } = parsed.data;
    const requestIds = [...new Set(parsed.data.mission_ids)];
    const verb = decision === 'APPROVED' ? 'approved' : 'denied';

    const decided: number[] = [];
    const missionIds: number[] = [];
    const failed: { mission_id: number; error: string }[] = [];
    const dflightErrors: { missionCode: string; message: string }[] = [];

    // Sequential on purpose: recurring siblings of an earlier request are decided with it,
    // and D-Flight / notifications should not be fired in a burst.
    for (const id of requestIds) {
      try {
        const result = await decideMissionApproval(session!.user, id, decision, note);
        decided.push(id);
        missionIds.push(...result.missionIds);
        dflightErrors.push(...result.dflightErrors);

        const missionLabel = await getMissionLabel(id);
        logEvent({
          eventType: 'UPDATE',
          entityType: 'operation',
          entityId: id,
          description: `Mission ${missionLabel}${verb} by OPM (bulk ${decision === 'APPROVED' ? 'approval' : 'denial'})${result.missionIds.length > 1 ? ` (${result.missionIds.length} recurring missions)` : ''}`,
          userId: session!.user.userId,
          userName: session!.user.fullname,
          userEmail: session!.user.email,
          userRole: session!.user.role,
          ownerId: session!.user.ownerId,
        });
      } catch (err) {
        if (err instanceof ApprovalError) {
          // A recurring sibling already decided earlier in this batch is not a failure.
          if (err.status === 409 && missionIds.includes(id)) continue;
          failed.push({ mission_id: id, error: err.message });
        } else {
          console.error('[approvals/decide-bulk] failed for mission', id, err);
          failed.push({ mission_id: id, error: 'Could not save the decision' });
        }
      }
    }

    return NextResponse.json({
      code: decided.length > 0 ? 1 : 0,
      message: `${decided.length} request(s) ${verb}`,
      decision,
      decided,
      mission_ids: missionIds,
      failed,
      dflight_errors: dflightErrors.length ? dflightErrors : undefined,
    });
  } catch (err) {
    return internalError(E.SV001, err);
  }
}
