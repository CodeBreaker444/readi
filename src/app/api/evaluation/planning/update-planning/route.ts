import { RuleError } from '@/lib/rule-error';

import { updatePlanning } from "@/backend/services/planning/planning-dashboard";
import { requireFeatureAccess, requirePermission } from "@/lib/auth/api-auth";
import { internalError, zodError, ruleError } from "@/lib/api-error";
import { E } from "@/lib/error-codes";
import { NextResponse } from "next/server";
import { z } from "zod";

const schema = z.object({
    planning_id: z.number().int(),
    fk_evaluation_id: z.number().int(),
    fk_client_id: z.number().int().optional(),
    planning_status: z.string().max(50),
    planning_result: z.string().max(50).optional(),
    planning_request_date: z.string().default(""),
    planning_desc: z.string().default(""),
    planning_type: z.string().max(50).default(""),
    planning_year: z.union([z.string(), z.number()]).optional(),
    planning_active: z.string().optional(),
});

export async function POST(request: Request) {
    try {
        const { session, error } = await requirePermission('view_planning');
        if (error) return error;

        const { error: featureError } = await requireFeatureAccess('planning_evaluation', 'edit');
        if (featureError) return featureError;

        const body = await request.json();
        
        const parsed = schema.safeParse(body);
        if (!parsed.success) {
            return zodError(E.VL001, parsed.error);
        }

        await updatePlanning(parsed.data,session!.user.ownerId);

        return NextResponse.json({ code: 1, message: "Updated" });
    } catch (err) {
      if (err instanceof RuleError) return ruleError(err);
        return internalError(E.SV001, err);
    }
}