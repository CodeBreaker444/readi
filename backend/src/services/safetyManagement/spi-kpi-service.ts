import { prisma } from '@/lib/prisma';
import { SpiKpiCreateInput, SpiKpiDefinition, SpiKpiListInput, SpiKpiToggleInput, SpiKpiUpdateInput, TargetDirection } from "@/config/types/safetyMng";
import { computeIndicatorStatus } from '@/lib/spiKpi';

export class SpiKpiError extends Error {
  constructor(public readonly kind: 'NOT_FOUND' | 'DUPLICATE', message: string) {
    super(message);
    this.name = 'SpiKpiError';
  }
}

function prismaCode(err: unknown): string | undefined {
  return (err as { code?: string } | null)?.code;
}

export interface SpiKpiMeasurementInput {
  definition_id: number;
  owner_id: number;
  measurement_date: string;
  actual_value: number;
  target_value: number;
}

export async function logSpiKpiMeasurement(input: SpiKpiMeasurementInput): Promise<{ kpi_id: number; status: 'GREEN' | 'YELLOW' | 'RED' }> {
  // Scoped to the caller's company so one company cannot log against another's definition.
  const definition = await prisma.spi_kpi_definition.findFirst({
    where: { definition_id: input.definition_id, fk_owner_id: input.owner_id },
    select: { target_direction: true },
  });
  if (!definition) throw new SpiKpiError('NOT_FOUND', `KPI definition ${input.definition_id} not found`);
  const targetDirection = (definition.target_direction as TargetDirection) ?? 'HIGHER_IS_BETTER';

  const status = computeIndicatorStatus(input.actual_value, input.target_value, targetDirection);

  const row = await prisma.spi_kpi.upsert({
    where: {
      fk_definition_id_measurement_date: {
        fk_definition_id: input.definition_id,
        measurement_date: new Date(input.measurement_date),
      },
    },
    update: {
      fk_owner_id: input.owner_id,
      actual_value: input.actual_value,
      target_value: input.target_value,
      status,
    },
    create: {
      fk_definition_id: input.definition_id,
      fk_owner_id: input.owner_id,
      measurement_date: new Date(input.measurement_date),
      actual_value: input.actual_value,
      target_value: input.target_value,
      status,
    },
    select: { kpi_id: true },
  });
  return { kpi_id: row.kpi_id, status };
}

function mapRow(row: any): SpiKpiDefinition {
  return {
    id: row.definition_id as number,
    indicator_code: row.kpi_code as string,
    indicator_type: row.kpi_type as SpiKpiDefinition['indicator_type'],
    indicator_area: row.kpi_category as SpiKpiDefinition['indicator_area'],
    indicator_name: row.kpi_name as string,
    indicator_desc: row.kpi_description ?? null,
    target_value: row.target_value != null ? Number(row.target_value) : 0,
    target_direction: (row.target_direction as TargetDirection) ?? 'HIGHER_IS_BETTER',
    unit: row.measurement_unit as string,
    frequency: (row.frequency as SpiKpiDefinition['frequency']) ?? 'MONTHLY',
    is_active: row.is_active ? 1 : 0,
    created_at: row.created_at?.toISOString() ?? '',
    updated_at: row.updated_at?.toISOString() ?? '',
  };
}

export async function listSpiKpiDefinitions(filters: SpiKpiListInput, ownerId: number): Promise<SpiKpiDefinition[]> {
  const rows = await prisma.spi_kpi_definition.findMany({
    where: {
      fk_owner_id: ownerId,
      ...(filters.q && {
        OR: [
          { kpi_code: { contains: filters.q, mode: 'insensitive' } },
          { kpi_name: { contains: filters.q, mode: 'insensitive' } },
          { kpi_description: { contains: filters.q, mode: 'insensitive' } },
        ],
      }),
      ...(filters.area && { kpi_category: filters.area }),
      ...(filters.type && { kpi_type: filters.type }),
      ...((filters.active === '1' || filters.active === '0') && { is_active: filters.active === '1' }),
    },
    orderBy: [
      { created_at: { sort: 'desc', nulls: 'last' } },
      { definition_id: 'desc' },
    ],
  });

  return rows.map(mapRow);
}

export async function createSpiKpiDefinition(input: SpiKpiCreateInput, ownerId: number): Promise<SpiKpiDefinition> {
  try {
    const row = await prisma.spi_kpi_definition.create({
      data: {
        fk_owner_id: ownerId,
        kpi_code: input.indicator_code,
        kpi_type: input.indicator_type,
        kpi_category: input.indicator_area,
        kpi_name: input.indicator_name,
        kpi_description: input.indicator_desc ?? null,
        target_value: input.target_value,
        target_direction: input.target_direction ?? 'HIGHER_IS_BETTER',
        measurement_unit: input.unit,
        frequency: input.frequency,
        is_active: input.is_active === 1,
      },
    });
    return mapRow(row);
  } catch (err) {
    if (prismaCode(err) === 'P2002') throw new SpiKpiError('DUPLICATE', `Code "${input.indicator_code}" already exists`);
    throw err;
  }
}

async function assertOwnedDefinition(definitionId: number, ownerId: number): Promise<void> {
  const owned = await prisma.spi_kpi_definition.findFirst({
    where: { definition_id: definitionId, fk_owner_id: ownerId },
    select: { definition_id: true },
  });
  if (!owned) throw new SpiKpiError('NOT_FOUND', `KPI definition ${definitionId} not found`);
}

export async function updateSpiKpiDefinition(input: SpiKpiUpdateInput, ownerId: number): Promise<SpiKpiDefinition> {
  await assertOwnedDefinition(input.id, ownerId);
  try {
    const row = await prisma.spi_kpi_definition.update({
      where: { definition_id: input.id },
      data: {
        kpi_name: input.indicator_name,
        kpi_description: input.indicator_desc,
        target_value: input.target_value,
        target_direction: input.target_direction,
        measurement_unit: input.unit,
        frequency: input.frequency,
        is_active: input.is_active === undefined ? undefined : input.is_active === 1,
        updated_at: new Date(),
      },
    });
    return mapRow(row);
  } catch (err) {
    if (prismaCode(err) === 'P2025') throw new SpiKpiError('NOT_FOUND', `KPI definition ${input.id} not found`);
    throw err;
  }
}

export async function toggleSpiKpiDefinition(input: SpiKpiToggleInput, ownerId: number): Promise<SpiKpiDefinition> {
  await assertOwnedDefinition(input.id, ownerId);
  try {
    const row = await prisma.spi_kpi_definition.update({
      where: { definition_id: input.id },
      data: { is_active: input.is_active === 1, updated_at: new Date() },
    });
    return mapRow(row);
  } catch (err) {
    if (prismaCode(err) === 'P2025') throw new SpiKpiError('NOT_FOUND', `KPI definition ${input.id} not found`);
    throw err;
  }
}