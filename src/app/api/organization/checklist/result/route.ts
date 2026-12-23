import { saveChecklistResult } from '@/backend/services/organization/checklist-service';
import { requireAnyFeatureAccess } from '@/lib/auth/api-auth';
import { internalError, zodError } from '@/lib/api-error';
import { E } from '@/lib/error-codes';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

const postSchema = z.object({
  checklist_code: z.string().max(50).min(1),
  checklist_data: z.record(z.string(), z.unknown()),
  evaluation_id: z.coerce.number().int().positive(),
  task_id: z.coerce.number().int().positive(),
});

export async function POST(req: NextRequest) {
  try {
    // Saves an evaluation task's checklist result, so it follows the evaluation
    // matrix permission (PIC etc.) as well as checklist configuration access.
    const { session, error } = await requireAnyFeatureAccess(['planning_evaluation', 'org_checklist'], 'edit');
    if (error) return error;

    const body = await req.json();
    const parsed = postSchema.safeParse(body);

    if (!parsed.success) {
      return zodError(E.VL001, parsed.error);
    }

    const { checklist_data, evaluation_id, task_id } = parsed.data;

    const { updated } = await saveChecklistResult(session!.user.ownerId, evaluation_id, task_id, checklist_data);
    if (!updated) {
      return NextResponse.json({ code: 0, message: 'Checklist task not found' }, { status: 404 });
    }

    return NextResponse.json({ code: 1, message: 'Checklist result saved' });
  } catch (err) {
    return internalError(E.SV001, err);
  }
}