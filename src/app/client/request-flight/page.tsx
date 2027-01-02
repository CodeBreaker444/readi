'use client';

import AreaPicker from '@/components/client/AreaPicker';
import SystemSelect from '@/components/client/SystemSelect';
import { useTheme } from '@/components/useTheme';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { areaWaypoint, waypointSchema } from '@/lib/flight-request-area';
import type { LatLngTuple, OperationZones } from '@/lib/operation-zones';
import { cn } from '@/lib/utils';
import type { ClientSystem, ClientSystemSite } from '@/types/client-portal';
import axios from 'axios';
import { CheckCircle2, MapPin, Navigation, PlaneTakeoff, Send, User } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

const PRIORITY_OPTIONS = ['HIGH', 'MEDIUM', 'LOW'] as const;
type Priority = (typeof PRIORITY_OPTIONS)[number];

const MISSION_TYPE_OPTIONS = ['On Demand', 'Scheduled'] as const;

interface FormState {
  mission_type: string;
  target: string;
  start_datetime: string;
  priority: Priority | '';
  notes: string;
  operator: string;
  loc_highway: string;
  loc_carriageway: string;
  loc_km_start: string;
  loc_km_end: string;
  wp_lat: string;
  wp_lng: string;
  wp_alt: string;
}

const EMPTY_FORM: FormState = {
  mission_type: '',
  target: '',
  start_datetime: '',
  priority: '',
  notes: '',
  operator: '',
  loc_highway: '',
  loc_carriageway: '',
  loc_km_start: '',
  loc_km_end: '',
  wp_lat: '',
  wp_lng: '',
  wp_alt: '',
};

function SectionHeader({ icon, title, isDark }: { icon: React.ReactNode; title: string; isDark: boolean }) {
  return (
    <div
      className="flex items-center gap-2 pb-3 border-b border-dashed"
      style={{ borderColor: isDark ? 'rgba(255,255,255,0.08)' : '#e2e8f0' }}
    >
      <div className="w-7 h-7 rounded-md bg-violet-500/10 flex items-center justify-center shrink-0">
        {icon}
      </div>
      <p className={cn('text-sm font-semibold', isDark ? 'text-slate-100' : 'text-slate-800')}>{title}</p>
    </div>
  );
}

function FieldLabel({ label, required }: { label: string; required?: boolean }) {
  return (
    <label className="block text-xs font-medium mb-1.5 text-slate-500 uppercase tracking-wide">
      {label}
      {required && <span className="text-rose-500 ml-0.5">*</span>}
    </label>
  );
}

