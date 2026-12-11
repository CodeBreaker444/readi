'use client';

import { Search } from "lucide-react";
import { useTranslation } from "react-i18next";

interface Props {
    search: string;
    statusFilter: string;
    onSearch: (v: string) => void;
    onStatusChange: (v: string) => void;
    isDark: boolean;
}

export function TicketFilters({ search, statusFilter, onSearch, onStatusChange, isDark }: Props) {
    const { t } = useTranslation();

    const filterOptions = [
        { value: 'ALL',    label: t('systems.maintenanceLogbook.filters.all') },
        { value: 'OPEN',   label: t('systems.maintenanceLogbook.filters.open') },
        { value: 'CLOSED', label: t('systems.maintenanceLogbook.filters.closed') },
    ];

    return (
        <div className="flex flex-wrap items-center gap-2">
            <div className={`flex items-center rounded-lg border overflow-hidden ${isDark ? 'border-white/[0.08] bg-[#0f1320]' : 'border-slate-200 bg-white'}`}>
                {filterOptions.map(({ value, label }) => (
                    <button
                        key={value}
                        onClick={() => onStatusChange(value)}
                        className={`px-3 py-1.5 text-sm font-medium transition-colors ${statusFilter === value
                                ? 'bg-violet-600 text-white'
                                : isDark
                                    ? 'text-slate-400 hover:bg-white/[0.06]'
                                    : 'text-slate-600 hover:bg-slate-50'
                            }`}
                    >
                        {label}
                    </button>
                ))}
            </div>

            <div className="relative flex-1 min-w-50">
                <Search className={`absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 ${isDark ? 'text-slate-500' : 'text-slate-400'}`} />
                <input
                    value={search}
                    onChange={(e) => onSearch(e.target.value)}
                    placeholder={t('systems.maintenanceLogbook.filters.searchPlaceholder')}
                    className={`w-full pl-9 pr-3 py-1.5 text-sm border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none ${isDark
                            ? 'bg-[#0f1320] border-white/[0.08] text-slate-200 placeholder:text-slate-400'
                            : 'bg-white border-slate-200 text-slate-900'
                        }`}
                />
            </div>
        </div>
    );
}
