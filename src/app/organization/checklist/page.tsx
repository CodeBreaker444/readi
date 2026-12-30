'use client'

import { OrgFilterBar, type ActiveFilter } from '@/components/organization/OrgFilterBar'
import { FileText } from 'lucide-react';
import { useAuthorization } from '@/components/authorization/AuthorizationProvider';
import { ChecklistPreview } from '@/components/checklist/ChecklistUi';
import { ChecklistForm, Modal } from '@/components/organization/ChecklistUi';
import { getColumns } from '@/components/tables/CheckListColumn';
import { TablePagination } from '@/components/tables/Pagination';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useTheme } from '@/components/useTheme';
import type { Checklist } from '@/config/types/checklist';
import { getApiErrorMessage } from '@/lib/api-error-message';
import { flexRender, getCoreRowModel, getFilteredRowModel, getPaginationRowModel, useReactTable } from '@tanstack/react-table';
import axios from 'axios';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  HiPlus,
  HiRefresh,
  HiSearch
} from 'react-icons/hi';
import { toast } from 'sonner';

type FormData = {
  checklist_code: string
  checklist_ver: string
  checklist_active: 'Y' | 'N'
  checklist_desc: string
  checklist_json: string
}

const emptyForm: FormData = {
  checklist_code: '',
  checklist_ver: '1.0',
  checklist_active: 'Y',
  checklist_desc: '',
  checklist_json: '',
}

