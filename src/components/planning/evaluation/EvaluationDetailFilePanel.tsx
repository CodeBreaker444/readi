'use client';

import {
  flexRender,
  getCoreRowModel,
  useReactTable,
} from '@tanstack/react-table';
import axios from 'axios';
import { getRequestErrorMessage } from '@/lib/api-error-message';
import { FileText, Loader2, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { useAuthorization } from '@/components/authorization/AuthorizationProvider';
import { FeatureGate } from '@/components/permissions/FeatureGate';
import { usePermissions } from '@/components/permissions/PermissionsProvider';
import { getEvaluationFileColumns } from '@/components/tables/EvaluationFileColumn';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
import { EvaluationFile } from '@/config/types/evaluation';
import { cn } from '@/lib/utils';

interface Props {
  evaluationId: number;
  clientId: number;
}

export function EvaluationDetailFilePanel({ evaluationId, clientId }: Props) {
  const [files, setFiles] = useState<EvaluationFile[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const { t } = useTranslation();
  const { isDark } = useTheme();
  const fieldCls = isDark ? 'bg-slate-950 border-slate-600 text-slate-100 placeholder:text-slate-300 file:text-slate-200 focus-visible:border-violet-500 focus-visible:ring-violet-500/40' : '';
  const labelCls = cn('text-xs', isDark ? 'text-slate-300' : '');
  const { requireAuthorization } = useAuthorization();
  const { canDelete } = usePermissions();
  const userCanDeleteFile = canDelete('planning_evaluation');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const descRef = useRef<HTMLInputElement>(null);
  const verRef = useRef<HTMLInputElement>(null);

  async function fetchFiles() {
    if (evaluationId <= 0) return;
    try {
      setIsLoading(true);
      const res = await axios.get(`/api/evaluation/${evaluationId}/files`);
      setFiles(res.data.data ?? []);
    } catch {
      toast.error(t('planning.files.loadError'));
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    fetchFiles();
  }, [evaluationId]);

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    const file = fileInputRef.current?.files?.[0];
    if (!file) return toast.error(t('planning.files.selectFileError'));

    const fd = new FormData();
    fd.append('evaluation_file', file);
    fd.append('evaluation_file_desc', descRef.current?.value ?? '');
    fd.append('evaluation_file_ver', verRef.current?.value ?? '1.0');
    fd.append('fk_client_id', String(clientId));

    try {
      setIsUploading(true);
      await axios.post(`/api/evaluation/${evaluationId}/files`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      toast.success(t('planning.files.uploadSuccess'));
      fetchFiles();
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (descRef.current) descRef.current.value = '';
    } catch {
      toast.error(t('planning.files.uploadFailed'));
    } finally {
      setIsUploading(false);
    }
  }

  async function handleDelete(file: EvaluationFile) {
    try {
      await requireAuthorization({
        actionType: 'delete',
        entityType: 'evaluation_file',
        entityId: String(file.evaluation_file_id),
        label: `Delete File: ${file.evaluation_file_filename ?? `#${file.evaluation_file_id}`}`,
      });
    } catch {
      return;
    }

    try {
      await axios.delete(
        `/api/evaluation/${evaluationId}/files?fileId=${file.evaluation_file_id}`,
      );
      toast.success(t('planning.files.deleteSuccess'));
      setFiles((prev) =>
        prev.filter((f) => f.evaluation_file_id !== file.evaluation_file_id),
      );
    } catch (err) {
      toast.error(getRequestErrorMessage(err, t('planning.files.deleteFailed')));
    }
  }

  const columns = useMemo(
    () => getEvaluationFileColumns(evaluationId, handleDelete, userCanDeleteFile, isDark),
    [evaluationId, userCanDeleteFile, isDark],
  );

  const table = useReactTable({
    data: files,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <FileText className="h-4 w-4 text-slate-400" />
        <h3 className={cn("text-sm font-semibold", isDark ? "text-slate-100" : "text-slate-700")}>
          {t('planning.files.evaluationDocs')}
        </h3>
        <Badge variant="secondary" className={cn("text-xs", isDark && "bg-slate-800 text-slate-200")}>
          {files.length}
        </Badge>
      </div>

      <div className={cn("rounded-md border overflow-hidden", isDark ? "border-slate-600 bg-slate-950" : "border-slate-200")}>
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((hg) => (
              <TableRow key={hg.id} className={isDark ? "bg-slate-950 hover:bg-slate-900 border-slate-800" : "bg-slate-50 hover:bg-slate-50"}>
                {hg.headers.map((header) => (
                  <TableHead key={header.id} className={cn("text-xs h-8 px-3", isDark && "text-slate-400")}>
                    {flexRender(
                      header.column.columnDef.header,
                      header.getContext(),
                    )}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {isLoading ? (
              Array.from({ length: 3 }).map((_, i) => (
                <TableRow key={i} className={isDark ? "border-slate-800" : ""}>
                  {columns.map((_, j) => (
                    <TableCell key={j} className="px-3 py-2">
                      <Skeleton className={cn("h-3 w-full", isDark && "bg-slate-800")} />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : files.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={columns.length}
                  className={cn("text-center text-xs py-8", isDark ? "text-slate-400" : "text-slate-400")}
                >
                  {t('planning.files.noFiles')}
                </TableCell>
              </TableRow>
            ) : (
              table.getRowModel().rows.map((row) => (
                <TableRow key={row.id} className={isDark ? "border-slate-800 hover:bg-slate-800" : "hover:bg-slate-50/50"}>
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id} className={cn("px-3 py-2", isDark && "text-slate-300")}>
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext(),
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <FeatureGate feature="planning_evaluation" require="edit">
      <form
        onSubmit={handleUpload}
        className={cn("border border-dashed rounded-lg p-4", isDark ? "border-slate-500" : "border-slate-300")}
      >
        <p className={cn("text-xs font-medium mb-3", isDark ? "text-slate-300" : "text-slate-500")}>
          {t('planning.files.uploadNew')}
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div className="space-y-1">
            <Label className={labelCls}>{t('planning.files.description')}</Label>
            <Input
              ref={descRef}
              placeholder={t('planning.files.filePlaceholder')}
              className={cn("h-8 text-xs", fieldCls)}
            />
          </div>
          <div className="space-y-1">
            <Label className={labelCls}>{t('planning.files.version')}</Label>
            <Input
              ref={verRef}
              defaultValue="1.0"
              placeholder="1.0"
              className={cn("h-8 text-xs", fieldCls)}
            />
          </div>
          <div className="space-y-1">
            <Label className={labelCls}>{t('planning.files.file')}</Label>
            <Input ref={fileInputRef} type="file" className={cn("h-8 text-xs", fieldCls)} />
          </div>
          <Button
            type="submit"
            size="sm"
            disabled={isUploading}
            className="gap-1.5 h-8 bg-violet-600 hover:bg-violet-700 cursor-pointer text-white"
          >
            {isUploading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            {t('planning.files.upload')}
          </Button>
        </div>
      </form>
      </FeatureGate>
    </div>
  );
}