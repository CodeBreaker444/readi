/**
 * Flight requests for an area (GeoJSON Polygon): validation, reading, and the zone check
 * of the whole area. The last block compares the check with dense point sampling.
 *
 * Run:  npm test -- flight-request-area
 */
jest.mock('@/lib/prisma', () => ({ prisma: {} }));
jest.mock('@/backend/services/system/system-service', () => ({ listClientSystemZones: jest.fn() }));

import { checkFlightRequestLocation, isLocationOperational, pickOperationalSystem } from '@/backend/services/mission/flight-request-zone-service';
import { listClientSystemZones } from '@/backend/services/system/system-service';
import {
  areaSquareMeters, areaWaypoint, checkAreaAgainstZones, MAX_AREA_POSITIONS, pointInsideArea, readAltitudeRange, readRequestedLocation, waypointSchema,
} from '@/lib/flight-request-area';
import { checkPointAgainstZones, pointInPolygon, type LatLngTuple, type OperationZone, type OperationZones } from '@/lib/operation-zones';

const LAT = 45.46, LNG = 9.19;
const M_LAT = 1 / 111194.93, M_LNG = M_LAT / Math.cos((LAT * Math.PI) / 180);
/** Metres east / north of the reference point → [lat, lng]. */
const m = (x: number, y: number): LatLngTuple => [LAT + y * M_LAT, LNG + x * M_LNG];
const rect = (x0: number, y0: number, x1: number, y1: number) => [m(x0, y0), m(x1, y0), m(x1, y1), m(x0, y1)];
const geo = (pts: LatLngTuple[], alt?: number) => {
  const ring = [...pts, pts[0]].map(([lat, lng]) => (alt === undefined ? [lng, lat] : [lng, lat, alt]));
  return { type: 'Polygon', coordinates: [ring] };
};
let n = 0;
const zone = (kind: OperationZone['kind'], points: LatLngTuple[], shape: OperationZone['shape'] = 'polygon'): OperationZone =>
  ({ id: `z${n++}`, name: `${kind} zone`, kind, shape, points });
const zones = (...list: OperationZone[]): OperationZones => ({ zones: list, perimeter: null });
const types = (area: LatLngTuple[], z: OperationZones) => checkAreaAgainstZones(area, z).warnings.map((w) => w.type);
const message = (wp: unknown) => { const r = waypointSchema.safeParse(wp); return r.success ? null : r.error.issues[0].message; };

describe('waypoint validation', () => {
  it('accepts points and polygons, with and without altitude, in both directions', () => {
    expect(message({ type: 'Point', coordinates: [9.19, 45.46, 30] })).toBeNull();
    expect(message(geo(rect(0, 0, 100, 100)))).toBeNull();
    expect(message(geo(rect(0, 0, 100, 100).reverse(), 60))).toBeNull();
    expect(message(geo([m(0, 0), m(200, 0), m(200, 200), m(100, 50), m(0, 200)]))).toBeNull(); // concave
    expect(message(geo([m(0, 0), m(50, 0), m(100, 0), m(100, 100)]))).toBeNull(); // corner on a straight edge
  });

  it.each([
    ['unknown type', { type: 'LineString', coordinates: [[9, 45], [9.1, 45]] }, /"Point" or "Polygon"/],
    ['missing type', { coordinates: [9, 45] }, /"Point" or "Polygon"/],
    ['no ring', { type: 'Polygon', coordinates: [] }, /one ring/],
    ['an empty ring', { type: 'Polygon', coordinates: [[]] }, /at least 4/],
    ['empty positions', { type: 'Polygon', coordinates: [[[], [], [], []]] }, /./],
    ['ring not nested', { type: 'Polygon', coordinates: [[9, 45], [9.1, 45], [9.1, 45.1], [9, 45]] }, /./],
    ['open ring', { type: 'Polygon', coordinates: [[[9, 45], [9.1, 45], [9.1, 45.1], [9, 45.1]]] }, /first and last/],
    ['too few positions', { type: 'Polygon', coordinates: [[[9, 45], [9.1, 45], [9, 45]]] }, /at least 4/],
    ['repeated positions only', { type: 'Polygon', coordinates: [[[9, 45], [9.1, 45], [9.1, 45], [9, 45]]] }, /3 different/],
    ['bow tie', geo([m(0, 0), m(100, 100), m(100, 0), m(0, 100)]), /cross or touch/],
    ['line folded back', geo([m(0, 0), m(100, 0), m(50, 0)]), /cross or touch|no area/],
    ['tiny area', geo(rect(0, 0, 0.5, 0.5)), /no area/],
    ['hole', { type: 'Polygon', coordinates: [...geo(rect(0, 0, 100, 100)).coordinates, ...geo(rect(20, 20, 40, 40)).coordinates] }, /holes/],
    ['swapped coordinates', { type: 'Polygon', coordinates: [[[9, 145], [9.1, 145], [9.1, 145.1], [9, 145]]] }, /latitude/],
    ['across the 180° meridian', { type: 'Polygon', coordinates: [[[179.9, 0], [-179.9, 0], [-179.9, 0.1], [179.9, 0]]] }, /180° meridian/],
    ['a coordinate that is not a number', { type: 'Polygon', coordinates: [[[9, 45], [9.1, null], [9.1, 45.1], [9, 45]]] }, /./],
  ])('refuses %s', (_name, wp, expected) => {
    expect(message(wp)).toMatch(expected as RegExp);
    if ((wp as { type?: string }).type === 'Polygon') expect(readRequestedLocation(wp)).toBeNull();
  });

  it('limits the number of positions', () => {
    const circle = (k: number) => geo(Array.from({ length: k }, (_, i) => m(500 * Math.cos((2 * Math.PI * i) / k), 500 * Math.sin((2 * Math.PI * i) / k))));
    expect(message(circle(MAX_AREA_POSITIONS - 1))).toBeNull();
    expect(message(circle(MAX_AREA_POSITIONS))).toMatch(/at most 500/);
    const start = Date.now();
    expect(message(circle(100000))).toMatch(/at most 500/);
    expect(Date.now() - start).toBeLessThan(5000);
  });
});

