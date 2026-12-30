'use client'

import { OrgFilterBar, type ActiveFilter } from '@/components/organization/OrgFilterBar'
import { FileText } from 'lucide-react'
import { useAuthorization } from '@/components/authorization/AuthorizationProvider'
import { AssignmentForm, AssignmentModal } from '@/components/organization/AssignmentUi'
import { getAssignmentColumns } from '@/components/tables/AssignmentColumn'
import { TablePagination } from '@/components/tables/Pagination'
import { useTimezone } from '@/components/TimezoneProvider'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useTheme } from '@/components/useTheme'
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  useReactTable,
} from '@tanstack/react-table'
import axios from 'axios'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from "react-i18next"
import { HiPlus, HiRefresh, HiSearch } from 'react-icons/hi'
import { toast } from 'sonner'

type FormData = {
  assignment_code: string
  assignment_ver: string
  assignment_active: 'Y' | 'N'
  assignment_desc: string
  assignment_json: string
}

const emptyForm: FormData = {
  assignment_code: '',
  assignment_ver: '1.0',
  assignment_active: 'Y',
  assignment_desc: '',
  assignment_json: '',
}

export default function AssignmentPage() {
  const { t } = useTranslation();
  const { requireAuthorization } = useAuthorization();
  const { isDark } = useTheme()
  const { timezone } = useTimezone()
  const [assignments, setAssignments] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>('ALL')
  const [globalFilter, setGlobalFilter] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const [addOpen, setAddOpen] = useState(false)
  const [editItem, setEditItem] = useState<any | null>(null)
  const [previewItem, setPreviewItem] = useState<any | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<any | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await axios.get('/api/organization/assignment')
      setAssignments(res.data.data ?? [])
    } catch {
      toast.error(t('organization.assignments.toasts.loadFailed'))
      setAssignments([])
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => { load() }, [load])

  const columns = useMemo(() => getAssignmentColumns(
    isDark,
    (item) => setEditItem(item),
    (item) => setPreviewItem(item),
    (item) => {
      if (item.assignment_active === 'Y') {
        toast.error(t('organization.assignments.toasts.deleteActiveFailed'));
        return;
      }
      setConfirmDelete(item);
    },
    t,
    timezone,
  ), [isDark, timezone, t])

  // Must be referentially stable: a fresh array each render makes the table
  // recompute, reset the page index and re-render forever.
  const columnFilters = useMemo(
    () => (activeFilter === 'ALL' ? [] : [{ id: 'assignment_active', value: activeFilter }]),
    [activeFilter],
  )

  const table = useReactTable({
    data: assignments,
    columns,
    state: { globalFilter, columnFilters },
    onGlobalFilterChange: setGlobalFilter,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    initialState: { pagination: { pageSize: 8 } },
  })


  const handleCreate = async (form: FormData) => {
    setSubmitting(true)
    try {
      const res = await axios.post('/api/organization/assignment', form)

      if (res.status === 201) {
        const newItem = res.data?.data

        if (newItem) {
          setAssignments((prev) => [newItem, ...prev])
          setAddOpen(false)
          toast.success(t('organization.assignments.toasts.created'))
        } else {
          load()
        }
      }
    } catch (err: any) {
      const msg = err.response?.data?.message ?? t('organization.assignments.toasts.createFailed')
      toast.error(msg)
    } finally {
      setSubmitting(false)
    }
  }

  const handleUpdate = async (form: FormData) => {
    if (!editItem) return
    setSubmitting(true)
    try {
      const res = await axios.put(`/api/organization/assignment/${editItem.assignment_id}`, form)
      if (res.status === 200) {
        const updated = res.data?.data ?? res.data?.result?.data ?? { ...editItem, ...form }
        setAssignments(prev => prev.map(item => item.assignment_id === editItem.assignment_id ? updated : item))
        setEditItem(null)
        toast.success(t('organization.assignments.toasts.updated'))
      }
    } catch { toast.error(t('organization.assignments.toasts.updateFailed')) }
    setSubmitting(false)
  }

  const handleDelete = async () => {
    if (!confirmDelete) return

    try {
      await requireAuthorization({
        actionType: 'delete',
        entityType: 'assignment',
        entityId: String(confirmDelete.assignment_id),
        label: `Delete Assignment: ${confirmDelete.assignment_code}`,
      })
    } catch {
      return
    }

    setSubmitting(true)
    try {
      const res = await axios.delete(`/api/organization/assignment/${confirmDelete.assignment_id}`)
      if (res.status === 200) {
        setAssignments(prev => prev.filter(a => a.assignment_id !== confirmDelete.assignment_id))
        setConfirmDelete(null)
        toast.success(t('organization.assignments.toasts.deleted'))
      }
    } catch { toast.error(t('organization.assignments.toasts.deleteFailed')) }
    setSubmitting(false)
  }

  const editInitial: FormData = editItem
    ? {
      assignment_code: editItem.assignment_code ?? '',
      assignment_ver: String(editItem.assignment_ver ?? '1.0'),
      assignment_active: (editItem.assignment_active as 'Y' | 'N') ?? 'Y',
      assignment_desc: editItem.assignment_desc ?? '',
      assignment_json: editItem.assignment_json
        ? JSON.stringify(editItem.assignment_json, null, 2)
        : '',
    }
    : emptyForm

  return (
    <div className={`flow-root min-h-screen ${isDark ? 'bg-slate-950 text-slate-300' : 'bg-slate-50 text-slate-700'}`}>
      <div className="mx-auto ">
        <div className={` sticky top-0 z-30 backdrop-blur-md transition-colors w-full ${isDark
          ? "bg-[#0c0f1a] border-b border-slate-800 text-slate-100"
          : "bg-white/80 border-b border-slate-200 text-slate-900 shadow-[0_1px_3px_rgba(0,0,0,0.06)]"
          } px-6 py-4 mb-8`}>
          <div className="mx-auto max-w-[1800px] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-1 h-6 rounded-full bg-violet-600" />
              <div>
                <h1 className={`font-semibold text-base tracking-tight ${isDark ? "text-slate-100" : "text-slate-900"}`}>
                  {t('organization.assignments.title')}
                </h1>
                <p className={`text-xs ${isDark ? "text-slate-500" : "text-slate-400"}`}>
                  {t('organization.assignments.subtitle')}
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
                {t('organization.assignments.sync')}
              </Button>

              <Button
                size="sm"
                onClick={() => setAddOpen(true)}
                className="h-8 gap-1.5 text-xs bg-violet-600 hover:bg-violet-500 text-white border-none shadow-sm shadow-violet-500/20"
              >
                <HiPlus className="h-3.5 w-3.5" />
                {t('organization.assignments.addAssignment')}
              </Button>
            </div>
          </div>
        </div>

        <div className="mx-3">
          <OrgFilterBar
            isDark={isDark}
            search={globalFilter ?? ''}
            onSearchChange={setGlobalFilter}
            searchPlaceholder={t('organization.assignments.searchPlaceholder')}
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
                      <FileText className="h-8 w-8 mx-auto mb-2 opacity-20" />{t('organization.common.noResultsFound')}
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

          <div className='mx-2'>
        <TablePagination table={table} />
          </div>
      </div>


      <AssignmentModal open={addOpen} title={t('organization.assignments.modalAddTitle')} onClose={() => setAddOpen(false)} isDark={isDark}>
        <AssignmentForm
          initial={emptyForm}
          onSubmit={handleCreate}
          loading={submitting}
          submitLabel={t('organization.assignments.createAssignment')}
          isDark={isDark}
        />
      </AssignmentModal>

      <AssignmentModal
        open={!!editItem}
        title={`${t('organization.common.status')} — ${editItem?.assignment_code}`}
        onClose={() => setEditItem(null)}
        isDark={isDark}
      >
        <AssignmentForm
          initial={editInitial}
          onSubmit={handleUpdate}
          loading={submitting}
          submitLabel={t('organization.common.saveChanges')}
          isDark={isDark}
        />
      </AssignmentModal>

      <AssignmentModal
        open={!!previewItem}
        title={`${t('organization.assignments.jsonSchemaTitle')} — ${previewItem?.assignment_code}`}
        onClose={() => setPreviewItem(null)}
        isDark={isDark}
      >
        <pre
          className={`rounded-lg p-4 text-xs font-mono leading-relaxed overflow-x-auto max-h-[60vh] whitespace-pre-wrap ${isDark ? 'bg-slate-950 text-blue-400' : 'bg-slate-50 text-blue-700'
            }`}
        >
          {previewItem?.assignment_json
            ? JSON.stringify(previewItem.assignment_json, null, 2)
            : '// No schema defined'}
        </pre>
      </AssignmentModal>

      <AssignmentModal
        open={!!confirmDelete}
        title={t('organization.assignments.modalDeleteTitle')}
        onClose={() => setConfirmDelete(null)}
        isDark={isDark}
      >
        <p className={`text-sm leading-relaxed mb-6 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
          {t('organization.assignments.deleteConfirm', { code: confirmDelete?.assignment_code })}
        </p>
        <div className="flex flex-col-reverse sm:flex-row gap-2 sm:gap-3 sm:justify-end">
          <button
            onClick={() => setConfirmDelete(null)}
            className={`px-4 cursor-pointer py-2 rounded-lg border text-sm transition-colors ${isDark
              ? 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-slate-100'
              : 'border-slate-200 text-slate-500 hover:bg-slate-50'
              }`}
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
      </AssignmentModal>
    </div>
  )
}