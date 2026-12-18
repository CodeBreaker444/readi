'use client';

import { FeatureGate } from '@/components/permissions/FeatureGate';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import '@/lib/i18n/config';
import axios from 'axios';
import { CheckCircle2, Eye, EyeOff, Loader2, Save, Trash2, Wifi } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useTheme } from '../useTheme';

interface FormState {
  base_url: string;
  username: string;
  password: string;
  client_id: string;
  easa_operator_code: string;
  pfx_content: string;
  pfx_password: string;
}

const EMPTY: FormState = {
  base_url: '',
  username: '',
  password: '',
  client_id: '',
  easa_operator_code: '',
  pfx_content: '',
  pfx_password: '',
};

export default function DFlightSettings() {
  const { t } = useTranslation();
  const { isDark } = useTheme();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showPfxPassword, setShowPfxPassword] = useState(false);
  const [passwordSet, setPasswordSet] = useState(false);
  const [pfxPasswordSet, setPfxPasswordSet] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [removePfx, setRemovePfx] = useState(false);
  // The stored certificate never leaves the server; this only records that one exists.
  // form.pfx_content holds just a file the user picked in this session.
  const [pfxSet, setPfxSet] = useState(false);
  const hasStoredPfx = pfxSet || form.pfx_content !== '' || pfxPasswordSet;

  const handleRemovePfx = () => {
    setForm((f) => ({ ...f, pfx_content: '', pfx_password: '' }));
    setPfxPasswordSet(false);
    setPfxSet(false);
    setRemovePfx(true);
  };

  // Validation: at least one of password or PFX certificate must be present
  const hasAuthMethod = (form.password.trim() !== '' || passwordSet) || (pfxSet || form.pfx_content !== '' || pfxPasswordSet);
  const validationError = !hasAuthMethod ? t('dflight.settings.toast.authRequired') : null;

  // Pre-production hosts (pre.d-flight.it, pre-ussp.d-flight.it, …) need the client id in the URL.
  const urlClientIdError = (() => {
    const raw = form.base_url.trim();
    const cid = form.client_id.trim();
    if (!raw) return null;
    try {
      const u = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
      if (!/^pre(-[a-z0-9-]+)?\.d-flight\.it$/i.test(u.hostname)) return null;
      if (u.pathname.split('/').filter(Boolean).includes(cid)) return null;
      return 'The URL must include the client ID.';
    } catch {
      return null;
    }
  })();

  const card  = isDark ? 'bg-[#0c0f1a] border-slate-800 shadow-sm' : 'bg-white border-gray-200 shadow-sm';
  const inputCls = isDark ? 'bg-slate-950 border-slate-700 text-slate-200 placeholder:text-slate-400' : '';
  const labelCls = isDark ? 'text-slate-400' : 'text-gray-500';

  const set = (key: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const handlePfxFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        const buffer = event.target?.result as ArrayBuffer;
        // Convert binary buffer to base64 for storage
        const base64Content = btoa(
          new Uint8Array(buffer).reduce((data, byte) => data + String.fromCharCode(byte), '')
        );
        setForm((f) => ({ ...f, pfx_content: base64Content }));
        setRemovePfx(false);
      };
      reader.readAsArrayBuffer(file);
    }
  };

  const load = useCallback(async () => {
    try {
      const { data } = await axios.get('/api/settings/dflight');
      if (data.data) {
        setForm({
          base_url:           data.data.base_url           ?? '',
          username:           data.data.username           ?? '',
          password:           '',
          client_id:          data.data.client_id          ?? '',
          easa_operator_code: data.data.easa_operator_code ?? '',
          pfx_content:        '',
          pfx_password:       '',
        });
        setPasswordSet(data.data.password_set ?? false);
        setPfxPasswordSet(data.data.pfx_password_set ?? false);
        setPfxSet(data.data.pfx_set ?? false);
      }
    } catch {
      toast.error(t('dflight.settings.toast.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { load(); }, [load]);

  async function handleSave() {
    if (!form.base_url.trim() || !form.username.trim() || !form.client_id.trim()) {
      toast.error(t('dflight.settings.toast.validationError'));
      return;
    }
    if (!hasAuthMethod) {
      toast.error(t('dflight.settings.toast.authRequired'));
      return;
    }
    if (urlClientIdError) {
      toast.error(urlClientIdError);
      return;
    }
    setSaving(true);
    try {
      const payload: Record<string, string | boolean | null> = {
        base_url:           form.base_url.trim(),
        username:           form.username.trim(),
        client_id:          form.client_id.trim(),
        easa_operator_code: form.easa_operator_code.trim() || null,
        password:           form.password.trim() || '__KEEP__',
        pfx_content:        form.pfx_content || null,
        pfx_password:       form.pfx_password.trim() || '__KEEP__',
        remove_pfx:         removePfx && form.pfx_content === '',
      };
      await axios.post('/api/settings/dflight', payload);
      setSaved(true);
      setPasswordSet(form.password.trim() !== '' || passwordSet);
      setPfxPasswordSet(form.pfx_password.trim() !== '' || pfxPasswordSet);
      if (form.pfx_content !== '') setPfxSet(true);
      setForm((f) => ({ ...f, password: '', pfx_password: '', pfx_content: '' }));
      setRemovePfx(false);
      setTimeout(() => setSaved(false), 2500);
      toast.success(t('dflight.settings.toast.saved'));
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? t('dflight.settings.toast.saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  const field = (
    key: keyof FormState,
    labelText: string,
    placeholder: string,
    opts?: { mono?: boolean },
  ) => (
    <div className="space-y-1.5">
      <Label className={`text-xs ${labelCls}`}>{labelText}</Label>
      <Input
        value={form[key]}
        onChange={set(key)}
        placeholder={placeholder}
        className={`h-9 text-xs ${opts?.mono ? 'font-mono' : ''} ${inputCls}`}
      />
    </div>
  );

  return (
    <div className="space-y-6">
      <div className={`rounded-xl border p-4 sm:p-6 space-y-5 ${card}`}>
        <div className="flex items-center gap-3">
          <div className={`p-2 rounded-lg shrink-0 ${isDark ? 'bg-violet-500/10' : 'bg-violet-50'}`}>
            <Wifi className="h-4 w-4 text-violet-500" />
          </div>
          <div>
            <h2 className={`text-sm font-semibold ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>
              {t('dflight.settings.title')}
            </h2>
            <p className={`text-xs ${labelCls}`}>{t('dflight.settings.subtitle')}</p>
          </div>
        </div>

        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className={`h-9 rounded-lg animate-pulse ${isDark ? 'bg-slate-800' : 'bg-gray-100'}`} />
            ))}
          </div>
        ) : (
          <div className="space-y-5">
            {/* Connection */}
            <div>
              <p className={`text-[10px] font-semibold uppercase tracking-wider mb-3 ${isDark ? 'text-slate-500' : 'text-gray-400'}`}>
                {t('dflight.settings.sectionConnection')}
              </p>
              <div className="grid gap-4 sm:grid-cols-1 max-w-md">
                {field('base_url', t('dflight.settings.baseUrl'), t('dflight.settings.baseUrlPlaceholder'), { mono: false })}
              </div>
            </div>

            {/* Credentials */}
            <div>
              <p className={`text-[10px] font-semibold uppercase tracking-wider mb-3 ${isDark ? 'text-slate-500' : 'text-gray-400'}`}>
                {t('dflight.settings.sectionCredentials')}
              </p>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {field('username', t('dflight.settings.username'), t('dflight.settings.usernamePlaceholder'))}

                {/* Password - Optional */}
                <div className="space-y-1.5">
                  <Label className={`text-xs ${labelCls}`}>
                    {t('dflight.settings.password')}
                    <span className={`ml-2 text-[10px] ${isDark ? 'text-slate-500' : 'text-gray-400'}`}>
                      (Optional)
                    </span>
                    {passwordSet && (
                      <span className={`ml-2 text-[10px] ${isDark ? 'text-emerald-400' : 'text-emerald-600'}`}>
                        ({t('dflight.settings.passwordSet')})
                      </span>
                    )}
                  </Label>
                  <div className="relative">
                    <Input
                      value={form.password}
                      onChange={set('password')}
                      placeholder={passwordSet ? t('dflight.settings.passwordKeep') : t('dflight.settings.passwordPlaceholder')}
                      type={showPassword ? 'text' : 'password'}
                      className={`h-9 text-xs pr-9 ${inputCls}`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className={`absolute right-2.5 top-1/2 -translate-y-1/2 ${isDark ? 'text-slate-500 hover:text-slate-300' : 'text-gray-400 hover:text-gray-600'}`}
                    >
                      {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>

                {field('client_id', t('dflight.settings.clientId'), t('dflight.settings.clientIdPlaceholder'), { mono: false })}
              </div>
            </div>

            {/* Operator */}
            <div>
              <p className={`text-[10px] font-semibold uppercase tracking-wider mb-3 ${isDark ? 'text-slate-500' : 'text-gray-400'}`}>
                Operator
              </p>
              <div className="max-w-xs">
                {field('easa_operator_code', 'EASA Operator Code', 'e.g. ITAhhd2jm2pbdinl', { mono: false })}
              </div>
              <p className={`text-[11px] mt-1.5 ${isDark ? 'text-slate-500' : 'text-gray-400'}`}>
                Your EASA operator registration code issued by ENAC.  
              </p>
            </div>

            {/* PFX Certificate - Optional */}
            <div>
              <p className={`text-[10px] font-semibold uppercase tracking-wider mb-3 ${isDark ? 'text-slate-500' : 'text-gray-400'}`}>
                PFX Certificate
                <span className={`ml-2 text-[10px] ${isDark ? 'text-slate-500' : 'text-gray-400'}`}>
                  (Optional - Required for accessing dflight features)
                </span>
              </p>
              <div className="space-y-4 max-w-md">
                {/* Stored certificate status */}
                <div className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs ${
                  hasStoredPfx
                    ? (isDark ? 'border-amber-500/30 bg-amber-500/10 text-amber-300' : 'border-amber-200 bg-amber-50 text-amber-700')
                    : (isDark ? 'border-slate-700 text-slate-400' : 'border-gray-200 text-gray-500')
                }`}>
                  <span>
                    {hasStoredPfx
                      ? 'A certificate is stored and is sent with every D-Flight request. Remove it if this account does not need a certificate.'
                      : removePfx
                        ? 'Certificate will be removed when you save.'
                        : 'No certificate stored. Requests use username/password only.'}
                  </span>
                  {hasStoredPfx && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleRemovePfx}
                      className="h-7 text-[11px] gap-1 shrink-0 text-red-500 border-red-300"
                    >
                      <Trash2 className="h-3 w-3" /> Remove certificate
                    </Button>
                  )}
                </div>

                {/* PFX File Upload */}
                <div className="space-y-1.5">
                  <Label className={`text-xs ${labelCls}`}>
                    PFX File
                    {(form.pfx_content || pfxSet) && (
                      <span className={`ml-2 text-[10px] ${isDark ? 'text-emerald-400' : 'text-emerald-600'}`}>
                        ({form.pfx_content ? 'New file selected' : 'Certificate stored'})
                      </span>
                    )}
                  </Label>
                  <Input
                    type="file"
                    accept=".pfx,.p12"
                    onChange={handlePfxFileChange}
                    className={`h-9 text-xs ${inputCls}`}
                  />
                </div>

                {/* PFX Password */}
                <div className="space-y-1.5">
                  <Label className={`text-xs ${labelCls}`}>
                    PFX Password
                    {pfxPasswordSet && (
                      <span className={`ml-2 text-[10px] ${isDark ? 'text-emerald-400' : 'text-emerald-600'}`}>
                        (Password set)
                      </span>
                    )}
                  </Label>
                  <div className="relative">
                    <Input
                      value={form.pfx_password}
                      onChange={set('pfx_password')}
                      placeholder={pfxPasswordSet ? 'Keep existing password' : 'Enter PFX password'}
                      type={showPfxPassword ? 'text' : 'password'}
                      className={`h-9 text-xs pr-9 ${inputCls}`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPfxPassword((v) => !v)}
                      className={`absolute right-2.5 top-1/2 -translate-y-1/2 ${isDark ? 'text-slate-500 hover:text-slate-300' : 'text-gray-400 hover:text-gray-600'}`}
                    >
                      {showPfxPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
              </div>
              <p className={`text-[11px] mt-1.5 ${isDark ? 'text-slate-500' : 'text-gray-400'}`}>
                Upload your PFX certificate file and its password for secure D-Flight API authentication.
              </p>
            </div>
          </div>
        )}

        <div className="flex items-center gap-2 pt-1">
          <FeatureGate feature="settings_integrations" require="edit">
            <Button
              size="sm"
              onClick={handleSave}
              disabled={saving || loading || !hasAuthMethod}
              className="h-8 text-xs bg-violet-600 hover:bg-violet-500 text-white gap-1.5"
            >
              {saving
                ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                : saved
                  ? <CheckCircle2 className="h-3.5 w-3.5" />
                  : <Save className="h-3.5 w-3.5" />}
              {saved ? t('dflight.settings.saved') : t('dflight.settings.save')}
            </Button>
          </FeatureGate>
        </div>

        {validationError && !loading && (
          <div className={`text-xs text-red-500 mt-2 ${isDark ? 'text-red-400' : ''}`}>
            {validationError}
          </div>
        )}
      </div>
    </div>
  );
}
