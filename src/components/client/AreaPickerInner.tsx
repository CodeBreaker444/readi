'use client';

import { areaSquareMeters, formatArea, MAX_AREA_CORNERS } from '@/lib/flight-request-area';
import { LEAFLET_TILE_ATTRIBUTION, LEAFLET_TILE_BASE_MAX_NATIVE_ZOOM, LEAFLET_TILE_DARK, LEAFLET_TILE_DARK_LABELS, LEAFLET_TILE_LIGHT, LEAFLET_TILE_LIGHT_LABELS } from '@/lib/leaflet-tiles';
import type { LatLngTuple } from '@/lib/operation-zones';
import { cn } from '@/lib/utils';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LocateFixed, Plus, Trash2, Undo2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface AreaPickerProps {
  /** Corners in drawing order, [lat, lng], without a repeated closing corner. */
  corners: LatLngTuple[];
  onChange: (corners: LatLngTuple[]) => void;
  isDark?: boolean;
}

const DEFAULT_CENTER: LatLngTuple = [41.9, 12.5];
const DEFAULT_ZOOM = 5;
const COLOR = '#7c3aed';

const round = (n: number) => Number(n.toFixed(6));

function cornerIcon(n: number) {
  return L.divIcon({
    html: `<div style="width:22px;height:22px;border-radius:50%;background:${COLOR};border:2px solid #fff;color:#fff;font:600 11px/18px sans-serif;text-align:center">${n}</div>`,
    className: '',
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  });
}

