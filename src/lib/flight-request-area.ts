import {
  checkPointAgainstZones,
  LINE_BUFFER_METERS,
  type LatLngTuple,
  type OperationZones,
  type ZoneCheckResult,
  type ZoneWarning,
} from '@/lib/operation-zones';
import { z } from 'zod';

/**
 * Requested location of a flight request: a GeoJSON Point, or a GeoJSON Polygon when the
 * client asks for an area to be flown. Shared by the API (validation, zone check) and the UI.
 *
 * GeoJSON positions are [longitude, latitude, altitude?]; everything returned here is [lat, lng].
 */

/** Most positions a requested polygon may have, including the closing one. */
export const MAX_AREA_POSITIONS = 500;
export const MAX_AREA_CORNERS = MAX_AREA_POSITIONS - 1;
/** Smaller areas are treated as a mistake (all corners on one line, or the same spot repeated). */
export const MIN_AREA_M2 = 1;
/**
 * Differences up to this distance are ignored when an area is compared with zones, so an area
 * drawn exactly along a zone border (coordinates are often rounded) is not refused.
 */
export const AREA_TOLERANCE_METERS = 0.5;

const EARTH_RADIUS = 6371000;
type XY = [number, number];

// ── Validation ──────────────────────────────────────────────────────────────

const positionSchema = z.array(z.number()).min(2).max(3)
  .refine((c) => c[0] >= -180 && c[0] <= 180, { message: 'longitude (coordinates[0]) must be between -180 and 180' })
  .refine((c) => c[1] >= -90 && c[1] <= 90, { message: 'latitude (coordinates[1]) must be between -90 and 90' });

/** Why a ring of valid positions is not a usable area; null when it is. */
function ringProblem(ring: number[][]): string | null {
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) return 'the first and last polygon positions must be the same (closed ring)';
  const open = openRing(ring);
  if (open.length < 3) return 'a polygon needs at least 3 different positions';
  const lngs = open.map((p) => p[1]);
  if (Math.max(...lngs) - Math.min(...lngs) > 180) return 'a polygon must not cross the 180° meridian';
  if (selfIntersects(open.map(([lat, lng]) => [lng, lat]))) return 'polygon edges must not cross or touch each other';
  if (areaSquareMeters(open) < MIN_AREA_M2) return 'the polygon has no area';
  return null;
}

const pointWaypointSchema = z.object({ type: z.literal('Point'), coordinates: positionSchema });

const polygonWaypointSchema = z.object({
  type: z.literal('Polygon'),
  coordinates: z.array(
    z.array(positionSchema)
      .min(4, 'a polygon needs at least 4 positions (the first one repeated at the end)')
      .max(MAX_AREA_POSITIONS, `a polygon can have at most ${MAX_AREA_POSITIONS} positions`),
  )
    .min(1, 'polygon coordinates must contain one ring')
    .max(1, 'polygons with holes are not supported'),
}).superRefine((v, ctx) => {
  // Also runs when the checks above failed: they already reported these, and a huge ring must not be examined.
  const ring = v.coordinates[0];
  if (v.coordinates.length !== 1 || ring.length < 4 || ring.length > MAX_AREA_POSITIONS || ring.some((c) => c.length < 2)) return;
  const problem = ringProblem(ring);
  if (problem) ctx.addIssue({ code: 'custom', path: ['coordinates'], message: problem });
});

/** `waypoint` of a flight request: GeoJSON Point or Polygon (one ring, no holes). */
export const waypointSchema = z.discriminatedUnion('type', [pointWaypointSchema, polygonWaypointSchema], {
  error: (issue) => (issue.code === 'invalid_union' ? 'waypoint type must be "Point" or "Polygon"' : undefined),
});

/** Polygon waypoint for corners drawn on a map ([lat, lng], not closed); check it with `waypointSchema`. */
export function areaWaypoint(corners: LatLngTuple[], altitude?: number) {
  const ring = corners.map(([lat, lng]) => (altitude === undefined ? [lng, lat] : [lng, lat, altitude]));
  return { type: 'Polygon' as const, coordinates: [ring.length ? [...ring, [...ring[0]]] : ring] };
}

