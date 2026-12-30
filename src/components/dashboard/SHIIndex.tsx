'use client';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { SessionUser } from '@/lib/auth/server-session';
import { cn } from '@/lib/utils';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../useTheme';
import AreaGauges from './AreaGauges';
import IndicatorCards from './IndicatorCards';
import IndicatorTrendChart from './IndicatorTrendChart';
import SafetyHealthGauge from './SafetyHealthGauge';
import SHITrendChart from './SHITrendChart';
import { AreaGaugesSkeleton, GaugeSkeleton, IndicatorCardsSkeleton, IndicatorTrendSkeleton, TrendChartSkeleton } from './SHIIndexSkeletons';

interface SHIData { code: number; safety_index: number; data: Record<string, any[]> }
interface TrendData { code: number; labels: string[]; values: number[]; target?: number; target_direction?: 'HIGHER_IS_BETTER' | 'LOWER_IS_BETTER' }
interface shiIndexProps { user: SessionUser }

const SHIIndex: React.FC<shiIndexProps> = (user) => {
  const { isDark } = useTheme();
  const { t } = useTranslation();
  const [isLoading, setIsLoading] = useState(true);
  const [shiData, setSHIData] = useState<SHIData | null>(null);
  const [shiTrend, setSHITrend] = useState<TrendData | null>(null);
  const [selectedIndicator, setSelectedIndicator] = useState<string>('');
  const [indicatorTrend, setIndicatorTrend] = useState<TrendData | null>(null);
  const [allIndicators, setAllIndicators] = useState<string[]>([]);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch('/api/dashboard/getSPIKPIData', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({})
        });
        const payload = await res.json();
        if (payload.code !== 1) return;
        setSHIData(payload);
        const indicators = new Set<string>();
        Object.values(payload.data).forEach((arr: any) => arr.forEach((ind: any) => indicators.add(ind.indicator_name)));
        const sorted = Array.from(indicators).sort();
        setAllIndicators(sorted);
        if (sorted.length > 0) setSelectedIndicator(sorted[0]);
      } catch (e) { console.error(e); }
      finally { setIsLoading(false); }
    };
    load();
  }, []);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch('/api/dashboard/getSHITrend', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ owner_id: user.user.ownerId, user_id: user.user.userId })
        });
        const data = await res.json();
        if (data.code === 1) setSHITrend(data);
      } catch (e) { console.error(e); }
    };
    load();
  }, []);

  useEffect(() => {
    if (!selectedIndicator) return;
    const load = async () => {
      try {
        const res = await fetch('/api/dashboard/getSPIKPITrend', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ owner_id: user.user.ownerId, user_id: user.user.userId, name: selectedIndicator })
        });
        const data = await res.json();
        if (data.code === 1) setIndicatorTrend(data);
      } catch (e) { console.error(e); }
    };
    load();
  }, [selectedIndicator]);

  const card       = cn('rounded-xl border', isDark ? 'bg-[#0c0f1a] border-slate-800' : 'bg-white border-gray-200');
  const cardHeader = cn('px-5 py-4 border-b', isDark ? 'border-slate-800' : 'border-gray-100');
  const cardTitle  = cn('text-sm font-semibold mt-0.5', isDark ? 'text-slate-100' : 'text-gray-800');
  const eyebrow    = cn('text-xs font-semibold uppercase tracking-widest', isDark ? 'text-slate-500' : 'text-gray-400');

  return (
    <div className={`min-h-screen ${isDark ? 'bg-slate-950 text-slate-100' : 'text-gray-900'}`}>

      <div className={cn(
        'sticky top-0 z-30 backdrop-blur-md px-6 py-4 mb-6 transition-colors',
        isDark
          ? 'bg-[#0c0f1a] border-b border-slate-800'
          : 'bg-white/80 border-b border-slate-200 shadow-[0_1px_3px_rgba(0,0,0,0.06)]'
      )}>
        <div className="mx-auto max-w-[1800px] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-1 h-6 rounded-full bg-violet-600" />
            <div>
              <p className={`font-semibold text-base tracking-tight ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>
                {t('shi.safetyManagement')}
              </p>
              <h1 className={`text-xs ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                {t('shi.indexTitle')}
              </h1>
            </div>
          </div>
          <div className={cn('hidden sm:flex items-center gap-2 text-xs px-3 py-1.5 rounded-full border', isDark ? 'border-slate-700 text-slate-400' : 'border-gray-200 text-gray-500')}>
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block" />
            {t('shi.easaModel')}
          </div>
        </div>
      </div>

      <div className="px-4 sm:px-6 lg:px-8 pb-8 space-y-6">

        {/* Gauge + Trend */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-4">
            {isLoading
              ? <GaugeSkeleton isDark={isDark} />
              : shiData && <SafetyHealthGauge value={shiData.safety_index} isDark={isDark} />
            }
          </div>
          <div className="lg:col-span-8">
            {isLoading
              ? <TrendChartSkeleton isDark={isDark} />
              : shiTrend && <SHITrendChart labels={shiTrend.labels} values={shiTrend.values} isDark={isDark} />
            }
          </div>
        </div>

        {/* Area gauges */}
        {isLoading
          ? <AreaGaugesSkeleton isDark={isDark} />
          : shiData && <AreaGauges dataByArea={shiData.data} isDark={isDark} />
        }

        {/* Indicator cards */}
        {isLoading
          ? <IndicatorCardsSkeleton isDark={isDark} />
          : shiData && <IndicatorCards dataByArea={shiData.data} isDark={isDark} />
        }

        {/* Indicator trend */}
        {isLoading ? (
          <IndicatorTrendSkeleton isDark={isDark} />
        ) : (
          <div className={cn(card)}>
            <div className={cn(cardHeader, 'flex items-start justify-between gap-4')}>
              <div>
                <p className={eyebrow}>{t('shi.trendAnalysis')}</p>
                <h2 className={cardTitle}>{t('shi.indicatorTrend.title')}</h2>
              </div>
              <Select value={selectedIndicator} onValueChange={setSelectedIndicator}>
                <SelectTrigger
                  className={cn(
                    'h-8 w-64 max-w-full text-xs shadow-none focus-visible:ring-1',
                    isDark
                      ? 'bg-slate-800 border-slate-500 text-slate-100 hover:bg-slate-800 hover:border-slate-400 focus-visible:border-violet-500 focus-visible:ring-violet-500/40 [&_svg]:text-slate-400'
                      : 'bg-gray-50 border-gray-200 text-gray-700 hover:bg-gray-100 focus-visible:border-violet-400 focus-visible:ring-violet-400/30'
                  )}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent
                  position="popper"
                  align="end"
                  className={cn(
                    'max-h-72',
                    isDark ? 'bg-slate-800 border-slate-500 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
                  )}
                >
                  {allIndicators.map((name) => (
                    <SelectItem
                      key={name}
                      value={name}
                      className={cn(
                        'text-xs',
                        isDark
                          ? 'text-slate-200 focus:bg-slate-700 focus:text-white'
                          : 'text-slate-700 focus:bg-violet-50 focus:text-slate-900'
                      )}
                    >
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="p-5">
              {indicatorTrend ? (
                <IndicatorTrendChart
                  indicatorName={selectedIndicator}
                  labels={indicatorTrend.labels}
                  values={indicatorTrend.values}
                  target={indicatorTrend.target || 100}
                  targetDirection={indicatorTrend.target_direction ?? 'HIGHER_IS_BETTER'}
                  isDark={isDark}
                />
              ) : (
                <div className={cn('flex items-center justify-center h-40 text-xs', isDark ? 'text-slate-500' : 'text-gray-400')}>
                  {t('shi.indicatorTrend.selectIndicatorToView')}
                </div>
              )}
            </div>
          </div>
        )}

      </div>
    </div>
  );
};

export default SHIIndex;
