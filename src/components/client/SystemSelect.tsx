'use client';

import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import type { ClientSystem } from '@/types/client-portal';
import { Check, ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

interface Props {
  systems: ClientSystem[];
  value: string;
  onChange: (systemId: string) => void;
  /** Classes of the form's inputs, so the field looks like the others. */
  className?: string;
  isDark?: boolean;
}

/** System picker with a search by name or code. */
export default function SystemSelect({ systems, value, onChange, className, isDark = false }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const selected = systems.find((s) => String(s.id) === value);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className={cn(className, 'flex cursor-pointer items-center justify-between gap-2 text-left')}>
          <span className={cn('truncate', !selected && 'text-slate-400')}>
            {selected?.name ?? t('clientPortal.selectSystem', 'Select a system')}
          </span>
          <ChevronDown className="w-4 h-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className={cn('w-(--radix-popover-trigger-width) p-0', isDark && 'bg-[#1a1f2e] border-white/10 text-slate-100')}>
        <Command
          className={isDark ? 'bg-[#1a1f2e] text-slate-100' : ''}
          filter={(_id, search, keywords) => (keywords?.join(' ').toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0)}
        >
          <CommandInput placeholder={t('clientPortal.searchSystems', 'Search systems…')} />
          <CommandList className="max-h-64">
            <CommandEmpty>{t('clientPortal.noSystemsMatch', 'No systems match.')}</CommandEmpty>
            <CommandGroup>
              {systems.map((system) => (
                <CommandItem
                  key={system.id}
                  // The id keeps systems with the same name apart.
                  value={String(system.id)}
                  keywords={[system.name, system.code ?? '']}
                  onSelect={() => {
                    onChange(String(system.id));
                    setOpen(false);
                  }}
                  className="cursor-pointer"
                >
                  <span className="min-w-0 flex-1 truncate">{system.name}</span>
                  {String(system.id) === value && <Check className="w-4 h-4 shrink-0 text-violet-500" />}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