// ── Reading a stored waypoint ───────────────────────────────────────────────

export interface RequestedLocation {
  /** The point itself; for an area, a point inside it (used for distances and as the mission pin). */
  lat: number;
  lng: number;
  /** Corners of the requested area, without the repeated closing one; null for a point. */
  area: LatLngTuple[] | null;
}

/** GeoJSON ring -> [lat, lng] corners without the closing position and without consecutive duplicates. */
function openRing(ring: number[][]): LatLngTuple[] {
  const out: LatLngTuple[] = [];
  for (const [lng, lat] of ring) {
    const prev = out[out.length - 1];
    if (!prev || prev[0] !== lat || prev[1] !== lng) out.push([lat, lng]);
  }
  while (out.length > 1 && out[0][0] === out[out.length - 1][0] && out[0][1] === out[out.length - 1][1]) out.pop();
  return out;
}

/** Reads a waypoint as sent by clients. Null when it is missing or unusable. Point waypoints may lack `type`. */
export function readRequestedLocation(waypoint: unknown): RequestedLocation | null {
  const wp = waypoint as { type?: unknown; coordinates?: unknown } | null | undefined;
  if (wp?.type === 'Polygon') {
    const parsed = polygonWaypointSchema.safeParse(wp);
    if (!parsed.success) return null;
    const area = openRing(parsed.data.coordinates[0]);
    const [lat, lng] = pointInsideArea(area);
    return { lat, lng, area };
  }
  const coords = wp?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2 || Array.isArray(coords[0])) return null;
  const lng = Number(coords[0]);
  const lat = Number(coords[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng, area: null };
}

/** Lowest and highest altitude sent with the waypoint, in metres; null when none was sent. */
export function readAltitudeRange(waypoint: unknown): { min: number; max: number } | null {
  const wp = waypoint as { type?: unknown; coordinates?: unknown } | null | undefined;
  if (!Array.isArray(wp?.coordinates)) return null;
  const positions: unknown[] = wp.type === 'Polygon'
    ? (Array.isArray(wp.coordinates[0]) ? wp.coordinates[0] : [])
    : [wp.coordinates];
  const alts = positions
    .map((p) => (Array.isArray(p) ? p[2] : undefined))
    .filter((a): a is number => typeof a === 'number' && Number.isFinite(a));
  return alts.length ? { min: Math.min(...alts), max: Math.max(...alts) } : null;
}

export function formatAltitude(range: { min: number; max: number }): string {
  return range.min === range.max ? `${range.min} m` : `${range.min}–${range.max} m`;
}

export function formatArea(squareMeters: number): string {
  return squareMeters >= 100000 ? `${(squareMeters / 1e6).toFixed(2)} km²` : `${Math.round(squareMeters)} m²`;
}

// ── Plane geometry ──────────────────────────────────────────────────────────

/** Local metre projection. It is affine, so what is inside / crossing stays exactly the same. */
function projector(origin: LatLngTuple): (p: LatLngTuple) => XY {
  const rad = Math.PI / 180;
  const cos = Math.max(Math.cos(origin[0] * rad), 1e-6);
  return ([lat, lng]) => [(lng - origin[1]) * rad * EARTH_RADIUS * cos, (lat - origin[0]) * rad * EARTH_RADIUS];
}

function middleOf(points: LatLngTuple[]): LatLngTuple {
  const b = boundsXY(points);
  return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
}

/** [min0, min1, max0, max1] */
function boundsXY(points: XY[]): [number, number, number, number] {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [x, y] of points) {
    if (x < a) a = x;
    if (y < b) b = y;
    if (x > c) c = x;
    if (y > d) d = y;
  }
  return [a, b, c, d];
}

export function areaSquareMeters(area: LatLngTuple[]): number {
  const pts = area.map(projector(middleOf(area)));
  let sum = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) sum += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
  return Math.abs(sum) / 2;
}

const cross = (o: XY, a: XY, b: XY) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const within = (a: XY, b: XY, p: XY) =>
  p[0] >= Math.min(a[0], b[0]) && p[0] <= Math.max(a[0], b[0]) && p[1] >= Math.min(a[1], b[1]) && p[1] <= Math.max(a[1], b[1]);