describe('areaWaypoint (area drawn in the client portal)', () => {
  it('closes the ring, swaps to [lng, lat] and passes validation', () => {
    const corners = rect(0, 0, 100, 100);
    const wp = areaWaypoint(corners, 60);
    expect(wp.coordinates[0]).toHaveLength(5);
    expect(wp.coordinates[0][0]).toEqual([corners[0][1], corners[0][0], 60]);
    expect(message(wp)).toBeNull();
    expect(readRequestedLocation(wp)!.area).toEqual(corners);
    expect(message(areaWaypoint(corners))).toBeNull();
  });
  it('is refused with fewer than 3 corners, without throwing', () => {
    expect(message(areaWaypoint([]))).toBeTruthy();
    expect(message(areaWaypoint([m(0, 0), m(10, 0)]))).toBeTruthy();
  });
});

describe('readRequestedLocation', () => {
  it('returns open corners and a point inside, also for a concave area', () => {
    const u = [m(0, 0), m(300, 0), m(300, 300), m(290, 300), m(290, 10), m(10, 10), m(10, 300), m(0, 300)];
    const loc = readRequestedLocation(geo(u, 50))!;
    expect(loc.area).toHaveLength(8);
    expect(pointInPolygon(loc.lat, loc.lng, u)).toBe(true);
    expect(areaSquareMeters(rect(0, 0, 100, 200))).toBeCloseTo(20000, -1);
  });
  it('uses the centre when it is inside', () => {
    const [lat, lng] = pointInsideArea(rect(0, 0, 100, 100));
    expect(lat).toBeCloseTo(m(50, 50)[0], 8);
    expect(lng).toBeCloseTo(m(50, 50)[1], 8);
  });
  it('reads the altitude range', () => {
    expect(readAltitudeRange(geo(rect(0, 0, 9, 9), 60))).toEqual({ min: 60, max: 60 });
    expect(readAltitudeRange({ type: 'Polygon', coordinates: [[[9, 45, 10], [9, 46, 30], [8, 45]]] })).toEqual({ min: 10, max: 30 });
    expect(readAltitudeRange({ coordinates: [9, 45] })).toBeNull();
    expect(readAltitudeRange(null)).toBeNull();
  });
});

