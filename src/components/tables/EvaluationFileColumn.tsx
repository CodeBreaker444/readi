'use client';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { EvaluationFile } from '@/config/types/evaluation';
import { cn } from '@/lib/utils';
import { ColumnDef } from '@tanstack/react-table';
import { Download, FileWarning, Trash2 } from 'lucide-react';

export const getEvaluationFileColumns = (
  evaluationId: number,
  onDelete?: (file: EvaluationFile) => void,
  canDelete: boolean = true,
  isDark: boolean = false,
): ColumnDef<EvaluationFile>[] => [
  {
    accessorKey: 'evaluation_file_id',
    header: () => <span className={cn("text-xs font-semibold", isDark ? "text-slate-400" : "text-slate-500")}>#</span>,
    cell: ({ getValue }) => (
      <span className={cn("font-mono text-xs", isDark ? "text-slate-400" : "text-slate-400")}>{getValue() as number}</span>
    ),
    size: 48,
  },
  {
    accessorKey: 'evaluation_file_filename',
    header: () => <span className={cn("text-xs font-semibold", isDark ? "text-slate-400" : "text-slate-500")}>Filename</span>,
    cell: ({ row }) => {
      const file = row.original;
      const url = file.download_url;

      if (!url) {
        return (
          <span className="text-xs text-slate-400 flex items-center gap-1">
            <FileWarning className="w-3 h-3 shrink-0" />
            {file.evaluation_file_filename}
          </span>
        );
      }

      return (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className={cn("text-xs hover:underline flex items-center gap-1", isDark ? "text-sky-400 hover:text-sky-300" : "text-blue-600")}
        >
          <Download className="w-3 h-3 shrink-0" />
          {file.evaluation_file_filename}
        </a>
      );
    },
  },
  {
    accessorKey: 'evaluation_file_desc',
    header: () => <span className={cn("text-xs font-semibold", isDark ? "text-slate-400" : "text-slate-500")}>Description</span>,
    cell: ({ getValue }) => (
      <span className={cn("text-xs", isDark ? "text-slate-300" : "text-slate-600")}>{(getValue() as string) || '—'}</span>
    ),
  },
  {
    accessorKey: 'evaluation_file_ver',
    header: () => <span className={cn("text-xs font-semibold", isDark ? "text-slate-400" : "text-slate-500")}>Version</span>,
    cell: ({ getValue }) => (
      <span className={cn("font-mono text-xs", isDark && "text-slate-300")}>v{getValue() as string}</span>
    ),
    size: 80,
  },
  {
    accessorKey: 'last_update',
    header: () => <span className={cn("text-xs font-semibold", isDark ? "text-slate-400" : "text-slate-500")}>Modified</span>,
    cell: ({ getValue }) => {
      const val = getValue() as string;
      return (
        <span className={cn("text-xs font-mono", isDark ? "text-slate-400" : "text-slate-400")}>
          {val ? new Date(val).toLocaleDateString() : '—'}
        </span>
      );
    },
    size: 100,
  },
  {
    id: 'actions',
    size: 48,
    cell: ({ row }) => {
      const file = row.original;
      if (!onDelete || !canDelete) return null;
      return (
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className={cn("h-6 w-6 text-red-500", isDark ? "hover:text-red-300 hover:bg-red-500/15" : "hover:text-red-700 hover:bg-red-50")}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete file?</AlertDialogTitle>
              <AlertDialogDescription>
                Delete <strong>{file.evaluation_file_filename}</strong>? This
                cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => onDelete(file)}
                className="bg-red-600 hover:bg-red-700"
              >
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      );
    },
  },
];