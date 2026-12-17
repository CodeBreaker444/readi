'use client';

import { ModelSelectPager, usePagedModels } from "./ModelSelectPager";
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import type { DFlightDroneRow } from '@/types/dflight';
import axios from 'axios';
import { BadgeCheck, ChevronDown, ChevronRight, Loader2, Pencil, Search, Shield, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { InsuranceAlertRecipients } from './InsuranceAlertRecipients';
import LocationPicker from './LocationPicker';
import { useTheme } from "@/components/useTheme";
import { ManageComponentTypesModal } from './ManageComponentTypesModal';
import { DroneClassRow, ManageDroneClassesModal } from './ManageDroneClassesModal';

interface AddComponentModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  tools: any[];
  models: any[];
  dFlightEnabled?: boolean;
}

const INITIAL_FORM = {
  fk_tool_id: '',
  component_type: '',
  component_name: '',
  component_code: '',
  component_desc: '',
  fk_tool_model_id: '',
  component_sn: '',
  cc_platform: '',
  gcs_type: '',
  dcc_drone_id: '',
  drone_registration_code: '',
  uas_serial_number: '',
  gcs_serial_number: '',
  component_activation_date: '',
  component_purchase_date: '',
  expiration_date: '',
  expiry_type: 'EXPIRATION_DATE',
  expiry_permanent: true,
  expiration_flights: '',
  expiration_flight_hours: '',
  component_vendor: '',
  component_guarantee_day: '',
  component_status: 'OPERATIONAL',
  fk_client_id: '',
  battery_cycle_ratio: '',
  fk_parent_component_id: '',
  latitude: '',
  longitude: '',
  locationPseudoName: '',
  drone_classes: [] as string[],
  initial_usage_hours: '',
  initial_maintenance_hours: '',
  initial_maintenance_flights: '',
  insurance_name: '',
  insurance_company: '',
  insurance_expiry_date: '',
  alert_recipients: [] as string[],
  alert_days_before: '30',
  sts_declarations: '',
};
export interface ComponentType {
  type_id: number;
  type_value: string;
  type_label: string;
}

