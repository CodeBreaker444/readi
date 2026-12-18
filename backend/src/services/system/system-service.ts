import { refreshMaintenanceDaysForOwner, refreshMaintenanceDaysForTool } from '@/backend/utils/refresh-maintenance-days';
import { prisma } from '@/lib/prisma';
import { blocksSystemWhenExpired, isComponentExpired, isComponentPartOfSystem, isExpiryPermanent, parseComponentMeta, toDayString, type ExpiryLimits } from './maintenance-rules';
import { buildS3Url, getPresignedDownloadUrl, uploadFileToS3 } from '@/lib/s3Client';
import { Prisma } from '@prisma/client';
import { readOperationZones, type OperationZones } from '@/lib/operation-zones';

/**
 * Tools with an expired active component (by date, flights or flight hours). Shared by the systems list and
 * the ticket drone lookup so both show the same status. A decommissioned (or detached) component is out of
 * the system, so its expiry no longer blocks the system.
 */
export async function getNonOperationalToolIds(toolIds: number[]): Promise<Set<number>> {
  const result = new Set<number>();
  if (!toolIds.length) return result;

  const [expiredComps, flightExpirableComps] = await Promise.all([
    prisma.tool_component.findMany({
      where: { fk_tool_id: { in: toolIds }, component_active: 'Y', expiration_date: { lte: new Date(), not: null } },
      select: { fk_tool_id: true, component_metadata: true },
    }),
    prisma.tool_component.findMany({
      where: { fk_tool_id: { in: toolIds }, component_active: 'Y', expiry_type: { in: ['FLIGHTS', 'FLIGHT_HOURS', 'MIXED'] } },
      select: { fk_tool_id: true, component_metadata: true, expiration_flights: true, current_maintenance_flights: true, expiration_flight_hours: true, current_usage_hours: true },
    }),
  ]);

  expiredComps
    .filter((c) => blocksSystemWhenExpired(parseComponentMeta(c.component_metadata)))
    .forEach((c) => { if (c.fk_tool_id != null) result.add(c.fk_tool_id); });
  flightExpirableComps
    .filter((c) => blocksSystemWhenExpired(parseComponentMeta(c.component_metadata)))
    .filter((c) =>
      (c.expiration_flights != null && Number(c.current_maintenance_flights) >= Number(c.expiration_flights)) ||
      (c.expiration_flight_hours != null && Number(c.current_usage_hours) >= Number(c.expiration_flight_hours))
    )
    .forEach((c) => { if (c.fk_tool_id != null) result.add(c.fk_tool_id); });
  return result;
}

export interface StoredFile {
  filename: string;
  filekey: string;
  fileurl: string;
  filesize: number;
  uploaded_at: string;
}

export interface AddSystemInput {
  fk_owner_id: number;
  tool_code: string;
  tool_name?: string;
  tool_description?: string | null;
  tool_active?: string;
  tool_status?: 'OPERATIONAL' | 'NOT_OPERATIONAL' | 'MAINTENANCE' | 'DISMISSED';
  location?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  locationPseudoName?: string | null;
  activationDate?: string | null;
  clientId?: number | null;
  operationZones?: OperationZones | null;
  files?: File[];
}

export async function getSystemList(
  ownerId: number,
  clientId?: number,
  active: string = 'ALL',
) {
  const rawTools = await prisma.tool.findMany({
    where: {
      fk_owner_id: ownerId,
      ...(active !== 'ALL' && { tool_active: active }),
    },
    orderBy: { tool_id: 'desc' },
  });

  const data = rawTools.filter(
    (t) => (t.tool_metadata as any)?.deleted !== true && (t.tool_metadata as any)?.is_warehouse !== true,
  );

  const clientIds = [
    ...new Set(
      data.map((t) => (t.tool_metadata as any)?.clientId).filter(Boolean) as number[],
    ),
  ];

  let clientMap: Record<number, string> = {};
  if (clientIds.length > 0) {
    const clients = await prisma.client.findMany({
      where: { client_id: { in: clientIds } },
      select: { client_id: true, client_name: true },
    });
    clientMap = clients.reduce(
      (acc, c) => { acc[c.client_id] = c.client_name; return acc; },
      {} as Record<number, string>,
    );
  }

  const toolIds = data.map((t) => t.tool_id);
  let missionData: Record<number, { count: number; time: number; distance: number }> = {};
  const toolsInMaintenance = new Set<number>();
  const toolsNonOperational = new Set<number>();

  if (toolIds.length > 0) {
    const [missions, openTickets, openComponentTickets, nonOperationalIds] = await Promise.all([
      // Mission stats per tool
      prisma.pilot_mission.findMany({
        where: { fk_owner_id: ownerId, fk_tool_id: { in: toolIds } },
        select: { fk_tool_id: true, fk_mission_status_id: true, flight_duration: true, distance_flown: true },
      }),
      // Tools with open maintenance tickets
      prisma.maintenance_ticket.findMany({
        where: { fk_tool_id: { in: toolIds }, ticket_status: { not: 'CLOSED' } },
        select: { fk_tool_id: true },
      }),
      // Tools whose active components are in maintenance (re-checked below against the effective status)
      prisma.tool_component.findMany({
        where: {
          fk_tool_id: { in: toolIds },
          component_active: 'Y',
          component_metadata: { path: ['component_status'], equals: 'MAINTENANCE' },
        },
        select: {
          fk_tool_id: true,
          component_metadata: true,
          expiration_date: true,
          expiry_type: true,
          expiration_flights: true,
          expiration_flight_hours: true,
          current_maintenance_flights: true,
          current_usage_hours: true,
        },
      }),
      getNonOperationalToolIds(toolIds),
    ]);

    missions.forEach((m) => {
      if (m.fk_tool_id == null) return;
      if (!missionData[m.fk_tool_id]) {
        missionData[m.fk_tool_id] = { count: 0, time: 0, distance: 0 };
      }
      missionData[m.fk_tool_id].count++;
      missionData[m.fk_tool_id].time += m.flight_duration || 0;
      missionData[m.fk_tool_id].distance += Number(m.distance_flown) || 0;
    });

    openTickets.forEach((t) => { if (t.fk_tool_id != null) toolsInMaintenance.add(t.fk_tool_id); });
    // A stale MAINTENANCE flag on a component that has since expired / been detached must not hold the system in maintenance.
    openComponentTickets.forEach((c) => {
      if (c.fk_tool_id == null) return;
      const meta = parseComponentMeta(c.component_metadata);
      if (!isComponentPartOfSystem(meta)) return;
      const effective = computeEffectiveComponentStatus({
        ...c,
        component_metadata: meta,
        expiration_date: toDayString(c.expiration_date ? new Date(c.expiration_date) : null),
      });
      if (effective === 'MAINTENANCE') toolsInMaintenance.add(c.fk_tool_id);
    });
    nonOperationalIds.forEach((id) => toolsNonOperational.add(id));
  }

  let filtered = data;
  if (clientId && clientId !== 0) {
    filtered = filtered.filter((t) => (t.tool_metadata as any)?.clientId === clientId);
  }

  return {
    code: 1,
    message: 'Success',
    dataRows: filtered.length,
    data: await Promise.all(
      filtered.map(async (item) => {
        const metaClientId = (item.tool_metadata as any)?.clientId;

        const storedFiles: StoredFile[] = (item.tool_metadata as any)?.files ?? [];
        const filesWithUrls = await Promise.all(
          storedFiles.map(async (f: StoredFile) => {
            let downloadUrl = '#';
            if (f.filekey) {
              try {
                downloadUrl = await getPresignedDownloadUrl(f.filekey, 1800);
              } catch {
                downloadUrl = '#';
              }
            }
            return { ...f, download_url: downloadUrl };
          }),
        );

        const primaryDownloadUrl = filesWithUrls[0]?.download_url ?? null;

        return {
          tool_id: item.tool_id,
          fk_owner_id: item.fk_owner_id,
          fk_client_id: metaClientId || null,
          tool_code: item.tool_code,
          tool_desc: item.tool_description,
          active: item.tool_active,
          location: item.location || '',
          date_activation: (item.tool_metadata as any)?.activationDate || '',
          client_name: clientMap[metaClientId] || '',
          tool_latitude: (item.tool_metadata as any)?.latitude,
          tool_longitude: (item.tool_metadata as any)?.longitude,
          location_pseudo_name: (item.tool_metadata as any)?.pseudo_name || '',
          tool_status: (() => {
            const stored = (item.tool_metadata as any)?.status as string | undefined;

            if (stored && stored !== 'OPERATIONAL') return stored;
            if (toolsNonOperational.has(item.tool_id)) return 'NOT_OPERATIONAL';
            if (toolsInMaintenance.has(item.tool_id)) return 'MAINTENANCE';
            return stored ?? 'OPERATIONAL';
          })(),
          tot_mission: missionData[item.tool_id]?.count || 0,
          tot_flown_time: missionData[item.tool_id]?.time || 0,
          tot_flown_meter: missionData[item.tool_id]?.distance || 0,
          tool_maintenance_logbook: (item.tool_metadata as any)?.maintenanceLogbook || 'N',
          files: filesWithUrls,
          file_count: filesWithUrls.length,
          file_key: item.filekey ?? null,
          file_download_url: primaryDownloadUrl,
        };
      }),
    ),
  };
}

