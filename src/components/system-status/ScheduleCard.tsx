'use client';

import { Clock, Mail, Zap, type LucideIcon } from 'lucide-react';
import type { StatusTheme } from './theme';
import type { TFn } from './types';

export default function ScheduleCard({ theme, t }: { theme: StatusTheme; t: TFn }) {
  const items: { icon: LucideIcon; color: string; title: string; text: string }[] = [
    { icon: Clock, color: 'text-green-500', title: t('statusPage.how.healthyTitle'), text: t('statusPage.how.healthy') },
    { icon: Zap, color: 'text-yellow-500', title: t('statusPage.how.degradedTitle'), text: t('statusPage.how.degraded') },
    { icon: Mail, color: 'text-violet-500', title: t('statusPage.how.alertsTitle'), text: t('statusPage.how.alerts') },
  ];

  return (
    <section className={theme.card}>
      <header className={`px-4 py-3 border-b ${theme.border}`}>
        <p className={`text-sm font-semibold ${theme.strong}`}>{t('statusPage.how.title')}</p>
      </header>
      <ul className="px-4 py-3 space-y-3">
        {items.map(({ icon: Icon, color, title, text }) => (
          <li key={title} className="flex gap-3">
            <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${color}`} />
            <div>
              <p className={`text-xs font-medium ${theme.body}`}>{title}</p>
              <p className={`text-[11px] ${theme.muted}`}>{text}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
