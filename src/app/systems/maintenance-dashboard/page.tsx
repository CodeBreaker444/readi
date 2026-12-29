"use client";

import MaintenanceTable, { SummaryBar } from "@/components/system/MaintenanceTable";
import { MaintenanceTableSkeleton } from "@/components/tables/MaintenanceTableSkeleton";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/components/useTheme";
import { applyFresh, REFRESH_MS, useAutoRefresh } from "@/components/useAutoRefresh";
import { MaintenanceDrone } from "@/config/types/maintenance";
import axios from "axios";
import { Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

const MIN_THRESHOLD = 50;
const MAX_THRESHOLD = 99;
const DEFAULT_THRESHOLD = 80;

export default function MaintenancePage() {
  const { isDark } = useTheme();
  const { t } = useTranslation();
  const [data, setData] = useState<MaintenanceDrone[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [threshold, setThreshold] = useState<number>(DEFAULT_THRESHOLD);
  const hasFetched = useRef<boolean>(false);

  const fetchData = useCallback(async (alertThreshold: number) => {
    setLoading(true);
    try {
      const res = await axios.post("/api/system/maintenance/dashboard", {
        threshold_alert: alertThreshold,
      });
      const json = res.data;
      if (json.code === 1) {
        setData(json.data ?? []);
      } else {
        toast.error(json.message ?? t('systems.maintenanceDashboard.toasts.loadFailed'));
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('systems.maintenanceDashboard.toasts.networkError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (!hasFetched.current) {
      hasFetched.current = true;
      fetchData(DEFAULT_THRESHOLD);
    }
  }, [fetchData]);

  useAutoRefresh(async (isCurrent) => {
    const res = await axios.post("/api/system/maintenance/dashboard", { threshold_alert: threshold });
    if (res.data.code === 1 && isCurrent()) applyFresh(setData, res.data.data);
  }, REFRESH_MS.heavy, { isBusy: () => loading });

  const applyThreshold = (value: number) => {
    const clamped = Math.min(MAX_THRESHOLD, Math.max(MIN_THRESHOLD, value));
    setThreshold(clamped);
    fetchData(clamped);
  };

  const [exporting, setExporting] = useState<'xlsx' | 'pdf' | 'docx' | null>(null);

  const summaryCounts = useMemo(() => {
    let ok = 0, alert = 0, due = 0, inMaintenance = 0;
    for (const d of data) {
      const all = [d.status, ...d.components.map((c) => c.status)];
      const eff = all.includes('IN_MAINTENANCE') ? 'IN_MAINTENANCE'
                : all.includes('DUE')            ? 'DUE'
                : all.includes('ALERT')          ? 'ALERT'
                : 'OK';
      if (eff === 'IN_MAINTENANCE') inMaintenance++;
      else if (eff === 'DUE') due++;
      else if (eff === 'ALERT') alert++;
      else ok++;
    }
    return { total: data.length, ok, alert, due, inMaintenance };
  }, [data]);

  const exportSections = useMemo(() => {
    const thresholdLabel = threshold < 70
      ? t('systems.maintenanceDashboard.threshold.sensitive')
      : threshold < 85
      ? t('systems.maintenanceDashboard.threshold.normal')
      : t('systems.maintenanceDashboard.threshold.lenient');
    return [
      {
        title: t('systems.maintenanceDashboard.export.sections.summary'),
        headers: [
          t('systems.maintenanceDashboard.export.headers.metric'),
          t('systems.maintenanceDashboard.export.headers.value'),
        ],
        rows: [
          [t('systems.maintenanceDashboard.export.headers.alertThreshold'), `${threshold}% (${thresholdLabel})`],
          [t('systems.maintenanceDashboard.export.headers.totalSystems'),   String(summaryCounts.total)],
          [t('systems.maintenanceDashboard.export.headers.ok'),             String(summaryCounts.ok)],
          [t('systems.maintenanceDashboard.export.headers.alert'),          String(summaryCounts.alert)],
          [t('systems.maintenanceDashboard.export.headers.due'),            String(summaryCounts.due)],
          [t('systems.maintenanceDashboard.export.headers.inMaintenance'),  String(summaryCounts.inMaintenance)],
        ],
      },
      {
        title: t('systems.maintenanceDashboard.export.sections.droneSystems'),
        headers: [
          t('systems.maintenanceDashboard.export.headers.systemCode'),
          t('systems.maintenanceDashboard.export.headers.serial'),
          t('systems.maintenanceDashboard.export.headers.status'),
          t('systems.maintenanceDashboard.export.headers.hours'),
          t('systems.maintenanceDashboard.export.headers.flights'),
          t('systems.maintenanceDashboard.export.headers.lastMaintenanceBasic'),
          t('systems.maintenanceDashboard.export.headers.lastMaintenanceStandard'),
          t('systems.maintenanceDashboard.export.headers.lastMaintenanceExtraordinary'),
          t('systems.maintenanceDashboard.export.headers.triggers'),
        ],
        rows: data.map((d) => [
          d.code,
          d.serial_number ?? '',
          d.status,
          String(d.total_hours),
          String(d.total_flights),
          d.last_maintenance_basic ? new Date(d.last_maintenance_basic).toLocaleDateString('en-GB') : '—',
          d.last_maintenance_standard ? new Date(d.last_maintenance_standard).toLocaleDateString('en-GB') : '—',
          d.last_maintenance_extraordinary ? new Date(d.last_maintenance_extraordinary).toLocaleDateString('en-GB') : '—',
          (d.trigger ?? []).filter((v): v is string => !!v && v !== 'null').join(', ') || '—',
        ]),
      },
      {
        title: t('systems.maintenanceDashboard.export.sections.componentDetails'),
        headers: [
          t('systems.maintenanceDashboard.export.headers.system'),
          t('systems.maintenanceDashboard.export.headers.component'),
          t('systems.maintenanceDashboard.export.headers.type'),
          t('systems.maintenanceDashboard.export.headers.serial'),
          t('systems.maintenanceDashboard.export.headers.status'),
          t('systems.maintenanceDashboard.export.headers.hoursCurLimit'),
          t('systems.maintenanceDashboard.export.headers.flightsCurLimit'),
          t('systems.maintenanceDashboard.export.headers.daysCurLimit'),
          t('systems.maintenanceDashboard.export.headers.lastMaintenance'),
          t('systems.maintenanceDashboard.export.headers.triggers'),
        ],
        rows: data.flatMap((d) =>
          d.components.map((c) => [
            d.code,
            c.component_name,
            c.component_type ?? '',
            c.serial_number ?? '',
            c.status,
            c.model.maintenance_cycle_hour > 0
              ? `${c.total_hours} / ${c.model.maintenance_cycle_hour}h (${Math.round((c.total_hours / c.model.maintenance_cycle_hour) * 100)}%)`
              : `${c.total_hours}h`,
            c.model.maintenance_cycle_flight > 0
              ? `${c.total_flights} / ${c.model.maintenance_cycle_flight}fl (${Math.round((c.total_flights / c.model.maintenance_cycle_flight) * 100)}%)`
              : `${c.total_flights}fl`,
            c.model.maintenance_cycle_day > 0
              ? `${c.total_days} / ${c.model.maintenance_cycle_day}d (${Math.round((c.total_days / c.model.maintenance_cycle_day) * 100)}%)`
              : `${c.total_days}d`,
            c.last_maintenance ? new Date(c.last_maintenance).toLocaleDateString('en-GB') : '—',
            (c.trigger ?? []).filter((v): v is string => !!v && v !== 'null').join(', ') || '—',
          ])
        ),
      },
    ];
  }, [data, threshold, summaryCounts, t]);

  function triggerDownload(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click();
    document.body.removeChild(a); URL.revokeObjectURL(url);
  }

  async function handleServerExport(format: 'xlsx' | 'docx') {
    setExporting(format);
    try {
      const date = new Date().toISOString().slice(0, 10);
      const res = await fetch('/api/export/sections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ format, sections: exportSections, title: t('systems.maintenanceDashboard.title'), filename: `${t('systems.maintenanceDashboard.export.filename')}-${date}` }),
      });
      if (!res.ok) throw new Error(`Server error ${res.status}`);
      triggerDownload(await res.blob(), `${t('systems.maintenanceDashboard.export.filename')}-${date}.${format}`);
    } catch (err) {
      console.error(err);
      toast.error(t('systems.maintenanceDashboard.toasts.exportFailed', { format: format.toUpperCase() }));
    } finally { setExporting(null); }
  }

  async function handlePdfExport() {
    setExporting('pdf');
    try {
      const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
        import('jspdf'), import('jspdf-autotable'),
      ]);

      let logoBase64: string | null = null;
      try {
        const res = await fetch('/logo-sm.png');
        const blob = await res.blob();
        logoBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(reader.result as string);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
      } catch { /* skip */ }

      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', compress: true });
      const pageW = doc.internal.pageSize.width;
      const pageH = doc.internal.pageSize.height;
      const exportedOn = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
      const thresholdLabel = threshold < 70
        ? t('systems.maintenanceDashboard.threshold.sensitive')
        : threshold < 85
        ? t('systems.maintenanceDashboard.threshold.normal')
        : t('systems.maintenanceDashboard.threshold.lenient');

      doc.setFontSize(13); doc.setFont('helvetica', 'bold'); doc.setTextColor(15, 15, 15);
      doc.text(t('systems.maintenanceDashboard.title'), 14, 15);
      doc.setFontSize(8); doc.setFont('helvetica', 'normal'); doc.setTextColor(100, 116, 139);
      doc.text(`Exported ${exportedOn}`, 14, 21);
      doc.setTextColor(0, 0, 0);

      const boxY = 26; const boxH = 17; const gap = 3;
      const boxW = (pageW - 28 - gap * 5) / 6;
      const statBoxes = [
        { label: t('systems.maintenanceDashboard.summary.alertThreshold'), value: `${threshold}%`, sub: thresholdLabel, bg: [109,40,217] as [number,number,number], fg: [255,255,255] as [number,number,number] },
        { label: t('systems.maintenanceDashboard.summary.totalSystems'),   value: String(summaryCounts.total),         bg: [241,245,249] as [number,number,number], fg: [51,65,85]   as [number,number,number] },
        { label: t('systems.maintenanceDashboard.summary.ok'),             value: String(summaryCounts.ok),            bg: [236,253,245] as [number,number,number], fg: [5,150,105]  as [number,number,number] },
        { label: t('systems.maintenanceDashboard.summary.alert'),          value: String(summaryCounts.alert),         bg: [255,251,235] as [number,number,number], fg: [217,119,6]  as [number,number,number] },
        { label: t('systems.maintenanceDashboard.summary.due'),            value: String(summaryCounts.due),           bg: [255,241,242] as [number,number,number], fg: [225,29,72]  as [number,number,number] },
        { label: t('systems.maintenanceDashboard.summary.inMaintenance'),  value: String(summaryCounts.inMaintenance), bg: [239,246,255] as [number,number,number], fg: [37,99,235]  as [number,number,number] },
      ];
      statBoxes.forEach((box, i) => {
        const x = 14 + i * (boxW + gap);
        doc.setFillColor(...box.bg); doc.roundedRect(x, boxY, boxW, boxH, 1.5, 1.5, 'F');
        doc.setFontSize(6); doc.setFont('helvetica', 'normal'); doc.setTextColor(...box.fg);
        doc.text(box.label, x + 3, boxY + 5);
        doc.setFontSize(11); doc.setFont('helvetica', 'bold');
        doc.text(box.value, x + 3, boxY + 13);
        if (box.sub) {
          doc.setFontSize(5.5); doc.setFont('helvetica', 'normal');
          doc.text(box.sub, x + 3 + doc.getTextWidth(box.value) + 1.5, boxY + 13);
        }
      });
      doc.setTextColor(0, 0, 0);

      let startY = boxY + boxH + 6;
      for (const section of exportSections.slice(1)) {
        doc.setFontSize(10); doc.setFont('helvetica', 'bold'); doc.setTextColor(109, 40, 217);
        doc.text(section.title, 14, startY); doc.setTextColor(0, 0, 0); startY += 5;
        autoTable(doc, {
          startY, head: [section.headers], body: section.rows,
          styles: { fontSize: 7.5, cellPadding: { top: 2, right: 2.5, bottom: 2, left: 2.5 }, overflow: 'linebreak' },
          headStyles: { fillColor: [109, 40, 217], textColor: 255, fontStyle: 'bold', fontSize: 7.5 },
          alternateRowStyles: { fillColor: [248, 248, 252] },
          margin: { left: 14, right: 14, bottom: 16 },
          tableLineColor: [226, 232, 240], tableLineWidth: 0.1,
          didDrawPage: (d) => { startY = d.cursor?.y ?? startY; },
        });
        startY = (doc as any).lastAutoTable.finalY + 8;
        if (startY > pageH - 20) { doc.addPage(); startY = 15; }
      }

      const totalPages = doc.getNumberOfPages();
      for (let i = 1; i <= totalPages; i++) {
        doc.setPage(i);
        if (logoBase64) doc.addImage(logoBase64, 'PNG', pageW - 26, 5, 12, 12);
        doc.setDrawColor(226, 232, 240); doc.setLineWidth(0.3);
        doc.line(14, pageH - 12, pageW - 14, pageH - 12); doc.setLineWidth(0.2);
        doc.setFontSize(7); doc.setFont('helvetica', 'normal'); doc.setTextColor(148, 163, 184);
        doc.text('Generated by Readi Platform', 14, pageH - 7);
        doc.text(`Page ${i} of ${totalPages}`, pageW - 14, pageH - 7, { align: 'right' });
      }

      doc.save(`${t('systems.maintenanceDashboard.export.filename')}-${new Date().toISOString().slice(0, 10)}.pdf`);
    } catch (err) {
      console.error(err); toast.error(t('systems.maintenanceDashboard.toasts.pdfExportFailed'));
    } finally { setExporting(null); }
  }

  return (
    <div className={`min-h-screen ${isDark ? "bg-[#0a0e1a]" : "bg-[#f4f6f9]"}`}>
      <div
        className={`sticky top-0 z-30 backdrop-blur-md transition-colors ${
          isDark
            ? "bg-[#0a0e1a]/90 border-b border-white/[0.06]"
            : "bg-white/90 border-b border-slate-200 shadow-[0_1px_3px_rgba(0,0,0,0.06)]"
        } px-6 py-3`}
      >
        <div className="mx-auto max-w-450 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3">
            <div className="w-1 h-6 rounded-full bg-violet-600" />
            <div>
              <h1 className={`font-semibold text-base tracking-tight ${isDark ? "text-slate-100" : "text-slate-900"}`}>
                {t('systems.maintenanceDashboard.title')}
              </h1>
              <p className={`text-xs ${isDark ? "text-slate-500" : "text-slate-400"}`}>
                {t('systems.maintenanceDashboard.subtitle')}
              </p>
            </div>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchData(threshold)}
            disabled={loading}
            className={`h-8 gap-1.5 text-xs transition-all ${
              isDark
                ? "border-white/[0.08] bg-[#0f1320] text-slate-300 hover:bg-white/[0.06] hover:text-slate-100"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            <span>{loading ? t('systems.maintenanceDashboard.loading') : t('systems.maintenanceDashboard.refresh')}</span>
          </Button>
        </div>
      </div>

      <main className="mx-auto px-4 sm:px-6 py-4">
        {loading && !data.length ? (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 mb-4">
              {[...Array(6)].map((_, i) => (
                <div key={i} className={`rounded-xl border px-4 py-3 h-18.5 animate-pulse ${isDark ? "bg-[#0f1320] border-white/[0.08]" : "bg-white border-slate-200"}`} />
              ))}
            </div>
            <MaintenanceTableSkeleton />
          </>
        ) : (
          <>
            <SummaryBar data={data} threshold={threshold} />

            <div className={`transition-opacity duration-200 ${loading ? "opacity-40 pointer-events-none" : "opacity-100"}`}>
              <MaintenanceTable
                data={data}
                threshold={threshold}
                onApplyThreshold={applyThreshold}
              />
            </div>
          </>
        )}
      </main>
    </div>
  );
}
