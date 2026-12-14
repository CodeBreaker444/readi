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
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { apiMessage, fileToBase64, type ConfigView, type TFn } from './types';

interface Props {
  config: ConfigView;
  t: TFn;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export default function DFlightCredentialsDialog({ config, t, onClose, onSaved }: Props) {
  const custom = config.dflight.custom;
  const [form, setForm] = useState({
    base_url: custom ? config.dflight.base_url ?? '' : '',
    username: custom ? config.dflight.username ?? '' : '',
    client_id: custom ? config.dflight.client_id ?? '' : '',
    password: '',
    pfx_password: '',
  });
  const [pfxFile, setPfxFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async () => {
    setSaving(true);
    try {
      const pfx_content = pfxFile ? await fileToBase64(pfxFile) : null;
      await axios.put('/api/admin/status/config', {
        section: 'dflight',
        base_url: form.base_url,
        username: form.username,
        client_id: form.client_id,
        password: form.password || null,
        pfx_content,
        pfx_password: form.pfx_password || null,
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
          <DialogTitle className="text-base">{t('statusPage.dflightDialog.title')}</DialogTitle>
          <DialogDescription className="text-xs">{t('statusPage.dflightDialog.description')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label className="text-xs">{t('statusPage.dflightDialog.baseUrl')}</Label>
            <Input className="h-8 text-xs" value={form.base_url} placeholder="https://d-flight.it" onChange={set('base_url')} />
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
            <Input className="h-8 text-xs" type="password" value={form.password} placeholder={keep} onChange={set('password')} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t('statusPage.dflightDialog.pfx')}</Label>
              <Input className="h-8 text-xs" type="file" accept=".pfx,.p12" onChange={(e) => setPfxFile(e.target.files?.[0] ?? null)} />
              {custom && config.dflight.has_pfx && !pfxFile && (
                <p className="text-[11px] text-slate-400">{t('statusPage.keepExisting')}</p>
              )}
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t('statusPage.dflightDialog.pfxPassword')}</Label>
              <Input className="h-8 text-xs" type="password" value={form.pfx_password} placeholder={keep} onChange={set('pfx_password')} />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose} className="h-8 text-xs">
            {t('statusPage.cancel')}
          </Button>
          <Button
            onClick={save}
            disabled={saving || !form.base_url.trim() || !form.username.trim() || !form.client_id.trim()}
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
