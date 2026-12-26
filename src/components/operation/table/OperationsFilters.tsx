'use client';

import { ClientStatusTag, isClientInactive } from '@/components/client/ClientStatusTag';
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
import { RotateCcw, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface FilterState {
  search: string;
  statusFilter: string;
  pilotFilter: string;
  droneFilter: string;
  clientFilter: string;
  groupLabelFilter: string;
  dateStart: string;
  dateEnd: string;
}

interface Pilot {
  user_id: number;
  first_name: string;
  last_name: string;
}

interface Tool {
  tool_id: number;
  tool_name: string;
  tool_code: string;
}

interface Client {
  client_id: number;
  client_name: string;
  client_active?: string | null;
  not_activated?: boolean;
}

interface OperationsFiltersProps {
  isDark: boolean;
  loading: boolean;
  filters: FilterState;
  pilots: Pilot[];
  tools: Tool[];
  clients: Client[];
  groupLabels: string[];
  operationsCount: number;
  onFilterChange: (filters: FilterState) => void;
  onReset: () => void;
  /** Hidden for PICs, who only see their own missions. */
  showPilotFilter?: boolean;
}

export function OperationsFilters({
  isDark,
  loading,
  filters,
  pilots,
  tools,
  clients,
  groupLabels,
  operationsCount,
  onFilterChange,
  onReset,
  showPilotFilter = true,
}: OperationsFiltersProps) {
  const { t } = useTranslation();
  const ctl = isDark
    ? 'bg-[#0c0f1a] border-slate-800 text-slate-100 placeholder:text-slate-500 hover:bg-slate-800 hover:border-slate-700 focus-visible:border-violet-500 focus-visible:ring-violet-500/30 [color-scheme:dark]'
    : '';
  const menu = isDark ? 'bg-[#0c0f1a] border-slate-800 text-slate-100' : '';

  return (
    <div
      className={`border-b px-6 py-4 ${
        isDark ? 'border-slate-800 bg-slate-950' : 'border-slate-200 bg-slate-50'
      }`}
    >
      <div className="mx-auto space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder={t('operations.table.filters.searchPlaceholder')}
              value={filters.search}
              onChange={(e) => onFilterChange({ ...filters, search: e.target.value })}
              className={`pl-8 ${ctl}`}
            />
          </div>

          <Select
            value={filters.statusFilter}
            onValueChange={(v) => onFilterChange({ ...filters, statusFilter: v })}
          >
            <SelectTrigger className={`w-36 cursor-pointer ${ctl}`}>
              <SelectValue placeholder={t('operations.table.filters.allStatuses')} />
            </SelectTrigger>
            <SelectContent className={menu}>
              <SelectItem value="ALL">{t('operations.table.filters.allStatuses')}</SelectItem>
              <SelectItem value="PLANNED">{t('operations.table.status.planned')}</SelectItem>
              <SelectItem value="IN_PROGRESS">{t('operations.table.status.inProgress')}</SelectItem>
              <SelectItem value="COMPLETED">{t('operations.table.status.completed')}</SelectItem>
              <SelectItem value="CANCELLED">{t('operations.table.status.cancelled')}</SelectItem>
              <SelectItem value="ABORTED">{t('operations.table.status.aborted')}</SelectItem>
            </SelectContent>
          </Select>

          {showPilotFilter && (
            <Select
              value={filters.pilotFilter}
              onValueChange={(v) => onFilterChange({ ...filters, pilotFilter: v })}
            >
              <SelectTrigger className={`w-44 cursor-pointer ${ctl}`}>
                <SelectValue placeholder={t('operations.table.filters.allPilots')} />
              </SelectTrigger>
              <SelectContent className={menu}>
                <SelectItem value="ALL">{t('operations.table.filters.allPilots')}</SelectItem>
                {pilots.map((p) => (
                  <SelectItem key={p.user_id} value={p.user_id.toString()}>
                    {p.first_name} {p.last_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <Select
            value={filters.droneFilter}
            onValueChange={(v) => onFilterChange({ ...filters, droneFilter: v })}
          >
            <SelectTrigger className={`w-44 cursor-pointer ${ctl}`}>
              <SelectValue placeholder={t('operations.table.filters.allDrones')} />
            </SelectTrigger>
            <SelectContent className={menu}>
              <SelectItem value="ALL">{t('operations.table.filters.allDrones')}</SelectItem>
              {tools.map((tool) => (
                <SelectItem key={tool.tool_id} value={tool.tool_id.toString()}>
                  {tool.tool_code || tool.tool_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={filters.clientFilter}
            onValueChange={(v) => onFilterChange({ ...filters, clientFilter: v })}
          >
            <SelectTrigger className={`w-44 cursor-pointer ${ctl}`}>
              <SelectValue placeholder={t('operations.table.filters.allClients')} />
            </SelectTrigger>
            <SelectContent className={menu}>
              <SelectItem value="ALL">{t('operations.table.filters.allClients')}</SelectItem>
              {clients.map((c) => (
                <SelectItem key={c.client_id} value={c.client_id.toString()} disabled={isClientInactive(c.client_active)}>
                  {c.client_name}<ClientStatusTag clientActive={c.client_active} notActivated={c.not_activated} />
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={filters.groupLabelFilter}
            onValueChange={(v) => onFilterChange({ ...filters, groupLabelFilter: v })}
          >
            <SelectTrigger className={`w-44 cursor-pointer ${ctl}`}>
              <SelectValue placeholder={t('operations.table.filters.allGroups')} />
            </SelectTrigger>
            <SelectContent className={menu}>
              <SelectItem value="ALL">{t('operations.table.filters.allGroups')}</SelectItem>
              {groupLabels.map((label) => (
                <SelectItem key={label} value={label}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Input
            type="date"
            value={filters.dateStart}
            onChange={(e) => onFilterChange({ ...filters, dateStart: e.target.value })}
            className={`w-36 text-sm cursor-pointer ${ctl}`}
          />
          <Input
            type="date"
            value={filters.dateEnd}
            onChange={(e) => onFilterChange({ ...filters, dateEnd: e.target.value })}
            className="w-36 text-sm cursor-pointer"
          />

          <Button variant="outline" size="sm" onClick={onReset} className={`cursor-pointer gap-1.5 ${isDark ? 'bg-[#0c0f1a] border-slate-800 text-slate-200 hover:bg-slate-800 hover:text-white' : ''}`}>
            <RotateCcw className="h-3.5 w-3.5" />
            {t('operations.table.filters.reset')}
          </Button>

          <span className={`ml-auto text-sm ${isDark ? 'text-slate-400' : 'text-muted-foreground'}`}>
            {loading ? (
              <Skeleton className="h-4 w-24" />
            ) : (
              t('operations.table.counter', { count: operationsCount })
            )}
          </span>
        </div>
      </div>
    </div>
  );
}