/** True when the segments cross or touch. */
function segmentsMeet(a: XY, b: XY, c: XY, d: XY): boolean {
  if (Math.max(a[0], b[0]) < Math.min(c[0], d[0]) || Math.max(c[0], d[0]) < Math.min(a[0], b[0])
    || Math.max(a[1], b[1]) < Math.min(c[1], d[1]) || Math.max(c[1], d[1]) < Math.min(a[1], b[1])) return false;
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  return (d1 === 0 && within(c, d, a)) || (d2 === 0 && within(c, d, b)) || (d3 === 0 && within(a, b, c)) || (d4 === 0 && within(a, b, d));
}

function selfIntersects(ring: XY[]): boolean {
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    // Neighbouring edges share a corner; they only overlap when the outline turns straight back.
    const c = ring[(i + 2) % n];
    if (cross(a, b, c) === 0 && (a[0] - b[0]) * (c[0] - b[0]) + (a[1] - b[1]) * (c[1] - b[1]) > 0) return true;
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // first and last edge are neighbours too
      if (segmentsMeet(a, b, ring[j], ring[(j + 1) % n])) return true;
    }
  }
  return false;
}

function distanceToSegment(p: XY, a: XY, b: XY): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - p[1]);
}

/** Distance from a point to the outline (not the inside) of polygons. */
function distanceToOutlines(p: XY, polys: XY[][]): number {
  let min = Infinity;
  for (const poly of polys) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) min = Math.min(min, distanceToSegment(p, poly[j], poly[i]));
  }
  return min;
}

type Span = [number, number];
const at = (p: XY, q: XY, t: number): XY => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];

/** Parts of the segment p→q (as fractions 0–1) that are inside the polygon, by the even-odd rule. */
function spansInside(p: XY, q: XY, poly: XY[]): Span[] {
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const side = (v: XY) => dx * (v[1] - p[1]) - dy * (v[0] - p[0]);
  const ts: number[] = [];
  let prev = poly[poly.length - 1];
  let sPrev = side(prev);
  for (const cur of poly) {
    const sCur = side(cur);
    if ((sPrev > 0) !== (sCur > 0)) {
      const hit = at(prev, cur, sPrev / (sPrev - sCur));
      ts.push(((hit[0] - p[0]) * dx + (hit[1] - p[1]) * dy) / (dx * dx + dy * dy));
    }
    prev = cur;
    sPrev = sCur;
  }
  ts.sort((a, b) => a - b);
  const out: Span[] = [];
  for (let i = 0; i + 1 < ts.length; i += 2) {
    const from = Math.max(0, ts[i]);
    const to = Math.min(1, ts[i + 1]);
    if (to > from) out.push([from, to]);
  }
  return out;
}

/** What is left of 0–1 once the spans are taken out. */
function gapsBetween(spans: Span[]): Span[] {
  const out: Span[] = [];
  let end = 0;
  for (const [from, to] of [...spans].sort((a, b) => a[0] - b[0])) {
    if (from > end) out.push([end, from]);
    if (to > end) end = to;
  }
  if (end < 1) out.push([end, 1]);
  return out;
}

/** True when some point of the span lies further than the tolerance from the given outlines. */
function reachesBeyondTolerance(p: XY, q: XY, [from, to]: Span, outlines: XY[][]): boolean {
  const length = Math.hypot(q[0] - p[0], q[1] - p[1]) * (to - from);
  const n = Math.max(8, Math.min(40, Math.ceil(length / 25)));
  for (let k = 0; k <= n; k++) {
    if (distanceToOutlines(at(p, q, from + ((to - from) * k) / n), outlines) > AREA_TOLERANCE_METERS) return true;
  }
  return false;
}

