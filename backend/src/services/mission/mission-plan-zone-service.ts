import { parseWaypoints } from '@/backend/utils/planning-waypoints';
import {
  checkPointAgainstZones,
  hasZones,
  pointInPolygon,
  readOperationZones,
  type LatLngTuple,
  type OperationZones,
} from '@/lib/operation-zones';
import { prisma } from '@/lib/prisma';

/**
 * An internal (pilot-created) mission needs no OPM authorization when its mission plan
 * is entirely inside the geofence of the chosen system and does not touch a red or
 * unsurveyed zone. A mission without a plan (an "open" mission) always needs it.
 */

const SAMPLE_STEP_METERS = 20;
const MAX_SAMPLES = 5000;

export interface PlanZoneCheck {
  covered: boolean;
  reason: string | null;
}

function metersBetween(a: LatLngTuple, b: LatLngTuple): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The plan's vertices plus evenly spaced points along every leg (and the closing leg of an area). */
function samplePlan(points: LatLngTuple[], closed: boolean): LatLngTuple[] {
  const out: LatLngTuple[] = [...points];
  const legs = closed ? points.length : points.length - 1;
  for (let i = 0; i < legs; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const parts = Math.min(Math.ceil(metersBetween(a, b) / SAMPLE_STEP_METERS), 500);
    for (let k = 1; k < parts; k++) {
      if (out.length >= MAX_SAMPLES) return out;
      const f = k / parts;
      out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
    }
  }
  return out;
}

/** Pure decision, exported for tests. `waypoints` are the plan's points in order. */
export function checkPlanAgainstZones(waypoints: { lat: number; lng: number }[] | null, zones: OperationZones): PlanZoneCheck {
  if (!waypoints || waypoints.length < 2) return { covered: false, reason: 'The mission has no plan map.' };
  if (!hasZones(zones)) return { covered: false, reason: 'The system has no operation zones.' };
  const hasGeofence = !!zones.perimeter || zones.zones.some((z) => z.kind === 'green' && z.shape === 'polygon');
  if (!hasGeofence) return { covered: false, reason: 'The system has no geofence (perimeter or green zone).' };

  const points: LatLngTuple[] = waypoints.map((w) => [w.lat, w.lng]);
  const isArea = points.length >= 3;

  for (const [lat, lng] of samplePlan(points, isArea)) {
    const { clear, warnings } = checkPointAgainstZones(lat, lng, zones);
    if (clear) continue;
    const w = warnings[0];
    const zone = w.zoneName ? ` "${w.zoneName}"` : '';
    const reason = w.type === 'red' ? `The plan crosses red zone${zone}.`
      : w.type === 'unsurveyed' ? `The plan crosses unsurveyed zone${zone}.`
        : 'The plan is outside the geofence of the system.';
    return { covered: false, reason };
  }

  // A plan that is an area can fully surround a small red / unsurveyed zone without its outline touching it.
  if (isArea) {
    for (const z of zones.zones) {
      if (z.kind !== 'red' && z.kind !== 'unsurveyed') continue;
      if (z.points.some(([lat, lng]) => pointInPolygon(lat, lng, points))) {
        return { covered: false, reason: `The plan contains ${z.kind === 'red' ? 'red' : 'unsurveyed'} zone${z.name ? ` "${z.name}"` : ''}.` };
      }
    }
  }
  return { covered: true, reason: null };
}

/**
 * True when the mission plan is inside the system's geofence and clear of red / unsurveyed zones,
 * so the mission needs no OPM authorization. False for no plan, no system, or anything unverifiable.
 */
export async function planSkipsOpmApproval(
  ownerId: number,
  toolId: number | null | undefined,
  missionPlanningId: number | null | undefined,
): Promise<boolean> {
  if (!toolId || !missionPlanningId) return false;
  const [tool, plan] = await Promise.all([
    prisma.tool.findFirst({ where: { tool_id: toolId, fk_owner_id: ownerId }, select: { tool_metadata: true } }),
    prisma.planning_logbook.findFirst({ where: { mission_planning_id: missionPlanningId, fk_owner_id: ownerId }, select: { waypoints: true } }),
  ]);
  if (!tool || !plan) return false;
  return checkPlanAgainstZones(parseWaypoints(plan.waypoints), readOperationZones(tool.tool_metadata)).covered;
}
