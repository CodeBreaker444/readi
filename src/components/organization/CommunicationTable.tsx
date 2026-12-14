"use client";

import { Communication } from "@/config/types/communication";
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { FileText } from "lucide-react";
import { useState } from "react";
import { Skeleton } from "../ui/skeleton";
import ExportButtons from "../system/ExportButtons";
import { getCommunicationColumns } from "../tables/CommunicationColumn";
import { TablePagination } from "../tables/Pagination";

interface CommunicationTableProps {
  data: Communication[];
  onEdit: (communication: Communication) => void;
  onDelete: (communicationId: number) => void;
  loading: boolean;
  isDark: boolean;
}

export function CommunicationTable({
  data,
  onEdit,
  onDelete,
  loading,
  isDark,
}: CommunicationTableProps) {
  const [globalFilter, setGlobalFilter] = useState("");
  const columns = getCommunicationColumns(isDark, onEdit, onDelete);

  const table = useReactTable({
    data,
    columns,
    state: { globalFilter },
    onGlobalFilterChange: setGlobalFilter,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 8 } },
  });

  return (
    <div className="space-y-4">
      <div className={`rounded-xl border shadow-sm ${isDark ? 'bg-[#0c0f1a] border-slate-800' : 'bg-white border-gray-200'}`}>
        <div className="overflow-x-auto rounded-xl">
          <table className="w-full min-w-[800px]">
            <thead className={isDark ? 'bg-slate-900' : 'bg-gray-50'}>
              {table.getHeaderGroups().map(hg => (
                <tr key={hg.id}>
                  {hg.headers.map(header => (
                    <th key={header.id} className={`px-2.5 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider ${isDark ? 'text-slate-500' : 'text-gray-400'}`}>
                      {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody className={`divide-y ${isDark ? 'divide-slate-700/40' : 'divide-gray-50'}`}>
              {loading ? (
                Array.from({ length: 8 }).map((_, i) => (
                  <tr key={i}>
                    {Array.from({ length: columns.length }).map((_, j) => (
                      <td key={j} className="px-4 py-3"><Skeleton className={`h-4 w-full rounded ${isDark ? 'bg-slate-800' : ''}`} /></td>
                    ))}
                  </tr>
                ))
              ) : table.getRowModel().rows.length === 0 ? (
                <tr>
                  <td colSpan={columns.length} className={`py-14 text-center text-sm ${isDark ? 'text-slate-500' : 'text-gray-400'}`}>
                    <FileText className="h-8 w-8 mx-auto mb-2 opacity-20" />No protocols found
                  </td>
                </tr>
              ) : (
                table.getRowModel().rows.map(row => (
                  <tr key={row.id} className={`group ${isDark ? 'hover:bg-slate-700/20' : 'hover:bg-gray-50/80'}`}>
                    {row.getVisibleCells().map(cell => (
                      <td key={cell.id} className={`px-2.5 py-3 text-xs ${isDark ? 'text-slate-300' : 'text-gray-700'}`}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex items-center justify-between">
        <ExportButtons
          filename="Communications"
          headers={['Code', 'Version', 'Description', 'Active', 'Last Update']}
          rows={data.map(d => [d.communication_code, d.communication_ver, d.communication_desc, d.communication_active, d.last_update ?? ''])}
        />
        <TablePagination table={table} />
      </div>
    </div>
  );
}