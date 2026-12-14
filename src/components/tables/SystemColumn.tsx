import { FeatureGate } from '@/components/permissions/FeatureGate';
import { SystemFile } from '@/components/system/FilesDownloadModal';
import { SystemCell } from '@/components/tables/SystemCell';
import { Button } from '@/components/ui/button';
import { getComponentExpiryInfo } from '@/lib/system/component-expiry';
import { ColumnDef } from '@tanstack/react-table';
import { FileDown, Paperclip } from 'lucide-react';

export interface DroneToolData {
    tool_id: number;
    tool_code: string;
    tool_desc?: string | null;
    client_name: string;
    tool_status: string;
    tot_mission: number;
    tot_flown_time: number;
    tot_flown_meter: number;
    active: string;
    files: SystemFile[];
    file_count: number;
    file_download_url?: string | null;
}

interface ColumnActions {
    onView: (toolId: number) => void;
    onDelete: (toolId: number) => void;
    onEditSystem: (tool: DroneToolData) => void;
    onViewFiles: (tool: DroneToolData) => void;
    isDark: boolean;
}


export const systemCreateColumns = ({
    onView,
    onDelete,
    onEditSystem,
    onViewFiles,
    isDark,
}: ColumnActions): ColumnDef<DroneToolData>[] => {
    const textClass = isDark ? 'text-gray-200' : 'text-black';

    return [
        {
            header: () => <span className={isDark ? 'text-gray-100' : ''}>System</span>,
            accessorKey: 'tool_code',
            cell: ({ getValue, row }) => (
                <SystemCell code={getValue() as string} name={row.original.tool_desc} size="lg" />
            ),
        },
        {
            header: () => <span className={isDark ? 'text-gray-100' : ''}>Client</span>,
            accessorKey: 'client_name',
            cell: ({ getValue }) => (
                <span className={textClass}>{getValue() as string}</span>
            ),
        },
        {
            header: () => <span className={isDark ? 'text-gray-100' : ''}>Status</span>,
            accessorKey: 'tool_status',
            cell: ({ row }) => {
                const status = row.original.tool_status;
                const statusStyles: Record<string, string> = {
                    OPERATIONAL: isDark
                        ? 'bg-green-500/20 text-green-300 border border-green-500/50 font-semibold'
                        : 'bg-green-100 text-green-800',
                    MAINTENANCE: isDark
                        ? 'bg-yellow-500/20 text-yellow-300 border border-yellow-500/50 font-semibold'
                        : 'bg-yellow-100 text-yellow-800',
                    NOT_OPERATIONAL: isDark
                        ? 'bg-red-500/20 text-red-300 border border-red-500/50 font-semibold'
                        : 'bg-red-100 text-red-800',
                };
                return (
                    <span
                        className={`px-2 py-1 rounded text-xs font-medium ${statusStyles[status] || 'bg-gray-100 text-gray-800'
                            }`}
                    >
                        {status}
                    </span>
                );
            },
        },
        {
            header: () => (
                <span className={isDark ? 'text-gray-100' : ''}>Total Missions</span>
            ),
            accessorKey: 'tot_mission',
            cell: ({ getValue }) => (
                <span className={textClass}>{getValue() as number}</span>
            ),
        },
        {
            header: () => <span className={isDark ? 'text-gray-100' : ''}>Active</span>,
            accessorKey: 'active',
            cell: ({ row }) => {
                const isActive = row.original.active === 'Y';
                const activeClass = isDark
                    ? isActive
                        ? 'bg-green-500/20 text-green-300 border border-green-500/50 font-semibold'
                        : 'bg-red-500/20 text-red-300 border border-red-500/50 font-semibold'
                    : isActive
                        ? 'bg-green-100 text-green-800'
                        : 'bg-red-100 text-red-800';
                return (
                    <span
                        className={`px-2 py-1 rounded text-xs font-medium ${activeClass}`}
                    >
                        {isActive ? 'Yes' : 'No'}
                    </span>
                );
            },
        },

        {
            id: 'files',
            header: () => <span className={isDark ? 'text-gray-100' : ''}>Files</span>,
            cell: ({ row }) => {
                const count = row.original.file_count ?? 0;
                const hasFiles = count > 0;

                return (
                    <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onViewFiles(row.original)}
                        className={`h-7 px-2.5 text-xs gap-1.5 ${isDark
                                ? 'border-white/[0.08] text-slate-300 hover:bg-white/[0.06]'
                                : hasFiles
                                    ? 'border-violet-200 text-violet-700 bg-violet-50 hover:bg-violet-100'
                                    : 'border-gray-200 text-gray-400'
                            }`}
                    >
                        {hasFiles ? (
                            <FileDown className="w-3 h-3" />
                        ) : (
                            <Paperclip className="w-3 h-3 opacity-40" />
                        )}
                        {hasFiles ? (
                            <>
                                Files{' '}
                                <span
                                    className={`inline-flex items-center justify-center rounded-full w-4 h-4 text-[10px] font-semibold ${isDark
                                            ? 'bg-white/[0.10] text-slate-200'
                                            : 'bg-violet-200 text-violet-800'
                                        }`}
                                >
                                    {count}
                                </span>
                            </>
                        ) : (
                            'No files'
                        )}
                    </Button>
                );
            },
        },

        {
            id: 'actions',
            header: () => (
                <span className={isDark ? 'text-gray-100' : ''}>Actions</span>
            ),
            cell: ({ row }) => (
                <div className="flex gap-2">
                    <Button
                        size="sm"
                        variant="outline"
                        className={
                            isDark
                                ? 'border-gray-700 text-gray-300 hover:bg-gray-800'
                                : ''
                        }
                        onClick={() => onView(row.original.tool_id)}
                    >
                        View
                    </Button>

                    <FeatureGate feature="systems_manage" require="edit">
                        <Button
                            size="sm"
                            variant="outline"
                            className={
                                isDark
                                    ? 'border-gray-700 text-gray-300 hover:bg-gray-800'
                                    : ''
                            }
                            onClick={() => onEditSystem(row.original)}
                        >
                            Edit
                        </Button>
                    </FeatureGate>
                    <FeatureGate feature="systems_manage" require="delete">
                        <Button
                            size="sm"
                            variant="destructive"
                            className="dark:bg-red-500/20 dark:text-red-300 dark:border dark:border-red-500/50 dark:hover:bg-red-500/30"
                            onClick={() => onDelete(row.original.tool_id)}
                        >
                            Delete
                        </Button>
                    </FeatureGate>
                </div>
            ),
        },
    ];
};


