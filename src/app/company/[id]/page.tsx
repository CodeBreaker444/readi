'use client';

import { localizeText } from '@/lib/api-error-message';
import DccVpnSettingsCard from '@/components/company/DccVpnSettingsCard';
import DeleteOwnerDialog from '@/components/company/DeleteOwnerDialog';
import LogoCropDialog from '@/components/company/LogoCropDialog';
import { OwnerData } from '@/components/tables/OwnerColumn';
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useTheme } from '@/components/useTheme';
import { validateLogoFile } from '@/lib/logo-constraints';
import axios from 'axios';
import {
    ArrowLeft,
    BarChart3,
    Building2,
    Camera,
    Edit,
    Eye,
    EyeOff,
    HardDrive,
    House,
    Loader2,
    Power,
    Save,
    Shield,
    Trash2,
    Users,
    X,
    Zap,
} from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

interface OwnerMetrics {
    total_users: number;
    active_users: number;
    inactive_users: number;
    users_by_role: Record<string, number>;
    storage_bytes: number;
    storage_file_count: number;
}

type GeneralForm = {
    owner_code: string;
    owner_name: string;
    owner_legal_name: string;
    owner_type: string;
    owner_email: string;
    owner_phone: string;
    owner_website: string;
    owner_address: string;
    owner_city: string;
    owner_state: string;
    owner_postal_code: string;
    tax_id: string;
    registration_number: string;
    license_number: string;
    license_expiry: string;
};

type SecurityForm = { owner_active: string };

type FeaturesForm = {
    drone_atc_enabled: boolean;
    d_flight_enabled: boolean;
    flytrelay_enabled: boolean;
    email_notifications_enabled: boolean;
    operation_email_enabled: boolean;
    system_email_enabled: boolean;
    training_email_enabled: boolean;
    easa_operator_code: string;
    daily_email_limit: string | number;
};

function toStr(v: string | null | undefined) { return v ?? ''; }

function formatBytes(bytes: number): string {
    if (bytes === 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(1024));
    return `${(bytes / Math.pow(1024, i)).toFixed(2)} ${units[i]}`;
}

function buildPayload(general: GeneralForm, security: SecurityForm, features: FeaturesForm) {
    return {
        owner_code: general.owner_code.trim(),
        owner_name: general.owner_name,
        owner_legal_name: general.owner_legal_name || null,
        owner_type: general.owner_type || null,
        owner_email: general.owner_email,
        owner_phone: general.owner_phone || null,
        owner_website: general.owner_website,
        owner_address: general.owner_address || null,
        owner_city: general.owner_city || null,
        owner_state: general.owner_state || null,
        owner_postal_code: general.owner_postal_code || null,
        tax_id: general.tax_id || null,
        registration_number: general.registration_number || null,
        license_number: general.license_number || null,
        license_expiry: general.license_expiry || null,
        owner_active: security.owner_active,
        drone_atc_enabled: features.drone_atc_enabled,
        d_flight_enabled: features.d_flight_enabled,
        flytrelay_enabled: features.flytrelay_enabled,
        email_notifications_enabled: features.email_notifications_enabled,
        operation_email_enabled: features.operation_email_enabled,
        system_email_enabled: features.system_email_enabled,
        training_email_enabled: features.training_email_enabled,
        easa_operator_code: features.easa_operator_code || null,
        daily_email_limit: features.daily_email_limit || 100,
    };
}

const ROLE_LABELS: Record<string, string> = {
    ADMIN: 'Admin', PIC: 'Pilot in Command', OPM: 'Operations Manager',
    SM: 'Safety Manager', AM: 'Asset Manager', CMM: 'Compliance Manager',
    RM: 'Risk Manager', TM: 'Training Manager', DC: 'Document Controller',
    SLA: 'SLA Manager', CLIENT: 'Client',
};