/** A point well inside the area: its centre of mass, or the middle of its widest cross-section. */
export function pointInsideArea(area: LatLngTuple[]): LatLngTuple {
  const [refLat, refLng] = middleOf(area);
  let sum = 0, cx = 0, cy = 0;
  for (let i = 0, j = area.length - 1; i < area.length; j = i++) {
    const [y0, x0] = [area[j][0] - refLat, area[j][1] - refLng];
    const [y1, x1] = [area[i][0] - refLat, area[i][1] - refLng];
    const f = x0 * y1 - x1 * y0;
    sum += f;
    cx += (x0 + x1) * f;
    cy += (y0 + y1) * f;
  }
  const lat = refLat + cy / (3 * sum);
  const lng = refLng + cx / (3 * sum);

  const xy: XY[] = area.map(([la, ln]) => [ln, la]);
  const [west, south, east, north] = boundsXY(xy);
  const widestAt = (y: number): { width: number; x: number; hasCentre: boolean } => {
    let best = { width: 0, x: lng, hasCentre: false };
    for (const [from, to] of spansInside([west, y], [east, y], xy)) {
      const [a, b] = [west + (east - west) * from, west + (east - west) * to];
      if (y === lat && lng > a && lng < b) return { width: b - a, x: lng, hasCentre: true };
      if (b - a > best.width) best = { width: b - a, x: (a + b) / 2, hasCentre: false };
    }
    return best;
  };
  let best = { ...widestAt(lat), y: lat };
  if (!best.hasCentre) {
    for (let k = 1; k < 16; k++) {
      const y = south + ((north - south) * k) / 16;
      const row = widestAt(y);
      if (row.width > best.width) best = { ...row, y };
    }
  }
  return [best.y, best.x];
}

// ── Zone check ──────────────────────────────────────────────────────────────

const boxesMeet = (a: number[], b: number[], margin = 0) =>
  a[0] <= b[2] + margin && b[0] <= a[2] + margin && a[1] <= b[3] + margin && b[1] <= a[3] + margin;

/** True when the inside of the area and the inside of the zone overlap (a shared border is not an overlap). */
function overlaps(area: XY[], areaBox: number[], inner: XY, zone: XY[]): boolean {
  const zoneBox = boundsXY(zone);
  if (!boxesMeet(areaBox, zoneBox)) return false;
  const enters = (edges: XY[], poly: XY[], polyBox: number[]) => {
    for (let i = 0, j = edges.length - 1; i < edges.length; j = i++) {
      const [p, q] = [edges[j], edges[i]];
      if ((p[0] === q[0] && p[1] === q[1]) || !boxesMeet(boundsXY([p, q]), polyBox)) continue;
      if (spansInside(p, q, poly).some((s) => reachesBeyondTolerance(p, q, s, [poly]))) return true;
    }
    return false;
  };
  // The last test covers two outlines that are (almost) identical.
  return enters(area, zone, zoneBox) || enters(zone, area, areaBox) || containsPoint(zone, inner);
}

function containsPoint(poly: XY[], [x, y]: XY): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** True when the line (or single pin) comes within `meters` of the area or runs through it. */
function lineNearArea(area: XY[], areaBox: number[], line: XY[], meters: number): boolean {
  if (!boxesMeet(areaBox, boundsXY(line), meters)) return false;
  if (line.some((p) => containsPoint(area, p))) return true;
  for (let k = 0; k < Math.max(1, line.length - 1); k++) {
    const c = line[k];
    const d = line[Math.min(k + 1, line.length - 1)];
    if (!boxesMeet(areaBox, boundsXY([c, d]), meters)) continue;
    for (let i = 0, j = area.length - 1; i < area.length; j = i++) {
      const [a, b] = [area[j], area[i]];
      if (segmentsMeet(a, b, c, d)) return true;
      if (Math.min(distanceToSegment(c, a, b), distanceToSegment(d, a, b), distanceToSegment(a, c, d), distanceToSegment(b, c, d)) <= meters) return true;
    }
  }
  return false;
}

/**
 * True when the whole area lies in the polygons together. Several polygons may cover it jointly,
 *  as long as no gap is left between them.
 */
