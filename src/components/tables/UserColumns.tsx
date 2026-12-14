'use client';

import '@/lib/i18n/config';
import { FeatureGate } from '@/components/permissions/FeatureGate';
import { ColumnDef } from '@tanstack/react-table';
import { KeyRound, Loader2, Mail, Pencil, RotateCcw, Trash2, User as UserIcon, Zap } from 'lucide-react';
import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from '../ui/tooltip';

export interface UserData {
  user_id: number;
  username: string;
  fullname: string;
  email: string;
  phone?: string;
  active: number;
  is_pending: boolean;
  user_role: string;
  department?: string | null;
  user_unique_code: string;
  fk_user_profile_id?: number;
  fk_client_id?: number;
  user_type?: string;
  is_viewer: string;
  is_manager: string;
  owner_code?: string;
  owner_name?: string;
  profile_image?: string;
  opm_auto_auth?: boolean;
}

/** Same colour per role as the role bar at the top of the app (RoleIndicator). */
const ROLE_STYLES: Record<string, { light: string; dark: string; dot: string }> = {
  SUPERADMIN: { light: 'bg-red-50 text-red-700 border-red-200',             dark: 'bg-red-950/50 text-red-300 border-red-700/50',             dot: 'bg-red-600' },
  ADMIN:      { light: 'bg-orange-50 text-orange-700 border-orange-200',    dark: 'bg-orange-950/50 text-orange-300 border-orange-700/50',    dot: 'bg-orange-500' },
  PIC:        { light: 'bg-blue-50 text-blue-700 border-blue-200',          dark: 'bg-blue-950/50 text-blue-300 border-blue-700/50',          dot: 'bg-blue-500' },
  OPM:        { light: 'bg-emerald-50 text-emerald-700 border-emerald-200', dark: 'bg-emerald-950/50 text-emerald-300 border-emerald-700/50', dot: 'bg-emerald-500' },
  SM:         { light: 'bg-purple-50 text-purple-700 border-purple-200',    dark: 'bg-purple-950/50 text-purple-300 border-purple-700/50',    dot: 'bg-purple-500' },
  AM:         { light: 'bg-cyan-50 text-cyan-700 border-cyan-200',          dark: 'bg-cyan-950/50 text-cyan-300 border-cyan-700/50',          dot: 'bg-cyan-500' },
  CMM:        { light: 'bg-indigo-50 text-indigo-700 border-indigo-200',    dark: 'bg-indigo-950/50 text-indigo-300 border-indigo-700/50',    dot: 'bg-indigo-500' },
  RM:         { light: 'bg-rose-50 text-rose-700 border-rose-200',          dark: 'bg-rose-950/50 text-rose-300 border-rose-700/50',          dot: 'bg-rose-500' },
  TM:         { light: 'bg-amber-50 text-amber-700 border-amber-200',       dark: 'bg-amber-950/50 text-amber-300 border-amber-700/50',       dot: 'bg-amber-500' },
  DC:         { light: 'bg-slate-100 text-slate-700 border-slate-200',      dark: 'bg-[#0f1320]/60 text-slate-300 border-white/[0.08]',       dot: 'bg-slate-500' },
  SLA:        { light: 'bg-lime-50 text-lime-700 border-lime-200',          dark: 'bg-lime-950/50 text-lime-300 border-lime-700/50',          dot: 'bg-lime-500' },
  CLIENT:     { light: 'bg-teal-50 text-teal-700 border-teal-200',          dark: 'bg-teal-950/50 text-teal-300 border-teal-700/50',          dot: 'bg-teal-500' },
  OM:         { light: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200', dark: 'bg-fuchsia-950/50 text-fuchsia-300 border-fuchsia-700/50', dot: 'bg-fuchsia-500' },
  MM:         { light: 'bg-sky-50 text-sky-700 border-sky-200',             dark: 'bg-sky-950/50 text-sky-300 border-sky-700/50',             dot: 'bg-sky-500' },
  VM:         { light: 'bg-stone-100 text-stone-700 border-stone-200',      dark: 'bg-stone-800/60 text-stone-300 border-stone-600/50',       dot: 'bg-stone-500' },
};
const FALLBACK_ROLE_STYLE = { light: 'bg-gray-100 text-gray-600 border-gray-200', dark: 'bg-gray-800 text-gray-300 border-gray-700', dot: 'bg-gray-400' };

const ROLE_NAMES: Record<string, string> = {
  SUPERADMIN: 'Super Admin', ADMIN: 'Administrator', PIC: 'Pilot in Command', OPM: 'Operation Manager',
  SM: 'Safety Manager', AM: 'Accountable Manager', CMM: 'Compliance Monitoring Manager', RM: 'Responsabile Manutenzione',
  TM: 'Training Manager', DC: 'Data Controller', SLA: 'SLA Manager', CLIENT: 'Client', OM: 'Operations Manager',
  MM: 'Mission Manager', VM: 'Viewer Manager',
};

interface GetUserColumnsOptions {
  isDark: boolean;
  onEdit: (user: UserData) => void;
  onDelete: (user: UserData) => void;
  onResendInvite: (user: UserData) => void;
  onUpdatePassword: (user: UserData) => void;
  resendingUserId: number | null;
  currentUserId?: number;
  t: (key: string) => string;
}

export function getUserColumns({
  isDark,
  onEdit,
  onDelete,
  onResendInvite,
  onUpdatePassword,
  resendingUserId,
  currentUserId,
  t,
}: GetUserColumnsOptions): ColumnDef<UserData>[] {
  const headerClass = `text-[11px] font-semibold uppercase tracking-widest ${isDark ? 'text-gray-400' : 'text-gray-400'}`;

  return [
    {
      accessorKey: 'fullname',
      header: () => <span className={headerClass}>{t('common.name')}</span>,
      cell: ({ row }) => {
        const profileImage = row.original.profile_image;
        return (
          <div className="flex items-center gap-3">
            <div className={`shrink-0 h-8 w-8 rounded-full overflow-hidden flex items-center justify-center ${
              isDark ? 'bg-gray-800' : 'bg-gray-100'
            }`}>
              {profileImage ? (
                <img
                  src={profileImage}
                  alt={row.original.fullname}
                  className="h-full w-full object-cover"
                  onError={(e) => {
                    (e.target as HTMLImageElement).style.display = 'none';
                    (e.target as HTMLImageElement).nextElementSibling?.classList.remove('hidden');
                  }}
                />
              ) : null}
              <UserIcon
                size={16}
                strokeWidth={2}
                className={`${profileImage ? 'hidden' : ''} ${isDark ? 'text-gray-500' : 'text-gray-400'}`}
              />
            </div>
            <span className={`text-sm font-semibold ${isDark ? 'text-slate-100' : 'text-gray-900'}`}>
              {row.original.fullname}
            </span>
             
          </div>
        );
      },
    },
    {
      accessorKey: 'username',
      header: () => <span className={headerClass}>{t('team.username')}</span>,
      cell: ({ row }) => (
        <span className={`text-xs font-mono px-2 py-0.5 rounded-md ${
          isDark ? 'bg-gray-800 text-gray-400' : 'bg-gray-100 text-gray-500'
        }`}>
          {row.original.username}
        </span>
      ),
    },
    {
      accessorKey: 'email',
      header: () => <span className={headerClass}>{t('common.email')}</span>,
      cell: ({ row }) => (
        <div className={`flex items-center gap-1.5 text-sm ${isDark ? 'text-gray-300' : 'text-gray-600'}`}>
          <Mail size={13} className="shrink-0 opacity-40" />
          {row.original.email}
        </div>
      ),
    },
    {
      accessorKey: 'user_role',
      header: () => <span className={headerClass}>{t('common.role')}</span>,
      cell: ({ row }) => {
        const role = row.original.user_role;
        const style = ROLE_STYLES[role] ?? FALLBACK_ROLE_STYLE;
        const autoAuth = role === 'OPM' && row.original.opm_auto_auth === true;
        // Auto Auth only approves for an active OPM with a department; otherwise show it greyed.
        const autoAuthIdle = row.original.active !== 1
          ? 'team.autoAuthInactiveTooltip'
          : !row.original.department ? 'team.autoAuthNoDepartmentTooltip' : null;
        return (
          <TooltipProvider delayDuration={200}>
            <div className="flex items-center gap-1.5">
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className={`inline-flex items-center gap-1.5 pl-2 pr-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wide border cursor-default ${isDark ? style.dark : style.light}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
                    {role}
                  </span>
                </TooltipTrigger>
                <TooltipContent>{ROLE_NAMES[role] ?? role}</TooltipContent>
              </Tooltip>
              {autoAuth && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide cursor-default ${autoAuthIdle
                      ? `border border-dashed ${isDark ? 'border-gray-600 text-gray-500' : 'border-gray-300 text-gray-400'}`
                      : 'bg-emerald-500 text-white shadow-sm'}`}>
                      <Zap size={11} strokeWidth={2.5} className={autoAuthIdle ? '' : 'fill-current'} />
                      {t('team.autoAuth')}
                    </span>
                  </TooltipTrigger>
                  <TooltipContent className="max-w-[240px]">{t(autoAuthIdle ?? 'team.autoAuthTooltip')}</TooltipContent>
                </Tooltip>
              )}
            </div>
          </TooltipProvider>
        );
      },
    },
    {
      accessorKey: 'department',
      header: () => <span className={headerClass}>{t('team.department')}</span>,
      cell: ({ row }) => (
        row.original.department
          ? (
            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wide border ${
              isDark
                ? 'bg-teal-950/60 text-teal-300 border-teal-700/50'
                : 'bg-teal-50 text-teal-600 border-teal-200'
            }`}>
              {row.original.department}
            </span>
          )
          : <span className={`text-xs opacity-30 italic`}>—</span>
      ),
    },
    {
      accessorKey: 'active',
      header: () => <span className={headerClass}>{t('common.status')}</span>,
      cell: ({ row }) => {
        const isActive = row.original.active === 1;
        const isPending = row.original.is_pending;
        if (isActive) {
          return (
            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wide border ${isDark ? 'bg-emerald-950/60 text-emerald-300 border-emerald-700/50' : 'bg-emerald-50 text-emerald-600 border-emerald-200'}`}>
              {t('common.active')}
            </span>
          );
        }
        if (isPending) {
          return (
            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wide border ${isDark ? 'bg-amber-950/60 text-amber-300 border-amber-700/50' : 'bg-amber-50 text-amber-600 border-amber-200'}`}>
              {t('team.pending')}
            </span>
          );
        }
        return (
          <span className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wide border ${isDark ? 'bg-rose-950/60 text-rose-300 border-rose-700/50' : 'bg-rose-50 text-rose-600 border-rose-200'}`}>
            {t('common.inactive')}
          </span>
        );
      },
    },
    {
      id: 'permissions',
      header: () => <span className={headerClass}>{t('team.permissions')}</span>,
      cell: ({ row }) => (
        <div className="flex gap-1.5 flex-wrap">
          {row.original.is_manager === 'Y' && (
            <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wide border ${
              isDark
                ? 'bg-violet-950/60 text-violet-300 border-violet-700/50'
                : 'bg-violet-50 text-violet-600 border-violet-200'
            }`}>
              {t('team.manager')}
            </span>
          )}
          {row.original.is_viewer === 'Y' && (
            <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wide border ${
              isDark
                ? 'bg-gray-800 text-gray-400 border-gray-700'
                : 'bg-gray-100 text-gray-500 border-gray-200'
            }`}>
              {t('team.viewer')}
            </span>
          )}
          {row.original.is_manager !== 'Y' && row.original.is_viewer !== 'Y' && (
            <span className={`text-xs opacity-30 italic`}>—</span>
          )}
        </div>
      ),
    },
    {
      id: 'actions',
      header: () => <div className={`${headerClass} flex justify-end`}>{t('common.actions')}</div>,
      cell: ({ row }) => {
        const user = row.original;
        return (
          <TooltipProvider delayDuration={100}>
            <div className="flex items-center justify-end gap-1">
              {user.is_pending && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={() => onResendInvite(user)}
                      disabled={resendingUserId === user.user_id}
                      className={`cursor-pointer p-1.5 rounded-lg transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed ${
                        isDark
                          ? 'bg-amber-500/10 hover:bg-amber-500/25 text-amber-400 hover:text-amber-300 border border-amber-700/40 hover:border-amber-500/60'
                          : 'bg-amber-50 hover:bg-amber-100 text-amber-500 hover:text-amber-600 border border-amber-200 hover:border-amber-300'
                      }`}
                    >
                      {resendingUserId === user.user_id
                        ? <Loader2 size={14} strokeWidth={2} className="animate-spin" />
                        : <RotateCcw size={14} strokeWidth={2} />
                      }
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="text-xs">
                    {resendingUserId === user.user_id ? t('team.sending') : t('team.resendInvite')}
                  </TooltipContent>
                </Tooltip>
              )}

              <FeatureGate feature="team_personnel" require="edit">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={() => onEdit(user)}
                      className={`cursor-pointer p-1.5 rounded-lg transition-all duration-150 ${
                        isDark
                          ? 'bg-indigo-500/10 hover:bg-indigo-500/25 text-indigo-400 hover:text-indigo-300 border border-indigo-700/40 hover:border-indigo-500/60'
                          : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-500 hover:text-indigo-700 border border-indigo-200 hover:border-indigo-300'
                      }`}
                    >
                      <Pencil size={14} strokeWidth={2} />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="text-xs">{t('team.editUser')}</TooltipContent>
                </Tooltip>
              </FeatureGate>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    onClick={() => onUpdatePassword(user)}
                    className={`cursor-pointer p-1.5 rounded-lg transition-all duration-150 ${
                      isDark
                        ? 'bg-violet-500/10 hover:bg-violet-500/25 text-violet-400 hover:text-violet-300 border border-violet-700/40 hover:border-violet-500/60'
                        : 'bg-violet-50 hover:bg-violet-100 text-violet-500 hover:text-violet-700 border border-violet-200 hover:border-violet-300'
                    }`}
                  >
                    <KeyRound size={14} strokeWidth={2} />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top" className="text-xs">{t('team.updatePassword')}</TooltipContent>
              </Tooltip>

              {currentUserId !== user.user_id && (
              <FeatureGate feature="team_personnel" require="delete">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={() => onDelete(user)}
                      className={`cursor-pointer p-1.5 rounded-lg transition-all duration-150 ${
                        isDark
                          ? 'bg-rose-500/10 hover:bg-rose-500/25 text-rose-400 hover:text-rose-300 border border-rose-700/40 hover:border-rose-500/60'
                          : 'bg-rose-50 hover:bg-rose-100 text-rose-500 hover:text-rose-600 border border-rose-200 hover:border-rose-300'
                      }`}
                    >
                      <Trash2 size={14} strokeWidth={2} />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="text-xs">{t('team.deleteUser')}</TooltipContent>
                </Tooltip>
              </FeatureGate>
              )}
            </div>
          </TooltipProvider>
        );
      },
    },
  ];
}
