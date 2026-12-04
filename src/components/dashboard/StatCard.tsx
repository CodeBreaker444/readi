'use client';

import { cn } from '@/lib/utils';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';

// Animates a numeric string from 0 to its value; non-numeric values render as-is.
export function CountUp({ value, duration = 1200 }: { value: string; duration?: number }) {
  const target = Number(value);
  const valid = Number.isFinite(target);
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    if (!valid) return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(target * eased);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, valid, duration]);

  if (!valid) return <>{value}</>;
  const decimals = (value.split('.')[1] || '').length;
  return <>{display.toFixed(decimals)}</>;
}

export interface StatCardProps {
  label: string;
  value: string | number;
  icon: LucideIcon;
  /** Hex colour for the left edge and the corner circle. */
  accent: string;
  iconBg: string;
  iconColor: string;
  isDark: boolean;
  loading?: boolean;
}

/** The KPI card used across the main dashboard. */
export function StatCard({ label, value, icon: Icon, accent, iconBg, iconColor, isDark, loading }: StatCardProps) {
  return (
    <div className={cn(
      'rounded-xl border relative overflow-hidden p-5 flex flex-col gap-3',
      isDark ? 'bg-slate-800/80 border-slate-700/60' : 'bg-white border-gray-200',
    )}>
      <div className="absolute left-0 top-0 h-full w-0.5 rounded-l-xl" style={{ backgroundColor: accent }} />
      <div className="absolute -right-4 -bottom-4 w-20 h-20 rounded-full opacity-10" style={{ backgroundColor: accent }} />

      <div className="flex items-center justify-between">
        <span className={cn('text-xs font-medium tracking-wide uppercase', isDark ? 'text-slate-400' : 'text-gray-500')}>
          {label}
        </span>
        <div className={cn('p-2 rounded-lg', iconBg)}>
          <Icon className={cn('h-4 w-4', iconColor)} />
        </div>
      </div>

      {loading ? (
        <div className={cn('h-9 w-16 rounded-md animate-pulse', isDark ? 'bg-slate-700' : 'bg-gray-100')} />
      ) : (
        <div className={cn('text-3xl font-bold tabular-nums tracking-tight', isDark ? 'text-white' : 'text-gray-900')}>
          <CountUp value={String(value)} />
        </div>
      )}
    </div>
  );
}
