"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PlanningData } from "@/config/types/evaluation-planning";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

interface EditPlanningRequestCardProps {
  isDark: boolean;
  planningData: PlanningData | null;
  clinetId: number;
  evaluationId: number;
  planningId: number;
  onUpdate: (form: Record<string, unknown>) => Promise<{ success: boolean }>;
}

interface PlanningForm {
  planning_status: string;
  planning_result: string;
  planning_active: string;
  client_name: string;
  fk_owner_id: number | string;
  fk_client_id: number;
  planning_id: number;
  fk_evaluation_id: number;
  fk_luc_procedure_id: number | string;
  planning_folder: string;
  planning_request_date: string;
  planning_year: string;
  planning_desc: string;
  planning_type: string;
}

export default function EditPlanningRequestCard({
  isDark,
  planningData,
  clinetId,
  evaluationId,
  planningId,
  onUpdate,
}: EditPlanningRequestCardProps) {
  const { t } = useTranslation();
  const [form, setForm] = useState<PlanningForm>({
    planning_status: "NEW",
    planning_result: "PROGRESS",
    planning_active: "Y",
    client_name: "",
    fk_owner_id: "",
    fk_client_id: clinetId,
    planning_id: planningId,
    fk_evaluation_id: evaluationId,
    fk_luc_procedure_id: "",
    planning_folder: "",
    planning_request_date: "",
    planning_year: "",
    planning_desc: "",
    planning_type: "",
  });

  const [submitting, setSubmitting] = useState(false);

  const [initialForm, setInitialForm] = useState<PlanningForm | null>(null);

  useEffect(() => {
    if (planningData) {
      const loaded: PlanningForm = {
        planning_status: planningData.planning_status || "NEW",
        planning_result: planningData.planning_result || "PROGRESS",
        planning_active: planningData.planning_active || "Y",
        client_name: planningData.client_name || "",
        fk_owner_id: planningData.fk_owner_id || "",
        fk_client_id: planningData.fk_client_id || clinetId,
        planning_id: planningData.planning_id || planningId,
        fk_evaluation_id: planningData.fk_evaluation_id || evaluationId,
        fk_luc_procedure_id: planningData.fk_luc_procedure_id || "",
        planning_folder: planningData.planning_folder || "",
        planning_request_date: planningData.planning_request_date || "",
        planning_year: typeof planningData.planning_year === 'number' 
          ? String(planningData.planning_year) 
          : planningData.planning_year || "",
        planning_desc: planningData.planning_desc || "",
        planning_type: planningData.planning_type || "",
      };
      setForm(loaded);
      setInitialForm(loaded);
    }
  }, [planningData, clinetId, evaluationId, planningId]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    // Skip planning_year as it has its own handler
    if (name === 'planning_year') return;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const handleSelectChange = (name: string, value: string) => {
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const handleYearChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { value } = e.target;
    setForm((prev) => ({ ...prev, planning_year: String(value) }));
  };

  // Returns the first validation message, or null when the form is valid.
  const validate = (): string | null => {
    const year = String(form.planning_year).trim();

    if (!form.planning_request_date) {
      return t("planning.editPlanning.validation.requestDateRequired");
    }
    if (!year) {
      return t("planning.editPlanning.validation.yearRequired");
    }
    if (!/^\d{4}$/.test(year) || Number(year) < 2000 || Number(year) > 2100) {
      return t("planning.editPlanning.validation.yearInvalid");
    }
    if (!form.planning_desc.trim()) {
      return t("planning.editPlanning.validation.descRequired");
    }
    if (form.planning_desc.length > 500) {
      return t("planning.editPlanning.validation.descTooLong");
    }
    if (form.planning_type.length > 255) {
      return t("planning.editPlanning.validation.typeTooLong");
    }
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const validationError = validate();
    if (validationError) {
      toast.error(validationError);
      return;
    }
    if (initialForm && JSON.stringify(initialForm) === JSON.stringify(form)) {
      toast.info(t("planning.editPlanning.noChanges"));
      return;
    }

    setSubmitting(true);
    try {
      // Ensure planning_year is included in the update payload
      const updatePayload = {
        ...form,
        planning_year: form.planning_year,
      };
      await onUpdate(updatePayload as unknown as Record<string, unknown>);
    } finally {
      setSubmitting(false);
    }
  };

  const labelColor = isDark ? "text-slate-300" : "text-slate-700";
  const inputBg = isDark ? "bg-slate-950 border-slate-800 text-slate-100 placeholder:text-slate-500 scheme-dark hover:bg-slate-950 focus-visible:border-violet-500 focus-visible:ring-violet-500/30" : "bg-white";

  return (
    <div className={`p-4 space-y-4 ${"bg-transparent"}`}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="space-y-2">
            <Label htmlFor="planning_status" className={labelColor}>{t("planning.form.status")}</Label>
            <Select
              value={form.planning_status}
              onValueChange={(val) => handleSelectChange("planning_status", val)}
            >
              <SelectTrigger id="planning_status" className={inputBg}>
                <SelectValue placeholder={t("planning.editPlanning.selectStatus")} />
              </SelectTrigger>
              <SelectContent className={isDark ? "bg-slate-950 border-slate-800 text-slate-200 [&_[data-slot=select-item]]:focus:bg-slate-800 [&_[data-slot=select-item]]:focus:text-slate-50 [&_[data-slot=select-item]]:data-[highlighted]:bg-slate-800" : ""}>
                <SelectItem value="NEW">{t("planning.status.newTask")}</SelectItem>
                <SelectItem value="PROGRESS">{t("planning.status.inProgress")}</SelectItem>
                <SelectItem value="REVIEW">{t("planning.status.feedbackRequest")}</SelectItem>
                <SelectItem value="SUSPENDED">{t("planning.status.suspended")}</SelectItem>
                <SelectItem value="DONE">{t("planning.status.done")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="planning_result" className={labelColor}>{t("planning.form.result")}</Label>
            <Select
              value={form.planning_result}
              onValueChange={(val) => handleSelectChange("planning_result", val)}
            >
              <SelectTrigger id="planning_result" className={inputBg}>
                <SelectValue placeholder={t("planning.editPlanning.selectResult")} />
              </SelectTrigger>
              <SelectContent className={isDark ? "bg-slate-950 border-slate-800 text-slate-200 [&_[data-slot=select-item]]:focus:bg-slate-800 [&_[data-slot=select-item]]:focus:text-slate-50 [&_[data-slot=select-item]]:data-[highlighted]:bg-slate-800" : ""}>
                <SelectItem value="PROGRESS">{t("planning.status.inProgress")}</SelectItem>
                <SelectItem value="RESULT_POSITIVE">{t("planning.status.completedPositive")}</SelectItem>
                <SelectItem value="RESULT_NEGATIVE">{t("planning.status.completedRefused")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="planning_active" className={labelColor}>{t("planning.form.active")}</Label>
            <Select
              value={form.planning_active}
              onValueChange={(val) => handleSelectChange("planning_active", val)}
            >
              <SelectTrigger id="planning_active" className={inputBg}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent className={isDark ? "bg-slate-950 border-slate-800 text-slate-200 [&_[data-slot=select-item]]:focus:bg-slate-800 [&_[data-slot=select-item]]:focus:text-slate-50 [&_[data-slot=select-item]]:data-[highlighted]:bg-slate-800" : ""}>
                <SelectItem value="Y">{t("planning.form.yes")}</SelectItem>
                <SelectItem value="N">{t("planning.form.no")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="space-y-2">
            <Label className={labelColor}>{t("planning.form.client")}</Label>
            <Input
              value={form.client_name}
              readOnly
              className={isDark ? "bg-[#0c0f1a] border-slate-800 text-slate-400 cursor-not-allowed" : "bg-muted"}
            />
          </div>
          <div className="space-y-2">
            <Label className={labelColor}>{t("planning.form.requestDate")}</Label>
            <Input
              type="date"
              name="planning_request_date"
              value={form.planning_request_date}
              onChange={handleChange}
              className={inputBg}
            />
          </div>
          <div className="space-y-2">
            <Label className={labelColor}>{t("planning.form.yearReference")}</Label>
            <Input
              type="number"
              min={2000}
              max={2100}
              name="planning_year"
              value={form.planning_year}
              onChange={handleYearChange}
              className={inputBg}
              placeholder="YYYY"
            />
          </div>
          <div className="space-y-2">
            <Label className={labelColor}>{t("planning.form.description")}</Label>
            <Input
              name="planning_desc"
              value={form.planning_desc}
              onChange={handleChange}
              className={inputBg}
              placeholder={t("planning.form.descriptionPlaceholder")}
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-end gap-4">
          <div className="space-y-2 flex-1">
            <Label className={labelColor}>{t("planning.form.type")}</Label>
            <Input
              name="planning_type"
              value={form.planning_type}
              onChange={handleChange}
              className={inputBg}
              placeholder={t("planning.form.typePlaceholder")}
            />
          </div>
          <div className="w-full sm:w-40 md:w-1/4">
            <Button
              type="submit"
              disabled={submitting}
              className="w-full bg-violet-600 hover:bg-violet-700 text-white transition-colors"
            >
              {submitting ? t("planning.actions.updating") : t("planning.actions.update")}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}