describe('checkAreaAgainstZones', () => {
  const green = zone('green', rect(0, 0, 1000, 1000));

  it('needs the whole area, not only its corners or centre, inside the green zone', () => {
    expect(types(rect(100, 100, 900, 900), zones(green))).toEqual([]);
    expect(types(rect(100, 100, 1100, 900), zones(green))).toEqual(['not_in_green']);
    // Corners are all inside, but the area spans the notch of a U-shaped zone.
    const u = zone('green', [m(0, 0), m(1000, 0), m(1000, 1000), m(700, 1000), m(700, 300), m(300, 300), m(300, 1000), m(0, 1000)]);
    expect(types(rect(100, 500, 900, 600), zones(u))).toEqual(['not_in_green']);
  });

  it('accepts an area drawn exactly along the zone or perimeter, also with rounded coordinates', () => {
    const z = { zones: [green], perimeter: { name: 'P', points: green.points } };
    const rounded = green.points.map(([a, b]): LatLngTuple => [Number(a.toFixed(6)), Number(b.toFixed(6))]);
    expect(types(green.points, z)).toEqual([]);
    expect(types([...green.points].reverse(), z)).toEqual([]);
    expect(types(rounded, z)).toEqual([]);
  });

  it('accepts adjoining green zones together, but not with a gap or a hole between them', () => {
    const area = rect(100, 100, 900, 900);
    expect(types(area, zones(zone('green', rect(0, 0, 500, 1000)), zone('green', rect(500, 0, 1000, 1000))))).toEqual([]);
    expect(types(area, zones(zone('green', rect(0, 0, 490, 1000)), zone('green', rect(500, 0, 1000, 1000))))).toEqual(['not_in_green']);
    const frame = [rect(0, 0, 1000, 400), rect(0, 600, 1000, 1000), rect(0, 400, 400, 600), rect(600, 400, 1000, 600)];
    expect(types(area, zones(...frame.map((p) => zone('green', p))))).toEqual(['not_in_green']);
  });

  it('finds red and unsurveyed zones inside, around, equal to or crossing the area', () => {
    const area = rect(200, 200, 800, 800);
    expect(types(area, zones(green, zone('red', rect(500, 500, 510, 510))))).toEqual(['red']);
    expect(types(area, zones(green, zone('red', rect(100, 100, 900, 900))))).toEqual(['red']);
    expect(types(area, zones(green, zone('red', area)))).toEqual(['red']);
    expect(types(area, zones(green, zone('red', rect(400, 0, 500, 1000))))).toEqual(['red']); // no corner of either inside the other
    expect(types(area, zones(green, zone('unsurveyed', rect(790, 790, 900, 900))))).toEqual(['unsurveyed']);
  });

  it('allows a red zone that only shares a border', () => {
    expect(types(rect(200, 200, 800, 800), zones(green, zone('red', rect(800, 200, 900, 800))))).toEqual([]);
  });

  it('keeps 30 m from red lines and pins, and ignores green lines and planned missions', () => {
    const area = rect(200, 200, 800, 800);
    expect(types(area, zones(green, zone('red', [m(820, 0), m(820, 1000)], 'line')))).toEqual(['red']);
    expect(types(area, zones(green, zone('red', [m(840, 0), m(840, 1000)], 'line')))).toEqual([]);
    expect(types(area, zones(green, zone('red', [m(0, 500), m(1000, 500)], 'line')))).toEqual(['red']);
    expect(types(area, zones(green, zone('red', [m(500, 500)], 'point')))).toEqual(['red']);
    expect(types(area, zones(green, zone('unsurveyed', [m(825, 500)], 'point')))).toEqual(['unsurveyed']);
    expect(types(area, zones(green, zone('red', [m(835, 500)], 'point')))).toEqual([]);
    expect(types(area, zones(green, zone('green', [m(500, 500)], 'point'), zone('mission', rect(300, 300, 400, 400))))).toEqual([]);
  });

  it('stays fast with the largest area and very detailed zones', () => {
    const circle = (k: number, r: number) => Array.from({ length: k }, (_, i) => m(r * Math.cos((2 * Math.PI * i) / k), r * Math.sin((2 * Math.PI * i) / k)));
    const many = zones(...Array.from({ length: 20 }, (_, i) => zone('green', circle(5000, 1000 + i))));
    const start = Date.now();
    expect(types(circle(499, 990), many)).toEqual([]);
    expect(Date.now() - start).toBeLessThan(10000);
  });
});

