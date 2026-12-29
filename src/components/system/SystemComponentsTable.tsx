'use client';

import { FeatureGate } from '@/components/permissions/FeatureGate';
import { DroneToolData } from '@/components/tables/SystemColumn';
import { SystemCell } from '@/components/tables/SystemCell';
import { TablePagination } from '@/components/tables/Pagination';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useTheme } from '@/components/useTheme';
import { getComponentExpiryInfo } from '@/lib/system/component-expiry';
import { getCoreRowModel, getPaginationRowModel, useReactTable } from '@tanstack/react-table';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { ChevronRight, Copy, Eye, Fence, FileText, GitBranch, Paperclip, Pencil, Plane, ScrollText, Trash2 } from 'lucide-react';
import { Fragment } from 'react';
import { useKeepTablePage } from '@/components/tables/useKeepTablePage';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

function IconAction({ label, onClick, destructive, className, children }: { label: string; onClick: () => void; destructive?: boolean; className?: string; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button size="icon" variant={destructive ? 'destructive' : 'outline'} className={`h-8 w-8 ${destructive ? 'dark:bg-red-500/20 dark:text-red-300 dark:border dark:border-red-500/50 dark:hover:bg-red-500/30' : ''} ${className ?? ''}`} aria-label={label} onClick={onClick}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function formatFlightTime(minutes: number): string {
  if (!minutes) return '0m';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function formatDistance(meters: number): string {
  if (!meters) return '0 m';
  return meters >= 1000 ? `${(meters / 1000).toFixed(2)} km` : `${Math.round(meters)} m`;
}

interface ComponentRow {
  tool_component_id: number;
  fk_tool_id: number | null;
  fk_tool_model_id?: number | null;
  system_detached?: boolean;
  fk_parent_component_id?: number | null;
  component_type?: string | null;
  component_desc?: string | null;
  component_code?: string | null;
  component_name?: string | null;
  component_sn?: string | null;
  component_status?: string | null;
  current_maintenance_flights?: number;
  current_usage_hours?: number;
  current_maintenance_hours?: number;
  current_maintenance_days?: number;
  expiry_type?: string | null;
  expiration_date?: string | null;
  expiration_flights?: number | null;
  expiration_flight_hours?: number | null;
}

interface SystemComponentsTableProps {
  systems: DroneToolData[];
  components: ComponentRow[];
  modelMap?: Record<number, string>;
  loading?: boolean;
  onViewSystem: (toolId: number) => void;
  onEditSystem: (tool: DroneToolData) => void;
  onDuplicateSystem: (tool: DroneToolData) => void;
  onDeleteSystem: (toolId: number) => void;
  onViewFiles: (tool: DroneToolData) => void;
  onViewComponent: (row: ComponentRow) => void;
  onEditComponent: (componentId: number) => void;
  onDeleteComponent: (componentId: number, componentName: string) => void;
  onLogComponent: (row: ComponentRow) => void;
  onFlightLogsComponent: (row: ComponentRow) => void;
  onOpenRelations: (toolId: number, toolCode: string) => void;
  onGenerateQtbReport: (component: ComponentRow) => void;
  onOpenZones: (tool: DroneToolData) => void;
}

function StatusPill({ status }: { status?: string | null }) {
  const { isDark } = useTheme();
  if (!status) return <span className="text-slate-400 text-xs">—</span>;
  const light: Record<string, string> = {
    OPERATIONAL: 'bg-green-100 text-green-800',
    MAINTENANCE: 'bg-yellow-100 text-yellow-800',
    NOT_OPERATIONAL: 'bg-red-100 text-red-800',
    DECOMMISSIONED: 'bg-slate-200 text-slate-700',
    DISMISSED: 'bg-slate-300 text-slate-600',
  };
  const dark: Record<string, string> = {
    OPERATIONAL: 'bg-green-500/20 text-green-300 border border-green-500/50 font-semibold',
    MAINTENANCE: 'bg-yellow-500/20 text-yellow-300 border border-yellow-500/50 font-semibold',
    NOT_OPERATIONAL: 'bg-red-500/20 text-red-300 border border-red-500/50 font-semibold',
    DECOMMISSIONED: 'bg-slate-500/20 text-slate-300 border border-slate-400/40 font-semibold',
    DISMISSED: 'bg-slate-500/20 text-slate-300 border border-slate-400/40 font-semibold',
  };
  const cls = isDark ? dark[status] || 'bg-white/[0.06] text-slate-200 border border-white/[0.12]' : light[status] || 'bg-slate-100 text-slate-700';
  return <span className={`px-2 py-0.5 rounded text-xs font-medium ${cls}`}>{status}</span>;
}

export default function SystemComponentsTable({
  systems,
  components,
  modelMap = {},
  loading = false,
  onViewSystem,
  onEditSystem,
  onDuplicateSystem,
  onDeleteSystem,
  onViewFiles,
  onViewComponent,
  onEditComponent,
  onDeleteComponent,
  onLogComponent,
  onFlightLogsComponent,
  onOpenRelations,
  onGenerateQtbReport,
  onOpenZones,
}: SystemComponentsTableProps) {
  const { isDark } = useTheme();
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});
  const [search, setSearch] = useState('');
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 8 });

  const componentsBySystem = useMemo(() => {
    const map: Record<number, ComponentRow[]> = {};
    components.forEach((c) => {
      if (!c.fk_tool_id || c.system_detached) return;
      if (!map[c.fk_tool_id]) map[c.fk_tool_id] = [];
      map[c.fk_tool_id].push(c);
    });
    return map;
  }, [components]);

  const componentCountBySystem = useMemo(() => {
    const map: Record<number, number> = {};
    components.forEach((c) => {
      if (!c.fk_tool_id || c.system_detached) return;
      map[c.fk_tool_id] = (map[c.fk_tool_id] ?? 0) + 1;
    });
    return map;
  }, [components]);

  const getHierarchy = (systemComponents: ComponentRow[]) => {
    const byId = new Map<number, ComponentRow>();
    systemComponents.forEach((c) => byId.set(c.tool_component_id, c));

    const roots: ComponentRow[] = [];
    systemComponents.forEach((c) => {
      const parentId = c.fk_parent_component_id ?? null;
      if (!parentId || !byId.has(parentId)) roots.push(c);
    });

    const childrenOf = (parentId: number) =>
      systemComponents.filter((c) => (c.fk_parent_component_id ?? null) === parentId);

    const ordered: Array<{ comp: ComponentRow; level: number }> = [];
    const walk = (node: ComponentRow, level: number) => {
      ordered.push({ comp: node, level });
      childrenOf(node.tool_component_id).forEach((child) => walk(child, level + 1));
    };

    roots.forEach((r) => walk(r, 0));
    return ordered;
  };

  const filteredSystems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return systems;
    return systems.filter((s) => {
      const ownMatch =
        s.tool_code?.toLowerCase().includes(q) ||
        s.client_name?.toLowerCase().includes(q) ||
        s.tool_desc?.toLowerCase().includes(q);
      if (ownMatch) return true;
      const compList = componentsBySystem[s.tool_id] ?? [];
      return compList.some((c) =>
        c.component_code?.toLowerCase().includes(q) ||
        c.component_name?.toLowerCase().includes(q) ||
        c.component_sn?.toLowerCase().includes(q),
      );
    });
  }, [search, systems, componentsBySystem]);

  const table = useReactTable({
    data: filteredSystems,
    columns: [
      {
        id: 'tool_id',
        accessorFn: (row: DroneToolData) => row.tool_id,
      },
    ],
    state: { pagination },
    onPaginationChange: setPagination,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    autoResetPageIndex: false,
  });
  useKeepTablePage(table, `${search}|${loading}`);
  const pagedSystems = table.getRowModel().rows.map((r) => r.original);

  return (
    <div className="space-y-4">
      <Input
        placeholder={t('systems.components.systemsTable.searchPlaceholder')}
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          table.setPageIndex(0);
        }}
        className="max-w-md bg-gray-50 dark:bg-white/[0.06] dark:border-white/[0.08] dark:text-slate-200"
      />

      <div className={`rounded-xl border overflow-hidden ${isDark ? 'bg-[#0f1320] border-white/[0.08]' : 'bg-white border-slate-200'}`}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className={`border-b ${isDark ? 'bg-[#0a0e1a] border-white/[0.08]' : 'bg-slate-50 border-slate-200'}`}>
                {[
                  t('systems.components.systemsTable.headers.systemComponent'),
                  t('systems.components.systemsTable.headers.clientSerial'),
                  t('systems.components.systemsTable.headers.model'),
                  t('systems.components.systemsTable.headers.status'),
                  t('systems.components.systemsTable.headers.expiration'),
                  t('systems.components.systemsTable.headers.actions'),
                ].map((h) => (
                  <th key={h} className={`px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wide ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: table.getState().pagination.pageSize }).map((_, i) => (
                  <tr key={`s-${i}`} className={`border-t ${isDark ? 'border-white/[0.08]' : 'border-slate-200'}`}>
                    <td className="px-3 py-3"><Skeleton className="h-8 w-full" /></td>
                    <td className="px-3 py-3"><Skeleton className="h-8 w-full" /></td>
                    <td className="px-3 py-3"><Skeleton className="h-8 w-24" /></td>
                    <td className="px-3 py-3"><Skeleton className="h-8 w-24" /></td>
                    <td className="px-3 py-3"><Skeleton className="h-8 w-24" /></td>
                    <td className="px-3 py-3"><Skeleton className="h-8 w-full" /></td>
                  </tr>
                ))
              ) : pagedSystems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="h-24 text-center text-slate-400">{t('systems.components.systemsTable.noResults')}</td>
                </tr>
              ) : (
                pagedSystems.map((system) => {
                  const systemComps = componentsBySystem[system.tool_id] ?? [];
                  const totalComponentCount = componentCountBySystem[system.tool_id] ?? 0;
                  const hierarchyRows = getHierarchy(systemComps);
                  const parentIds = new Set(
                    systemComps
                      .map((c) => c.fk_parent_component_id)
                      .filter((id): id is number => typeof id === 'number' && id > 0),
                  );
                  const isOpen = !!expanded[system.tool_id];
                  return (
                    <Fragment key={system.tool_id}>
                      <tr
                        className={`border-t ${isDark ? 'border-white/[0.08] hover:bg-white/[0.06]' : 'border-slate-200 hover:bg-slate-50'} cursor-pointer`}
                        onClick={() => setExpanded((prev) => ({ ...prev, [system.tool_id]: !prev[system.tool_id] }))}
                      >
                        <td className="px-3 py-3">
                          <div className="flex items-start gap-2">
                            <ChevronRight className={`h-4 w-4 mt-0.5 transition-transform ${isOpen ? 'rotate-90' : ''}`} />
                            <div className="flex flex-col gap-0.5">
                              <SystemCell code={system.tool_code} name={system.tool_desc} size="lg" />
                              <p className="text-[10px] text-slate-400">{t('systems.components.systemsTable.componentCount', { count: totalComponentCount })}</p>
                            </div>
                          </div>
                        </td>
                        <td className={`px-3 py-3 text-xs ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                          <div>{system.client_name || '—'}</div>
                          {(system.tot_mission > 0 || system.tot_flown_time > 0) && (
                            <div className={`flex flex-wrap gap-x-3 gap-y-0.5 mt-1 text-[11px] ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                              <span>{system.tot_mission} flight{system.tot_mission === 1 ? '' : 's'}</span>
                              {system.tot_flown_time > 0 && <span>{formatFlightTime(system.tot_flown_time)}</span>}
                              {system.tot_flown_meter > 0 && <span>{formatDistance(system.tot_flown_meter)}</span>}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3" />
                        <td className="px-3 py-3">
                          <StatusPill status={system.tool_status} />
                        </td>
                        <td className="px-3 py-3" />
                        <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                          <TooltipProvider>
                            <div className="flex flex-wrap gap-1.5">
                              <IconAction label={t('systems.components.systemsTable.buttons.view')} onClick={() => onViewSystem(system.tool_id)}><Eye size={14} /></IconAction>
                              <FeatureGate feature="systems_manage" require="edit">
                                <IconAction label={t('systems.components.systemsTable.buttons.edit')} onClick={() => onEditSystem(system)}><Pencil size={14} /></IconAction>
                              </FeatureGate>
                              <FeatureGate feature="systems_manage" require="edit">
                                <IconAction label={t('systems.components.systemsTable.buttons.duplicate')} onClick={() => onDuplicateSystem(system)}><Copy size={14} /></IconAction>
                              </FeatureGate>
                              <IconAction label={t('systems.components.systemsTable.buttons.files')} onClick={() => onViewFiles(system)}><Paperclip size={14} /></IconAction>
                              <IconAction label={t('systems.components.systemsTable.buttons.relations')} onClick={() => onOpenRelations(system.tool_id, system.tool_code)}><GitBranch size={14} /></IconAction>
                              <IconAction label={t('systems.components.systemsTable.buttons.zones', 'Operation zones')} className="border-cyan-500/50 text-cyan-600 hover:bg-cyan-500/10 hover:text-cyan-500 dark:text-cyan-400" onClick={() => onOpenZones(system)}><Fence size={14} /></IconAction>
                              <FeatureGate feature="systems_manage" require="delete">
                                <IconAction label={t('systems.components.systemsTable.buttons.delete')} destructive onClick={() => onDeleteSystem(system.tool_id)}><Trash2 size={14} /></IconAction>
                              </FeatureGate>
                            </div>
                          </TooltipProvider>
                        </td>
                      </tr>
                      {isOpen &&
                        (hierarchyRows.length ? (
                          hierarchyRows.map(({ comp, level }) => (
                            <tr key={comp.tool_component_id} className={`border-t ${isDark ? 'border-white/[0.08] bg-[#0f1320]/40' : 'border-slate-100 bg-slate-50/70'}`}>
                              <td className="pr-3 py-2.5" style={{ paddingLeft: `${40 + level * 24}px` }}>
                                <div className="flex items-start gap-2">
                                  {parentIds.has(comp.tool_component_id) ? (
                                    <div className="w-1 h-6 shrink-0 rounded-full bg-violet-600" />
                                  ) : null}
                                  <div>
                                    <p className={`text-sm font-medium ${isDark ? 'text-slate-200' : 'text-slate-700'}`}>
                                      {comp.component_name || comp.component_code || `#${comp.tool_component_id}`}
                                    </p>
                                    <p className="text-xs text-slate-400">
                                      {level > 0 ? '↳ ' : ''}
                                      {comp.component_type || '—'}
                                    </p>
                                    {comp.component_desc ? <p className="text-xs text-slate-400 italic">{comp.component_desc}</p> : null}
                                  </div>
                                </div>
                              </td>
                              <td className={`px-3 py-2.5 text-xs font-mono ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>{comp.component_sn || '—'}</td>
                              <td className={`px-3 py-2.5 text-xs ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                                {comp.fk_tool_model_id && modelMap[comp.fk_tool_model_id]
                                  ? modelMap[comp.fk_tool_model_id]
                                  : <span className="text-slate-400">—</span>}
                              </td>
                              <td className="px-3 py-2.5"><StatusPill status={comp.component_status} /></td>
                              <td className="px-3 py-2.5 text-xs">
                                {(() => {
                                  const info = getComponentExpiryInfo(comp);
                                  if (info.parts.length === 0) {
                                    return <span className="text-slate-400">{t('systems.manage.columns.component.noExpiration')}</span>;
                                  }
                                  return (
                                    <span className={info.expired ? 'text-red-500 font-medium' : (isDark ? 'text-slate-300' : 'text-slate-600')}>
                                      {info.parts.join(' · ')}
                                    </span>
                                  );
                                })()}
                              </td>
                              <td className="px-3 py-2.5">
                                <TooltipProvider>
                                  <div className="flex flex-wrap gap-1.5">
                                    <IconAction label={t('systems.components.systemsTable.buttons.view')} onClick={() => onViewComponent(comp)}><Eye size={14} /></IconAction>
                                    <FeatureGate feature="systems_manage" require="edit">
                                      <IconAction label={t('systems.components.systemsTable.buttons.edit')} onClick={() => onEditComponent(comp.tool_component_id)}><Pencil size={14} /></IconAction>
                                    </FeatureGate>
                                    <IconAction label={t('systems.components.systemsTable.buttons.log')} onClick={() => onLogComponent(comp)}><ScrollText size={14} /></IconAction>
                                    <IconAction label={t('systems.components.systemsTable.buttons.flights')} className="border-violet-200 text-violet-600 hover:bg-violet-50 hover:text-violet-700" onClick={() => onFlightLogsComponent(comp)}><Plane size={14} /></IconAction>
                                    {comp.component_type === 'DRONE' && (
                                      <IconAction label={t('systems.components.systemsTable.buttons.qtbReport')} className="border-violet-200 text-violet-600 hover:bg-violet-50 hover:text-violet-700" onClick={() => onGenerateQtbReport(comp)}><FileText size={14} /></IconAction>
                                    )}
                                    <FeatureGate feature="systems_manage" require="delete">
                                      <IconAction label={t('systems.components.systemsTable.buttons.delete')} destructive onClick={() => onDeleteComponent(comp.tool_component_id, comp.component_code || comp.component_name || `#${comp.tool_component_id}`)}><Trash2 size={14} /></IconAction>
                                    </FeatureGate>
                                  </div>
                                </TooltipProvider>
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr className={`border-t ${isDark ? 'border-white/[0.08] bg-[#0f1320]/30' : 'border-slate-100 bg-slate-50/70'}`}>
                            <td colSpan={6} className="px-10 py-3 text-xs text-slate-400">{t('systems.components.systemsTable.noComponentsAttached')}</td>
                          </tr>
                        ))}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className={`border-t px-2 ${isDark ? 'border-white/[0.08]' : 'border-slate-200'}`}>
          <TablePagination table={table} />
        </div>
      </div>
    </div>
  );
}
