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
import { apiMessage, type ConfigView, type TFn } from './types';

interface Props {
  config: ConfigView;
  t: TFn;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export default function FlytbaseCredentialsDialog({ config, t, onClose, onSaved }: Props) {
  const custom = config.flytbase.custom;
  const [orgId, setOrgId] = useState(custom ? config.flytbase.org_id ?? '' : '');
  const [token, setToken] = useState('');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await axios.put('/api/admin/status/config', { section: 'flytbase', org_id: orgId, api_token: token || null });
      toast.success(t('statusPage.toast.saved'));
      await onSaved();
      onClose();
    } catch (err) {
      toast.error(apiMessage(err, t('statusPage.toast.saveFailed')));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="text-base">{t('statusPage.flytbaseDialog.title')}</DialogTitle>
          <DialogDescription className="text-xs">{t('statusPage.flytbaseDialog.description')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label className="text-xs">{t('statusPage.flytbaseDialog.orgId')}</Label>
            <Input className="h-8 text-xs" value={orgId} onChange={(e) => setOrgId(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t('statusPage.flytbaseDialog.token')}</Label>
            <Input
              type="password"
              value={token}
              placeholder={custom ? t('statusPage.keepExisting') : ''}
              onChange={(e) => setToken(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose} className="h-8 text-xs">
            {t('statusPage.cancel')}
          </Button>
          <Button
            onClick={save}
            disabled={saving || orgId.trim().length < 4 || (!custom && !token.trim())}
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