export default function CompanyDetailPage() {
    const { id } = useParams<{ id: string }>();
    const router = useRouter();
    const { isDark } = useTheme();
    const { t } = useTranslation();

    const [owner, setOwner] = useState<OwnerData | null>(null);
    const [metrics, setMetrics] = useState<OwnerMetrics | null>(null);
    const [loading, setLoading] = useState(true);
    const [metricsLoading, setMetricsLoading] = useState(true);
    const [deleteOpen, setDeleteOpen] = useState(false);
    const [saving, setSaving] = useState(false);
    const [resendingEmail, setResendingEmail] = useState(false);

    const [generalEditing, setGeneralEditing] = useState(false);
    const [securityEditing, setSecurityEditing] = useState(false);
    const [featuresEditing, setFeaturesEditing] = useState(false);

    const [generalForm, setGeneralForm] = useState<GeneralForm>({
        owner_code: '', owner_name: '', owner_legal_name: '', owner_type: '', owner_email: '',
        owner_phone: '', owner_website: '', owner_address: '', owner_city: '',
        owner_state: '', owner_postal_code: '', tax_id: '', registration_number: '',
        license_number: '', license_expiry: '',
    });
    const [securityForm, setSecurityForm] = useState<SecurityForm>({ owner_active: 'Y' });
    const [featuresForm, setFeaturesForm] = useState<FeaturesForm>({
        drone_atc_enabled: false, d_flight_enabled: false, flytrelay_enabled: false, email_notifications_enabled: false, operation_email_enabled: false, system_email_enabled: false, training_email_enabled: false, easa_operator_code: '', daily_email_limit: 100,
    });

    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [showNewPw, setShowNewPw] = useState(false);
    const [showConfirmPw, setShowConfirmPw] = useState(false);
    const [pwSaving, setPwSaving] = useState(false);
    const [pwError, setPwError] = useState('');

    const [newAdminEmail, setNewAdminEmail] = useState('');
    const [emailSaving, setEmailSaving] = useState(false);
    const [emailError, setEmailError] = useState('');

    const [supportCode, setSupportCode] = useState('');
    const [supportPassword, setSupportPassword] = useState('');
    const [supportSaving, setSupportSaving] = useState(false);
    const [supportError, setSupportError] = useState('');

    const [logoUploading, setLogoUploading] = useState(false);
    const [cropSource, setCropSource] = useState<File | null>(null);
    const logoInputRef = useRef<HTMLInputElement>(null);

    const populateForms = useCallback((o: OwnerData) => {
        setGeneralForm({
            owner_code: toStr(o.owner_code),
            owner_name: toStr(o.owner_name), owner_legal_name: toStr(o.owner_legal_name),
            owner_type: toStr(o.owner_type), owner_email: toStr(o.owner_email),
            owner_phone: toStr(o.owner_phone), owner_website: toStr(o.owner_website),
            owner_address: toStr(o.owner_address), owner_city: toStr(o.owner_city),
            owner_state: toStr(o.owner_state), owner_postal_code: toStr(o.owner_postal_code),
            tax_id: toStr(o.tax_id), registration_number: toStr(o.registration_number),
            license_number: toStr(o.license_number),
            license_expiry: o.license_expiry ? o.license_expiry.slice(0, 10) : '',
        });
        setSecurityForm({ owner_active: o.owner_active });
        setNewAdminEmail(toStr(o.admin_user?.email));
        setFeaturesForm({
            drone_atc_enabled: o.drone_atc_enabled ?? false,
            d_flight_enabled: o.d_flight_enabled ?? false,
            flytrelay_enabled: o.flytrelay_enabled ?? false,
            email_notifications_enabled: o.email_notifications_enabled ?? false,
            operation_email_enabled: o.operation_email_enabled ?? false,
            system_email_enabled: o.system_email_enabled ?? false,
            training_email_enabled: o.training_email_enabled ?? false,
            easa_operator_code: toStr(o.easa_operator_code),
            daily_email_limit: o.daily_email_limit ?? 100,
        });
    }, []);

    const fetchOwner = useCallback(async () => {
        setLoading(true);
        try {
            const res = await axios.get(`/api/owner/${id}`);
            if (res.data.code === 1) { setOwner(res.data.data); populateForms(res.data.data); setSupportCode(res.data.data.support_access_code ?? ''); }
        } catch { toast.error(t('companyPage.toast.loadFailed')); }
        finally { setLoading(false); }
    }, [id, populateForms, t]);

    const fetchMetrics = useCallback(async () => {
        setMetricsLoading(true);
        try {
            const res = await axios.get(`/api/owner/${id}/metrics`);
            if (res.data.code === 1) setMetrics(res.data.data);
        } catch { /* non-critical */ }
        finally { setMetricsLoading(false); }
    }, [id]);

    useEffect(() => { fetchOwner(); fetchMetrics(); }, [fetchOwner, fetchMetrics]);

    const saveChanges = async () => {
        if (!owner) return;
        setSaving(true);
        try {
            const res = await axios.put(`/api/owner/${id}`, buildPayload(generalForm, securityForm, featuresForm));
            if (res.data.code === 1) {
                toast.success(t('companyPage.toast.updated'));
                await fetchOwner();
                setGeneralEditing(false); setSecurityEditing(false); setFeaturesEditing(false);
            } else { toast.error(res.data.message || t('companyPage.toast.updateFailed')); }
        } catch { toast.error(t('companyPage.toast.networkError')); }
        finally { setSaving(false); }
    };

    const handleLogoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file || !owner) return;

        const error = await validateLogoFile(file);
        if (error) { toast.error(error); return; }

        setCropSource(file);
    };

    const handleLogoCropped = async (file: File) => {
        setCropSource(null);
        if (!owner) return;

        setLogoUploading(true);
        try {
            const fd = new FormData();
            fd.append('logo', file);
            const res = await axios.post(`/api/owner/${id}/logo`, fd, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            if (res.data.code === 1) {
                setOwner((prev) => (prev ? { ...prev, owner_logo_url: res.data.logoUrl } : prev));
                toast.success(t('companyPage.toast.logoUpdated'));
            } else {
                toast.error(res.data.message || t('companyPage.toast.logoUploadFailed'));
            }
        } catch {
            toast.error(t('companyPage.toast.networkError'));
        } finally {
            setLogoUploading(false);
        }
    };

    const handlePasswordReset = async () => {
        setPwError('');
        if (!newPassword || newPassword.length < 8) { setPwError('Password must be at least 8 characters'); return; }
        if (newPassword !== confirmPassword) { setPwError('Passwords do not match'); return; }
        if (!owner?.admin_user) return;
        setPwSaving(true);
        try {
            const res = await axios.put(`/api/owner/${id}/admin-password`, {
                admin_user_id: owner.admin_user.user_id,
                new_password: newPassword,
            });
            if (res.data.code === 1) {
                toast.success(t('companyPage.toast.adminPasswordUpdated'));
                setNewPassword(''); setConfirmPassword('');
            } else { setPwError(res.data.message || localizeText('Failed to update password')); }
        } catch { setPwError('Network error'); }
        finally { setPwSaving(false); }
    };

    const handleAdminEmailUpdate = async () => {
        setEmailError('');
        if (!owner?.admin_user) return;
        const email = newAdminEmail.trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setEmailError('Enter a valid email address'); return; }
        if (email.toLowerCase() === owner.admin_user.email?.toLowerCase()) { setEmailError('This is already the current email'); return; }
        setEmailSaving(true);
        try {
            const res = await axios.put(`/api/owner/${id}/admin-email`, {
                admin_user_id: owner.admin_user.user_id,
                new_email: email,
            });
            if (res.data.code === 1) {
                toast.success(res.data.data?.activationEmailSent
                    ? t('companyPage.toast.adminEmailUpdatedResent')
                    : t('companyPage.toast.adminEmailUpdated'));
                await fetchOwner();
            } else { setEmailError(res.data.message || localizeText('Failed to update email')); }
        } catch (err: any) { setEmailError(err?.response?.data?.message || localizeText('Network error')); }
        finally { setEmailSaving(false); }
    };

    const handleSupportAccessUpdate = async () => {
        if (!owner?.support_access_code) return;
        const code = supportCode.trim();
        const password = supportPassword.trim();
        setSupportError('');
        if (!/^\d{6}$/.test(code)) { setSupportError('Access code must be exactly 6 digits'); return; }
        const codeChanged = code !== owner.support_access_code;
        if (password && !/^(?=.*[A-Z])(?=.*[0-9])(?=.*[^A-Za-z0-9]).{8,}$/.test(password)) { setSupportError('Password must be at least 8 characters with an uppercase letter, a number and a special character'); return; }
        if (codeChanged && password) { setSupportError('Update the access code and the password separately'); return; }
        if (!codeChanged && !password) { setSupportError('Change the access code or enter a new password'); return; }
        setSupportSaving(true);
        try {
            const res = await axios.put(`/api/owner/${id}/support-access`, {
                ...(codeChanged ? { access_code: code } : {}),
                ...(password ? { new_password: password } : {}),
            });
            if (res.data.code === 1) {
                toast.success(localizeText('Support access updated'));
                setSupportPassword('');
                await fetchOwner();
            } else { setSupportError(res.data.message || localizeText('Failed to update support access')); }
        } catch (err: any) { setSupportError(err?.response?.data?.message || localizeText('Network error')); }
        finally { setSupportSaving(false); }
    };

    const handleActivate = async () => {
        if (!owner) return;
        setSaving(true);
        try {
            const res = await axios.put(`/api/owner/${id}`, buildPayload(generalForm, { owner_active: 'Y' }, featuresForm));
            if (res.data.code === 1) {
                toast.success(t('companyPage.toast.companyActivated'));
                await fetchOwner();
            } else {
                toast.error(res.data.message || t('companyPage.toast.activateFailed'));
            }
        } catch { toast.error(t('companyPage.toast.networkError')); }
        finally { setSaving(false); }
    };

    const cancelGeneral = () => { if (owner) populateForms(owner); setGeneralEditing(false); };
    const cancelSecurity = () => { if (owner) populateForms(owner); setSecurityEditing(false); };
    const cancelFeatures = () => { if (owner) populateForms(owner); setFeaturesEditing(false); };

    const fieldClass = `text-sm ${isDark ? 'text-slate-100' : 'text-slate-900'}`;
    const labelClass = `text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`;
    const cardClass = `rounded-lg border ${isDark ? 'border-white/[0.06] bg-[#0a0e1a]/50' : 'border-slate-200 bg-white'}`;

    if (loading) {
        return (
            <div className={`space-y-0 min-h-screen ${isDark ? "bg-[#0a0e1a]" : "bg-[#f4f6f9]"}`}>
                <div className={`px-6 py-4 border-b ${isDark ? 'border-white/[0.06]' : 'border-slate-200'}`}>
                    <div className="mx-auto max-w-[1800px]">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-3">
                                <Skeleton className="w-9 h-9 rounded-lg" />
                                <div className="space-y-2">
                                    <div className="flex items-center gap-2">
                                        <Skeleton className="h-4 w-40" /><Skeleton className="h-4 w-16 rounded" /><Skeleton className="h-4 w-14 rounded-full" />
                                    </div>
                                    <Skeleton className="h-3 w-32" />
                                </div>
                            </div>
                            <Skeleton className="h-8 w-36 rounded-md" />
                        </div>
                    </div>
                </div>
                <div className={`px-6 py-3 border-b ${isDark ? 'border-white/[0.06]' : 'border-slate-100'}`}>
                    <div className="mx-auto max-w-[1800px] flex items-center gap-2">
                        <Skeleton className="h-3 w-10" /><Skeleton className="h-3 w-3" /><Skeleton className="h-3 w-28" />
                    </div>
                </div>
                <div className="px-6 py-6 mx-auto max-w-[1800px] space-y-6">
                    <div className="flex gap-6 border-b pb-3">
                        {[80, 68, 88, 112].map((w) => <Skeleton key={w} className="h-4 rounded" style={{ width: w }} />)}
                    </div>
                    <div className={`${cardClass} p-6 space-y-6`}>
                        <div className="flex items-center justify-between">
                            <div className="space-y-2"><Skeleton className="h-4 w-44" /><Skeleton className="h-3 w-64" /></div>
                            <Skeleton className="h-8 w-16 rounded-md" />
                        </div>
                        <Skeleton className="h-px w-full" />
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                            {Array.from({ length: 6 }).map((_, i) => (
                                <div key={i} className="space-y-2"><Skeleton className="h-3 w-20" /><Skeleton className="h-4 w-full" /></div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    if (!owner) {
        return (
            <div className="flex flex-col items-center justify-center h-64 gap-3">
                <p className={`text-sm ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Company not found.</p>
                <Button variant="outline" size="sm" onClick={() => router.push('/company')}>
                    <ArrowLeft size={14} className="mr-1" /> Back to Companies
                </Button>
            </div>
        );
    }

    const EditActions = ({ onCancel }: { onCancel: () => void }) => (
        <div className="flex gap-2 self-start sm:self-auto">
            <Button size="sm" variant="outline" className="gap-1.5 text-xs h-8" onClick={onCancel}><X size={13} /> Cancel</Button>
            <Button size="sm" className="gap-1.5 text-xs h-8 bg-violet-600 hover:bg-violet-700 text-white" onClick={saveChanges} disabled={saving}>
                <Save size={13} /> {saving ? 'Saving…' : 'Save'}
            </Button>
        </div>
    );

    return (
        <div className={`space-y-0 min-h-screen ${isDark ? "bg-[#0a0e1a]" : "bg-[#f4f6f9]"}`}>
            {/* Header */}
            <div className={`sticky top-0 z-30 backdrop-blur-md transition-colors ${isDark ? 'bg-[#0a0e1a]/80 border-b border-white/[0.06]' : 'bg-white/80 border-b border-slate-200 shadow-[0_1px_3px_rgba(0,0,0,0.06)]'} px-6 py-4`}>
                <div className="mx-auto max-w-[1800px]">
                    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                            <div className={`w-9 h-9 shrink-0 rounded-lg flex items-center justify-center overflow-hidden ${isDark ? 'bg-[#0f1320]' : 'bg-violet-50'}`}>
                                {owner.owner_logo_url ? (
                                    <img src={owner.owner_logo_url} alt="Company logo" className="w-full h-full object-contain" />
                                ) : (
                                    <Building2 size={18} className={isDark ? 'text-slate-300' : 'text-violet-600'} />
                                )}
                            </div>
                            <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                    <h1 className={`font-semibold text-base tracking-tight leading-tight ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>{owner.owner_name}</h1>
                                    <span className={`text-xs px-1.5 py-0.5 rounded font-mono shrink-0 ${isDark ? 'bg-[#0f1320] text-slate-400' : 'bg-slate-100 text-slate-500'}`}>{owner.owner_code}</span>
                                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium shrink-0 ${owner.owner_active === 'Y' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'}`}>
                                        {owner.owner_active === 'Y' ? 'Active' : 'Disabled'}
                                    </span>
                                </div>
                                <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                                    Created {new Date(owner.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                                </p>
                            </div>
                        </div>
                        {owner.owner_active === 'N' ? (
                            <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs w-full sm:w-auto shrink-0 border-green-500 text-green-600 hover:bg-green-50 hover:text-green-700"
                                onClick={handleActivate} disabled={saving}>
                                <Power size={13} /> Activate Company
                            </Button>
                        ) : (
                            <Button size="sm" variant="destructive" className="h-8 gap-1.5 text-xs w-full sm:w-auto shrink-0"
                                onClick={() => setDeleteOpen(true)} disabled={owner.owner_id === 1}
                                title={owner.owner_id === 1 ? 'This company cannot be deactivated' : undefined}>
                                <Trash2 size={13} /> Deactivate Company
                            </Button>
                        )}
                    </div>
                </div>
            </div>

            {/* Breadcrumbs */}
            <div className={`px-6 py-2.5 border-b ${isDark ? 'border-white/[0.06] bg-[#0a0e1a]/40' : 'border-slate-100 bg-slate-50/60'}`}>
                <div className="mx-auto max-w-[1800px]">
                    <Breadcrumb>
                        <BreadcrumbList>
                            <BreadcrumbItem>
                                <BreadcrumbLink href="/company" className={`flex items-center gap-1 text-xs ${isDark ? 'text-slate-400 hover:text-slate-100' : 'text-slate-500 hover:text-slate-900'}`}>
                                    <House size={12} /> Company
                                </BreadcrumbLink>
                            </BreadcrumbItem>
                            <BreadcrumbSeparator />
                            <BreadcrumbItem>
                                <BreadcrumbPage className={`text-xs font-medium ${isDark ? 'text-slate-200' : 'text-slate-700'}`}>{owner.owner_name}</BreadcrumbPage>
                            </BreadcrumbItem>
                        </BreadcrumbList>
                    </Breadcrumb>
                </div>
            </div>

            {/* Tabs */}
            <div className="px-6 py-6 mx-auto max-w-[1800px]">
                <Tabs defaultValue="general">
                    <div className="-mx-6 px-6 overflow-x-auto mb-6">
                        <TabsList variant="line" className="w-max min-w-full justify-start border-b rounded-none h-auto pb-0">
                            <TabsTrigger value="general" className="gap-1.5 pb-3 whitespace-nowrap"><Building2 size={14} /> General Info</TabsTrigger>
                            <TabsTrigger value="security" className="gap-1.5 pb-3 whitespace-nowrap"><Shield size={14} /> Security</TabsTrigger>
                            <TabsTrigger value="features" className="gap-1.5 pb-3 whitespace-nowrap"><Zap size={14} /> Feature Flags</TabsTrigger>
                            <TabsTrigger value="usage" className="gap-1.5 pb-3 whitespace-nowrap"><BarChart3 size={14} /> Usage &amp; Metrics</TabsTrigger>
                        </TabsList>
                    </div>

                    {/* ── GENERAL TAB ── */}
                    <TabsContent value="general">
                        <div className={`${cardClass} p-6 space-y-6`}>
                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                                <div>
                                    <h2 className={`text-sm font-semibold ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>Company Information</h2>
                                    <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>Core company details and registration info</p>
                                </div>
                                {!generalEditing
                                    ? <Button size="sm" variant="outline" className="gap-1.5 text-xs h-8 self-start sm:self-auto" onClick={() => setGeneralEditing(true)}><Edit size={13} /> Edit</Button>
                                    : <EditActions onCancel={cancelGeneral} />}
                            </div>
                            <Separator />
                            <div>
                                <p className={`text-xs font-semibold uppercase tracking-wide mb-4 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>Company Logo</p>
                                <div className="flex items-center gap-4">
                                    <div className="relative shrink-0">
                                        <button
                                            type="button"
                                            onClick={() => logoInputRef.current?.click()}
                                            disabled={logoUploading}
                                            title="Change company logo"
                                            className={`w-16 h-16 rounded-lg flex items-center justify-center overflow-hidden ${isDark ? 'bg-[#0f1320]' : 'bg-violet-50'}`}
                                        >
                                            {owner.owner_logo_url ? (
                                                <img src={owner.owner_logo_url} alt="Company logo" className="w-full h-full object-contain" />
                                            ) : (
                                                <Building2 size={24} className={isDark ? 'text-slate-300' : 'text-violet-600'} />
                                            )}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => logoInputRef.current?.click()}
                                            disabled={logoUploading}
                                            title="Change company logo"
                                            className={`absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-violet-600 text-white flex items-center justify-center ring-2 ${isDark ? 'ring-slate-900' : 'ring-white'}`}
                                        >
                                            {logoUploading ? <Loader2 size={13} className="animate-spin" /> : <Camera size={13} />}
                                        </button>
                                        <input
                                            ref={logoInputRef}
                                            type="file"
                                            onChange={handleLogoChange}
                                            accept="image/jpeg,image/png,image/webp"
                                            className="hidden"
                                        />
                                    </div>
                                    <p className="text-xs text-muted-foreground">JPEG, PNG, or WebP — up to 5MB, at least 128x128px.</p>
                                </div>
                                <LogoCropDialog
                                    open={!!cropSource}
                                    file={cropSource}
                                    onCancel={() => setCropSource(null)}
                                    onCropped={handleLogoCropped}
                                />
                            </div>
                            <Separator />
                            <div>
                                <p className={`text-xs font-semibold uppercase tracking-wide mb-4 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>Basic Details</p>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                                    {[
                                        { key: 'owner_code', label: 'Company Code', required: true },
                                        { key: 'owner_name', label: 'Company Name', required: true },
                                        { key: 'owner_legal_name', label: 'Legal Name' },
                                        { key: 'owner_type', label: 'Company Type' },
                                        { key: 'owner_email', label: 'Email', required: true },
                                        { key: 'owner_phone', label: 'Phone' },
                                        { key: 'owner_website', label: 'Website', required: true },
                                    ].map(({ key, label, required }) => (
                                        <div key={key} className="space-y-1.5">
                                            <Label className={labelClass}>{label}{required && <span className="text-red-500 ml-0.5">*</span>}</Label>
                                            {generalEditing
                                                ? <Input value={generalForm[key as keyof GeneralForm]} onChange={(e) => setGeneralForm(p => ({ ...p, [key]: e.target.value }))} className="h-8 text-sm dark:bg-white/[0.06] dark:border-white/[0.08] dark:text-slate-200" />
                                                : <p className={fieldClass}>{generalForm[key as keyof GeneralForm] || '—'}</p>}
                                        </div>
                                    ))}
                                </div>
                            </div>
                            <Separator />
                            <div>
                                <p className={`text-xs font-semibold uppercase tracking-wide mb-4 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>Address</p>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                                    {[
                                        { key: 'owner_address', label: 'Address' }, { key: 'owner_city', label: 'City' },
                                        { key: 'owner_state', label: 'State / Region' }, { key: 'owner_postal_code', label: 'Postal Code' },
                                    ].map(({ key, label }) => (
                                        <div key={key} className="space-y-1.5">
                                            <Label className={labelClass}>{label}</Label>
                                            {generalEditing
                                                ? <Input value={generalForm[key as keyof GeneralForm]} onChange={(e) => setGeneralForm(p => ({ ...p, [key]: e.target.value }))} className="h-8 text-sm dark:bg-white/[0.06] dark:border-white/[0.08] dark:text-slate-200" />
                                                : <p className={fieldClass}>{generalForm[key as keyof GeneralForm] || '—'}</p>}
                                        </div>
                                    ))}
                                </div>
                            </div>
                            <Separator />
                            <div>
                                <p className={`text-xs font-semibold uppercase tracking-wide mb-4 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>Legal &amp; Licensing</p>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                                    {[
                                        { key: 'tax_id', label: 'Tax ID' }, { key: 'registration_number', label: 'Registration Number' },
                                        { key: 'license_number', label: 'License Number' }, { key: 'license_expiry', label: 'License Expiry', type: 'date' },
                                    ].map(({ key, label, type }) => (
                                        <div key={key} className="space-y-1.5">
                                            <Label className={labelClass}>{label}</Label>
                                            {generalEditing
                                                ? <Input type={type || 'text'} value={generalForm[key as keyof GeneralForm]} onChange={(e) => setGeneralForm(p => ({ ...p, [key]: e.target.value }))} className="h-8 text-sm dark:bg-white/[0.06] dark:border-white/[0.08] dark:text-slate-200" />
                                                : <p className={fieldClass}>{key === 'license_expiry' && generalForm.license_expiry ? new Date(generalForm.license_expiry).toLocaleDateString('en-GB') : generalForm[key as keyof GeneralForm] || '—'}</p>}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </TabsContent>

                    {/* ── SECURITY TAB ── */}
                    <TabsContent value="security">
                        <div className="space-y-4">
                            {/* Account Status */}
                            <div className={`${cardClass} p-6 space-y-5`}>
                                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                                    <div>
                                        <h2 className={`text-sm font-semibold ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>Account Status</h2>
                                        <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>Control whether this company can access the platform</p>
                                    </div>
                                    {!securityEditing
                                        ? <Button size="sm" variant="outline" className="gap-1.5 text-xs h-8 self-start sm:self-auto" onClick={() => setSecurityEditing(true)}><Edit size={13} /> Edit</Button>
                                        : <EditActions onCancel={cancelSecurity} />}
                                </div>
                                <Separator />
                                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                                    <div>
                                        <p className={`text-sm font-medium ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>Company Active</p>
                                        <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>Disabling blocks all users in this company from logging in</p>
                                    </div>
                                    {securityEditing ? (
                                        <Select value={securityForm.owner_active} onValueChange={(v) => setSecurityForm({ owner_active: v })}>
                                            <SelectTrigger className="w-full sm:w-32 h-8 text-xs dark:bg-white/[0.06] dark:border-white/[0.08] dark:text-slate-200"><SelectValue /></SelectTrigger>
                                            <SelectContent className="dark:bg-[#0f1320] dark:border-white/[0.08] dark:text-slate-200">
                                                <SelectItem value="Y">Active</SelectItem>
                                                <SelectItem value="N">Disabled</SelectItem>
                                            </SelectContent>
                                        </Select>
                                    ) : (
                                        <span className={`self-start text-xs px-2 py-1 rounded-full font-medium ${securityForm.owner_active === 'Y' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'}`}>
                                            {securityForm.owner_active === 'Y' ? 'Active' : 'Disabled'}
                                        </span>
                                    )}
                                </div>
                            </div>

                            {/* Admin User Info */}
                            <div className={`${cardClass} p-6 space-y-5`}>
                                <div>
                                    <h2 className={`text-sm font-semibold ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>Primary Admin User</h2>
                                    <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>The admin user linked to this company</p>
                                </div>
                                <Separator />
                                {owner.admin_user ? (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                                        {[
                                            { label: 'Full Name', value: [owner.admin_user.first_name, owner.admin_user.last_name].filter(Boolean).join(' ') || '—' },
                                            { label: 'Username', value: owner.admin_user.username },
                                            { label: 'Email', value: owner.admin_user.email },
                                            { label: 'Phone', value: owner.admin_user.phone || '—' },
                                        ].map(({ label, value }) => (
                                            <div key={label} className="space-y-1.5">
                                                <Label className={labelClass}>{label}</Label>
                                                <p className={fieldClass}>{value}</p>
                                            </div>
                                        ))}
                                        <div className="space-y-1.5">
                                            <Label className={labelClass}>Status</Label>
                                            <span className={`text-xs px-2 py-1 rounded-full font-medium ${owner.admin_user.user_active === 'Y' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'}`}>
                                                {owner.admin_user.user_active === 'Y' ? 'Active' : 'Inactive'}
                                            </span>
                                        </div>
                                        <div className="space-y-1.5">
                                            <Label className={labelClass}>Account Status</Label>
                                            <div className="flex items-center gap-2">
                                                <span className={`text-xs px-2 py-1 rounded-full font-medium ${owner.admin_user.user_active === 'Y' ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'}`}>
                                                    {owner.admin_user.user_active === 'Y' ? 'Active' : 'Pending Activation'}
                                                </span>
                                                {owner.admin_user.user_active === 'N' && (
                                                    <Button
                                                        size="sm"
                                                        variant="outline"
                                                        className="h-7 text-xs gap-2"
                                                        onClick={async () => {
                                                            setResendingEmail(true);
                                                            try {
                                                                const res = await axios.post(`/api/owner/${id}/resend-verification`);
                                                                if (res.data.code === 1) {
                                                                    toast.success(t('companyPage.toast.activationEmailSent'));
                                                                } else {
                                                                    toast.error(res.data.message || t('companyPage.toast.activationEmailFailed'));
                                                                }
                                                            } catch {
                                                                toast.error(t('companyPage.toast.networkError'));
                                                            } finally {
                                                                setResendingEmail(false);
                                                            }
                                                        }}
                                                        disabled={resendingEmail}
                                                    >
                                                        {resendingEmail && <Loader2 size={12} className="animate-spin" />}
                                                        {resendingEmail ? 'Sending...' : 'Resend Email'}
                                                    </Button>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                ) : (
                                    <p className={`text-sm ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>No admin user assigned to this company.</p>
                                )}
                            </div>

                            {/* Update Admin Email */}
                            {owner.admin_user && (
                                <div className={`${cardClass} p-6 space-y-5`}>
                                    <div>
                                        <h2 className={`text-sm font-semibold ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>Update Admin Email</h2>
                                        <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                                            Change the login email for <span className="font-medium">{owner.admin_user.username}</span>.
                                        </p>
                                    </div>
                                    <Separator />
                                    <div className="max-w-xl space-y-1.5">
                                        <Label className={labelClass}>Email <span className="text-red-500">*</span></Label>
                                        <Input
                                            type="email"
                                            value={newAdminEmail}
                                            onChange={(e) => { setNewAdminEmail(e.target.value); setEmailError(''); }}
                                            placeholder="admin@company.com"
                                            className="h-9 text-sm dark:bg-white/[0.06] dark:border-white/[0.08] dark:text-slate-200"
                                        />
                                    </div>
                                    {emailError && <p className="text-xs text-red-500">{emailError}</p>}
                                    <Button size="sm" className="h-8 text-xs gap-1.5 bg-violet-600 hover:bg-violet-700 text-white"
                                        onClick={handleAdminEmailUpdate} disabled={emailSaving || !newAdminEmail}>
                                        <Save size={13} /> {emailSaving ? 'Updating…' : 'Update Email'}
                                    </Button>
                                </div>
                            )}

                            {/* Reset Admin Password */}
                            {owner.admin_user && (
                                <div className={`${cardClass} p-6 space-y-5`}>
                                    <div>
                                        <h2 className={`text-sm font-semibold ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>Reset Admin Password</h2>
                                        <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                                            Set a new password for <span className="font-medium">{owner.admin_user.username}</span>. It will be stored as a bcrypt hash.
                                        </p>
                                    </div>
                                    <Separator />
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-xl">
                                        <div className="space-y-1.5">
                                            <Label className={labelClass}>New Password <span className="text-red-500">*</span></Label>
                                            <div className="relative">
                                                <Input
                                                    type={showNewPw ? 'text' : 'password'}
                                                    value={newPassword}
                                                    onChange={(e) => { setNewPassword(e.target.value); setPwError(''); }}
                                                    placeholder="Min. 8 characters"
                                                    className="h-9 text-sm pr-9 dark:bg-white/[0.06] dark:border-white/[0.08] dark:text-slate-200"
                                                />
                                                <button type="button" onClick={() => setShowNewPw(v => !v)}
                                                    className={`absolute right-2.5 top-1/2 -translate-y-1/2 ${isDark ? 'text-slate-400 hover:text-slate-100' : 'text-slate-400 hover:text-slate-700'}`}>
                                                    {showNewPw ? <EyeOff size={14} /> : <Eye size={14} />}
                                                </button>
                                            </div>
                                        </div>
                                        <div className="space-y-1.5">
                                            <Label className={labelClass}>Confirm Password <span className="text-red-500">*</span></Label>
                                            <div className="relative">
                                                <Input
                                                    type={showConfirmPw ? 'text' : 'password'}
                                                    value={confirmPassword}
                                                    onChange={(e) => { setConfirmPassword(e.target.value); setPwError(''); }}
                                                    placeholder="Repeat new password"
                                                    className="h-9 text-sm pr-9 dark:bg-white/[0.06] dark:border-white/[0.08] dark:text-slate-200"
                                                />
                                                <button type="button" onClick={() => setShowConfirmPw(v => !v)}
                                                    className={`absolute right-2.5 top-1/2 -translate-y-1/2 ${isDark ? 'text-slate-400 hover:text-slate-100' : 'text-slate-400 hover:text-slate-700'}`}>
                                                    {showConfirmPw ? <EyeOff size={14} /> : <Eye size={14} />}
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                    {pwError && <p className="text-xs text-red-500">{pwError}</p>}
                                    <Button size="sm" className="h-8 text-xs gap-1.5 bg-violet-600 hover:bg-violet-700 text-white"
                                        onClick={handlePasswordReset} disabled={pwSaving || !newPassword || !confirmPassword}>
                                        <Save size={13} /> {pwSaving ? 'Updating…' : 'Update Password'}
                                    </Button>
                                </div>
                            )}
                        </div>
                    </TabsContent>

                    {/* ── FEATURES TAB ── */}
                    <TabsContent value="features">
                        <div className={`${cardClass} p-6 space-y-5`}>
                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                                <div>
                                    <h2 className={`text-sm font-semibold ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>Feature Flags</h2>
                                    <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>Enable or disable platform features for this company</p>
                                </div>
                                {!featuresEditing
                                    ? <Button size="sm" variant="outline" className="gap-1.5 text-xs h-8 self-start sm:self-auto" onClick={() => setFeaturesEditing(true)}><Edit size={13} /> Edit</Button>
                                    : <EditActions onCancel={cancelFeatures} />}
                            </div>
                            <Separator />
                            <div className="space-y-6">
                                {[
                                    { key: 'drone_atc_enabled' as const, label: 'Drone ATC', desc: 'Enables Air Traffic Control integration for drone operations' },
                                    { key: 'd_flight_enabled' as const, label: 'D-Flight', desc: 'Enables D-Flight USSP integration for drone registration and fleet management' },
                                    { key: 'flytrelay_enabled' as const, label: 'FlytRelay', desc: 'Enables FlytRelay drone flight logs and telemetry integration' },
                                    { key: 'email_notifications_enabled' as const, label: 'Default Email Notifications', desc: 'Send account activation, password reset, and other default emails' },
                                    { key: 'operation_email_enabled' as const, label: 'Operations Email Notifications', desc: 'Send operations-related email notifications' },
                                    { key: 'system_email_enabled' as const, label: 'System Email Notifications', desc: 'Send system/maintenance-related email notifications' },
                                    { key: 'training_email_enabled' as const, label: 'Training Email Notifications', desc: 'Send training-related email notifications and enable the training email settings page' },
                                ].map(({ key, label, desc }) => (
                                    <div key={key}>
                                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                                            <div>
                                                <p className={`text-sm font-medium ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>{label}</p>
                                                <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>{desc}</p>
                                            </div>
                                            <Switch checked={featuresForm[key]} onCheckedChange={(v) => setFeaturesForm(p => ({ ...p, [key]: v }))}
                                                disabled={!featuresEditing} className="data-[state=checked]:bg-green-500" />
                                        </div>
                                        <Separator className="mt-6" />
                                    </div>
                                ))}
                                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                                    <div>
                                        <p className={`text-sm font-medium ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>EASA Operator Code</p>
                                        <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>European Union Aviation Safety Agency operator registration code</p>
                                    </div>
                                    {featuresEditing
                                        ? <Input value={featuresForm.easa_operator_code} onChange={(e) => setFeaturesForm(p => ({ ...p, easa_operator_code: e.target.value }))} placeholder="e.g. ITA-OP-12345" className="h-8 text-sm w-full sm:w-56 dark:bg-white/[0.06] dark:border-white/[0.08] dark:text-slate-200" />
                                        : <p className={`text-sm ${featuresForm.easa_operator_code ? fieldClass : isDark ? 'text-slate-400' : 'text-slate-400'}`}>{featuresForm.easa_operator_code || 'Not set'}</p>}
                                </div>
                                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                                    <div>
                                        <p className={`text-sm font-medium ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>Daily Email Limit</p>
                                        <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>Maximum number of emails allowed per day (default: 100)</p>
                                    </div>
                                    {featuresEditing
                                        ? <Input value={featuresForm.daily_email_limit} onChange={(e) => setFeaturesForm(p => ({ ...p, daily_email_limit: e.target.value === '' ? '' : (parseInt(e.target.value) || 0) as string | number }))}  className="h-8 text-sm w-full sm:w-32 dark:bg-white/[0.06] dark:border-white/[0.08] dark:text-slate-200" />
                                        : <p className={fieldClass}>{featuresForm.daily_email_limit}</p>}
                                </div>
                            </div>
                        </div>

                        {/* DCC VPN proxy: saved on its own, never through the generic company PUT */}
                        <div className="mt-4">
                            <DccVpnSettingsCard ownerId={id} isDark={isDark} cardClass={cardClass} />
                        </div>
                    </TabsContent>

                    {/* ── USAGE TAB ── */}
                    <TabsContent value="usage">
                        <div className="space-y-4">
                            {/* Stat cards */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                                {[
                                    { label: 'Total Users', value: metricsLoading ? '—' : String(metrics?.total_users ?? 0), icon: Users, color: isDark ? 'text-violet-400' : 'text-violet-600', bg: isDark ? 'bg-violet-900/20' : 'bg-violet-50' },
                                    { label: 'Active Users', value: metricsLoading ? '—' : String(metrics?.active_users ?? 0), icon: Users, color: 'text-green-600', bg: isDark ? 'bg-green-900/20' : 'bg-green-50' },
                                    { label: 'Inactive Users', value: metricsLoading ? '—' : String(metrics?.inactive_users ?? 0), icon: Users, color: isDark ? 'text-slate-400' : 'text-slate-500', bg: isDark ? 'bg-[#0f1320]' : 'bg-slate-50' },
                                    { label: 'Tracked Storage', value: metricsLoading ? '—' : formatBytes(metrics?.storage_bytes ?? 0), icon: HardDrive, color: isDark ? 'text-blue-400' : 'text-blue-600', bg: isDark ? 'bg-blue-900/20' : 'bg-blue-50' },
                                ].map(({ label, value, icon: Icon, color, bg }) => (
                                    <div key={label} className={`${cardClass} p-5 flex items-center gap-4`}>
                                        <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${bg}`}>
                                            <Icon size={18} className={color} />
                                        </div>
                                        <div>
                                            <p className={`text-xs ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>{label}</p>
                                            <p className={`text-2xl font-bold mt-0.5 ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>{value}</p>
                                        </div>
                                    </div>
                                ))}
                            </div>

                            {/* S3 storage detail */}
                            <div className={`${cardClass} p-6`}>
                                <div className="flex items-start justify-between gap-4 mb-4">
                                    <div className="flex items-center gap-2">
                                        <HardDrive size={15} className={isDark ? 'text-slate-400' : 'text-slate-500'} />
                                        <h2 className={`text-sm font-semibold ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>Tracked File Storage</h2>
                                    </div>
                                    <p className={`text-xs ${isDark ? 'text-slate-500' : 'text-slate-400'} max-w-xs text-right`}>
                                        Covers documents, evaluation files, maintenance attachments, and repository files.
                                    </p>
                                </div>
                                {metricsLoading ? (
                                    <div className="space-y-2">{Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-4 w-48" />)}</div>
                                ) : (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                                        <div className="space-y-1">
                                            <p className={labelClass}>Total File Size</p>
                                            <p className={`text-sm font-medium ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                                                {formatBytes(metrics?.storage_bytes ?? 0)}
                                            </p>
                                        </div>
                                        <div className="space-y-1">
                                            <p className={labelClass}>Total File Revisions</p>
                                            <p className={`text-sm font-medium ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                                                {metrics?.storage_file_count ?? 0} file{(metrics?.storage_file_count ?? 0) !== 1 ? 's' : ''}
                                            </p>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Users by role */}
                            <div className={`${cardClass} p-6`}>
                                <h2 className={`text-sm font-semibold mb-4 ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>Users by Role</h2>
                                {metricsLoading ? <p className={`text-sm ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>Loading…</p>
                                    : metrics && Object.keys(metrics.users_by_role).length > 0 ? (
                                        <div className="space-y-2">
                                            {Object.entries(metrics.users_by_role).sort(([, a], [, b]) => b - a).map(([role, count]) => (
                                                <div key={role} className="flex items-center gap-3">
                                                    <div className="w-36 shrink-0">
                                                        <span className={`text-xs font-medium ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>{ROLE_LABELS[role] ?? role}</span>
                                                    </div>
                                                    <div className={`flex-1 h-2 rounded-full overflow-hidden ${isDark ? 'bg-[#0f1320]' : 'bg-slate-100'}`}>
                                                        <div className="h-full bg-violet-500 rounded-full" style={{ width: `${Math.round((count / (metrics.total_users || 1)) * 100)}%` }} />
                                                    </div>
                                                    <span className={`text-xs w-6 text-right tabular-nums ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>{count}</span>
                                                </div>
                                            ))}
                                        </div>
                                    ) : <p className={`text-sm ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>No users found for this company.</p>}
                            </div>

                            {/* Support access */}
                            {owner.support_access_code && (
                                <div className={`${cardClass} p-6 space-y-5`}>
                                    <div>
                                        <h2 className={`text-sm font-semibold ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>Support Admin Login</h2>
                                        <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>Hidden secondary admin for this company. Sign in with the email and password below to access the company as an admin.</p>
                                    </div>
                                    <Separator />
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                                        <div className="space-y-1.5">
                                            <Label className={labelClass}>Login Email</Label>
                                            <p className={`${fieldClass} font-mono select-all`}>{owner.support_access_code}@readicontrolcenter.com</p>
                                        </div>
                                        <div className="space-y-1.5">
                                            <Label className={labelClass}>Password</Label>
                                            <p className={fieldClass}>Not shown (stored hashed). Initially equal to the access code.</p>
                                        </div>
                                        <div className="space-y-1.5">
                                            <Label className={labelClass}>Access Code (6 digits)</Label>
                                            <Input value={supportCode} maxLength={6} inputMode="numeric" className="h-9 text-sm font-mono dark:bg-white/[0.06] dark:border-white/[0.08] dark:text-slate-200"
                                                onChange={(e) => { setSupportCode(e.target.value.replace(/\D/g, '')); setSupportError(''); }} />
                                        </div>
                                        <div className="space-y-1.5">
                                            <Label className={labelClass}>New Password (optional)</Label>
                                            <Input type="password" value={supportPassword} autoComplete="new-password" className="h-9 text-sm dark:bg-white/[0.06] dark:border-white/[0.08] dark:text-slate-200"
                                                placeholder="Min 8 chars, A-Z, 0-9, special char"
                                                onChange={(e) => { setSupportPassword(e.target.value); setSupportError(''); }} />
                                        </div>
                                    </div>
                                    <p className={`text-xs ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>Changing the access code changes the login email and resets the password to the new code. Setting a password never changes the email. Update them separately.</p>
                                    {supportError && <p className="text-xs text-red-500">{supportError}</p>}
                                    <Button size="sm" className="h-9 text-xs" onClick={handleSupportAccessUpdate} disabled={supportSaving}>
                                        {supportSaving ? 'Saving…' : 'Update Support Access'}
                                    </Button>
                                </div>
                            )}

                            {/* Account overview */}
                            <div className={`${cardClass} p-6`}>
                                <h2 className={`text-sm font-semibold mb-4 ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>Account Overview</h2>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                                    {[
                                        { label: 'Company Code', value: owner.owner_code },
                                        { label: 'Created', value: new Date(owner.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) },
                                        { label: 'Drone ATC', value: owner.drone_atc_enabled ? 'Enabled' : 'Disabled' },
                                        { label: 'D-Flight', value: owner.d_flight_enabled ? 'Enabled' : 'Disabled' },
                                        { label: 'FlytRelay', value: owner.flytrelay_enabled ? 'Enabled' : 'Disabled' },
                                        { label: 'Email Notifications', value: owner.email_notifications_enabled ? 'Enabled' : 'Disabled' },
                                        { label: 'EASA Code', value: owner.easa_operator_code || 'Not set' },
                                        { label: 'Status', value: owner.owner_active === 'Y' ? 'Active' : 'Disabled' },
                                    ].map(({ label, value }) => (
                                        <div key={label} className="space-y-1">
                                            <p className={labelClass}>{label}</p>
                                            <p className={`text-sm font-medium ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>{value}</p>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </TabsContent>
                </Tabs>
            </div>

            <DeleteOwnerDialog open={deleteOpen} onClose={() => setDeleteOpen(false)} onSuccess={() => router.push('/company')} owner={owner} />
        </div>
    );
}