interface ModelColumnProps {
    isDark: boolean;
    t: (key: string) => string;
    onEdit: (id: number) => void;
    onDelete: (id: number, name: string) => void;
}

export const getModelColumns = ({ isDark, t, onEdit, onDelete }: ModelColumnProps): ColumnDef<any>[] => {
    const text = isDark ? 'text-gray-200' : 'text-black';
    const hd = isDark ? 'text-gray-100' : '';

    return [
        {
            header: () => <span className={hd}>{t('systems.manage.columns.model.manufacturer')}</span>,
            accessorKey: 'factory_type',
            cell: ({ getValue }) => <span className={text}>{getValue() as string}</span>,
        },
        {
            header: () => <span className={hd}>{t('systems.manage.columns.model.modelCode')}</span>,
            accessorKey: 'factory_serie',
            cell: ({ getValue }) => <span className={text}>{getValue() as string}</span>,
        },
        {
            header: () => <span className={hd}>{t('systems.manage.columns.model.modelName')}</span>,
            accessorKey: 'factory_model',
            cell: ({ getValue }) => <span className={text}>{getValue() as string}</span>,
        },
        {
            header: () => <span className={hd}>{t('systems.manage.columns.model.maintenanceType')}</span>,
            accessorKey: 'maintenance_cycle',
            cell: ({ getValue }) => {
                const val = getValue() as string | null;
                if (!val || val === 'NONE') return <span className="text-slate-400 text-xs">—</span>;
                const key = `systems.components.common.maintenanceCycle.${val.toLowerCase()}`;
                const label = t(key);
                return (
                    <span className={`px-2 py-0.5 rounded text-xs font-medium ${isDark ? 'bg-white/[0.06] text-slate-300' : 'bg-slate-100 text-slate-600'}`}>
                        {label === key ? val : label}
                    </span>
                );
            },
        },
        {
            header: () => <span className={hd}>{t('systems.manage.columns.model.maintenanceLimits')}</span>,
            id: 'maintenance_limits',
            cell: ({ row }) => {
                const { maintenance_cycle_hour: h, maintenance_cycle_day: d, maintenance_cycle_flight: f } = row.original;
                const parts = [
                    h != null && `${h} h`,
                    d != null && `${d} d`,
                    f != null && `${f} fl`,
                ].filter(Boolean);
                return parts.length
                    ? <span className={`text-xs ${text}`}>{parts.join(' / ')}</span>
                    : <span className="text-slate-400 text-xs">—</span>;
            },
        },
        {
            header: () => <span className={hd}>{t('systems.manage.columns.model.type')}</span>,
            accessorKey: 'model_type',
            cell: ({ getValue }) => {
                const val = getValue() as string;
                return val ? (
                    <span className={`px-2 py-0.5 rounded text-xs font-medium ${isDark ? 'bg-white/[0.06] text-slate-300' : 'bg-slate-100 text-slate-600'}`}>{val}</span>
                ) : <span className="text-slate-400 text-xs">—</span>;
            },
        },
        {
            header: () => <span className={hd}>{t('systems.manage.columns.model.active')}</span>,
            accessorKey: 'model_active',
            cell: ({ getValue }) => {
                const isActive = (getValue() as string) === 'Y';
                return (
                    <span className={`px-2 py-0.5 rounded text-xs font-medium ${isActive
                        ? isDark ? 'bg-green-500/20 text-green-300 border border-green-500/50 font-semibold' : 'bg-green-100 text-green-800'
                        : isDark ? 'bg-red-500/20 text-red-300 border border-red-500/50 font-semibold' : 'bg-red-100 text-red-800'
                    }`}>
                        {isActive ? t('systems.manage.columns.model.yes') : t('systems.manage.columns.model.no')}
                    </span>
                );
            },
        },
        {
            id: 'actions',
            header: () => <span className={hd}>{t('systems.manage.columns.model.actions')}</span>,
            cell: ({ row }) => (
                <div className="flex gap-2">
                    <FeatureGate feature="systems_manage" require="edit">
                        <Button size="sm" variant="outline"
                            className={isDark ? 'border-gray-700 text-gray-300 hover:bg-gray-800' : ''}
                            onClick={() => onEdit(row.original.tool_model_id)}>
                            {t('systems.manage.columns.model.edit')}
                        </Button>
                    </FeatureGate>
                    <FeatureGate feature="systems_manage" require="delete">
                        <Button size="sm" variant="destructive"
                            className="dark:bg-red-500/20 dark:text-red-300 dark:border dark:border-red-500/50 dark:hover:bg-red-500/30"
                            onClick={() => onDelete(row.original.tool_model_id, `${row.original.factory_type} ${row.original.factory_model}`)}>
                            {t('systems.manage.columns.model.delete')}
                        </Button>
                    </FeatureGate>
                </div>
            ),
        },
    ];
};

