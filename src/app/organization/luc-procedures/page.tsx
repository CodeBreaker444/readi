'use client';

import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnFiltersState,
  type SortingState,
} from '@tanstack/react-table';
import axios from 'axios';
import { ChevronDown, ChevronsUpDown, ChevronUp, FileText, Plus, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { useAuthorization } from '@/components/authorization/AuthorizationProvider';
import { getLucProcedureColumns } from '@/components/organization/LcuProcedureColumn';
import { LcuDeleteDialog, LcuEditModal } from '@/components/organization/LcuProcedureSections';
import { TablePagination } from '@/components/tables/Pagination';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useTheme } from '@/components/useTheme';
import type {
  CreateLucProcedurePayload,
  LucProcedure,
  LucProcedureStatus,
} from '@/config/types/lcuProcedures';


function StatCard({
  label, value, accent, isDark,
}: {
  label: string; value: number; accent: string; isDark: boolean;
}) {
  return (
    <div className={`rounded-xl border relative overflow-hidden p-5 flex flex-col gap-3
      ${isDark ? 'bg-[#0c0f1a] border-slate-800' : 'bg-white border-gray-200'}`}>
      <div className="absolute -right-4 -bottom-4 w-20 h-20 rounded-full opacity-10" style={{ backgroundColor: accent }} />
      <span className={`text-xs font-medium tracking-wide uppercase ${isDark ? 'text-slate-400' : 'text-gray-500'}`}>
        {label}
      </span>
      <div className={`text-3xl font-bold tabular-nums tracking-tight ${isDark ? 'text-slate-100' : 'text-gray-900'}`}>
        {value}
      </div>
    </div>
  );
}

function SortIcon({ direction }: { direction: 'asc' | 'desc' | false }) {
  if (direction === 'asc')  return <ChevronUp    className="h-3 w-3 ml-1 shrink-0" />;
  if (direction === 'desc') return <ChevronDown  className="h-3 w-3 ml-1 shrink-0" />;
  return                           <ChevronsUpDown className="h-3 w-3 ml-1 shrink-0 opacity-40" />;
}

