'use client';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import axios from 'axios';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { apiMessage, fileToBase64, type ConfigView, type TFn } from './types';

interface Props {
  /** 'certificate' (default): password + optional PFX. 'password': password-only monitor, no certificate. */
  mode?: 'certificate' | 'password';
  config: ConfigView;
  t: TFn;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export default function DFlightCredentialsDialog({ mode = 'certificate', config, t, onClose, onSaved }: Props) {
  const passwordOnly = mode === 'password';
  const cfg = passwordOnly ? config.dflight_pw : config.dflight;
  const custom = cfg.custom;
  const [form, setForm] = useState({
    base_url: custom ? cfg.base_url ?? '' : '',
    username: custom ? cfg.username ?? '' : '',
    client_id: custom ? cfg.client_id ?? '' : '',
    password: '',
    pfx_password: '',
  });
  const [pfxFile, setPfxFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showPfxPassword, setShowPfxPassword] = useState(false);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const urlClientIdError = (() => {
    const raw = form.base_url.trim();
    const cid = form.client_id.trim();
    if (!raw) return null;
    try {
      const u = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
      if (!/^pre(-[a-z0-9-]+)?\.d-flight\.it$/i.test(u.hostname)) return null;
      if (u.pathname.split('/').filter(Boolean).includes(cid)) return null;
      return `The URL must include the client ID. Enter it as ${u.origin}/${cid || '<client-id>'}`;
    } catch {
      return null;
    }
  })();

  const save = async () => {
    setSaving(true);
    try {
      const pfx_content = !passwordOnly && pfxFile ? await fileToBase64(pfxFile) : null;
      await axios.put('/api/admin/status/config', {
        section: passwordOnly ? 'dflight_pw' : 'dflight',
        base_url: form.base_url,
        username: form.username,
        client_id: form.client_id,
        password: form.password || null,
        ...(passwordOnly ? {} : { pfx_content }),
        ...(passwordOnly ? {} : { pfx_password: form.pfx_password || null }),
      });
      toast.success(t('statusPage.toast.saved'));
      await onSaved();
      onClose();
    } catch (err) {
      toast.error(apiMessage(err, t('statusPage.toast.saveFailed')));
    } finally {
      setSaving(false);
    }
  };

  const keep = custom ? t('statusPage.keepExisting') : '';

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="text-base">
            {t('statusPage.dflightDialog.title')} — {passwordOnly ? 'password login' : 'certificate login'}
          </DialogTitle>
          <DialogDescription className="text-xs">{t('statusPage.dflightDialog.description')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label className="text-xs">{t('statusPage.dflightDialog.baseUrl')}</Label>
            <Input className="h-8 text-xs" value={form.base_url} placeholder="https://d-flight.it" onChange={set('base_url')} />
            {urlClientIdError && <p className="text-[11px] text-red-500">{urlClientIdError}</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t('statusPage.dflightDialog.username')}</Label>
              <Input className="h-8 text-xs" value={form.username} onChange={set('username')} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t('statusPage.dflightDialog.clientId')}</Label>
              <Input className="h-8 text-xs" value={form.client_id} onChange={set('client_id')} />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t('statusPage.dflightDialog.password')}</Label>
            <div className="relative">
              <Input className="h-8 text-xs pr-8" type={showPassword ? 'text' : 'password'} value={form.password} placeholder={keep} onChange={set('password')} />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute inset-y-0 right-0 flex w-8 items-center justify-center text-slate-400 hover:text-slate-600"
              >
                {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>
          {!passwordOnly && (
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t('statusPage.dflightDialog.pfx')}</Label>
              <Input className="h-8 text-xs" type="file" accept=".pfx,.p12" onChange={(e) => setPfxFile(e.target.files?.[0] ?? null)} />
              {custom && cfg.has_pfx && !pfxFile && (
                <p className="text-[11px] text-slate-400">{t('statusPage.keepExisting')}</p>
              )}
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t('statusPage.dflightDialog.pfxPassword')}</Label>
              <div className="relative">
                <Input className="h-8 text-xs pr-8" type={showPfxPassword ? 'text' : 'password'} value={form.pfx_password} placeholder={keep} onChange={set('pfx_password')} />
                <button
                  type="button"
                  onClick={() => setShowPfxPassword((v) => !v)}
                  aria-label={showPfxPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-0 flex w-8 items-center justify-center text-slate-400 hover:text-slate-600"
                >
                  {showPfxPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose} className="h-8 text-xs">
            {t('statusPage.cancel')}
          </Button>
          <Button
            onClick={save}
            disabled={saving || !!urlClientIdError || !form.base_url.trim() || !form.username.trim() || !form.client_id.trim()}
            size="sm"
            className="h-8 gap-1.5 text-xs bg-violet-600 hover:bg-violet-700 text-white"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {t('statusPage.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
