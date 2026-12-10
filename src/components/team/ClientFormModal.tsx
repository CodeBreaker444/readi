'use client';

import { localizeText } from '@/lib/api-error-message';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import axios from 'axios';
import { CheckCircle2, Copy, Eye, EyeOff, Loader2, RefreshCw, XCircle } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ClientData } from '../tables/ClientColumn';

const PAYMENT_TERMS = [
  'Net 15',
  'Net 30',
  'Net 45',
  'Net 60',
  'Net 90',
  'Due on Receipt',
  'Prepaid',
];


interface ClientFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode: 'add' | 'edit';
  clientData?: ClientData;
  onSubmit: (data: any) => Promise<void>;
  isDark: boolean;
  onPortalUpdated?: () => void;
}

const USERNAME_REGEX = /^[a-z0-9_.@+-]+$/;
const USERNAME_STRIP = /[^a-z0-9_.@+-]/g;

type UsernameStatus = 'idle' | 'checking' | 'available' | 'taken' | 'invalid';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_REGEX = /^\+?[0-9\s\-().]+$/;
const POSTAL_REGEX = /^[A-Za-z0-9][A-Za-z0-9\s-]*$/;
const CLIENT_CODE_REGEX = /^[A-Za-z0-9_-]+$/;

/** Adds https:// when the user typed a bare domain such as "example.com". */
const normalizeWebsite = (value: string) => {
  const v = value.trim();
  if (!v) return '';
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : `https://${v}`;
};

const isValidWebsite = (value: string) => {
  try {
    const url = new URL(normalizeWebsite(value));
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    // Needs a real hostname: labels of letters/digits/hyphens and a 2+ letter TLD (or localhost)
    return url.hostname === 'localhost'
      || /^(?!-)([a-z0-9-]{1,63}(?<!-)\.)+[a-z]{2,63}$/i.test(url.hostname);
  } catch {
    return false;
  }
};

type FieldErrors = Partial<Record<keyof FormState, string>>;

/** Returns the i18n key of the field's error, or '' when the value is valid. */
const validateField = (key: keyof FormState, form: FormState, mode: 'add' | 'edit'): string => {
  const value = (form[key] ?? '').toString().trim();
  switch (key) {
    case 'client_name':
      return value ? '' : 'clientFormToast.nameRequired';
    case 'client_email':
      if (mode !== 'add') return '';
      if (!value) return 'clientFormToast.emailRequired';
      return EMAIL_REGEX.test(value) ? '' : 'clientFormToast.emailInvalid';
    case 'client_website':
      return !value || isValidWebsite(value) ? '' : 'clientFormToast.websiteInvalid';
    case 'client_phone': {
      if (!value) return '';
      const digits = value.replace(/\D/g, '').length;
      return PHONE_REGEX.test(value) && digits >= 6 && digits <= 15 ? '' : 'clientFormToast.phoneInvalid';
    }
    case 'client_postal_code':
      return !value || POSTAL_REGEX.test(value) ? '' : 'clientFormToast.postalCodeInvalid';
    case 'client_code':
      return !value || CLIENT_CODE_REGEX.test(value) ? '' : 'clientFormToast.clientCodeInvalid';
    case 'credit_limit':
      return !value || (Number.isFinite(Number(value)) && Number(value) >= 0) ? '' : 'clientFormToast.creditLimitInvalid';
    case 'contract_end_date':
      return form.contract_start_date && form.contract_end_date && form.contract_end_date < form.contract_start_date
        ? 'clientFormToast.contractDatesInvalid' : '';
    default:
      return '';
  }
};

const VALIDATED_FIELDS: (keyof FormState)[] = [
  'client_name', 'client_code', 'client_website', 'client_email', 'client_phone',
  'client_postal_code', 'contract_end_date', 'credit_limit',
];

type FormState = {
  client_name: string;
  client_legal_name: string;
  client_code: string;
  client_email: string;
  client_phone: string;
  client_website: string;
  client_address: string;
  client_city: string;
  client_state: string;
  client_postal_code: string;
  payment_terms: string;
  credit_limit: string;
  contract_start_date: string;
  contract_end_date: string;
  client_active: string;
  username: string;
};

