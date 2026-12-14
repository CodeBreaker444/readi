'use client';

import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { ZoneLegend } from '@/components/system/ZoneLegend';
import { useTheme } from '@/components/useTheme';
import { LEAFLET_TILE_BASE_MAX_NATIVE_ZOOM, LEAFLET_TILE_DARK, LEAFLET_TILE_DARK_LABELS, LEAFLET_TILE_LIGHT, LEAFLET_TILE_LIGHT_LABELS } from '@/lib/leaflet-tiles';
import { boundsOf, EMPTY_ZONES, hasZones, OperationZones } from '@/lib/operation-zones';
import { renderZoneLayers } from '@/lib/operation-zones-leaflet';
import { cn } from '@/lib/utils';
import { Fence } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

interface ButtonProps {
  /** Mission has a system assigned. */
  hasSystem: boolean;
  /** The system has operation zones defined. */
  hasZones: boolean;
  onClick: () => void;
  className?: string;
}

/** Same Fence icon as the systems table. Greyed out when there is no system or no zones to show. */
export function MissionZonesButton({ hasSystem, hasZones: zonesDefined, onClick, className }: ButtonProps) {
  const { t } = useTranslation();
  const enabled = hasSystem && zonesDefined;
  const label = !hasSystem
    ? t('operations.zones.noSystem', 'No system assigned to this mission')
    : !zonesDefined
      ? t('operations.zones.noZones', 'No operation zones defined for this system')
      : t('operations.zones.view', 'View operation zones');

  return (
    <TooltipProvider delayDuration={300}>
    <Tooltip>
      <TooltipTrigger asChild>
        {/* span keeps the tooltip working while the button is disabled */}
        <span className="inline-flex" tabIndex={enabled ? -1 : 0}>
          <button
            type="button"
            disabled={!enabled}
            aria-label={label}
            onClick={(e) => { e.stopPropagation(); if (enabled) onClick(); }}
            className={cn(
              'inline-flex h-7 w-7 items-center justify-center rounded-md border transition-colors',
              enabled
                ? 'cursor-pointer border-cyan-500/50 text-cyan-600 hover:bg-cyan-500/10 hover:text-cyan-500 dark:text-cyan-400'
                : 'cursor-not-allowed border-transparent text-muted-foreground/40 opacity-60',
              className,
            )}
          >
            <Fence size={14} />
          </button>
        </span>
      </TooltipTrigger>
      <TooltipContent className="text-xs">{label}</TooltipContent>
    </Tooltip>
    </TooltipProvider>
  );
}

interface ModalProps {
  open: boolean;
  toolId: number | null;
  /** Shown in the title, e.g. the mission's system code. */
  title?: string;
  onClose: () => void;
}

const MAP_HEIGHT = 460;

export default function MissionZonesModal({ open, toolId, title, onClose }: ModalProps) {
  const { isDark } = useTheme();
  const { t } = useTranslation();
  const [zones, setZones] = useState<OperationZones>(EMPTY_ZONES);
  const [focus, setFocus] = useState<{ lat: number; lng: number } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);

  useEffect(() => {
    if (!open || !toolId) {
      setLoaded(false);
      setFailed(false);
      setZones(EMPTY_ZONES);
      setFocus(null);
      return;
    }
    let cancelled = false;
    setLoaded(false);
    setFailed(false);
    fetch(`/api/operation/system-zones?tool_id=${toolId}`)
      .then((r) => r.json())
      .then((res) => {
        if (cancelled) return;
        if (res.code !== 1) { setFailed(true); return; }
        setZones(res.operationZones ?? EMPTY_ZONES);
        setFocus(res.latitude != null && res.longitude != null ? { lat: Number(res.latitude), lng: Number(res.longitude) } : null);
        setLoaded(true);
      })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [open, toolId]);

  // Draw the (read-only) map once the data is in and the dialog's container is mounted.
  useEffect(() => {
    if (!open || !loaded || !hasZones(zones)) return;
    let cancelled = false;

    // The dialog content mounts after `open` flips, so wait a frame for the container ref.
    const raf = requestAnimationFrame(() => {
      import('leaflet').then((L) => {
        if (cancelled || !containerRef.current || mapRef.current) return;

        const map = L.map(containerRef.current, {
          center: focus ? [focus.lat, focus.lng] : [0, 0],
          zoom: focus ? 16 : 3,
          zoomControl: true,
          attributionControl: false,
        });
        mapRef.current = map;

        L.tileLayer(isDark ? LEAFLET_TILE_DARK : LEAFLET_TILE_LIGHT, { maxZoom: 19, maxNativeZoom: LEAFLET_TILE_BASE_MAX_NATIVE_ZOOM }).addTo(map);
        L.tileLayer(isDark ? LEAFLET_TILE_DARK_LABELS : LEAFLET_TILE_LIGHT_LABELS, { maxZoom: 19, maxNativeZoom: LEAFLET_TILE_BASE_MAX_NATIVE_ZOOM }).addTo(map);

        renderZoneLayers(L as any, L.layerGroup().addTo(map), zones, { interactive: false });

        if (focus && Number.isFinite(focus.lat) && Number.isFinite(focus.lng)) {
          L.marker([focus.lat, focus.lng], {
            icon: L.divIcon({
              html: `<div style="width:14px;height:14px;border-radius:50%;background:#7c3aed;border:2px solid #fff;box-shadow:0 0 0 3px rgba(124,58,237,0.35)"></div>`,
              className: '',
              iconSize: [14, 14],
              iconAnchor: [7, 7],
            }),
            zIndexOffset: 1000,
          }).addTo(map);
        }

        const b = boundsOf(zones);
        if (b) {
          const pts: [number, number][] = [b[0], b[1]];
          if (focus) pts.push([focus.lat, focus.lng]);
          map.fitBounds(pts, { padding: [24, 24], maxZoom: 18 });
        }
        setTimeout(() => map.invalidateSize(), 50);
      });
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, [open, loaded, zones, focus, isDark]);

  const border = isDark ? '#334155' : '#e5e7eb';

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className={`max-w-225! w-[92vw] max-h-[92vh] overflow-y-auto ${isDark ? 'bg-[#0c0f1a] border-slate-800 text-slate-100' : ''}`}>
        <DialogHeader className={`border-b pb-3 ${isDark ? 'border-slate-800' : 'border-gray-100'}`}>
          <DialogTitle className={`flex items-center gap-2 ${isDark ? 'text-slate-100' : ''}`}>
            <Fence className="h-4 w-4 text-cyan-500" />
            {t('systems.zones.title', 'Operation zones')}{title ? ` — ${title}` : ''}
          </DialogTitle>
        </DialogHeader>

        {failed ? (
          <p className="py-10 text-center text-sm text-muted-foreground">{t('systems.zones.loadFailed', 'Could not load zones')}</p>
        ) : !loaded ? (
          <Skeleton className="w-full rounded-lg" style={{ height: MAP_HEIGHT }} />
        ) : !hasZones(zones) ? (
          <p className="py-10 text-center text-sm text-muted-foreground">{t('operations.zones.noZones', 'No operation zones defined for this system')}</p>
        ) : (
          <div className="space-y-3">
            <div ref={containerRef} className="w-full overflow-hidden rounded-lg border" style={{ height: MAP_HEIGHT, borderColor: border }} />
            <ZoneLegend isDark={isDark} zones={[zones]} />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
