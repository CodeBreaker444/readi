'use client';

import {
  LEAFLET_TILE_ATTRIBUTION,
  LEAFLET_TILE_BASE_MAX_NATIVE_ZOOM,
  LEAFLET_TILE_DARK,
  LEAFLET_TILE_DARK_LABELS,
  LEAFLET_TILE_LIGHT,
  LEAFLET_TILE_LIGHT_LABELS,
  LEAFLET_TILE_MAX_ZOOM,
  LEAFLET_TILE_SATELLITE,
  LEAFLET_TILE_SATELLITE_ATTRIBUTION,
  LEAFLET_TILE_SATELLITE_LABELS,
} from '@/lib/leaflet-tiles';
import {
  boundsOf,
  buildZonesKmz,
  KIND_LABEL,
  LatLngTuple,
  MAX_TOTAL_POINTS,
  minPointsFor,
  MAX_ZONES,
  countPoints,
  newZoneId,
  nextZoneName,
  OperationZone,
  OperationZones,
  parseKmlOrKmzFile,
  PERIMETER_COLOR,
  ZONE_COLORS,
  zoneColor,
  ZoneKind,
  ZoneShape,
} from '@/lib/operation-zones';
import { renderZoneLayers } from '@/lib/operation-zones-leaflet';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Check, Download, Eraser, Fence, Layers, Maximize2, MapPin, Pentagon, Route, Trash2, Undo2, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ZoneLegend } from './ZoneLegend';

export interface OperationZonesEditorProps {
  value: OperationZones;
  onChange: (value: OperationZones) => void;
  isDark?: boolean;
  /** Where to centre the map while there are no zones yet (the system's base). */
  focus?: { lat: number; lng: number } | null;
  height?: number;
  /** System code, used in the exported file's name. */
  exportName?: string;
}

type DrawMode = { type: 'zone'; shape: ZoneShape } | { type: 'perimeter' } | null;
type Basemap = 'satellite' | 'map';

