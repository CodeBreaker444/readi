"use client";

import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PlanningLogbookRow } from "@/config/types/evaluation-planning";
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type SortingState,
} from "@tanstack/react-table";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import ExportButtons from "../system/ExportButtons";
import { TablePagination } from "../tables/Pagination";
import { useKeepTablePage } from "@/components/tables/useKeepTablePage";
import { getLogbookColumns } from "../tables/PlanningLogbookColumns";

interface MissionPlanningLogbookTableProps {
  isDark: boolean;
  data: PlanningLogbookRow[];
  openedRowId: number | null;
  onOpen: (id: number) => void;
  onDelete: (id: number) => void;
  onManage: (row: PlanningLogbookRow) => void;
  onTestLogbook?: (row: PlanningLogbookRow) => void;
  canDelete: boolean;
}

export default function MissionPlanningLogbookTable({
  isDark,
  data,
  openedRowId,
  onOpen,
  onDelete,
  onManage,
  onTestLogbook,
  canDelete,
}: MissionPlanningLogbookTableProps) {
  const { t } = useTranslation();
  const [sorting, setSorting] = useState<SortingState>([]);
  const [globalFilter, setGlobalFilter] = useState("");

  const columns = useMemo(
    () => getLogbookColumns({ openedRowId, onOpen, onDelete, onManage, onTestLogbook, t, canDelete }),
    [openedRowId, onOpen, onDelete, onManage, onTestLogbook, t, canDelete]
  );

  const table = useReactTable({
    data,
    columns,
    state: { sorting, globalFilter },
    initialState: { pagination: { pageSize: 8 } },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    autoResetPageIndex: false,
  });
  useKeepTablePage(table, `${globalFilter}|${JSON.stringify(sorting)}`);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Input
          placeholder={t("planning.missionPlanning.searchLogbook")}
          value={globalFilter}
          onChange={(e) => setGlobalFilter(e.target.value)}
          className={`w-full sm:max-w-sm ${
            isDark
              ? "bg-slate-950 border-slate-800 text-slate-100 placeholder:text-slate-400"
              : "bg-white"
          }`}
        />
        <Badge
          variant="secondary"
          className={isDark ? "bg-[#0c0f1a] text-slate-300 hover:bg-slate-800" : ""}
        >
          {table.getFilteredRowModel().rows.length} {t("planning.missionPlanning.record")}{table.getFilteredRowModel().rows.length !== 1 ? "s" : ""}
        </Badge>
      </div>

      <div className={`rounded-md border ${isDark ? "border-slate-800" : "border-slate-200"}`}>
        <Table>
          <TableHeader className={isDark ? "bg-slate-950" : "bg-slate-50/50"}>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id} className={isDark ? "border-slate-800 hover:bg-transparent" : ""}>
                {headerGroup.headers.map((header) => (
                  <TableHead 
                    key={header.id} 
                    className={isDark ? "text-slate-400 font-medium" : "text-slate-600"}
                  >
                    {header.isPlaceholder
                      ? null
                      : flexRender(header.column.columnDef.header, header.getContext())}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.length === 0 ? (
              <TableRow className={isDark ? "border-slate-800" : ""}>
                <TableCell
                  colSpan={columns.length}
                  className={`h-24 text-center ${isDark ? "text-slate-500" : "text-muted-foreground"}`}
                >
                  {t("planning.missionPlanning.noEntries")}
                </TableCell>
              </TableRow>
            ) : (
              table.getRowModel().rows.map((row) => {
                const isOpened = openedRowId === row.original.mission_planning_id;
                return (
                  <TableRow
                    key={row.id}
                    className={`
                      ${isDark ? "border-slate-800 hover:bg-slate-800/50" : "hover:bg-slate-50"}
                      ${isOpened && isDark ? "bg-[#0c0f1a] data-[state=selected]:bg-slate-800/80" : ""}
                      ${isOpened && !isDark ? "bg-muted/50" : ""}
                    `}
                    data-state={isOpened ? "selected" : undefined}
                  >
                    {row.getVisibleCells().map((cell) => (
                      <TableCell key={cell.id} className={isDark ? "text-slate-300" : ""}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </TableCell>
                    ))}
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>
      
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <ExportButtons
          filename={t("planning.missionPlanning.logbook")}
          headers={['Plan ID', 'Code', 'Description', 'Version', 'Active', 'Planning', 'Tool', 'Tests']}
          rows={data.map(d => [d.mission_planning_id, d.mission_planning_code, d.mission_planning_desc, d.mission_planning_ver, d.mission_planning_active, d.planning_desc, d.tool_code, d.tot_test])}
        />
        <TablePagination table={table} />
      </div>
    </div>
  );
}