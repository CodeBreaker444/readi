import { RuleError } from '@/lib/rule-error';
import { deleteMissionPlanningLogbook } from "@/backend/services/planning/planning-dashboard";
import { requireFeatureAccess, requirePermission } from "@/lib/auth/api-auth";
import { internalError, zodError, ruleError } from "@/lib/api-error";
import { E } from "@/lib/error-codes";
import { NextResponse } from "next/server";
import { z } from "zod";

const schema = z.object({
  mission_planning_id: z.number().int(),
});

export async function POST(request: Request) {
  try {
     const { session, error } = await requirePermission('view_planning');
        if (error) return error;

        const { error: featureError } = await requireFeatureAccess('logbook_planned_mission', 'delete');
        if (featureError) return featureError;

    const body = await request.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return zodError(E.VL001, parsed.error);
    }

    await deleteMissionPlanningLogbook(session!.user.ownerId,parsed.data.mission_planning_id);

    return NextResponse.json({ code: 1, message: "Deleted" });
  } catch (err) {
    if (err instanceof RuleError) return ruleError(err);
    return internalError(E.SV001, err);
  }
}