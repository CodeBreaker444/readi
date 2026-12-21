import { RuleError } from '@/lib/rule-error';
import { movePlanningToTesting } from "@/backend/services/planning/planning-dashboard";
import { requirePermission } from "@/lib/auth/api-auth";
import { internalError, zodError, ruleError } from "@/lib/api-error";
import { E } from "@/lib/error-codes";
import { NextResponse } from "next/server";
import { z } from "zod";

const schema = z.object({
    planning_id: z.number().int(),
});

export async function POST(request: Request) {
    try {
        const { session, error } = await requirePermission('view_planning');
        if (error) return error;
        const body = await request.json();
        const parsed = schema.safeParse(body);
        if (!parsed.success) {
            return zodError(E.VL001, parsed.error);
        }

        await movePlanningToTesting(session!.user.ownerId, parsed.data.planning_id);

        return NextResponse.json({ code: 1, message: "Moved to testing" });
    } catch (err) {
      if (err instanceof RuleError) return ruleError(err);
        return internalError(E.SV001, err);
    }
}