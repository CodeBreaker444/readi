"use client";

import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardHeader,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Planning } from "@/config/types/evaluation-planning";
import { cn } from "@/lib/utils";
import type { ColumnDef, FilterFn } from "@tanstack/react-table";
import { Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import PlanningDataTable from "./PlanningDataTable";

interface PlanningTableCardProps {
  data: Planning[];
  columns: ColumnDef<Planning, any>[];
  loading: boolean;
  isDark: boolean;
  globalFilter: string;
  onGlobalFilterChange: (v: string) => void;
  selectedRowId: number | null;
  onRowClick: (row: Planning) => void;
  globalFilterFn?: FilterFn<Planning>;
}

export default function PlanningTableCard({
  data,
  columns,
  loading,
  isDark,
  globalFilter,
  onGlobalFilterChange,
  selectedRowId,
  onRowClick,
  globalFilterFn,
}: PlanningTableCardProps) {
  const { t } = useTranslation(); 
  const textMuted = isDark ? "text-slate-400" : "text-slate-500";

  return (
    <Card
      className={cn(
        "overflow-hidden",
        isDark ? "bg-[#0c0f1a] border-slate-800" : "bg-white border-slate-200"
      )}
    >
      <CardHeader className="px-4 sm:px-5 py-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="min-w-0">
            <h2
              className={cn(
                "text-sm font-semibold",
                isDark ? "text-slate-100" : "text-slate-900"
              )}
            >
              {t('planning.dashboard.logbookTitle')}
            </h2>
            <p className={cn("text-xs mt-0.5", textMuted)}>
              {t('planning.dashboard.logbookDescription')}
            </p>
          </div>

          <div className="flex items-center gap-3 min-w-0">
            <div className="relative flex-1 sm:flex-none min-w-0">
              <Search
                className={cn(
                  "absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 pointer-events-none",
                  textMuted
                )}
              />
              <Input
                type="text"
                placeholder={t('planning.dashboard.search')}
                value={globalFilter}
                onChange={(e) => onGlobalFilterChange(e.target.value)}
                className={cn(
                  "pl-8 h-8 text-xs w-full sm:w-56",
                  isDark
                    ? "bg-slate-950 border-slate-700 text-slate-100 placeholder:text-slate-400 hover:border-slate-500 focus-visible:border-violet-500 focus-visible:ring-1 focus-visible:ring-violet-500/40"
                    : "bg-white border-slate-300 text-slate-900 placeholder:text-slate-400"
                )}
              />
            </div>

            <Badge
              variant="secondary"
              className={cn(
                "font-mono text-[11px] tabular-nums shrink-0 whitespace-nowrap",
                isDark
                  ? "bg-slate-800 text-slate-400 hover:bg-slate-800"
                  : "bg-slate-100 text-slate-500 hover:bg-slate-100"
              )}
            >
              {data.length} {t('planning.dashboard.records')}
            </Badge>
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-0">
        <PlanningDataTable
          data={data}
          columns={columns}
          loading={loading}
          isDark={isDark}
          globalFilter={globalFilter}
          onGlobalFilterChange={onGlobalFilterChange}
          selectedRowId={selectedRowId}
          onRowClick={onRowClick}
          emptyMessage={t('planning.dashboard.noRecords')}
          globalFilterFn={globalFilterFn}
        />
      </CardContent>
    </Card>
  );
}