const PIN_ICON = L.divIcon({
  html: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 36" width="26" height="39" style="filter:drop-shadow(0 1px 2px rgba(0,0,0,.6))">
    <path d="M12 0C5.373 0 0 5.373 0 12c0 8.25 12 24 12 24s12-15.75 12-24C24 5.373 18.627 0 12 0z" fill="#8b5cf6" stroke="#fff" stroke-width="1.5"/>
    <circle cx="12" cy="12" r="5" fill="white"/>
  </svg>`,
  className: '',
  iconSize: [26, 39],
  iconAnchor: [13, 39],
});

const DEFAULT_CENTER: [number, number] = [41.9, 12.5];
const KINDS: ZoneKind[] = ['green', 'red', 'unsurveyed', 'mission'];

/** Icon badge showing a zone's shape (area / line / pin), tinted with the zone's colour. */
function ShapeBadge({ shape, color, label }: { shape: ZoneShape | 'perimeter'; color: string; label: string }) {
  const Icon = shape === 'line' ? Route : shape === 'point' ? MapPin : shape === 'perimeter' ? Fence : Pentagon;
  return (
    <span title={label} aria-label={label} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border"
      style={{ color, background: `${color}22`, borderColor: `${color}66` }}>
      <Icon className="h-4 w-4" />
    </span>
  );
}

export default function OperationZonesEditorInner({ value, onChange, isDark = false, focus = null, height = 460, exportName }: OperationZonesEditorProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseRef = useRef<L.TileLayer[]>([]);
  const zoneGroupRef = useRef<L.LayerGroup | null>(null);
  const draftGroupRef = useRef<L.LayerGroup | null>(null);
  const vertexGroupRef = useRef<L.LayerGroup | null>(null);
  const rubberRef = useRef<L.Polyline | null>(null);
  const locationMarkerRef = useRef<L.Marker | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const [basemap, setBasemap] = useState<Basemap>('satellite');
  const [mode, setMode] = useState<DrawMode>(null);
  const [kind, setKind] = useState<ZoneKind>('green');
  /** Colour taken from an imported file; when set it overrides the type's colour for new/changed zones. */
  const [fileColor, setFileColor] = useState<string | undefined>(undefined);
  const [draft, setDraft] = useState<LatLngTuple[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  // Map event handlers are bound once, so they read the latest state through refs.
  const modeRef = useRef(mode);
  const draftRef = useRef(draft);
  const valueRef = useRef(value);
  const kindRef = useRef(kind);
  const fileColorRef = useRef(fileColor);
  modeRef.current = mode;
  draftRef.current = draft;
  valueRef.current = value;
  kindRef.current = kind;
  fileColorRef.current = fileColor;

  // Distinct colours that came from imported files (differing from the type colours), offered as extra choices.
  const fileColors: { color: string; kind: ZoneKind; names: string[] }[] = [];
  for (const z of value.zones) {
    if (!z.color || z.color.toLowerCase() === ZONE_COLORS[z.kind].toLowerCase()) continue;
    const hit = fileColors.find((c) => c.color.toLowerCase() === z.color!.toLowerCase());
    if (hit) { if (z.name && !hit.names.includes(z.name)) hit.names.push(z.name); }
    else fileColors.push({ color: z.color, kind: z.kind, names: z.name ? [z.name] : [] });
  }
  const pickKind = (k: ZoneKind) => { setKind(k); setFileColor(undefined); if (selectedId && selectedId !== 'perimeter' && !drawing) patchZone(selectedId, { kind: k, color: undefined }); };
  const pickFileColor = (c: { color: string; kind: ZoneKind }) => { setKind(c.kind); setFileColor(c.color); if (selectedId && selectedId !== 'perimeter' && !drawing) patchZone(selectedId, { kind: c.kind, color: c.color }); };
  const minPoints = mode?.type === 'zone' ? minPointsFor(mode.shape) : 3;

  // ── Map init ──
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const zones = valueRef.current;
    const b = boundsOf(zones);
    const map = L.map(containerRef.current, {
      center: focus ? [focus.lat, focus.lng] : DEFAULT_CENTER,
      zoom: focus ? 16 : 4,
      maxZoom: LEAFLET_TILE_MAX_ZOOM,
      zoomControl: true,
    });
    zoneGroupRef.current = L.layerGroup().addTo(map);
    vertexGroupRef.current = L.layerGroup().addTo(map);
    draftGroupRef.current = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (!modeRef.current) return;
      const { lat, lng } = e.latlng.wrap();
      const p: LatLngTuple = [Number(lat.toFixed(6)), Number(lng.toFixed(6))];
      const m = modeRef.current;
      if (m.type === 'zone' && m.shape === 'point') { addPinRef.current(p); return; }
      // A double-click fires two clicks on the same spot; keep one point.
      setDraft((prev) => (prev.length && prev[prev.length - 1][0] === p[0] && prev[prev.length - 1][1] === p[1] ? prev : [...prev, p]));
    });
    map.on('mousemove', (e: L.LeafletMouseEvent) => {
      const pts = draftRef.current;
      if (!modeRef.current || pts.length === 0) return;
      const last = pts[pts.length - 1];
      if (!rubberRef.current) {
        rubberRef.current = L.polyline([last, e.latlng], { color: '#fff', weight: 2, dashArray: '4 4', interactive: false }).addTo(draftGroupRef.current!);
      } else {
        rubberRef.current.setLatLngs([last, e.latlng]);
      }
    });

    mapRef.current = map;
    if (b) map.fitBounds(focus ? [[Math.min(b[0][0], focus.lat), Math.min(b[0][1], focus.lng)], [Math.max(b[1][0], focus.lat), Math.max(b[1][1], focus.lng)]] : b, { padding: [24, 24], maxZoom: 18 });
    // The editor usually mounts inside an animating dialog/tab.
    const timer = setTimeout(() => map.invalidateSize(), 250);
    return () => { clearTimeout(timer); map.remove(); mapRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── System location pin ──
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    locationMarkerRef.current?.remove();
    locationMarkerRef.current = null;
    if (!focus || !Number.isFinite(focus.lat) || !Number.isFinite(focus.lng)) return;
    locationMarkerRef.current = L.marker([focus.lat, focus.lng], { icon: PIN_ICON, interactive: true, keyboard: false, bubblingMouseEvents: true, zIndexOffset: 1000 })
      .bindTooltip(t('systems.zones.systemLocation', 'System location'), { direction: 'top', offset: [0, -36] })
      .addTo(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.lat, focus?.lng]);

  // ── Basemap (satellite by default) ──
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    baseRef.current.forEach((l) => l.remove());
    const layers: L.TileLayer[] = basemap === 'satellite'
      ? [
          L.tileLayer(LEAFLET_TILE_SATELLITE, { attribution: LEAFLET_TILE_SATELLITE_ATTRIBUTION, maxZoom: LEAFLET_TILE_MAX_ZOOM, maxNativeZoom: 19 }),
          L.tileLayer(LEAFLET_TILE_SATELLITE_LABELS, { maxZoom: LEAFLET_TILE_MAX_ZOOM, maxNativeZoom: 19 }),
        ]
      : [
          L.tileLayer(isDark ? LEAFLET_TILE_DARK : LEAFLET_TILE_LIGHT, { attribution: LEAFLET_TILE_ATTRIBUTION, maxZoom: LEAFLET_TILE_MAX_ZOOM, maxNativeZoom: LEAFLET_TILE_BASE_MAX_NATIVE_ZOOM }),
          L.tileLayer(isDark ? LEAFLET_TILE_DARK_LABELS : LEAFLET_TILE_LIGHT_LABELS, { maxZoom: LEAFLET_TILE_MAX_ZOOM, maxNativeZoom: LEAFLET_TILE_BASE_MAX_NATIVE_ZOOM }),
        ];
    layers.forEach((l) => { l.addTo(map); l.bringToBack(); });
    baseRef.current = layers;
  }, [basemap, isDark]);

  // ── Saved zones ──
  useEffect(() => {
    const group = zoneGroupRef.current;
    if (!group) return;
    renderZoneLayers(L, group, value, {
      interactive: !mode,
      selectedId,
      onSelect: (id) => setSelectedId(id),
    });
  }, [value, selectedId, mode]);

  // ── Vertex handles for the selected zone ──
  useEffect(() => {
    const group = vertexGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (mode || !selectedId) return;
    const isPerimeter = selectedId === 'perimeter';
    const zone = isPerimeter ? null : value.zones.find((z) => z.id === selectedId);
    const pts = isPerimeter ? value.perimeter?.points : zone?.points;
    if (!pts) return;
    const color = isPerimeter ? PERIMETER_COLOR : zoneColor(zone!);
    const min = isPerimeter ? 3 : minPointsFor(zone!.shape);

    pts.forEach((p, i) => {
      const m = L.marker(p, {
        draggable: true,
        icon: L.divIcon({
          className: '',
          html: `<div style="width:12px;height:12px;border-radius:50%;background:#fff;border:3px solid ${color};box-shadow:0 0 2px #000"></div>`,
          iconSize: [12, 12],
          iconAnchor: [6, 6],
        }),
      });
      const apply = (next: LatLngTuple[]) => {
        const v = valueRef.current;
        if (isPerimeter) onChange({ ...v, perimeter: v.perimeter ? { ...v.perimeter, points: next } : null });
        else onChange({ ...v, zones: v.zones.map((z) => (z.id === selectedId ? { ...z, points: next } : z)) });
      };
      m.on('dragend', () => {
        const ll = m.getLatLng().wrap();
        apply(pts.map((q, j) => (j === i ? [Number(ll.lat.toFixed(6)), Number(ll.lng.toFixed(6))] as LatLngTuple : q)));
      });
      m.on('contextmenu', () => { if (pts.length > min) apply(pts.filter((_, j) => j !== i)); });
      m.bindTooltip(t('systems.zones.vertexHint', 'Drag to move · right-click to remove'), { direction: 'top', offset: [0, -8] });
      m.addTo(group);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, selectedId, mode]);

  // ── Draft shape while drawing ──
  useEffect(() => {
    const group = draftGroupRef.current;
    if (!group) return;
    group.clearLayers();
    rubberRef.current = null;
    if (!mode || draft.length === 0) return;
    const color = mode.type === 'perimeter' ? PERIMETER_COLOR : (fileColor ?? ZONE_COLORS[kind]);
    const style: L.PathOptions = { color, weight: 3, fillColor: color, fillOpacity: 0.2, interactive: false, dashArray: mode.type === 'perimeter' ? '10 6' : undefined };
    const closed = mode.type === 'perimeter' || mode.shape === 'polygon';
    (closed && draft.length >= 3 ? L.polygon(draft, style) : L.polyline(draft, style)).addTo(group);
    draft.forEach((p) => L.circleMarker(p, { radius: 5, color, fillColor: '#fff', fillOpacity: 1, weight: 2, interactive: false }).addTo(group));
  }, [draft, mode, kind, fileColor]);

  // Crosshair + no double-click zoom while drawing.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getContainer().style.cursor = mode ? 'crosshair' : '';
    if (mode) map.doubleClickZoom.disable(); else map.doubleClickZoom.enable();
  }, [mode]);

  const startDraw = (next: DrawMode) => {
    setSelectedId(null);
    setDraft([]);
    setMode(next);
  };
  const cancelDraw = () => { setMode(null); setDraft([]); };

  const finishDraw = () => {
    if (!mode || draft.length < minPoints) return;
    if (mode.type === 'perimeter') {
      if (value.perimeter) toast.info(t('systems.zones.perimeterReplaced', 'Previous perimeter replaced (a system has one perimeter)'));
      onChange({ ...value, perimeter: { name: value.perimeter?.name || t('systems.zones.perimeter', 'Operational perimeter'), points: draft } });
      setSelectedId('perimeter');
    } else {
      if (value.zones.length >= MAX_ZONES) { toast.error(t('systems.zones.tooMany', 'Too many zones')); return; }
      const zone: OperationZone = { id: newZoneId(), name: nextZoneName(value.zones, kind), kind, shape: mode.shape, points: draft, ...(fileColor ? { color: fileColor } : {}) };
      onChange({ ...value, zones: [...value.zones, zone] });
      setSelectedId(zone.id);
    }
    cancelDraw();
  };

  // Enter finishes, Escape cancels. Captured on window so Escape doesn't also close the surrounding dialog.
  const addPin = (p: LatLngTuple) => {
    const v = valueRef.current;
    if (v.zones.length >= MAX_ZONES) { toast.error(t('systems.zones.tooMany', 'Too many zones')); return; }
    const zone: OperationZone = { id: newZoneId(), name: nextZoneName(v.zones, kindRef.current), kind: kindRef.current, shape: 'point', points: [p], ...(fileColorRef.current ? { color: fileColorRef.current } : {}) };
    onChange({ ...v, zones: [...v.zones, zone] });
    setSelectedId(zone.id);
    setMode(null);
    setDraft([]);
  };
  const addPinRef = useRef(addPin);
  addPinRef.current = addPin;

  const finishRef = useRef(finishDraw);
  finishRef.current = finishDraw;
  useEffect(() => {
    if (!mode) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setMode(null); setDraft([]); }
      else if (e.key === 'Enter' && tag !== 'INPUT' && tag !== 'SELECT') { e.preventDefault(); finishRef.current(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [mode]);

  // Two-step clear: the first click arms the button for a few seconds, the second one clears everything.
  useEffect(() => {
    if (!confirmClear) return;
    const timer = setTimeout(() => setConfirmClear(false), 3000);
    return () => clearTimeout(timer);
  }, [confirmClear]);

  const clearAll = () => {
    if (!confirmClear) { setConfirmClear(true); return; }
    setConfirmClear(false);
    cancelDraw();
    setSelectedId(null);
    onChange({ zones: [], perimeter: null });
    toast.success(t('systems.zones.cleared', 'All zones cleared'));
  };

  const fitAll = () => {
    const b = boundsOf(value);
    if (b && mapRef.current) mapRef.current.fitBounds(b, { padding: [24, 24], maxZoom: 18 });
  };

  const focusItem = (id: string) => {
    setSelectedId(id);
    const pts = id === 'perimeter' ? value.perimeter?.points : value.zones.find((z) => z.id === id)?.points;
    if (pts && mapRef.current) mapRef.current.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 18 });
  };

  const patchZone = (id: string, patch: Partial<OperationZone>) =>
    // Changing the type drops the colour that came from an imported file, so the new type's colour shows.
    onChange({ ...value, zones: value.zones.map((z) => (z.id === id ? { ...z, ...patch, ...(patch.kind && patch.kind !== z.kind && !('color' in patch) ? { color: undefined } : {}) } : z)) });

  const removeItem = (id: string) => {
    if (id === 'perimeter') onChange({ ...value, perimeter: null });
    else onChange({ ...value, zones: value.zones.filter((z) => z.id !== id) });
    if (selectedId === id) setSelectedId(null);
  };

  const handleImport = async (file: File | undefined) => {
    if (!file) return;
    try {
      const res = await parseKmlOrKmzFile(file);
      if (res.zones.length === 0 && !res.perimeter) {
        toast.error(t('systems.zones.importEmpty', 'No lines or polygons found in this file'));
        return;
      }
      const room = Math.max(0, MAX_ZONES - value.zones.length);
      let budget = MAX_TOTAL_POINTS - countPoints(value) - (res.perimeter?.points.length ?? 0);
      const zones: OperationZone[] = [];
      for (const z of res.zones.slice(0, room)) {
        if (budget < z.points.length) break;
        budget -= z.points.length;
        zones.push(z);
      }
      const next: OperationZones = {
        zones: [...value.zones, ...zones],
        perimeter: res.perimeter ?? value.perimeter,
      };
      onChange(next);
      const b = boundsOf({ zones, perimeter: res.perimeter });
      if (b && mapRef.current) mapRef.current.fitBounds(b, { padding: [24, 24], maxZoom: 18 });
      toast.success(
        t('systems.zones.importDone', '{{count}} zones imported', { count: zones.length }) +
        ` (${t('systems.zones.importBreakdown', '{{areas}} areas · {{lines}} lines · {{pins}} pins', { areas: zones.filter((z) => z.shape === 'polygon').length, lines: zones.filter((z) => z.shape === 'line').length, pins: zones.filter((z) => z.shape === 'point').length })})` +
        (res.perimeter ? t('systems.zones.importPerimeter', ' + perimeter') : '') +
        (res.skipped ? ` · ${t('systems.zones.importSkipped', '{{count}} skipped (no line/polygon)', { count: res.skipped })}` : ''),
      );
      if (zones.length < res.zones.length) toast.warning(t('systems.zones.tooMany', 'Too many zones') + ` (max ${MAX_ZONES})`);
    } catch (err) {
      toast.error(t('systems.zones.importFailed', 'Could not read this KML/KMZ file') + (err instanceof Error && err.message ? `: ${err.message}` : ''));
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleExport = async () => {
    try {
      const url = URL.createObjectURL(await buildZonesKmz(value));
      const link = document.createElement('a');
      link.href = url;
      const code = exportName?.trim().replace(/[^\p{L}\p{N}._-]+/gu, '_');
      link.download = `geofence${code ? `-${code}` : ''}.kmz`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error(t('systems.zones.exportFailed', 'Could not export the KMZ file'));
    }
  };

  const border = isDark ? 'border-white/[0.08]' : 'border-gray-200';
  const btn = `inline-flex h-8 w-8 items-center justify-center rounded-md border text-xs transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${
    isDark ? 'border-white/[0.08] bg-white/[0.06] text-slate-200 hover:bg-white/[0.10]' : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
  }`;
  const btnOn = 'border-violet-500! bg-violet-600! text-white!';
  const stopEnter = (e: React.KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLElement).blur(); } };
  const fieldCls = `h-7 rounded border px-2 text-xs outline-none focus:ring-2 focus:ring-violet-500/30 ${
    isDark ? 'bg-white/[0.06] border-white/[0.08] text-slate-200' : 'bg-gray-50 border-gray-200 text-gray-900'
  }`;
  const muted = isDark ? 'text-slate-400' : 'text-gray-500';

  const drawing = mode !== null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" title={t('systems.zones.drawPolygon', 'Draw polygon zone')} aria-label={t('systems.zones.drawPolygon', 'Draw polygon zone')}
          className={`${btn} ${mode?.type === 'zone' && mode.shape === 'polygon' ? btnOn : ''}`} onClick={() => startDraw({ type: 'zone', shape: 'polygon' })}>
          <Pentagon className="h-4 w-4" />
        </button>
        <button type="button" title={t('systems.zones.drawLine', 'Draw line zone')} aria-label={t('systems.zones.drawLine', 'Draw line zone')}
          className={`${btn} ${mode?.type === 'zone' && mode.shape === 'line' ? btnOn : ''}`} onClick={() => startDraw({ type: 'zone', shape: 'line' })}>
          <Route className="h-4 w-4" />
        </button>
        <button type="button" title={t('systems.zones.drawPin', 'Add pin')} aria-label={t('systems.zones.drawPin', 'Add pin')}
          className={`${btn} ${mode?.type === 'zone' && mode.shape === 'point' ? btnOn : ''}`} onClick={() => startDraw({ type: 'zone', shape: 'point' })}>
          <MapPin className="h-4 w-4" />
        </button>
        <button type="button" title={t('systems.zones.drawPerimeter', 'Draw operational perimeter')} aria-label={t('systems.zones.drawPerimeter', 'Draw operational perimeter')}
          className={`${btn} ${mode?.type === 'perimeter' ? btnOn : ''}`} onClick={() => startDraw({ type: 'perimeter' })}>
          <Fence className="h-4 w-4" />
        </button>

        <span className={`mx-1 h-5 w-px ${isDark ? 'bg-white/[0.10]' : 'bg-gray-300'}`} />

        {KINDS.map((k) => (
          <button key={k} type="button" title={KIND_LABEL[k]} aria-label={KIND_LABEL[k]} aria-pressed={kind === k && !fileColor}
            onClick={() => pickKind(k)}
            className={`h-6 w-6 cursor-pointer rounded-full border-2 transition-transform ${kind === k && !fileColor ? 'scale-110 ring-2 ring-violet-500 ring-offset-1' : 'opacity-70 hover:opacity-100'} ${isDark ? 'ring-offset-[#0f1320] border-white/[0.08]' : 'border-white'}`}
            style={{ background: ZONE_COLORS[k] }} />
        ))}
        {fileColors.length > 0 && (
          <>
            <span className={`mx-0.5 h-5 w-px ${isDark ? 'bg-white/[0.10]' : 'bg-gray-300'}`} />
            <span className={`flex items-center gap-1 rounded-full border px-1.5 py-0.5 ${isDark ? 'border-white/[0.08] bg-white/[0.06]' : 'border-gray-200 bg-white'}`}
              title={t('systems.zones.fileColors', 'Colours from the imported file')}>
              {fileColors.map((c) => {
                const label = `${t('systems.zones.fileColor', 'Imported colour')}: ${c.names.slice(0, 4).join(', ')}`;
                return (
                  <button key={c.color} type="button" title={label} aria-label={label} aria-pressed={fileColor === c.color}
                    onClick={() => pickFileColor(c)}
                    className={`h-5 w-5 cursor-pointer rounded-full border-2 transition-transform ${fileColor === c.color ? 'scale-110 ring-2 ring-violet-500 ring-offset-1' : 'opacity-80 hover:opacity-100'} ${isDark ? 'ring-offset-[#0f1320] border-white/[0.08]' : 'border-white shadow-sm'}`}
                    style={{ background: c.color }} />
                );
              })}
            </span>
          </>
        )}

        <span className={`mx-1 h-5 w-px ${isDark ? 'bg-white/[0.10]' : 'bg-gray-300'}`} />

        <button type="button" className={btn} disabled={!drawing || draft.length === 0} onClick={() => setDraft((d) => d.slice(0, -1))}
          title={t('systems.zones.undoPoint', 'Undo last point')} aria-label={t('systems.zones.undoPoint', 'Undo last point')}>
          <Undo2 className="h-4 w-4" />
        </button>
        <button type="button" className={`${btn} ${drawing && draft.length >= minPoints ? 'border-green-500! text-green-500!' : ''}`} disabled={!drawing || draft.length < minPoints} onClick={finishDraw}
          title={t('systems.zones.finish', 'Finish shape (Enter)')} aria-label={t('systems.zones.finish', 'Finish shape (Enter)')}>
          <Check className="h-4 w-4" />
        </button>
        <button type="button" className={btn} disabled={!drawing} onClick={cancelDraw}
          title={t('systems.zones.cancel', 'Cancel drawing (Esc)')} aria-label={t('systems.zones.cancel', 'Cancel drawing (Esc)')}>
          <X className="h-4 w-4" />
        </button>

        <span className="flex-1" />

        <button type="button" disabled={value.zones.length === 0 && !value.perimeter} onClick={clearAll}
          title={t('systems.zones.clearAll', 'Clear all zones from the map')}
          className={`${btn} w-auto gap-1.5 px-2.5 ${confirmClear ? 'border-red-500! bg-red-600! text-white! hover:bg-red-500!' : 'text-red-500!'}`}>
          <Eraser className="h-4 w-4" />
          <span>{confirmClear ? t('systems.zones.clearConfirm', 'Click again to confirm') : t('systems.zones.clear', 'Clear all')}</span>
        </button>
        <input ref={fileRef} type="file" accept=".kmz,.kml" className="hidden" onChange={(e) => handleImport(e.target.files?.[0])} />
        <button type="button" className={`${btn} w-auto gap-1.5 px-2.5`} onClick={() => fileRef.current?.click()}
          title={t('systems.zones.importTitle', 'Import zones from a KMZ/KML file')}>
          <Upload className="h-4 w-4" />
          <span>{t('systems.zones.import', 'Import KMZ')}</span>
        </button>
        <button type="button" className={`${btn} w-auto gap-1.5 px-2.5`} onClick={handleExport} disabled={!boundsOf(value)}
          title={t('systems.zones.exportTitle', 'Export zones as a KMZ file')}>
          <Download className="h-4 w-4" />
          <span>{t('systems.zones.export', 'Export KMZ')}</span>
        </button>
        <button type="button" className={btn} onClick={fitAll} disabled={!boundsOf(value)}
          title={t('systems.zones.fit', 'Zoom to all zones')} aria-label={t('systems.zones.fit', 'Zoom to all zones')}>
          <Maximize2 className="h-4 w-4" />
        </button>
        <button type="button" className={btn} onClick={() => setBasemap((b) => (b === 'satellite' ? 'map' : 'satellite'))}
          title={basemap === 'satellite' ? t('systems.zones.showMap', 'Switch to street map') : t('systems.zones.showSatellite', 'Switch to satellite')}
          aria-label={t('systems.zones.toggleBasemap', 'Toggle basemap')}>
          <Layers className="h-4 w-4" />
        </button>
      </div>

      <div className="relative">
        <div ref={containerRef} className="w-full overflow-hidden rounded-lg border" style={{ height, borderColor: isDark ? 'rgba(255,255,255,0.08)' : '#e5e7eb' }} />
        {drawing && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 z-[1000] flex justify-center">
            <span className={`rounded-full px-3 py-1 text-xs font-medium shadow ${isDark ? 'bg-[#0a0e1a]/85 text-slate-100' : 'bg-white/95 text-slate-700'}`}>
              {t('systems.zones.drawingHint', 'Click the map to add points · {{n}} placed · Enter to finish, Esc to cancel', { n: draft.length })}
              {mode?.type === 'perimeter' && value.perimeter && ` · ${t('systems.zones.replacesPerimeter', 'replaces the existing perimeter')}`}
            </span>
          </div>
        )}
      </div>

      <ZoneLegend isDark={isDark} zones={[value]} />

      <div className={`h-44 overflow-y-auto rounded-lg border ${border}`}>
        {!value.perimeter && value.zones.length === 0 ? (
          <p className={`flex h-full items-center justify-center px-3 text-center text-xs ${muted}`}>
            {t('systems.zones.empty', 'No zones yet. Draw on the map or import a KMZ/KML file. Everything here is optional.')}
          </p>
        ) : (
          <ul className={`divide-y ${isDark ? 'divide-white/[0.08]' : 'divide-gray-100'}`}>
            {value.perimeter && (
              <li className={`flex items-center gap-2 px-3 py-1.5 ${selectedId === 'perimeter' ? (isDark ? 'bg-white/[0.06]' : 'bg-violet-50') : ''}`}>
                <ShapeBadge shape="perimeter" color={PERIMETER_COLOR} label={t('systems.zones.perimeterTag', 'Perimeter')} />
                <input className={`${fieldCls} min-w-0 flex-1`} value={value.perimeter.name} onKeyDown={stopEnter}
                  onFocus={() => focusItem('perimeter')}
                  onChange={(e) => onChange({ ...value, perimeter: { ...value.perimeter!, name: e.target.value } })} />
                <span className={`w-36 shrink-0 px-2 text-xs ${muted}`}>{t('systems.zones.perimeterTag', 'Perimeter')}</span>
                <button type="button" className="cursor-pointer p-1 text-red-500 hover:text-red-400" onClick={() => removeItem('perimeter')}
                  aria-label={t('systems.zones.delete', 'Delete')} title={t('systems.zones.delete', 'Delete')}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            )}
            {value.zones.map((z) => (
              <li key={z.id} className={`flex items-center gap-2 px-3 py-1.5 ${selectedId === z.id ? (isDark ? 'bg-white/[0.06]' : 'bg-violet-50') : ''}`}>
                <ShapeBadge shape={z.shape} color={zoneColor(z)} label={z.shape === 'line' ? t('systems.zones.line', 'Line') : z.shape === 'point' ? t('systems.zones.pin', 'Pin') : t('systems.zones.polygon', 'Area')} />
                <input className={`${fieldCls} min-w-0 flex-1`} value={z.name} onKeyDown={stopEnter} title={z.note} placeholder={KIND_LABEL[z.kind]}
                  onFocus={() => focusItem(z.id)}
                  onChange={(e) => patchZone(z.id, { name: e.target.value })} />
                <Select value={z.color && fileColors.some((c) => c.color.toLowerCase() === z.color!.toLowerCase()) ? `file:${z.color.toLowerCase()}` : z.kind}
                  onValueChange={(v) => {
                    if (v.startsWith('file:')) {
                      const c = fileColors.find((x) => x.color.toLowerCase() === v.slice(5));
                      if (c) patchZone(z.id, { kind: c.kind, color: c.color });
                    } else patchZone(z.id, { kind: v as ZoneKind, color: undefined });
                  }}>
                  <SelectTrigger size="sm" aria-label={t('systems.zones.changeType', 'Change zone type')}
                    className="h-7! w-36 shrink-0 gap-1.5 px-2 text-xs font-medium"
                    style={{ color: zoneColor(z), background: `${zoneColor(z)}1f`, borderColor: `${zoneColor(z)}80` }}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className={isDark ? 'bg-[#0f1320] border-white/[0.08] text-slate-200' : ''}>
                    {KINDS.map((k) => (
                      <SelectItem key={k} value={k}>
                        <span className="h-2.5 w-2.5 rounded-full" style={{ background: ZONE_COLORS[k] }} />
                        {KIND_LABEL[k]}
                      </SelectItem>
                    ))}
                    {fileColors.length > 0 && (
                      <>
                        <div className={`mx-2 mt-1 border-t px-0 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-wide ${isDark ? 'border-white/[0.08] text-slate-400' : 'border-gray-200 text-gray-500'}`}>
                          {t('systems.zones.fileColors', 'Colours from the imported file')}
                        </div>
                        {fileColors.map((c) => (
                          <SelectItem key={c.color} value={`file:${c.color.toLowerCase()}`}>
                            <span className="h-2.5 w-2.5 rounded-full border border-black/10" style={{ background: c.color }} />
                            <span className="max-w-40 truncate">{c.names.slice(0, 2).join(', ') || c.color}</span>
                          </SelectItem>
                        ))}
                      </>
                    )}
                  </SelectContent>
                </Select>
                <button type="button" className="cursor-pointer p-1 text-red-500 hover:text-red-400" onClick={() => removeItem(z.id)}
                  aria-label={t('systems.zones.delete', 'Delete')} title={t('systems.zones.delete', 'Delete')}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
