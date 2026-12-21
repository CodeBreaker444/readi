import { RuleError } from '@/lib/rule-error';

import { addPlanningWithAssignment, deletePlanning, getPlanningData, getPlanningList, updatePlanning } from "@/backend/services/planning/planning-dashboard";
import { internalError, zodError, ruleError } from "@/lib/api-error";
import { requireFeatureAccess, requirePermission } from "@/lib/auth/api-auth";
import { E } from "@/lib/error-codes";
import { NextRequest, NextResponse } from "next/server";
import z from "zod";

export async function GET(req: NextRequest) {
    try {
        const { session, error } = await requirePermission('view_planning');
        if (error) return error;
        
        const { searchParams } = new URL(req.url);
        const planningId = searchParams.get("planning_id");


        if (planningId) {
            const data = await getPlanningData(session!.user.ownerId, Number(planningId));
            return NextResponse.json({ code: 1, message: "success", data, dataRows: 1 });
        }

        const result = await getPlanningList(session!.user.ownerId);
        return NextResponse.json({ code: 1, message: "success", ...result });
    } catch (err) {
      if (err instanceof RuleError) return ruleError(err);
        return internalError(E.SV001, err);
    }
}


const addEvaluationPlanningSchema = z.object({
  fk_evaluation_id: z.number().int().positive("Evaluation ID is required"),
  fk_client_id: z.number().int().positive("Client ID is required"),
  fk_luc_procedure_id: z.number().int().positive("Procedure is required"),
  assigned_to_user_id: z
    .number()
    .int()
    .positive("Pilot in Command is required"),
  planning_desc: z
    .string()
    .min(1, "Description is required")
    .max(500, "Description too long"),
  planning_status: z
    .enum([
      "NEW",
      "PROCESSING",
      "REQ_FEEDBACK",
      "POSITIVE_RESULT",
      "NEGATIVE_RESULT",
    ])
    .default("NEW"),
  planning_request_date: z.string().min(1, "Request date is required"),
  planning_year: z
    .union([z.number(), z.string()])
    .refine((val) => {
      const year = typeof val === 'string' ? parseInt(val, 10) : val;
      return year >= 2020 && year <= 2035;
    }, "Year must be between 2020 and 2035"),
  planning_type: z.string().max(50).optional().default(""),
  planning_folder: z.string().max(255).optional().default(""),
  planning_result: z.string().max(50).optional().default("PROGRESS"),
});


export async function POST(req: NextRequest) {
  try {
    const { session, error } = await requirePermission('view_planning');
    if (error) return error;

    const { error: featureError } = await requireFeatureAccess('planning_evaluation', 'edit');
    if (featureError) return featureError;

    const body = await req.json();
    const parsed = addEvaluationPlanningSchema.safeParse(body);

    if (!parsed.success) {
      return zodError(E.VL001, parsed.error);
    }

    const data = await addPlanningWithAssignment(
      {
        ...parsed.data,
        assigned_by_user_id: session!.user.userId,
        assigned_to_user_id: parsed.data.assigned_to_user_id,
      },
      session!.user.userId,
      session!.user.ownerId,
      session!.user.fullname,
      session!.user.email,
      session!.user.role
    );

    return NextResponse.json({
      code: 1,
      message: "Planning created successfully",
      data,
    });
  } catch (err) {
    if (err instanceof RuleError) return ruleError(err);
    return internalError(E.SV001, err);
  }
}

const updatePlanningSchema = z.object({
  planning_id: z.number().int().positive("Planning ID is required"),
  fk_evaluation_id: z.number().int().positive().optional(),
  fk_client_id: z.number().int().positive().optional(),
  fk_luc_procedure_id: z.number().int().positive().optional(),
  planning_desc: z.string().min(1).max(500).optional(),
  planning_status: z.enum(["NEW", "PROCESSING", "REQ_FEEDBACK", "POSITIVE_RESULT", "NEGATIVE_RESULT"]).optional(),
  planning_request_date: z.string().min(1).optional(),
  planning_year: z.union([z.number(), z.string()]).optional(),
  planning_type: z.string().max(50).optional(),
  planning_folder: z.string().max(255).optional(),
  planning_result: z.string().max(50).optional(),
  planning_active: z.string().optional(),
});

export async function PUT(req: NextRequest) {
    try {
        const { session, error } = await requirePermission('view_planning');
        if (error) return error;

        const { error: featureError } = await requireFeatureAccess('planning_evaluation', 'edit');
        if (featureError) return featureError;

        const body = await req.json();
        const parsed = updatePlanningSchema.safeParse(body);
        if (!parsed.success) return zodError(E.VL001, parsed.error);

        const data = await updatePlanning(
          parsed.data,
          session!.user.ownerId,
          session!.user.userId,
          session!.user.fullname,
          session!.user.email,
          session!.user.role
        );
        return NextResponse.json({ code: 1, message: "Planning updated", data });
    } catch (err) {
      if (err instanceof RuleError) return ruleError(err);
        return internalError(E.SV001, err);
    }
}

const deletePlanningSchema = z.object({
  planning_id: z.number().int().positive(),
});

export async function DELETE(req: NextRequest) {
    try {
        const { session, error } = await requirePermission('view_planning');
        if (error) return error;

        const { error: featureError } = await requireFeatureAccess('planning_evaluation', 'delete');
        if (featureError) return featureError;

        const body = await req.json();
        const parsed = deletePlanningSchema.safeParse(body);
        if (!parsed.success) return zodError(E.VL001, parsed.error);

        await deletePlanning(session!.user.ownerId, parsed.data.planning_id);
        return NextResponse.json({ code: 1, message: "Planning deleted" });
    } catch (err) {
      if (err instanceof RuleError) return ruleError(err);
        return internalError(E.SV001, err);
    }
}