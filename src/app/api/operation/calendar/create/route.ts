import { notifyDccMissionCreation } from '@/backend/services/mission/dcc-callback-service'
import { authorizeMissionWithDFlight } from '@/backend/services/integrations/dflight-mission-authorization-service'
import { notifyPilotAssignment } from '@/backend/services/notification/notification-service'
import { sendCalendarEventCreatedModuleEmail, sendMissionAssignedModuleEmail } from '@/backend/services/settings/module-email-notification-service'
import { createOperationCalendarEntry, deleteOperationCalendarEntry } from '@/backend/services/operation/operation-calendar-service'
import { apiError, internalError } from '@/lib/api-error'
import { resolveNewMissionPilot } from '@/lib/auth/pilot-assignment'
import { logEvent } from '@/backend/services/auditLog/audit-log'
import { logPilotRuleRejected } from '@/backend/services/operation/pilot-rule-audit'
import { getUserName } from '@/backend/services/shared/entity-names'
import { requireFeatureAccess, requirePermission } from '@/lib/auth/api-auth'
import { E } from '@/lib/error-codes'
import { NextRequest, NextResponse } from 'next/server'

export async function POST(req: NextRequest) {
  try {
    const { session, error } = await requirePermission('view_operations')
    if (error) return error

    const { error: featureError } = await requireFeatureAccess('operation_calendar', 'create')
    if (featureError) return featureError

    const body = await req.json()
    // A PIC (managers included) only creates missions they fly: no pilot means themselves, another pilot is refused.
    const pilot = resolveNewMissionPilot(session!.user, body.fk_pilot_user_id ? Number(body.fk_pilot_user_id) : null)
    if (!pilot.ok) {
      const target = await getUserName(Number(body.fk_pilot_user_id))
      logPilotRuleRejected(session!.user, {
        code: 'PX007',
        description: `Refused creating calendar mission${body.mission_name ? ` '${body.mission_name}'` : ''} with pilot ${target ?? `user #${body.fk_pilot_user_id}`}`,
        metadata: { requestedPilotId: Number(body.fk_pilot_user_id) },
      })
      return apiError(E.PX007, 403)
    }
    body.fk_pilot_user_id = pilot.pilotId
    const result = await createOperationCalendarEntry(body, session!.user.ownerId)

    const pilotName = body.fk_pilot_user_id ? await getUserName(Number(body.fk_pilot_user_id)) : null
    for (const m of result.missions) {
      logEvent({
        eventType: 'CREATE',
        entityType: 'operation',
        entityId: m.pilotMissionId,
        description: `Created operation '${m.dccMissionId}'${body.mission_name ? ` — ${body.mission_name}` : ''} from the calendar${pilotName ? ` (pilot: ${pilotName})` : ''}`,
        userId: session!.user.userId,
        userName: session!.user.fullname,
        userEmail: session!.user.email,
        userRole: session!.user.role,
        ownerId: session!.user.ownerId,
      })
    }

    const dcc = await notifyDccMissionCreation(session!.user.ownerId, {
      type: 'ON-DEMAND',
      target: body.mission_name ?? undefined,
      localization: body.location ? { type: 'POINT', address: body.location } : undefined,
      missions: result.missions.map((m) => ({
        missionId: m.dccMissionId,
        startDateTime: m.startDateTime,
      })),
      notes: body.notes ?? undefined,
      operator: session!.user.email ?? undefined,
    }, body.fk_client_id ? Number(body.fk_client_id) : null)

    // D-Flight authorization + flytrelay watch registration — no-op unless the
    // owner has D-Flight enabled; never blocks mission creation on failure.
    for (const m of result.missions) {
      const { create, watch } = await authorizeMissionWithDFlight(m.pilotMissionId, session!.user.ownerId)
      if (create.outcome === 'error') {
        console.warn('[POST /api/operation/calendar/create] D-Flight authorization failed (non-fatal):', create.message)
      }
      if (watch?.outcome === 'error') {
        console.warn('[POST /api/operation/calendar/create] flytrelay watch registration failed (non-fatal):', watch.message)
      }
    }

    if (body.fk_pilot_user_id) {
      await notifyPilotAssignment(
        result.missions.map((m) => ({
          pilotUserId: body.fk_pilot_user_id,
          missionId: m.pilotMissionId,
          missionCode: m.dccMissionId,
          fromUserId: session!.user.userId,
        })),
      )
      sendMissionAssignedModuleEmail(session!.user.ownerId, {
        missionCode: result.missions.map((m) => m.dccMissionId).join(', '),
        missionType: 'Mission',
        assignedBy: session!.user.fullname,
        role: 'Pilot',
        scheduledDate: result.missions[0]?.startDateTime ?? null,
        description: body.notes ?? undefined,
      }, [Number(body.fk_pilot_user_id)]).catch((err) => console.error('[calendar/create] assigned email failed:', err))
    }

    const first = result.missions[0]
    sendCalendarEventCreatedModuleEmail(session!.user.ownerId, {
      title: body.mission_name || first?.dccMissionId || 'Mission',
      missionCode: first?.dccMissionId ?? null,
      by: session!.user.fullname,
      startDate: first?.startDateTime ?? null,
      location: body.location ?? null,
      description: body.notes ?? null,
    }).catch((err) => console.error('[calendar/create] calendar notification failed:', err))



    if (dcc.outcome === 'http_error' || dcc.outcome === 'network_error') {
      console.warn('[POST /api/operation/calendar/create] DCC notification failed (non-fatal):', dcc.message);
    }

    return NextResponse.json({ success: true, operationId: result.firstMissionId, dcc })
  } catch (err) {
    console.error('[POST /api/operation/calendar/create]', err)
    return internalError(E.SV001, err)
  }
}
