'use client';

import DFlightFleet from '@/components/dflight/DFlightFleet';
import { useTheme } from '@/components/useTheme';
import '@/lib/i18n/config';
import { useTranslation } from 'react-i18next';

export default function DFlightFleetPage() {
  const { t } = useTranslation();
  const { isDark } = useTheme();
  return (
    <div className={`min-h-screen ${isDark ? 'bg-slate-950' : 'bg-gray-50'}`}>
      <div className={`sticky top-0 z-30 backdrop-blur-md border-b px-3 sm:px-6 py-4 ${isDark ? 'bg-[#0c0f1a] border-slate-800' : 'bg-white/80 border-gray-200'}`}>
        <div className="mx-auto max-w-[1800px] flex items-center gap-3">
          <div className="w-1 h-6 shrink-0 rounded-full bg-violet-600" />
          <div>
            <h1 className={`font-semibold text-base ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>
              {t('dflight.fleet.pageTitle')}
            </h1>
            <p className={`text-xs ${isDark ? 'text-slate-500' : 'text-gray-400'}`}>
              {t('dflight.fleet.pageSubtitle')}
            </p>
          </div>
        </div>
      </div>
      <div className="mx-auto max-w-[1800px] px-3 sm:px-6 py-5 sm:py-8">
        <DFlightFleet />
      </div>
    </div>
  );
}