function SystemOptionLabel({ tool }: { tool: any }) {
  const statusColors: Record<string, string> = {
    OPERATIONAL: 'bg-green-100 text-green-700',
    MAINTENANCE: 'bg-yellow-100 text-yellow-700',
    NOT_OPERATIONAL: 'bg-red-100 text-red-700',
    DISMISSED: 'bg-slate-200 text-slate-600',
  };
  const statusClass = statusColors[tool.tool_status] || 'bg-gray-100 text-gray-600';
  return (
    <div className="flex flex-col gap-0.5 leading-tight">
      <div className="flex gap-2">
        <span className="w-20 shrink-0 text-[10px] font-semibold uppercase text-muted-foreground">Code</span>
        <span className="truncate text-[11px] font-medium">{tool.tool_code}</span>
      </div>
      <div className="flex gap-2">
        <span className="w-20 shrink-0 text-[10px] font-semibold uppercase text-muted-foreground">Description</span>
        <span className="truncate text-[11px]">{tool.tool_desc || '—'}</span>
      </div>
      <div className="flex gap-2 items-center">
        <span className="w-20 shrink-0 text-[10px] font-semibold uppercase text-muted-foreground">Status</span>
        <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${statusClass}`}>{tool.tool_status || '—'}</span>
      </div>
    </div>
  );
}

function ModelOptionLabel({ model }: { model: any }) {
  const manufacturer = model.factory_type ?? '—';
  const modelName = model.factory_model ?? '—';
  const modelCode = model.factory_serie ?? '—';
  const isInactive = model.model_active !== 'Y';

  return (
    <div className="flex flex-col gap-0.5 leading-tight">
      <div className="flex gap-2 items-center">
        <span className="w-24 shrink-0 text-[10px] font-semibold uppercase text-muted-foreground">Manufacturer</span>
        <span className="truncate text-[11px] font-medium">{manufacturer}</span>
        {isInactive && (
          <span className="ml-auto shrink-0 px-1.5 py-0.5 rounded text-[9px] font-semibold bg-gray-100 text-gray-400 border border-gray-200 dark:bg-[#0f1320] dark:border-white/[0.08]">
            Inactive
          </span>
        )}
      </div>
      <div className="flex gap-2">
        <span className="w-24 shrink-0 text-[10px] font-semibold uppercase text-muted-foreground">Model name</span>
        <span className="truncate text-[11px]">{modelName}</span>
      </div>
      <div className="flex gap-2">
        <span className="w-24 shrink-0 text-[10px] font-semibold uppercase text-muted-foreground">Model code</span>
        <span className="truncate font-mono text-[11px]">{modelCode}</span>
      </div>
    </div>
  );
}

export default function AddComponentModal({ open, onClose, onSuccess, tools, models, dFlightEnabled = false }: AddComponentModalProps) {
  const { t } = useTranslation();
  const { isDark } = useTheme();

  const inputCls = isDark ? "bg-white/[0.06] border-white/[0.08] text-slate-200 placeholder:text-slate-400" : "bg-gray-50 border-gray-200 text-gray-900";
  const selectTriggerCls = isDark ? "bg-white/[0.06] border-white/[0.08] text-slate-200" : "";
  const selectContentCls = isDark ? "bg-[#0f1320] border-white/[0.08] text-slate-200" : "";
  const labelCls = `pb-2 text-xs font-medium ${isDark ? "text-slate-400" : "text-gray-600"}`;
  const sectionLabelCls = `text-sm font-medium mb-2 ${isDark ? "text-slate-400" : "text-muted-foreground"}`;
  
  const [loading, setLoading] = useState<boolean>(false);
  const [formData, setFormData] = useState(INITIAL_FORM);
  const [matchedDFlightDrone, setMatchedDFlightDrone] = useState<DFlightDroneRow | null>(null);
  const [systemSearch, setSystemSearch] = useState('');
  const [showManageTypes, setShowManageTypes] = useState<boolean>(false);
  const [showManageClasses, setShowManageClasses] = useState<boolean>(false);
  const [droneClasses, setDroneClasses] = useState<DroneClassRow[]>([]);
  const [droneClassesLoading, setDroneClassesLoading] = useState<boolean>(false);
  const [customClassInput, setCustomClassInput] = useState('');
  const [parentComponents, setParentComponents] = useState<any[]>([]);
  const [parentLoading, setParentLoading] = useState<boolean>(false);
  const [insuranceExpanded, setInsuranceExpanded] = useState(false);
  const [certificationsExpanded, setCertificationsExpanded] = useState(false);

  const modelPaging = usePagedModels(models, formData.fk_tool_model_id);
  const selectedModel = models.find((m) => String(m.tool_model_id) === formData.fk_tool_model_id);
  const selectedModelLabel = selectedModel
    ? `${selectedModel.factory_type ?? '—'} / ${selectedModel.factory_model ?? '—'} / ${selectedModel.factory_serie ?? '—'}`
    : '';

  useEffect(() => {
    if (open) { setFormData(INITIAL_FORM); setSystemSearch(''); setMatchedDFlightDrone(null); }
  }, [open]);

  useEffect(() => {
    if (!formData.fk_tool_id) { setParentComponents([]); return; }
    setParentLoading(true);
    fetch('/api/system/component/list', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool_id: Number(formData.fk_tool_id) }),
    })
      .then(r => r.json())
      .then(res => { if (res.code === 1) setParentComponents(res.data ?? []); })
      .catch(() => setParentComponents([]))
      .finally(() => setParentLoading(false));
  }, [formData.fk_tool_id]);

   const [types, setTypes] = useState<ComponentType[]>([]);
   const [typesLoading, setTypesLoading] = useState(false);

    const reload = useCallback(async () => {
      setTypesLoading(true);
      try {
        const { data } = await axios.get('/api/system/component-types');
        if (data.code === 1) setTypes(data.data ?? []);
      } catch(err:any) {
        toast.error(err)
      } finally {
        setTypesLoading(false);
      }
    }, []);

    useEffect(() => { reload(); }, [reload]);

  const reloadDroneClasses = useCallback(async () => {
    setDroneClassesLoading(true);
    try {
      const { data } = await axios.get('/api/system/drone-classes');
      if (data.code === 1) setDroneClasses(data.data ?? []);
    } catch { 
      console.error('Failed to load drone classes');
     } finally { setDroneClassesLoading(false); }
  }, []);
  useEffect(() => { reloadDroneClasses(); }, [reloadDroneClasses]);


  const handleChange = (field: string, value: any) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const handleModelSelect = (modelId: string) => {
    setFormData(prev => ({ ...prev, fk_tool_model_id: modelId }));
  };

  const handleDFlightMatch = (drone: DFlightDroneRow) => {
    setMatchedDFlightDrone(drone);
    setFormData(prev => ({
      ...prev,
      component_sn: prev.component_sn || drone.serialNumber || '',
      drone_registration_code: drone.dFlightId || prev.drone_registration_code,
      uas_serial_number: drone.uasSerialNumber || prev.uas_serial_number,
      gcs_serial_number: drone.gcsSerialNumber || prev.gcs_serial_number,
      insurance_company: drone.insuranceCompany || prev.insurance_company,
      insurance_expiry_date: drone.insuranceExpiryDate?.slice(0, 10) || prev.insurance_expiry_date,
    }));
  };

  const selectedModelCycle = selectedModel?.maintenance_cycle || '';
  const showHours = selectedModelCycle === 'HOURS' || selectedModelCycle === 'MIXED';
  const showFlights = selectedModelCycle === 'FLIGHTS' || selectedModelCycle === 'MIXED';

  const filteredTools = tools.filter((t: any) => {
    if (!systemSearch) return true;
    const q = systemSearch.toLowerCase();
    return t.tool_code?.toLowerCase().includes(q) || t.tool_desc?.toLowerCase().includes(q);
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.fk_tool_id) { toast.error(t('systems.components.addComponent.toasts.selectSystem')); return; }
    if (!formData.component_type) { toast.error(t('systems.components.addComponent.toasts.selectType')); return; }
    if (formData.component_activation_date && formData.component_purchase_date &&
        formData.component_activation_date < formData.component_purchase_date) {
      toast.error(t('systems.components.addComponent.toasts.activationBeforePurchase')); return;
    }

    setLoading(true);
    try {
      const isWarehouse = formData.fk_tool_id === '_warehouse';
      const payload = {
        ...(isWarehouse ? { warehouse: true } : { fk_tool_id: Number(formData.fk_tool_id) }),
        component_type: formData.component_type,
        component_name: formData.component_name || null,
        component_code: formData.component_code || null,
        component_desc: formData.component_desc || null,
        fk_tool_model_id: formData.fk_tool_model_id ? Number(formData.fk_tool_model_id) : null,
        component_sn: formData.component_sn,
        cc_platform: formData.cc_platform || null,
        gcs_type: formData.gcs_type || null,
        dcc_drone_id: formData.dcc_drone_id || null,
        drone_registration_code: formData.drone_registration_code || null,
        uas_serial_number: formData.uas_serial_number || null,
        gcs_serial_number: formData.gcs_serial_number || null,
        component_activation_date: formData.component_activation_date || null,
        component_purchase_date: formData.component_purchase_date || null,
        expiration_date: formData.expiration_date || null,
        expiry_type: formData.expiry_type,
        expiry_permanent: formData.expiry_permanent,
        expiration_flights: formData.expiration_flights ? Number(formData.expiration_flights) : null,
        expiration_flight_hours: formData.expiration_flight_hours ? parseFloat(formData.expiration_flight_hours) : null,
        component_vendor: formData.component_vendor || null,
        component_guarantee_day: formData.component_guarantee_day ? Number(formData.component_guarantee_day) : null,
        component_status: formData.component_status,
        fk_client_id: formData.fk_client_id ? Number(formData.fk_client_id) : null,
        battery_cycle_ratio: formData.battery_cycle_ratio ? Number(formData.battery_cycle_ratio) : null,
        fk_parent_component_id: formData.fk_parent_component_id ? Number(formData.fk_parent_component_id) : null,
        latitude: formData.latitude ? Number(formData.latitude) : null,
        longitude: formData.longitude ? Number(formData.longitude) : null,
        locationPseudoName: formData.locationPseudoName || null,
        drone_classes: formData.drone_classes.length > 0 ? formData.drone_classes : null,
        initial_usage_hours: formData.initial_usage_hours ? Number(formData.initial_usage_hours) : null,
        initial_maintenance_hours: formData.initial_maintenance_hours ? Number(formData.initial_maintenance_hours) : null,
        initial_maintenance_flights: formData.initial_maintenance_flights ? Number(formData.initial_maintenance_flights) : null,
        insurance_name: formData.insurance_name || null,
        insurance_company: formData.insurance_company || null,
        insurance_expiry_date: formData.insurance_expiry_date || null,
        alert_recipients: formData.alert_recipients.length > 0 ? formData.alert_recipients : null,
        alert_days_before: formData.alert_days_before !== '' ? Number(formData.alert_days_before) : null,
        certifications: formData.sts_declarations.trim()
          ? {
              sts_declarations: formData.sts_declarations.trim() || null,
            }
          : null,
      };

      const response = await axios.post('/api/system/component/add', payload);
      if (response.data.code === 1) {
        toast.success(t('systems.components.addComponent.toasts.success'));

      // Populate D-Flight-specific fields after creating the component.
        const newComponentId = response.data.data?.component_id;
        if (newComponentId && matchedDFlightDrone?.dFlightId) {
          try {
            await axios.post('/api/dflight/sync', {
              componentId: newComponentId,
              dFlightId: matchedDFlightDrone.dFlightId,
              uas_serial_number: matchedDFlightDrone.uasSerialNumber ?? null,
              gcs_serial_number: matchedDFlightDrone.gcsSerialNumber ?? null,
              insurance_company: matchedDFlightDrone.insuranceCompany ?? null,
              insurance_expiry_date: matchedDFlightDrone.insuranceExpiryDate ?? null,
              qr_code_image: matchedDFlightDrone.qrCodeImage ?? null,
            });
          } catch { /* non-fatal — component was still created successfully */ }
        }

        setFormData(INITIAL_FORM);
        setMatchedDFlightDrone(null);
        onSuccess();
      } else {
        toast.error(response.data.message || t('systems.components.addComponent.toasts.failed'));
      }
    } catch (error: any) {
      toast.error(error.response?.data?.message || t('systems.components.addComponent.toasts.error'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onClose}>
        <DialogContent className={`!max-w-[900px] w-[90vw] max-h-[90vh] overflow-y-auto ${isDark ? "bg-[#0f1320] border-white/[0.08]" : ""}`}>
          <DialogHeader>
            <DialogTitle className={isDark ? "text-slate-100" : ""}>{t('systems.components.addComponent.title')}</DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 overflow-visible">
              <div className="col-span-1 sm:col-span-3 min-w-0">
                <Label className={labelCls}>{t('systems.components.addComponent.fields.system')}</Label>
                <Select
                  value={formData.fk_tool_id}
                  onValueChange={(v) => { handleChange('fk_tool_id', v); handleChange('fk_parent_component_id', ''); }}
                >
                  <SelectTrigger className={`${selectTriggerCls} w-full truncate`}>
                    <SelectValue placeholder={t('systems.components.addComponent.placeholders.selectSystem')}>
                      {formData.fk_tool_id === '_warehouse'
                        ? <span className="block w-full truncate text-left text-amber-600 font-medium">Warehouse</span>
                        : formData.fk_tool_id
                          ? (() => { const tool = tools.find((x: any) => String(x.tool_id) === formData.fk_tool_id); return tool ? <span className="block w-full truncate text-left">{tool.tool_code}</span> : null; })()
                          : null}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent className={`${selectContentCls} z-50 max-h-80 overflow-hidden p-0`}>
                    <div className="p-2 pb-1 border-b">
                      <div className="relative">
                        <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                        <input
                          className="w-full h-7 rounded-sm border pl-7 pr-2 text-xs outline-none focus:ring-1 focus:ring-violet-500/30 bg-background"
                          placeholder="Search system..."
                          value={systemSearch}
                          onChange={e => setSystemSearch(e.target.value)}
                          onKeyDown={e => e.stopPropagation()}
                        />
                      </div>
                    </div>
                    <div className="overflow-y-auto max-h-60">
                      <SelectItem value="_warehouse">
                        <span className="flex items-center gap-2 text-xs font-medium text-amber-600">
                          Warehouse <span className="font-normal text-muted-foreground">(temporary storage)</span>
                        </span>
                      </SelectItem>
                      {filteredTools.map((tool: any) => (
                        <SelectItem key={tool.tool_id} value={tool.tool_id.toString()}>
                          <SystemOptionLabel tool={tool} />
                        </SelectItem>
                      ))}
                    </div>
                  </SelectContent>
                </Select>
              </div>

              {formData.fk_tool_id && (
                <div className="col-span-1 sm:col-span-3 min-w-0">
                  <Label className={labelCls}>{t('systems.components.addComponent.fields.parentComponent')} <span className="text-muted-foreground font-normal">{t('systems.components.common.optional')}</span></Label>
                  <Select
                    value={formData.fk_parent_component_id}
                    onValueChange={(v) => handleChange('fk_parent_component_id', v === '_none' ? '' : v)}
                    disabled={parentLoading}
                  >
                    <SelectTrigger className={`${selectTriggerCls} w-full truncate`}>
                      {parentLoading ? (
                        <span className="flex items-center gap-2 text-muted-foreground">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" /> {t('systems.components.common.loading')}
                        </span>
                      ) : (
                        <SelectValue placeholder={t('systems.components.common.noneTopLevel')}>
                          {formData.fk_parent_component_id
                            ? (() => {
                                const p = parentComponents.find(c => String(c.tool_component_id) === formData.fk_parent_component_id);
                                return p ? <span className="block w-full truncate text-left">{p.component_code || p.component_name || `#${p.tool_component_id}`}</span> : null;
                              })()
                            : null}
                        </SelectValue>
                      )}
                    </SelectTrigger>
                    <SelectContent className={`${selectContentCls} z-50 max-h-60 overflow-y-auto`}>
                      <SelectItem value="_none"><span className="text-muted-foreground italic">{t('systems.components.common.noneTopLevel')}</span></SelectItem>
                      {parentComponents.map((c: any) => (
                        <SelectItem key={c.tool_component_id} value={String(c.tool_component_id)}>
                          <div className="flex flex-col gap-0.5 leading-tight">
                            <span className="text-[11px] font-medium">{c.component_code || c.component_name || `#${c.tool_component_id}`}</span>
                            <span className="text-[10px] text-muted-foreground">{c.component_type}</span>
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="col-span-1 sm:col-span-3">
                <div className="flex items-center gap-1.5 pb-2">
                  <Label>{t('systems.components.addComponent.fields.componentType')}</Label>
                  <button type="button" onClick={() => setShowManageTypes(true)} className="cursor-pointer text-slate-400 hover:text-violet-600 transition-colors" title="Manage types">
                    <Pencil className="h-3 w-3" />
                  </button>
                </div>
                <Select value={formData.component_type} onValueChange={(v) => handleChange('component_type', v)} disabled={typesLoading}>
                  <SelectTrigger className={selectTriggerCls}>
                    {typesLoading ? (
                      <span className="flex items-center gap-2 text-muted-foreground">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> {t('systems.components.common.loading')}
                      </span>
                    ) : (
                      <SelectValue placeholder={t('systems.components.addComponent.placeholders.selectType')} />
                    )}
                  </SelectTrigger>
                  <SelectContent className={selectContentCls}>
                    {types.map((tp) => (
                      <SelectItem key={tp.type_id} value={tp.type_value}>{tp.type_label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="col-span-1 sm:col-span-3">
                <Label className={labelCls}>{t('systems.components.addComponent.fields.code')}</Label>
                <Input className={inputCls} value={formData.component_code} onChange={(e) => handleChange('component_code', e.target.value)} placeholder={t('systems.components.addComponent.placeholders.code')} />
              </div>
              <div className="col-span-1 sm:col-span-3">
                <Label className={labelCls}>{t('systems.components.addComponent.fields.serialNumber')}</Label>
                <Input
                  value={formData.component_sn}
                  onChange={(e) => handleChange('component_sn', e.target.value)}
                  disabled={!!matchedDFlightDrone}
                  className={`${inputCls} ${matchedDFlightDrone ? "opacity-70" : ""}`}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 overflow-visible">
              <div className="col-span-1 sm:col-span-4">
                <Label className={labelCls}>{t('systems.components.addComponent.fields.name')}</Label>
                <Input className={inputCls} value={formData.component_name} onChange={(e) => handleChange('component_name', e.target.value)} placeholder={t('systems.components.addComponent.placeholders.componentName')} />
              </div>
              <div className="col-span-1 sm:col-span-4 min-w-0">
                <Label className={labelCls}>{t('systems.components.addComponent.fields.brandModel')}</Label>
                <Select value={formData.fk_tool_model_id} onValueChange={handleModelSelect} onOpenChange={(o) => o && modelPaging.syncToSelected()}>
                  <SelectTrigger className={`${selectTriggerCls} w-full min-w-0`}>
                    <SelectValue placeholder={t('systems.components.common.select')}>
                      {selectedModelLabel ? <span className="block w-full truncate text-left">{selectedModelLabel}</span> : null}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent position="popper" align="start" sideOffset={4} className="w-[22rem] max-w-[90vw] overflow-x-hidden">
                    {modelPaging.pageItems.map((m: any) => {
                      const inactive = m.model_active !== 'Y';
                      return (
                        <SelectItem
                          key={m.tool_model_id}
                          value={m.tool_model_id.toString()}
                          disabled={inactive}
                          className={inactive ? 'opacity-50 cursor-not-allowed' : ''}
                        >
                          <ModelOptionLabel model={m} />
                        </SelectItem>
                      );
                    })}
                    <ModelSelectPager page={modelPaging.page} pageCount={modelPaging.pageCount} onChange={modelPaging.setPage} />
                  </SelectContent>
                </Select>
              </div>
              <div className="col-span-1 sm:col-span-4">
                <Label className={labelCls}>{t('systems.components.addComponent.fields.description')}</Label>
                <Input className={inputCls} value={formData.component_desc} onChange={(e) => handleChange('component_desc', e.target.value)} placeholder={t('systems.components.addComponent.placeholders.componentDesc')} />
              </div>
            </div>

            {formData.component_type === 'DRONE' && (
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 overflow-visible">
                <div className="col-span-1 sm:col-span-3">
                  <Label className={labelCls}>{t('systems.components.addComponent.fields.c2Platform')}</Label>
                  <Select value={formData.cc_platform} onValueChange={(v) => handleChange('cc_platform', v)}>
                    <SelectTrigger className={selectTriggerCls}><SelectValue placeholder={t('systems.components.common.select')} /></SelectTrigger>
                    <SelectContent className={selectContentCls}>
                      <SelectItem value="_FLYTBASE">{t('systems.components.addComponent.c2Options.flytbase')}</SelectItem>
                      <SelectItem value="_VOTIX">{t('systems.components.addComponent.c2Options.votix')}</SelectItem>
                      <SelectItem value="_FLIGHTHUB">{t('systems.components.addComponent.c2Options.flighthub')}</SelectItem>
                      <SelectItem value="_APP">{t('systems.components.addComponent.c2Options.app')}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="col-span-1 sm:col-span-3">
                  <Label className={labelCls}>{t('systems.components.addComponent.fields.gcs')}</Label>
                  <Select value={formData.gcs_type} onValueChange={(v) => handleChange('gcs_type', v)}>
                    <SelectTrigger className={selectTriggerCls}><SelectValue placeholder={t('systems.components.common.select')} /></SelectTrigger>
                    <SelectContent className={selectContentCls}>
                      <SelectItem value="_DOCK">{t('systems.components.addComponent.gcsOptions.dock')}</SelectItem>
                      <SelectItem value="_RC">{t('systems.components.addComponent.gcsOptions.rc')}</SelectItem>
                      <SelectItem value="_GCS">{t('systems.components.addComponent.gcsOptions.gcs')}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="col-span-1 sm:col-span-3">
                  <Label className={labelCls}>{t('systems.components.addComponent.fields.dccDroneId')}</Label>
                  <Input className={inputCls}
                    value={formData.dcc_drone_id}
                    onChange={(e) => handleChange('dcc_drone_id', e.target.value)}
                    placeholder={t('systems.components.addComponent.placeholders.dccId')}
                  />
                </div>
                <div className="col-span-1 sm:col-span-3">
                  <Label className={labelCls}>{t('systems.components.addComponent.fields.droneRegCode')} <span className="text-muted-foreground font-normal">{t('systems.components.common.optional')}</span></Label>
                  <Input className={inputCls}
                    value={formData.drone_registration_code}
                    onChange={(e) => handleChange('drone_registration_code', e.target.value)}
                    placeholder={t('systems.components.addComponent.placeholders.regCode')}
                  />
                </div>
                <div className="col-span-1 sm:col-span-3">
                  <Label className={labelCls}>{t('dflight.import.fields.uasSerialNumber')} <span className="text-muted-foreground font-normal">{t('systems.components.common.optional')}</span></Label>
                  <Input className={inputCls} value={formData.uas_serial_number} onChange={(e) => handleChange('uas_serial_number', e.target.value)} />
                </div>
                <div className="col-span-1 sm:col-span-3">
                  <Label className={labelCls}>{t('dflight.import.fields.gcsSerialNumber')} <span className="text-muted-foreground font-normal">{t('systems.components.common.optional')}</span></Label>
                  <Input className={inputCls} value={formData.gcs_serial_number} onChange={(e) => handleChange('gcs_serial_number', e.target.value)} />
                </div>
              </div>
            )}

            {formData.component_type === 'DRONE' && (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5">
                  <Label className="pb-0">{t('systems.components.common.droneClasses')} <span className="font-normal opacity-60 text-xs">{t('systems.components.common.optional')}</span></Label>
                  <button type="button" onClick={() => setShowManageClasses(true)} className="cursor-pointer text-slate-400 hover:text-violet-600 transition-colors" title={t('systems.components.common.manageClasses')}>
                    <Pencil className="h-3 w-3" />
                  </button>
                </div>

                {/* Selected classes — independent removable chips per component */}
                {formData.drone_classes.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {formData.drone_classes.map(cls => (
                      <span key={cls} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-violet-600 text-white border border-violet-600">
                        {cls}
                        <button
                          type="button"
                          onClick={() => setFormData(prev => ({ ...prev, drone_classes: prev.drone_classes.filter(v => v !== cls) }))}
                          className="ml-0.5 hover:bg-violet-700 rounded-full p-0.5 transition-colors"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                {/* Global suggestions — only those not yet added to this component */}
                {!droneClassesLoading && droneClasses.filter(dc => !formData.drone_classes.includes(dc.class_value)).length > 0 && (
                  <div className="flex flex-wrap gap-1.5 items-center">
                    <span className="text-[10px] font-semibold uppercase text-slate-400 mr-1">Add:</span>
                    {droneClasses
                      .filter(dc => !formData.drone_classes.includes(dc.class_value))
                      .map(dc => (
                        <button
                          key={dc.class_id}
                          type="button"
                          onClick={() => setFormData(prev => ({ ...prev, drone_classes: [...prev.drone_classes, dc.class_value] }))}
                          className="px-2.5 py-1 rounded-full text-xs font-medium border border-dashed border-slate-300 text-slate-500 hover:border-violet-400 hover:text-violet-600 transition-colors dark:border-white/[0.08] dark:text-slate-400"
                        >
                          + {dc.class_value}
                        </button>
                      ))}
                  </div>
                )}
                {droneClassesLoading && (
                  <div className="flex flex-wrap gap-2">
                    {[72, 88, 64, 80, 76].map(w => <Skeleton key={w} className="h-7 rounded-full" style={{ width: w }} />)}
                  </div>
                )}

                {/* Free-text input for custom class values */}
                <div className="flex gap-2 items-center">
                  <input
                    type="text"
                    value={customClassInput}
                    onChange={e => setCustomClassInput(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const val = customClassInput.trim();
                        if (val && !formData.drone_classes.includes(val)) {
                          setFormData(prev => ({ ...prev, drone_classes: [...prev.drone_classes, val] }));
                        }
                        setCustomClassInput('');
                      }
                    }}
                    placeholder="Custom class (e.g. C2)…"
                    className="h-7 rounded-md border border-slate-300 px-2.5 text-xs outline-none focus:ring-1 focus:ring-violet-500/30 bg-background w-44 dark:border-white/[0.08]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = customClassInput.trim();
                      if (val && !formData.drone_classes.includes(val)) {
                        setFormData(prev => ({ ...prev, drone_classes: [...prev.drone_classes, val] }));
                      }
                      setCustomClassInput('');
                    }}
                    disabled={!customClassInput.trim()}
                    className="h-7 px-3 rounded-md text-xs font-medium bg-slate-100 border border-slate-300 text-slate-600 hover:bg-slate-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors dark:bg-[#0f1320] dark:border-white/[0.08] dark:text-slate-300 dark:hover:bg-white/[0.06]"
                  >
                    Add
                  </button>
                </div>
              </div>
            )}

            <div>
              <div className="flex items-center gap-2 mb-2">
                <p className="text-sm font-medium text-muted-foreground">{t('systems.components.common.defaultCounters.label')}</p>
                <span className="text-xs text-muted-foreground font-normal">{t('systems.components.common.defaultCounters.hint')}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                <div className="col-span-1 sm:col-span-3">
                  <Label className={labelCls}>{t('systems.components.common.defaultCounters.usageHours')}</Label>
                  <Input className={inputCls}
                    type="number"
                    min={0}
                    step={0.01}
                    placeholder="0"
                    value={formData.initial_usage_hours}
                    onChange={(e) => { if (e.target.value === '' || Number(e.target.value) >= 0) handleChange('initial_usage_hours', e.target.value); }}
                  />
                </div>
                {showHours && (
                  <div className="col-span-1 sm:col-span-3">
                    <Label className={labelCls}>{t('systems.components.common.defaultCounters.maintenanceHours')}</Label>
                    <Input className={inputCls}
                      type="number"
                      min={0}
                      step={0.01}
                      placeholder="0"
                      value={formData.initial_maintenance_hours}
                      onChange={(e) => { if (e.target.value === '' || Number(e.target.value) >= 0) handleChange('initial_maintenance_hours', e.target.value); }}
                    />
                  </div>
                )}
                {showFlights && (
                  <div className="col-span-1 sm:col-span-3">
                    <Label className={labelCls}>{t('systems.components.common.defaultCounters.maintenanceFlights')}</Label>
                    <Input className={inputCls}
                      type="number"
                      min={0}
                      step={1}
                      placeholder="0"
                      value={formData.initial_maintenance_flights}
                      onChange={(e) => { if (e.target.value === '' || Number(e.target.value) >= 0) handleChange('initial_maintenance_flights', e.target.value); }}
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-1">
              <p className={sectionLabelCls}>{t('systems.components.common.locationOptional')}</p>
              <LocationPicker
                isDark={isDark}
                lat={formData.latitude}
                lng={formData.longitude}
                onChange={(lat, lng) => {
                  handleChange('latitude', lat);
                  handleChange('longitude', lng);
                }}
              />
              <div className="mt-3">
                <Label className={labelCls}>{t('systems.components.common.pseudoName')}</Label>
                <Input className={inputCls}
                  value={formData.locationPseudoName}
                  onChange={(e) => handleChange('locationPseudoName', e.target.value)}
                  placeholder={t('systems.components.common.pseudoNamePlaceholder')}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 overflow-visible mt-2">
              <div className="col-span-1 sm:col-span-3">
                <Label className={labelCls}>{t('systems.components.addComponent.fields.activationDate')}</Label>
                <Input className={inputCls} type="date" min="1900-01-01" max="2200-12-31" value={formData.component_activation_date} onChange={(e) => handleChange('component_activation_date', e.target.value)} />
              </div>
              <div className="col-span-1 sm:col-span-3">
                <Label className={labelCls}>{t('systems.components.addComponent.fields.purchaseDate')}</Label>
                <Input className={inputCls} type="date" min="1900-01-01" max="2200-12-31" value={formData.component_purchase_date} onChange={(e) => handleChange('component_purchase_date', e.target.value)} />
              </div>
              <div className="col-span-1 sm:col-span-3">
                <Label className={labelCls}>{t('systems.components.common.expiryType.label')} <span className="text-muted-foreground font-normal">{t('systems.components.common.optional')}</span></Label>
                <Select value={formData.expiry_type} onValueChange={(v) => handleChange('expiry_type', v)}>
                  <SelectTrigger className={selectTriggerCls}><SelectValue /></SelectTrigger>
                  <SelectContent className={selectContentCls}>
                    <SelectItem value="EXPIRATION_DATE">{t('systems.components.common.expiryType.expirationDate')}</SelectItem>
                    <SelectItem value="FLIGHTS">{t('systems.components.common.expiryType.flights')}</SelectItem>
                    <SelectItem value="FLIGHT_HOURS">{t('systems.components.common.expiryType.flightHours')}</SelectItem>
                    <SelectItem value="MIXED">{t('systems.components.common.expiryType.mixed')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {(formData.expiry_type === 'EXPIRATION_DATE' || formData.expiry_type === 'MIXED') && (
                <div className="col-span-1 sm:col-span-3">
                  <Label className={labelCls}>{t('systems.components.addComponent.fields.expirationDate')}</Label>
                  <Input className={inputCls} type="date" min="1900-01-01" max="2200-12-31" value={formData.expiration_date} onChange={(e) => handleChange('expiration_date', e.target.value)} />
                  {formData.expiry_type === 'EXPIRATION_DATE' && formData.expiry_permanent && (
                    <p className="text-[10px] text-muted-foreground mt-1">{t('systems.components.common.autoDecommissionHint')}</p>
                  )}
                </div>
              )}
              {(formData.expiry_type === 'FLIGHTS' || formData.expiry_type === 'MIXED') && (
                <div className="col-span-1 sm:col-span-3">
                  <Label className={labelCls}>{t('systems.components.common.expiryType.expirationFlights')}</Label>
                  <Input className={inputCls}
                    type="number"
                    min={1}
                    step={1}
                    placeholder="e.g. 500"
                    value={formData.expiration_flights}
                    onChange={(e) => handleChange('expiration_flights', e.target.value)}
                  />
                  {formData.expiry_type === 'FLIGHTS' && formData.expiry_permanent && (
                    <p className="text-[10px] text-muted-foreground mt-1">{t('systems.components.common.expiryType.flightsHint')}</p>
                  )}
                </div>
              )}
              {(formData.expiry_type === 'FLIGHT_HOURS' || formData.expiry_type === 'MIXED') && (
                <div className="col-span-1 sm:col-span-3">
                  <Label className={labelCls}>{t('systems.components.common.expiryType.expirationFlightHours')}</Label>
                  <Input className={inputCls}
                    type="number"
                    min={0.1}
                    max={9999}
                    step={0.1}
                    placeholder="e.g. 1.5"
                    value={formData.expiration_flight_hours}
                    onChange={(e) => handleChange('expiration_flight_hours', e.target.value)}
                  />
                  {formData.expiry_type === 'FLIGHT_HOURS' && formData.expiry_permanent && (
                    <p className="text-[10px] text-muted-foreground mt-1">{t('systems.components.common.expiryType.flightHoursHint')}</p>
                  )}
                </div>
              )}
              {formData.expiry_type === 'MIXED' && formData.expiry_permanent && (
                <div className="col-span-1 sm:col-span-12">
                  <p className="text-[10px] text-muted-foreground">{t('systems.components.common.expiryType.mixedHint')}</p>
                </div>
              )}
              <div className="col-span-1 sm:col-span-12">
                <label className="flex items-start gap-2 cursor-pointer w-fit">
                  <Checkbox
                    className="mt-0.5"
                    checked={formData.expiry_permanent}
                    onCheckedChange={(v) => handleChange('expiry_permanent', v === true)}
                  />
                  <span>
                    <span className="text-xs font-medium">{t('systems.components.common.expiryType.permanentLabel')}</span>
                    <span className="block text-[10px] text-muted-foreground">
                      {formData.expiry_permanent
                        ? t('systems.components.common.expiryType.permanentHint')
                        : t('systems.components.common.expiryType.renewableHint')}
                    </span>
                  </span>
                </label>
              </div>
              <div className="col-span-1 sm:col-span-3">
                <Label className={labelCls}>{t('systems.components.addComponent.fields.vendor')}</Label>
                <Input className={inputCls} value={formData.component_vendor} onChange={(e) => handleChange('component_vendor', e.target.value)} />
              </div>
              <div className="col-span-1 sm:col-span-3">
                <Label className={labelCls}>{t('systems.components.addComponent.fields.guarantee')}</Label>
                <Input className={inputCls} type="number" value={formData.component_guarantee_day} onChange={(e) => handleChange('component_guarantee_day', e.target.value)} />
              </div>
              <div className="col-span-1 sm:col-span-3">
                <Label className={labelCls}>{t('systems.components.addComponent.fields.batteryRatio')}</Label>
                <Input className={inputCls} type="number" step="0.01" min={0} max={1} placeholder="0.00 – 1.00" value={formData.battery_cycle_ratio} onChange={(e) => handleChange('battery_cycle_ratio', e.target.value)} />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 overflow-visible">
              <div className="col-span-1 sm:col-span-3">
                <Label className={labelCls}>{t('systems.components.addComponent.fields.status')}</Label>
                <Select value={formData.component_status} onValueChange={(v) => handleChange('component_status', v)}>
                  <SelectTrigger className={selectTriggerCls}><SelectValue /></SelectTrigger>
                  <SelectContent className={selectContentCls}>
                    <SelectItem value="OPERATIONAL">{t('systems.components.common.statusOptions.operational')}</SelectItem>
                    <SelectItem value="NOT_OPERATIONAL">{t('systems.components.common.statusOptions.notOperational')}</SelectItem>
                    <SelectItem value="MAINTENANCE">{t('systems.components.common.statusOptions.maintenance')}</SelectItem>
                    <SelectItem value="DECOMMISSIONED">{t('systems.components.common.statusOptions.decommissioned')}</SelectItem>
                    <SelectItem value="DISMISSED">{t('systems.components.common.statusOptions.dismissed')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 dark:border-white/[0.08] dark:bg-[#0f1320]/50">
              <button
                type="button"
                onClick={() => setInsuranceExpanded((v) => !v)}
                className="cursor-pointer w-full flex items-center justify-between px-4 py-3 text-sm font-medium text-slate-700"
              >
                <span className="flex items-center gap-2">
                  <Shield size={15} className="text-slate-400" />
                  {t('systems.components.common.insurance.label')}
                  <span className="text-xs font-normal text-muted-foreground">{t('systems.components.common.optional')}</span>
                </span>
                {insuranceExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              </button>

              {insuranceExpanded && (
                <div className="px-4 pb-4 grid grid-cols-1 sm:grid-cols-12 gap-3 border-t border-slate-200 pt-3 dark:border-white/[0.08]">
                  <div className="col-span-1 sm:col-span-4">
                    <Label className={labelCls}>{t('systems.components.common.insurance.name')}</Label>
                    <Input className={inputCls}
                      value={formData.insurance_name}
                      onChange={(e) => handleChange('insurance_name', e.target.value)}
                      placeholder={t('systems.components.common.insurance.namePlaceholder')}
                    />
                  </div>
                  <div className="col-span-1 sm:col-span-4">
                    <Label className={labelCls}>{t('systems.components.common.insurance.company')}</Label>
                    <Input className={inputCls}
                      value={formData.insurance_company}
                      onChange={(e) => handleChange('insurance_company', e.target.value)}
                      placeholder={t('systems.components.common.insurance.companyPlaceholder')}
                    />
                  </div>
                  <div className="col-span-1 sm:col-span-4">
                    <Label className={labelCls}>{t('systems.components.common.insurance.expiryDate')}</Label>
                    <Input className={inputCls}
                      type="date"
                      value={formData.insurance_expiry_date}
                      onChange={(e) => handleChange('insurance_expiry_date', e.target.value)}
                    />
                  </div>
                  <InsuranceAlertRecipients
                    emails={formData.alert_recipients}
                    onEmailsChange={(emails) => setFormData(prev => ({ ...prev, alert_recipients: emails }))}
                    alertDaysBefore={formData.alert_days_before}
                    onAlertDaysBeforeChange={(v) => handleChange('alert_days_before', v)}
                  />
                </div>
              )}
            </div>

            {formData.component_type === 'DRONE' && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 dark:border-white/[0.08] dark:bg-[#0f1320]/50">
                <button
                  type="button"
                  onClick={() => setCertificationsExpanded((v) => !v)}
                  className="cursor-pointer w-full flex items-center justify-between px-4 py-3 text-sm font-medium text-slate-700"
                >
                  <span className="flex items-center gap-2">
                    <BadgeCheck size={15} className="text-slate-400" />
                    {t('dflight.import.sections.certifications')}
                    <span className="text-xs font-normal text-muted-foreground">{t('systems.components.common.optional')}</span>
                  </span>
                  {certificationsExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                </button>

                {certificationsExpanded && (
                  <div className="px-4 pb-4 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-slate-200 pt-3 dark:border-white/[0.08]">
                    {/* <p className="col-span-1 sm:col-span-2 text-[11px] text-muted-foreground -mt-1">
                      {t('dflight.import.certificationsHint')}
                    </p> */}
                    <div className="col-span-1 sm:col-span-2">
                      <Label className={labelCls}>{t('dflight.import.fields.stsDeclarations')}</Label>
                      <textarea
                        value={formData.sts_declarations}
                        onChange={(e) => handleChange('sts_declarations', e.target.value)}
                        placeholder={t('dflight.import.fields.stsDeclarationsPlaceholder')}
                        rows={3}
                        className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs outline-none focus:ring-1 focus:ring-violet-500/30 bg-background resize-y dark:border-white/[0.08]"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={onClose} className={isDark ? "border-white/[0.08] text-slate-300 hover:bg-white/[0.06]" : ""}>{t('systems.components.addComponent.buttons.cancel')}</Button>
              <Button type="submit" className="bg-violet-600 hover:bg-violet-700" disabled={loading}>
                {loading ? t('systems.components.addComponent.buttons.adding') : t('systems.components.addComponent.buttons.addComponent')}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ManageComponentTypesModal
        open={showManageTypes}
        onClose={() => setShowManageTypes(false)}
        types={types}
        onReload={reload}
        isDark={isDark}
      />
      <ManageDroneClassesModal
        open={showManageClasses}
        onClose={() => setShowManageClasses(false)}
        classes={droneClasses}
        onReload={reloadDroneClasses}
        isDark={isDark}
      />
    </>
  );
}