const defaultForm: FormState = {
  client_name: '',
  client_legal_name: '',
  client_code: '',
  client_email: '',
  client_phone: '',
  client_website: '',
  client_address: '',
  client_city: '',
  client_state: '',
  client_postal_code: '',
  payment_terms: '',
  credit_limit: '',
  contract_start_date: '',
  contract_end_date: '',
  client_active: 'Y',
  username: '',
};

const buildFormState = (clientData?: ClientData): FormState => {
  if (!clientData) return defaultForm;
  return {
    ...defaultForm,
    ...clientData,
    client_legal_name: clientData.client_legal_name ?? '',
    client_code: clientData.client_code ?? '',
    client_email: clientData.client_email ?? '',
    client_phone: clientData.client_phone ?? '',
    client_website: clientData.client_website ?? '',
    client_address: clientData.client_address ?? '',
    client_city: clientData.client_city ?? '',
    client_state: clientData.client_state ?? '',
    client_postal_code: clientData.client_postal_code ?? '',
    payment_terms: clientData.payment_terms ?? '',
    credit_limit: clientData.credit_limit?.toString() || '',
    contract_start_date: clientData.contract_start_date || '',
    contract_end_date: clientData.contract_end_date || '',
    username: clientData.username || '',
  };
};

export function ClientFormModal({ isOpen, onClose, mode, clientData, onSubmit, isDark, onPortalUpdated }: ClientFormModalProps) {
  const { t } = useTranslation();
  const [formData, setFormData] = useState<FormState>(buildFormState(clientData));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [usernameStatus, setUsernameStatus] = useState<UsernameStatus>('idle');
  const [generatedPassword, setGeneratedPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [copied, setCopied] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const usernameTouched = useRef(false);
  const [portalEmail, setPortalEmail] = useState('');
  const [portalBusy, setPortalBusy] = useState<'save' | 'reset' | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});

  const setFieldError = (key: keyof FormState, form: FormState) =>
    setErrors((prev) => ({ ...prev, [key]: validateField(key, form, mode) }));

  /** Validates on blur; the end date is re-checked too when the start date changes. */
  const blur = (key: keyof FormState) => () => {
    setFieldError(key, formData);
    if (key === 'contract_start_date') setFieldError('contract_end_date', formData);
  };

  const makePassword = () =>
    Array.from(crypto.getRandomValues(new Uint8Array(12)))
      .map((b) => 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[b % 62])
      .join('');

  // Reset form when modal opens
  useEffect(() => {
    if (isOpen) {
      setFormData(buildFormState(clientData));
      setUsernameStatus('idle');
      usernameTouched.current = false;
      setPortalEmail(clientData?.portal_email ?? clientData?.client_email ?? '');
      setPortalBusy(null);
      setGeneratedPassword(mode === 'add' ? makePassword() : '');
      setShowPassword(false);
      setCopied(false);
      setErrors({});
    }
  }, [isOpen, clientData]);

  const checkUsername = useCallback((value: string) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);

    if (!value || value.length < 3) {
      setUsernameStatus(value.length > 0 ? 'invalid' : 'idle');
      return;
    }

    if (!USERNAME_REGEX.test(value)) {
      setUsernameStatus('invalid');
      return;
    }

    setUsernameStatus('checking');
    debounceRef.current = setTimeout(async () => {
      try {
        const res = await axios.get(`/api/client/check-username?username=${encodeURIComponent(value)}`);
        setUsernameStatus(res.data.available ? 'available' : 'taken');
      } catch {
        setUsernameStatus('idle');
      }
    }, 350);
  }, []);

  const set = (key: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    const next = { ...formData, [key]: value };
    setFormData((prev) => ({ ...prev, [key]: value }));
    // Once a field shows an error, re-check it as the user types so it clears when fixed
    if (errors[key]) setFieldError(key, next);
    if (key === 'contract_start_date' && errors.contract_end_date) setFieldError('contract_end_date', next);
    // Portal user defaults to the contact email until the admin edits it themselves
    if (key === 'client_email' && mode === 'add' && !usernameTouched.current) {
      const v = value.trim().toLowerCase().replace(USERNAME_STRIP, '').slice(0, 100);
      setFormData((prev) => ({ ...prev, username: v }));
      checkUsername(v);
    }
  };

  const savePortalUser = async (resetPassword: boolean) => {
    if (!clientData?.client_id) return;
    const username = formData.username.trim().toLowerCase();
    const email = portalEmail.trim().toLowerCase();
    if (!resetPassword) {
      if (!USERNAME_REGEX.test(username) || username.length < 3) {
        toast.error(t('clientFormToast.usernameInvalid'));
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        toast.error(t('clientFormToast.emailInvalid'));
        return;
      }
    }
    setPortalBusy(resetPassword ? 'reset' : 'save');
    try {
      const res = await axios.post('/api/client/portal-user', {
        client_id: clientData.client_id,
        ...(resetPassword ? { reset_password: true } : { username, email }),
      });
      if (res.data.code === 1) {
        toast.success(resetPassword ? 'New password generated and emailed to the client' : 'Portal user updated');
        onPortalUpdated?.();
      } else {
        toast.error(res.data.error || localizeText('Failed to update portal user'));
      }
    } catch (err: any) {
      const d = err?.response?.data;
      const fieldErr = d?.errors && Object.values(d.errors).flat().find(Boolean);
      toast.error((fieldErr as string) || d?.error || localizeText('Failed to update portal user'));
    } finally {
      setPortalBusy(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const nextErrors: FieldErrors = {};
    for (const key of VALIDATED_FIELDS) {
      const err = validateField(key, formData, mode);
      if (err) nextErrors[key] = err;
    }
    setErrors(nextErrors);
    const firstError = VALIDATED_FIELDS.map((k) => nextErrors[k]).find(Boolean);
    if (firstError) {
      toast.error(t(firstError));
      return;
    }

    if (mode === 'add') {
      if (!formData.username) {
        toast.error(t('clientFormToast.usernameRequired'));
        return;
      }
      if (usernameStatus === 'taken') {
        toast.error(t('clientFormToast.usernameTaken'));
        return;
      }
      if (usernameStatus === 'invalid') {
        toast.error(t('clientFormToast.usernameInvalid'));
        return;
      }
    }
    setIsSubmitting(true);
    try {
      await onSubmit({
        ...formData,
        client_name: formData.client_name.trim(),
        client_phone: formData.client_phone.trim(),
        client_postal_code: formData.client_postal_code.trim(),
        password: mode === 'add' ? generatedPassword : undefined,
        credit_limit: formData.credit_limit ? parseFloat(formData.credit_limit) : undefined,
        contract_start_date: formData.contract_start_date || undefined,
        contract_end_date: formData.contract_end_date || undefined,
        client_email: mode === 'add' ? (formData.client_email.trim() || undefined) : undefined,
        client_website: normalizeWebsite(formData.client_website) || undefined,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(generatedPassword);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const inputClass = `h-9 text-sm ${isDark ? 'bg-[#0a0e1a] border-white/[0.08] text-slate-200 placeholder:text-slate-400' : ''}`;
  const labelClass = `text-xs font-medium pb-1.5 block ${isDark ? 'text-slate-400' : 'text-slate-600'}`;

  const fieldClass = (key: keyof FormState) =>
    `${inputClass} ${errors[key] ? 'border-rose-500 focus-visible:ring-rose-500/30' : ''}`;

  const fieldError = (key: keyof FormState) => errors[key] ? (
    <span className="flex items-center gap-1 text-rose-500 text-[11px] mt-1">
      <XCircle size={11} className="shrink-0" /> {t(errors[key]!)}
    </span>
  ) : null;

  const usernameHint = () => {
    if (mode === 'edit') return null;
    if (usernameStatus === 'checking') return (
      <span className="flex items-center gap-1 text-slate-400 text-[11px] mt-1">
        <Loader2 size={11} className="animate-spin" /> Checking…
      </span>
    );
    if (usernameStatus === 'available') return (
      <span className="flex items-center gap-1 text-emerald-500 text-[11px] mt-1">
        <CheckCircle2 size={11} /> Available
      </span>
    );
    if (usernameStatus === 'taken') return (
      <span className="flex items-center gap-1 text-rose-500 text-[11px] mt-1">
        <XCircle size={11} /> Already taken
      </span>
    );
    if (usernameStatus === 'invalid') return (
      <span className="flex items-center gap-1 text-amber-500 text-[11px] mt-1">
        <XCircle size={11} /> Min 3 chars, lowercase letters, numbers and . _ @ + - only
      </span>
    );
    return null;
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className={`max-w-2xl max-h-[90vh] overflow-y-auto ${isDark ? 'bg-[#0f1320] border-white/[0.08] text-slate-100' : ''}`}>
        <DialogHeader>
          <DialogTitle className={`text-base font-bold ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>
            {mode === 'add' ? 'Add New Client' : 'Edit Client'}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="space-y-5 mt-1">

          {/* Basic Info */}
          <div>
            <p className={`text-[10px] font-bold uppercase tracking-widest mb-3 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>Basic Information</p>
            <div className="grid grid-cols-2 gap-4">
              <div className="col-span-2 md:col-span-1">
                <label className={labelClass}>Client Name *</label>
                <Input className={fieldClass('client_name')} value={formData.client_name} onChange={set('client_name')} onBlur={blur('client_name')} placeholder="Acme Corporation" maxLength={255} aria-invalid={!!errors.client_name} />
                {fieldError('client_name')}
              </div>
              <div className="col-span-2 md:col-span-1">
                <label className={labelClass}>Legal Name</label>
                <Input className={inputClass} value={formData.client_legal_name} onChange={set('client_legal_name')} placeholder="Acme Corp Ltd." maxLength={255} />
              </div>
              <div>
                <label className={labelClass}>Client Code</label>
                <Input className={fieldClass('client_code')} value={formData.client_code} onChange={set('client_code')} onBlur={blur('client_code')} placeholder="ACM-001" maxLength={50} aria-invalid={!!errors.client_code} />
                {fieldError('client_code')}
              </div>
              <div>
                <label className={labelClass}>Website</label>
                <Input
                  className={fieldClass('client_website')}
                  value={formData.client_website}
                  onChange={set('client_website')}
                  onBlur={blur('client_website')}
                  placeholder="https://example.com"
                  type="text"
                  inputMode="url"
                  autoComplete="url"
                  maxLength={2048}
                  aria-invalid={!!errors.client_website}
                />
                {fieldError('client_website')}
              </div>
            </div>
          </div>

          {/* Contact */}
          <div>
            <p className={`text-[10px] font-bold uppercase tracking-widest mb-3 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>Contact Details</p>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Email {mode === 'add' && <span className="text-rose-500">*</span>}</label>
                <Input
                  className={fieldClass('client_email')}
                  value={formData.client_email}
                  onChange={set('client_email')}
                  onBlur={blur('client_email')}
                  type="email"
                  placeholder="contact@company.com"
                  maxLength={255}
                  readOnly={mode === 'edit'}
                  aria-invalid={!!errors.client_email}
                />
                {fieldError('client_email')}
              </div>
              <div>
                <label className={labelClass}>Phone</label>
                <Input className={fieldClass('client_phone')} value={formData.client_phone} onChange={set('client_phone')} onBlur={blur('client_phone')} type="tel" placeholder="+1 555 000 0000" maxLength={50} aria-invalid={!!errors.client_phone} />
                {fieldError('client_phone')}
              </div>
            </div>
          </div>

          {/* Portal Access — only shown in add mode */}
          {mode === 'add' && (
            <div>
              <p className={`text-[10px] font-bold uppercase tracking-widest mb-3 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>Portal Access</p>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className={labelClass}>Username *</label>
                  <Input
                    className={`${inputClass} ${usernameStatus === 'taken' || usernameStatus === 'invalid' ? 'border-rose-500' : usernameStatus === 'available' ? 'border-emerald-500' : ''}`}
                    value={formData.username}
                    maxLength={100}
                    onChange={(e) => {
                      const v = e.target.value.toLowerCase().replace(USERNAME_STRIP, '');
                      usernameTouched.current = true;
                      setFormData((p) => ({ ...p, username: v }));
                      checkUsername(v);
                    }}
                    placeholder="Defaults to the contact email"
                    autoComplete="off"
                  />
                  {usernameHint()}
                  {!usernameTouched.current && formData.username && (
                    <span className="text-[11px] text-slate-400 mt-1 block">Auto-filled from contact email — edit to override.</span>
                  )}
                </div>
                <div>
                  <label className={labelClass}>Temporary Password</label>
                  <div className="flex items-center gap-1.5">
                    <div className={`flex flex-1 items-center h-9 rounded-md border px-3 text-sm font-mono tracking-wider ${isDark ? 'bg-[#0a0e1a] border-white/[0.08] text-slate-200' : 'bg-slate-50 border-slate-200 text-slate-800'}`}>
                      {showPassword ? generatedPassword : '•'.repeat(generatedPassword.length)}
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className={`h-9 cursor-pointer w-9 flex items-center justify-center rounded-md border ${isDark ? 'border-white/[0.08] hover:bg-white/[0.06] text-slate-400' : 'border-slate-200 hover:bg-slate-100 text-slate-500'}`}
                    >
                      {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                    <button
                      type="button"
                      onClick={handleCopy}
                      title="Copy password"
                      className={`h-9 cursor-pointer w-9 flex items-center justify-center rounded-md border transition-colors ${
                        copied
                          ? 'border-emerald-500 bg-emerald-500 text-white'
                          : isDark ? 'border-white/[0.08] hover:bg-white/[0.06] text-slate-400' : 'border-slate-200 hover:bg-slate-100 text-slate-500'
                      }`}
                    >
                      <Copy size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => { setCopied(false); setGeneratedPassword(makePassword()); }}
                      title="Regenerate password"
                      className={`h-9 cursor-pointer w-9 flex items-center justify-center rounded-md border ${isDark ? 'border-white/[0.08] hover:bg-white/[0.06] text-slate-400' : 'border-slate-200 hover:bg-slate-100 text-slate-500'}`}
                    >
                      <RefreshCw size={14} />
                    </button>
                  </div>
                  {copied && <span className="text-[11px] text-emerald-500 mt-1 block">Copied to clipboard!</span>}
                  <span className="text-[11px] text-slate-400 mt-1 block">Emailed to the client with their activation link.</span>
                </div>
              </div>
            </div>
          )}

          {/* Portal Access — edit mode */}
          {mode === 'edit' && clientData?.user_id && (
            <div>
              <p className={`text-[10px] font-bold uppercase tracking-widest mb-3 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>Portal Access</p>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className={labelClass}>Portal User</label>
                  <Input
                    className={inputClass}
                    value={formData.username}
                    onChange={(e) => setFormData((p) => ({ ...p, username: e.target.value.toLowerCase().replace(USERNAME_STRIP, '') }))}
                    autoComplete="off"
                  />
                </div>
                <div>
                  <label className={labelClass}>Portal Login Email</label>
                  <Input
                    className={inputClass}
                    type="email"
                    value={portalEmail}
                    onChange={(e) => setPortalEmail(e.target.value)}
                    autoComplete="off"
                  />
                </div>
              </div>
              <div className="flex gap-2 mt-3">
                <Button type="button" variant="outline" size="sm" disabled={portalBusy !== null} onClick={() => savePortalUser(false)}
                  className={isDark ? 'border-white/[0.08] text-slate-300 hover:bg-white/[0.06]' : ''}>
                  {portalBusy === 'save' && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />}
                  Save Portal User
                </Button>
                <Button type="button" variant="outline" size="sm" disabled={portalBusy !== null}
                  onClick={() => setResetConfirmOpen(true)}
                  className={isDark ? 'border-white/[0.08] text-slate-300 hover:bg-white/[0.06]' : ''}>
                  {portalBusy === 'reset' ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : <RefreshCw size={13} className="mr-1" />}
                  Reset Password
                </Button>
              </div>
              <AlertDialog open={resetConfirmOpen} onOpenChange={setResetConfirmOpen}>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Reset password?</AlertDialogTitle>
                    <AlertDialogDescription>
                      A new password will be generated and emailed to the client.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={() => savePortalUser(true)}>Reset Password</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          )}

          {/* Address */}
          <div>
            <p className={`text-[10px] font-bold uppercase tracking-widest mb-3 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>Address</p>
            <div className="space-y-3">
              <div>
                <label className={labelClass}>Street Address</label>
                <Input className={inputClass} value={formData.client_address} onChange={set('client_address')} placeholder="123 Main Street" />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className={labelClass}>City</label>
                  <Input className={inputClass} value={formData.client_city} onChange={set('client_city')} placeholder="New York" maxLength={100} />
                </div>
                <div>
                  <label className={labelClass}>State</label>
                  <Input className={inputClass} value={formData.client_state} onChange={set('client_state')} placeholder="NY" maxLength={100} />
                </div>
                <div>
                  <label className={labelClass}>Postal Code</label>
                  <Input className={fieldClass('client_postal_code')} value={formData.client_postal_code} onChange={set('client_postal_code')} onBlur={blur('client_postal_code')} placeholder="10001" maxLength={20} aria-invalid={!!errors.client_postal_code} />
                  {fieldError('client_postal_code')}
                </div>
              </div>
            </div>
          </div>

          {/* Contract */}
          <div>
            <p className={`text-[10px] font-bold uppercase tracking-widest mb-3 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>Contract & Billing</p>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Contract Start</label>
                <Input className={inputClass} type="date" value={formData.contract_start_date} onChange={set('contract_start_date')} onBlur={blur('contract_start_date')} max={formData.contract_end_date || undefined} />
              </div>
              <div>
                <label className={labelClass}>Contract End</label>
                <Input className={fieldClass('contract_end_date')} type="date" value={formData.contract_end_date} onChange={set('contract_end_date')} onBlur={blur('contract_end_date')} min={formData.contract_start_date || undefined} aria-invalid={!!errors.contract_end_date} />
                {fieldError('contract_end_date')}
              </div>
              <div>
                <label className={labelClass}>Payment Terms</label>
                <Select value={formData.payment_terms} onValueChange={(v) => setFormData((p) => ({ ...p, payment_terms: v }))}>
                  <SelectTrigger className={`h-9 text-sm ${isDark ? 'bg-[#0a0e1a] border-white/[0.08] text-slate-200' : ''}`}>
                    <SelectValue placeholder="Select terms" />
                  </SelectTrigger>
                  <SelectContent className={isDark ? "bg-[#0f1320] border-white/[0.08] text-slate-200" : ""}>
                    {PAYMENT_TERMS.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className={labelClass}>Credit Limit ($)</label>
                <Input className={fieldClass('credit_limit')} type="number" value={formData.credit_limit} onChange={set('credit_limit')} onBlur={blur('credit_limit')} placeholder="0.00" min="0" step="0.01" aria-invalid={!!errors.credit_limit} />
                {fieldError('credit_limit')}
              </div>
            </div>
          </div>

          {/* Status (edit only) */}
          {mode === 'edit' && (
            <div className="w-1/2">
              <label className={labelClass}>Status</label>
              <Select value={formData.client_active} onValueChange={(v) => setFormData((p) => ({ ...p, client_active: v }))}>
                <SelectTrigger className={`h-9 text-sm ${isDark ? 'bg-[#0a0e1a] border-white/[0.08] text-slate-200' : ''}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className={isDark ? "bg-[#0f1320] border-white/[0.08] text-slate-200" : ""}>
                  <SelectItem value="Y">Active</SelectItem>
                  <SelectItem value="N">Inactive</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2 border-t border-slate-200 dark:border-white/[0.08]">
            <Button type="button" variant="outline" size="sm" onClick={onClose} className={isDark ? 'border-white/[0.08] text-slate-300 hover:bg-white/[0.06]' : ''}>
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={isSubmitting || (mode === 'add' && (usernameStatus === 'taken' || usernameStatus === 'invalid' || usernameStatus === 'checking'))}
              className="gap-2 bg-violet-600 hover:bg-violet-700 text-white"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {mode === 'add' ? 'Add Client' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