export default function LucProceduresPage() {
  const { t } = useTranslation();
  const { requireAuthorization } = useAuthorization();
  const { isDark } = useTheme();

  const STATUS_FILTER_OPTIONS: { value: LucProcedureStatus | 'ALL'; label: string }[] = [
    { value: 'ALL',        label: t('organization.lucProcedures.allStatuses') },
    { value: 'EVALUATION', label: t('organization.lucProcedures.statusOptions.evaluation') },
    { value: 'PLANNING',   label: t('organization.lucProcedures.statusOptions.planning') },
    { value: 'MISSION',    label: t('organization.lucProcedures.statusOptions.mission') },
  ];

  const ACTIVE_FILTER_OPTIONS = [
    { value: 'ALL', label: t('organization.lucProcedures.allActive') },
    { value: 'Y',   label: t('organization.lucProcedures.activeOptions.active') },
    { value: 'N',   label: t('organization.lucProcedures.activeOptions.inactive') },
  ];
  const [procedures,   setProcedures]   = useState<LucProcedure[]>([]);
  const [loading,      setLoading]      = useState(true);
  const [saving,       setSaving]       = useState(false);
  const [showCreate,   setShowCreate]   = useState(false);
  const [editTarget,   setEditTarget]   = useState<LucProcedure | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<LucProcedure | null>(null);
  const [globalFilter,   setGlobalFilter]   = useState('');
  const [columnFilters,  setColumnFilters]  = useState<ColumnFiltersState>([]);
  const [sorting,        setSorting]        = useState<SortingState>([]);

  const loadProcedures = useCallback(async () => {
    try {
      setLoading(true);
      const res = await axios.get('/api/organization/luc-procedures');
      setProcedures(res.data.data ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('organization.lucProcedures.toasts.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadProcedures(); }, [loadProcedures]);

  const handleCreate = async (data: Partial<CreateLucProcedurePayload>) => {
    try {
      setSaving(true);
      await axios.post('/api/organization/luc-procedures', data);
      toast.success(t('organization.lucProcedures.toasts.created'));
      setShowCreate(false);
      loadProcedures();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('organization.lucProcedures.toasts.createFailed'));
    } finally { setSaving(false); }
  };

  const handleUpdate = async (data: Partial<CreateLucProcedurePayload>) => {
    if (!editTarget) return;
    try {
      setSaving(true);
      await axios.put(`/api/organization/luc-procedures/${editTarget.procedure_id}`, data);
      toast.success(t('organization.lucProcedures.toasts.updated'));
      setEditTarget(null);
      loadProcedures();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('organization.lucProcedures.toasts.updateFailed'));
    } finally { setSaving(false); }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;

    try {
      await requireAuthorization({
        actionType: 'delete',
        entityType: 'luc_procedure',
        entityId: String(deleteTarget.procedure_id),
        label: `Delete LUC Procedure: ${deleteTarget.procedure_code}`,
      });
    } catch {
      return;
    }

    try {
      await axios.delete(`/api/organization/luc-procedures/${deleteTarget.procedure_id}`);
      toast.success(t('organization.lucProcedures.toasts.deleted'));
      setDeleteTarget(null);
      loadProcedures();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('organization.lucProcedures.toasts.deleteFailed'));
    }
  };

  const handleDeleteClick = useCallback((proc: LucProcedure) => {
    if (proc.procedure_active === 'Y') {
      toast.error(t('organization.lucProcedures.toasts.deleteActiveFailed'));
      return;
    }
    setDeleteTarget(proc);
  }, []);

  const columns = useMemo(() => getLucProcedureColumns(setEditTarget, handleDeleteClick), [handleDeleteClick]);

  const table = useReactTable({
    data: procedures,
    columns,
    state: { globalFilter, columnFilters, sorting },
    onGlobalFilterChange:  setGlobalFilter,
    onColumnFiltersChange: setColumnFilters,
    onSortingChange:       setSorting,
    getCoreRowModel:       getCoreRowModel(),
    getFilteredRowModel:   getFilteredRowModel(),
    getSortedRowModel:     getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 8 } },
    globalFilterFn: (row, _colId, filterValue: string) => {
      const q = filterValue.toLowerCase();
      return (
        row.original.procedure_code.toLowerCase().includes(q) ||
        row.original.procedure_name.toLowerCase().includes(q) ||
        (row.original.procedure_description ?? '').toLowerCase().includes(q)
      );
    },
  });

  const getColFilter = (colId: string) =>
    (columnFilters.find(f => f.id === colId)?.value as string) ?? 'ALL';

  const setColFilter = (colId: string, value: string) => {
    setColumnFilters(prev => {
      const rest = prev.filter(f => f.id !== colId);
      return value === 'ALL' ? rest : [...rest, { id: colId, value }];
    });
  };

  const stats = useMemo(() => ({
    total:      procedures.length,
    active:     procedures.filter(p => p.procedure_active === 'Y').length,
    evaluation: procedures.filter(p => p.procedure_status === 'EVALUATION').length,
    planning:   procedures.filter(p => p.procedure_status === 'PLANNING').length,
    mission:    procedures.filter(p => p.procedure_status === 'MISSION').length,
  }), [procedures]);

  const thCls = `px-2.5 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider ${isDark ? 'text-slate-500' : 'text-gray-400'}`;
  const tdCls = `px-2.5 py-3 text-xs ${isDark ? 'text-slate-300' : 'text-gray-700'}`;

  const inputCls = isDark
    ? 'bg-slate-950 border-slate-700 text-slate-200 placeholder:text-slate-400'
    : 'bg-gray-50 border-gray-200 text-gray-900 placeholder:text-gray-400';

  const selectTriggerCls = isDark
    ? 'bg-slate-950 border-slate-700 text-slate-200'
    : 'bg-gray-50 border-gray-200 text-gray-700';

  const selectContentCls = isDark
    ? 'bg-[#0c0f1a] border-slate-800 text-slate-200'
    : '';

  return (
    <div className={`flow-root min-h-screen ${isDark ? 'bg-slate-950 text-slate-300' : 'bg-slate-100 text-slate-700'}`}>

      <div className={`sticky top-0 z-30 backdrop-blur-md transition-colors w-full px-6 pt-4 mb-8
        ${isDark
          ? 'bg-[#0c0f1a] border-b border-slate-800 text-slate-100'
          : 'bg-white/80 border-b border-slate-200 text-slate-900 shadow-[0_1px_3px_rgba(0,0,0,0.06)]'
        }`}>
        <div className="mx-auto max-w-[1800px] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-1 h-6 rounded-full bg-violet-600" />
            <div>
              <h1 className={`font-semibold text-base tracking-tight ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>
                {t('organization.lucProcedures.title')}
              </h1>
              <p className={`text-xs ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                {t('organization.lucProcedures.subtitle')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={loadProcedures}
              disabled={loading}
              className={`h-8 gap-1.5 text-xs transition-all
                ${isDark
                  ? 'border-slate-800 bg-[#0c0f1a] text-slate-300 hover:bg-slate-700 hover:text-slate-100'
                  : 'border-gray-200 bg-white text-slate-600 hover:bg-gray-50'
                }`}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              {t('organization.lucProcedures.refresh')}
            </Button>
            <Button
              size="sm"
              onClick={() => setShowCreate(true)}
              className="h-8 gap-1.5 text-xs bg-violet-600 hover:bg-violet-500 text-white border-none shadow-sm shadow-violet-500/20"
            >
              <Plus className="h-3.5 w-3.5" />
              {t('organization.lucProcedures.addProcedure')}
            </Button>
          </div>
        </div>
        </div>
        <div className='relative mb-4 mx-3'> 
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-6">
          <StatCard label={t('organization.lucProcedures.statCards.total')} value={stats.total} isDark={isDark} accent="#64748b" />
          <StatCard label={t('organization.lucProcedures.statCards.active')} value={stats.active} isDark={isDark} accent="#10b981" />
          <StatCard label={t('organization.lucProcedures.statCards.evaluation')} value={stats.evaluation} isDark={isDark} accent="#8b5cf6" />
          <StatCard label={t('organization.lucProcedures.statCards.planning')} value={stats.planning} isDark={isDark} accent="#0ea5e9" />
          <StatCard label={t('organization.lucProcedures.statCards.mission')} value={stats.mission} isDark={isDark} accent="#f59e0b" />
        </div>

        <div className={`rounded-xl border px-4 py-3 mb-5 flex flex-col sm:flex-row gap-3
          ${isDark ? 'bg-[#0c0f1a] border-slate-800' : 'bg-white border-gray-200 shadow-sm'}`}>
          <div className="relative flex-1">
            <svg className={`absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 pointer-events-none
              ${isDark ? 'text-slate-500' : 'text-gray-400'}`}
              fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            <Input
              placeholder={t('organization.lucProcedures.searchPlaceholder')}
              value={globalFilter}
              onChange={e => setGlobalFilter(e.target.value)}
              className={`pl-9 h-9 text-sm ${inputCls}`}
            />
          </div>

          <Select value={getColFilter('procedure_status')} onValueChange={val => setColFilter('procedure_status', val)}>
            <SelectTrigger className={`w-full sm:w-44 h-9 text-sm ${selectTriggerCls}`}>
              <SelectValue placeholder="All Statuses" />
            </SelectTrigger>
            <SelectContent className={selectContentCls}>
              {STATUS_FILTER_OPTIONS.map(s => (
                <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={getColFilter('procedure_active')} onValueChange={val => setColFilter('procedure_active', val)}>
            <SelectTrigger className={`w-full sm:w-36 h-9 text-sm ${selectTriggerCls}`}>
              <SelectValue placeholder="All" />
            </SelectTrigger>
            <SelectContent className={selectContentCls}>
              {ACTIVE_FILTER_OPTIONS.map(s => (
                <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className={`rounded-xl border shadow-sm mb-4 ${isDark ? 'bg-[#0c0f1a] border-slate-800' : 'bg-white border-gray-200'}`}>
          <div className="overflow-x-auto rounded-xl">
            <table className="w-full min-w-[800px]">
              <thead className={isDark ? 'bg-slate-900' : 'bg-gray-50'}>
                {table.getHeaderGroups().map(hg => (
                  <tr key={hg.id}>
                    {hg.headers.map(header => {
                      const canSort = header.column.getCanSort();
                      return (
                        <th key={header.id} style={{ width: header.column.getSize() !== 150 ? header.column.getSize() : undefined }} className={thCls}>
                          {header.isPlaceholder ? null : (
                            <button
                              type="button"
                              disabled={!canSort}
                              onClick={header.column.getToggleSortingHandler()}
                              className={`flex items-center uppercase tracking-wider ${canSort ? (isDark ? 'cursor-pointer hover:text-slate-200' : 'cursor-pointer hover:text-slate-700') : 'cursor-default'}`}
                            >
                              {flexRender(header.column.columnDef.header, header.getContext())}
                              {canSort && <SortIcon direction={header.column.getIsSorted()} />}
                            </button>
                          )}
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody className={`divide-y ${isDark ? 'divide-slate-700/40' : 'divide-gray-50'}`}>
                {loading ? (
                  [...Array(5)].map((_, i) => (
                    <tr key={i}>
                      {columns.map((_, j) => (
                        <td key={j} className="px-4 py-3"><Skeleton className="h-4 w-full rounded" /></td>
                      ))}
                    </tr>
                  ))
                ) : table.getRowModel().rows.length === 0 ? (
                  <tr>
                    <td colSpan={columns.length} className={`py-14 text-center text-sm ${isDark ? 'text-slate-500' : 'text-gray-400'}`}>
                      <FileText className="h-8 w-8 mx-auto mb-2 opacity-20" />
                      <p>{t('organization.lucProcedures.emptyState.noProcedures')}</p>
                      <p className="text-xs mt-1 opacity-80">
                        {globalFilter || columnFilters.length > 0
                          ? t('organization.lucProcedures.emptyState.adjustFilters')
                          : t('organization.lucProcedures.emptyState.addFirst')}
                      </p>
                    </td>
                  </tr>
                ) : (
                  table.getRowModel().rows.map(row => (
                    <tr key={row.id} className={`group ${isDark ? 'hover:bg-slate-700/20' : 'hover:bg-gray-50/80'}`}>
                      {row.getVisibleCells().map(cell => (
                        <td key={cell.id} className={tdCls}>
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

        <TablePagination table={table} />
      </div>

      <LcuEditModal
        open={showCreate}
        procedure={null}
        onClose={() => setShowCreate(false)}
        onSave={handleCreate}
        saving={saving}
      />
      <LcuEditModal
        open={!!editTarget}
        procedure={editTarget}
        onClose={() => setEditTarget(null)}
        onSave={handleUpdate}
        saving={saving}
      />
      <LcuDeleteDialog
        open={!!deleteTarget}
        procedure={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}