describe('system choice and reasons', () => {
  const sys = (code: string, z: OperationZones) => ({ toolId: code.length, toolCode: code, latitude: LAT, longitude: LNG, operationZones: z });
  const loc = (pts: LatLngTuple[]) => readRequestedLocation(geo(pts))!;
  const green = zone('green', rect(0, 0, 1000, 1000));

  it('picks a covering system', () => {
    const r = pickOperationalSystem(loc(rect(100, 100, 300, 300)), [sys('A', zones(zone('green', rect(0, 0, 200, 200)))), sys('BB', zones(green))]);
    expect(r).toMatchObject({ validated: true, matchedToolCode: 'BB', reason: null });
  });
  it('explains a rejection', () => {
    expect(pickOperationalSystem(loc(rect(100, 100, 300, 300)), [sys('A', zones(green, zone('red', rect(150, 150, 160, 160))))]).reason)
      .toBe('Requested area overlaps red (no-fly) zone "red zone" of system A.');
    expect(pickOperationalSystem(loc(rect(900, 100, 1300, 300)), [sys('A', zones(green))]).reason)
      .toMatch(/^Requested area is not entirely inside the operation zones of any system.*Nearest system: A \(/);
    expect(pickOperationalSystem(loc(rect(900, 100, 1300, 300)), [sys('A', { zones: [green], perimeter: { name: 'P', points: rect(-100, -100, 2000, 2000) } })]).reason)
      .toBe('Requested area is inside the perimeter of system A but not entirely inside its green zones.');
  });
  it('is not operational without zones', () => {
    expect(isLocationOperational(loc(rect(0, 0, 10, 10)), zones())).toBe(false);
  });
  it('checks the polygon of an incoming request', async () => {
    (listClientSystemZones as jest.Mock).mockResolvedValue([sys('A', zones(green))]);
    expect((await checkFlightRequestLocation(1, 2, geo(rect(100, 100, 300, 300)))).validated).toBe(true);
    expect((await checkFlightRequestLocation(1, 2, geo(rect(100, 100, 3000, 300)))).validated).toBe(false);
    expect((await checkFlightRequestLocation(1, null, geo(rect(100, 100, 300, 300)))).validated).toBeNull();
  });
});

describe('compared with dense point sampling', () => {
  // Deterministic pseudo-random numbers, so a failure can be reproduced.
  let seed = 12345;
  const rnd = (a: number, b: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return a + ((b - a) * seed) / 2147483648; };
  const star = (cx: number, cy: number, r: number): [number, number][] => {
    const k = Math.floor(rnd(3, 9));
    return Array.from({ length: k }, (_, i) => {
      const a = (2 * Math.PI * (i + rnd(0, 0.8))) / k;
      const d = rnd(0.35, 1) * r;
      return [cx + d * Math.cos(a), cy + d * Math.sin(a)];
    });
  };

  it('gives the same answer for 400 random cases', () => {
    let compared = 0;
    const seen = { clear: 0, blocked: 0 };
    for (let c = 0; c < 400; c++) {
      const area = star(0, 0, 300).map(([x, y]) => m(x, y));
      if (message(geo(area))) continue;
      const list = [
        zone('green', star(rnd(-150, 150), rnd(-150, 150), rnd(300, 1500)).map(([x, y]) => m(x, y))),
        zone('green', star(rnd(-300, 300), rnd(-300, 300), rnd(300, 1500)).map(([x, y]) => m(x, y))),
        zone('red', star(rnd(-700, 700), rnd(-700, 700), rnd(20, 300)).map(([x, y]) => m(x, y))),
      ];
      const z = zones(...list);
      let bad = 0;
      for (let x = -300; x <= 300; x += 6) {
        for (let y = -300; y <= 300; y += 6) {
          const [lat, lng] = m(x + 0.123, y + 0.321);
          if (pointInPolygon(lat, lng, area) && !checkPointAgainstZones(lat, lng, z).clear) bad++;
        }
      }
      const { clear } = checkAreaAgainstZones(area, z);
      // Sampling proves a problem when it finds one; when it finds none a sliver may hide between samples.
      if (bad > 0) { expect({ c, clear }).toEqual({ c, clear: false }); seen.blocked++; compared++; }
      else if (clear) { seen.clear++; compared++; }
      else {
        // Only slivers thinner than the sampling grid may differ: look again much more closely.
        let fine = 0;
        for (let x = -300; x <= 300 && !fine; x += 0.5) {
          for (let y = -300; y <= 300 && !fine; y += 0.5) {
            const [lat, lng] = m(x, y);
            if (pointInPolygon(lat, lng, area) && !checkPointAgainstZones(lat, lng, z).clear) fine++;
          }
        }
        expect({ c, fine: fine > 0 }).toEqual({ c, fine: true });
        compared++;
      }
    }
    expect(compared).toBeGreaterThan(300);
    expect(seen.clear).toBeGreaterThan(20);
    expect(seen.blocked).toBeGreaterThan(20);
  });
});
