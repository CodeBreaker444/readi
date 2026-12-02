'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import axios from 'axios';
import { CheckCircle2, Eye, EyeOff, Loader2, Network, Save, XCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

interface VpnSettings {
    enabled: boolean;
    has_key: boolean;
    key_last4: string | null;
    updated_at: string | null;
    proxy_url: string;
}

interface VpnTestResult {
    ok: boolean;
    url: string;
    httpStatus?: number;
    message: string;
    proxyError?: string;
    responseBody?: string;
}

interface Props {
    ownerId: string | number;
    isDark: boolean;
    cardClass: string;
}

/**
 * SUPERADMIN: VPN proxy for this company's DCC traffic. When enabled, every DCC call carries
 * X-Proxy-Key, and inbound flight requests without the same key are rejected with 403.
 */
export default function DccVpnSettingsCard({ ownerId, isDark, cardClass }: Props) {
    const [settings, setSettings] = useState<VpnSettings | null>(null);
    const [loading, setLoading] = useState(true);
    const [enabled, setEnabled] = useState(false);
    const [proxyKey, setProxyKey] = useState('');
    const [showKey, setShowKey] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [testing, setTesting] = useState(false);
    const [testResult, setTestResult] = useState<VpnTestResult | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const res = await axios.get(`/api/owner/${ownerId}/dcc-vpn`);
            if (res.data.code === 1) {
                setSettings(res.data.data);
                setEnabled(res.data.data.enabled);
            }
        } catch {
            toast.error('Could not load the VPN settings');
        } finally {
            setLoading(false);
        }
    }, [ownerId]);

    useEffect(() => { load(); }, [load]);

    const keyTrimmed = proxyKey.trim();
    const dirty = !!settings && (enabled !== settings.enabled || keyTrimmed !== '');

    const save = async () => {
        setError('');
        if (enabled && !settings?.has_key && !keyTrimmed) {
            setError('Enter the X-Proxy-Key to enable the VPN');
            return;
        }
        if (keyTrimmed && /\s/.test(keyTrimmed)) {
            setError('The proxy key may not contain spaces');
            return;
        }
        setSaving(true);
        try {
            const res = await axios.put(`/api/owner/${ownerId}/dcc-vpn`, {
                enabled,
                ...(keyTrimmed ? { proxy_key: keyTrimmed } : {}),
            });
            if (res.data.code === 1) {
                setSettings(res.data.data);
                setEnabled(res.data.data.enabled);
                setProxyKey('');
                setShowKey(false);
                setTestResult(null);
                toast.success('VPN settings saved');
            } else {
                setError(res.data.message || 'Failed to save the VPN settings');
            }
        } catch (err: any) {
            setError(err?.response?.data?.message || 'Failed to save the VPN settings');
        } finally {
            setSaving(false);
        }
    };

    const cancel = () => {
        setEnabled(settings?.enabled ?? false);
        setProxyKey('');
        setShowKey(false);
        setError('');
    };

    const test = async () => {
        setTesting(true);
        setTestResult(null);
        try {
            const res = await axios.post(`/api/owner/${ownerId}/dcc-vpn/test`);
            if (res.data.code === 1) setTestResult(res.data.data);
            else toast.error(res.data.message || 'Connection test failed');
        } catch (err: any) {
            toast.error(err?.response?.data?.message || 'Connection test failed');
        } finally {
            setTesting(false);
        }
    };

    const muted = isDark ? 'text-slate-500' : 'text-slate-400';
    const strong = isDark ? 'text-white' : 'text-slate-900';

    return (
        <div className={`${cardClass} p-6 space-y-5`}>
            <div className="flex items-start gap-3">
                <div className={`p-2 rounded-lg ${isDark ? 'bg-violet-500/10' : 'bg-violet-50'}`}>
                    <Network size={16} className="text-violet-500" />
                </div>
                <div>
                    <h2 className={`text-sm font-semibold ${strong}`}>DCC VPN Proxy</h2>
                    <p className={`text-xs mt-0.5 ${muted}`}>
                        Route this company&apos;s DCC traffic through the VPN proxy. When enabled, every DCC call carries the
                        X-Proxy-Key header, and incoming flight requests without the same key are rejected with 403.
                    </p>
                </div>
            </div>
            <Separator />

            {loading ? (
                <div className="space-y-3">
                    <Skeleton className="h-4 w-48" />
                    <Skeleton className="h-9 w-full max-w-xl" />
                </div>
            ) : !settings ? (
                <p className={`text-sm ${muted}`}>VPN settings are not available.</p>
            ) : (
                <div className="space-y-5">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                        <div>
                            <p className={`text-sm font-medium ${strong}`}>VPN</p>
                            <p className={`text-xs mt-0.5 ${muted}`}>
                                {settings.enabled ? 'Enabled' : 'Disabled'}
                                {settings.has_key && settings.key_last4 ? ` · key ••••${settings.key_last4}` : ' · no key saved'}
                            </p>
                        </div>
                        <Switch
                            checked={enabled}
                            onCheckedChange={(v) => { setEnabled(v); setError(''); }}
                            className="data-[state=checked]:bg-green-500"
                            aria-label="Enable VPN"
                        />
                    </div>

                    {enabled && (
                        <div className="max-w-xl space-y-1.5">
                            <Label className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                                X-Proxy-Key {!settings.has_key && <span className="text-red-500">*</span>}
                            </Label>
                            <div className="relative">
                                <Input
                                    type={showKey ? 'text' : 'password'}
                                    value={proxyKey}
                                    autoComplete="off"
                                    spellCheck={false}
                                    onChange={(e) => { setProxyKey(e.target.value); setError(''); }}
                                    placeholder={settings.has_key ? `••••${settings.key_last4 ?? ''} (leave blank to keep the current key)` : 'Paste the X-Proxy-Key value'}
                                    className="h-9 text-sm pr-9 font-mono"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowKey((v) => !v)}
                                    aria-label={showKey ? 'Hide key' : 'Show key'}
                                    className={`absolute right-2.5 top-1/2 -translate-y-1/2 ${isDark ? 'text-slate-400 hover:text-white' : 'text-slate-400 hover:text-slate-700'}`}
                                >
                                    {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
                                </button>
                            </div>
                            <p className={`text-xs ${muted}`}>Stored encrypted. It is never shown again, only its last 4 characters.</p>
                        </div>
                    )}

                    <p className={`text-xs ${muted}`}>
                        Proxy: <span className="font-mono">{settings.proxy_url}</span>. Set the client&apos;s callback / status URLs
                        on the DCC integrations page to the proxy address.
                    </p>

                    {error && <p className="text-xs text-red-500">{error}</p>}

                    <div className="flex flex-wrap gap-2">
                        <Button
                            size="sm"
                            className="h-8 text-xs gap-1.5 bg-violet-600 hover:bg-violet-700 text-white"
                            onClick={save}
                            disabled={saving || !dirty}
                        >
                            {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                            {saving ? 'Saving…' : 'Save VPN Settings'}
                        </Button>
                        {dirty && (
                            <Button size="sm" variant="outline" className="h-8 text-xs" onClick={cancel} disabled={saving}>
                                Cancel
                            </Button>
                        )}
                        <Button
                            size="sm"
                            variant="outline"
                            className="h-8 text-xs gap-1.5"
                            onClick={test}
                            disabled={testing || !settings.has_key || dirty}
                            title={!settings.has_key ? 'Save a key first' : dirty ? 'Save your changes first' : 'GET /v1/status on the proxy with the saved key'}
                        >
                            {testing ? <Loader2 size={13} className="animate-spin" /> : <Network size={13} />}
                            {testing ? 'Testing…' : 'Test Connection'}
                        </Button>
                    </div>

                    {testResult && <VpnTestResultBox result={testResult} isDark={isDark} />}
                </div>
            )}
        </div>
    );
}

export function VpnTestResultBox({ result, isDark }: { result: VpnTestResult; isDark: boolean }) {
    const ok = result.ok;
    return (
        <div
            className={`rounded-lg border p-3 space-y-1 text-xs ${
                ok
                    ? isDark ? 'border-emerald-500/30 bg-emerald-500/5 text-emerald-300' : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : isDark ? 'border-red-500/30 bg-red-500/5 text-red-300' : 'border-red-200 bg-red-50 text-red-800'
            }`}
        >
            <p className="flex items-center gap-1.5 font-semibold">
                {ok ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                {result.message}
                {result.httpStatus != null && <span className="font-normal opacity-80">· HTTP {result.httpStatus}</span>}
            </p>
            {result.proxyError && <p>Error from the VPN proxy (not the client&apos;s server): {result.proxyError}</p>}
            <p className="font-mono break-all opacity-80">GET {result.url}</p>
            {result.responseBody && (
                <pre className="whitespace-pre-wrap break-all opacity-80 max-h-32 overflow-y-auto">{result.responseBody}</pre>
            )}
        </div>
    );
}
