import { getOperationCalendarEvents } from '@/backend/services/operation/operation-calendar-service'
import { requirePermission } from '@/lib/auth/api-auth'
import { internalError, zodError } from '@/lib/api-error'
import { E } from '@/lib/error-codes'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'

/** The dates on screen. Leave both out to get every scheduled mission. */
const rangeSchema = z
  .object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() })
  .refine((r) => !r.from === !r.to, { message: 'from and to must be given together', path: ['to'] })
  .refine((r) => !r.from || !r.to || r.from < r.to, { message: 'to must be after from', path: ['to'] })

export async function GET(req: NextRequest) {
  try {
    const { session, error } = await requirePermission('view_operations')
    if (error) return error

    const parsed = rangeSchema.safeParse(Object.fromEntries(req.nextUrl.searchParams))
    if (!parsed.success) return zodError(E.VL004, parsed.error)
    const { from, to } = parsed.data

    const { calendarEvents } = await getOperationCalendarEvents(
      session!.user.ownerId,
      from && to ? { from, to } : undefined,
    )
    return NextResponse.json({ success: true, data: calendarEvents })
  } catch (err) {
    console.error('[GET /api/operation/calendar]', err)
    return internalError(E.SV001, err)
  }
}
