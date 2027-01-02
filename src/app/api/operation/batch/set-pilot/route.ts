import { logEvent } from '@/backend/services/auditLog/audit-log';
import { batchSetPilot } from '@/backend/services/operation/operation-service';
import { notifyPilotAssignment } from '@/backend/services/notification/notification-service';
import { sendMissionAssignedModuleEmail } from '@/backend/services/settings/module-email-notification-service';
import { apiError, internalError } from '@/lib/api-error';
import { requirePermission } from '@/lib/auth/api-auth';
import { canChangePilot, isSelfAssignOnly } from '@/lib/auth/pilot-assignment';
import { E } from '@/lib/error-codes';
import { logPilotRuleRejected } from '@/backend/services/operation/pilot-rule-audit';
import { getUserName } from '@/backend/services/shared/entity-names';
import { NextRequest, NextResponse } from 'next/server';
import { z, ZodError } from 'zod';

const schema = z.object({
  mission_ids: z.array(z.number().int().positive()).min(1),
  pilot_id: z.number().int().positive(),
});

export async function POST(req: NextRequest) {
  try {
    const { session, error } = await requirePermission('view_operations');
    if (error) return error;

    const ownerId = session!.user.ownerId;
    const body = await req.json();
    const { mission_ids, pilot_id } = schema.parse(body);

    // A PIC (managers included) may only add themselves to missions that have no pilot yet.
    const restricted = isSelfAssignOnly(session!.user);
    if (restricted && !canChangePilot(session!.user, pilot_id, null)) {
      const target = await getUserName(pilot_id);
      logPilotRuleRejected(session!.user, {
        code: 'PX007',
        description: `Refused batch set pilot '${target ?? `user #${pilot_id}`}' on ${mission_ids.length} operation(s)`,
        metadata: { requestedPilotId: pilot_id, mission_ids },
      });
      return apiError(E.PX007, 403);
    }

    // pilot can only be set on PLANNED missions (and, for restricted users, only pilot-less ones)
    const result = await batchSetPilot(mission_ids, pilot_id, ownerId, restricted, session!.user.userId);

    if (result.updatedMissions.length > 0) {
      await notifyPilotAssignment(
        result.updatedMissions.map((m) => ({
          pilotUserId: pilot_id,
          missionId:   m.id,
          missionCode: m.code,
          fromUserId:  session!.user.userId,
        })),
      );
      sendMissionAssignedModuleEmail(ownerId, {
        missionCode: result.updatedMissions.map((m) => m.code).join(', '),
        missionType: 'Mission',
        assignedBy: session!.user.fullname,
        assignedTo: result.pilotName,
        role: 'Pilot',
      }, [pilot_id]).catch((err) => console.error('[batch/set-pilot] assigned email failed:', err));
    }

    logEvent({
      eventType: 'UPDATE',
      entityType: 'operation',
      description: `Batch set pilot '${result.pilotName}' on ${result.updated.length} operation(s)`
        + (result.updatedMissions.length ? `: ${result.updatedMissions.map((m) => m.code).join(', ')}` : '')
        + (result.skipped.length ? ` (${result.skipped.length} skipped)` : ''),
      userId: session!.user.userId,
      userName: session!.user.fullname,
      userEmail: session!.user.email,
      userRole: session!.user.role,
      ownerId,
      metadata: {
        pilot_id,
        updated_ids: result.updated,
        skipped_ids: result.skipped,
      },
    });

    return NextResponse.json({
      updated: result.updated.length,
      skipped: result.skipped.length,
      updated_ids: result.updated,
      skipped_ids: result.skipped,
    });
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json({ error: 'Validation failed', details: err.flatten() }, { status: 400 });
    }
    console.error('[POST /api/operation/batch/set-pilot]', err);
    return internalError(E.SV001,err)   
  }
}
