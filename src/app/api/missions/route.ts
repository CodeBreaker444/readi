import {
  deleteFlightRequest,
  getFlightRequestsByExternalIds,
  recordFlightRequestProxyMeta,
  updateFlightRequestStatus,
  upsertFlightRequestByExternalId,
} from '@/backend/services/mission/flight-request-service';
import { actorFromApiKey, logFlightRequestEvent } from '@/backend/services/mission/flight-request-audit';
import { internalError, zodError } from '@/lib/api-error';
import { zDateString } from '@/lib/zod-date';
import { requireApiKey, type ApiKeySession } from '@/lib/auth/api-key-auth';
import { E } from '@/lib/error-codes';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

const LocalizationSchema = z.object({
  type:        z.string().min(1, 'type is required'),
  highway:     z.string().optional(),
  carriageway: z.string().optional(),
  kmStart:     z.number().optional(),
  kmEnd:       z.number().optional(),
}).catchall(z.unknown());

// GeoJSON order: [longitude, latitude, altitude?]
const WaypointSchema = z.object({
  type: z.literal('Point'),
  coordinates: z.array(z.number()).min(2).max(3)
    .refine((c) => c[0] >= -180 && c[0] <= 180, { message: 'longitude (coordinates[0]) must be between -180 and 180' })
    .refine((c) => c[1] >= -90 && c[1] <= 90, { message: 'latitude (coordinates[1]) must be between -90 and 90' }),
});

const MissionItemSchema = z.object({
  missionId:     z.string().min(1, 'missionId is required'),
  startDateTime: zDateString().optional(),
  waypoint:      WaypointSchema,
});

// New batch format: PMVD sends a list of pre-generated mission IDs with their scheduled times
const BatchMissionSchema = z.object({
  type:          z.string().optional(),
  target:        z.string().max(255).optional(),
  user_timezone: z.string().optional(),
  localization:  LocalizationSchema.optional(),
  missions:      z.array(MissionItemSchema).min(1, 'missions array must not be empty').max(10, 'Maximum 10 missions can be created per request'),
  priority:      z.string().max(20).optional(),
  notes:         z.string().optional(),
  operator:      z.string().max(100).optional(),
});

// Legacy single-mission format
const SingleMissionSchema = z.object({
  missionId:     z.string().min(1, 'missionId is required'),
  type:          z.string().optional(),
  target:        z.string().max(255).optional(),
  localization:  LocalizationSchema.optional(),
  waypoint:      WaypointSchema.required(),
  startDateTime: zDateString().optional(),
  priority:      z.string().max(20).optional(),
  notes:         z.string().optional(),
  operator:      z.string().max(100).optional(),
});


/** Audit entry for a request a client's DCC sent (new, or re-sent and updated). */
function auditInbound(
  session: ApiKeySession,
  missionId: string,
  result: { request_id: number; created: boolean; dcc_status: string },
): void {
  logFlightRequestEvent({
    eventType: result.created ? 'CREATE' : 'UPDATE',
    requestId: result.request_id,
    ownerId: session.owner_id,
    description: result.created
      ? `Flight request ${missionId} received from the client's Control Center (status ${result.dcc_status})`
      : `Flight request ${missionId} re-sent by the client's Control Center and updated (status ${result.dcc_status})`,
    actor: actorFromApiKey(session),
    metadata: {
      api_key_id: session.api_key_id,
      client_id: session.client_id,
      status: result.dcc_status,
      ...(session.proxy ? { proxy_source: session.proxy.source, proxy_event_id: session.proxy.eventId } : {}),
    },
  });
}

