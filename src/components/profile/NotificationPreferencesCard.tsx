'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import axios from 'axios';
import { Bell, ChevronDown, Lock, Mail, MonitorSmartphone, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

type Channel = 'platform' | 'email';

interface PrefEvent {
  key: string;
  label: string;
  description: string;
  channels: Channel[];
  locked: boolean;
  platform: boolean;
  email: boolean;
  /** False when the company has this email turned off. */
  emailAvailable: boolean;
}

interface PrefSection {
  id: string;
  title: string;
  description: string;
  events: PrefEvent[];
}

const API = '/api/profile/notification-preferences';

/** Whether the user can change this channel of the event. */
const isEditable = (e: PrefEvent, channel: Channel) =>
  !e.locked && e.channels.includes(channel) && (channel !== 'email' || e.emailAvailable);

/** Profile → Notification settings: per-event platform / email switches, grouped by section. */
export function NotificationPreferencesCard({ isDark }: { isDark: boolean }) {
  const { t } = useTranslation();
  const [sections, setSections] = useState<PrefSection[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const textPrimary = isDark ? 'text-slate-100' : 'text-slate-900';
  const textSecondary = isDark ? 'text-slate-400' : 'text-slate-500';
  const cardClass = isDark ? 'bg-[#0c0f1a] border-slate-800' : 'bg-white border-slate-200';
  const rowBorder = isDark ? 'border-slate-800' : 'border-slate-100';
  const sectionBg = isDark ? 'bg-slate-900/60' : 'bg-slate-50';

  useEffect(() => {
    axios
      .get(API)
      .then((res) => setSections(res.data.data.sections))
      .catch(() => toast.error(t('profile.notifications.errors.load', 'Could not load notification settings')))
      .finally(() => setLoading(false));
  }, [t]);

  /** Optimistically apply the change, save it, and roll back if the save fails. */
  const save = async (updates: Array<{ key: string } & Partial<Record<Channel, boolean>>>) => {
    if (!updates.length) return;
    const previous = sections;
    const byKey = new Map(updates.map((u) => [u.key, u]));
    setSections((prev) =>
      prev.map((s) => ({
        ...s,
        events: s.events.map((e) => {
          const u = byKey.get(e.key);
          return u ? { ...e, ...(u.platform !== undefined && { platform: u.platform }), ...(u.email !== undefined && { email: u.email }) } : e;
        }),
      })),
    );
    setSaving(true);
    try {
      const res = await axios.put(API, { updates });
      setSections(res.data.data.sections);
    } catch (err: any) {
      setSections(previous);
      toast.error(err?.response?.data?.message ?? t('profile.notifications.errors.save', 'Could not save notification settings'));
    } finally {
      setSaving(false);
    }
  };

  const toggleSection = (section: PrefSection, channel: Channel, value: boolean) =>
    save(
      section.events
        .filter((e) => isEditable(e, channel) && e[channel] !== value)
        .map((e) => ({ key: e.key, [channel]: value })),
    );

  const resetAll = async () => {
    setSaving(true);
    try {
      const res = await axios.delete(API);
      setSections(res.data.data.sections);
      toast.success(t('profile.notifications.resetDone', 'Notification settings reset to defaults'));
    } catch {
      toast.error(t('profile.notifications.errors.save', 'Could not save notification settings'));
    } finally {
      setSaving(false);
    }
  };

  /** Section-level switch state: on when every editable event of that channel is on. */
  const sectionState = (section: PrefSection, channel: Channel) => {
    const editable = section.events.filter((e) => isEditable(e, channel));
    return { any: editable.length > 0, on: editable.length > 0 && editable.every((e) => e[channel]) };
  };

  const channelCell = (e: PrefEvent, channel: Channel) => {
    if (!e.channels.includes(channel)) {
      return <span className={`text-xs ${textSecondary}`} title={t('profile.notifications.notAvailable', 'Not sent on this channel')}>—</span>;
    }
    if (channel === 'email' && !e.emailAvailable) {
      // Shown off and disabled; the user's choice is kept and applies again once the company turns the email on.
      const why = t('profile.notifications.emailOffByCompany', 'Email for this notification is turned off by your company');
      return (
        <span title={why} className="cursor-not-allowed">
          <Switch checked={false} disabled aria-label={`${e.label} — ${why}`} />
        </span>
      );
    }
    return (
      <Switch
        checked={e[channel]}
        disabled={e.locked || saving}
        onCheckedChange={(v) => save([{ key: e.key, [channel]: v }])}
        aria-label={`${e.label} — ${channel === 'platform' ? t('profile.notifications.platform', 'Platform') : t('profile.notifications.email', 'Email')}`}
        className="cursor-pointer"
      />
    );
  };

  return (
    <Card className={cardClass}>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-violet-500" />
              <CardTitle className={`text-base ${textPrimary}`}>
                {t('profile.notifications.title', 'Notification settings')}
              </CardTitle>
            </div>
            <p className={`text-xs mt-0.5 ${textSecondary}`}>
              {t(
                'profile.notifications.subtitle',
                'Choose which notifications you receive in the platform and by email. Emails are only sent when your company has them enabled.',
              )}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={resetAll} disabled={loading || saving} className="shrink-0 cursor-pointer">
            <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
            {t('profile.notifications.reset', 'Reset to defaults')}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="pt-0 space-y-4">
        {loading ? (
          [1, 2, 3].map((n) => <Skeleton key={n} className="h-24 w-full" />)
        ) : sections.length === 0 ? (
          <p className={`text-sm text-center py-6 ${textSecondary}`}>
            {t('profile.notifications.empty', 'There are no notification settings for the pages you can access.')}
          </p>
        ) : (
          sections.map((section) => {
            const isCollapsed = collapsed[section.id];
            const platformAll = sectionState(section, 'platform');
            const emailAll = sectionState(section, 'email');
            return (
              <div key={section.id} className={`rounded-lg border ${rowBorder}`}>
                <div className={`grid grid-cols-[1fr_72px_72px] items-center gap-2 px-3 py-2.5 rounded-t-lg ${sectionBg}`}>
                  <button
                    type="button"
                    className="flex items-start gap-2 text-left cursor-pointer"
                    onClick={() => setCollapsed((c) => ({ ...c, [section.id]: !c[section.id] }))}
                    aria-expanded={!isCollapsed}
                  >
                    <ChevronDown className={`h-4 w-4 mt-0.5 shrink-0 transition-transform ${isCollapsed ? '-rotate-90' : ''} ${textSecondary}`} />
                    <span>
                      <span className={`block text-sm font-semibold ${textPrimary}`}>{section.title}</span>
                      <span className={`block text-xs ${textSecondary}`}>{section.description}</span>
                    </span>
                  </button>
                  <div className="flex flex-col items-center gap-1">
                    <span className={`flex items-center gap-1 text-[11px] font-medium uppercase tracking-wide ${textSecondary}`}>
                      <MonitorSmartphone className="h-3 w-3" />
                      {t('profile.notifications.platform', 'Platform')}
                    </span>
                    {platformAll.any && (
                      <Switch
                        size="sm"
                        checked={platformAll.on}
                        disabled={saving}
                        onCheckedChange={(v) => toggleSection(section, 'platform', v)}
                        aria-label={`${section.title} — ${t('profile.notifications.allPlatform', 'all platform notifications')}`}
                        className="cursor-pointer"
                      />
                    )}
                  </div>
                  <div className="flex flex-col items-center gap-1">
                    <span className={`flex items-center gap-1 text-[11px] font-medium uppercase tracking-wide ${textSecondary}`}>
                      <Mail className="h-3 w-3" />
                      {t('profile.notifications.email', 'Email')}
                    </span>
                    {emailAll.any && (
                      <Switch
                        size="sm"
                        checked={emailAll.on}
                        disabled={saving}
                        onCheckedChange={(v) => toggleSection(section, 'email', v)}
                        aria-label={`${section.title} — ${t('profile.notifications.allEmail', 'all emails')}`}
                        className="cursor-pointer"
                      />
                    )}
                  </div>
                </div>
                {!isCollapsed &&
                  section.events.map((e) => (
                    <div key={e.key} className={`grid grid-cols-[1fr_72px_72px] items-center gap-2 px-3 py-2.5 border-t ${rowBorder}`}>
                      <div className="pl-6">
                        <p className={`text-sm flex items-center gap-1.5 ${textPrimary}`}>
                          {e.label}
                          {e.locked && <Lock className={`h-3 w-3 ${textSecondary}`} aria-label={t('profile.notifications.locked', 'Always on')} />}
                        </p>
                        <p className={`text-xs ${textSecondary}`}>{e.description}</p>
                      </div>
                      <div className="flex justify-center">{channelCell(e, 'platform')}</div>
                      <div className="flex justify-center">{channelCell(e, 'email')}</div>
                    </div>
                  ))}
              </div>
            );
          })
        )}
      </CardContent>
    </Card>
  );
}
