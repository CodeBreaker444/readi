'use client';

import '@/lib/i18n/config';
import DccIntegrationSettings from '@/components/settings/DccIntegrationSettings';
import { useTheme } from '@/components/useTheme';
import { useTranslation } from 'react-i18next';

export default function IntegrationsSettingsPage() {
  const { t } = useTranslation();
  const { isDark } = useTheme();
  return (
    <div className={`min-h-screen ${isDark ? 'bg-[#0a0e1a]' : 'bg-[#f4f6f9]'}`}>
      <div className={`sticky top-0 z-30 backdrop-blur-md border-b px-6 py-4 ${isDark ? 'bg-[#0a0e1a]/80 border-white/[0.08]' : 'bg-white/80 border-gray-200'}`}>
        <div className="mx-auto flex items-center gap-3">
          <div className="w-1 h-6 rounded-full bg-violet-600" />
          <div>
            <h1 className={`font-semibold text-base ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>
              {t('settings.integrations.title')}
            </h1>
            <p className={`text-xs ${isDark ? 'text-slate-500' : 'text-gray-400'}`}>
              {t('settings.integrations.subtitle')}
            </p>
          </div>
        </div>
      </div>
      <div className="mx-auto px-6 py-8 max-w-5xl">
        <DccIntegrationSettings />
      </div>
    </div>
  );
}
