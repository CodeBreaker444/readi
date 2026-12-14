
import { createSpiKpiDefinition, SpiKpiError, updateSpiKpiDefinition } from '@/backend/services/safetyManagement/spi-kpi-service'
import { AREAS, FREQUENCIES, TARGET_DIRECTIONS, TYPES } from '@/config/types/safetyMng'
import { requireFeatureAccess, requirePermission } from '@/lib/auth/api-auth'
import { apiError, internalError, zodError } from '@/lib/api-error'
import { E } from '@/lib/error-codes'
import { NextRequest, NextResponse } from 'next/server'
import z from 'zod'

const spiKpiCreateSchema = z.object({
  indicator_code: z
    .string()
    .min(3, 'Code must be at least 3 characters')
    .max(50, 'Code must be at most 50 characters')
    .regex(/^[A-Z0-9_]+$/, 'Only uppercase letters, numbers, and underscores'),
  indicator_type: z.enum(TYPES),
  indicator_area: z.enum(AREAS),
  indicator_name: z.string().min(2, 'Name is required').max(255),
  indicator_desc: z.string().max(1000).optional().nullable(),
  target_value: z.coerce.number().min(0, 'Target must be positive'),
  target_direction: z.enum(TARGET_DIRECTIONS).default('HIGHER_IS_BETTER'),
  unit: z.string().min(1, 'Unit is required').max(20),
  frequency: z.enum(FREQUENCIES).default('MONTHLY'),
  is_active: z.coerce.number().int().min(0).max(1).default(1),
})

const spiKpiUpdateSchema = spiKpiCreateSchema
  .omit({ indicator_code: true, indicator_type: true, indicator_area: true })
  .extend({
    id: z.coerce.number().int().positive(),
    // No defaults on update: omitted fields must stay untouched, not be reset.
    indicator_desc: z.string().max(1000).optional().nullable(),
    target_direction: z.enum(TARGET_DIRECTIONS).optional(),
    frequency: z.enum(FREQUENCIES).optional(),
    is_active: z.coerce.number().int().min(0).max(1).optional(),
  })


export async function POST(req: NextRequest) {
  try {
    const { session, error } = await requirePermission('view_safety_mgmt');
    if (error) return error;
    const body = await req.json()
    const isUpdate = body.id && Number(body.id) > 0

    const { error: featureError } = await requireFeatureAccess('safety_spi_kpi_definitions', isUpdate ? 'edit' : 'create')
    if (featureError) return featureError

    if (isUpdate) {
      const parsed = spiKpiUpdateSchema.safeParse(body)
      if (!parsed.success) {
        return zodError(E.VL001, parsed.error)
      }
      const data = await updateSpiKpiDefinition(parsed.data, session!.user.ownerId)
      return NextResponse.json({ code: 1, data })
    } else {
      const parsed = spiKpiCreateSchema.safeParse(body)
      if (!parsed.success) {
        return zodError(E.VL001, parsed.error)
      }
      const data = await createSpiKpiDefinition(parsed.data, session!.user.ownerId)
      return NextResponse.json({ code: 1, data }, { status: 201 })
    }
  } catch (err) {
    if (err instanceof SpiKpiError) {
      return err.kind === 'NOT_FOUND' ? apiError(E.NF021, 404) : apiError(E.BL001, 409)
    }
    return internalError(E.SV001, err)
  }
}