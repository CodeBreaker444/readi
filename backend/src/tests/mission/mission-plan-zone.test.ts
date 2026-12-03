/**
 * Internal missions: no OPM authorization when the mission plan is inside the system's
 * geofence and clear of red / unsurveyed zones; no plan (open mission) => approval needed.
 *
 * Run:  npm test -- mission-plan-zone
 */
const prismaMock: Record<string, any> = {
  tool: { findFirst: jest.fn() },
  planning_logbook: { findFirst: jest.fn() },
};
jest.mock('@/lib/prisma', () => ({ prisma: prismaMock }));

import { checkPlanAgainstZones, planSkipsOpmApproval } from '@/backend/services/mission/mission-plan-zone-service';
import type { OperationZones } from '@/lib/operation-zones';

// ~1.1 km square perimeter around (45.00, 9.00); red zone and unsurveyed zone inside it.
const square = (lat: number, lng: number, d: number): [number, number][] => [[lat - d, lng - d], [lat - d, lng + d], [lat + d, lng + d], [lat + d, lng - d]];
const zones: OperationZones = {
  perimeter: { name: 'Site', points: square(45, 9, 0.005) },
  zones: [
    { id: 'r', name: 'Tower', kind: 'red', shape: 'polygon', points: square(45.002, 9.002, 0.0004) },
    { id: 'u', name: 'Pond', kind: 'unsurveyed', shape: 'polygon', points: square(44.997, 8.997, 0.0004) },
  ],
};
const wp = (...p: [number, number][]) => p.map(([lat, lng]) => ({ lat, lng }));

describe('checkPlanAgainstZones', () => {
  it('covers a plan inside the geofence and clear of zones', () => {
    expect(checkPlanAgainstZones(wp([45.0, 8.998], [45.0, 9.001], [44.999, 9.001]), zones).covered).toBe(true);
  });
  it('rejects a plan with no map', () => {
    expect(checkPlanAgainstZones(null, zones).covered).toBe(false);
    expect(checkPlanAgainstZones(wp([45, 9]), zones).covered).toBe(false);
  });
  it('rejects a plan with a waypoint outside the geofence', () => {
    const r = checkPlanAgainstZones(wp([45.0, 9.0], [45.0, 9.02]), zones);
    expect(r.covered).toBe(false);
    expect(r.reason).toMatch(/outside the geofence/);
  });
  it('rejects a leg that crosses a red zone even when its waypoints are clear', () => {
    const r = checkPlanAgainstZones(wp([45.002, 8.999], [45.002, 9.0045]), zones);
    expect(r.covered).toBe(false);
    expect(r.reason).toMatch(/red zone "Tower"/);
  });
  it('rejects a plan that crosses an unsurveyed zone', () => {
    expect(checkPlanAgainstZones(wp([44.997, 8.995], [44.997, 8.999]), zones).reason).toMatch(/unsurveyed/);
  });
  it('rejects an area that fully contains a red zone', () => {
    const area = wp([45.0035, 9.0005], [45.0035, 9.0035], [44.9995, 9.0035], [44.9995, 9.0005]);
    expect(checkPlanAgainstZones(area, zones).covered).toBe(false);
  });
  it('rejects a system with no geofence or no zones', () => {
    expect(checkPlanAgainstZones(wp([45, 9], [45, 9.001]), { perimeter: null, zones: [zones.zones[0]] }).covered).toBe(false);
    expect(checkPlanAgainstZones(wp([45, 9], [45, 9.001]), { perimeter: null, zones: [] }).covered).toBe(false);
  });
});

describe('checkPlanAgainstZones edge cases', () => {
  it('checks the closing leg of an area (last waypoint back to the first)', () => {
    // Waypoints alone never touch the red zone; only the closing leg 45.002,8.999 -> 45.002,9.0045 does.
    const area = wp([45.002, 9.0045], [45.0035, 9.0045], [45.0035, 8.999], [45.002, 8.999]);
    expect(checkPlanAgainstZones(area, zones).reason).toMatch(/red zone "Tower"/);
  });
  it('handles a very large plan quickly (sampling is capped)', () => {
    const big = Array.from({ length: 3000 }, (_, i) => ({ lat: 45 + (i % 2 ? 0.001 : -0.001), lng: 8.99 + (i % 1000) * 0.00001 }));
    const t = Date.now();
    checkPlanAgainstZones(big, zones);
    expect(Date.now() - t).toBeLessThan(2000);
  });
  it('rejects a plan whose far end is on another continent', () => {
    expect(checkPlanAgainstZones(wp([45, 9], [-33, 151]), zones).covered).toBe(false);
  });
  it('accepts a system with green zones only when the plan is inside a green zone', () => {
    const greenOnly: OperationZones = { perimeter: null, zones: [{ id: 'g', name: 'G', kind: 'green', shape: 'polygon', points: square(45, 9, 0.002) }] };
    expect(checkPlanAgainstZones(wp([45, 8.999], [45, 9.001]), greenOnly).covered).toBe(true);
    expect(checkPlanAgainstZones(wp([45, 8.999], [45, 9.01]), greenOnly).covered).toBe(false);
  });
  it('treats a perimeter-only system (no red zones) as covered inside, not covered outside', () => {
    const perOnly: OperationZones = { perimeter: zones.perimeter, zones: [] };
    expect(checkPlanAgainstZones(wp([45, 8.998], [45, 9.001]), perOnly).covered).toBe(true);
    expect(checkPlanAgainstZones(wp([45, 8.998], [45.02, 9.001]), perOnly).covered).toBe(false);
  });
});

describe('planSkipsOpmApproval', () => {
  beforeEach(() => jest.clearAllMocks());
  const tool = { tool_metadata: { operationZones: zones } };

  it('is false without a plan or a system (open mission)', async () => {
    expect(await planSkipsOpmApproval(1, 5, null)).toBe(false);
    expect(await planSkipsOpmApproval(1, null, 7)).toBe(false);
    expect(prismaMock.tool.findFirst).not.toHaveBeenCalled();
  });
  it('is true for a plan inside the geofence', async () => {
    prismaMock.tool.findFirst.mockResolvedValue(tool);
    prismaMock.planning_logbook.findFirst.mockResolvedValue({ waypoints: wp([45.0, 8.998], [45.0, 9.001]) });
    expect(await planSkipsOpmApproval(1, 5, 7)).toBe(true);
  });
  it('is false when the plan crosses a red zone, or the plan / system is not found', async () => {
    prismaMock.tool.findFirst.mockResolvedValue(tool);
    prismaMock.planning_logbook.findFirst.mockResolvedValue({ waypoints: wp([45.002, 8.999], [45.002, 9.0045]) });
    expect(await planSkipsOpmApproval(1, 5, 7)).toBe(false);
    prismaMock.planning_logbook.findFirst.mockResolvedValue(null);
    expect(await planSkipsOpmApproval(1, 5, 7)).toBe(false);
  });
});
