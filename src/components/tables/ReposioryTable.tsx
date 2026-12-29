'use client';

import { useAuthorization } from '@/components/authorization/AuthorizationProvider';
import type { DocType, RepositoryDocument } from '@/config/types/repository';
import {
    ColumnFiltersState,
    flexRender,
    getCoreRowModel,
    getFilteredRowModel,
    getPaginationRowModel,
    getSortedRowModel,
    SortingState,
    useReactTable,
} from '@tanstack/react-table';
import axios from 'axios';
import { FilterX, Plus, RotateCcw, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import DocumentFormModal from '../document-repository/DocumentModal';
import HistoryModal from '../document-repository/HistoryModal';
import { FeatureGate } from '../permissions/FeatureGate';
import ExportButtons from '../system/ExportButtons';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../ui/alert-dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import { useTheme } from '../useTheme';
import { getRepositoryColumns } from './DocumentColumn';
import { TablePagination } from './Pagination';

const AREA_OPTIONS = [
    'BOARD', 'COMPLIANCE', 'DATACONTROLLER', 'MAINTENANCE',
    'OPERATION', 'SAFETY', 'SECURITY', 'TRAINING', 'VENDOR',
];


export default function RepositoryTable() {
    const { t } = useTranslation();
    const { isDark } = useTheme()
    const { requireAuthorization } = useAuthorization();
    const [documents, setDocuments] = useState<RepositoryDocument[]>([]);
    const [docTypes, setDocTypes] = useState<DocType[]>([]);
    const [statusOptions, setStatusOptions] = useState<string[]>([]);
    const [loading, setLoading] = useState(true);

    const [searchText, setSearchText] = useState('');
    const [filterArea, setFilterArea] = useState('all');
    const [filterStatus, setFilterStatus] = useState('all');
    const [filterConfidentiality, setFilterConfidentiality] = useState('all');

    const [sorting, setSorting] = useState<SortingState>([]);
    const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);

    const [formOpen, setFormOpen] = useState(false);
    const [editDoc, setEditDoc] = useState<RepositoryDocument | null>(null);
    const [histOpen, setHistOpen] = useState(false);
    const [histDoc, setHistDoc] = useState<RepositoryDocument | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<RepositoryDocument | null>(null);

    const loadDocTypes = useCallback(() => {
        axios.post(`/api/document/type-list`)
            .then((res) => setDocTypes(res.data.items))
            .catch(console.error);
    }, []);

    useEffect(() => { loadDocTypes(); }, [loadDocTypes]);

    const loadDocuments = useCallback(async () => {
        setLoading(true);
        try {
            const { data } = await axios.post(
                `/api/document/list`,
                {
                    area: filterArea === 'all' ? undefined : filterArea,
                    status: filterStatus === 'all' ? undefined : filterStatus,
                    confidentiality: filterConfidentiality === 'all' ? undefined : filterConfidentiality,
                    search: searchText || undefined,
                }
            );
            setDocuments(data.items);
            setStatusOptions(data.filters.status);
        } catch (e) {
            console.error(e);
        } finally {
            setLoading(false);
        }
    }, [filterArea, filterStatus, filterConfidentiality, searchText]);

    useEffect(() => {
        const t = setTimeout(loadDocuments, 300);
        return () => clearTimeout(t);
    }, [loadDocuments]);

    const handleEdit = useCallback((doc: RepositoryDocument) => {
        setEditDoc(doc);
        setFormOpen(true);
    }, []);



    const confirmDelete = useCallback(async () => {
        if (!deleteTarget) return;

        try {
            await requireAuthorization({
                actionType: 'delete',
                entityType: 'document',
                entityId: String(deleteTarget.document_id),
                label: `Delete Document: ${deleteTarget.title}`,
            });
        } catch {
            return;
        }

        try {
            await axios.post(`/api/document/delete`, {
                document_id: deleteTarget.document_id,
            });

            setDocuments((prev) => prev.filter((d) => d.document_id !== deleteTarget.document_id));
            toast.success(t('repository.toast.deleteSuccess'));
        } catch (e) {
            console.error(e);
            toast.error(t('repository.toast.deleteError'));
        } finally {
            setDeleteTarget(null);
        }
    }, [deleteTarget, t, requireAuthorization]);

    const handleHistory = useCallback((doc: RepositoryDocument) => {
        setHistDoc(doc);
        setHistOpen(true);
    }, []);

    const handleDeleteTrigger = useCallback((doc: RepositoryDocument) => {
        setDeleteTarget(doc);
    }, []);

    const handleDownload = useCallback(async (doc: RepositoryDocument) => {
        if (!doc.rev_id) return;
        try {
            const { data } = await axios.post('/api/document/presign-download', { rev_id: doc.rev_id });
            if (!data?.url) throw new Error(t('repository.toast.noDownloadUrl'));
            window.location.href = data.url;
        } catch (e: any) {
            toast.error(e?.response?.data?.error ?? t('repository.toast.downloadFailed'));
        }
    }, [t]);

    const columns = useMemo(
        () => getRepositoryColumns({
            t,
            onEdit: handleEdit,
            onDelete: handleDeleteTrigger,
            onHistory: handleHistory,
            onDownload: handleDownload,
        }),
        [t, handleEdit, handleDeleteTrigger, handleHistory, handleDownload]
    );
    const table = useReactTable({
        data: documents,
        columns,
        state: { sorting, columnFilters },
        onSortingChange: setSorting,
        onColumnFiltersChange: setColumnFilters,
        getCoreRowModel: getCoreRowModel(),
        getSortedRowModel: getSortedRowModel(),
        getFilteredRowModel: getFilteredRowModel(),
        getPaginationRowModel: getPaginationRowModel(),
        initialState: { pagination: { pageSize: 8 } },
    });

    function resetFilters() {
        setSearchText('');
        setFilterArea('all');
        setFilterStatus('all');
        setFilterConfidentiality('all');
    }

    return (
        <div className={`flex flex-col min-h-screen w-full ${isDark ? 'bg-slate-950' : 'bg-gray-50'}`}>

            <div className={`sticky top-0 z-30 backdrop-blur-md w-full px-6 py-4 transition-colors
    ${isDark
                    ? 'bg-[#0c0f1a] border-b border-slate-800 text-slate-100'
                    : 'bg-white/80 border-b border-gray-200 text-slate-900 shadow-[0_1px_3px_rgba(0,0,0,0.06)]'
                }`}>
                <div className="mx-auto max-w-[1800px] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <div className="w-1 h-6 rounded-full bg-violet-600" />
                        <div>
                            <h1 className={`font-semibold text-base tracking-tight ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>
                                {t('repository.title')}
                            </h1>
                            <p className={`text-xs ${isDark ? 'text-slate-500' : 'text-gray-400'}`}>
                                {t('repository.subtitle')}
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center gap-3">
                        <FeatureGate feature="document_repository" require="create">
                            <Button
                                onClick={() => { setEditDoc(null); setFormOpen(true); }}
                                className="h-8 gap-1.5 text-xs bg-violet-600 hover:bg-violet-500 text-white border-none shadow-sm shadow-violet-500/20"
                            >
                                <Plus className="h-3.5 w-3.5" />
                                {t('repository.newDocument')}
                            </Button>
                        </FeatureGate>
                    </div>
                </div>
            </div>

            <div className="w-full px-6 pt-8 pb-8 mx-auto max-w-[1800px] space-y-6">

                <div className={`rounded-xl border p-4 shadow-sm
      ${isDark ? 'bg-[#0c0f1a] border-slate-800' : 'bg-white border-gray-200'}`}>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
                        <div className="relative lg:col-span-2">
                            <Search className={`absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2
            ${isDark ? 'text-slate-500' : 'text-gray-400'}`} />
                            <Input
                                value={searchText}
                                onChange={(e) => setSearchText(e.target.value)}
                                placeholder={t('repository.searchPlaceholder')}
                                className={`pl-9 text-sm
              ${isDark
                                        ? 'bg-[#0c0f1a] border-slate-800 text-slate-200 placeholder:text-slate-500 focus:border-violet-500/60'
                                        : 'bg-gray-50 border-gray-200 text-gray-900 placeholder:text-gray-400 focus:border-violet-500/60'
                                    }`}
                            />
                        </div>

                        <Select value={filterArea} onValueChange={setFilterArea}>
                            <SelectTrigger className={`text-sm
            ${isDark
                                    ? 'bg-[#0c0f1a] border-slate-800 text-slate-200'
                                    : 'bg-gray-50 border-gray-200 text-gray-700'
                                }`}>
                                <SelectValue placeholder={t('repository.allAreas')} />
                            </SelectTrigger>
                            <SelectContent className={isDark ? 'bg-[#0c0f1a] border-slate-800 text-slate-200' : ''}>
                                <SelectItem value="all">{t('repository.allAreas')}</SelectItem>
                                {AREA_OPTIONS.map((a) => <SelectItem key={a} value={a}>{a}</SelectItem>)}
                            </SelectContent>
                        </Select>

                        <Select value={filterStatus} onValueChange={setFilterStatus}>
                            <SelectTrigger className={`text-sm
            ${isDark
                                    ? 'bg-[#0c0f1a] border-slate-800 text-slate-200'
                                    : 'bg-gray-50 border-gray-200 text-gray-700'
                                }`}>
                                <SelectValue placeholder={t('repository.allStatuses')} />
                            </SelectTrigger>
                            <SelectContent className={isDark ? 'bg-[#0c0f1a] border-slate-800 text-slate-200' : ''}>
                                <SelectItem value="all">{t('repository.allStatuses')}</SelectItem>
                                {statusOptions.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                            </SelectContent>
                        </Select>

                        <Select value={filterConfidentiality} onValueChange={setFilterConfidentiality}>
                            <SelectTrigger className={`text-sm
            ${isDark
                                    ? 'bg-[#0c0f1a] border-slate-800 text-slate-200'
                                    : 'bg-gray-50 border-gray-200 text-gray-700'
                                }`}>
                                <SelectValue placeholder={t('repository.allConfidentiality')} />
                            </SelectTrigger>
                            <SelectContent className={isDark ? 'bg-[#0c0f1a] border-slate-800 text-slate-200' : ''}>
                                <SelectItem value="all">{t('repository.allConfidentiality')}</SelectItem>
                                <SelectItem value="PUBLIC">{t('repository.confidentiality.PUBLIC')}</SelectItem>
                                <SelectItem value="INTERNAL">{t('repository.confidentiality.INTERNAL')}</SelectItem>
                                <SelectItem value="CONFIDENTIAL">{t('repository.confidentiality.CONFIDENTIAL')}</SelectItem>
                                <SelectItem value="RESTRICTED">{t('repository.confidentiality.RESTRICTED')}</SelectItem>
                            </SelectContent>
                        </Select>

                        <Button
                            variant="outline"
                            onClick={resetFilters}
                            className={`gap-2 text-xs h-9
            ${isDark
                                    ? 'border-slate-800 bg-[#0c0f1a] text-slate-300 hover:bg-slate-700 hover:text-slate-100'
                                    : 'border-gray-200 text-gray-500 hover:bg-gray-50 hover:text-gray-700'
                                }`}
                        >
                            <RotateCcw className="h-4 w-4" /> {t('repository.reset')}
                        </Button>
                    </div>
                </div>

                <div className={`rounded-xl border shadow-sm overflow-hidden
      ${isDark ? 'bg-[#0c0f1a] border-slate-800' : 'bg-white border-gray-200'}`}>
                    <div className="overflow-x-auto">
                    <Table>
                        <TableHeader className={isDark ? 'bg-slate-900' : 'bg-slate-50'}>
                            {table.getHeaderGroups().map((hg) => (
                                <TableRow key={hg.id} className={`${isDark ? 'border-slate-800' : 'border-gray-100'} hover:bg-transparent`}>
                                    {hg.headers.map((header) => (
                                        <TableHead
                                            key={header.id}
                                            style={{ width: header.getSize() }}
                                            className={`px-2.5 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider
                    ${isDark ? 'text-slate-500' : 'text-gray-400'}`}
                                        >
                                            {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                                        </TableHead>
                                    ))}
                                </TableRow>
                            ))}
                        </TableHeader>

                        <TableBody>
                            {loading ? (
                                Array.from({ length: 8 }).map((_, rowIndex) => (
                                    <TableRow key={`skeleton-row-${rowIndex}`}
                                        className={isDark ? 'border-slate-800' : 'border-gray-50'}>
                                        {columns.map((_, cellIndex) => (
                                            <TableCell key={`skeleton-cell-${cellIndex}`}>
                                                <div className={`h-3 rounded animate-pulse ${isDark ? 'bg-slate-800' : 'bg-gray-100'}`} />
                                            </TableCell>
                                        ))}
                                    </TableRow>
                                ))
                            ) : table.getRowModel().rows.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={columns.length} className="h-72 text-center">
                                        <div className={`flex flex-col items-center justify-center gap-2
                  ${isDark ? 'text-slate-500' : 'text-gray-400'}`}>
                                            <FilterX className="h-10 w-10 opacity-20" />
                                            <p className="text-sm">{t('repository.noDocuments')}</p>
                                        </div>
                                    </TableCell>
                                </TableRow>
                            ) : (
                                table.getRowModel().rows.map((row) => {
                                  const isNonOp = row.original.tool_status === 'NOT_OPERATIONAL';
                                  return (
                                    <TableRow
                                        key={row.id}
                                        className={`transition-colors
                  ${isNonOp ? 'opacity-50' : ''}
                  ${isDark
                                                ? 'border-slate-800 hover:bg-slate-700/20'
                                                : 'border-gray-50 hover:bg-gray-50/80'
                                            }`}
                                    >
                                        {row.getVisibleCells().map((cell) => (
                                            <TableCell key={cell.id} className={`px-2.5 py-3 text-xs
                    ${isDark ? 'text-slate-300' : 'text-gray-700'}`}>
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
                </div>

                <div className="flex items-center justify-between gap-3">
                    <ExportButtons
                        filename="Document_Repository"
                        headers={[
                            t('repository.columns.code'),
                            t('repository.columns.title'),
                            t('repository.columns.type'),
                            t('repository.columns.area'),
                            t('repository.columns.status'),
                            t('repository.columns.version'),
                            t('repository.columns.effectiveDate'),
                            t('repository.columns.expiryDate'),
                            t('repository.columns.fileName'),
                        ]}
                        rows={documents.map((doc) => [
                            doc.doc_code ?? '',
                            doc.title ?? '',
                            doc.type_name ?? '',
                            doc.doc_area ?? '',
                            doc.status ?? '',
                            doc.version_label ?? '',
                            doc.effective_date ?? '',
                            doc.expiry_date ?? '',
                            doc.file_name ?? '',
                        ])}
                    />
                    <TablePagination table={table} />
                </div>
            </div>

            <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
                <AlertDialogContent className={`${isDark ? 'bg-[#0c0f1a] border-slate-800 text-slate-100' : 'bg-white border-gray-200'}`}>
                    <AlertDialogHeader>
                        <AlertDialogTitle className={isDark ? 'text-slate-100' : 'text-gray-900'}>
                            {t('repository.deleteTitle')}
                        </AlertDialogTitle>
                        <AlertDialogDescription className={isDark ? 'text-slate-400' : 'text-gray-500'}>
                            {t('repository.deleteDescriptionPrefix')}{' '}
                            <span className={`font-semibold ${isDark ? 'text-slate-200' : 'text-gray-900'}`}>
                                "{deleteTarget?.title}"
                            </span>{' '}
                            {t('repository.deleteDescriptionSuffix')}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel className={isDark
                            ? 'bg-[#0c0f1a] border-slate-800 text-slate-200 hover:bg-slate-700'
                            : 'border-gray-200 text-gray-700 hover:bg-gray-50'}>
                            {t('common.cancel')}
                        </AlertDialogCancel>
                        <AlertDialogAction
                            onClick={confirmDelete}
                            className="bg-red-600 text-white hover:bg-red-700"
                        >
                            {t('repository.deleteDocument')}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <DocumentFormModal
                open={formOpen}
                onClose={() => setFormOpen(false)}
                onSaved={loadDocuments}
                docTypes={docTypes}
                onTypesReload={loadDocTypes}
                document={editDoc}
            />
            <HistoryModal
                open={histOpen}
                onClose={() => setHistOpen(false)}
                document={histDoc}
            />
        </div>
    );
}