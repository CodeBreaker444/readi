'use client';

import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { Bell, CalendarClock, RotateCcw, UserCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface FlightRequestsHeaderProps {
  isDark: boolean;
  filterStatus: string;
  statuses: string[];
  getStatusLabel: (status: string) => string;
  tab: 'internal' | 'external';
  hideFilter?: boolean;
  onTabChange: (tab: 'internal' | 'external') => void;
  clients?: string[];
  hasUnassignedClient?: boolean;
  filterClient?: string;
  onClientChange?: (value: string) => void;
  internalPending: number;
  /** Internal (OPM approval) tab; hidden for roles that cannot decide approvals. Defaults to shown. */
  showInternal?: boolean;
  onFilterChange: (value: string) => void;
  onRefresh: () => void;
  /** External requests that arrived while the page was open and have not been seen. */
  newCount?: number;
  /** Time of the last successful fetch of the external requests. */
  lastSync?: Date | null;
  syncFailed?: boolean;
  /** Clicking the bell while there are new requests. */
  onShowNew?: () => void;
  /** Opens the "assign a client's requests to a PIC" dialog (OPM-level roles only). */
  onAssignClients?: () => void;
  /** Opens the time-slot PIC scheduling dialog (OPM-level roles only). */
  onSchedule?: () => void;
}

export function FlightRequestsHeader({
  isDark,
  filterStatus,
  statuses,
  getStatusLabel,
  tab,
  hideFilter,
  onTabChange,
  clients = [],
  hasUnassignedClient = false,
  filterClient = 'ALL',
  onClientChange,
  internalPending,
  showInternal = true,
  onFilterChange,
  onRefresh,
  onAssignClients,
  onSchedule,
  newCount = 0,
  lastSync,
  syncFailed,
  onShowNew,
}: FlightRequestsHeaderProps) {
  const { t } = useTranslation();
  const bellLabel = newCount > 0
    ? t('planning.flightRequests.live.bellNew', { n: newCount })
    : t('planning.flightRequests.live.bellNone');

  return (
    <div className={`px-4 sm:px-6 py-3 sticky top-0 z-30 backdrop-blur-md border-b ${isDark ? 'bg-[#0c0f1a] border-slate-800' : 'bg-white/80 border-gray-200'}`}>
      <div className="max-w-[1600px] mx-auto flex flex-col md:flex-row md:items-center md:justify-between gap-3 md:gap-4">
        <div className="flex items-center gap-3">
          <div className="w-1 h-6 rounded-full bg-violet-600" />
          <div>
            <h1 className={`font-semibold text-base ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>{t('planning.flightRequests.title')}</h1>
            <p className={`text-xs ${isDark ? 'text-slate-500' : 'text-gray-400'}`}>{t('planning.flightRequests.subtitle')}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="order-last flex w-full items-center gap-2 sm:contents">
          {!hideFilter && onClientChange && (
          <Select value={filterClient} onValueChange={onClientChange}>
            <SelectTrigger className={cn('h-8 min-h-8 text-xs flex-1 min-w-0 sm:flex-none sm:w-40 py-0 gap-1.5 shadow-none', isDark ? 'bg-slate-800 border-slate-700 text-slate-200' : 'bg-gray-50 border-gray-200')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className={`max-h-72 ${isDark ? 'bg-[#0c0f1a] border-slate-800 text-slate-200' : ''}`}>
              <SelectItem value="ALL">{t('planning.flightRequests.allClients')}</SelectItem>
              {clients.map((name) => (
                <SelectItem key={name} value={`name:${name}`}>{name}</SelectItem>
              ))}
              {hasUnassignedClient && (
                <SelectItem value="NONE">{t('planning.flightRequests.noClientFilter')}</SelectItem>
              )}
            </SelectContent>
          </Select>
          )}
          {!hideFilter && (
          <Select value={filterStatus} onValueChange={onFilterChange}>
            <SelectTrigger className={cn('h-8 min-h-8 text-xs flex-1 min-w-0 sm:flex-none sm:w-32 py-0 gap-1.5 shadow-none', isDark ? 'bg-slate-800 border-slate-700 text-slate-200' : 'bg-gray-50 border-gray-200')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className={isDark ? 'bg-[#0c0f1a] border-slate-800 text-slate-200' : ''}>
              {statuses.map((status) => (
                <SelectItem key={status} value={status}>
                  {getStatusLabel(status)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          )}
          </div>
          <div className={cn('inline-flex rounded-full p-0.5 gap-0.5', isDark ? 'bg-[#0c0f1a]' : 'bg-gray-100')} role="tablist">
            {(['internal', 'external'] as const).filter((key) => key !== 'internal' || showInternal).map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => onTabChange(key)}
                className={cn(
                  'flex items-center gap-1.5 rounded-full px-3.5 h-7 text-xs font-medium cursor-pointer transition-colors',
                  tab === key
                    ? 'bg-violet-600 text-white shadow-sm'
                    : isDark ? 'text-slate-400 hover:text-slate-200' : 'text-gray-500 hover:text-gray-800',
                )}
              >
                {t(`operations.opmApproval.requests.tabs.${key}`)}
                {key === 'internal' && internalPending > 0 && (
                  <span className={cn('rounded-full px-1.5 text-[10px] font-semibold', tab === key ? 'bg-white/25 text-white' : 'bg-amber-500 text-white')}>
                    {internalPending}
                  </span>
                )}
              </button>
            ))}
          </div>
          {tab === 'external' && onAssignClients && (
            <Button
              variant="default"
              size="sm"
              onClick={onAssignClients}
              className="h-8 gap-1.5 bg-violet-600 text-xs font-medium text-white hover:bg-violet-700 cursor-pointer"
            >
              <UserCheck className="h-3.5 w-3.5" /> {t('planning.flightRequests.clientPic.button', 'Assign clients to PIC')}
            </Button>
          )}
          {tab === 'external' && onSchedule && (
            <Button
              variant="outline"
              size="sm"
              onClick={onSchedule}
              className={cn('h-8 gap-1.5 text-xs font-medium cursor-pointer', isDark ? 'border-slate-700 text-slate-300 hover:bg-slate-800' : '')}
            >
              <CalendarClock className="h-3.5 w-3.5" /> {t('planning.flightRequests.roster.button', 'PIC schedule')}
            </Button>
          )}
          {tab === 'external' && lastSync && (
            <span className={cn('flex items-center gap-1.5 text-[11px] tabular-nums', isDark ? 'text-slate-500' : 'text-gray-400')}>
              <span className={cn('h-1.5 w-1.5 rounded-full', syncFailed ? 'bg-amber-500' : 'bg-emerald-500 animate-pulse')} />
              {t(syncFailed ? 'planning.flightRequests.live.failed' : 'planning.flightRequests.live.updated', { time: lastSync.toLocaleTimeString() })}
            </span>
          )}
          {tab === 'external' && (
            <Button
              variant="outline"
              size="sm"
              onClick={newCount > 0 ? onShowNew : undefined}
              title={bellLabel}
              aria-label={bellLabel}
              className={cn('relative h-8 w-8 p-0', newCount > 0 ? 'cursor-pointer' : 'cursor-default', isDark ? 'border-slate-700 hover:bg-slate-800' : '')}
            >
              <Bell className={cn('h-3.5 w-3.5', isDark ? 'text-yellow-200' : 'text-yellow-400')} />
              {newCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-yellow-300 px-1 text-[10px] font-semibold text-yellow-950">
                  {newCount > 99 ? '99+' : newCount}
                </span>
              )}
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={onRefresh}
            className={`h-8 gap-1.5 text-xs ${isDark ? 'border-slate-700 text-slate-400 hover:bg-slate-800' : ''}`}
          >
            <RotateCcw className="h-3.5 w-3.5" /> {t('planning.flightRequests.refresh')}
          </Button>
        </div>
      </div>
    </div>
  );
}