export async function POST(req: NextRequest) {
  try {
    const { session, error } = await requireApiKey(req);
    if (error) return error;

    // Headers added by the VPN proxy (VPN companies only); stored on every request this call touches.
    const proxyMeta = {
      proxy_source:   session!.proxy?.source ?? null,
      proxy_event_id: session!.proxy?.eventId ?? null,
    };

    const body = await req.json();

    // Detect new batch format
    if (Array.isArray(body.missions)) {
      const parsed = BatchMissionSchema.safeParse(body);
      if (!parsed.success) return zodError(E.VL001, parsed.error);

      const { type, target, localization, priority, notes, operator } = parsed.data;
      const missionItems = parsed.data.missions;

      const created: Array<{ missionId: string; dcc_status: string; reason?: string }> = [];
      const createdIds: number[] = [];
      const results: Array<{ missionId: string; result: { request_id: number; created: boolean; dcc_status: string } }> = [];

      for (const item of missionItems) {
        try {
          const result = await upsertFlightRequestByExternalId({
            owner_id:            session!.owner_id,
            api_key_id:          session!.api_key_id,
            client_id:           session!.client_id,
            external_mission_id: item.missionId,
            mission_type:        type,
            target,
            localization:        localization as Record<string, unknown> | undefined,
            waypoint:            item.waypoint as Record<string, unknown> | undefined,
            start_datetime:      item.startDateTime,
            priority,
            notes,
            operator,
            ...proxyMeta,
          });
          if (result.created) createdIds.push(result.request_id);
          results.push({ missionId: item.missionId, result });
          // REJECTED = waypoint outside the operation zones of every system assigned to this client.
          created.push({ missionId: item.missionId, dcc_status: result.dcc_status, ...(result.reason ? { reason: result.reason } : {}) });
        } catch (err: any) {
          // Rollback all newly-created missions in this batch (updates to
          // pre-existing requests are left as-is — nothing to roll back to)
          await Promise.allSettled(createdIds.map(id => deleteFlightRequest(id, session!.owner_id)));
          return NextResponse.json(
            {
              code: 0,
              status: 'ERROR',
              message: `Failed to create mission '${item.missionId}': ${err.message}. ${createdIds.length} previously created mission(s) in this batch have been rolled back.`,
            },
            { status: 500 },
          );
        }
      }

      for (const r of results) auditInbound(session!, r.missionId, r.result);

      return NextResponse.json({
        code:      1,
        status:    'SUCCESS',
        message:   'Mission requests received',
        missions:  created,
        timestamp: Math.floor(Date.now() / 1000),
        dataRows:  created.length,
      });
    }

    // Legacy single-mission format
    const parsed = SingleMissionSchema.safeParse(body);
    if (!parsed.success) return zodError(E.VL001, parsed.error);

    const {
      missionId, type, target, localization,
      waypoint, startDateTime, priority, notes, operator,
    } = parsed.data;

    // A missionId DCC already sent (e.g. retried after a timeout) is
    // treated as an update to that existing request rather than a rejected
    // duplicate 
    const result = await upsertFlightRequestByExternalId({
      owner_id:            session!.owner_id,
      api_key_id:          session!.api_key_id,
      client_id:           session!.client_id,
      external_mission_id: missionId,
      mission_type:        type,
      target,
      localization:        localization as Record<string, unknown> | undefined,
      waypoint:            waypoint as Record<string, unknown> | undefined,
      start_datetime:      startDateTime,
      priority,
      notes,
      operator,
      ...proxyMeta,
    });
    auditInbound(session!, missionId, result);

    return NextResponse.json({
      code:       1,
      status:     'SUCCESS',
      message:    result.created ? 'Mission request received' : 'Mission request updated',
      missionId,
      dcc_status: result.dcc_status,
      ...(result.reason ? { reason: result.reason } : {}),
      timestamp:  Math.floor(Date.now() / 1000),
      dataRows:   1,
    });
  } catch (err) {
    console.error('[POST /api/missions]', err);
    return internalError(E.SV001, err);
  }
}

const DeleteSchema = z.object({
  missionIds: z.array(z.string().min(1)).min(1, 'missionIds must have at least 1 entry').max(10, 'Maximum 10 missions can be deleted at once'),
});

