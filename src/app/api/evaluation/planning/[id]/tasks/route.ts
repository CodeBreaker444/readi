import { RuleError } from '@/lib/rule-error';
import { getPlanningTasks, updatePlanningTask } from '@/backend/services/planning/planning-dashboard';
import { requireFeatureAccess, requirePermission } from '@/lib/auth/api-auth';
import {  apiError, internalError, zodError, ruleError } from '@/lib/api-error';
import { E } from '@/lib/error-codes';
import { NextRequest, NextResponse } from 'next/server';
import z from 'zod';

const planningIdParamSchema = z.object({
    id: z.coerce.number().int().positive('Invalid planning ID'),
});

const planningTaskUpdateSchema = z.object({
    task_id: z.coerce.number().int().nonnegative(),
    task_status: z.enum(['pending', 'in_progress', 'completed', 'skipped']),
    checklist_result: z.record(z.string(), z.unknown()).optional(),
});

export async function GET(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> },
) {
    try {
        const { session, error } = await requirePermission('view_planning')
        if (error) return error

        const { id } = planningIdParamSchema.parse(await params);
        const result = await getPlanningTasks(session!.user.ownerId, id);
        return NextResponse.json({ code: 1, message: 'Planning tasks fetched successfully', tasks: result.tasks, allCompleted: result.allCompleted, data: result.tasks, dataRows: result.tasks.length });
    } catch (err: any) {
      if (err instanceof RuleError) return ruleError(err);
        if (err.name === 'ZodError') {
            return NextResponse.json({ success: false, errors: err.flatten().fieldErrors }, { status: 400 });
        }
        return internalError(E.SV001, err);
    }
}

export async function PUT(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> },
) {
    try {
        const { session, error } = await requirePermission('view_planning')
        if (error) return error

        const { error: featureError } = await requireFeatureAccess('planning_evaluation', 'edit');
        if (featureError) return featureError;

        const { id } = planningIdParamSchema.parse(await params);
        const body = await req.json();
        const validated = planningTaskUpdateSchema.parse(body);
        const result = await updatePlanningTask(
            session!.user.ownerId,
            id,
            validated.task_id,
            validated.task_status,
            session!.user.userId,
            session!.user.fullname,
            session!.user.email,
            session!.user.role,
            validated.checklist_result
        );
        if (!result.success) {
            return apiError(E.BL001, 422, { message: [result.message ?? ''] });
        }
        return NextResponse.json({ code: 1, message: 'Planning task updated successfully' });
  } catch (err) {
    if (err instanceof RuleError) return ruleError(err);
    return internalError(E.SV001, err);
  }
}
