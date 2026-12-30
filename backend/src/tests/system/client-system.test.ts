/**
 * A client's systems for the portal map and the DCC API: only their own systems are listed
 * or exported. Prisma is mocked.
 *
 * Run:  npm test -- client-system
 */

const prismaMock = { tool: { findMany: jest.fn() } };
jest.mock('@/lib/prisma', () => ({ prisma: prismaMock }));

import { buildClientSystemZonesKmz, getClientSystemZones, listClientSystems } from '@/backend/services/system/client-system-service';
import JSZip from 'jszip';

const zones = {
  zones: [{ id: 'g1', name: 'Green 1', kind: 'green', shape: 'polygon', points: [[45, 9], [45, 9.1], [45.1, 9.1]] }],
  perimeter: null,
};
const tool = (id: number, extra: Record<string, unknown> = {}) => ({
  tool_id: id, tool_name: `Dock ${id}`, tool_code: `SYS "${id}"`, location: null, assigned_client_id: null,
  tool_metadata: { clientId: 42, latitude: 45, longitude: 9, operationZones: zones }, tool_component: [], ...extra,
});

describe('client systems', () => {
  it('lists only the systems of the client', async () => {
    prismaMock.tool.findMany.mockResolvedValue([
      tool(1),
      tool(2, { assigned_client_id: 42, tool_metadata: null }),
      tool(3, { tool_metadata: { clientId: 7 } }),
      tool(4, { tool_metadata: { clientId: 42, is_warehouse: true } }),
    ]);
    const systems = await listClientSystems(1, 42);
    expect(systems.map((s) => [s.id, s.lat, s.hasZones])).toEqual([[1, 45, true], [2, null, false]]);
  });

  it('follows the client saved on the system over a stale assigned_client_id', async () => {
    prismaMock.tool.findMany.mockResolvedValue([tool(1, { assigned_client_id: 7 })]);
    expect(await listClientSystems(1, 7)).toEqual([]);
    expect(await listClientSystems(1, 42)).toHaveLength(1);
    prismaMock.tool.findMany.mockResolvedValue([tool(2, { assigned_client_id: 7, tool_metadata: { clientId: null } })]);
    expect(await listClientSystems(1, 7)).toEqual([]);
  });

  it('gives the map zones without planned missions and notes', async () => {
    const mixed = { zones: [{ ...zones.zones[0], note: 'internal' }, { ...zones.zones[0], id: 'm1', kind: 'mission' }], perimeter: null };
    prismaMock.tool.findMany.mockResolvedValue([tool(1, { tool_metadata: { clientId: 42, operationZones: mixed } })]);
    expect(await getClientSystemZones(1, 42, 1)).toEqual(zones);
    expect(await getClientSystemZones(1, 7, 1)).toBeNull();
  });

  it('builds a KMZ with a safe file name', async () => {
    prismaMock.tool.findMany.mockResolvedValue([tool(1)]);
    const file = await buildClientSystemZonesKmz(1, 42, 1);
    expect(file?.filename).toBe('zones-SYS_1_.kmz');
    const kml = await (await JSZip.loadAsync(file!.data)).file('doc.kml')!.async('string');
    expect(kml).toContain('Green 1');
  });

  it("gives nothing for another client's system or one without zones", async () => {
    prismaMock.tool.findMany.mockResolvedValue([tool(1)]);
    expect(await buildClientSystemZonesKmz(1, 7, 1)).toBeNull();
    prismaMock.tool.findMany.mockResolvedValue([tool(2, { tool_metadata: { clientId: 42 } })]);
    expect(await buildClientSystemZonesKmz(1, 42, 2)).toBeNull();
  });
});
