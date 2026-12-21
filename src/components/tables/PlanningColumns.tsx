"use client";

import { Planning } from "@/config/types/evaluation-planning";
import { cn } from "@/lib/utils";
import { type ColumnDef } from "@tanstack/react-table";
import { TFunction } from "i18next";
import { Eye, FolderOpen, Trash2 } from "lucide-react";
import { PlanResultBadge, PlanStatusBadge } from "../planning/StatusBadge";

interface ColumnOptions {
  isDark: boolean;
  onDelete: (row: Planning) => void;
  onOpen: (row: Planning) => void;
  onViewDetails: (row: Planning) => void;
  deleting: boolean;
  t: TFunction;
  canDelete: boolean;
}

export function getPlanningColumns({
  isDark,
  onDelete,
  onOpen,
  onViewDetails,
  deleting,
  t,
  canDelete,
}: ColumnOptions): ColumnDef<Planning, any>[] {
  const actionBtn = cn(
    "inline-flex cursor-pointer items-center justify-center p-1.5 rounded-md border transition-colors",
    isDark
      ? "border-slate-500 bg-slate-700/60 text-slate-100 hover:bg-slate-600 hover:border-slate-400"
      : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50"
  );
  return [
    {
      accessorKey: "planning_year",
      header: t("planning.columns.yearRef"),
      size: 70,
      cell: ({ getValue }) => (
        <span className={cn(
          "inline-flex items-center justify-center h-5 min-w-10.5 px-1.5 rounded font-mono text-[11px] tabular-nums font-semibold",
          isDark ? "bg-slate-700 text-slate-300" : "bg-slate-100 text-slate-600"
        )}>
          {String(getValue() ?? "—")}
        </span>
      ),
    },

    {
      accessorKey: "planning_id",
      header: t("planning.columns.planCode"),
      size: 100,
      cell: ({ getValue }) => (
        <span className={cn("font-mono text-[11px] tabular-nums font-semibold", isDark ? "text-violet-300" : "text-violet-500")}>
          PLAN_{String(getValue())}
        </span>
      ),
    },

    {
      accessorKey: "client_name",
      header: t("planning.columns.customer"),
      size: 140,
      cell: ({ getValue }) => (
        <span className={cn("truncate max-w-[130px] inline-block font-normal text-[13px]", isDark ? "text-slate-200" : "text-slate-800")}>{String(getValue() ?? "")}</span>
      ),
    },

    {
      accessorKey: "planning_desc",
      header: t("planning.form.description"),
      size: 240,
      cell: ({ getValue }) => (
        <span className={cn("truncate max-w-[230px] inline-block", isDark ? "text-slate-300" : "text-slate-600")} title={String(getValue() ?? "")}>
          {String(getValue() ?? "")}
        </span>
      ),
    },

    {
      accessorKey: "planning_status",
      header: t("common.status"),
      size: 140,
      cell: ({ getValue }) => (
        <PlanStatusBadge status={String(getValue() ?? "")} isDark={isDark} />
      ),
    },

    {
      accessorKey: "planning_result",
      header: t("planning.form.result"),
      size: 120,
      cell: ({ getValue }) => (
        <PlanResultBadge result={String(getValue() ?? "")} isDark={isDark} />
      ),
    },

    {
      id: "actions",
      header: "",
      size: 100,
      cell: ({ row }) => (
        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          <button
            onClick={() => onViewDetails(row.original)}
            className={actionBtn}
            title={t("common.viewDetails")}
          >
            <Eye className="w-4 h-4" />
          </button>
          <button
            onClick={() => onOpen(row.original)}
            className={cn(
              "inline-flex cursor-pointer items-center justify-center p-1.5 rounded-md border transition-all",
              isDark
                ? "bg-violet-500/15 text-violet-300 border-violet-400/40 hover:bg-violet-500/30 hover:text-violet-100 hover:border-violet-400/70"
                : "bg-violet-500/10 text-violet-600 border-violet-200 hover:bg-violet-500/20 hover:border-violet-300"
            )}
            title={t("planning.columns.open")}
          >
            <FolderOpen className="w-4 h-4" />
          </button>
          {row.original.planning_status === "NEW" && canDelete && (
            <button
              onClick={() => onDelete(row.original)}
              disabled={deleting}
              className={cn(actionBtn, "disabled:opacity-40")}
              title={t("common.delete")}
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      ),
    },
  ];
}