import { SpiKpiError, toggleSpiKpiDefinition } from '@/backend/services/safetyManagement/spi-kpi-service';
import { requireFeatureAccess, requirePermission } from '@/lib/auth/api-auth';
import { apiError, internalError, zodError } from '@/lib/api-error';
import { E } from '@/lib/error-codes';
import { NextRequest, NextResponse } from 'next/server';
import z from 'zod';

const spiKpiToggleSchema = z.object({
  id: z.coerce.number().int().positive(),
  is_active: z.coerce.number().int().min(0).max(1),
})

export async function POST(req: NextRequest) {
  try {
    const { session, error } = await requirePermission('view_safety_mgmt');
    if (error) return error;

    const { error: featureError } = await requireFeatureAccess('safety_spi_kpi_definitions', 'edit');
    if (featureError) return featureError;

    const body = await req.json()

    const parsed = spiKpiToggleSchema.safeParse(body)
    if (!parsed.success) {
      return zodError(E.VL001, parsed.error);
    }

    const data = await toggleSpiKpiDefinition(parsed.data, session!.user.ownerId)
    return NextResponse.json({ code: 1, data })
  } catch (err) {
    if (err instanceof SpiKpiError) {
      return err.kind === 'NOT_FOUND' ? apiError(E.NF021, 404) : apiError(E.BL001, 409);
    }
    return internalError(E.SV001, err);
  }
}