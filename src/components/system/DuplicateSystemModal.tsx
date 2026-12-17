'use client';

import { ClientStatusTag, isClientInactive } from '@/components/client/ClientStatusTag';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useTheme } from '@/components/useTheme';
import { ChevronDown, Loader2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Skeleton } from '../ui/skeleton';

type SystemDraft = {
  tool_code: string;
  tool_desc: string;
  tool_status: string;
  tool_active: string;
  fk_client_id: string;
  tool_latitude: string;
  tool_longitude: string;
  date_activation: string;
  location: string;
  location_pseudo_name: string;
  tool_maintenance_logbook: string;
};

type ComponentDraft = {
  tempId: string;
  sourceId: number;
  fk_tool_id: string;
  component_type: string;
  component_name: string;
  component_code: string;
  component_desc: string;
  fk_tool_model_id: string;
  component_sn: string;
  cc_platform: string;
  gcs_type: string;
  dcc_drone_id: string;
  component_activation_date: string;
  component_purchase_date: string;
  component_vendor: string;
  component_guarantee_day: string;
  component_status: string;
  maintenance_cycle: string;
  maintenance_cycle_hour: string;
  maintenance_cycle_day: string;
  maintenance_cycle_flight: string;
  battery_cycle_ratio: string;
  fk_parent_component_id: string;
  // Values with no editor in this dialog (expiry, insurance, serials, location…) that are copied as-is.
  extra: Record<string, unknown>;
};

interface DuplicateSystemModalProps {
  open: boolean;
  sourceSystemId: number | null;
  clients: any[];
  models: any[];
  onClose: () => void;
  onSuccess: () => void;
}

const appendCopySuffix = (value?: string | null): string => {
  const cleaned = (value ?? '').trim();
  if (!cleaned) return '';
  if (cleaned.toLowerCase().endsWith('-copy')) return cleaned;
  return `${cleaned}-copy`;
};

// Server limit for component_code is 50 chars; keep the "-copy" suffix by trimming the original part instead.
const MAX_CODE_LENGTH = 50;
const fitLength = (base: string, suffix: string, max: number): string =>
  base.length + suffix.length <= max ? base + suffix : base.slice(0, Math.max(0, max - suffix.length)) + suffix;

const withCopyAttempt = (value: string, attempt: number, max = 1000): string => {
  if (!value) return value;
  if (attempt <= 0) return value.length > max ? fitLength(value.replace(/-copy$/i, ''), '-copy', max) : value;
  const base = value.replace(/-copy(?:-\d+)?$/i, '');
  return fitLength(base, `-copy-${attempt + 1}`, max);
};

const toNumberOrNull = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

// API errors come as { message } (service) or { error, errors } (validation) — surface whichever is there.
const extractApiError = (json: any, fallback: string): string => {
  const base = json?.message || json?.error || fallback;
  const fields = json?.errors && typeof json.errors === 'object'
    ? Object.entries(json.errors as Record<string, string[] | undefined>)
        .filter(([, msgs]) => msgs && msgs.length)
        .map(([k, msgs]) => `${k}: ${msgs!.join(', ')}`)
        .join('; ')
    : '';
  return fields ? `${base} (${fields})` : base;
};

