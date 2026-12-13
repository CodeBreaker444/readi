'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import axios from 'axios';
import { BellRing, ChevronLeft, ChevronRight, Loader2, Plus, Search, Send, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { z } from 'zod';
import type { StatusTheme } from './theme';
import { apiMessage, type TFn } from './types';

interface Props {
  emails: string[];
  theme: StatusTheme;
  t: TFn;
  onSaved: (emails: string[]) => void;
}

const PAGE_SIZE = 6;
// Same check the API applies, so the browser never accepts an address the server will reject.
const emailSchema = z.string().email();
const MAX_RECIPIENTS = 50;

export default function NotifyCard({ emails, theme, t, onSaved }: Props) {
  const [list, setList] = useState<string[]>(emails);
  const [input, setInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);

  // The page re-fetches every minute with a new array; reset only when the saved list really changed,
  // so unsaved edits survive the refresh.
  const savedKey = emails.join('\n');
  useEffect(() => setList(savedKey ? savedKey.split('\n') : []), [savedKey]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? list.filter((e) => e.includes(q)) : list;
  }, [list, query]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const visible = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);

  const dirty = JSON.stringify(list) !== JSON.stringify(emails);

  const add = () => {
    const parts = input
      .split(/[,;\s]+/)
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
    const invalid = parts.find((p) => !emailSchema.safeParse(p).success);
    if (invalid) {
      toast.error(t('statusPage.notify.invalidEmail', { email: invalid }));
      return;
    }
    const fresh = parts.filter((p, i) => parts.indexOf(p) === i && !list.includes(p));
    if (fresh.length === 0) {
      toast.info(t('statusPage.notify.alreadyAdded', { count: parts.length, email: parts[0] }));
      setInput('');
      return;
    }
    if (list.length + fresh.length > MAX_RECIPIENTS) {
      toast.error(t('statusPage.notify.limitReached', { max: MAX_RECIPIENTS }));
      return;
    }
    if (fresh.length < parts.length) {
      toast.info(t('statusPage.notify.someDuplicates', { count: parts.length - fresh.length }));
    }
    setList((l) => [...l, ...fresh]);
    setInput('');
  };

  const save = async () => {
    setSaving(true);
    try {
      const res = await axios.put('/api/admin/status/config', { section: 'notify', emails: list });
      if (res.data.code === 1) {
        onSaved(res.data.data.notify_emails);
        toast.success(t('statusPage.toast.saved'));
      }
    } catch (err) {
      toast.error(apiMessage(err, t('statusPage.toast.saveFailed')));
    } finally {
      setSaving(false);
    }
  };

  const test = async () => {
    setTesting(true);
    try {
      const res = await axios.post('/api/admin/status/test-email');
      if (res.data.code === 1) {
        toast.success(t('statusPage.notify.testSent', { count: res.data.data.recipients.length }));
      } else {
        const reason = res.data.data?.error;
        toast.error(reason ? `${t('statusPage.notify.testFailed')}: ${reason}` : t('statusPage.notify.testFailed'));
      }
    } catch (err) {
      toast.error(apiMessage(err, t('statusPage.notify.testFailed')));
    } finally {
      setTesting(false);
    }
  };

  return (
    <section className={theme.card}>
      <header className={`px-4 py-3 border-b ${theme.border}`}>
        <div className={`flex items-center gap-2 text-sm font-semibold ${theme.strong}`}>
          <BellRing className="h-4 w-4 text-violet-500" />
          {t('statusPage.notify.title')}
        </div>
        <p className={`mt-0.5 text-[11px] ${theme.muted}`}>{t('statusPage.notify.description')}</p>
      </header>

      <div className="px-4 py-3 space-y-3">
        <div className="flex gap-2">
          <Input
            type="email"
            placeholder="ops@example.com"
            value={input}
            className={theme.input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                add();
              }
            }}
          />
          <Button
            variant="outline"
            size="sm"
            onClick={add}
            disabled={!input.trim() || list.length >= MAX_RECIPIENTS}
            title={t('statusPage.notify.add')}
            className={`${theme.outlineBtn} w-8 p-0`}
          >
            <Plus className="h-3.5 w-3.5" />
          </Button>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <p className={theme.label}>{t('statusPage.notify.recipients', { count: list.length })}</p>
          </div>
          {list.length > 0 && (
            <div className="relative mb-2">
              <Search className={`pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 ${theme.muted}`} />
              <Input
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(0);
                }}
                placeholder={t('statusPage.notify.search')}
                className={`${theme.input} pl-8`}
              />
            </div>
          )}
          {list.length === 0 ? (
            <p className={`rounded-lg border border-dashed px-3 py-4 text-center text-[11px] ${theme.border} ${theme.muted}`}>
              {t('statusPage.notify.empty')}
            </p>
          ) : (
            <ul className={`rounded-lg border divide-y ${theme.border} ${theme.divide}`}>
              {visible.map((e) => (
                <li key={e} className={`flex items-center justify-between gap-2 px-3 py-2 text-xs ${theme.body}`}>
                  <span className="truncate">{e}</span>
                  <button
                    type="button"
                    aria-label={t('statusPage.notify.remove')}
                    onClick={() => setList((l) => l.filter((x) => x !== e))}
                    className={`shrink-0 rounded p-0.5 cursor-pointer ${theme.muted} hover:text-red-500`}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {list.length > 0 && filtered.length === 0 && (
            <p className={`py-3 text-center text-[11px] ${theme.muted}`}>{t('statusPage.notify.noMatches')}</p>
          )}
          {filtered.length > PAGE_SIZE && (
            <div className="mt-2 flex items-center justify-between">
              <span className={`text-[11px] ${theme.muted}`}>
                {t('statusPage.notify.pageOf', { page: currentPage + 1, total: pageCount })}
              </span>
              <div className="flex gap-1.5">
                <Button variant="outline" size="sm" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)} className={`${theme.smallBtn} w-7 p-0`} aria-label={t('statusPage.notify.prev')}>
                  <ChevronLeft className="h-3.5 w-3.5" />
                </Button>
                <Button variant="outline" size="sm" disabled={currentPage >= pageCount - 1} onClick={() => setPage(currentPage + 1)} className={`${theme.smallBtn} w-7 p-0`} aria-label={t('statusPage.notify.next')}>
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}
        </div>

        {dirty && <p className="text-[11px] text-yellow-600">{t('statusPage.notify.unsaved')}</p>}
      </div>

      <footer className={`flex justify-end gap-2 px-4 py-3 border-t ${theme.border}`}>
        <Button
          variant="outline"
          size="sm"
          onClick={test}
          disabled={testing || dirty || emails.length === 0}
          className={theme.outlineBtn}
        >
          {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
          {t('statusPage.notify.sendTest')}
        </Button>
        <Button
          size="sm"
          onClick={save}
          disabled={saving || !dirty}
          className="h-8 gap-1.5 text-xs bg-violet-600 hover:bg-violet-700 text-white"
        >
          {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {t('statusPage.save')}
        </Button>
      </footer>
    </section>
  );
}
