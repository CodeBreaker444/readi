'use client';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useTheme } from "@/components/useTheme";
import { toast } from 'sonner';
import { getApiErrorMessage } from '@/lib/api-error-message';

interface AddModelModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  initialValues?: Partial<typeof INITIAL_FORM>;
}

const INITIAL_FORM = {
  model_category: '',
  model_subtype: '',
  model_code: '',
  model_name: '',
  manufacturer: '',
  version: '',
  max_flight_time: '',
  max_speed: '',
  max_altitude: '',
  weight: '',
  mtom: '',
  wind_min: '',
  wind_max: '',
  temp_min: '',
  temp_max: '',
  endurance_min: '',
  endurance_max: '',
  phase_out: 'N',
  guarantee_years: '',
  specifications: '',
  maintenance_cycle: '',
  maintenance_cycle_hour: '',
  maintenance_cycle_day: '',
  maintenance_cycle_flight: '',
};

export default function AddModelModal({ open, onClose, onSuccess, initialValues }: AddModelModalProps) {
  const { t } = useTranslation();
  const { isDark } = useTheme();
  const inputCls = isDark ? "bg-white/[0.06] border-white/[0.08] text-slate-200 placeholder:text-slate-400" : "bg-gray-50 border-gray-200 text-gray-900";
  const selectTriggerCls = isDark ? "bg-white/[0.06] border-white/[0.08] text-slate-200" : "";
  const selectContentCls = isDark ? "bg-[#0f1320] border-white/[0.08] text-slate-200" : "";
  const labelCls = `pb-2 text-xs font-medium ${isDark ? "text-slate-400" : "text-gray-600"}`;
  const sectionLabelCls = `text-sm font-medium mb-2 ${isDark ? "text-slate-400" : "text-muted-foreground"}`;
  const [loading, setLoading] = useState(false);
  const [formData, setFormData] = useState(INITIAL_FORM);

  const AIRCRAFT_SUBTYPES = [
    { value: 'MULTIROTOR',    label: t('systems.components.addModel.subtypeOptions.multirotor') },
    { value: 'FIXED_WING',   label: t('systems.components.addModel.subtypeOptions.fixedWing') },
    { value: 'VTOL',         label: t('systems.components.addModel.subtypeOptions.vtol') },
    { value: 'HELICOPTER',   label: t('systems.components.addModel.subtypeOptions.helicopter') },
    { value: 'SINGLE_ROTOR', label: t('systems.components.addModel.subtypeOptions.singleRotor') },
  ];

  const DOCK_SUBTYPES = [
    { value: 'INDOOR',    label: t('systems.components.addModel.subtypeOptions.indoorDock') },
    { value: 'OUTDOOR',   label: t('systems.components.addModel.subtypeOptions.outdoorDock') },
    { value: 'MOBILE',    label: t('systems.components.addModel.subtypeOptions.mobileDock') },
    { value: 'PORTABLE',  label: t('systems.components.addModel.subtypeOptions.portableDock') },
  ];

  useEffect(() => {
    if (open) {
      setFormData({ ...INITIAL_FORM, ...initialValues });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleChange = (field: string, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleCategoryChange = (value: string) => {
    setFormData((prev) => ({ ...prev, model_category: value, model_subtype: '' }));
  };

  const handleCycleChange = (value: string) => {
    setFormData(prev => ({ ...prev, maintenance_cycle: value, maintenance_cycle_hour: '', maintenance_cycle_day: '', maintenance_cycle_flight: '' }));
  };

  const showHours = formData.maintenance_cycle === 'HOURS' || formData.maintenance_cycle === 'MIXED';
  const showDays = formData.maintenance_cycle === 'DAYS' || formData.maintenance_cycle === 'MIXED';
  const showFlights = formData.maintenance_cycle === 'FLIGHTS' || formData.maintenance_cycle === 'MIXED';

  const subtypeOptions = formData.model_category === 'AIRCRAFT'
    ? AIRCRAFT_SUBTYPES
    : formData.model_category === 'DOCK'
    ? DOCK_SUBTYPES
    : [];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.model_category) { toast.error(t('systems.components.addModel.toasts.selectType')); return; }
    if (!formData.model_subtype) { toast.error(t('systems.components.editModel.toasts.selectSubType')); return; }
    if (!formData.model_code.trim()) { toast.error(t('systems.components.addModel.toasts.modelCodeRequired')); return; }
    if (!formData.model_name.trim()) { toast.error(t('systems.components.addModel.toasts.modelNameRequired')); return; }
    if (!formData.manufacturer.trim()) { toast.error(t('systems.components.addModel.toasts.manufacturerRequired')); return; }

    if (formData.wind_min && formData.wind_max && Number(formData.wind_min) > Number(formData.wind_max)) {
      toast.error(t('systems.components.addModel.toasts.windMinMax')); return;
    }
    if (formData.temp_min && formData.temp_max && Number(formData.temp_min) > Number(formData.temp_max)) {
      toast.error(t('systems.components.addModel.toasts.tempMinMax')); return;
    }
    if (formData.endurance_min && formData.endurance_max && Number(formData.endurance_min) > Number(formData.endurance_max)) {
      toast.error(t('systems.components.addModel.toasts.enduranceMinMax')); return;
    }
    if (formData.max_flight_time && Number(formData.max_flight_time) <= 0) {
      toast.error(t('systems.components.addModel.toasts.flightTimePositive')); return;
    }
    if (formData.max_speed && Number(formData.max_speed) <= 0) {
      toast.error(t('systems.components.addModel.toasts.speedPositive')); return;
    }
    if (formData.max_altitude && Number(formData.max_altitude) <= 0) {
      toast.error(t('systems.components.addModel.toasts.altitudePositive')); return;
    }
    if (formData.weight && Number(formData.weight) <= 0) {
      toast.error(t('systems.components.addModel.toasts.weightPositive')); return;
    }
    if (formData.mtom && Number(formData.mtom) <= 0) {
      toast.error(t('systems.components.addModel.toasts.mtomPositive')); return;
    }

    setLoading(true);

    try {

      const combinedModelType = `${formData.model_category}_${formData.model_subtype}`;

      const extendedSpecs = [
        formData.version              && `Version: ${formData.version}`,
        formData.mtom                 && `MTOM: ${formData.mtom} kg`,
        formData.wind_min             && `Wind Min: ${formData.wind_min} m/s`,
        formData.wind_max             && `Wind Max: ${formData.wind_max} m/s`,
        formData.temp_min             && `Temp Min: ${formData.temp_min} °C`,
        formData.temp_max             && `Temp Max: ${formData.temp_max} °C`,
        formData.endurance_min        && `Endurance Min: ${formData.endurance_min} min`,
        formData.endurance_max        && `Endurance Max: ${formData.endurance_max} min`,
        formData.maintenance_cycle    && `Maintenance Cycle: ${formData.maintenance_cycle}`,
        showHours && formData.maintenance_cycle_hour && `Maint. Hours: ${formData.maintenance_cycle_hour}`,
        showDays && formData.maintenance_cycle_day   && `Maint. Days: ${formData.maintenance_cycle_day}`,
        showFlights && formData.maintenance_cycle_flight && `Maint. Flights: ${formData.maintenance_cycle_flight}`,
        formData.phase_out === 'Y'    && `Phase-out: Yes`,
        formData.guarantee_years      && `Guarantee: ${formData.guarantee_years} years`,
        formData.specifications,
      ]
        .filter(Boolean)
        .join('\n');

      const payload = {
        model_code:      formData.model_code.trim(),
        model_name:      formData.model_name.trim(),
        manufacturer:    formData.manufacturer.trim(),
        model_type:      combinedModelType,
        specifications:  extendedSpecs || undefined,
        max_flight_time: formData.max_flight_time ? Number(formData.max_flight_time) : undefined,
        max_speed:       formData.max_speed       ? Number(formData.max_speed)       : undefined,
        max_altitude:    formData.max_altitude    ? Number(formData.max_altitude)    : undefined,
        weight:          formData.weight          ? Number(formData.weight)          : undefined,
      };

      const response = await fetch('/api/system/model/add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const result = await response.json();
      if (result.code === 1) {
        toast.success(t('systems.components.addModel.toasts.success'));
        onSuccess();
      } else {
        toast.error(getApiErrorMessage(result, t('systems.components.addModel.toasts.failed')));
      }
    } catch (error) {
      toast.error(t('systems.components.addModel.toasts.error'));
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className={`!max-w-[900px] w-[90vw] h-[90vh] overflow-y-auto ${isDark ? "bg-[#0f1320] border-white/[0.08]" : ""}`}>
        <DialogHeader>
          <DialogTitle className={isDark ? "text-slate-100" : ""}>{t('systems.components.addModel.title')}</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <p className={sectionLabelCls}>{t('systems.components.addModel.sections.identification')}</p>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="col-span-1 sm:col-span-3">
                <Label className={labelCls}>{t('systems.components.addModel.fields.componentType')}</Label>
                <Select value={formData.model_category} onValueChange={handleCategoryChange}>
                  <SelectTrigger className={selectTriggerCls}><SelectValue placeholder={t('systems.components.addModel.placeholders.selectType')} /></SelectTrigger>
                  <SelectContent className={selectContentCls}>
                    <SelectItem value="AIRCRAFT">{t('systems.components.addModel.categoryOptions.aircraft')}</SelectItem>
                    <SelectItem value="DOCK">{t('systems.components.addModel.categoryOptions.dock')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="col-span-1 sm:col-span-3">
                <Label className={labelCls}>{t('systems.components.addModel.fields.subType')}</Label>
                <Select
                  value={formData.model_subtype}
                  onValueChange={v => handleChange('model_subtype', v)}
                  disabled={!formData.model_category}
                >
                  <SelectTrigger className={selectTriggerCls}>
                    <SelectValue placeholder={formData.model_category ? t('systems.components.addModel.placeholders.selectSubType') : t('systems.components.addModel.placeholders.selectTypeFirst')} />
                  </SelectTrigger>
                  <SelectContent className={selectContentCls}>
                    {subtypeOptions.map(opt => (
                      <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="col-span-1 sm:col-span-3">
                <Label className={labelCls}>{t('systems.components.addModel.fields.brand')}</Label>
                <Input className={inputCls} value={formData.manufacturer} onChange={(e) => handleChange('manufacturer', e.target.value)} required />
              </div>
              <div className="col-span-1 sm:col-span-3">
                <Label className={labelCls}>{t('systems.components.addModel.fields.serie')}</Label>
                <Input className={inputCls} value={formData.model_code} onChange={(e) => handleChange('model_code', e.target.value)} required />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 mt-3">
              <div className="col-span-1 sm:col-span-3">
                <Label className={labelCls}>{t('systems.components.addModel.fields.modelName')}</Label>
                <Input className={inputCls} value={formData.model_name} onChange={(e) => handleChange('model_name', e.target.value)} required />
              </div>
            </div>
          </div>

          <div>
            <p className={sectionLabelCls}>{t('systems.components.addModel.sections.classificationWeight')}</p>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="col-span-1 sm:col-span-4">
                <Label className={labelCls}>{t('systems.components.addModel.fields.version')}</Label>
                <Input className={inputCls} value={formData.version} onChange={(e) => handleChange('version', e.target.value)} />
              </div>
              <div className="col-span-1 sm:col-span-4">
                <Label className={labelCls}>{t('systems.components.addModel.fields.mtom')}</Label>
                <Input className={inputCls} type="number" step="0.01" min={0} value={formData.mtom} onChange={(e) => handleChange('mtom', e.target.value)} />
              </div>
              <div className="col-span-1 sm:col-span-4">
                <Label className={labelCls}>{t('systems.components.addModel.fields.weight')}</Label>
                <Input className={inputCls} type="number" step="0.01" value={formData.weight} onChange={(e) => handleChange('weight', e.target.value)} />
              </div>
            </div>
          </div>

          <div>
            <p className={sectionLabelCls}>{t('systems.components.addModel.sections.operatingConditions')}</p>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="col-span-1 sm:col-span-3">
                <Label className={labelCls}>{t('systems.components.addModel.fields.windMin')}</Label>
                <Input className={inputCls} type="number" step="0.1" value={formData.wind_min} onChange={(e) => handleChange('wind_min', e.target.value)} />
              </div>
              <div className="col-span-1 sm:col-span-3">
                <Label className={labelCls}>{t('systems.components.addModel.fields.windMax')}</Label>
                <Input className={inputCls} type="number" step="0.1" value={formData.wind_max} onChange={(e) => handleChange('wind_max', e.target.value)} />
              </div>
              <div className="col-span-1 sm:col-span-3">
                <Label className={labelCls}>{t('systems.components.addModel.fields.tempMin')}</Label>
                <Input className={inputCls} type="number" step="0.1" value={formData.temp_min} onChange={(e) => handleChange('temp_min', e.target.value)} />
              </div>
              <div className="col-span-1 sm:col-span-3">
                <Label className={labelCls}>{t('systems.components.addModel.fields.tempMax')}</Label>
                <Input className={inputCls} type="number" step="0.1" value={formData.temp_max} onChange={(e) => handleChange('temp_max', e.target.value)} />
              </div>
            </div>
          </div>

          <div>
            <p className={sectionLabelCls}>{t('systems.components.addModel.sections.performance')}</p>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="col-span-1 sm:col-span-3">
                <Label className={labelCls}>{t('systems.components.addModel.fields.enduranceMin')}</Label>
                <Input className={inputCls} type="number" value={formData.endurance_min} onChange={(e) => handleChange('endurance_min', e.target.value)} />
              </div>
              <div className="col-span-1 sm:col-span-3">
                <Label className={labelCls}>{t('systems.components.addModel.fields.enduranceMax')}</Label>
                <Input className={inputCls} type="number" value={formData.endurance_max} onChange={(e) => handleChange('endurance_max', e.target.value)} />
              </div>
              <div className="col-span-1 sm:col-span-3">
                <Label className={labelCls}>{t('systems.components.addModel.fields.maxSpeed')}</Label>
                <Input className={inputCls} type="number" value={formData.max_speed} onChange={(e) => handleChange('max_speed', e.target.value)} />
              </div>
              <div className="col-span-1 sm:col-span-3">
                <Label className={labelCls}>{t('systems.components.addModel.fields.maxAltitude')}</Label>
                <Input className={inputCls} type="number" value={formData.max_altitude} onChange={(e) => handleChange('max_altitude', e.target.value)} />
              </div>
            </div>
          </div>

          <div>
            <p className={sectionLabelCls}>{t('systems.components.common.maintenanceCycle.label')}</p>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="col-span-1 sm:col-span-3">
                <Label className={labelCls}>{t('systems.components.common.maintenanceCycle.cycleType')}</Label>
                <Select value={formData.maintenance_cycle} onValueChange={handleCycleChange}>
                  <SelectTrigger className={selectTriggerCls}><SelectValue placeholder={t('systems.components.common.select')} /></SelectTrigger>
                  <SelectContent className={selectContentCls}>
                    <SelectItem value="HOURS">{t('systems.components.common.maintenanceCycle.hours')}</SelectItem>
                    <SelectItem value="DAYS">{t('systems.components.common.maintenanceCycle.days')}</SelectItem>
                    <SelectItem value="FLIGHTS">{t('systems.components.common.maintenanceCycle.flights')}</SelectItem>
                    <SelectItem value="MIXED">{t('systems.components.common.maintenanceCycle.mixed')}</SelectItem>
                    <SelectItem value="NONE">{t('systems.components.common.maintenanceCycle.none')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {showHours && (
                <div className="col-span-1 sm:col-span-2">
                  <Label className={labelCls}>{t('systems.components.common.maintenanceCycle.hoursLimit')}</Label>
                  <Input className={inputCls} type="number" min={0} value={formData.maintenance_cycle_hour} onChange={(e) => { if (e.target.value === '' || Number(e.target.value) >= 0) handleChange('maintenance_cycle_hour', e.target.value); }} />
                </div>
              )}
              {showDays && (
                <div className="col-span-1 sm:col-span-2">
                  <Label className={labelCls}>{t('systems.components.common.maintenanceCycle.daysLimit')}</Label>
                  <Input className={inputCls} type="number" min={0} value={formData.maintenance_cycle_day} onChange={(e) => { if (e.target.value === '' || Number(e.target.value) >= 0) handleChange('maintenance_cycle_day', e.target.value); }} />
                </div>
              )}
              {showFlights && (
                <div className="col-span-1 sm:col-span-2">
                  <Label className={labelCls}>{t('systems.components.common.maintenanceCycle.flightsLimit')}</Label>
                  <Input className={inputCls} type="number" min={0} value={formData.maintenance_cycle_flight} onChange={(e) => { if (e.target.value === '' || Number(e.target.value) >= 0) handleChange('maintenance_cycle_flight', e.target.value); }} />
                </div>
              )}
            </div>
          </div>

          <div>
            <p className={sectionLabelCls}>{t('systems.components.addModel.sections.guaranteeNotes')}</p>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="col-span-1 sm:col-span-3">
                <Label className={labelCls}>{t('systems.components.addModel.fields.guaranteeYears')}</Label>
                <Input className={inputCls} type="number" step="0.1" value={formData.guarantee_years} onChange={(e) => handleChange('guarantee_years', e.target.value)} />
              </div>
              <div className="col-span-1 sm:col-span-3">
                <Label className={labelCls}>{t('systems.components.addModel.fields.maxFlightTime')}</Label>
                <Input className={inputCls} type="number" value={formData.max_flight_time} onChange={(e) => handleChange('max_flight_time', e.target.value)} />
              </div>
              <div className="col-span-1 sm:col-span-6">
                <Label className={labelCls}>{t('systems.components.addModel.fields.additionalSpecs')}</Label>
                <Textarea className={inputCls}
                  value={formData.specifications}
                  onChange={(e) => handleChange('specifications', e.target.value)}
                  rows={2}
                  placeholder={t('systems.components.addModel.placeholders.additionalNotes')}
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={onClose} className={isDark ? "border-white/[0.08] text-slate-300 hover:bg-white/[0.06]" : ""}>{t('systems.components.addModel.buttons.cancel')}</Button>
            <Button
              type="submit"
              className="bg-violet-600 hover:bg-violet-700"
              disabled={loading}
            >
              {loading ? t('systems.components.addModel.buttons.adding') : t('systems.components.addModel.buttons.addModel')}
            </Button>
          </div>

        </form>
      </DialogContent>
    </Dialog>
  );
}
