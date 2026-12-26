import { sendEvaluationCommunication } from '@/backend/services/planning/evaluation-detail';
import { internalError } from '@/lib/api-error';
import { requireFeatureAccess } from '@/lib/auth/api-auth';
import { E } from '@/lib/error-codes';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

const paramsSchema = z.object({
    id: z.coerce.number().int().positive('Invalid evaluation ID'),
});

const bodySchema = z.object({
    to_user_id: z.number().int().positive('Invalid recipient'),
    message: z.string().min(1, 'Message is required'),
    subject: z.string().max(255).optional(),
});

export async function POST(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> },
) {
    try {
        const { session, error } = await requireFeatureAccess('planning_evaluation', 'create');
        if (error) return error;

        const { id: evaluationId } = paramsSchema.parse(await params);
        const body = await req.json();
        const validated = bodySchema.parse(body);

        const result = await sendEvaluationCommunication(
            session!.user.ownerId,
            evaluationId,
            {
                to_user_id: validated.to_user_id,
                from_user_id: session!.user.userId,
                message: validated.message,
                subject: validated.subject,
            },
            session!.user.fullname,
            session!.user.email,
            session!.user.role
        );

        if (!result.success) {
            return NextResponse.json({ code: 0, message: result.message }, { status: 422 });
        }

        return NextResponse.json({ code: 1, message: 'Communication sent' });
    } catch (err: any) {
        if (err.name === 'ZodError') {
            return NextResponse.json(
                { code: 0, errors: err.flatten().fieldErrors },
                { status: 400 },
            );
        }
        return internalError(E.AU002, err);   
    }
}
