import { resolveSystemLocation, DRONE_SITE_SELECT } from '@/lib/btf/location';
import { buildZonesKml, hasZones, readOperationZones, type OperationZones } from '@/lib/operation-zones';
import { prisma } from '@/lib/prisma';
import type { ClientSystem } from '@/types/client-portal';
import JSZip from 'jszip';

/**
 * A client's active systems (client portal map and DCC API). The client of a system is the one in its
 * metadata, which is what the system form saves; the assigned_client_id column only counts for a
 * system whose metadata never held a client, so a stale column cannot show it to a previous client.
 */
async function findClientTools(ownerId: number, clientId: number, toolId?: number) {
  const tools = await prisma.tool.findMany({
    where: {
      fk_owner_id: ownerId,
      tool_active: 'Y',
      ...(toolId !== undefined ? { tool_id: toolId } : {}),
    },
    select: { tool_id: true, tool_name: true, tool_code: true, tool_metadata: true, location: true, assigned_client_id: true, tool_component: DRONE_SITE_SELECT },
    orderBy: { tool_name: 'asc' },
  });
  return tools.filter((tool) => {
    const meta = tool.tool_metadata as { clientId?: unknown; deleted?: boolean; is_warehouse?: boolean } | null;
    if (meta?.deleted === true || meta?.is_warehouse === true) return false;
    return meta?.clientId !== undefined ? Number(meta.clientId) === clientId : tool.assigned_client_id === clientId;
  });
}

export async function listClientSystems(ownerId: number, clientId: number): Promise<ClientSystem[]> {
  const tools = await findClientTools(ownerId, clientId);
  return tools.map((tool) => {
    const site = resolveSystemLocation(tool, tool.tool_component);
    return {
      id: tool.tool_id,
      code: tool.tool_code,
      name: tool.tool_name || tool.tool_code || `#${tool.tool_id}`,
      lat: site?.latitude ?? null,
      lng: site?.longitude ?? null,
      hasZones: hasZones(readOperationZones(tool.tool_metadata)),
    };
  });
}

/**
 * Zones of one system for the client portal map, without planned missions and internal notes;
 * null when the system is not the client's.
 */
export async function getClientSystemZones(ownerId: number, clientId: number, toolId: number): Promise<OperationZones | null> {
  const [tool] = await findClientTools(ownerId, clientId, toolId);
  if (!tool) return null;
  const { zones, perimeter } = readOperationZones(tool.tool_metadata);
  return { zones: zones.filter((z) => z.kind !== 'mission').map(({ note: _note, ...z }) => z), perimeter };
}

/** KMZ of one system's operation zones; null when the system is not the client's or has no zones. */
export async function buildClientSystemZonesKmz(
  ownerId: number,
  clientId: number,
  toolId: number,
): Promise<{ filename: string; data: ArrayBuffer } | null> {
  const [tool] = await findClientTools(ownerId, clientId, toolId);
  if (!tool) return null;
  const zones = readOperationZones(tool.tool_metadata);
  if (!hasZones(zones)) return null;

  const zip = new JSZip();
  zip.file('doc.kml', buildZonesKml(zones));
  const data = await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
  // The code is free text, and the name goes into a response header.
  const code = (tool.tool_code ?? '').replace(/[^A-Za-z0-9._-]+/g, '_') || String(tool.tool_id);
  return { filename: `zones-${code}.kmz`, data };
}
