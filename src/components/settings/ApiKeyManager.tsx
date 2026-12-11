'use client';

import '@/lib/i18n/config';
import { useAuthorization } from '@/components/authorization/AuthorizationProvider';
import { FeatureGate } from '@/components/permissions/FeatureGate';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import axios from 'axios';
import { format } from 'date-fns';
import { Check, Copy, KeyRound, Loader2, Plus, Search, Trash2, XCircle } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useTheme } from '../useTheme';

interface ApiKey {
  api_key_id: number;
  key_name: string;
  key_prefix: string | null;
  key_scope: string;
  fk_client_id: number | null;
  client_name: string | null;
  is_active: boolean;
  last_used_at: string | null;
  expires_at: string | null;
  created_at: string;
}

function CopyButton({ value }: { value: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  function copy() {
    navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }
  return (
    <button onClick={copy} className="cursor-pointer ml-1 text-slate-400 hover:text-violet-500 transition-colors">
      {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  );
}

export default function ApiKeyManager() {
  const { t } = useTranslation();
  const { isDark } = useTheme();
  const { requireAuthorization } = useAuthorization();
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [newKeyName, setNewKeyName] = useState('');
  const [newExpiresAt, setNewExpiresAt] = useState('');
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [clients, setClients] = useState<{ client_id: number; client_name: string }[]>([]);
  const [newClientId, setNewClientId] = useState('');
  const [clientSearch, setClientSearch] = useState('');
  const filteredClients = useMemo(() => {
    const q = clientSearch.trim().toLowerCase();
    return q ? clients.filter((c) => c.client_name?.toLowerCase().includes(q)) : clients;
  }, [clients, clientSearch]);

  useEffect(() => {
    axios.get('/api/client/list')
      .then(({ data }) => setClients(data.data ?? []))
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    try {
      const { data } = await axios.get('/api/settings/api-keys');
      setKeys(data.items);
    } catch {
      toast.error(t('settings.security.apiKeys.toast.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { load(); }, [load]);

  async function handleCreate() {
    if (!newKeyName.trim()) { toast.error(t('settings.security.apiKeys.toast.nameRequired')); return; }
    setCreating(true);
    try {
      const { data } = await axios.post('/api/settings/api-keys', {
        key_name: newKeyName.trim(),
        expires_at: newExpiresAt || undefined,
        client_id: newClientId ? Number(newClientId) : undefined,
      });
      setRevealedKey(data.key_value);
      setShowForm(false);
      setNewKeyName('');
      setNewExpiresAt('');
      setNewClientId('');
      setClientSearch('');
      await load();
      toast.success(t('settings.security.apiKeys.toast.created'));
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? t('settings.security.apiKeys.toast.createFailed'));
    } finally {
      setCreating(false);
    }
  }

  async function handleRevoke(id: number) {
    try {
      await axios.patch(`/api/settings/api-keys/${id}`);
      setKeys((prev) => prev.map((k) => k.api_key_id === id ? { ...k, is_active: false } : k));
      toast.success(t('settings.security.apiKeys.toast.revoked'));
    } catch {
      toast.error(t('settings.security.apiKeys.toast.revokeFailed'));
    }
  }

  async function handleDelete(id: number) {
    const key = keys.find((k) => k.api_key_id === id);
    try {
      await requireAuthorization({
        actionType: 'delete',
        entityType: 'api_key',
        entityId: String(id),
        label: `Delete API Key: ${key?.key_name ?? `#${id}`}`,
      });
    } catch {
      return;
    }

    try {
      await axios.delete(`/api/settings/api-keys/${id}`);
      setKeys((prev) => prev.filter((k) => k.api_key_id !== id));
      toast.success(t('settings.security.apiKeys.toast.deleted'));
    } catch {
      toast.error(t('settings.security.apiKeys.toast.deleteFailed'));
    } finally {
      // Re-sync only the key list with the server (no page reload)
      await load();
    }
  }

  const card = isDark ? 'bg-[#0f1320] border-white/[0.08]' : 'bg-white border-gray-200';
  const inputCls = isDark
    ? 'bg-white/[0.06] border-white/[0.08] text-slate-200 placeholder:text-slate-400'
    : 'bg-gray-50 border-gray-200 text-gray-900';
  const labelCls = `text-xs font-medium ${isDark ? 'text-slate-400' : 'text-gray-500'}`;

  const tableHeaders = [
    t('settings.security.apiKeys.tableHeaders.name'),
    t('settings.security.apiKeys.tableHeaders.client'),
    t('settings.security.apiKeys.tableHeaders.keyPrefix'),
    t('settings.security.apiKeys.tableHeaders.scope'),
    t('settings.security.apiKeys.tableHeaders.status'),
    t('settings.security.apiKeys.tableHeaders.lastUsed'),
    t('settings.security.apiKeys.tableHeaders.expires'),
    t('settings.security.apiKeys.tableHeaders.actions'),
  ];

  return (
    <div className="space-y-6">

      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <KeyRound className={`h-5 w-5 ${isDark ? 'text-violet-400' : 'text-violet-600'}`} />
          <div>
            <h2 className={`text-sm font-semibold ${isDark ? 'text-slate-100' : 'text-gray-900'}`}>
              {t('settings.security.apiKeys.title')}
            </h2>
            <p className={`text-xs ${isDark ? 'text-slate-500' : 'text-gray-400'}`}>
              {t('settings.security.apiKeys.headerSubtitle')}
            </p>
          </div>
        </div>
        <FeatureGate feature="settings_security_api_keys" require="edit">
          <Button
            size="sm"
            onClick={() => setShowForm((v) => !v)}
            className="h-8 gap-1.5 text-xs bg-violet-600 hover:bg-violet-500 text-white"
          >
            <Plus className="h-3.5 w-3.5" /> {t('settings.security.apiKeys.newKey')}
          </Button>
        </FeatureGate>
      </div>

      {revealedKey && (
        <div className={`rounded-xl border p-4 ${isDark ? 'bg-emerald-950/40 border-emerald-700/40' : 'bg-emerald-50 border-emerald-200'}`}>
          <p className={`text-xs font-semibold mb-2 ${isDark ? 'text-emerald-400' : 'text-emerald-700'}`}>
            {t('settings.security.apiKeys.revealedKeyNote')}
          </p>
          <div className="flex items-center gap-2">
            <code className={`flex-1 rounded px-3 py-2 text-xs font-mono break-all ${isDark ? 'bg-[#0a0e1a] text-emerald-300' : 'bg-white text-emerald-800 border border-emerald-200'}`}>
              {revealedKey}
            </code>
            <CopyButton value={revealedKey} />
            <button
              onClick={() => setRevealedKey(null)}
              className={`text-xs ${isDark ? 'text-slate-500 hover:text-slate-300' : 'text-gray-400 hover:text-gray-600'}`}
            >
              <XCircle className="h-4 w-4" />
            </button>
          </div>
          <p className={`text-[11px] mt-2 ${isDark ? 'text-slate-500' : 'text-gray-400'}`}>
            {t('settings.security.apiKeys.revealedKeyUsage')}
          </p>
        </div>
      )}

      {/* Create form */}
      {showForm && (
        <div className={`rounded-xl border p-4 space-y-3 ${card}`}>
          <p className={`text-xs font-semibold ${isDark ? 'text-slate-100' : 'text-gray-800'}`}>{t('settings.security.apiKeys.newApiKey')}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className={labelCls}>{t('settings.security.apiKeys.keyName')} <span className="text-red-500">*</span></Label>
              <Input
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                placeholder={t('settings.security.apiKeys.keyNamePlaceholder')}
                className={`text-sm ${inputCls}`}
              />
            </div>
            <div className="space-y-1.5">
              <Label className={labelCls}>{t('settings.security.apiKeys.expiresAt')}</Label>
              <Input
                type="date"
                value={newExpiresAt}
                onChange={(e) => setNewExpiresAt(e.target.value)}
                className={`text-sm ${inputCls}`}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className={labelCls}>{t('settings.security.apiKeys.client')}</Label>
            <div className={`rounded-lg border overflow-hidden ${isDark ? 'border-white/[0.08]' : 'border-gray-200'}`}>
              <div className={`relative border-b ${isDark ? 'border-white/[0.08]' : 'border-gray-200'}`}>
                <Search className={`absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 ${isDark ? 'text-slate-500' : 'text-gray-400'}`} />
                <input
                  value={clientSearch}
                  onChange={(e) => setClientSearch(e.target.value)}
                  placeholder={t('settings.security.apiKeys.searchClients')}
                  className={`h-9 w-full bg-transparent pl-8 pr-3 text-sm outline-none ${isDark ? 'text-slate-200 placeholder:text-slate-400' : 'text-gray-900 placeholder:text-gray-400'}`}
                />
              </div>
              <div className={`max-h-[17rem] overflow-y-auto divide-y ${isDark ? 'divide-white/[0.08]' : 'divide-gray-100'}`}>
                {[{ client_id: '', client_name: t('settings.security.apiKeys.noClient') }, ...filteredClients].map((c) => {
                  const value = String(c.client_id);
                  const selected = newClientId === value;
                  return (
                    <button
                      type="button"
                      key={value || 'none'}
                      onClick={() => setNewClientId(value)}
                      className={`flex h-[34px] w-full cursor-pointer items-center justify-between gap-2 px-3 text-left text-sm transition-colors ${
                        selected
                          ? (isDark ? 'bg-violet-500/20 text-violet-300' : 'bg-violet-50 text-violet-700')
                          : (isDark ? 'text-slate-300 hover:bg-white/[0.06]' : 'text-gray-700 hover:bg-gray-50')
                      }`}
                    >
                      <span className="truncate">{c.client_name}</span>
                      {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                    </button>
                  );
                })}
                {filteredClients.length === 0 && clientSearch.trim() && (
                  <p className={`px-3 py-3 text-center text-xs ${isDark ? 'text-slate-500' : 'text-gray-400'}`}>
                    {t('settings.security.apiKeys.noClientsFound')}
                  </p>
                )}
              </div>
            </div>
          </div>
          <div className="flex gap-2 pt-1">
            <FeatureGate feature="settings_security_api_keys" require="edit">
              <Button size="sm" onClick={handleCreate} disabled={creating} className="bg-violet-600 hover:bg-violet-500 text-white text-xs h-8">
                {creating
                  ? <><Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />{t('settings.security.apiKeys.creating')}</>
                  : t('settings.security.apiKeys.createKey')}
              </Button>
            </FeatureGate>
            <Button size="sm" variant="outline" onClick={() => setShowForm(false)}
              className={`text-xs h-8 ${isDark ? 'border-white/[0.08] text-slate-300 hover:bg-white/[0.06]' : ''}`}>
              {t('settings.security.apiKeys.cancel')}
            </Button>
          </div>
        </div>
      )}

      {/* Keys list */}
      <div className={`rounded-xl border overflow-hidden ${card}`}>
        {loading ? (
          <table className="w-full text-xs">
            <tbody>
              {Array.from({ length: 4 }).map((_, i) => (
                <tr key={i} className="border-b border-white/[0.08] last:border-0">
                  {Array.from({ length: 8 }).map((_, j) => (
                    <td key={j} className="px-4 py-3">
                      <Skeleton className="h-4 w-full rounded" />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : keys.length === 0 ? (
          <div className={`py-12 text-center text-sm ${isDark ? 'text-slate-500' : 'text-gray-400'}`}>
            {t('settings.security.apiKeys.noKeys')}
          </div>
        ) : (
          <table className="w-full text-xs">
            <thead className={isDark ? 'bg-white/[0.06]' : 'bg-gray-50'}>
              <tr>
                {tableHeaders.map((h) => (
                  <th key={h} className={`px-4 py-2.5 text-left font-semibold uppercase tracking-wider ${isDark ? 'text-slate-500' : 'text-gray-400'}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.08]">
              {keys.map((k) => (
                <tr key={k.api_key_id} className={isDark ? 'hover:bg-white/[0.06]' : 'hover:bg-gray-50/80'}>
                  <td className={`px-4 py-3 font-medium ${isDark ? 'text-slate-200' : 'text-gray-800'}`}>{k.key_name}</td>
                  <td className={`px-4 py-3 ${isDark ? 'text-slate-400' : 'text-gray-500'}`}>
                    {k.client_name ?? (k.fk_client_id ? `#${k.fk_client_id}` : '—')}
                  </td>
                  <td className={`px-4 py-3 font-mono text-[11px] ${isDark ? 'text-slate-400' : 'text-gray-500'}`}>
                    {k.key_prefix ? <>{k.key_prefix}…</> : '—'}
                  </td>
                  <td className={`px-4 py-3 font-mono ${isDark ? 'text-slate-400' : 'text-gray-500'}`}>{k.key_scope}</td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold
                      ${k.is_active
                        ? isDark ? 'bg-emerald-900/40 text-emerald-400' : 'bg-emerald-50 text-emerald-700'
                        : isDark ? 'bg-red-900/40 text-red-400' : 'bg-red-50 text-red-600'}`}>
                      {k.is_active ? t('settings.security.apiKeys.active') : t('settings.security.apiKeys.revoked')}
                    </span>
                  </td>
                  <td className={`px-4 py-3 ${isDark ? 'text-slate-400' : 'text-gray-500'}`}>
                    {k.last_used_at ? format(new Date(k.last_used_at), 'dd MMM yyyy HH:mm') : '—'}
                  </td>
                  <td className={`px-4 py-3 ${isDark ? 'text-slate-400' : 'text-gray-500'}`}>
                    {k.expires_at ? format(new Date(k.expires_at), 'dd MMM yyyy') : '—'}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1">
                      {k.is_active && (
                        <FeatureGate feature="settings_security_api_keys" require="edit">
                          <button
                            onClick={() => handleRevoke(k.api_key_id)}
                            title={t('settings.security.apiKeys.revokeKey')}
                            className="cursor-pointer p-1 rounded text-slate-400 hover:text-orange-500 transition-colors"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                          </button>
                        </FeatureGate>
                      )}
                      <FeatureGate feature="settings_security_api_keys" require="delete">
                        <button
                          onClick={() => handleDelete(k.api_key_id)}
                          title={t('settings.security.apiKeys.deleteKey')}
                          className="cursor-pointer p-1 rounded text-slate-400 hover:text-red-500 transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </FeatureGate>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Usage note */}
      <div className={`rounded-lg border p-4 text-xs space-y-1.5 ${isDark ? 'bg-[#0f1320] border-white/[0.08] text-slate-400' : 'bg-gray-50 border-gray-200 text-gray-500'}`}>
        <p className={`font-semibold ${isDark ? 'text-slate-300' : 'text-gray-700'}`}>{t('settings.security.apiKeys.howToUse')}</p>
        <p>{t('settings.security.apiKeys.howToUseSend')}</p>
        <code className={`block rounded px-2 py-1 font-mono text-[11px] ${isDark ? 'bg-[#0a0e1a] text-violet-300' : 'bg-white border border-gray-200 text-violet-700'}`}>
          POST /api/missions
        </code>
        <p>{t('settings.security.apiKeys.howToUseHeader')}</p>
        <code className={`block rounded px-2 py-1 font-mono text-[11px] ${isDark ? 'bg-[#0a0e1a] text-violet-300' : 'bg-white border border-gray-200 text-violet-700'}`}>
          X-API-KEY: your-key-here
        </code>
      </div>
    </div>
  );
}
