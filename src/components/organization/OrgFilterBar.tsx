'use client';

import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export type ActiveFilter = 'ALL' | 'Y' | 'N';

interface Props {
  isDark: boolean;
  search: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder: string;
  active: ActiveFilter;
  onActiveChange: (value: ActiveFilter) => void;
}

/** Search + Active filter card, same look as the LUC procedures filters. */
export function OrgFilterBar({ isDark, search, onSearchChange, searchPlaceholder, active, onActiveChange }: Props) {
  const { t } = useTranslation();

  const inputCls = isDark
    ? 'bg-slate-950 border-slate-700 text-slate-200 placeholder:text-slate-400'
    : 'bg-gray-50 border-gray-200 text-gray-900 placeholder:text-gray-400';
  const selectTriggerCls = isDark
    ? 'bg-slate-950 border-slate-700 text-slate-200'
    : 'bg-gray-50 border-gray-200 text-gray-700';
  const selectContentCls = isDark ? 'bg-[#0c0f1a] border-slate-800 text-slate-200' : '';

  const options: { value: ActiveFilter; label: string }[] = [
    { value: 'ALL', label: t('organization.lucProcedures.allActive') },
    { value: 'Y', label: t('organization.lucProcedures.activeOptions.active') },
    { value: 'N', label: t('organization.lucProcedures.activeOptions.inactive') },
  ];

  return (
    <div className={`rounded-xl border px-4 py-3 mb-5 flex flex-col sm:flex-row gap-3
      ${isDark ? 'bg-[#0c0f1a] border-slate-800' : 'bg-white border-gray-200 shadow-sm'}`}>
      <div className="relative flex-1">
        <Search className={`absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 pointer-events-none ${isDark ? 'text-slate-500' : 'text-gray-400'}`} />
        <Input
          placeholder={searchPlaceholder}
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          className={`pl-9 h-9 text-sm ${inputCls}`}
        />
      </div>
      <Select value={active} onValueChange={(v) => onActiveChange(v as ActiveFilter)}>
        <SelectTrigger className={`w-full sm:w-36 h-9 text-sm ${selectTriggerCls}`}>
          <SelectValue placeholder={options[0].label} />
        </SelectTrigger>
        <SelectContent className={selectContentCls}>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