export default function DuplicateSystemModal({
  open,
  sourceSystemId,
  clients,
  models,
  onClose,
  onSuccess,
}: DuplicateSystemModalProps) {
  const { t } = useTranslation();
  const { isDark } = useTheme();
  const [loadingDraft, setLoadingDraft] = useState(false);
  const [saving, setSaving] = useState(false);
  const [systemDraft, setSystemDraft] = useState<SystemDraft | null>(null);
  const [componentsDraft, setComponentsDraft] = useState<ComponentDraft[]>([]);
  const [openRows, setOpenRows] = useState<Record<string, boolean>>({});
  const [componentTypes, setComponentTypes] = useState<{ type_id: number; type_value: string; type_label: string }[]>([]);

  useEffect(() => {
    if (!open) return;
    fetch('/api/system/component-types')
      .then((r) => r.json())
      .then((json) => { if (json.code === 1) setComponentTypes(json.data ?? []); })
      .catch(() => setComponentTypes([]));
  }, [open]);

  useEffect(() => {
    if (!open || !sourceSystemId) {
      setSystemDraft(null);
      setComponentsDraft([]);
      setOpenRows({});
      return;
    }

    const loadDraft = async () => {
      setLoadingDraft(true);
      try {
        const [systemRes, componentRes] = await Promise.all([
          fetch('/api/system/list', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ active: 'ALL', status: 'ALL' }),
          }),
          fetch('/api/system/component/list', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tool_id: sourceSystemId }),
          }),
        ]);
        const [systemJson, componentJson] = await Promise.all([systemRes.json(), componentRes.json()]);

        if (systemJson.code !== 1) {
          toast.error(systemJson.message || t('systems.components.duplicateSystem.toasts.loadSourceFailed'));
          return;
        }
        if (componentJson.code !== 1) {
          toast.error(componentJson.message || t('systems.components.duplicateSystem.toasts.loadComponentsFailed'));
          return;
        }

        const sourceSystem = (systemJson.data || []).find((s: any) => s.tool_id === sourceSystemId);
        if (!sourceSystem) {
          toast.error(t('systems.components.duplicateSystem.toasts.sourceNotFound'));
          return;
        }

        setSystemDraft({
          tool_code: appendCopySuffix(sourceSystem.tool_code),
          tool_desc: sourceSystem.tool_desc || '',
          tool_status: sourceSystem.tool_status || 'OPERATIONAL',
          tool_active: sourceSystem.active || 'Y',
          fk_client_id: sourceSystem.fk_client_id ? String(sourceSystem.fk_client_id) : '',
          tool_latitude: sourceSystem.tool_latitude != null ? String(sourceSystem.tool_latitude) : '',
          tool_longitude: sourceSystem.tool_longitude != null ? String(sourceSystem.tool_longitude) : '',
          date_activation: sourceSystem.date_activation || '',
          location: sourceSystem.location || '',
          location_pseudo_name: sourceSystem.location_pseudo_name || '',
          tool_maintenance_logbook: sourceSystem.tool_maintenance_logbook || 'N',
        });

        const drafts = (componentJson.data || []).map((component: any, idx: number) => ({
          tempId: `comp-${component.tool_component_id}-${idx}`,
          sourceId: component.tool_component_id,
          fk_tool_id: '',
          component_type: component.component_type || '',
          component_name: component.component_name || '',
          component_code: appendCopySuffix(component.component_code || ''),
          component_desc: component.component_desc || '',
          fk_tool_model_id: component.fk_tool_model_id ? String(component.fk_tool_model_id) : '',
          component_sn: appendCopySuffix(component.component_sn || ''),
          cc_platform: component.cc_platform || '',
          gcs_type: component.gcs_type || '',
          dcc_drone_id: component.dcc_drone_id || '',
          component_activation_date: component.component_activation_date?.split('T')[0] || '',
          component_purchase_date: component.component_purchase_date?.split('T')[0] || '',
          component_vendor: component.component_vendor || '',
          component_guarantee_day: component.component_guarantee_day ? String(component.component_guarantee_day) : '',
          component_status: component.component_status || 'OPERATIONAL',
          maintenance_cycle: component.maintenance_cycle || '',
          maintenance_cycle_hour: component.maintenance_cycle_hour != null ? String(component.maintenance_cycle_hour) : '',
          maintenance_cycle_day: component.maintenance_cycle_day != null ? String(component.maintenance_cycle_day) : '',
          maintenance_cycle_flight: component.maintenance_cycle_flight != null ? String(component.maintenance_cycle_flight) : '',
          battery_cycle_ratio: component.battery_cycle_ratio != null ? String(component.battery_cycle_ratio) : '',
          fk_parent_component_id: component.fk_parent_component_id ? String(component.fk_parent_component_id) : '_none',
          extra: {
            component_category: component.component_category || null,
            expiration_date: component.expiration_date ? String(component.expiration_date).split('T')[0] : null,
            expiry_type: component.expiry_type || 'EXPIRATION_DATE',
            expiry_permanent: component.expiry_permanent !== false,
            expiration_flights: component.expiration_flights ?? null,
            expiration_flight_hours: component.expiration_flight_hours ?? null,
            drone_registration_code: component.drone_registration_code || null,
            uas_serial_number: component.uas_serial_number || null,
            gcs_serial_number: component.gcs_serial_number || null,
            certifications: component.certifications || null,
            latitude: component.latitude ?? null,
            longitude: component.longitude ?? null,
            locationPseudoName: component.location_pseudo_name || null,
            drone_classes: component.drone_classes || null,
            insurance_name: component.insurance_name || null,
            insurance_company: component.insurance_company || null,
            insurance_expiry_date: component.insurance_expiry_date ? String(component.insurance_expiry_date).split('T')[0] : null,
            alert_recipients: Array.isArray(component.alert_recipients) && component.alert_recipients.length > 0 ? component.alert_recipients : null,
            alert_days_before: component.alert_days_before ?? null,
          },
        }));
        setComponentsDraft(drafts);
        setOpenRows(
          drafts.reduce((acc: Record<string, boolean>, item: ComponentDraft, idx: number) => {
            acc[item.tempId] = idx === 0;
            return acc;
          }, {}),
        );
      } catch {
        toast.error(t('systems.components.duplicateSystem.toasts.prepareDraftError'));
      } finally {
        setLoadingDraft(false);
      }
    };

    loadDraft();
  }, [open, sourceSystemId]);

  const inputCls = isDark ? 'bg-white/[0.06] border-white/[0.08] text-slate-200' : 'bg-gray-50 border-gray-200';

  const parentOptionsBySourceId = useMemo(() => {
    const map: Record<number, { label: string; value: string }[]> = {};
    componentsDraft.forEach((current) => {
      map[current.sourceId] = componentsDraft
        .filter((candidate) => candidate.sourceId !== current.sourceId)
        .map((candidate) => ({
          value: String(candidate.sourceId),
          label: candidate.component_code || candidate.component_name || `#${candidate.sourceId}`,
        }));
    });
    return map;
  }, [componentsDraft]);

  const handleSystemChange = (field: keyof SystemDraft, value: string) => {
    setSystemDraft((prev) => (prev ? { ...prev, [field]: value } : prev));
  };

  const handleComponentChange = (tempId: string, field: keyof ComponentDraft, value: string) => {
    setComponentsDraft((prev) => prev.map((item) => (item.tempId === tempId ? { ...item, [field]: value } : item)));
  };

  const handleExtraChange = (tempId: string, field: string, value: unknown) => {
    setComponentsDraft((prev) =>
      prev.map((item) => (item.tempId === tempId ? { ...item, extra: { ...item.extra, [field]: value } } : item)),
    );
  };

  const createSystemWithRetries = async () => {
    if (!systemDraft) throw new Error('System draft is missing');

    // Operation zones travel with the copy (best effort: a failed read just copies without zones).
    let operationZones: unknown = null;
    if (sourceSystemId) {
      try {
        const zr = await (await fetch(`/api/system/${sourceSystemId}/zones`)).json();
        const z = zr?.operationZones;
        if (zr?.code === 1 && z && (z.zones?.length > 0 || z.perimeter)) operationZones = z;
      } catch { /* ignore */ }
    }

    for (let attempt = 0; attempt < 5; attempt++) {
      const candidateCode = withCopyAttempt(systemDraft.tool_code, attempt);
      const formPayload = new FormData();
      formPayload.append(
        'data',
        JSON.stringify({
          tool_code: candidateCode,
          tool_name: candidateCode,
          tool_description: systemDraft.tool_desc || null,
          tool_active: systemDraft.tool_active,
          tool_status: systemDraft.tool_status,
          fk_client_id: Number(systemDraft.fk_client_id),
          location: systemDraft.location || null,
          latitude: systemDraft.tool_latitude ? Number(systemDraft.tool_latitude) : null,
          longitude: systemDraft.tool_longitude ? Number(systemDraft.tool_longitude) : null,
          locationPseudoName: systemDraft.location_pseudo_name || null,
          activationDate: systemDraft.date_activation || null,
          operationZones,
        }),
      );

      const response = await fetch('/api/system/add', { method: 'POST', body: formPayload });
      const result = await response.json();
      if (result.code === 1) {
        return { newSystemId: result.data?.tool_id as number, finalCode: candidateCode };
      }

      const message = String(result.message || '').toLowerCase();
      if (!message.includes('already exists')) {
        throw new Error(extractApiError(result, 'Failed to create system copy'));
      }
    }

    throw new Error('Unable to create a unique system code for the copy');
  };

  const handleSave = async () => {
    if (!systemDraft) return;
    if (!systemDraft.tool_code.trim()) {
      toast.error(t('systems.components.duplicateSystem.toasts.systemCodeRequired'));
      return;
    }
    if (!systemDraft.fk_client_id) {
      toast.error(t('systems.components.duplicateSystem.toasts.clientRequired'));
      return;
    }

    const invalidType = componentsDraft.find((c) => !componentTypes.some((tp) => tp.type_value === c.component_type));
    if (invalidType) {
      toast.error(`Select a valid component type for ${invalidType.component_code || invalidType.component_name || invalidType.component_type || 'a component'}`);
      return;
    }

    setSaving(true);
    try {
      const { newSystemId } = await createSystemWithRetries();
      const sourceToNewComponentId = new Map<number, number>();
      const pending = [...componentsDraft];

      while (pending.length > 0) {
        const readyIndex = pending.findIndex((component) => {
          if (!component.fk_parent_component_id || component.fk_parent_component_id === '_none') return true;
          return sourceToNewComponentId.has(Number(component.fk_parent_component_id));
        });

        if (readyIndex < 0) {
          throw new Error('Could not resolve parent-child mapping for components');
        }

        const component = pending.splice(readyIndex, 1)[0];
        const mappedParentId =
          component.fk_parent_component_id && component.fk_parent_component_id !== '_none'
            ? sourceToNewComponentId.get(Number(component.fk_parent_component_id)) ?? null
            : null;

        let created = false;
        for (let attempt = 0; attempt < 5; attempt++) {
          const payload = {
            ...component.extra,
            fk_tool_id: newSystemId,
            component_type: component.component_type,
            component_name: component.component_name || null,
            component_code: component.component_code ? withCopyAttempt(component.component_code, attempt, MAX_CODE_LENGTH) : null,
            component_desc: component.component_desc || null,
            fk_tool_model_id: component.fk_tool_model_id ? Number(component.fk_tool_model_id) : null,
            component_sn: component.component_sn ? withCopyAttempt(component.component_sn, attempt) : null,
            cc_platform: component.cc_platform || null,
            gcs_type: component.gcs_type || null,
            dcc_drone_id: component.dcc_drone_id || null,
            component_activation_date: component.component_activation_date || null,
            component_purchase_date: component.component_purchase_date || null,
            component_vendor: component.component_vendor || null,
            component_guarantee_day: component.component_guarantee_day ? Number(component.component_guarantee_day) : null,
            component_status: component.component_status || 'OPERATIONAL',
            maintenance_cycle: component.maintenance_cycle || null,
            maintenance_cycle_hour: component.maintenance_cycle_hour ? Number(component.maintenance_cycle_hour) : null,
            maintenance_cycle_day: component.maintenance_cycle_day ? Number(component.maintenance_cycle_day) : null,
            maintenance_cycle_flight: component.maintenance_cycle_flight ? Number(component.maintenance_cycle_flight) : null,
            battery_cycle_ratio: component.battery_cycle_ratio ? Number(component.battery_cycle_ratio) : null,
            fk_parent_component_id: mappedParentId,
            latitude: toNumberOrNull(component.extra.latitude),
            longitude: toNumberOrNull(component.extra.longitude),
            expiration_flights: toNumberOrNull(component.extra.expiration_flights),
            expiration_flight_hours: toNumberOrNull(component.extra.expiration_flight_hours),
            alert_days_before: toNumberOrNull(component.extra.alert_days_before),
          };

          const res = await fetch('/api/system/component/add', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          const json = await res.json();
          if (json.code === 1) {
            sourceToNewComponentId.set(component.sourceId, json.data?.component_id);
            created = true;
            break;
          }

          const message = String(json.message || '').toLowerCase();
          if (!message.includes('already exists')) {
            throw new Error(`${component.component_code || component.component_type}: ${extractApiError(json, `Failed to create component copy (${component.component_type})`)}`);
          }
        }

        if (!created) {
          throw new Error(`Unable to create unique copy for component ${component.component_code || component.component_type}`);
        }
      }

      toast.success(t('systems.components.duplicateSystem.toasts.duplicateSuccess'));
      onSuccess();
    } catch (error: any) {
      toast.error(error?.message || t('systems.components.duplicateSystem.toasts.duplicateFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className={`w-[95vw] max-w-6xl h-[90vh] flex flex-col overflow-hidden p-0 gap-0 ${isDark ? 'bg-[#0f1320] border-white/[0.08]' : ''}`}>
        <DialogHeader className="px-6 pt-5 pb-4 shrink-0 border-b border-slate-200 dark:border-white/[0.08]">
          <DialogTitle className={isDark ? 'text-slate-100' : ''}>{t('systems.components.duplicateSystem.title')}</DialogTitle>
        </DialogHeader>

        {loadingDraft || !systemDraft ? (
          <div className="flex flex-col flex-1 overflow-hidden px-6">
            <div className="flex gap-2 mt-4 mb-6">
              <Skeleton className="h-9 w-32" />
              <Skeleton className="h-9 w-32" />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {[...Array(8)].map((_, i) => (
                <div key={i} className="space-y-2">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-10 w-full" />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <Tabs defaultValue="system" className="flex flex-col flex-1 overflow-hidden">
            <TabsList className="shrink-0 mx-6 mt-4 mb-0 w-fit">
              <TabsTrigger value="system">{t('systems.components.duplicateSystem.tabs.systemDetails')}</TabsTrigger>
              <TabsTrigger value="components">{t('systems.components.duplicateSystem.tabs.components', { count: componentsDraft.length })}</TabsTrigger>
            </TabsList>

            <TabsContent value="system" className="flex-1 overflow-y-auto px-6 py-4 mt-0 data-[state=inactive]:hidden">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <Label className="pb-2">{t('systems.components.duplicateSystem.systemFields.code')}</Label>
                  <Input className={inputCls} value={systemDraft.tool_code} onChange={(e) => handleSystemChange('tool_code', e.target.value)} />
                </div>
                <div>
                  <Label className="pb-2">{t('systems.components.duplicateSystem.systemFields.description')}</Label>
                  <Input className={inputCls} value={systemDraft.tool_desc} onChange={(e) => handleSystemChange('tool_desc', e.target.value)} />
                </div>
                <div>
                  <Label className="pb-2">{t('systems.components.duplicateSystem.systemFields.latitude')}</Label>
                  <Input className={inputCls} value={systemDraft.tool_latitude} onChange={(e) => handleSystemChange('tool_latitude', e.target.value)} />
                </div>
                <div>
                  <Label className="pb-2">{t('systems.components.duplicateSystem.systemFields.longitude')}</Label>
                  <Input className={inputCls} value={systemDraft.tool_longitude} onChange={(e) => handleSystemChange('tool_longitude', e.target.value)} />
                </div>
                <div>
                  <Label className="pb-2">{t('systems.components.duplicateSystem.systemFields.status')}</Label>
                  <Select value={systemDraft.tool_status} onValueChange={(v) => handleSystemChange('tool_status', v)}>
                    <SelectTrigger className={inputCls}><SelectValue /></SelectTrigger>
                    <SelectContent className={isDark ? "bg-[#0f1320] border-white/[0.08] text-slate-200" : ""}>
                      <SelectItem value="OPERATIONAL">{t('systems.components.common.statusOptions.operational')}</SelectItem>
                      <SelectItem value="NOT_OPERATIONAL">{t('systems.components.common.statusOptions.notOperational')}</SelectItem>
                      <SelectItem value="MAINTENANCE">{t('systems.components.common.statusOptions.maintenance')}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="pb-2">{t('systems.components.duplicateSystem.systemFields.activationDate')}</Label>
                  <Input type="date" className={inputCls} value={systemDraft.date_activation} onChange={(e) => handleSystemChange('date_activation', e.target.value)} />
                </div>
                <div>
                  <Label className="pb-2">{t('systems.components.duplicateSystem.systemFields.client')}</Label>
                  <Select value={systemDraft.fk_client_id} onValueChange={(v) => handleSystemChange('fk_client_id', v)}>
                    <SelectTrigger className={inputCls}>
                      <SelectValue placeholder={t('systems.components.duplicateSystem.placeholders.selectClient')} />
                    </SelectTrigger>
                    <SelectContent className={isDark ? "bg-[#0f1320] border-white/[0.08] text-slate-200" : ""}>
                      {clients.map((client: any) => (
                        <SelectItem key={client.client_id} value={String(client.client_id)} disabled={isClientInactive(client.client_active)}>
                          {client.client_name}<ClientStatusTag clientActive={client.client_active} notActivated={client.is_pending} />
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="pb-2">{t('systems.components.duplicateSystem.systemFields.location')}</Label>
                  <Input className={inputCls} value={systemDraft.location} onChange={(e) => handleSystemChange('location', e.target.value)} />
                </div>
                <div>
                  <Label className="pb-2">{t('systems.components.common.pseudoName')}</Label>
                  <Input className={inputCls} value={systemDraft.location_pseudo_name} onChange={(e) => handleSystemChange('location_pseudo_name', e.target.value)} placeholder={t('systems.components.common.pseudoNamePlaceholder')} />
                </div>
              </div>
            </TabsContent>

            <TabsContent value="components" className="flex-1 overflow-y-auto px-6 py-4 mt-0 space-y-3 data-[state=inactive]:hidden">
              {componentsDraft.length === 0 ? (
                <p className="text-sm text-slate-400">{t('systems.components.duplicateSystem.noComponents')}</p>
              ) : (
                componentsDraft.map((component, index) => (
                  <Collapsible
                    key={component.tempId}
                    open={!!openRows[component.tempId]}
                    onOpenChange={(isOpen) => setOpenRows((prev) => ({ ...prev, [component.tempId]: isOpen }))}
                    className={`border rounded-lg ${isDark ? 'border-white/[0.08] bg-[#0a0e1a]/30' : 'border-slate-200 bg-slate-50/40'}`}
                  >
                    <CollapsibleTrigger className="w-full p-3 flex items-center justify-between text-left">
                      <div>
                        <p className={`text-sm font-semibold ${isDark ? 'text-slate-100' : 'text-slate-800'}`}>
                          {component.component_code || component.component_name || t('systems.components.duplicateSystem.componentIndex', { index: index + 1 })}
                        </p>
                        <p className="text-xs text-slate-400">{component.component_type || t('systems.components.duplicateSystem.noType')}</p>
                      </div>
                      <ChevronDown className={`h-4 w-4 transition-transform ${openRows[component.tempId] ? 'rotate-180' : ''}`} />
                    </CollapsibleTrigger>
                    <CollapsibleContent className="p-3 pt-0">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                          <Label className="pb-2">{t('systems.components.duplicateSystem.componentFields.type')}</Label>
                          <Select
                            value={componentTypes.some((tp) => tp.type_value === component.component_type) ? component.component_type : ''}
                            onValueChange={(v) => handleComponentChange(component.tempId, 'component_type', v)}
                          >
                            <SelectTrigger className={inputCls}><SelectValue placeholder={t('systems.components.addComponent.placeholders.selectType')} /></SelectTrigger>
                            <SelectContent className={isDark ? "bg-[#0f1320] border-white/[0.08] text-slate-200" : ""}>
                              {componentTypes.map((tp) => (
                                <SelectItem key={tp.type_id} value={tp.type_value}>{tp.type_label}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div>
                          <Label className="pb-2">{t('systems.components.duplicateSystem.componentFields.code')}</Label>
                          <Input className={inputCls} value={component.component_code} onChange={(e) => handleComponentChange(component.tempId, 'component_code', e.target.value)} />
                        </div>
                        <div>
                          <Label className="pb-2">{t('systems.components.duplicateSystem.componentFields.name')}</Label>
                          <Input className={inputCls} value={component.component_name} onChange={(e) => handleComponentChange(component.tempId, 'component_name', e.target.value)} />
                        </div>
                        <div>
                          <Label className="pb-2">{t('systems.components.duplicateSystem.componentFields.serialNumber')}</Label>
                          <Input className={inputCls} value={component.component_sn} onChange={(e) => handleComponentChange(component.tempId, 'component_sn', e.target.value)} />
                        </div>
                        <div>
                          <Label className="pb-2">{t('systems.components.duplicateSystem.componentFields.description')}</Label>
                          <Input className={inputCls} value={component.component_desc} onChange={(e) => handleComponentChange(component.tempId, 'component_desc', e.target.value)} />
                        </div>
                        <div>
                          <Label className="pb-2">{t('systems.components.duplicateSystem.componentFields.model')}</Label>
                          <Select
                            value={component.fk_tool_model_id || '_none'}
                            onValueChange={(v) => handleComponentChange(component.tempId, 'fk_tool_model_id', v === '_none' ? '' : v)}
                          >
                            <SelectTrigger className={inputCls}><SelectValue /></SelectTrigger>
                            <SelectContent className={isDark ? "bg-[#0f1320] border-white/[0.08] text-slate-200" : ""}>
                              <SelectItem value="_none">{t('systems.components.duplicateSystem.placeholders.noModel')}</SelectItem>
                              {models.map((m: any) => (
                                <SelectItem key={m.tool_model_id} value={m.tool_model_id.toString()}>
                                  {m.factory_serie || m.factory_model || `#${m.tool_model_id}`}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div>
                          <Label className="pb-2">{t('systems.components.duplicateSystem.componentFields.status')}</Label>
                          <Select value={component.component_status} onValueChange={(v) => handleComponentChange(component.tempId, 'component_status', v)}>
                            <SelectTrigger className={inputCls}><SelectValue /></SelectTrigger>
                            <SelectContent className={isDark ? "bg-[#0f1320] border-white/[0.08] text-slate-200" : ""}>
                              <SelectItem value="OPERATIONAL">{t('systems.components.common.statusOptions.operational')}</SelectItem>
                              <SelectItem value="NOT_OPERATIONAL">{t('systems.components.common.statusOptions.notOperational')}</SelectItem>
                              <SelectItem value="MAINTENANCE">{t('systems.components.common.statusOptions.maintenance')}</SelectItem>
                              <SelectItem value="DECOMMISSIONED">{t('systems.components.common.statusOptions.decommissioned')}</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div>
                          <Label className="pb-2">{t('systems.components.duplicateSystem.componentFields.parentComponent')}</Label>
                          <Select value={component.fk_parent_component_id || '_none'} onValueChange={(v) => handleComponentChange(component.tempId, 'fk_parent_component_id', v)}>
                            <SelectTrigger className={inputCls}><SelectValue /></SelectTrigger>
                            <SelectContent className={isDark ? "bg-[#0f1320] border-white/[0.08] text-slate-200" : ""}>
                              <SelectItem value="_none">{t('systems.components.duplicateSystem.placeholders.noneTopLevel')}</SelectItem>
                              {(parentOptionsBySourceId[component.sourceId] || []).map((opt) => (
                                <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div>
                          <Label className="pb-2">{t('systems.components.duplicateSystem.componentFields.activationDate')}</Label>
                          <Input type="date" className={inputCls} value={component.component_activation_date} onChange={(e) => handleComponentChange(component.tempId, 'component_activation_date', e.target.value)} />
                        </div>
                        <div>
                          <Label className="pb-2">{t('systems.components.duplicateSystem.componentFields.purchaseDate')}</Label>
                          <Input type="date" className={inputCls} value={component.component_purchase_date} onChange={(e) => handleComponentChange(component.tempId, 'component_purchase_date', e.target.value)} />
                        </div>
                        <div>
                          <Label className="pb-2">{t('systems.components.duplicateSystem.componentFields.vendor')}</Label>
                          <Input className={inputCls} value={component.component_vendor} onChange={(e) => handleComponentChange(component.tempId, 'component_vendor', e.target.value)} />
                        </div>
                        <div>
                          <Label className="pb-2">{t('systems.components.duplicateSystem.componentFields.guarantee')}</Label>
                          <Input type="number" className={inputCls} value={component.component_guarantee_day} onChange={(e) => handleComponentChange(component.tempId, 'component_guarantee_day', e.target.value)} />
                        </div>
                        <div>
                          <Label className="pb-2">{t('systems.components.duplicateSystem.componentFields.maintenanceCycle')}</Label>
                          <Input className={inputCls} value={component.maintenance_cycle} onChange={(e) => handleComponentChange(component.tempId, 'maintenance_cycle', e.target.value)} />
                        </div>
                        <div>
                          <Label className="pb-2">{t('systems.components.duplicateSystem.componentFields.cycleHours')}</Label>
                          <Input type="number" className={inputCls} value={component.maintenance_cycle_hour} onChange={(e) => handleComponentChange(component.tempId, 'maintenance_cycle_hour', e.target.value)} />
                        </div>
                        <div>
                          <Label className="pb-2">{t('systems.components.duplicateSystem.componentFields.cycleDays')}</Label>
                          <Input type="number" className={inputCls} value={component.maintenance_cycle_day} onChange={(e) => handleComponentChange(component.tempId, 'maintenance_cycle_day', e.target.value)} />
                        </div>
                        <div>
                          <Label className="pb-2">{t('systems.components.duplicateSystem.componentFields.cycleFlights')}</Label>
                          <Input type="number" className={inputCls} value={component.maintenance_cycle_flight} onChange={(e) => handleComponentChange(component.tempId, 'maintenance_cycle_flight', e.target.value)} />
                        </div>
                        <div>
                          <Label className="pb-2">{t('systems.components.duplicateSystem.componentFields.batteryRatio')}</Label>
                          <Input type="number" step="0.01" className={inputCls} value={component.battery_cycle_ratio} onChange={(e) => handleComponentChange(component.tempId, 'battery_cycle_ratio', e.target.value)} />
                        </div>
                        <div>
                          <Label className="pb-2">{t('systems.components.duplicateSystem.componentFields.c2Platform')}</Label>
                          <Input className={inputCls} value={component.cc_platform} onChange={(e) => handleComponentChange(component.tempId, 'cc_platform', e.target.value)} />
                        </div>
                        <div>
                          <Label className="pb-2">{t('systems.components.duplicateSystem.componentFields.gcs')}</Label>
                          <Input className={inputCls} value={component.gcs_type} onChange={(e) => handleComponentChange(component.tempId, 'gcs_type', e.target.value)} />
                        </div>
                        <div className="md:col-span-2">
                          <Label className="pb-2">{t('systems.components.duplicateSystem.componentFields.dccDroneId')}</Label>
                          <Input className={inputCls} value={component.dcc_drone_id} onChange={(e) => handleComponentChange(component.tempId, 'dcc_drone_id', e.target.value)} />
                        </div>
                        {(() => {
                          const ex = component.extra;
                          const expiryType = (ex.expiry_type as string) || 'EXPIRATION_DATE';
                          const showDate = expiryType === 'EXPIRATION_DATE' || expiryType === 'MIXED';
                          const showFlights = expiryType === 'FLIGHTS' || expiryType === 'MIXED';
                          const showHours = expiryType === 'FLIGHT_HOURS' || expiryType === 'MIXED';
                          return (
                            <>
                              <div>
                                <Label className="pb-2">{t('systems.components.common.expiryType.label')}</Label>
                                <Select value={expiryType} onValueChange={(v) => handleExtraChange(component.tempId, 'expiry_type', v)}>
                                  <SelectTrigger className={inputCls}><SelectValue /></SelectTrigger>
                                  <SelectContent className={isDark ? "bg-[#0f1320] border-white/[0.08] text-slate-200" : ""}>
                                    <SelectItem value="EXPIRATION_DATE">{t('systems.components.common.expiryType.expirationDate')}</SelectItem>
                                    <SelectItem value="FLIGHTS">{t('systems.components.common.expiryType.flights')}</SelectItem>
                                    <SelectItem value="FLIGHT_HOURS">{t('systems.components.common.expiryType.flightHours')}</SelectItem>
                                    <SelectItem value="MIXED">{t('systems.components.common.expiryType.mixed')}</SelectItem>
                                  </SelectContent>
                                </Select>
                              </div>
                              {showDate && (
                                <div>
                                  <Label className="pb-2">{t('systems.components.addComponent.fields.expirationDate')}</Label>
                                  <Input type="date" min="1900-01-01" max="2200-12-31" className={inputCls} value={(ex.expiration_date as string) || ''} onChange={(e) => handleExtraChange(component.tempId, 'expiration_date', e.target.value || null)} />
                                </div>
                              )}
                              {showFlights && (
                                <div>
                                  <Label className="pb-2">{t('systems.components.common.expiryType.expirationFlights')}</Label>
                                  <Input type="number" min="1" step="1" className={inputCls} value={ex.expiration_flights != null ? String(ex.expiration_flights) : ''} onChange={(e) => handleExtraChange(component.tempId, 'expiration_flights', e.target.value ? Number(e.target.value) : null)} />
                                </div>
                              )}
                              {showHours && (
                                <div>
                                  <Label className="pb-2">{t('systems.components.common.expiryType.expirationFlightHours')}</Label>
                                  <Input type="number" min="0" max="9999" step="0.1" className={inputCls} value={ex.expiration_flight_hours != null ? String(ex.expiration_flight_hours) : ''} onChange={(e) => handleExtraChange(component.tempId, 'expiration_flight_hours', e.target.value ? parseFloat(e.target.value) : null)} />
                                </div>
                              )}
                              <div className="md:col-span-2 flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  id={`perm-${component.tempId}`}
                                  checked={ex.expiry_permanent !== false}
                                  onChange={(e) => handleExtraChange(component.tempId, 'expiry_permanent', e.target.checked)}
                                />
                                <Label htmlFor={`perm-${component.tempId}`}>{t('systems.components.common.expiryType.permanentLabel')}</Label>
                              </div>
                            </>
                          );
                        })()}
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                ))
              )}
            </TabsContent>
          </Tabs>
        )}

        <div className="shrink-0 flex justify-end gap-2 px-6 py-4 border-t border-slate-200 dark:border-white/[0.08]">
          <Button type="button" variant="outline" onClick={onClose}>{t('systems.components.duplicateSystem.buttons.cancel')}</Button>
          <Button type="button" disabled={saving || loadingDraft || !systemDraft} onClick={handleSave} className="bg-violet-600 hover:bg-violet-700 text-white">
            {saving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
            {saving ? t('systems.components.duplicateSystem.buttons.savingCopy') : t('systems.components.duplicateSystem.buttons.saveDuplicate')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
