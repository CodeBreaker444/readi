import { Badge } from '@/components/organization/ChecklistUi'
import { FeatureGate } from '@/components/permissions/FeatureGate'
import { Checklist } from '@/config/types/checklist'
import { ColumnDef } from '@tanstack/react-table'
import { Pencil, Play, Trash2 } from 'lucide-react'
import { formatDateInTz } from '@/lib/utils'

export const getColumns = (
  isDark: boolean,
  onEdit: (item: Checklist) => void,
  onPreview: (item: Checklist) => void,
  onDelete: (item: Checklist) => void,
  timezone?: string,
): ColumnDef<Checklist>[] => [
  {
    accessorKey: 'checklist_code',
    header: 'Code',
    cell: ({ row }) => (
      <span className={`inline-block px-2.5 py-1 rounded-md text-xs font-mono font-semibold ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
        {row.original.checklist_code}
      </span>
    ),
  },
  {
    accessorKey: 'checklist_desc',
    header: 'Description',
    cell: ({ row }) => (
      <div className={`max-w-xs truncate ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
        {row.original.checklist_desc}
      </div>
    ),
  },
  {
    accessorKey: 'checklist_ver',
    header: 'Ver',
    cell: ({ row }) => <span className="font-mono text-xs italic">v{row.original.checklist_ver ?? '1.0'}</span>,
  },
  {
    accessorKey: 'checklist_active',
    header: 'Status',
    cell: ({ row }) => <Badge active={row.original.checklist_active} />,
  },
  {
    accessorKey: 'updated_at',
    header: 'Last Updated',
    cell: ({ row }) => (
      <span className="text-xs">
        {row.original.updated_at ? formatDateInTz(row.original.updated_at, timezone) : '—'}
      </span>
    ),
  },
  {
    id: 'actions',
    header: 'Actions',
    cell: ({ row }) => {
      const c = row.original
      return (
        <div className="flex items-center gap-1.5">
          <FeatureGate feature="org_checklist" require="edit">
            <button
              onClick={() => onEdit(c)}
              className="cursor-pointer p-1.5 rounded-lg transition-colors text-blue-600 hover:bg-blue-500/10 dark:text-blue-400 dark:hover:bg-blue-500/15"
            >
              <Pencil size={14} />
            </button>
          </FeatureGate>
          <button
            onClick={() => onPreview(c)}
            className="cursor-pointer p-1.5 rounded-lg transition-colors text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400 dark:hover:bg-emerald-500/15"
          >
            <Play size={14} />
          </button>
          <FeatureGate feature="org_checklist" require="delete">
            <button
              onClick={() => onDelete(c)}
              className="cursor-pointer p-1.5 rounded-lg transition-colors text-rose-600 hover:bg-rose-500/10 dark:text-rose-400 dark:hover:bg-rose-500/15"
            >
              <Trash2 size={14} />
            </button>
          </FeatureGate>
        </div>
      )
    },
  },
]