export async function DELETE(req: NextRequest) {
  try {
    const { session, error } = await requireApiKey(req);
    if (error) return error;

    const body = await req.json().catch(() => null);
    const parsed = DeleteSchema.safeParse(body);
    if (!parsed.success) return zodError(E.VL001, parsed.error);

    const { missionIds } = parsed.data;

    // Pre-fetch all records to validate before making any changes
    const records = await getFlightRequestsByExternalIds(missionIds, session!.owner_id, session!.client_id);

    // Check for missions that don't exist
    const foundIds = new Set(records.map(r => r.external_mission_id));
    const notFound = missionIds.filter(id => !foundIds.has(id));
    if (notFound.length > 0) {
      return NextResponse.json(
        {
          code: 0,
          status: 'ERROR',
          message: `Mission ID(s) not found: ${notFound.join(', ')}. No changes made.`,
        },
        { status: 404 },
      );
    }

    // Check for already-cancelled missions
    const alreadyCancelled = records
      .filter(r => r.dcc_status === 'CANCELLED')
      .map(r => r.external_mission_id);
    if (alreadyCancelled.length > 0) {
      return NextResponse.json(
        {
          code: 0,
          status: 'ERROR',
          message: `Mission ID(s) already cancelled: ${alreadyCancelled.join(', ')}. No changes made.`,
        },
        { status: 409 },
      );
    }

    // Cancel sequentially — rollback (revert to previous status) on any DB error
    const cancelled: Array<{ request_id: number; previousStatus: string }> = [];

    for (const record of records) {
      try {
        await updateFlightRequestStatus(record.request_id, session!.owner_id, 'CANCELLED');
        cancelled.push({ request_id: record.request_id, previousStatus: record.dcc_status });
      } catch (err: any) {
        // Rollback: revert all previously cancelled records to their original status
        await Promise.allSettled(
          cancelled.map(c => updateFlightRequestStatus(c.request_id, session!.owner_id, c.previousStatus)),
        );
        return NextResponse.json(
          {
            code: 0,
            status: 'ERROR',
            message: `Failed to cancel mission '${record.external_mission_id}': ${err.message}. ${cancelled.length} previously cancelled mission(s) in this batch have been reverted.`,
          },
          { status: 500 },
        );
      }
    }

    // VPN companies: keep the proxy headers of the cancellation on the cancelled requests.
    // The cancellation itself has succeeded, so a failure here is only logged.
    if (session!.proxy) {
      await recordFlightRequestProxyMeta(
        cancelled.map(c => c.request_id),
        session!.owner_id,
        { proxy_source: session!.proxy.source, proxy_event_id: session!.proxy.eventId },
      ).catch((err) => console.error('[DELETE /api/missions] storing proxy headers failed:', err));
    }

    for (const c of cancelled) {
      const record = records.find(r => r.request_id === c.request_id)!;
      logFlightRequestEvent({
        eventType: 'UPDATE',
        requestId: c.request_id,
        ownerId: session!.owner_id,
        description: `Flight request ${record.external_mission_id} cancelled by the client's Control Center (was ${c.previousStatus})`,
        actor: actorFromApiKey(session!),
        metadata: {
          api_key_id: session!.api_key_id,
          client_id: session!.client_id,
          previous_status: c.previousStatus,
          ...(session!.proxy ? { proxy_source: session!.proxy.source, proxy_event_id: session!.proxy.eventId } : {}),
        },
      });
    }

    return NextResponse.json({
      code:    1,
      status:  'SUCCESS',
      results: records.map(r => ({
        missionId: r.external_mission_id,
        status:    'cancelled',
        message:   `Mission '${r.external_mission_id}' cancelled`,
      })),
    });
  } catch (err) {
    console.error('[DELETE /api/missions]', err);
    return internalError(E.SV001, err);
  }
}