export default function ChecklistPage() {
  const { t } = useTranslation();
  const { requireAuthorization } = useAuthorization();
  const { isDark } = useTheme();
  const [checklists, setChecklists] = useState<Checklist[]>([])
  const [loading, setLoading] = useState(true)
  const [addOpen, setAddOpen] = useState(false)
  const [editItem, setEditItem] = useState<Checklist | null>(null)
  const [previewItem, setPreviewItem] = useState<Checklist | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<Checklist | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [search, setSearch] = useState('')
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>('ALL')
  const [globalFilter, setGlobalFilter] = useState('');

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await axios.get('/api/organization/checklist')

      setChecklists(res.data.result.data ?? [])
    } catch (error) {
      toast.error(t('organization.checklist.toasts.loadFailed'))
      setChecklists([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const columns = useMemo(() => getColumns(
    isDark,
    (item) => setEditItem(item),
    (item) => setPreviewItem(item),
    (item) => {
      if (item.checklist_active === 'Y') {
        toast.error(t('organization.checklist.toasts.deleteActiveFailed'));
        return;
      }
      setConfirmDelete(item);
    }
  ), [isDark]);

  // Must be referentially stable: a fresh array each render makes the table
  // recompute, reset the page index and re-render forever.
  const columnFilters = useMemo(
    () => (activeFilter === 'ALL' ? [] : [{ id: 'checklist_active', value: activeFilter }]),
    [activeFilter],
  )

  const table = useReactTable({
    data: checklists,
    columns,
    state: { globalFilter, columnFilters },
    onGlobalFilterChange: setGlobalFilter,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    initialState: { pagination: { pageSize: 8 } },
  });

  const handleCreate = async (form: FormData) => {
    setSubmitting(true)
    try {
      const res = await axios.post('/api/organization/checklist', form)
      if (res.status === 201) { setAddOpen(false); load(); toast.success(t('organization.checklist.toasts.created')) }
    } catch (err) { toast.error(getApiErrorMessage(axios.isAxiosError(err) ? err.response?.data : undefined, t('organization.checklist.toasts.createFailed'))) }
    setSubmitting(false)
  }

  const handleUpdate = async (form: FormData) => {
    if (!editItem) return
    setSubmitting(true)
    try {
      const res = await axios.put(`/api/organization/checklist/${editItem.checklist_id}`, form)
      if (res.status === 200) { setEditItem(null); load(); toast.success(t('organization.checklist.toasts.updated')) }
    } catch (err) { toast.error(getApiErrorMessage(axios.isAxiosError(err) ? err.response?.data : undefined, t('organization.checklist.toasts.updateFailed'))) }
    setSubmitting(false)
  }

  const handleDelete = async () => {
    if (!confirmDelete) return

    try {
      await requireAuthorization({
        actionType: 'delete',
        entityType: 'checklist',
        entityId: String(confirmDelete.checklist_id),
        label: `Delete Checklist: ${confirmDelete.checklist_code}`,
      })
    } catch {
      return
    }

    setSubmitting(true)
    try {
      const res = await axios.delete(`/api/organization/checklist/${confirmDelete.checklist_id}`)
      if (res.status === 200) { setConfirmDelete(null); load(); toast.success(t('organization.checklist.toasts.deleted')) }
    } catch { toast.error(t('organization.checklist.toasts.deleteFailed')) }
    setSubmitting(false)
  }

  const safeChecklists = Array.isArray(checklists) ? checklists : []

  const filtered = safeChecklists.filter(c =>
    !search ||
    c.checklist_code?.toLowerCase().includes(search.toLowerCase()) ||
    c.checklist_desc?.toLowerCase().includes(search.toLowerCase())
  )

  const editInitial: FormData = editItem ? {
    checklist_code: editItem.checklist_code ?? '',
    checklist_ver: String(editItem.checklist_ver ?? '1.0'),
    checklist_active: (editItem.checklist_active as 'Y' | 'N') ?? 'Y',
    checklist_desc: editItem.checklist_desc ?? '',
    checklist_json: editItem.checklist_json ? JSON.stringify(editItem.checklist_json, null, 2) : '',
  } : emptyForm


  return (
    <div className={`flow-root min-h-screen ${isDark ? 'bg-slate-950 text-slate-300' : 'bg-slate-100 text-slate-700'}`}>
      <div className="mx-auto">
        <div className={`sticky top-0 z-30 backdrop-blur-md transition-colors w-full ${isDark
          ? "bg-[#0c0f1a] border-b border-slate-800 text-slate-100"
          : "bg-white/80 border-b border-slate-200 text-slate-900 shadow-[0_1px_3px_rgba(0,0,0,0.06)]"
          } px-6 py-4 mb-8`}>
          <div className="mx-auto max-w-[1800px] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-1 h-6 rounded-full bg-violet-600" />
              <div>
                <h1 className={`font-semibold text-base tracking-tight ${isDark ? "text-slate-100" : "text-slate-900"}`}>
                  {t('organization.checklist.title')}
                </h1>
                <p className={`text-xs ${isDark ? "text-slate-500" : "text-slate-400"}`}>
                  {t('organization.checklist.subtitle')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={load}
                disabled={loading}
                className={`h-8 gap-1.5 text-xs transition-all ${isDark
                  ? "border-slate-800 bg-[#0c0f1a] text-slate-300 hover:bg-slate-700 hover:text-slate-100"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
              >
                <HiRefresh className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                {t('organization.checklist.refresh')}
              </Button>

              <Button
                size="sm"
                onClick={() => setAddOpen(true)}
                className="h-8 gap-1.5 text-xs bg-violet-600 hover:bg-violet-500 text-white border-none shadow-sm shadow-violet-500/20"
              >
                <HiPlus className="h-3.5 w-3.5" />
                {t('organization.checklist.addChecklist')}
              </Button>
            </div>
          </div>
        </div>

        <div className="mx-3">
          <OrgFilterBar
            isDark={isDark}
            search={globalFilter ?? ''}
            onSearchChange={setGlobalFilter}
            searchPlaceholder={t('organization.checklist.searchPlaceholder')}
            active={activeFilter}
            onActiveChange={setActiveFilter}
          />
        </div>

        <div className={`rounded-xl mx-3 border shadow-sm ${isDark ? 'bg-[#0c0f1a] border-slate-800' : 'bg-white border-gray-200'}`}>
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
                      <FileText className="h-8 w-8 mx-auto mb-2 opacity-20" />{t('organization.checklist.noResults')}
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

        <TablePagination table={table} />
      </div>

      <Modal open={addOpen} title={t('organization.checklist.modalAddTitle')} onClose={() => setAddOpen(false)} isDark={isDark}>
        <ChecklistForm initial={emptyForm} onSubmit={handleCreate} loading={submitting} submitLabel={t('organization.checklist.createChecklist')} isDark={isDark} />
      </Modal>

      <Modal open={!!editItem} title={`Edit — ${editItem?.checklist_code}`} onClose={() => setEditItem(null)} isDark={isDark}>
        <ChecklistForm initial={editInitial} onSubmit={handleUpdate} loading={submitting} submitLabel={t('organization.common.saveChanges')} isDark={isDark} />
      </Modal>

      <Modal open={!!previewItem} title={`Preview — ${previewItem?.checklist_code}`} onClose={() => setPreviewItem(null)} isDark={isDark}>
        {previewItem?.checklist_json && (
          <ChecklistPreview
            checklistJson={
              typeof previewItem.checklist_json === 'string'
                ? previewItem.checklist_json
                : JSON.stringify(previewItem.checklist_json, null, 2)
            }
            isDark={isDark}
          />
        )}
      </Modal>

      <Modal open={!!confirmDelete} title={t('organization.checklist.modalDeleteTitle')} onClose={() => setConfirmDelete(null)} isDark={isDark}>
        <p className={`text-sm leading-relaxed mb-6 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
          {t('organization.checklist.deleteConfirm', { code: confirmDelete?.checklist_code })}
        </p>
        <div className="flex flex-col-reverse sm:flex-row gap-2 sm:gap-3 sm:justify-end">
          <button
            onClick={() => setConfirmDelete(null)}
            className={`px-4 py-2 cursor-pointer rounded-lg border text-sm transition-colors ${isDark ? 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-slate-100' : 'border-slate-200 text-slate-500 hover:bg-slate-50'}`}
          >
            {t('organization.common.cancel')}
          </button>
          <button
            onClick={handleDelete}
            disabled={submitting}
            className="px-4 cursor-pointer py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-medium transition-colors disabled:opacity-50"
          >
            {submitting ? t('organization.common.deleting') : t('organization.common.delete')}
          </button>
        </div>
      </Modal>
    </div>
  )
}