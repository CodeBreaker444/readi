"use client";

import { useAuthorization } from "@/components/authorization/AuthorizationProvider";
import { Planning } from "@/config/types/evaluation-planning";
import { cn } from "@/lib/utils";
import { applyFresh, REFRESH_MS, useAutoRefresh } from "@/components/useAutoRefresh";
import axios from "axios";
import { getRequestErrorMessage } from "@/lib/api-error-message";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import type { FilterFn } from "@tanstack/react-table";
import { getPlanningColumns } from "../tables/PlanningColumns";
import PageHeader from "./PageHeader";
import PlanningTableCard from "./PlanningTableCard";
import PlanningDetailsModal from "./PlanningDetailsModal";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useRouter } from "next/navigation";

/**
 * Matches what the table shows, not just raw values: "PLAN_12" / "PLAN_2025_12",
 * client name, description, year, status and result. Every typed word must match.
 */
const planningSearch: FilterFn<Planning> = (row, _columnId, filterValue) => {
  const terms = String(filterValue ?? "").toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const p = row.original;
  const haystack = [
    `plan_${p.planning_id}`,
    `plan_${p.planning_year}_${p.planning_id}`,
    p.planning_year,
    p.client_name,
    p.planning_desc,
    p.planning_status,
    p.planning_result,
  ]
    .filter((v) => v != null && v !== "")
    .join(" ")
    .toLowerCase();
  return terms.every((term) => haystack.includes(term));
};

type PlanningProps = {
  isDark: boolean;
  userCanEdit: boolean;
  userCanDelete: boolean;
};

export default function PlanningDashboard({ isDark, userCanEdit, userCanDelete }: PlanningProps) {
  const router = useRouter();
  const { t } = useTranslation();
  const { requireAuthorization } = useAuthorization();
  const [planningData, setPlanningData] = useState<Planning[]>([]);
  const [loading, setLoading] = useState(true);
  const [globalFilter, setGlobalFilter] = useState("");
  const [selectedRow, setSelectedRow] = useState<Planning | null>(null);

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [rowToDelete, setRowToDelete] = useState<Planning | null>(null);
  const [detailsModalOpen, setDetailsModalOpen] = useState(false);
  const [selectedPlanningForDetails, setSelectedPlanningForDetails] = useState<Planning | null>(null);

  const fetchPlanning = useCallback(async () => {
    setLoading(true);
    try {
      const response = await axios.get("/api/evaluation/planning");
      setPlanningData(response.data.data || []);
    } catch (err) {
      console.error("fetchPlanning error:", err);
      toast.error(t("planning.dashboard.fetchError"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    fetchPlanning();
  }, [fetchPlanning]);

  useAutoRefresh(async (isCurrent) => {
    const res = await axios.get("/api/evaluation/planning");
    if (isCurrent()) applyFresh(setPlanningData, res.data.data);
  }, REFRESH_MS.standard, { isBusy: () => loading || rowToDelete !== null });

   
  const triggerDeleteConfirm = useCallback((row: Planning) => {
    setRowToDelete(row);
    setDeleteDialogOpen(true);
  }, []);

  const handleDelete = async () => {
    if (!rowToDelete) return;

    try {
      await requireAuthorization({
        actionType: 'delete',
        entityType: 'planning',
        entityId: String(rowToDelete.planning_id),
        label: `Delete Planning: ${rowToDelete.planning_desc}`,
      });
    } catch {
      return;
    }

    const previousData = [...planningData];
    const idToRemove = rowToDelete.planning_id;

    try {
      setPlanningData((prev) => prev.filter((p) => p.planning_id !== idToRemove));
      if (selectedRow?.planning_id === idToRemove) setSelectedRow(null);
      setDeleteDialogOpen(false);

      const response = await axios.delete("/api/evaluation/planning", {
        data: { planning_id: idToRemove },
      });

      if (response.data.code === 1) {
        toast.success(t("planning.dashboard.deleteSuccess"));
      } else {
        setPlanningData(previousData);
        toast.error(response.data.message || t("planning.dashboard.deleteError"));
      }
    } catch (err: any) {
      setPlanningData(previousData);
      toast.error(getRequestErrorMessage(err, t("planning.dashboard.networkError")));
    } finally {
      setRowToDelete(null);
    }
  };

  const handleOpen = useCallback((row: Planning) => {
    router.push(
      `/planning/planning-mission?c_id=${row.fk_client_id ?? 0}&e_id=${row.fk_evaluation_id}&p_id=${row.planning_id}`
    );
  }, [router]);

  const handleViewDetails = useCallback((row: Planning) => {
    setSelectedPlanningForDetails(row);
    setDetailsModalOpen(true);
  }, []);

  const handleRowClick = useCallback((row: Planning) => {
    setSelectedRow((prev) => (prev?.planning_id === row.planning_id ? null : row));
  }, []);

  const columns = useMemo(
    () =>
      getPlanningColumns({
        isDark,
        onDelete: triggerDeleteConfirm,
        onOpen: handleOpen,
        onViewDetails: handleViewDetails,
        deleting: false,
        t,
        canDelete: userCanDelete,
      }),
    [isDark, triggerDeleteConfirm, handleOpen, handleViewDetails, t, userCanDelete]
  );

  const bg = isDark ? "bg-slate-950" : "bg-slate-50";
  const text = isDark ? "text-slate-100" : "text-slate-900";

  return (
    <div className={cn("min-h-screen transition-colors duration-200", bg, text)}>

      <PageHeader
        title={t("planning.dashboard.title")}
        subtitle={t("planning.dashboard.logbook")}
        isDark={isDark}
        selectedLabel={
          selectedRow
            ? `PLAN_${selectedRow.planning_year}_${selectedRow.planning_id} — ${selectedRow.planning_desc}`
            : null
        }
        dropdownItems={[
          { label: t("planning.dashboard.communications"), onClick: () => console.log("Communications") },
          { label: t("planning.dashboard.checklist"), onClick: () => console.log("Checklist") },
        ]}
      />

      <div className="mx-auto max-w-[1800px] px-3 sm:px-6 py-6 space-y-6">
        <PlanningTableCard
          data={planningData}
          columns={columns}
          loading={loading}
          isDark={isDark}
          globalFilter={globalFilter}
          onGlobalFilterChange={setGlobalFilter}
          selectedRowId={selectedRow?.planning_id ?? null}
          onRowClick={handleRowClick}
          globalFilterFn={planningSearch}
        />
      </div>
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent className={isDark ? "bg-[#0c0f1a] border-slate-800 text-slate-100" : ""}>
          <AlertDialogHeader>
            <AlertDialogTitle className={isDark ? "text-slate-100" : ""}>{t("planning.dashboard.deleteConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription className={isDark ? "text-slate-400" : ""}>
              {t("planning.dashboard.deleteConfirmDesc")}{" "}
              <span className="font-bold text-destructive">
                {rowToDelete ? `PLAN_${rowToDelete.planning_year}_${rowToDelete.planning_id}` : ""}
              </span>.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className={isDark ? "bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700 hover:text-white" : ""}>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-red-600 text-white hover:bg-red-500 cursor-pointer"
            >
              {t("planning.dashboard.confirmDelete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <PlanningDetailsModal
        open={detailsModalOpen}
        onOpenChange={setDetailsModalOpen}
        planning={selectedPlanningForDetails}
        isDark={isDark}
      />
    </div>
  );
}