export default function AreaPickerInner({ corners, onChange, isDark = false }: AreaPickerProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  // Map handlers are bound once, so they read the latest props through this ref.
  const latest = useRef({ corners, onChange });
  useEffect(() => { latest.current = { corners, onChange }; });

  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');

  const full = corners.length >= MAX_AREA_CORNERS;

  const addCorner = (corner: LatLngTuple) => {
    const { corners: current, onChange: change } = latest.current;
    const next: LatLngTuple = [round(corner[0]), round(corner[1])];
    const last = current[current.length - 1];
    if (current.length >= MAX_AREA_CORNERS || (last && last[0] === next[0] && last[1] === next[1])) return;
    change([...current, next]);
  };

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const start = latest.current.corners;
    const map = L.map(containerRef.current, {
      center: start[0] ?? DEFAULT_CENTER,
      zoom: start.length ? 16 : DEFAULT_ZOOM,
      doubleClickZoom: false,
    });
    L.tileLayer(isDark ? LEAFLET_TILE_DARK : LEAFLET_TILE_LIGHT, { attribution: LEAFLET_TILE_ATTRIBUTION, maxZoom: 19, maxNativeZoom: LEAFLET_TILE_BASE_MAX_NATIVE_ZOOM }).addTo(map);
    L.tileLayer(isDark ? LEAFLET_TILE_DARK_LABELS : LEAFLET_TILE_LIGHT_LABELS, { maxZoom: 19, maxNativeZoom: LEAFLET_TILE_BASE_MAX_NATIVE_ZOOM }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    map.on('click', (e) => {
      const p = e.latlng.wrap();
      addCorner([p.lat, p.lng]);
    });
    if (start.length > 1) map.fitBounds(start, { padding: [24, 24], maxZoom: 17 });
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, [isDark]);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    layer.clearLayers();
    const outline = corners.length >= 3
      ? L.polygon(corners, { color: COLOR, weight: 2, fillOpacity: 0.2, interactive: false })
      : L.polyline(corners, { color: COLOR, weight: 2, interactive: false });
    outline.addTo(layer);
    corners.forEach((corner, i) => {
      const marker = L.marker(corner, { icon: cornerIcon(i + 1), draggable: true }).addTo(layer);
      marker.on('drag', () => {
        const moved = latest.current.corners.map((c, j): LatLngTuple => (j === i ? [marker.getLatLng().lat, marker.getLatLng().lng] : c));
        outline.setLatLngs(moved);
      });
      marker.on('dragend', () => {
        const p = marker.getLatLng().wrap();
        latest.current.onChange(latest.current.corners.map((c, j): LatLngTuple => (j === i ? [round(p.lat), round(p.lng)] : c)));
      });
    });
  }, [corners, isDark]);

  const typed: LatLngTuple | null = lat.trim() !== '' && lng.trim() !== '' && Math.abs(Number(lat)) <= 90 && Math.abs(Number(lng)) <= 180
    ? [Number(lat), Number(lng)]
    : null;

  const addTyped = () => {
    if (!typed || full) return;
    addCorner(typed);
    mapRef.current?.setView(typed, Math.max(mapRef.current.getZoom(), 16));
    setLat('');
    setLng('');
  };

  const goToMe = () => {
    navigator.geolocation?.getCurrentPosition((pos) => mapRef.current?.setView([pos.coords.latitude, pos.coords.longitude], 16));
  };

  const input = cn(
    'w-full rounded-lg border px-3 py-2 text-sm outline-none',
    isDark ? 'bg-white/5 border-white/10 text-slate-100' : 'bg-white border-slate-200 text-slate-900',
  );
  const button = cn(
    'cursor-pointer inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed',
    isDark ? 'border-white/10 text-slate-300 hover:bg-white/5' : 'border-slate-200 text-slate-600 hover:bg-slate-50',
  );

  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-500">
        {t('clientPortal.areaHint', 'Click the map to add the corners of the area in order. Drag a corner to move it.')}
      </p>
      <div ref={containerRef} className="h-[360px] w-full rounded-lg overflow-hidden border border-slate-200 dark:border-white/10 relative z-0" />

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={button} disabled={!corners.length} onClick={() => onChange(corners.slice(0, -1))}>
          <Undo2 className="w-3.5 h-3.5" />{t('clientPortal.areaUndo', 'Remove last corner')}
        </button>
        <button type="button" className={button} disabled={!corners.length} onClick={() => onChange([])}>
          <Trash2 className="w-3.5 h-3.5" />{t('clientPortal.areaClear', 'Clear area')}
        </button>
        <button type="button" className={button} onClick={goToMe}>
          <LocateFixed className="w-3.5 h-3.5" />{t('clientPortal.areaMyLocation', 'Go to my location')}
        </button>
        <span className="text-xs text-slate-500 ml-auto">
          {t('clientPortal.areaCorners', { defaultValue: 'Corners: {{count}}', count: corners.length })}
          {corners.length >= 3 && ` · ${formatArea(areaSquareMeters(corners))}`}
        </span>
      </div>

      <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
        {([[lat, setLat, t('clientPortal.fieldLatitude', 'Latitude')], [lng, setLng, t('clientPortal.fieldLongitude', 'Longitude')]] as const).map(([value, setValue, label]) => (
          <input
            key={label}
            type="number"
            step="any"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            // Enter adds the corner instead of submitting the whole request.
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTyped(); } }}
            placeholder={label}
            aria-label={label}
            className={input}
          />
        ))}
        <button type="button" className={button} disabled={!typed || full} onClick={addTyped}>
          <Plus className="w-3.5 h-3.5" />{t('clientPortal.areaAddCorner', 'Add corner')}
        </button>
      </div>

      {corners.length > 0 && (
        <ul className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
          {corners.map(([la, ln], i) => (
            <li key={`${i}-${la}-${ln}`} className={cn('flex items-center gap-1.5 rounded-full border py-0.5 pl-2.5 pr-1 text-xs font-mono', isDark ? 'border-white/10 text-slate-300' : 'border-slate-200 text-slate-600')}>
              {i + 1}. {la.toFixed(6)}, {ln.toFixed(6)}
              <button type="button" className="cursor-pointer rounded-full p-0.5 hover:text-rose-500" aria-label={`${t('clientPortal.areaRemoveCorner', 'Remove corner')} ${i + 1}`} onClick={() => onChange(corners.filter((_, j) => j !== i))}>
                <X className="w-3 h-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