export default function RequestFlightPage() {
  const { isDark } = useTheme();
  const { t } = useTranslation();

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [wpMode, setWpMode] = useState<'point' | 'area'>('point');
  const [area, setArea] = useState<LatLngTuple[]>([]);
  const [systems, setSystems] = useState<ClientSystem[]>([]);
  const [systemId, setSystemId] = useState('');
  // Only the chosen system is marked on the map.
  const shownSystems = useMemo(
    () => systems.filter((s): s is ClientSystemSite => String(s.id) === systemId && s.lat !== null && s.lng !== null),
    [systems, systemId],
  );

  // Kept with its system id, so another system's zones are never shown while loading.
  const [loadedZones, setLoadedZones] = useState<{ systemId: string; zones: OperationZones } | null>(null);
  const shownZones = loadedZones?.systemId === systemId ? loadedZones.zones : undefined;

  useEffect(() => {
    if (!systemId) return;
    // A slow answer for a system chosen earlier must not replace the current one's zones.
    let stale = false;
    axios.get('/api/client-portal/request-flight', { params: { systemId } })
      .then(({ data }) => { if (!stale) setLoadedZones({ systemId, zones: data.zones }); })
      .catch(() => { if (!stale) toast.error(t('clientPortal.zonesLoadFailed', 'Could not load the zones of this system.')); });
    return () => { stale = true; };
  }, [systemId, t]);

  // The markers only help to place the area, so the form works without them.
  useEffect(() => {
    axios.get('/api/client-portal/request-flight')
      .then(({ data }) => {
        // A system with nothing to show on the map is not offered.
        setSystems(((data.systems ?? []) as ClientSystem[]).filter((s) => (s.lat !== null && s.lng !== null) || s.hasZones));
      })
      .catch(() => {});
  }, []);

  const areaAltitude = form.wp_alt !== '' ? Number(form.wp_alt) : undefined;
  // Why the drawn area cannot be sent yet; null when it can.
  const areaError = (() => {
    if (area.length < 3) return t('clientPortal.areaTooFew', 'Add at least 3 corners.');
    const result = waypointSchema.safeParse(areaWaypoint(area, areaAltitude));
    if (result.success) return null;
    const message = result.error.issues[0].message;
    if (message.includes('cross or touch')) return t('clientPortal.areaCrossing', 'The edges of the area cross or touch each other. Add the corners in order around the area.');
    if (message.includes('no area')) return t('clientPortal.areaEmpty', 'The area is too small.');
    return message;
  })();

  const inputBase = cn(
    'w-full rounded-lg border px-3 py-2.5 text-sm outline-none transition-colors',
    isDark
      ? 'bg-white/5 border-white/10 text-slate-100 placeholder-slate-500 focus:border-violet-500 focus:bg-white/[0.08]'
      : 'bg-white border-slate-200 text-slate-900 placeholder-slate-400 focus:border-violet-400 focus:ring-2 focus:ring-violet-100',
  );

  const set = (key: keyof FormState) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!form.mission_type.trim() && !form.target.trim()) {
      toast.error(t('clientPortal.requestValidation', 'Please fill in at least Mission Type or Target.'));
      return;
    }

    // Build localization object only if any field is filled
    const hasLoc = form.loc_highway || form.loc_carriageway || form.loc_km_start || form.loc_km_end;
    const localization = hasLoc
      ? {
          ...(form.loc_highway ? { highway: form.loc_highway.trim() } : {}),
          ...(form.loc_carriageway ? { carriageway: form.loc_carriageway.trim() } : {}),
          ...(form.loc_km_start !== '' ? { kmStart: Number(form.loc_km_start) } : {}),
          ...(form.loc_km_end !== '' ? { kmEnd: Number(form.loc_km_end) } : {}),
        }
      : undefined;

    // Never send an area request without the area the client chose to draw.
    if (wpMode === 'area' && areaError) {
      toast.error(areaError);
      return;
    }

    // Build waypoint object only if lat/lng are filled
    const hasWp = form.wp_lat !== '' && form.wp_lng !== '';
    const waypoint = wpMode === 'area'
      ? areaWaypoint(area, areaAltitude)
      : hasWp
      ? {
          coordinates: [
            Number(form.wp_lng),
            Number(form.wp_lat),
            form.wp_alt !== '' ? Number(form.wp_alt) : undefined,
          ].filter((v) => v !== undefined) as number[],
        }
      : undefined;

    setSubmitting(true);
    try {
      const { data } = await axios.post('/api/client-portal/request-flight', {
        mission_type: form.mission_type.trim() || undefined,
        target: form.target.trim() || undefined,
        // The input holds the device's local time; the account timezone of a client is not reliable.
        start_datetime: form.start_datetime ? new Date(form.start_datetime).toISOString() : undefined,
        priority: form.priority || undefined,
        notes: form.notes.trim() || undefined,
        operator: form.operator.trim() || undefined,
        localization,
        waypoint,
      });
      if (data?.status === 'REJECTED') {
        // Outside the operation zones of every system assigned to this client.
        toast.error(t('clientPortal.requestRejectedZone', 'Request rejected: the location is outside the operation zones of your systems.'), {
          description: data.reason,
          duration: 10000,
        });
        return;
      }
      setSubmitted(true);
      setForm(EMPTY_FORM);
      setWpMode('point');
      setArea([]);
    } catch (err: any) {
      toast.error(err.response?.data?.error ?? t('clientPortal.requestFailed', 'Failed to submit request'));
    } finally {
      setSubmitting(false);
    }
  };

  const priorityColor = (p: Priority) => {
    const selected = form.priority === p;
    if (p === 'HIGH')
      return selected
        ? 'bg-rose-500 border-rose-500 text-white'
        : isDark
        ? 'bg-white/5 border-white/10 text-slate-300 hover:border-rose-500/50'
        : 'bg-white border-slate-200 text-slate-600 hover:border-rose-300';
    if (p === 'MEDIUM')
      return selected
        ? 'bg-amber-500 border-amber-500 text-white'
        : isDark
        ? 'bg-white/5 border-white/10 text-slate-300 hover:border-amber-500/50'
        : 'bg-white border-slate-200 text-slate-600 hover:border-amber-300';
    return selected
      ? 'bg-emerald-500 border-emerald-500 text-white'
      : isDark
      ? 'bg-white/5 border-white/10 text-slate-300 hover:border-emerald-500/50'
      : 'bg-white border-slate-200 text-slate-600 hover:border-emerald-300';
  };

  const priorityLabel = (p: Priority) => {
    if (p === 'HIGH') return t('clientPortal.priorityHigh', 'High');
    if (p === 'MEDIUM') return t('clientPortal.priorityMedium', 'Medium');
    return t('clientPortal.priorityLow', 'Low');
  };

  return (
    <div className="flex flex-col min-h-screen">
      {/* Header */}
      <div
        className={cn(
          'sticky top-0 z-30 backdrop-blur-md transition-colors px-4 sm:px-6 py-4 mb-6',
          isDark
            ? 'bg-slate-900/80 border-b border-slate-800 text-slate-100'
            : 'bg-white/80 border-b border-slate-200 text-slate-900 shadow-[0_1px_3px_rgba(0,0,0,0.06)]',
        )}
      >
        <div className="flex items-center gap-3">
          <div className="w-1 h-6 rounded-full bg-violet-600 shrink-0" />
          <div>
            <h1 className={cn('font-semibold text-base tracking-tight', isDark ? 'text-slate-100' : 'text-slate-900')}>
              {t('clientPortal.requestFlightTitle', 'Request New Flight')}
            </h1>
            <p className={cn('text-xs', isDark ? 'text-slate-500' : 'text-slate-400')}>
              {t('clientPortal.requestFlightSubtitle', 'Submit a new flight request to the operations team')}
            </p>
          </div>
        </div>
      </div>

      <div className="flex-1 px-4 sm:px-6 pb-12 w-full">
        {submitted ? (
          <div
            className={cn(
              'rounded-2xl border p-10 flex flex-col items-center gap-4 text-center',
              isDark ? 'bg-[#1a1f2e] border-white/10' : 'bg-white border-slate-200 shadow-sm',
            )}
          >
            <div className="w-16 h-16 rounded-full bg-emerald-500/10 flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8 text-emerald-500" />
            </div>
            <div>
              <p className={cn('text-lg font-semibold', isDark ? 'text-slate-100' : 'text-slate-900')}>
                {t('clientPortal.requestSubmitted', 'Request Submitted!')}
              </p>
              <p className={cn('text-sm mt-1', isDark ? 'text-slate-400' : 'text-slate-500')}>
                {t(
                  'clientPortal.requestSubmittedDesc',
                  'Your flight request has been received. The operations team will review and respond shortly.',
                )}
              </p>
            </div>
            <button
              onClick={() => setSubmitted(false)}
              className="cursor-pointer mt-2 px-5 py-2 rounded-lg bg-violet-600 text-white text-sm font-medium hover:bg-violet-700 transition-colors"
            >
              {t('clientPortal.requestAnother', 'Request Another Flight')}
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* ── Flight Details ── */}
            <div
              className={cn(
                'rounded-2xl border p-6 space-y-5',
                isDark ? 'bg-[#1a1f2e] border-white/10' : 'bg-white border-slate-200 shadow-sm',
              )}
            >
              <SectionHeader
                icon={<PlaneTakeoff className="w-4 h-4 text-violet-500" />}
                title={t('clientPortal.flightDetails', 'Flight Details')}
                isDark={isDark}
              />

              <div>
                <FieldLabel label={t('clientPortal.fieldMissionType', 'Mission Type')} required />
                <Select
                  value={form.mission_type}
                  onValueChange={(value) => setForm((f) => ({ ...f, mission_type: value }))}
                >
                  <SelectTrigger className={cn(inputBase, 'w-full')}>
                    <SelectValue placeholder={t('clientPortal.missionTypePlaceholder', 'Select mission type')} />
                  </SelectTrigger>
                  <SelectContent className={isDark ? 'bg-[#1a1f2e] border-white/10 text-slate-100' : ''}>
                    {MISSION_TYPE_OPTIONS.map((opt) => (
                      <SelectItem key={opt} value={opt}>
                        {opt}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <FieldLabel label={t('clientPortal.fieldTarget', 'Target / Area')} />
                <input
                  type="text"
                  value={form.target}
                  onChange={set('target')}
                  placeholder={t('clientPortal.targetPlaceholder', 'e.g. Emergency, point of interest, specific event')}
                  className={inputBase}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <FieldLabel label={t('clientPortal.fieldStartDatetime', 'Preferred Start Time')} />
                  <input
                    type="datetime-local"
                    value={form.start_datetime}
                    onChange={set('start_datetime')}
                    className={cn(inputBase, isDark ? '[color-scheme:dark]' : '')}
                  />
                </div>
                <div>
                  <FieldLabel label={t('clientPortal.fieldPriority', 'Priority')} />
                  <div className="flex gap-1.5 h-[42px]">
                    {PRIORITY_OPTIONS.map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setForm((f) => ({ ...f, priority: f.priority === p ? '' : p }))}
                        className={cn(
                          'cursor-pointer flex-1 rounded-lg border text-xs font-medium transition-colors',
                          priorityColor(p),
                        )}
                      >
                        {priorityLabel(p)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <FieldLabel label={t('clientPortal.fieldNotes', 'Notes')} />
                <textarea
                  value={form.notes}
                  onChange={set('notes')}
                  rows={3}
                  placeholder={t('clientPortal.notesPlaceholder', 'Any additional information or special requirements…')}
                  className={cn(inputBase, 'resize-none')}
                />
              </div>
            </div>

            {/* ── Operator ── */}
            <div
              className={cn(
                'rounded-2xl border p-6 space-y-5',
                isDark ? 'bg-[#1a1f2e] border-white/10' : 'bg-white border-slate-200 shadow-sm',
              )}
            >
              <SectionHeader
                icon={<User className="w-4 h-4 text-violet-500" />}
                title={t('clientPortal.operatorSection', 'Operator')}
                isDark={isDark}
              />
              <div>
                <FieldLabel label={t('clientPortal.fieldOperator', 'Operator Name')} />
                <input
                  type="text"
                  value={form.operator}
                  onChange={set('operator')}
                  placeholder={t('clientPortal.operatorPlaceholder', 'Company or person responsible for this request')}
                  className={inputBase}
                />
              </div>
            </div>

            {/* ── Localization ── */}
            <div
              className={cn(
                'rounded-2xl border p-6 space-y-5',
                isDark ? 'bg-[#1a1f2e] border-white/10' : 'bg-white border-slate-200 shadow-sm',
              )}
            >
              <SectionHeader
                icon={<MapPin className="w-4 h-4 text-violet-500" />}
                title={t('clientPortal.localizationSection', 'Localization')}
                isDark={isDark}
              />

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <FieldLabel label={t('clientPortal.fieldHighway', 'Position')} />
                  <input
                    type="text"
                    value={form.loc_highway}
                    onChange={set('loc_highway')}
                    placeholder="e.g. A1, M25"
                    className={inputBase}
                  />
                </div>
                <div>
                  <FieldLabel label={t('clientPortal.fieldCarriageway', 'Direction')} />
                  <input
                    type="text"
                    value={form.loc_carriageway}
                    onChange={set('loc_carriageway')}
                    placeholder="e.g. North, South"
                    className={inputBase}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <FieldLabel label={t('clientPortal.fieldKmStart', 'Starting point')} />
                  <input
                    type="number"
                    value={form.loc_km_start}
                    onChange={set('loc_km_start')}
                    placeholder="0"
                    className={inputBase}
                  />
                </div>
                <div>
                  <FieldLabel label={t('clientPortal.fieldKmEnd', 'Ending point')} />
                  <input
                    type="number"
                    value={form.loc_km_end}
                    onChange={set('loc_km_end')}
                    placeholder="0"
                    className={inputBase}
                  />
                </div>
              </div>
            </div>

            {/* ── Waypoint ── */}
            <div
              className={cn(
                'rounded-2xl border p-6 space-y-5',
                isDark ? 'bg-[#1a1f2e] border-white/10' : 'bg-white border-slate-200 shadow-sm',
              )}
            >
              <SectionHeader
                icon={<Navigation className="w-4 h-4 text-violet-500" />}
                title={t('clientPortal.waypointSection', 'Waypoint')}
                isDark={isDark}
              />

              <div className="flex gap-1.5" role="group" aria-label={t('clientPortal.waypointSection', 'Waypoint')}>
                {(['point', 'area'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={wpMode === mode}
                    onClick={() => setWpMode(mode)}
                    className={cn(
                      'cursor-pointer rounded-lg border px-4 py-1.5 text-xs font-medium transition-colors',
                      wpMode === mode
                        ? 'bg-violet-600 border-violet-600 text-white'
                        : isDark ? 'bg-white/5 border-white/10 text-slate-300' : 'bg-white border-slate-200 text-slate-600',
                    )}
                  >
                    {mode === 'point' ? t('clientPortal.waypointPoint', 'Point') : t('clientPortal.waypointArea', 'Area')}
                  </button>
                ))}
              </div>

              {wpMode === 'area' && (
                <>
                  {systems.length > 0 && (
                    <div>
                      <FieldLabel label={t('clientPortal.fieldSystem', 'System')} />
                      <SystemSelect systems={systems} value={systemId} onChange={setSystemId} className={inputBase} isDark={isDark} />
                    </div>
                  )}
                  <AreaPicker corners={area} onChange={setArea} systems={shownSystems} zones={shownZones} isDark={isDark} />
                  <div>
                    <FieldLabel label={t('clientPortal.fieldAltitude', 'Altitude (m)')} />
                    <input type="number" step="any" value={form.wp_alt} onChange={set('wp_alt')} placeholder="e.g. 120" className={inputBase} />
                  </div>
                  {area.length > 0 && areaError && <p role="alert" className="text-xs text-rose-500">{areaError}</p>}
                </>
              )}

              {wpMode === 'point' && (
              <>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <FieldLabel label={t('clientPortal.fieldLatitude', 'Latitude')} />
                  <input
                    type="number"
                    step="any"
                    value={form.wp_lat}
                    onChange={set('wp_lat')}
                    placeholder="e.g. 41.9028"
                    className={inputBase}
                  />
                </div>
                <div>
                  <FieldLabel label={t('clientPortal.fieldLongitude', 'Longitude')} />
                  <input
                    type="number"
                    step="any"
                    value={form.wp_lng}
                    onChange={set('wp_lng')}
                    placeholder="e.g. 12.4964"
                    className={inputBase}
                  />
                </div>
                <div>
                  <FieldLabel label={t('clientPortal.fieldAltitude', 'Altitude (m)')} />
                  <input
                    type="number"
                    step="any"
                    value={form.wp_alt}
                    onChange={set('wp_alt')}
                    placeholder="e.g. 120"
                    className={inputBase}
                  />
                </div>
              </div>

              {form.wp_lat !== '' && form.wp_lng !== '' && (
                <div
                  className={cn(
                    'flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-mono',
                    isDark ? 'bg-white/5 text-slate-400' : 'bg-slate-50 text-slate-500',
                  )}
                >
                  <Navigation className="w-3 h-3 text-violet-400 shrink-0" />
                  <span>
                    {Number(form.wp_lat).toFixed(6)}, {Number(form.wp_lng).toFixed(6)}
                    {form.wp_alt !== '' ? ` · alt ${form.wp_alt} m` : ''}
                  </span>
                </div>
              )}
              </>
              )}
            </div>

            {/* Submit */}
            <button
              type="submit"
              disabled={submitting}
              className={cn(
                'w-full flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-semibold transition-all',
                submitting
                  ? 'bg-violet-500/50 text-white/60 cursor-not-allowed'
                  : 'cursor-pointer bg-violet-600 hover:bg-violet-700 text-white shadow-lg shadow-violet-500/20',
              )}
            >
              {submitting ? (
                <>
                  <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                  {t('clientPortal.submitting', 'Submitting…')}
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  {t('clientPortal.submitRequest', 'Submit Flight Request')}
                </>
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