interface ComponentColumnProps {
    isDark: boolean;
    t: (key: string) => string;
    toolCodeMap: Record<number, string>;
    modelMap: Record<number, string>;
    onView: (row: any) => void;
    onEdit: (id: number) => void;
    onDelete: (id: number, name: string) => void;
    onLog: (row: any) => void;
}

export const getComponentColumns = ({ isDark, t, toolCodeMap, modelMap, onView, onEdit, onDelete, onLog }: ComponentColumnProps): ColumnDef<any>[] => {
    const text = isDark ? 'text-gray-200' : 'text-black';
    const hd = isDark ? 'text-gray-100' : '';

    return [
        {
            header: () => <span className={hd}>{t('systems.manage.columns.component.type')}</span>,
            accessorKey: 'component_type',
            cell: ({ getValue }) => (
                <span className={`px-2 py-0.5 rounded text-xs font-medium ${isDark ? 'bg-white/[0.06] text-slate-300' : 'bg-slate-100 text-slate-600'}`}>
                    {getValue() as string}
                </span>
            ),
        },
        {
            header: () => <span className={hd}>{t('systems.manage.columns.component.description')}</span>,
            accessorKey: 'component_desc',
            cell: ({ getValue }) => {
                const val = getValue() as string | null;
                return val
                    ? <span className={text}>{val}</span>
                    : <span className={isDark ? 'text-slate-400' : 'text-slate-300'}>—</span>;
            },
        },
        {
            header: () => <span className={hd}>{t('systems.manage.columns.component.code')}</span>,
            accessorKey: 'component_code',
            cell: ({ getValue }) => <span className={text}>{(getValue() as string) || '—'}</span>,
        },
        {
            header: () => <span className={hd}>{t('systems.manage.columns.component.name')}</span>,
            accessorKey: 'component_name',
            cell: ({ getValue }) => <span className={text}>{(getValue() as string) || '—'}</span>,
        },
        {
            header: () => <span className={hd}>{t('systems.manage.columns.component.serialNo')}</span>,
            accessorKey: 'component_sn',
            cell: ({ getValue }) => <span className={text}>{(getValue() as string) || '—'}</span>,
        },
        {
            header: () => <span className={hd}>{t('systems.manage.columns.component.model')}</span>,
            accessorKey: 'fk_tool_model_id',
            cell: ({ getValue }) => {
                const label = modelMap[getValue() as number];
                return label
                    ? <span className={text}>{label}</span>
                    : <span className="text-slate-400 text-xs">—</span>;
            },
        },
        {
            header: () => <span className={hd}>{t('systems.manage.columns.component.system')}</span>,
            accessorKey: 'fk_tool_id',
            cell: ({ row }) => {
                if (row.original.system_detached) return <span className="text-slate-400 text-xs">—</span>;
                const code = toolCodeMap[row.original.fk_tool_id as number];
                return code ? (
                    <span className={`px-2 py-0.5 rounded text-xs font-medium ${isDark ? 'bg-violet-900/40 text-violet-300' : 'bg-violet-50 text-violet-700'}`}>{code}</span>
                ) : <span className="text-slate-400 text-xs">—</span>;
            },
        },
        {
            header: () => <span className={hd}>{t('systems.manage.columns.component.status')}</span>,
            accessorKey: 'component_status',
            cell: ({ getValue }) => {
                const s = getValue() as string;
                const cls: Record<string, string> = {
                    OPERATIONAL: isDark ? 'bg-green-500/20 text-green-300 border border-green-500/50 font-semibold' : 'bg-green-100 text-green-800',
                    MAINTENANCE: isDark ? 'bg-yellow-500/20 text-yellow-300 border border-yellow-500/50 font-semibold' : 'bg-yellow-100 text-yellow-800',
                    NOT_OPERATIONAL: isDark ? 'bg-red-500/20 text-red-300 border border-red-500/50 font-semibold' : 'bg-red-100 text-red-800',
                    DECOMMISSIONED: isDark ? 'bg-slate-500/20 text-slate-300 border border-slate-400/40 font-semibold' : 'bg-gray-100 text-gray-600',
                };
                return <span className={`px-2 py-0.5 rounded text-xs font-medium ${cls[s] || ''}`}>{s}</span>;
            },
        },
        {
            header: () => <span className={hd}>{t('systems.manage.columns.component.expiration')}</span>,
            id: 'expiration',
            cell: ({ row }) => {
                const info = getComponentExpiryInfo(row.original);
                if (info.parts.length === 0) {
                    return <span className={isDark ? 'text-slate-400 text-xs' : 'text-slate-300 text-xs'}>{t('systems.manage.columns.component.noExpiration')}</span>;
                }
                return (
                    <span className={`text-xs ${info.expired ? (isDark ? 'text-red-400 font-medium' : 'text-red-600 font-medium') : text}`}>
                        {info.parts.join(' · ')}
                    </span>
                );
            },
        },
        {
            header: () => <span className={hd}>{t('systems.manage.columns.component.active')}</span>,
            accessorKey: 'component_active',
            cell: ({ getValue }) => {
                const isActive = (getValue() as string) !== 'N';
                return (
                    <span className={`px-2 py-0.5 rounded text-xs font-medium ${isActive
                        ? isDark ? 'bg-green-500/20 text-green-300 border border-green-500/50 font-semibold' : 'bg-green-100 text-green-800'
                        : isDark ? 'bg-red-500/20 text-red-300 border border-red-500/50 font-semibold' : 'bg-red-100 text-red-800'
                    }`}>
                        {isActive ? t('systems.manage.columns.component.yes') : t('systems.manage.columns.component.no')}
                    </span>
                );
            },
        },
        {
            id: 'actions',
            header: () => <span className={hd}>{t('systems.manage.columns.component.actions')}</span>,
            cell: ({ row }) => (
                <div className="flex gap-2">
                    <Button size="sm" variant="outline"
                        className={isDark ? 'border-gray-700 text-gray-300 hover:bg-gray-800' : ''}
                        onClick={() => onView(row.original)}>
                        {t('systems.manage.columns.component.view')}
                    </Button>
                    <FeatureGate feature="systems_manage" require="edit">
                        <Button size="sm" variant="outline"
                            className={isDark ? 'border-gray-700 text-gray-300 hover:bg-gray-800' : ''}
                            onClick={() => onEdit(row.original.tool_component_id)}>
                            {t('systems.manage.columns.component.edit')}
                        </Button>
                    </FeatureGate>
                    <Button size="sm" variant="outline"
                        className={isDark ? 'border-white/[0.08] text-slate-300 hover:bg-white/[0.06]' : 'border-violet-200 text-violet-700 hover:bg-violet-50'}
                        onClick={() => onLog(row.original)}>
                        {t('systems.manage.columns.component.log')}
                    </Button>
                    <FeatureGate feature="systems_manage" require="delete">
                        <Button size="sm" variant="destructive"
                            className="dark:bg-red-500/20 dark:text-red-300 dark:border dark:border-red-500/50 dark:hover:bg-red-500/30"
                            onClick={() => onDelete(
                                row.original.tool_component_id,
                                row.original.component_code || row.original.component_name || `#${row.original.tool_component_id}`
                            )}>
                            {t('systems.manage.columns.component.delete')}
                        </Button>
                    </FeatureGate>
                </div>
            ),
        },
    ];
};