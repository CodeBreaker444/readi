'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import axios from 'axios';
import { Eye, EyeOff, Loader2, Network, Save } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

interface VpnSettings {
    enabled: boolean;
    has_key: boolean;
    key_last4: string | null;
    updated_at: string | null;
    /** Proxy addresses taken from the clients' DCC config (callback / status URLs). */
    proxy_urls: string[];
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

    const muted = isDark ? 'text-slate-500' : 'text-slate-400';
    const strong = isDark ? 'text-slate-100' : 'text-slate-900';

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
                                    className="h-9 text-sm pr-9 font-mono dark:bg-white/[0.06] dark:border-white/[0.08] dark:text-slate-200"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowKey((v) => !v)}
                                    aria-label={showKey ? 'Hide key' : 'Show key'}
                                    className={`absolute right-2.5 top-1/2 -translate-y-1/2 ${isDark ? 'text-slate-400 hover:text-slate-100' : 'text-slate-400 hover:text-slate-700'}`}
                                >
                                    {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
                                </button>
                            </div>
                            <p className={`text-xs ${muted}`}>Stored encrypted. It is never shown again, only its last 4 characters.</p>
                        </div>
                    )}

                    <div className={`text-xs space-y-1 ${muted}`}>
                        {settings.proxy_urls.length > 0 ? (
                            <p>
                                Proxy (from the clients&apos; DCC config):{' '}
                                {settings.proxy_urls.map((u, i) => (
                                    <span key={u}>{i > 0 && ', '}<span className="font-mono">{u}</span></span>
                                ))}
                            </p>
                        ) : (
                            <p>No client has a DCC callback / status URL yet.</p>
                        )}
                        <p>
                            The proxy address is the client&apos;s callback / status URL, set by the company admin in
                            Settings → Integrations.
                        </p>
                    </div>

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
                    </div>
                </div>
            )}
        </div>
    );
}