function isCovered(area: XY[], areaBox: number[], polygons: XY[][]): boolean {
  const near = polygons.filter((p) => boxesMeet(areaBox, boundsXY(p)));
  if (near.length === 0) return false;
  const lineCovered = (p: XY, q: XY, parts: Span[]) => {
    const inside = near.flatMap((poly) => spansInside(p, q, poly));
    for (const [from, to] of parts) {
      const clipped = inside
        .map(([a, b]): Span => [Math.max(a, from), Math.min(b, to)])
        .filter(([a, b]) => b > a)
        .map(([a, b]): Span => [(a - from) / (to - from), (b - from) / (to - from)]);
      const [ps, qs] = [at(p, q, from), at(p, q, to)];
      const length = Math.hypot(qs[0] - ps[0], qs[1] - ps[1]);
      const uncovered = gapsBetween(clipped).some((g) => {
        // A sliver that starts or ends at a polygon cannot get further from it than its own length.
        const sliver = (g[1] - g[0]) * length <= AREA_TOLERANCE_METERS && (g[0] > 0 || g[1] < 1);
        return !sliver && reachesBeyondTolerance(ps, qs, g, near);
      });
      if (uncovered) return false;
    }
    return true;
  };

  for (let i = 0, j = area.length - 1; i < area.length; j = i++) {
    if (!lineCovered(area[j], area[i], [[0, 1]])) return false;
  }

  const [west, south, east, north] = areaBox;
  const points = near.reduce((n, p) => n + p.length, area.length);
  const maxRows = Math.max(200, Math.min(1000, Math.floor(4e6 / points)));
  const ys = [...new Set([south, north, ...area.map((p) => p[1]), ...near.flatMap((poly) => poly.map((p) => p[1]))])]
    .filter((y) => y >= south && y <= north)
    .sort((a, b) => a - b);
  const rows: number[] = [];
  for (let i = 0; i + 1 < ys.length; i++) if (ys[i + 1] - ys[i] > 1e-6) rows.push((ys[i] + ys[i + 1]) / 2);
  const step = Math.max(1, rows.length / (maxRows / 2));
  const chosen: number[] = [];
  for (let i = 0; i < rows.length; i += step) chosen.push(rows[Math.floor(i)]);
  const even = Math.floor(maxRows / 2);
  for (let k = 1; k < even; k++) chosen.push(south + ((north - south) * k) / even);
  return chosen.every((y) => {
    const [p, q]: [XY, XY] = [[west, y], [east, y]];
    return lineCovered(p, q, spansInside(p, q, area));
  });
}

/**
 * Validates the requested area against system zones, including boundaries, restricted zones, and 30m clearance.
 */
export function checkAreaAgainstZones(corners: LatLngTuple[], zones: OperationZones): ZoneCheckResult {
  const warnings: ZoneWarning[] = [];
  const project = projector(middleOf(corners));
  const area = corners.map(project);
  const box = boundsXY(area);
  const inner = project(pointInsideArea(corners));

  for (const zone of zones.zones) {
    if (zone.kind !== 'red' && zone.kind !== 'unsurveyed') continue;
    const points = zone.points.map(project);
    const hit = zone.shape === 'polygon' ? overlaps(area, box, inner, points) : lineNearArea(area, box, points, LINE_BUFFER_METERS);
    if (hit) warnings.push({ type: zone.kind, severity: zone.kind === 'red' ? 'danger' : 'warning', zoneName: zone.name });
  }

  if (zones.perimeter && !isCovered(area, box, [zones.perimeter.points.map(project)])) {
    warnings.push({ type: 'outside_perimeter', severity: 'warning', zoneName: zones.perimeter.name });
  }

  const green = zones.zones.filter((zone) => zone.kind === 'green' && zone.shape === 'polygon');
  if (green.length > 0 && !warnings.some((w) => w.type === 'red') && !isCovered(area, box, green.map((zone) => zone.points.map(project)))) {
    warnings.push({ type: 'not_in_green', severity: 'warning' });
  }

  return { clear: warnings.length === 0, warnings };
}

/** Zone check of a requested location, whether it is a point or an area. */
export function checkLocationAgainstZones(location: RequestedLocation, zones: OperationZones): ZoneCheckResult {
  return location.area
    ? checkAreaAgainstZones(location.area, zones)
    : checkPointAgainstZones(location.lat, location.lng, zones);
}
