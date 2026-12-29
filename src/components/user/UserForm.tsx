'use client';

import { localizeText } from '@/lib/api-error-message';
import { ClientStatusTag, isClientInactive } from '@/components/client/ClientStatusTag';
import { useAuthorization } from '@/components/authorization/AuthorizationProvider';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import axios from 'axios';
import { Award, ArrowLeft, Briefcase, Building2, CheckCircle, ChevronDown, ChevronRight, Eye, EyeOff, House, Link2, Link2Off, Loader2, Pencil, Plus, ShieldCheck, Trash2, User, UserCog, X, XCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

const DEFAULT_TIMEZONE = 'Europe/Berlin';
// Same options as the Profile modal's timezone selector.
const TIMEZONE_OPTIONS: { value: string; label: string }[] = [
  { value: 'Europe/Berlin', label: 'Central Europe (CET/CEST)' },
  { value: 'Europe/London', label: 'UK / Ireland (GMT/BST)' },
  { value: 'Europe/Paris', label: 'France / Belgium (CET/CEST)' },
  { value: 'Europe/Rome', label: 'Italy / Spain (CET/CEST)' },
  { value: 'Europe/Helsinki', label: 'Finland / Estonia (EET/EEST)' },
  { value: 'Europe/Moscow', label: 'Moscow (MSK)' },
  { value: 'UTC', label: 'UTC' },
  { value: 'America/New_York', label: 'US Eastern (EST/EDT)' },
  { value: 'America/Chicago', label: 'US Central (CST/CDT)' },
  { value: 'America/Denver', label: 'US Mountain (MST/MDT)' },
  { value: 'America/Los_Angeles', label: 'US Pacific (PST/PDT)' },
  { value: 'America/Sao_Paulo', label: 'Brazil (BRT)' },
  { value: 'Asia/Kolkata', label: 'India (IST)' },
  { value: 'Asia/Dubai', label: 'Gulf (GST)' },
  { value: 'Asia/Tokyo', label: 'Japan (JST)' },
  { value: 'Asia/Singapore', label: 'Singapore (SGT)' },
  { value: 'Asia/Shanghai', label: 'China (CST)' },
  { value: 'Australia/Sydney', label: 'Sydney (AEST/AEDT)' },
  { value: 'Pacific/Auckland', label: 'New Zealand (NZST/NZDT)' },
];
import { DepartmentRow, ManageDepartmentsModal } from '../system/ManageDepartmentsModal';
import { Skeleton } from '../ui/skeleton';

const SUBROLE_MANAGER_ROLES = ['RM', 'ADMIN', 'SUPERADMIN'];
// Auto Auth approves requests in the OPM's name: only Admins can switch it.
const AUTO_AUTH_EDITOR_ROLES = ['ADMIN', 'SUPERADMIN'];
const OPM_PROFILE_ID = 9;

const ROLE_OPTIONS = [
  { value: 8, label: 'Pilot in Command (PIC)' },
  { value: 9, label: 'Operation Manager (OPM)' },
  { value: 10, label: 'Safety Manager (SM)' },
  { value: 11, label: 'Accountable Manager (AM)' },
  { value: 12, label: 'Compliance Monitoring Manager (CMM)' },
  { value: 13, label: 'Responsabile Manutenzione (RM)' },
  { value: 14, label: 'Training Manager (TM)' },
  { value: 15, label: 'Data Controller (DC)' },
  { value: 16, label: 'SLA Manager (SLA)' },
  { value: 17, label: 'Administrator (ADMIN)' },
  { value: 18, label: 'Operations Manager (OM)' },
  { value: 19, label: 'Mission Manager (MM)' },
  { value: 20, label: 'Viewer Manager (VM)' },
];

// Role-based access level mapping
const ROLE_ACCESS_MAPPING: Record<number, { is_viewer: string; is_manager: string }> = {
  8: { is_viewer: 'Y', is_manager: 'N' },  // PIC
  10: { is_viewer: 'Y', is_manager: 'N' }, // SM
  11: { is_viewer: 'Y', is_manager: 'N' }, // AM
  20: { is_viewer: 'Y', is_manager: 'N' }, // VM

  18: { is_viewer: 'N', is_manager: 'Y' }, // OM

  12: { is_viewer: 'N', is_manager: 'Y' }, // CMM
  14: { is_viewer: 'N', is_manager: 'Y' }, // TM
  15: { is_viewer: 'N', is_manager: 'Y' }, // DC
  19: { is_viewer: 'N', is_manager: 'Y' }, // MM

  9: { is_viewer: 'N', is_manager: 'Y' },  // OPM
  13: { is_viewer: 'N', is_manager: 'Y' }, // RM
  16: { is_viewer: 'N', is_manager: 'Y' }, // SLA
  17: { is_viewer: 'N', is_manager: 'Y' }, // ADMIN
};

function getRoleAccessLevel(roleId: number): { is_viewer: string; is_manager: string } {
  return ROLE_ACCESS_MAPPING[roleId] || { is_viewer: 'N', is_manager: 'Y' };
}

interface UserQualification {
  qualification_id: number;
  qualification_name: string;
  qualification_type: string;
  status: string;
  start_date: string | null;
  expiry_date: string | null;
}

interface PendingQualification {
  _key: string;
  qualification_name: string;
  qualification_type: 'Certification' | 'Training';
  status: 'Active' | 'Inactive';
  start_date: string | null;
  expiry_date: string | null;
}

function SectionCard({
  title,
  description,
  icon: Icon,
  children,
  isDark,
}: {
  title: string;
  description: string;
  icon: React.ElementType;
  children: React.ReactNode;
  isDark: boolean;
}) {
  return (
    <div className={`rounded-lg border ${isDark ? 'border-slate-800 bg-slate-900/50' : 'border-slate-200 bg-white'} overflow-hidden`}>
      <div className={`px-5 py-3.5 border-b ${isDark ? 'border-slate-800 bg-slate-900/30' : 'border-slate-100 bg-slate-50/60'} flex items-center gap-3`}>
        <div className={`w-7 h-7 shrink-0 rounded-md flex items-center justify-center ${isDark ? 'bg-slate-800' : 'bg-violet-50'}`}>
          <Icon size={14} className={isDark ? 'text-slate-300' : 'text-violet-600'} />
        </div>
        <div>
          <p className={`text-sm font-semibold ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>{title}</p>
          <p className={`text-xs ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>{description}</p>
        </div>
      </div>
      <div className="p-5 space-y-4">{children}</div>
    </div>
  );
}

interface UserFormProps {
  clients: { client_id: number; client_name: string; client_active?: string | null; is_pending?: boolean }[];
  owners?: { owner_id: number; owner_name: string }[];
  isSuperAdmin?: boolean;
  mode: 'add' | 'edit';
  userData?: any;
  onSubmit: (data: any) => Promise<{ fieldErrors?: Record<string, string> } | void> | void;
  onCancel: () => void;
  isDark: boolean;
  canEditEmail?: boolean;
  sessionRole?: string;
  companyFlytrelayEnabled?: boolean;
}

type CcStep = 'idle' | 'verifying' | 'confirmed' | 'saving';
type UsernameStatus = 'idle' | 'checking' | 'available' | 'taken';

export function UserForm({
  clients,
  owners = [],
  isSuperAdmin = false,
  mode,
  userData,
  onSubmit,
  onCancel,
  isDark,
  canEditEmail = true,
  companyFlytrelayEnabled = false,
  sessionRole,
}: UserFormProps) {
  const { requireAuthorization } = useAuthorization();
  const { t } = useTranslation();
  // Client users only need Account Details and Qualifications
  const isClientUser = mode === 'edit' && userData?.user_role === 'CLIENT';
  const [formData, setFormData] = useState(() => {
    const defaults = {
      username: '',
      fullname: '',
      email: '',
      phone: '',
      fk_user_profile_id: 0,
      fk_client_id: 0,
      owner_id: 0,
      user_type: 'EMPLOYEE',
      is_viewer: 'N',
      is_manager: 'N',
      active: 1,
      flytrelay_access: false,
      opm_auto_auth: false,
      department: '',
      timezone: DEFAULT_TIMEZONE,
    };
    if (!userData) return defaults;
    return {
      ...defaults,
      ...userData,
      phone: userData.phone ?? userData.user_phone ?? '',
      fk_user_profile_id: userData.fk_user_profile_id ?? userData.profile_id ?? 0,
      fk_client_id: userData.fk_client_id ?? 0,
      user_type: userData.user_type || 'EMPLOYEE',
      is_viewer: userData.is_viewer || 'N',
      is_manager: userData.is_manager || 'N',
      active: userData.active ?? 1,
      flytrelay_access: userData.flytrelay_access ?? false,
      opm_auto_auth: userData.opm_auto_auth === true,
      department: userData.department || '',
      timezone: userData.timezone || DEFAULT_TIMEZONE,
    };
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [usernameStatus, setUsernameStatus] = useState<UsernameStatus>('idle');

  // Sub-role section state
  const [subExpanded, setSubExpanded] = useState(false);
  const [subLoading, setSubLoading] = useState(false);
  const [subHasTech, setSubHasTech] = useState<boolean | null>(null);
  const [subSaving, setSubSaving] = useState(false);
  const [subGrantOnCreate, setSubGrantOnCreate] = useState(false);

  const [ccExpanded, setCcExpanded] = useState(false);
  const [ccHasToken, setCcHasToken] = useState<boolean | null>(null);
  const [ccTokenName, setCcTokenName] = useState<string | null>(null);
  const [ccOrgs, setCcOrgs] = useState<{ id: number; name: string; org_id: string }[]>([]);
  const [ccRemovingOrgId, setCcRemovingOrgId] = useState<number | null>(null);
  const [ccTokenInput, setCcTokenInput] = useState('');
  const [ccOrgIdInput, setCcOrgIdInput] = useState('');
  const [ccNameInput, setCcNameInput] = useState('');
  const [ccShowToken, setCcShowToken] = useState(false);
  const [ccStep, setCcStep] = useState<CcStep>('idle');
  const [ccVerifiedUser, setCcVerifiedUser] = useState<any>(null);
  const [ccRemoving, setCcRemoving] = useState(false);
  const [ccShowForm, setCcShowForm] = useState(false);

  // Qualifications section state
  const [qualExpanded, setQualExpanded] = useState(false);
  const [qualLoading, setQualLoading] = useState(false);
  const [qualItems, setQualItems] = useState<UserQualification[]>([]);
  const [qualDeletingId, setQualDeletingId] = useState<number | null>(null);
  const [qualShowAddForm, setQualShowAddForm] = useState(false);
  const [qualPendingNew, setQualPendingNew] = useState<PendingQualification[]>([]);
  const [qualSaving, setQualSaving] = useState(false);
  const [qualNewName, setQualNewName] = useState('');
  const [qualNewType, setQualNewType] = useState<'Certification' | 'Training'>('Certification');
  const [qualNewStatus, setQualNewStatus] = useState<'Active' | 'Inactive'>('Active');
  const [qualNewStart, setQualNewStart] = useState('');
  const [qualNewExpiry, setQualNewExpiry] = useState('');

  // Department reference-data state
  const [departments, setDepartments] = useState<DepartmentRow[]>([]);
  const [departmentsLoading, setDepartmentsLoading] = useState(false);
  const [showManageDepartments, setShowManageDepartments] = useState(false);

  const reloadDepartments = useCallback(async () => {
    setDepartmentsLoading(true);
    try {
      const { data } = await axios.get('/api/team/department');
      if (data.code === 1) setDepartments(data.data ?? []);
    } catch {
      // non-fatal — department dropdown just stays empty
    } finally {
      setDepartmentsLoading(false);
    }
  }, []);

  useEffect(() => { reloadDepartments(); }, [reloadDepartments]);

  // Debounced username availability check (add mode only)
  useEffect(() => {
    if (mode !== 'add') return;
    const trimmed = formData.username.trim();
    if (trimmed.length < 3) {
      setUsernameStatus('idle');
      return;
    }

    setUsernameStatus('checking');
    const timer = setTimeout(async () => {
      try {
        const res = await axios.get(`/api/team/user/check-username?username=${encodeURIComponent(trimmed)}`);
        const taken = !res.data.available;
        setUsernameStatus(taken ? 'taken' : 'available');
        setFieldErrors((prev) => {
          const next = { ...prev };
          if (taken) {
            next.username = 'This username is already taken';
          } else {
            delete next.username;
          }
          return next;
        });
      } catch {
        setUsernameStatus('idle');
      }
    }, 600);

    return () => clearTimeout(timer);
  }, [formData.username, mode]);

  const clearFieldError = (field: string) => {
    setFieldErrors((prev) => {
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const fetchSubRoleStatus = useCallback(async () => {
    if (mode !== 'edit' || !userData?.user_id) return;
    setSubLoading(true);
    try {
      const res = await axios.get(`/api/team/user/subrole?user_id=${userData.user_id}`);
      const active = (res.data.subroles ?? []).some((s: any) => s.subrole === 'PIC_TECHNICIAN');
      setSubHasTech(active);
    } catch {
      setSubHasTech(false);
    } finally {
      setSubLoading(false);
    }
  }, [mode, userData?.user_id]);

  useEffect(() => {
    if (subExpanded) fetchSubRoleStatus();
  }, [subExpanded, fetchSubRoleStatus]);

  const handleSubRoleToggle = async (action: 'grant' | 'revoke') => {
    if (!userData?.user_id) return;
    setSubSaving(true);
    try {
      await axios.post('/api/team/user/subrole', {
        user_id: userData.user_id,
        subrole: 'PIC_TECHNICIAN',
        action,
      });
      setSubHasTech(action === 'grant');
      toast.success(action === 'grant' ? 'PIC-Technician sub-role granted' : 'PIC-Technician sub-role revoked');
    } catch (err: any) {
      const isBlockedByIntervention = err?.response?.status === 409;
      const message = err?.response?.data?.error ?? localizeText('Failed to update sub-role');
      if (isBlockedByIntervention) {
        toast.warning(message, { duration: 6000 });
      } else {
        toast.error(message);
      }
    } finally {
      setSubSaving(false);
    }
  };

  const fetchCcStatus = useCallback(async () => {
    if (mode !== 'edit' || !userData?.user_id) return;
    try {
      const res = await axios.get(`/api/team/user/control-center-token?user_id=${userData.user_id}`);
      setCcHasToken(res.data.hasToken ?? false);
      setCcTokenName(res.data.tokenName ?? null);
      setCcOrgs(res.data.organizations ?? []);
    } catch {
      setCcHasToken(false);
    }
  }, [mode, userData?.user_id]);

  const handleCcOrgRemove = async (org: { id: number; name: string }) => {
    if (!userData?.user_id) return;
    try {
      await requireAuthorization({
        actionType: 'delete',
        entityType: 'control_center_token',
        entityId: `${userData.user_id}:${org.id}`,
        label: `Remove Control Center org "${org.name}" from ${userData.fullname ?? `#${userData.user_id}`}`,
      });
    } catch {
      return;
    }

    setCcRemovingOrgId(org.id);
    try {
      await axios.delete('/api/team/user/control-center-token', {
        data: { user_id: userData.user_id, organization_id: org.id },
      });
      toast.success(localizeText('Removed {{name}}', { name: org.name }));
      setCcOrgs((prev) => prev.filter((o) => o.id !== org.id));
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? localizeText('Failed to remove organization'));
    } finally {
      setCcRemovingOrgId(null);
    }
  };

  useEffect(() => {
    if (ccExpanded) fetchCcStatus();
  }, [ccExpanded, fetchCcStatus]);

  const handleCcVerify = async () => {
    if (!ccTokenInput.trim()) { toast.error(localizeText('Please enter the API token')); return; }
    if (!ccOrgIdInput.trim()) { toast.error(localizeText('Please enter the Organization ID')); return; }
    setCcStep('verifying');
    setCcVerifiedUser(null);
    try {
      const res = await axios.post('/api/flytbase/verify', { token: ccTokenInput.trim(), orgId: ccOrgIdInput.trim() });
      setCcVerifiedUser(res.data.flytbaseUser);
      setCcStep('confirmed');
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? localizeText('Token verification failed'));
      setCcStep('idle');
    }
  };

  const handleCcSave = async () => {
    if (!ccVerifiedUser || !userData?.user_id) return;
    setCcStep('saving');
    try {
      await axios.post('/api/team/user/control-center-token', {
        user_id: userData.user_id,
        token: ccTokenInput.trim(),
        orgId: ccOrgIdInput.trim(),
        tokenName: ccNameInput.trim() || undefined,
      });
      toast.success(localizeText('Control Center token saved'));
      setCcHasToken(true);
      setCcTokenName(ccNameInput.trim() || null);
      setCcTokenInput(''); setCcOrgIdInput(''); setCcNameInput('');
      setCcVerifiedUser(null); setCcStep('idle'); setCcShowForm(false);
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? localizeText('Failed to save token'));
      setCcStep('confirmed');
    }
  };

  const handleCcRemove = async () => {
    if (!userData?.user_id) return;

    try {
      await requireAuthorization({
        actionType: 'delete',
        entityType: 'control_center_token',
        entityId: String(userData.user_id),
        label: `Remove Control Center Token: ${userData.fullname ?? `#${userData.user_id}`}`,
      });
    } catch {
      return;
    }

    setCcRemoving(true);
    try {
      await axios.delete('/api/team/user/control-center-token', { data: { user_id: userData.user_id } });
      toast.success(localizeText('Control Center token removed'));
      setCcHasToken(false); setCcTokenName(null);
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? localizeText('Failed to remove token'));
    } finally {
      setCcRemoving(false);
    }
  };

  const handleCcCancel = () => {
    setCcTokenInput(''); setCcOrgIdInput(''); setCcNameInput('');
    setCcVerifiedUser(null); setCcStep('idle'); setCcShowForm(false);
  };

  const fetchQualifications = useCallback(async () => {
    if (mode !== 'edit' || !userData?.user_id) return;
    setQualLoading(true);
    try {
      const res = await axios.get('/api/team/user/qualifications', { params: { user_id: userData.user_id } });
      setQualItems(res.data.data ?? []);
    } catch {
      toast.error(localizeText('Failed to load qualifications'));
    } finally {
      setQualLoading(false);
    }
  }, [mode, userData?.user_id]);

  useEffect(() => {
    if (qualExpanded) fetchQualifications();
  }, [qualExpanded, fetchQualifications]);

  const resetQualForm = () => {
    setQualNewName(''); setQualNewType('Certification'); setQualNewStatus('Active');
    setQualNewStart(''); setQualNewExpiry(''); setQualShowAddForm(false);
  };

  const handleQualStage = () => {
    if (!qualNewName.trim()) { toast.error(localizeText('Qualification name is required')); return; }
    if (qualPendingNew.length >= 10) { toast.error(localizeText('You can stage up to 10 qualifications at a time')); return; }
    setQualPendingNew((items) => [...items, {
      _key: `${Date.now()}-${Math.random()}`,
      qualification_name: qualNewName.trim(),
      qualification_type: qualNewType,
      status: qualNewStatus,
      start_date: qualNewStart || null,
      expiry_date: qualNewExpiry || null,
    }]);
    resetQualForm();
  };

  const handleQualUnstage = (key: string) => {
    setQualPendingNew((items) => items.filter((q) => q._key !== key));
  };

  const handleQualSave = async () => {
    if (!userData?.user_id || qualPendingNew.length === 0) return;
    setQualSaving(true);
    try {
      const res = await axios.post('/api/team/user/qualifications', {
        user_id: userData.user_id,
        qualifications: qualPendingNew.map(({ _key, ...q }) => q),
      });
      setQualItems((items) => [...items, ...(res.data.data ?? [])]);
      setQualPendingNew([]);
      toast.success(localizeText('Qualifications saved'));
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? localizeText('Failed to save qualifications'));
    } finally {
      setQualSaving(false);
    }
  };

  const handleQualDelete = async (id: number) => {
    setQualDeletingId(id);
    try {
      await axios.delete(`/api/team/user/qualifications/${id}`);
      setQualItems((items) => items.filter((q) => q.qualification_id !== id));
      toast.success(localizeText('Qualification removed'));
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? localizeText('Failed to remove qualification'));
    } finally {
      setQualDeletingId(null);
    }
  };

  const handleSubmit = (e: React.SyntheticEvent) => {
    e.preventDefault();
    if (isClientUser) return;

    const errors: Record<string, string> = {};

    if (isSuperAdmin && mode === 'add' && (!formData.owner_id || formData.owner_id === 0)) {
      errors.owner_id = 'Please assign a company to the user';
    }
    if (!isClientUser && (!formData.fk_user_profile_id || formData.fk_user_profile_id === 0)) {
      errors.fk_user_profile_id = 'Please select a role for the user';
    }
    if (mode === 'add' && usernameStatus === 'taken') {
      errors.username = 'This username is already taken';
    }
    if (mode === 'add' && usernameStatus === 'checking') {
      errors.username = 'Please wait while we check username availability';
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    const payload: any = { ...formData };
    if (mode === 'add' && ccStep === 'confirmed' && ccVerifiedUser) {
      payload.ccToken = ccTokenInput.trim();
      payload.ccOrgId = ccOrgIdInput.trim();
      payload.ccTokenName = ccNameInput.trim() || undefined;
    }
    if (mode === 'add' && formData.fk_user_profile_id === 8) {
      payload.grant_pic_technician = subGrantOnCreate;
    }
    if (mode === 'add' && qualPendingNew.length > 0) {
      payload.pendingQualifications = qualPendingNew.map(({ _key, ...q }) => q);
    }

    setIsSubmitting(true);
    Promise.resolve(onSubmit(payload)).then((result: any) => {
      if (result?.fieldErrors) {
        setFieldErrors(result.fieldErrors);
      }
    }).finally(() => {
      setIsSubmitting(false);
    });
  };

  const inputError = (field: string) =>
    fieldErrors[field] ? 'border-red-500 focus-visible:ring-red-500' : '';

  return (
    <>
    <div className={`min-h-screen ${isDark ? 'bg-slate-950' : 'bg-gray-50'}`}>
      <div className={`sticky top-0 z-30 backdrop-blur-md transition-colors ${isDark ? 'bg-slate-900/80 border-b border-slate-800' : 'bg-white/80 border-b border-slate-200 shadow-[0_1px_3px_rgba(0,0,0,0.06)]'} px-6 py-4`}>
        <div className="mx-auto flex items-center gap-3">
          <button type="button" onClick={onCancel} className={`cursor-pointer p-1.5 rounded-md ${isDark ? 'hover:bg-slate-800 text-slate-400' : 'hover:bg-slate-100 text-slate-500'}`}>
            <ArrowLeft size={16} />
          </button>
          <div className={`w-9 h-9 shrink-0 rounded-lg flex items-center justify-center ${isDark ? 'bg-slate-800' : 'bg-violet-50'}`}>
            <UserCog size={18} className={isDark ? 'text-slate-300' : 'text-violet-600'} />
          </div>
          <div>
            <h1 className={`font-semibold text-base tracking-tight ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>{mode === 'add' ? 'Add New User' : 'Edit User'}</h1>
            <p className={`text-xs ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>{mode === 'add' ? 'Create a new team member and assign their role.' : 'Update this team member\'s details and role.'}</p>
          </div>
        </div>
      </div>

      <div className={`px-6 py-2.5 border-b ${isDark ? 'border-slate-800 bg-slate-900/40' : 'border-slate-100 bg-slate-50/60'}`}>
        <div className="mx-auto">
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink
                  href="/team/personnel"
                  className={`flex items-center gap-1 text-xs ${isDark ? 'text-slate-400 hover:text-slate-100' : 'text-slate-500 hover:text-slate-900'}`}
                >
                  <House size={12} /> Personnel
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage className={`text-xs font-medium ${isDark ? 'text-slate-200' : 'text-slate-700'}`}>
                  {mode === 'add' ? 'Add User' : 'Edit User'}
                </BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        </div>
      </div>

      <div className="mx-auto px-6 py-8">
        <form onSubmit={handleSubmit} className="space-y-5">
          <SectionCard
            title="Account Details"
            description="Login credentials and contact information"
            icon={User}
            isDark={isDark}
          >
            <div className="grid grid-cols-2 gap-4">
              {/* Username */}
              <div>
                <Label htmlFor="username" className="pb-2">Username *</Label>
                <div className="relative">
                  <Input
                    id="username"
                    value={formData.username}
                    onChange={(e) => {
                      setFormData({ ...formData, username: e.target.value.toLowerCase() });
                      clearFieldError('username');
                    }}
                    required
                    disabled={mode === 'edit'}
                    className={`pr-8 ${inputError('username')}`}
                  />
                  {mode === 'add' && formData.username.length >= 3 && (
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
                      {usernameStatus === 'checking' && <Loader2 size={14} className="animate-spin text-slate-400" />}
                      {usernameStatus === 'available' && <CheckCircle size={14} className="text-emerald-500" />}
                      {usernameStatus === 'taken' && <XCircle size={14} className="text-red-500" />}
                    </span>
                  )}
                </div>
                {fieldErrors.username && (
                  <p className="text-xs text-red-500 mt-1">{fieldErrors.username}</p>
                )}
              </div>

              {/* Full Name */}
              <div>
                <Label htmlFor="fullname" className="pb-2">Full Name *</Label>
                <Input
                  id="fullname"
                  value={formData.fullname}
                  onChange={(e) => setFormData({ ...formData, fullname: e.target.value })}
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              {/* Email */}
              <div>
                <Label htmlFor="email" className="pb-2">Email *</Label>
                <Input
                  id="email"
                  type="email"
                  value={formData.email}
                  onChange={(e) => {
                    setFormData({ ...formData, email: e.target.value });
                    clearFieldError('email');
                  }}
                  required
                  disabled={!canEditEmail && mode === 'edit'}
                  readOnly={!canEditEmail && mode === 'edit'}
                  className={`${!canEditEmail && mode === 'edit' ? 'opacity-60 cursor-not-allowed' : ''} ${inputError('email')}`}
                />
                {fieldErrors.email && (
                  <p className="text-xs text-red-500 mt-1">{fieldErrors.email}</p>
                )}
              </div>

              {/* Phone */}
              <div>
                <Label htmlFor="phone" className="pb-2">Phone</Label>
                <Input
                  id="phone"
                  type="tel"
                  value={formData.phone || ''}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                />
              </div>
            </div>
          </SectionCard>

          {!isClientUser && (<>
          <SectionCard
            title="Assignment"
            description="Which company, client and department this user belongs to"
            icon={Building2}
            isDark={isDark}
          >
            {/* Company (super admin add mode) */}
            {isSuperAdmin && mode === 'add' && (
              <div>
                <Label htmlFor="owner_id" className="pb-2">
                  Company <span className="text-red-500">*</span>
                </Label>
                <Select
                  value={formData.owner_id?.toString()}
                  onValueChange={(value) => {
                    setFormData({ ...formData, owner_id: parseInt(value) });
                    clearFieldError('owner_id');
                  }}
                >
                  <SelectTrigger className={`${isDark ? 'bg-slate-900 border-slate-700' : ''} ${inputError('owner_id')}`}>
                    <SelectValue placeholder="Select a Company" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0">Select a Company</SelectItem>
                    {owners.map((owner) => (
                      <SelectItem key={owner.owner_id} value={owner.owner_id.toString()}>
                        {owner.owner_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {fieldErrors.owner_id && (
                  <p className="text-xs text-red-500 mt-1">{fieldErrors.owner_id}</p>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="client">Assign Client</Label>
                <Select
                  value={formData.fk_client_id?.toString()}
                  onValueChange={(value) => setFormData({ ...formData, fk_client_id: parseInt(value) })}
                >
                  <SelectTrigger className={isDark ? 'bg-slate-900 border-slate-700' : ''}>
                    <SelectValue placeholder="Select a Client" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0">Select a Client</SelectItem>
                    {clients.map((client) => (
                      <SelectItem key={client.client_id} value={client.client_id.toString()} disabled={isClientInactive(client.client_active)}>
                        {client.client_name}<ClientStatusTag clientActive={client.client_active} notActivated={client.is_pending} />
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-1.5">
                  <Label htmlFor="department">Department</Label>
                  <button
                    type="button"
                    onClick={() => setShowManageDepartments(true)}
                    className={`cursor-pointer transition-colors ${isDark ? 'text-slate-500 hover:text-violet-400' : 'text-slate-400 hover:text-violet-600'}`}
                    title="Manage departments"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
                <Select
                  value={formData.department || 'NONE'}
                  onValueChange={(value) => setFormData({ ...formData, department: value === 'NONE' ? '' : value })}
                  disabled={departmentsLoading}
                >
                  <SelectTrigger className={isDark ? 'bg-slate-900 border-slate-700' : ''}>
                    {departmentsLoading ? (
                      <span className="flex items-center gap-2 text-muted-foreground">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…
                      </span>
                    ) : (
                      <SelectValue placeholder="Select a Department" />
                    )}
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE">Unassigned</SelectItem>
                    {departments.map((dept) => (
                      <SelectItem key={dept.department_id} value={dept.department_name}>
                        {dept.department_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </SectionCard>

          <SectionCard
            title="Role & Access"
            description="What this user can do and see in the platform"
            icon={Briefcase}
            isDark={isDark}
          >
            <div className="grid grid-cols-2 gap-4">
              {/* Role */}
              <div>
                <Label htmlFor="role" className="pb-2">Role *</Label>
                <Select
                  value={formData.fk_user_profile_id?.toString()}
                  onValueChange={(value) => {
                    const id = parseInt(value);
                    setFormData({ ...formData, fk_user_profile_id: id });
                    clearFieldError('fk_user_profile_id');
                    if (mode === 'add') {
                      const isPic = id === 8;
                      setSubExpanded(isPic);
                      if (!isPic) setSubGrantOnCreate(false);

                      // Auto-set is_viewer and is_manager based on role
                      const accessLevel = getRoleAccessLevel(id);
                      setFormData((prev: any) => ({
                        ...prev,
                        fk_user_profile_id: id,
                        is_viewer: accessLevel.is_viewer,
                        is_manager: accessLevel.is_manager,
                      }));
                    }
                  }}
                  disabled={mode === 'edit'}
                >
                  <SelectTrigger className={`${mode === 'edit' ? 'opacity-60 cursor-not-allowed' : ''} ${inputError('fk_user_profile_id')}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0">Select a Role</SelectItem>
                    {ROLE_OPTIONS.map((role) => (
                      <SelectItem key={role.value} value={role.value.toString()}>
                        {role.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {fieldErrors.fk_user_profile_id && (
                  <p className="text-xs text-red-500 mt-1">{fieldErrors.fk_user_profile_id}</p>
                )}
              </div>

              <div>
                <Label htmlFor="user_type" className="pb-2">User Type *</Label>
                <Select
                  value={formData.user_type}
                  onValueChange={(value) => setFormData({ ...formData, user_type: value })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="EMPLOYEE">Employee</SelectItem>
                    <SelectItem value="EXTERNAL">External</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {(
              <div>
                <Label htmlFor="timezone" className="pb-2">Timezone</Label>
                <Select
                  value={formData.timezone}
                  onValueChange={(value) => setFormData({ ...formData, timezone: value })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select timezone" />
                  </SelectTrigger>
                  <SelectContent>
                    {/* keep a legacy stored value selectable so editing doesn't blank it */}
                    {formData.timezone && !TIMEZONE_OPTIONS.some((o) => o.value === formData.timezone) && (
                      <SelectItem value={formData.timezone}>{formData.timezone}</SelectItem>
                    )}
                    {TIMEZONE_OPTIONS.map((tz) => (
                      <SelectItem key={tz.value} value={tz.value}>{tz.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="is_viewer" className="pb-2">Access Level</Label>
                <Select
                  value={formData.is_viewer}
                  onValueChange={(value) => setFormData({ ...formData, is_viewer: value })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="N">Full Access</SelectItem>
                    <SelectItem value="Y">Viewer Only</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="is_manager" className="pb-2">Manager Role</Label>
                <Select
                  value={formData.is_manager}
                  onValueChange={(value) => setFormData({ ...formData, is_manager: value })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="N">Not Manager</SelectItem>
                    <SelectItem value="Y">Manager</SelectItem>
                  </SelectContent>
                </Select>
                <p className={`text-xs mt-1.5 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                  Managers can delete records on features where this user has Full access.
                </p>
              </div>
            </div>

            {mode === 'edit' && (
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="active" className="pb-2">Status</Label>
                  <Select
                    value={formData.active?.toString()}
                    onValueChange={(value) => setFormData({ ...formData, active: parseInt(value) })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1">Active</SelectItem>
                      <SelectItem value="0">Inactive</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}
          </SectionCard>

          {/* Flytrelay Access section - only show if company has flytrelay enabled */}
          {companyFlytrelayEnabled && (
            <div className={`rounded-lg border ${formData.flytrelay_access
              ? isDark ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-emerald-200 bg-emerald-50'
              : isDark ? 'border-slate-600 bg-slate-900/40' : 'border-slate-200 bg-slate-50'}`}>
              <div className="px-4 py-3">
                <label className={`flex items-center gap-2.5 cursor-pointer select-none text-sm font-medium ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                  <input
                    type="checkbox"
                    checked={formData.flytrelay_access}
                    onChange={(e) => setFormData({ ...formData, flytrelay_access: e.target.checked })}
                    className="w-4 h-4 accent-emerald-600 cursor-pointer"
                  />
                  <ShieldCheck size={15} className={formData.flytrelay_access ? 'text-emerald-500' : isDark ? 'text-slate-500' : 'text-slate-400'} />
                  Grant Flytrelay Access
                </label>
                <p className={`text-xs mt-2 ${isDark ? 'text-slate-500' : 'text-slate-500'}`}>
                  Allow this user to access Flytrelay flight logs from Control Center
                </p>
              </div>
            </div>
          )}

          {/* OPM Auto Auth — OPM users only, editable by ADMIN/SUPERADMIN only */}
          {((mode === 'edit' && userData?.user_role === 'OPM') || (mode === 'add' && formData.fk_user_profile_id === OPM_PROFILE_ID)) && AUTO_AUTH_EDITOR_ROLES.includes(sessionRole ?? '') && (
            <div className={`rounded-lg border ${formData.opm_auto_auth
              ? isDark ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-emerald-200 bg-emerald-50'
              : isDark ? 'border-slate-600 bg-slate-900/40' : 'border-slate-200 bg-slate-50'}`}>
              <div className="px-4 py-3">
                <label className={`flex items-center gap-2.5 cursor-pointer select-none text-sm font-medium ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                  <input
                    type="checkbox"
                    checked={formData.opm_auto_auth}
                    onChange={(e) => setFormData({ ...formData, opm_auto_auth: e.target.checked })}
                    className="w-4 h-4 accent-emerald-600 cursor-pointer"
                  />
                  <ShieldCheck size={15} className={formData.opm_auto_auth ? 'text-emerald-500' : isDark ? 'text-slate-500' : 'text-slate-400'} />
                  {localizeText('Auto Auth')}
                </label>
                <p className={`text-xs mt-2 ${isDark ? 'text-slate-500' : 'text-slate-500'}`}>
                  {localizeText('Automatically approve every mission authorization request sent to this OPM. Requests from pilots of the OPM’s department are approved as soon as they are submitted.')}
                </p>
                {formData.opm_auto_auth && !formData.department && (
                  <p className={`text-xs mt-1.5 ${isDark ? 'text-amber-400' : 'text-amber-600'}`}>
                    {localizeText('This OPM has no department, so no request reaches them and Auto Auth has no effect until a department is set.')}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* PIC-Technician sub-role section — PIC users only, RM/ADMIN/SUPERADMIN only */}
          {((mode === 'edit' && userData?.user_role === 'PIC') || (mode === 'add' && formData.fk_user_profile_id === 8)) && SUBROLE_MANAGER_ROLES.includes(sessionRole ?? '') && (
            <div className={`rounded-lg border ${isDark ? 'border-slate-600 bg-slate-900/40' : 'border-slate-200 bg-slate-50'}`}>
              <button
                type="button"
                onClick={() => setSubExpanded((v) => !v)}
                className={`cursor-pointer w-full flex items-center justify-between px-4 py-3 text-sm font-medium ${isDark ? 'text-slate-200' : 'text-slate-700'}`}
              >
                <span className="flex items-center gap-2">
                  <ShieldCheck size={15} className={subHasTech ? 'text-violet-500' : isDark ? 'text-slate-500' : 'text-slate-400'} />
                  Technician Sub-role
                  {subHasTech === true && (
                    <span className="text-xs px-1.5 py-0.5 rounded-full bg-violet-500/15 text-violet-600 font-normal">Active</span>
                  )}
                  {subHasTech === false && (
                    <span className={`text-xs px-1.5 py-0.5 rounded-full font-normal ${isDark ? 'bg-slate-700 text-slate-400' : 'bg-slate-200 text-slate-500'}`}>Not assigned</span>
                  )}
                  {subHasTech === null && !subExpanded && (
                    <span className={`text-xs px-1.5 py-0.5 rounded-full font-normal ${isDark ? 'bg-slate-700 text-slate-400' : 'bg-slate-200 text-slate-500'}`}>PIC promotion</span>
                  )}
                </span>
                {subExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              </button>

              {subExpanded && (
                <div className={`px-4 pb-4 space-y-3 border-t ${isDark ? 'border-slate-700' : 'border-slate-200'}`}>
                  {mode === 'add' && (
                    <div className="pt-3 space-y-3">
                      <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                        Granting <strong>PIC-Technician</strong> allows this pilot to upload maintenance documents and submit intervention reports on tickets assigned to them. Only RM can close the ticket.
                      </p>
                      <label className={`flex items-center gap-2.5 cursor-pointer select-none text-xs font-medium ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                        <input
                          type="checkbox"
                          checked={subGrantOnCreate}
                          onChange={(e) => setSubGrantOnCreate(e.target.checked)}
                          className="w-3.5 h-3.5 accent-violet-600 cursor-pointer"
                        />
                        Grant PIC-Technician sub-role on create
                      </label>
                    </div>
                  )}

                  {mode === 'edit' && subLoading && (
                    <div className="pt-4 space-y-2">
                      <Skeleton className="h-3 w-48" />
                      <Skeleton className="h-8 w-32" />
                    </div>
                  )}

                  {mode === 'edit' && !subLoading && subHasTech === false && (
                    <div className="pt-3 space-y-3">
                      <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                        Granting <strong>PIC-Technician</strong> allows this pilot to upload maintenance documents and submit intervention reports on tickets assigned to them. Only RM can close the ticket.
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        disabled={subSaving}
                        onClick={() => handleSubRoleToggle('grant')}
                        className="h-7 text-xs bg-violet-600 hover:bg-violet-500 text-white"
                      >
                        {subSaving ? <><Loader2 size={12} className="animate-spin mr-1.5" />Saving…</> : 'Grant PIC-Technician'}
                      </Button>
                    </div>
                  )}

                  {mode === 'edit' && !subLoading && subHasTech === true && (
                    <div className="pt-3 space-y-3">
                      <div className={`flex items-start gap-2 text-xs rounded-md px-3 py-2.5 ${isDark ? 'bg-violet-900/20 text-violet-300' : 'bg-violet-50 text-violet-700'}`}>
                        <CheckCircle size={13} className="shrink-0 mt-0.5" />
                        <span>This pilot has PIC-Technician access — they can upload documents and submit intervention reports on assigned tickets.</span>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={subSaving}
                        onClick={() => handleSubRoleToggle('revoke')}
                        className="h-7 text-xs border-rose-400/40 text-rose-500 hover:bg-rose-500/10"
                      >
                        {subSaving ? <><Loader2 size={12} className="animate-spin mr-1.5" />Revoking…</> : 'Revoke sub-role'}
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Control Center token section — edit mode only */}
          {mode === 'edit' && (
            <div className={`rounded-lg border ${isDark ? 'border-slate-600 bg-slate-900/40' : 'border-slate-200 bg-slate-50'}`}>
              <button
                type="button"
                onClick={() => setCcExpanded((v) => !v)}
                className={`cursor-pointer w-full flex items-center justify-between px-4 py-3 text-sm font-medium ${isDark ? 'text-slate-200' : 'text-slate-700'}`}
              >
                <span className="flex items-center gap-2">
                  {ccHasToken === true
                    ? <Link2 size={15} className="text-emerald-500" />
                    : <Link2Off size={15} className={isDark ? 'text-slate-500' : 'text-slate-400'} />}
                  Control Center
                  {ccHasToken === true && (
                    <span className="text-xs px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 font-normal">Linked</span>
                  )}
                  {ccHasToken === false && (
                    <span className={`text-xs px-1.5 py-0.5 rounded-full font-normal ${isDark ? 'bg-slate-700 text-slate-400' : 'bg-slate-200 text-slate-500'}`}>Not linked</span>
                  )}
                </span>
                {ccExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              </button>

              {ccExpanded && (
                <div className={`px-4 pb-4 space-y-3 border-t ${isDark ? 'border-slate-700' : 'border-slate-200'}`}>
                  {ccHasToken === null && (
                    <div className="pt-4 space-y-4">
                      <div className="space-y-2">
                        <Skeleton className="h-3 w-20" />
                        <Skeleton className="h-8 w-full" />
                      </div>
                      <div className="space-y-2">
                        <Skeleton className="h-3 w-16" />
                        <Skeleton className="h-8 w-full" />
                      </div>
                      <div className="space-y-2">
                        <Skeleton className="h-3 w-24" />
                        <Skeleton className="h-8 w-full" />
                      </div>
                      <Skeleton className="h-7 w-24 mt-1" />
                    </div>
                  )}

                  {ccHasToken !== null && (
                    <div className="pt-3 space-y-2">
                      <p className={`text-xs font-medium ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                        Assigned organizations ({ccOrgs.length})
                      </p>
                      {ccOrgs.length === 0 ? (
                        <p className={`text-xs ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                          No organization tokens assigned to this user.
                        </p>
                      ) : (
                        <ul className="space-y-1.5">
                          {ccOrgs.map((org) => (
                            <li
                              key={org.id}
                              className={`flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs ${isDark ? 'border-slate-700 bg-slate-800/40' : 'border-slate-200 bg-white'}`}
                            >
                              <div className="min-w-0">
                                <div className={`font-medium truncate ${isDark ? 'text-slate-200' : 'text-slate-700'}`}>{org.name}</div>
                                <div className={`truncate ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>{org.org_id}</div>
                              </div>
                              {['SUPERADMIN', 'ADMIN', 'OPM'].includes(sessionRole ?? '') && (
                                <Button
                                  type="button" variant="outline" size="sm"
                                  disabled={ccRemovingOrgId === org.id}
                                  className="h-7 text-xs shrink-0 border-red-400/40 text-red-500 hover:bg-red-500/10"
                                  onClick={() => handleCcOrgRemove(org)}
                                >
                                  {ccRemovingOrgId === org.id ? 'Removing…' : 'Remove'}
                                </Button>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                  {ccHasToken === true && !ccShowForm && (
                    <div className="pt-3 space-y-3">
                      <div className={`flex items-center gap-2 text-xs rounded-md px-3 py-2 ${isDark ? 'bg-emerald-900/20 text-emerald-400' : 'bg-emerald-50 text-emerald-700'}`}>
                        <CheckCircle size={13} className="shrink-0" />
                        <span>Control Center token is linked{ccTokenName ? ` — ${ccTokenName}` : ''}</span>
                      </div>
                      <div className="flex gap-2">
                        <Button
                          type="button" variant="outline" size="sm"
                          disabled={ccRemoving}
                          className="h-7 text-xs border-red-400/40 text-red-500 hover:bg-red-500/10"
                          onClick={handleCcRemove}
                        >
                          {ccRemoving ? 'Removing…' : 'Remove'}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          </>)}

          {/* Qualifications section */}
          <div className={`rounded-lg border ${isDark ? 'border-slate-600 bg-slate-900/40' : 'border-slate-200 bg-slate-50'}`}>
              <button
                type="button"
                onClick={() => setQualExpanded((v) => !v)}
                className={`cursor-pointer w-full flex items-center justify-between px-4 py-3 text-sm font-medium ${isDark ? 'text-slate-200' : 'text-slate-700'}`}
              >
                <span className="flex items-center gap-2">
                  <Award size={15} className={(mode === 'edit' ? qualItems.length : qualPendingNew.length) > 0 ? 'text-violet-500' : isDark ? 'text-slate-500' : 'text-slate-400'} />
                  Qualifications
                  {qualExpanded && !qualLoading && (
                    <span className={`text-xs px-1.5 py-0.5 rounded-full font-normal ${isDark ? 'bg-slate-700 text-slate-400' : 'bg-slate-200 text-slate-500'}`}>
                      {mode === 'edit' ? qualItems.length : qualPendingNew.length}
                    </span>
                  )}
                </span>
                {qualExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              </button>

              {qualExpanded && (
                <div className={`px-4 pb-4 space-y-3 border-t ${isDark ? 'border-slate-700' : 'border-slate-200'}`}>
                  {mode === 'add' && (
                    <p className={`text-xs pt-3 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      Stage qualifications below — they'll be saved once the user is created.
                    </p>
                  )}

                  {qualLoading && (
                    <div className="pt-4 space-y-2">
                      <Skeleton className="h-8 w-full" />
                      <Skeleton className="h-8 w-full" />
                    </div>
                  )}

                  {!qualLoading && (
                    <div className="pt-3 space-y-2">
                      {qualItems.length === 0 && qualPendingNew.length === 0 && (
                        <p className={`text-xs ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>No qualifications {mode === 'edit' ? 'on file yet' : 'staged yet'}.</p>
                      )}

                      {mode === 'edit' && qualItems.map((q) => {
                        const today = new Date().toISOString().slice(0, 10);
                        const isExpired = q.expiry_date != null && q.expiry_date < today;
                        const effectiveStatus = q.status === 'Inactive' ? 'Inactive' : isExpired ? 'Expired' : 'Active';
                        return (
                          <div
                            key={q.qualification_id}
                            className={`flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs ${isDark ? 'border-slate-700 bg-slate-800/40' : 'border-slate-200 bg-white'}`}
                          >
                            <div className="min-w-0">
                              <p className={`font-medium truncate ${isDark ? 'text-slate-200' : 'text-slate-700'}`}>{q.qualification_name}</p>
                              <div className={`flex items-center gap-2 mt-0.5 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                                <span>{q.qualification_type}</span>
                                {q.expiry_date && <span>· Expires {q.expiry_date}</span>}
                                <span
                                  className={
                                    effectiveStatus === 'Active'
                                      ? (isDark ? 'text-emerald-400' : 'text-emerald-600')
                                      : effectiveStatus === 'Expired'
                                        ? (isDark ? 'text-red-400' : 'text-red-600')
                                        : (isDark ? 'text-slate-500' : 'text-slate-400')
                                  }
                                >
                                  · {effectiveStatus}
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={qualDeletingId === q.qualification_id}
                              onClick={() => handleQualDelete(q.qualification_id)}
                              className={`shrink-0 p-1 rounded transition-colors ${isDark ? 'hover:bg-slate-700 text-slate-500 hover:text-red-400' : 'hover:bg-slate-100 text-slate-400 hover:text-red-500'}`}
                            >
                              {qualDeletingId === q.qualification_id ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                            </button>
                          </div>
                        );
                      })}

                      {qualPendingNew.map((q) => (
                        <div
                          key={q._key}
                          className={`flex items-center justify-between gap-2 rounded-md border border-dashed px-3 py-2 text-xs ${isDark ? 'border-violet-700 bg-violet-900/10' : 'border-violet-300 bg-violet-50'}`}
                        >
                          <div className="min-w-0">
                            <p className={`font-medium truncate ${isDark ? 'text-slate-200' : 'text-slate-700'}`}>{q.qualification_name}</p>
                            <div className={`flex items-center gap-2 mt-0.5 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                              <span>{q.qualification_type}</span>
                              {q.expiry_date && <span>· Expires {q.expiry_date}</span>}
                              <span className={isDark ? 'text-violet-400' : 'text-violet-600'}>· Pending save</span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleQualUnstage(q._key)}
                            className={`shrink-0 p-1 rounded transition-colors ${isDark ? 'hover:bg-slate-700 text-slate-500 hover:text-slate-300' : 'hover:bg-slate-100 text-slate-400 hover:text-slate-600'}`}
                          >
                            <X size={13} />
                          </button>
                        </div>
                      ))}

                      {!qualShowAddForm && (
                        <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => setQualShowAddForm(true)}>
                          <Plus size={12} className="mr-1" /> Add qualification
                        </Button>
                      )}

                      {qualShowAddForm && (
                        <div className={`rounded-md border p-3 space-y-2.5 ${isDark ? 'border-slate-700 bg-slate-800/40' : 'border-slate-200 bg-white'}`}>
                          <div className="space-y-1.5">
                            <Label className="text-xs">Name</Label>
                            <Input
                              value={qualNewName}
                              onChange={(e) => setQualNewName(e.target.value)}
                              placeholder="e.g. EASA A2 Certificate of Remote Pilot Competency"
                              className={`h-8 text-sm ${isDark ? 'bg-slate-800 border-slate-700' : ''}`}
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2.5">
                            <div className="space-y-1.5">
                              <Label className="text-xs">Type</Label>
                              <Select value={qualNewType} onValueChange={(v) => setQualNewType(v as 'Certification' | 'Training')}>
                                <SelectTrigger className={`h-8 text-sm ${isDark ? 'bg-slate-800 border-slate-700' : ''}`}><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="Certification">Certification</SelectItem>
                                  <SelectItem value="Training">Training</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                            <div className="space-y-1.5">
                              <Label className="text-xs">Status</Label>
                              <Select value={qualNewStatus} onValueChange={(v) => setQualNewStatus(v as 'Active' | 'Inactive')}>
                                <SelectTrigger className={`h-8 text-sm ${isDark ? 'bg-slate-800 border-slate-700' : ''}`}><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="Active">Active</SelectItem>
                                  <SelectItem value="Inactive">Inactive</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-2.5">
                            <div className="space-y-1.5">
                              <Label className="text-xs">Start date <span className={`font-normal ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>(optional)</span></Label>
                              <Input type="date" value={qualNewStart} onChange={(e) => setQualNewStart(e.target.value)} className={`h-8 text-sm ${isDark ? 'bg-slate-800 border-slate-700' : ''}`} />
                            </div>
                            <div className="space-y-1.5">
                              <Label className="text-xs">Expiry date <span className={`font-normal ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>(optional)</span></Label>
                              <Input type="date" value={qualNewExpiry} onChange={(e) => setQualNewExpiry(e.target.value)} className={`h-8 text-sm ${isDark ? 'bg-slate-800 border-slate-700' : ''}`} />
                            </div>
                          </div>
                          <div className="flex gap-2 pt-1">
                            <Button type="button" size="sm" onClick={handleQualStage} className="h-7 text-xs bg-violet-600 hover:bg-violet-500 text-white">
                              Stage qualification
                            </Button>
                            <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={resetQualForm}>
                              Cancel
                            </Button>
                          </div>
                        </div>
                      )}

                      {mode === 'edit' && qualPendingNew.length > 0 && (
                        <Button
                          type="button" size="sm"
                          disabled={qualSaving}
                          onClick={handleQualSave}
                          className="h-7 text-xs bg-emerald-600 hover:bg-emerald-500 text-white"
                        >
                          {qualSaving
                            ? <><Loader2 size={12} className="animate-spin mr-1.5" />Saving…</>
                            : `Save ${qualPendingNew.length} qualification${qualPendingNew.length > 1 ? 's' : ''}`}
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

          {isClientUser && (
            <p className={`text-sm mt-6 ${isDark ? 'text-amber-300' : 'text-amber-700'}`}>{t('team.editClientUserHint')}</p>
          )}

          <div className="flex justify-end gap-3 mt-6">
            <Button type="button" variant="outline" onClick={onCancel}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isClientUser || isSubmitting || (mode === 'add' && usernameStatus === 'taken')}
              className="flex items-center gap-2 bg-violet-600 hover:bg-violet-700 text-white cursor-pointer"
            >
              {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {mode === 'add' ? 'Add User' : 'Update User'}
            </Button>
          </div>
        </form>
      </div>
    </div>
    <ManageDepartmentsModal
      open={showManageDepartments}
      onClose={() => setShowManageDepartments(false)}
      departments={departments}
      onReload={reloadDepartments}
      isDark={isDark}
    />
    </>
  );
}