const sanitizeFilename = (original: string): string => {
  return original
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\x20-\x7E]/g, '_')
    .replace(/['"\\/:*?<>|()[\]{},;@!]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    || 'file';
}

const SYSTEM_STATUS_LABELS: Record<string, string> = {
  NOT_OPERATIONAL: 'Not operational',
  MAINTENANCE: 'In maintenance',
  DISMISSED: 'Dismissed',
};

/** Describes the state of the system that holds a code. Keep "already exists": the duplicate-system flow matches on it to retry. */
function describeSystemCodeConflict(
  toolCode: string,
  conflict: { tool_active: string | null; tool_metadata: unknown },
): string {
  const status = (conflict.tool_metadata as any)?.status as string | undefined;
  const details = [
    status ? SYSTEM_STATUS_LABELS[status] : undefined,
    conflict.tool_active === 'N' ? 'Inactive' : undefined,
  ].filter(Boolean).join(', ');
  return `System code "${toolCode}" already exists${details ? ` (${details})` : ''}.`;
}

export async function addSystem(toolData: AddSystemInput) {
  const existingTools = await prisma.tool.findMany({
    where: { fk_owner_id: toolData.fk_owner_id, tool_code: toolData.tool_code },
    select: { tool_id: true, tool_active: true, tool_metadata: true },
  });

  const existing = existingTools.find((t) => (t.tool_metadata as any)?.deleted !== true);
  if (existing) {
    return {
      code: 0,
      message: describeSystemCodeConflict(toolData.tool_code, existing),
      conflictToolId: existing.tool_id,
    };
  }

  const filesToUpload: File[] = Array.isArray(toolData.files)
    ? toolData.files.filter((f) => f instanceof File && f.size > 0)
    : [];

  const uploadedFiles: StoredFile[] = [];

  for (const f of filesToUpload) {
    const safeFilename = sanitizeFilename(f.name);
    const key = `system/${toolData.fk_owner_id}/${toolData.tool_code}/${Date.now()}_${safeFilename}`;
    await uploadFileToS3(key, f);
    const url = buildS3Url(key);
    uploadedFiles.push({
      filename: f.name,
      filekey: key,
      fileurl: url,
      filesize: f.size,
      uploaded_at: new Date().toISOString(),
    });
  }

  const primaryFile = uploadedFiles[0] ?? null;

  const data = await prisma.tool.create({
    data: {
      fk_owner_id: toolData.fk_owner_id,
      tool_code: toolData.tool_code,
      tool_name: toolData.tool_name || toolData.tool_code,
      tool_description: toolData.tool_description || null,
      location: toolData.location || null,
      tool_active: toolData.tool_active || 'Y',
      filekey: primaryFile?.filekey ?? null,
      fileurl: primaryFile?.fileurl ?? null,
      tool_metadata: {
        clientId: toolData.clientId ?? null,
        latitude: toolData.latitude ?? null,
        longitude: toolData.longitude ?? null,
        pseudo_name: toolData.locationPseudoName ?? null,
        activationDate: toolData.activationDate ?? null,
        maintenanceLogbook: 'N',
        status: toolData.tool_status ?? 'OPERATIONAL',
        files: uploadedFiles,
        ...(toolData.operationZones && (toolData.operationZones.zones.length > 0 || toolData.operationZones.perimeter)
          ? { operationZones: toolData.operationZones }
          : {}),
      } as unknown as Prisma.InputJsonValue,
    },
  });

  return { code: 1, message: 'System added successfully', data };
}


/**
 * Why a system cannot be put back to OPERATIONAL right now, mirroring the fleet-list computation:
 * an expired active component (NOT_OPERATIONAL wins), an open ticket or an active component in maintenance.
 */
async function findOperationalBlocker(toolId: number): Promise<string | null> {
  const [expired, flightExpirable, openTicket, maintComps] = await Promise.all([
    prisma.tool_component.findMany({
      where: { fk_tool_id: toolId, component_active: 'Y', expiration_date: { lte: new Date(), not: null } },
      select: { component_name: true, component_metadata: true, expiration_date: true, expiry_type: true, expiration_flights: true, expiration_flight_hours: true, current_maintenance_flights: true, current_usage_hours: true },
    }),
    prisma.tool_component.findMany({
      where: { fk_tool_id: toolId, component_active: 'Y', expiry_type: { in: ['FLIGHTS', 'FLIGHT_HOURS', 'MIXED'] } },
      select: { component_name: true, component_metadata: true, expiration_date: true, expiry_type: true, expiration_flights: true, current_maintenance_flights: true, expiration_flight_hours: true, current_usage_hours: true },
    }),
    prisma.maintenance_ticket.findFirst({
      where: { fk_tool_id: toolId, ticket_status: { not: 'CLOSED' } },
      select: { ticket_id: true },
    }),
    prisma.tool_component.findMany({
      where: { fk_tool_id: toolId, component_active: 'Y', component_metadata: { path: ['component_status'], equals: 'MAINTENANCE' } },
      select: {
        component_name: true, component_metadata: true, expiration_date: true, expiry_type: true,
        expiration_flights: true, expiration_flight_hours: true, current_maintenance_flights: true, current_usage_hours: true,
      },
    }),
  ]);

  // A detached component is out of the system, so its expiry does not block it. Permanent expiry blocks until the
  // component is removed; a renewable one is also freed by Decommissioned.
  const inSystem = (c: { component_metadata: unknown }) => blocksSystemWhenExpired(parseComponentMeta(c.component_metadata));
  const dateExpired = expired.find(inSystem);
  const flightExpired = flightExpirable.filter(inSystem).find((c) =>
    (c.expiration_flights != null && Number(c.current_maintenance_flights) >= Number(c.expiration_flights)) ||
    (c.expiration_flight_hours != null && Number(c.current_usage_hours) >= Number(c.expiration_flight_hours))
  );
  const expiredComp = dateExpired ?? flightExpired;
  if (expiredComp) {
    const remedy = isExpiryPermanent(parseComponentMeta(expiredComp.component_metadata))
      ? 'Remove it from the system or move it to the warehouse'
      : 'Create a maintenance ticket for it and close it (its expiry is renewed), set it to Decommissioned, remove it, or move it to the warehouse';
    return `Component "${expiredComp.component_name}" has expired: ${describeExpiryReason(expiredComp)}. ${remedy} before putting the system in operation.`;
  }
  if (openTicket) return 'The system has an open maintenance ticket. Close it first.';

  const inMaintenance = maintComps.find((c) => {
    const meta = parseComponentMeta(c.component_metadata);
    return isComponentPartOfSystem(meta) && computeEffectiveComponentStatus({
      ...c,
      component_metadata: meta,
      expiration_date: toDayString(c.expiration_date ? new Date(c.expiration_date) : null),
    }) === 'MAINTENANCE';
  });
  if (inMaintenance) return `Component "${inMaintenance.component_name}" is still in maintenance.`;

  return null;
}

/** Returns null when the system does not exist or belongs to another company. */
export async function updateTool(ownerId: number, toolId: number, toolData: any) {
  const current = await prisma.tool.findFirst({
    where: { tool_id: toolId, fk_owner_id: ownerId },
    select: { tool_metadata: true },
  });
  if (!current) return null;

  // The fleet list overrides a stored OPERATIONAL with the computed state, so refuse the change instead of silently ignoring it.
  // The stored status can still read OPERATIONAL while the computed one is NOT_OPERATIONAL (e.g. a component expired), so check regardless of it.
  if (toolData.tool_status === 'OPERATIONAL') {
    const blocker = await findOperationalBlocker(toolId);
    if (blocker) return { code: 0, message: `Cannot set the system to Operational. ${blocker}` };
  }

  const oldMetadata = current.tool_metadata as Record<string, unknown> | null;
  const oldPosition = {
    latitude: oldMetadata?.latitude as number | null,
    longitude: oldMetadata?.longitude as number | null,
  };

  // Only fields present in the request overwrite stored metadata. An omitted field (undefined) keeps its
  // stored value; an explicit null clears it. Spreading undefined would drop the key on save and lose the value.
  const metadataPatch: Record<string, unknown> = {
    clientId: toolData.fk_client_id,
    latitude: toolData.tool_latitude,
    longitude: toolData.tool_longitude,
    pseudo_name: toolData.location_pseudo_name,
    activationDate: toolData.date_activation === undefined ? undefined : (toolData.date_activation || null),
    status: toolData.tool_status || undefined,
    maintenanceLogbook: toolData.tool_maintenance_logbook,
  };
  const definedPatch = Object.fromEntries(Object.entries(metadataPatch).filter(([, v]) => v !== undefined));

  const data = await prisma.tool.update({
    where: { tool_id: toolId, fk_owner_id: ownerId },
    data: {
      tool_code: toolData.tool_code,
      tool_description: toolData.tool_desc,
      location: toolData.location || null,
      tool_active: toolData.tool_active,
      tool_metadata: {
        ...(current.tool_metadata as Record<string, unknown> ?? {}),
        ...definedPatch,
      } as Prisma.InputJsonValue,
    },
  });

  const oldStatus = (oldMetadata?.status as string | undefined) ?? 'OPERATIONAL';
  const newStatus = (toolData.tool_status as string | undefined) ?? oldStatus;
  return { code: 1, message: 'system updated successfully', data, oldPosition, oldStatus, newStatus };
}


export async function getOrCreateWarehouseTool(ownerId: number): Promise<number> {
  const tools = await prisma.tool.findMany({
    where: { fk_owner_id: ownerId },
    select: { tool_id: true, tool_metadata: true },
  });

  const existing = tools.find((t) => (t.tool_metadata as any)?.is_warehouse === true);
  if (existing) return existing.tool_id;

  const created = await prisma.tool.create({
    data: {
      fk_owner_id: ownerId,
      tool_code: '__WAREHOUSE__',
      tool_name: 'Warehouse',
      tool_active: 'Y',
      tool_metadata: { is_warehouse: true } as Prisma.InputJsonValue,
    },
    select: { tool_id: true },
  });

  return created.tool_id;
}


export async function deleteSystem(ownerId: number, toolId: number) {
  const tool = await prisma.tool.findFirst({
    where: { tool_id: toolId, fk_owner_id: ownerId },
    select: { tool_id: true, tool_code: true, tool_metadata: true },
  });

  if (!tool) throw new Error('System not found or unauthorized');

  const currentStatus = (tool.tool_metadata as any)?.status || 'OPERATIONAL';

  if (currentStatus !== 'NOT_OPERATIONAL') {
    await prisma.tool.update({
      where: { tool_id: toolId },
      data: {
        tool_metadata: {
          ...(tool.tool_metadata as Record<string, unknown> ?? {}),
          status: 'NOT_OPERATIONAL',
        } as Prisma.InputJsonValue,
      },
    });
    return { code: 2, message: 'System set to non-operational. Delete again to permanently remove it.' };
  }

  const components = await prisma.tool_component.findMany({
    where: { fk_tool_id: toolId },
    select: { component_id: true, component_metadata: true },
  });

  if (components.length > 0) {
    const warehouseToolId = await getOrCreateWarehouseTool(ownerId);

    await prisma.$executeRaw`
    UPDATE tool_component AS tc
    SET fk_tool_id = ${warehouseToolId},
        component_metadata = v.metadata::jsonb
    FROM (VALUES ${Prisma.join(
      components.map(
        (comp) =>
          Prisma.sql`(${comp.component_id}::int, ${JSON.stringify({
            ...(comp.component_metadata as Record<string, unknown> ?? {}),
            system_detached: true,
          })}::text)`,
      ),
    )}) AS v(component_id, metadata)
    WHERE tc.component_id = v.component_id
  `;

  }

  await prisma.tool.delete({ where: { tool_id: toolId } });

  return { code: 1, message: 'System permanently deleted. All components moved to warehouse.', toolCode: tool.tool_code };
}


interface ModelCycle {
  cycle: string | null;
  hour: number | null;
  day: number | null;
  flight: number | null;
}

/**
 * Reads a model's maintenance cycle + limits. Models store them as text lines in
 * specifications.notes ("Maintenance Cycle: MIXED", "Maint. Hours: 100", ...);
 * direct specifications keys are used as a fallback. Tolerates CRLF line endings.
 */
export function parseModelCycle(specs: Record<string, any> | null | undefined): ModelCycle {
  const s = specs ?? {};
  const notes: string = typeof s.notes === 'string' ? s.notes : '';
  const num = (re: RegExp, fallback: unknown): number | null => {
    const m = notes.match(re);
    if (m) return Number(m[1]);
    return fallback != null && fallback !== '' && !Number.isNaN(Number(fallback)) ? Number(fallback) : null;
  };
  const cycleMatch = notes.match(/^Maintenance Cycle:[ \t]*(.+?)[ \t]*\r?$/m);
  const cycle = (cycleMatch ? cycleMatch[1] : typeof s.maintenance_cycle === 'string' ? s.maintenance_cycle : '')
    .trim()
    .toUpperCase();

  return {
    cycle: cycle || null,
    hour: num(/^Maint\. Hours:[ \t]*([\d.]+)[ \t]*\r?$/m, s.maintenance_cycle_hour),
    day: num(/^Maint\. Days:[ \t]*([\d.]+)[ \t]*\r?$/m, s.maintenance_cycle_day),
    flight: num(/^Maint\. Flights:[ \t]*([\d.]+)[ \t]*\r?$/m, s.maintenance_cycle_flight),
  };
}

export async function getModelList(ownerId: number) {
  const data = await prisma.tool_model.findMany({
    where: {
      specifications: { path: ['fk_owner_id'], equals: ownerId },
    },
    select: {
      model_id: true,
      model_code: true,
      model_name: true,
      manufacturer: true,
      specifications: true,
      model_description: true,
      model_active: true,
    },
    orderBy: { model_id: 'desc' },
  });

  return {
    code: 1,
    message: 'Success',
    dataRows: data.length,
    data: data.map((item) => {
      const specs = (item.specifications as Record<string, any>) || {};
      const modelCycle = parseModelCycle(specs);

      return {
        tool_model_id: item.model_id,
        factory_type: item.manufacturer,
        factory_name: item.manufacturer,
        factory_serie: item.model_code,
        factory_model: item.model_name,
        model_type: item.model_description || '',
        model_active: item.model_active ?? 'Y',
        specifications: item.specifications,
        max_flight_time: specs.max_flight_time ?? null,
        max_speed: specs.max_speed ?? null,
        max_altitude: specs.max_altitude ?? null,
        weight: specs.weight ?? null,
        maintenance_cycle: modelCycle.cycle,
        maintenance_cycle_hour: modelCycle.hour,
        maintenance_cycle_day: modelCycle.day,
        maintenance_cycle_flight: modelCycle.flight,
      };
    }),
  };
}


export async function deleteModel(ownerId: number, modelId: number) {
  const modelRow = await prisma.tool_model.findUnique({
    where: { model_id: modelId },
    select: { model_code: true, model_name: true },
  });

  const ownerTools = await prisma.tool.findMany({
    where: { fk_owner_id: ownerId },
    select: { tool_id: true },
  });

  const toolIds = ownerTools.map((t) => t.tool_id);

  if (toolIds.length > 0) {
    const comps = await prisma.tool_component.findMany({
      where: { fk_tool_id: { in: toolIds } },
      select: { component_id: true, component_metadata: true },
    });

    const referencing = comps.filter(
      (c) => (c.component_metadata as any)?.fk_tool_model_id == modelId,
    );

    if (referencing.length > 0) {
      await prisma.$executeRaw`
    UPDATE tool_component AS tc
    SET component_metadata = v.metadata::jsonb
    FROM (VALUES ${Prisma.join(
        referencing.map(
          (comp) =>
            Prisma.sql`(${comp.component_id}::int, ${JSON.stringify({
              ...(comp.component_metadata as Record<string, unknown> ?? {}),
              fk_tool_model_id: null,
            })}::text)`,
        ),
      )}) AS v(component_id, metadata)
    WHERE tc.component_id = v.component_id
  `;
    }
  }

  await prisma.tool_model.delete({ where: { model_id: modelId } });

  return { code: 1, message: 'Model deleted successfully', modelCode: modelRow?.model_code ?? null, modelName: modelRow?.model_name ?? null };
}


export async function deleteComponent(ownerId: number, componentId: number, force: boolean = false) {
  const comp = await prisma.tool_component.findUnique({
    where: { component_id: componentId },
    select: { component_id: true, fk_tool_id: true, component_code: true, component_name: true, component_type: true, component_metadata: true },
  });

  if (!comp) throw new Error('Component not found');

  const tool = comp.fk_tool_id == null
    ? null
    : await prisma.tool.findFirst({
        where: { tool_id: comp.fk_tool_id, fk_owner_id: ownerId },
        select: { tool_id: true, tool_code: true },
      });

  if (!tool) throw new Error('Component not found or unauthorized');

  const isDetached = (comp.component_metadata as any)?.system_detached === true;

  if (!force && !isDetached) {
    return {
      code: 2,
      message: `Component is attached to system "${tool.tool_code}". Detach it from the system before deleting.`,
      system_code: tool.tool_code,
    };
  }

  await prisma.tool_component.delete({ where: { component_id: componentId } });

  return {
    code: 1,
    message: 'Component deleted successfully',
    componentCode: comp.component_code ?? null,
    componentName: comp.component_name ?? null,
    componentType: comp.component_type ?? null,
  };
}


export async function getToolCode(toolId: number, ownerId: number): Promise<string | null> {
  const data = await prisma.tool.findFirst({
    where: { tool_id: toolId, fk_owner_id: ownerId },
    select: { tool_code: true },
  });
  return data?.tool_code ?? null;
}


export async function detachComponent(ownerId: number, componentId: number) {
  const comp = await prisma.tool_component.findUnique({
    where: { component_id: componentId },
    select: { component_id: true, fk_tool_id: true, component_code: true, component_name: true, component_type: true, component_metadata: true },
  });

  if (!comp) throw new Error('Component not found');

  const tool = comp.fk_tool_id == null
    ? null
    : await prisma.tool.findFirst({
        where: { tool_id: comp.fk_tool_id, fk_owner_id: ownerId },
        select: { tool_id: true, tool_code: true, tool_metadata: true },
      });

  if (!tool) throw new Error('Component not found or unauthorized');

  const warehouseToolId = await getOrCreateWarehouseTool(ownerId);

  const updatedMetadata = {
    ...(comp.component_metadata as Record<string, unknown> ?? {}),
    system_detached: true,
    component_status: 'DISMISSED',
  };

  await prisma.tool_component.update({
    where: { component_id: componentId },
    data: {
      fk_tool_id: warehouseToolId,
      component_metadata: updatedMetadata as Prisma.InputJsonValue,
    },
  });

  // Cascade: also detach all children that reference this component as parent
  const siblings = await prisma.tool_component.findMany({
    where: { fk_tool_id: tool.tool_id, component_id: { not: componentId } },
    select: { component_id: true, component_metadata: true },
  });

  const children = siblings.filter(
    (c) => (c.component_metadata as any)?.fk_parent_component_id === componentId,
  );

  for (const child of children) {
    const childMeta = {
      ...(child.component_metadata as Record<string, unknown> ?? {}),
      system_detached: true,
      component_status: 'DISMISSED',
    };
    await prisma.tool_component.update({
      where: { component_id: child.component_id },
      data: {
        fk_tool_id: warehouseToolId,
        component_metadata: childMeta as Prisma.InputJsonValue,
      },
    });
  }

  // Set the system itself to DISMISSED
  const toolMeta = (tool.tool_metadata as Record<string, unknown>) ?? {};
  if (toolMeta.status !== 'DISMISSED') {
    await prisma.tool.update({
      where: { tool_id: tool.tool_id },
      data: { tool_metadata: { ...toolMeta, status: 'DISMISSED' } as Prisma.InputJsonValue },
    });
  }

  return {
    code: 1,
    message: 'Component detached from system successfully',
    componentCode: comp.component_code ?? null,
    componentName: comp.component_name ?? null,
    componentType: comp.component_type ?? null,
    toolCode: tool.tool_code ?? null,
    childrenDetached: children.length,
  };
}


const MODEL_SPEC_LABELS: Record<string, string> = {
  max_flight_time: 'Max flight time',
  max_speed: 'Max speed',
  max_altitude: 'Max altitude',
  weight: 'Weight',
};

function findNegativeModelSpec(specs: Record<string, any> | null | undefined): string | null {
  for (const [key, label] of Object.entries(MODEL_SPEC_LABELS)) {
    const value = specs?.[key];
    if (typeof value === 'number' && value < 0) return `${label} cannot be negative.`;
  }
  return null;
}

export async function addModel(modelData: any) {
  const negativeSpec = findNegativeModelSpec(modelData.technical_specs);
  if (negativeSpec) return { code: 0, message: negativeSpec };

 

  const specsWithOwner = {
    ...(modelData.technical_specs || {}),
    fk_owner_id: modelData.fk_owner_id,
  };

  const data = await prisma.tool_model.create({
    data: {
      model_code: modelData.factory_serie,
      model_name: modelData.factory_model,
      manufacturer: modelData.factory_type,
      model_description: modelData.model_type || null,
      specifications: specsWithOwner as Prisma.InputJsonValue,
      model_active: 'Y',
    },
  });

  return { code: 1, message: 'Model added successfully', data };
}


export async function updateModel(modelId: number, modelData: any) {
  const negativeSpec = findNegativeModelSpec(modelData);
  if (negativeSpec) return { code: 0, message: negativeSpec };


  const existing = await prisma.tool_model.findUnique({
    where: { model_id: modelId },
    select: { specifications: true },
  });

  const updatedSpecs = {
    ...(existing?.specifications as Record<string, unknown> ?? {}),
    ...(modelData.max_flight_time !== undefined ? { max_flight_time: modelData.max_flight_time } : {}),
    ...(modelData.max_speed !== undefined ? { max_speed: modelData.max_speed } : {}),
    ...(modelData.max_altitude !== undefined ? { max_altitude: modelData.max_altitude } : {}),
    ...(modelData.weight !== undefined ? { weight: modelData.weight } : {}),
    ...(modelData.notes !== undefined ? { notes: modelData.notes } : {}),
  };

  const updatePayload: any = {
    manufacturer: modelData.manufacturer,
    model_code: modelData.model_code,
    model_name: modelData.model_name,
    model_description: modelData.model_type || null,
    specifications: updatedSpecs as Prisma.InputJsonValue,
  };
  if (modelData.model_active !== undefined) {
    updatePayload.model_active = modelData.model_active;
  }

  const data = await prisma.tool_model.update({
    where: { model_id: modelId },
    data: updatePayload,
  });

  // If the cycle type or limits changed, push them to every component using this model.
  // Only the cycle definition is written; current_maintenance_hours/flights/days stay untouched.
  const before = parseModelCycle(existing?.specifications as Record<string, any> | null);
  const after = parseModelCycle(updatedSpecs as Record<string, any>);
  const cycleChanged =
    before.cycle !== after.cycle || before.hour !== after.hour ||
    before.day !== after.day || before.flight !== after.flight;

  let updatedComponents = 0;
  if (cycleChanged) {
    const result = await prisma.tool_component.updateMany({
      where: {
        OR: [
          { component_metadata: { path: ['fk_tool_model_id'], equals: modelId } },
          { component_metadata: { path: ['fk_tool_model_id'], equals: String(modelId) } },
        ],
      },
      data: {
        maintenance_cycle: after.cycle,
        maintenance_cycle_hour: after.hour,
        maintenance_cycle_day: after.day,
        maintenance_cycle_flight: after.flight,
      },
    });
    updatedComponents = result.count;
  }

  return { code: 1, message: 'Model updated successfully', data, updatedComponents };
}


export async function getComponentList(ownerId: number, toolId?: number, includeDetached: boolean = false) {
  // Maintenance days refresh moved to cron job - no longer called here
  // if (toolId && toolId !== 0) {
  //   await refreshMaintenanceDaysForTool(toolId);
  // } else {
  //   await refreshMaintenanceDaysForOwner(ownerId);
  // }

  const selectFields = `
    component_id,
    fk_tool_id,
    component_code,
    component_name,
    component_type,
    component_description,
    serial_number,
    component_active,
    installation_date,
    component_metadata,
    maintenance_cycle,
    maintenance_cycle_hour,
    maintenance_cycle_day,
    maintenance_cycle_flight,
    current_usage_hours,
    current_maintenance_hours,
    current_maintenance_days,
    current_maintenance_flights,
    last_maintenance_date,
    dcc_drone_id,
    drone_registration_code,
    drc_synced_at,
    qr_code_image,
    expiration_date,
    expiry_type,
    expiration_flights,
    expiration_flight_hours
  `;

  // Specific system view: non-detached components for that tool only
  if (toolId && toolId !== 0) {
    const ownerTool = await prisma.tool.findFirst({
      where: { fk_owner_id: ownerId, tool_id: toolId },
      select: { tool_id: true },
    });

    if (!ownerTool) return { code: 1, message: 'Success', dataRows: 0, data: [] };

    const rawData = await prisma.tool_component.findMany({
      where: { fk_tool_id: toolId },
      orderBy: { component_id: 'desc' },
      include: { component_insurance: true },
    });

    // Only filter out detached components if includeDetached is false
    const filteredData = includeDetached ? rawData : rawData.filter((item) => (item.component_metadata as any)?.system_detached !== true);
    return buildComponentListResult(filteredData);
  }

  const allTools = await prisma.tool.findMany({
    where: { fk_owner_id: ownerId },
    select: { tool_id: true },
  });

  const allToolIds = allTools.map((t) => t.tool_id);
  if (allToolIds.length === 0) return { code: 1, message: 'Success', dataRows: 0, data: [] };

  const rawData = await prisma.tool_component.findMany({
    where: { fk_tool_id: { in: allToolIds } },
    orderBy: { component_id: 'desc' },
    include: { component_insurance: true },
  });

  return buildComponentListResult(rawData);
}


/**
 * Status shown for a component. An expired component with permanent expiry (the default) reads as DECOMMISSIONED.
 * With `expiry_permanent: false` it reads as NOT_OPERATIONAL instead (or keeps an explicit MAINTENANCE /
 * DECOMMISSIONED / DISMISSED), and becomes operational again once its limits are renewed.
 */
export function computeEffectiveComponentStatus(item: ExpiryLimits & { component_metadata: any }, today: string = new Date().toISOString().split('T')[0]): string {
  const storedStatus = item.component_metadata?.component_status;
  if (storedStatus === 'DISMISSED') return 'DISMISSED';
  if (!isComponentExpired(item, today)) return storedStatus || 'OPERATIONAL';
  if (isExpiryPermanent(item.component_metadata)) return 'DECOMMISSIONED';
  return storedStatus === 'DECOMMISSIONED' || storedStatus === 'MAINTENANCE' ? storedStatus : 'NOT_OPERATIONAL';
}

/**
 * Which limit an expired component reached, in words, using the same rules as computeEffectiveComponentStatus.
 * e.g. "its expiry date (2026-10-01) has passed" or "it reached its flight limit (120 of 100 flights)".
 */
export function describeExpiryReason(item: {
  expiration_date: Date | string | null;
  expiry_type: string | null;
  expiration_flights: number | null;
  expiration_flight_hours: number | Prisma.Decimal | null;
  current_maintenance_flights: number | Prisma.Decimal | null;
  current_usage_hours: number | Prisma.Decimal | null;
}, today: string = new Date().toISOString().split('T')[0]): string {
  const expiryType = item.expiry_type || 'EXPIRATION_DATE';
  const day = toDayString(item.expiration_date);
  const reasons: string[] = [];
  if ((expiryType === 'EXPIRATION_DATE' || expiryType === 'MIXED') && day && day <= today) {
    reasons.push(`its expiry date (${day}) has passed`);
  }
  if ((expiryType === 'FLIGHTS' || expiryType === 'MIXED') && item.expiration_flights != null
    && Number(item.current_maintenance_flights) >= item.expiration_flights) {
    reasons.push(`it reached its flight limit (${Number(item.current_maintenance_flights)} of ${item.expiration_flights} flights)`);
  }
  if ((expiryType === 'FLIGHT_HOURS' || expiryType === 'MIXED') && item.expiration_flight_hours != null
    && Number(item.current_usage_hours) >= Number(item.expiration_flight_hours)) {
    reasons.push(`it reached its flight-hour limit (${Number(item.current_usage_hours)} of ${Number(item.expiration_flight_hours)} h)`);
  }
  return reasons.join(' and ') || 'it reached its expiry limit';
}

/** The limits an expired component reached, as data (not words) so the UI can translate them. */
export type ExpiryReasonPart =
  | { type: 'date'; date: string }
  | { type: 'flights'; current: number; limit: number }
  | { type: 'hours'; current: number; limit: number };

export function expiryReasonParts(item: {
  expiration_date: Date | string | null;
  expiry_type: string | null;
  expiration_flights: number | null;
  expiration_flight_hours: number | Prisma.Decimal | null;
  current_maintenance_flights: number | Prisma.Decimal | null;
  current_usage_hours: number | Prisma.Decimal | null;
}, today: string = new Date().toISOString().split('T')[0]): ExpiryReasonPart[] {
  const expiryType = item.expiry_type || 'EXPIRATION_DATE';
  const day = toDayString(item.expiration_date);
  const parts: ExpiryReasonPart[] = [];
  if ((expiryType === 'EXPIRATION_DATE' || expiryType === 'MIXED') && day && day <= today) {
    parts.push({ type: 'date', date: day });
  }
  if ((expiryType === 'FLIGHTS' || expiryType === 'MIXED') && item.expiration_flights != null
    && Number(item.current_maintenance_flights) >= item.expiration_flights) {
    parts.push({ type: 'flights', current: Number(item.current_maintenance_flights), limit: item.expiration_flights });
  }
  if ((expiryType === 'FLIGHT_HOURS' || expiryType === 'MIXED') && item.expiration_flight_hours != null
    && Number(item.current_usage_hours) >= Number(item.expiration_flight_hours)) {
    parts.push({ type: 'hours', current: Number(item.current_usage_hours), limit: Number(item.expiration_flight_hours) });
  }
  return parts;
}

function buildComponentListResult(data: any[]) {
  const today = new Date().toISOString().split('T')[0];
  return {
    code: 1,
    message: 'Success',
    dataRows: data.length,
    data: data.map((item) => {
      const effectiveStatus = computeEffectiveComponentStatus(item, today);
      return {
        tool_component_id: item.component_id,
        fk_tool_id: item.fk_tool_id,
        component_active: item.component_active,
        system_detached: item.component_metadata?.system_detached === true,
        component_type: item.component_type,
        component_code: item.component_code,
        component_name: item.component_name,
        component_sn: item.serial_number,
        component_desc: item.component_description,
        component_status: effectiveStatus,
        // What is actually saved. An expired component shows as Decommissioned/Not Operational above without being stored as such.
        stored_status: item.component_metadata?.component_status || 'OPERATIONAL',
        component_category: item.component_metadata?.component_category || 'STANDARD',
        component_activation_date: item.installation_date,
        component_purchase_date: item.component_metadata?.component_purchase_date || null,
        component_vendor: item.component_metadata?.component_vendor || '',
        component_guarantee_day: item.component_metadata?.component_guarantee_day || 0,
        fk_client_id: item.component_metadata?.fk_client_id || null,
        fk_tool_model_id: item.component_metadata?.fk_tool_model_id || null,
        fk_parent_component_id: item.component_metadata?.fk_parent_component_id ?? null,
        cc_platform: item.component_metadata?.cc_platform || '',
        gcs_type: item.component_metadata?.gcs_type || '',
        factory_serie: item.component_code,
        factory_model: item.component_name,
        maintenance_cycle: item.maintenance_cycle || '',
        maintenance_cycle_hour: item.maintenance_cycle_hour ?? '',
        maintenance_cycle_day: item.maintenance_cycle_day ?? '',
        maintenance_cycle_flight: item.maintenance_cycle_flight ?? '',
        battery_cycle_ratio: item.component_metadata?.battery_cycle_ratio ?? null,
        current_usage_hours: Number(item.current_usage_hours) || 0,
        current_maintenance_hours: Number(item.current_maintenance_hours) || 0,
        current_maintenance_days: Number(item.current_maintenance_days) || 0,
        current_maintenance_flights: Number(item.current_maintenance_flights) || 0,
        last_maintenance_date: item.last_maintenance_date || null,
        dcc_drone_id: item.dcc_drone_id ?? null,
        drone_registration_code: item.drone_registration_code ?? null,
        drc_synced_at: item.drc_synced_at ?? null,
        qr_code_image: item.qr_code_image ?? null,
        uas_serial_number: item.uas_serial_number ?? null,
        gcs_serial_number: item.gcs_serial_number ?? null,
        certifications: item.certifications ?? null,
        sts_declarations: item.component_metadata?.sts_declarations ?? null,
        latitude: item.component_metadata?.latitude ?? null,
        longitude: item.component_metadata?.longitude ?? null,
        location_pseudo_name: item.component_metadata?.pseudo_name ?? null,
        drone_classes: item.component_metadata?.drone_classes ?? null,
        is_primary: item.component_metadata?.is_primary ?? false,
        expiration_date: item.expiration_date || null,
        expiry_type: item.expiry_type || 'EXPIRATION_DATE',
        expiry_permanent: isExpiryPermanent(item.component_metadata),
        expiry_reached: isComponentExpired(item, today),
        expiration_flights: item.expiration_flights ?? null,
        expiration_flight_hours: item.expiration_flight_hours != null ? Number(item.expiration_flight_hours) : null,
        insurance_name: item.component_insurance?.insurance_name ?? null,
        insurance_company: item.component_insurance?.insurance_company ?? null,
        insurance_expiry_date: item.component_insurance?.expiry_date ?? null,
        alert_recipients: Array.isArray(item.component_insurance?.alert_recipients)
          ? item.component_insurance.alert_recipients
          : [],
        alert_days_before: item.component_insurance?.alert_days_before ?? 30,
      };
    }),
  };
}

// Users of the owner's organization eligible to be picked as insurance-expiry alert
// recipients. Inactive users are included (not filtered out) so the UI can show them
// grayed out rather than silently hiding accounts that used to be selectable.
export async function getOwnerUsersForAlerts(ownerId: number) {
  const users = await prisma.public_users.findMany({
    where: { fk_owner_id: ownerId },
    orderBy: [{ user_active: 'desc' }, { first_name: 'asc' }],
    select: {
      user_id: true,
      first_name: true,
      last_name: true,
      email: true,
      user_role: true,
      user_active: true,
    },
  });

  return users.map((u) => ({
    user_id: u.user_id,
    fullname: `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim() || u.email || `User #${u.user_id}`,
    email: u.email,
    user_role: u.user_role ?? null,
    active: u.user_active === 'Y',
  }));
}


/** `notFound` is set when the system does not exist or belongs to another company. */
export async function addComponent(componentData: any, ownerId: number) {
  const targetTool = await prisma.tool.findFirst({
    where: { tool_id: componentData.fk_tool_id, fk_owner_id: ownerId },
    select: { tool_id: true },
  });
  if (!targetTool) return { code: 0, message: 'System not found', notFound: 'system' as const };

  const normalizedSerial = typeof componentData.component_sn === 'string'
    ? componentData.component_sn.trim()
    : '';

  if (normalizedSerial) {
    const duplicate = await prisma.tool_component.findFirst({
      where: {
        serial_number: { equals: normalizedSerial, mode: 'insensitive' },
        tool: { fk_owner_id: ownerId },
      },
      select: { component_id: true },
    });

    if (duplicate) {
      return { code: 0, message: `Component serial number "${normalizedSerial}" already exists.` };
    }
  }

  let maintenanceCycle: string | null = null;
  let maintenanceCycleHour: number | null = null;
  let maintenanceCycleDay: number | null = null;
  let maintenanceCycleFlight: number | null = null;

  if (componentData.fk_tool_model_id) {
    const model = await prisma.tool_model.findUnique({
      where: { model_id: componentData.fk_tool_model_id },
      select: { specifications: true },
    });

    const mc = parseModelCycle(model?.specifications as Record<string, any> | null);
    maintenanceCycle = mc.cycle;
    maintenanceCycleHour = mc.hour;
    maintenanceCycleDay = mc.day;
    maintenanceCycleFlight = mc.flight;
  }

  const finalCycle = componentData.maintenance_cycle ?? maintenanceCycle;
  const finalHour = componentData.maintenance_cycle_hour ?? maintenanceCycleHour;
  const finalDay = componentData.maintenance_cycle_day ?? maintenanceCycleDay;
  const finalFlight = componentData.maintenance_cycle_flight ?? maintenanceCycleFlight;

  const data = await prisma.tool_component.create({
    data: {
      fk_tool_id: componentData.fk_tool_id,
      component_name: componentData.component_code || componentData.component_type,
      component_type: componentData.component_type,
      component_code: componentData.component_code || componentData.component_type,
      component_description: componentData.component_desc || componentData.component_vendor || null,
      serial_number: normalizedSerial || null,
      installation_date: componentData.component_activation_date ? new Date(componentData.component_activation_date) : null,
      component_active: 'Y',
      maintenance_cycle: finalCycle || null,
      maintenance_cycle_hour: finalHour ?? null,
      maintenance_cycle_day: finalDay ?? null,
      maintenance_cycle_flight: finalFlight ?? null,
      current_usage_hours: componentData.initial_usage_hours ?? 0,
      current_maintenance_hours: componentData.initial_maintenance_hours ?? 0,
      current_maintenance_flights: componentData.initial_maintenance_flights ?? 0,
      dcc_drone_id: componentData.dcc_drone_id || null,
      drone_registration_code: componentData.drone_registration_code || null,
      uas_serial_number: componentData.uas_serial_number || null,
      gcs_serial_number: componentData.gcs_serial_number || null,
      // ENAC Authorizations / STS Declarations — manual entry until d-flight exposes an endpoint.
      certifications: componentData.certifications?.enac_authorizations || componentData.certifications?.sts_declarations
        ? (componentData.certifications as Prisma.InputJsonValue)
        : Prisma.JsonNull,
      expiration_date: componentData.expiration_date ? new Date(componentData.expiration_date) : null,
      expiry_type: componentData.expiry_type || 'EXPIRATION_DATE',
      expiration_flights: componentData.expiration_flights ?? null,
      expiration_flight_hours: componentData.expiration_flight_hours ?? null,
      component_metadata: {
        cc_platform: componentData.cc_platform || null,
        gcs_type: componentData.gcs_type || null,
        // An expired component reads as Decommissioned (computed from its expiry data) but is not stored as such:
        // only an explicit Decommissioned takes it out of the system, so until then it keeps the system Not Operational.
        component_status: componentData.component_status || 'OPERATIONAL',
        // Permanent (default): expiry decommissions the component. false: expiry makes it Not Operational and it can be renewed.
        expiry_permanent: componentData.expiry_permanent !== false,
        component_category: componentData.component_category || 'STANDARD',
        fk_tool_model_id: componentData.fk_tool_model_id || null,
        fk_parent_component_id: componentData.fk_parent_component_id ?? null,
        component_purchase_date: componentData.component_purchase_date || null,
        component_guarantee_day: componentData.component_guarantee_day || null,
        component_vendor: componentData.component_vendor || null,
        battery_cycle_ratio: componentData.battery_cycle_ratio != null ? Number(componentData.battery_cycle_ratio) : null,
        latitude: componentData.latitude ?? null,
        longitude: componentData.longitude ?? null,
        pseudo_name: componentData.locationPseudoName ?? null,
        drone_classes: componentData.drone_classes ?? null,
        location_history: componentData.latitude != null && componentData.longitude != null
          ? [{ latitude: componentData.latitude, longitude: componentData.longitude, pseudo_name: componentData.locationPseudoName ?? null, changed_at: new Date().toISOString() }]
          : [],
        ...(componentData.system_detached ? { system_detached: true } : {}),
      } as Prisma.InputJsonValue,
    },
  });

  if (
    componentData.insurance_name || componentData.insurance_company || componentData.insurance_expiry_date ||
    (componentData.alert_recipients && componentData.alert_recipients.length > 0) || componentData.alert_days_before != null
  ) {
    await prisma.component_insurance.create({
      data: {
        fk_component_id: data.component_id,
        insurance_name: componentData.insurance_name || null,
        insurance_company: componentData.insurance_company || null,
        expiry_date: componentData.insurance_expiry_date ? new Date(componentData.insurance_expiry_date) : null,
        alert_recipients: componentData.alert_recipients && componentData.alert_recipients.length > 0
          ? (componentData.alert_recipients as Prisma.InputJsonValue)
          : Prisma.JsonNull,
        alert_days_before: componentData.alert_days_before ?? 30,
      },
    });
  }

  return { code: 1, message: 'Component added successfully', data };
}


/** `notFound` is set when the component, or the system it is moved to, does not exist or belongs to another company. */
export async function updateComponent(componentId: number, componentData: any, ownerId: number) {
  const existing = await prisma.tool_component.findUnique({
    where: { component_id: componentId },
    select: {
      component_metadata: true,
      fk_tool_id: true,
      current_usage_hours: true,
      current_maintenance_hours: true,
      current_maintenance_flights: true,
      serial_number: true,
      drone_registration_code: true,
      maintenance_cycle: true,
      expiration_date: true,
      expiry_type: true,
      expiration_flights: true,
      expiration_flight_hours: true,
      tool: { select: { fk_owner_id: true } },
    },
  });
  if (existing?.tool?.fk_owner_id !== ownerId) {
    return { code: 0, message: 'Component not found', notFound: 'component' as const };
  }

  if (componentData.fk_tool_id && componentData.fk_tool_id !== existing.fk_tool_id) {
    const targetTool = await prisma.tool.findFirst({
      where: { tool_id: componentData.fk_tool_id, fk_owner_id: ownerId },
      select: { tool_id: true },
    });
    if (!targetTool) return { code: 0, message: 'System not found', notFound: 'system' as const };
  }

  // Expiry check against the stored limits (before this edit) and the submitted ones (after it).
  // Date, flight, flight-hour and mixed expiry are all handled by computeEffectiveComponentStatus, using the expiry type in force.
  const isExpiredWith = (limits: {
    expiration_date: string | null;
    expiry_type: string | null;
    expiration_flights: number | null;
    expiration_flight_hours: number | null;
    current_maintenance_flights: number | null;
    current_usage_hours: number | null;
  }) => isComponentExpired(limits);

  const storedLimits = {
    expiration_date: toDayString(existing?.expiration_date ? new Date(existing.expiration_date) : null),
    expiry_type: existing?.expiry_type ?? null,
    expiration_flights: existing?.expiration_flights ?? null,
    expiration_flight_hours: existing?.expiration_flight_hours != null ? Number(existing.expiration_flight_hours) : null,
    current_maintenance_flights: existing?.current_maintenance_flights != null ? Number(existing.current_maintenance_flights) : null,
    current_usage_hours: existing?.current_usage_hours != null ? Number(existing.current_usage_hours) : null,
  };
  const submittedLimits = {
    expiration_date: componentData.expiration_date !== undefined ? (componentData.expiration_date || null) : storedLimits.expiration_date,
    expiry_type: componentData.expiry_type ?? storedLimits.expiry_type,
    expiration_flights: componentData.expiration_flights !== undefined ? componentData.expiration_flights : storedLimits.expiration_flights,
    expiration_flight_hours: componentData.expiration_flight_hours !== undefined ? componentData.expiration_flight_hours : storedLimits.expiration_flight_hours,
    current_maintenance_flights: componentData.initial_maintenance_flights ?? storedLimits.current_maintenance_flights,
    current_usage_hours: componentData.initial_usage_hours ?? storedLimits.current_usage_hours,
  };
  const wasExpired = isExpiredWith(storedLimits);
  const expiredNow = isExpiredWith(submittedLimits);

  // Before/after values for the audit log: shown status (expiry included) and the expiry limits.
  const prevExistingMeta = (existing?.component_metadata as Record<string, unknown> | null) ?? {};
  const storedStatus = (prevExistingMeta.component_status as string | undefined) || 'OPERATIONAL';
  const storedPermanent = isExpiryPermanent(prevExistingMeta);
  // An omitted flag keeps the stored one (components created before the option existed are permanent).
  const finalPermanent = componentData.expiry_permanent === undefined ? storedPermanent : componentData.expiry_permanent !== false;

  // For a renewable-expiry component that is expired, the edit form shows the derived Not Operational status.
  // Sending that back unchanged is not a choice, so it must not overwrite the stored status (it would stay
  // Not Operational after the limits are renewed).
  let submittedStatus: string | undefined = componentData.component_status || undefined;
  if (!storedPermanent && wasExpired && submittedStatus === 'NOT_OPERATIONAL' && storedStatus !== 'NOT_OPERATIONAL') {
    submittedStatus = storedStatus;
  }

  // An omitted status/expiry type keeps the stored value instead of resetting to the default.
  const finalStatus: string = submittedStatus || storedStatus;
  const finalExpiryType: string = componentData.expiry_type || existing?.expiry_type || 'EXPIRATION_DATE';
  const statusChange = {
    from: computeEffectiveComponentStatus({ component_metadata: prevExistingMeta, ...storedLimits }),
    to: computeEffectiveComponentStatus({
      component_metadata: { component_status: finalStatus, expiry_permanent: finalPermanent },
      ...submittedLimits,
    }),
  };
  const expiryFields = ['expiration_date', 'expiry_type', 'expiration_flights', 'expiration_flight_hours'] as const;
  const expiryChange = expiryFields.some((f) => (storedLimits[f] ?? null) !== (submittedLimits[f] ?? null))
    ? {
        from: Object.fromEntries(expiryFields.map((f) => [f, storedLimits[f] ?? null])),
        to: Object.fromEntries(expiryFields.map((f) => [f, submittedLimits[f] ?? null])),
      }
    : null;
  let systemStatusChange: { toolId: number; from: string; to: string } | null = null;

  // Once expired, the expiry mode is fixed: flipping it would turn a permanent decommission into a renewable
  // one (or the reverse) behind the user's back.
  if (wasExpired && finalPermanent !== storedPermanent) {
    return {
      code: 0,
      message: `This component has expired: ${describeExpiryReason(storedLimits)}. The permanent-expiry setting cannot be changed while it is expired.`,
      errorKey: 'expiryModeLocked',
      errorParams: { reasons: expiryReasonParts(storedLimits) },
    };
  }

  if (finalPermanent) {
    // Expiry is permanent: an expired component cannot be renewed by raising its limits, nor set to any status but Decommissioned.
    if (wasExpired && !expiredNow) {
      return {
        code: 0,
        message: `This component has expired: ${describeExpiryReason(storedLimits)}. Expiry is permanent and cannot be reversed by changing its limits. Remove it from the system or move it to the warehouse.`,
        errorKey: 'expiredPermanentNoRenew',
        errorParams: { reasons: expiryReasonParts(storedLimits) },
      };
    }
    if (expiredNow && componentData.component_status && componentData.component_status !== 'DECOMMISSIONED') {
      return {
        code: 0,
        message: `This component has expired: ${describeExpiryReason(submittedLimits)}. Expiry is permanent, so it cannot be set to ${componentData.component_status}. Remove it from the system or move it to the warehouse.`,
        errorKey: 'expiredPermanentStatus',
        errorParams: { reasons: expiryReasonParts(submittedLimits), status: componentData.component_status },
      };
    }
  } else if (wasExpired && (expiryChange || !expiredNow)) {
    // Renewable expiry: once expired, the expiry is renewed by creating a maintenance ticket and closing it. It cannot be
    // edited directly (neither the limits nor the counters that could clear it).
    return {
      code: 0,
      message: `This component has expired: ${describeExpiryReason(storedLimits)}. Its expiry cannot be edited directly. Create a maintenance ticket for it and close the ticket: the expiry is renewed when the ticket is closed.`,
      errorKey: 'expiredRenewViaTicket',
      errorParams: { reasons: expiryReasonParts(storedLimits) },
    };
  } else if (wasExpired && expiredNow && componentData.component_status === 'OPERATIONAL') {
    return {
      code: 0,
      message: `This component is Not Operational: ${describeExpiryReason(submittedLimits)}. Create a maintenance ticket for it and close it to renew its expiry, or set it to Decommissioned.`,
      errorKey: 'expiredRenewNoOperational',
      errorParams: { reasons: expiryReasonParts(submittedLimits) },
    };
  }

  // Once a component is linked to d-flight (drone_registration_code set), its serial
  // number is the key the d-flight fleet sync matches on — never let it drift, even if
  // the client bypasses the disabled UI field.
  const lockedToDFlight = !!existing?.drone_registration_code;

  const normalizedSerial = lockedToDFlight || componentData.component_sn === undefined
    ? (existing.serial_number ?? '')
    : typeof componentData.component_sn === 'string'
      ? componentData.component_sn.trim()
      : '';

  if (normalizedSerial) {
    const duplicate = await prisma.tool_component.findFirst({
      where: {
        serial_number: { equals: normalizedSerial, mode: 'insensitive' },
        component_id: { not: componentId },
        tool: { fk_owner_id: ownerId },
      },
      select: { component_id: true },
    });

    if (duplicate) {
      return { code: 0, message: `Component serial number "${normalizedSerial}" already exists.` };
    }
  }

  if (componentData.fk_tool_id) {
    await refreshMaintenanceDaysForTool(componentData.fk_tool_id);
  }

  const existingMeta = (existing?.component_metadata as Record<string, unknown>) || {};
  const { system_detached: _ignored, ...existingMetaWithoutDetached } = existingMeta;
  const baseMeta = componentData.system_detached ? existingMeta : existingMetaWithoutDetached;

  // Only apply initial_* fields if they are explicitly different from current values
  // This prevents accidental counter resets when moving components between systems
  const shouldResetUsageHours = componentData.initial_usage_hours != null && 
    (existing?.current_usage_hours == null || Number(componentData.initial_usage_hours) !== Number(existing.current_usage_hours));
  const shouldResetMaintenanceHours = componentData.initial_maintenance_hours != null && 
    (existing?.current_maintenance_hours == null || Number(componentData.initial_maintenance_hours) !== Number(existing.current_maintenance_hours));
  const shouldResetMaintenanceFlights = componentData.initial_maintenance_flights != null && 
    (existing?.current_maintenance_flights == null || Number(componentData.initial_maintenance_flights) !== Number(existing.current_maintenance_flights));

  const prevLat = existingMeta?.latitude ?? null;
  const prevLon = existingMeta?.longitude ?? null;
  const prevPseudoName = (existingMeta?.pseudo_name as string | null) ?? null;
  const newLat = componentData.latitude ?? null;
  const newLon = componentData.longitude ?? null;
  const newPseudoName = componentData.locationPseudoName ?? null;
  const coordsChanged =
    newLat != null &&
    newLon != null &&
    (String(prevLat) !== String(newLat) || String(prevLon) !== String(newLon));
  const nameChanged =
    componentData.locationPseudoName !== undefined && (prevPseudoName ?? null) !== newPseudoName;
  const locationChanged = coordsChanged || nameChanged;

  const oldPosition = {
    latitude: prevLat,
    longitude: prevLon,
  };

  const existingHistory: any[] = Array.isArray(baseMeta.location_history) ? baseMeta.location_history : [];
  const updatedHistory = locationChanged
    ? [...existingHistory, {
        latitude: newLat ?? prevLat,
        longitude: newLon ?? prevLon,
        pseudo_name: newPseudoName,
        previous_pseudo_name: prevPseudoName,
        changed_at: new Date().toISOString(),
      }]
    : existingHistory;

  // The assigned model defines the maintenance cycle + limits. Copy them onto the component when
  // the model changes (or the component has no cycle yet), unless the caller sent explicit values.
  const newModelId = componentData.fk_tool_model_id ? Number(componentData.fk_tool_model_id) : null;
  const modelChanged = newModelId != null && newModelId !== Number(existingMeta.fk_tool_model_id ?? 0);
  let inheritedCycle: ModelCycle | null = null;
  if (newModelId != null && (modelChanged || existing?.maintenance_cycle == null)) {
    const model = await prisma.tool_model.findUnique({
      where: { model_id: newModelId },
      select: { specifications: true },
    });
    const mc = parseModelCycle(model?.specifications as Record<string, any> | null);
    if (modelChanged || mc.cycle) inheritedCycle = mc;
  }
  const cycleField = <T,>(explicit: T | undefined, inherited: T | undefined) =>
    explicit !== undefined ? explicit : inherited;

  // A field missing from the request keeps its stored value; an explicit null (or empty value) clears it. The relations
  // screen only sends the parent, so defaulting missing fields to null would wipe the rest of the component.
  const column = <T,>(field: string, value: T): T | undefined => (componentData[field] === undefined ? undefined : value);
  const meta = (field: string, value: unknown, metaKey: string = field) =>
    componentData[field] === undefined ? (baseMeta[metaKey] ?? null) : value;

  const data = await prisma.tool_component.update({
    where: { component_id: componentId },
    data: {
      fk_tool_id: componentData.fk_tool_id,
      component_type: componentData.component_type,
      component_name: column('component_name', componentData.component_name || componentData.component_code || componentData.component_type),
      component_code: column('component_code', componentData.component_code || null),
      component_description: column('component_desc', componentData.component_desc || null),
      serial_number: normalizedSerial || null,
      installation_date: column('component_activation_date', componentData.component_activation_date ? new Date(componentData.component_activation_date) : null),
      dcc_drone_id: column('dcc_drone_id', componentData.dcc_drone_id ?? null),
      drone_registration_code: column('drone_registration_code', componentData.drone_registration_code || null),
      uas_serial_number: column('uas_serial_number', componentData.uas_serial_number || null),
      gcs_serial_number: column('gcs_serial_number', componentData.gcs_serial_number || null),
      // ENAC Authorizations / STS Declarations — manual entry until d-flight exposes an endpoint.
      certifications: column('certifications', componentData.certifications?.enac_authorizations || componentData.certifications?.sts_declarations
        ? (componentData.certifications as Prisma.InputJsonValue)
        : Prisma.JsonNull),
      expiration_date: column('expiration_date', componentData.expiration_date ? new Date(componentData.expiration_date) : null),
      expiry_type: finalExpiryType,
      expiration_flights: column('expiration_flights', componentData.expiration_flights ?? null),
      expiration_flight_hours: column('expiration_flight_hours', componentData.expiration_flight_hours ?? null),
      ...(cycleField(componentData.maintenance_cycle, inheritedCycle?.cycle) !== undefined && { maintenance_cycle: cycleField(componentData.maintenance_cycle, inheritedCycle?.cycle) || null }),
      ...(cycleField(componentData.maintenance_cycle_hour, inheritedCycle?.hour) !== undefined && { maintenance_cycle_hour: cycleField(componentData.maintenance_cycle_hour, inheritedCycle?.hour) ?? null }),
      ...(cycleField(componentData.maintenance_cycle_day, inheritedCycle?.day) !== undefined && { maintenance_cycle_day: cycleField(componentData.maintenance_cycle_day, inheritedCycle?.day) ?? null }),
      ...(cycleField(componentData.maintenance_cycle_flight, inheritedCycle?.flight) !== undefined && { maintenance_cycle_flight: cycleField(componentData.maintenance_cycle_flight, inheritedCycle?.flight) ?? null }),
      ...(shouldResetUsageHours && { current_usage_hours: componentData.initial_usage_hours }),
      ...(shouldResetMaintenanceHours && { current_maintenance_hours: componentData.initial_maintenance_hours }),
      ...(shouldResetMaintenanceFlights && { current_maintenance_flights: componentData.initial_maintenance_flights }),
      component_metadata: {
        ...baseMeta,
        cc_platform: meta('cc_platform', componentData.cc_platform || null),
        gcs_type: meta('gcs_type', componentData.gcs_type || null),
        component_status: finalStatus,
        expiry_permanent: finalPermanent,
        component_category: componentData.component_category || baseMeta.component_category || 'STANDARD',
        fk_tool_model_id: meta('fk_tool_model_id', componentData.fk_tool_model_id || null),
        fk_parent_component_id: meta('fk_parent_component_id', componentData.fk_parent_component_id ?? null),
        component_purchase_date: meta('component_purchase_date', componentData.component_purchase_date || null),
        component_guarantee_day: meta('component_guarantee_day', componentData.component_guarantee_day || null),
        component_vendor: meta('component_vendor', componentData.component_vendor || null),
        battery_cycle_ratio: meta('battery_cycle_ratio', componentData.battery_cycle_ratio != null ? Number(componentData.battery_cycle_ratio) : null),
        latitude: meta('latitude', newLat),
        longitude: meta('longitude', newLon),
        pseudo_name: meta('locationPseudoName', newPseudoName, 'pseudo_name'),
        drone_classes: componentData.drone_classes ?? baseMeta.drone_classes ?? null,
        location_history: updatedHistory,
        ...(componentData.system_detached ? { system_detached: true } : {}),
      } as Prisma.InputJsonValue,
    },
  });

  // A component leaving Maintenance for Decommissioned no longer holds the system in maintenance:
  // with no open ticket (or other blocker) the system returns to Operational.
  const toolIdAfter = data.fk_tool_id;
  if (
    existingMeta.component_status === 'MAINTENANCE' &&
    componentData.component_status === 'DECOMMISSIONED' &&
    toolIdAfter != null
  ) {
    const tool = await prisma.tool.findUnique({ where: { tool_id: toolIdAfter }, select: { tool_metadata: true } });
    const toolMeta = (tool?.tool_metadata as Record<string, unknown> | null) ?? {};
    if (toolMeta.status === 'MAINTENANCE' && !(await findOperationalBlocker(toolIdAfter))) {
      await prisma.tool.update({
        where: { tool_id: toolIdAfter },
        data: { tool_metadata: { ...toolMeta, status: 'OPERATIONAL' } as Prisma.InputJsonValue },
      });
      systemStatusChange = { toolId: toolIdAfter, from: 'MAINTENANCE', to: 'OPERATIONAL' };
    }
  }

  if (
    componentData.insurance_name !== undefined || componentData.insurance_company !== undefined ||
    componentData.insurance_expiry_date !== undefined || componentData.alert_recipients !== undefined ||
    componentData.alert_days_before !== undefined
  ) {
    const insuranceExpiryDate = componentData.insurance_expiry_date ? new Date(componentData.insurance_expiry_date) : null;
    const alertRecipients = componentData.alert_recipients && componentData.alert_recipients.length > 0
      ? (componentData.alert_recipients as Prisma.InputJsonValue)
      : Prisma.JsonNull;
    await prisma.component_insurance.upsert({
      where: { fk_component_id: componentId },
      create: {
        fk_component_id: componentId,
        insurance_name: componentData.insurance_name || null,
        insurance_company: componentData.insurance_company || null,
        expiry_date: insuranceExpiryDate,
        alert_recipients: alertRecipients,
        alert_days_before: componentData.alert_days_before ?? 30,
      },
      update: {
        insurance_name: componentData.insurance_name || null,
        insurance_company: componentData.insurance_company || null,
        expiry_date: insuranceExpiryDate,
        alert_recipients: alertRecipients,
        alert_days_before: componentData.alert_days_before ?? 30,
        updated_at: new Date(),
      },
    });
  }

  return { code: 1, message: 'Component updated successfully', data, oldPosition, statusChange, expiryChange, systemStatusChange };
}


export async function syncDroneRegistrationCodes(
  ownerId: number,
  drones: { serial_number: string; drone_registration_code: string }[],
): Promise<{ updated: number; not_found: string[] }> {
  const tools = await prisma.tool.findMany({
    where: { fk_owner_id: ownerId },
    select: { tool_id: true },
  });

  const toolIds = tools.map((t) => t.tool_id);
  if (toolIds.length === 0) {
    return { updated: 0, not_found: drones.map((d) => d.serial_number) };
  }

  const components = await prisma.tool_component.findMany({
    where: {
      fk_tool_id: { in: toolIds },
      serial_number: { not: null },
    },
    select: { component_id: true, serial_number: true },
  });

  const snToId = new Map<string, number>();
  for (const c of components) {
    if (c.serial_number) snToId.set(c.serial_number.toLowerCase(), c.component_id);
  }

  const now = new Date();
  const not_found: string[] = [];
  let updated = 0;

  for (const drone of drones) {
    const componentId = snToId.get(drone.serial_number.toLowerCase());
    if (!componentId) {
      not_found.push(drone.serial_number);
      continue;
    }
    try {
      await prisma.tool_component.update({
        where: { component_id: componentId },
        data: { drone_registration_code: drone.drone_registration_code, drc_synced_at: now },
      });
      updated++;
    } catch { }
  }

  return { updated, not_found };
}


export async function getMaintenanceDashboard(
  ownerId: number,
  clientId?: number,
  thresholdAlert: number = 80
) {
  // await refreshMaintenanceDaysForOwner(ownerId);

  const tools = await prisma.tool.findMany({
    where: { fk_owner_id: ownerId },
    select: {
      tool_id: true,
      tool_code: true,
      tool_name: true,
      tool_metadata: true,
      tool_component: {
        select: {
          component_id: true,
          component_name: true,
          component_type: true,
          current_usage_hours: true,
          expected_lifespan_hours: true,
        },
      },
    },
  });

  let filtered = tools;
  if (clientId && clientId !== 0) {
    filtered = filtered.filter((t) => (t.tool_metadata as any)?.clientId === clientId);
  }

  const maintenanceNeeded = filtered.filter((tool) => {
    const components = tool.tool_component;
    return components.some((comp) => {
      if (!comp.expected_lifespan_hours || comp.expected_lifespan_hours === 0) return false;
      return (Number(comp.current_usage_hours) / comp.expected_lifespan_hours) * 100 >= thresholdAlert;
    });
  });

  return { code: 1, message: 'Success', dataRows: maintenanceNeeded.length, data: maintenanceNeeded };
}

export interface ComponentFlightLog {
  log_id: number;
  mission_id: number;
  mission_code: string | null;
  log_source: string;
  original_filename: string;
  flytbase_flight_id: string | null;
  uploaded_at: string;
  flight_duration: number | null;
  distance_flown: number | null;
  actual_start: string | null;
  actual_end: string | null;
}

export async function getComponentFlightLogs(
  componentId: number,
  ownerId: number,
): Promise<{ code: number; message: string; data: ComponentFlightLog[] }> {
  const component = await prisma.tool_component.findUnique({
    where: { component_id: componentId },
    select: { component_id: true, fk_tool_id: true },
  });

  if (!component) return { code: 0, message: 'Component not found', data: [] };

  const toolId = component.fk_tool_id;
  if (!toolId) return { code: 1, message: 'Component not attached to a system', data: [] };

  const tool = await prisma.tool.findFirst({
    where: { tool_id: toolId, fk_owner_id: ownerId },
    select: { tool_id: true },
  });

  if (!tool) return { code: 0, message: 'Access denied', data: [] };

  // Get completed missions for this tool (component usage)
  const completedMissions = await prisma.pilot_mission.findMany({
    where: { 
      fk_tool_id: toolId,
      status_name: 'COMPLETED',
      actual_start: { not: null },
    },
    select: { 
      pilot_mission_id: true, 
      mission_code: true, 
      actual_start: true, 
      actual_end: true, 
      flight_duration: true, 
      distance_flown: true 
    },
    orderBy: { actual_start: 'desc' },
  });

  if (!completedMissions.length) return { code: 1, message: 'No completed missions found', data: [] };

  const missionIds = completedMissions.map((m) => BigInt(m.pilot_mission_id));
  const missionMap = new Map(completedMissions.map((m) => [m.pilot_mission_id, m]));

  // Get attached flight logs for these missions
  const logs = await prisma.mission_flight_logs.findMany({
    where: { fk_mission_id: { in: missionIds } },
    select: { log_id: true, fk_mission_id: true, log_source: true, original_filename: true, flytbase_flight_id: true, uploaded_at: true },
    orderBy: { uploaded_at: 'desc' },
  });

  const logMissionIds = new Set(logs.map((log) => Number(log.fk_mission_id)));
  const data: ComponentFlightLog[] = [];

  // First, add missions with attached logs
  logs.forEach((log) => {
    const missionId = Number(log.fk_mission_id);
    const mission = missionMap.get(missionId);
    if (mission) {
      data.push({
        log_id: Number(log.log_id),
        mission_id: missionId,
        mission_code: mission?.mission_code ?? null,
        log_source: log.log_source,
        original_filename: log.original_filename ?? '',
        flytbase_flight_id: log.flytbase_flight_id ?? null,
        uploaded_at: log.uploaded_at?.toISOString() ?? '',
        flight_duration: mission?.flight_duration ?? null,
        distance_flown: mission?.distance_flown != null ? Number(mission.distance_flown) : null,
        actual_start: mission?.actual_start?.toISOString() ?? null,
        actual_end: mission?.actual_end?.toISOString() ?? null,
      });
    }
  });

  // Then, add completed missions without attached logs (from mission log book)
  completedMissions.forEach((mission) => {
    if (!logMissionIds.has(mission.pilot_mission_id)) {
      data.push({
        log_id: 0, // No log attached
        mission_id: mission.pilot_mission_id,
        mission_code: mission.mission_code ?? null,
        log_source: 'mission_logbook', // Indicate this is from mission log book
        original_filename: `Mission #${mission.pilot_mission_id}`,
        flytbase_flight_id: null,
        uploaded_at: mission.actual_start?.toISOString() ?? '',
        flight_duration: mission.flight_duration ?? null,
        distance_flown: mission.distance_flown != null ? Number(mission.distance_flown) : null,
        actual_start: mission.actual_start?.toISOString() ?? null,
        actual_end: mission.actual_end?.toISOString() ?? null,
      });
    }
  });

  // Sort by actual_start descending
  data.sort((a, b) => {
    const dateA = a.actual_start ? new Date(a.actual_start).getTime() : 0;
    const dateB = b.actual_start ? new Date(b.actual_start).getTime() : 0;
    return dateB - dateA;
  });

  return { code: 1, message: 'Success', data };
}


// ── Operation zones (optional per-system overlay: green/red/unsurveyed zones + perimeter) ──

export async function getSystemZones(toolId: number, ownerId: number) {
  const tool = await prisma.tool.findFirst({
    where: { tool_id: toolId, fk_owner_id: ownerId },
    select: { tool_code: true, tool_metadata: true },
  });
  if (!tool) return { code: 0, message: 'System not found' };
  const meta = tool.tool_metadata as Record<string, any> | null;
  return {
    code: 1,
    toolCode: tool.tool_code,
    latitude: meta?.latitude ?? null,
    longitude: meta?.longitude ?? null,
    operationZones: readOperationZones(meta),
  };
}

export async function saveSystemZones(toolId: number, ownerId: number, zones: OperationZones) {
  const tool = await prisma.tool.findFirst({
    where: { tool_id: toolId, fk_owner_id: ownerId },
    select: { tool_code: true, tool_metadata: true },
  });
  if (!tool) return { code: 0, message: 'System not found' };

  const meta = { ...((tool.tool_metadata as Record<string, unknown> | null) ?? {}) };
  if (zones.zones.length === 0 && !zones.perimeter) delete meta.operationZones;
  else meta.operationZones = zones;

  await prisma.tool.update({
    where: { tool_id: toolId },
    data: { tool_metadata: meta as Prisma.InputJsonValue },
  });
  return { code: 1, message: 'Operation zones saved', toolCode: tool.tool_code };
}

/** Systems assigned to a client that have zones defined (used to warn on flight requests). */
export async function listClientSystemZones(ownerId: number, clientId: number) {
  const tools = await prisma.tool.findMany({
    where: { fk_owner_id: ownerId, tool_active: 'Y' },
    select: { tool_id: true, tool_code: true, tool_metadata: true },
  });
  return tools
    .filter((t) => {
      const m = t.tool_metadata as Record<string, any> | null;
      return m?.deleted !== true && m?.is_warehouse !== true && Number(m?.clientId) === clientId && m?.operationZones;
    })
    .map((t) => {
      const m = t.tool_metadata as Record<string, any> | null;
      const lat = Number(m?.latitude);
      const lng = Number(m?.longitude);
      return {
        toolId: t.tool_id,
        toolCode: t.tool_code,
        latitude: m?.latitude != null && Number.isFinite(lat) ? lat : null,
        longitude: m?.longitude != null && Number.isFinite(lng) ? lng : null,
        operationZones: readOperationZones(t.tool_metadata),
      };
    })
    .filter((t) => t.operationZones.zones.length > 0 || t.operationZones.perimeter);
}
