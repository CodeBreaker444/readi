"use client";

import '@/lib/i18n/config';
import { FilterPanel } from "@/components/logbook/FilterPanel";
import { MissionLogbookTable } from "@/components/logbook/MissionLogbookTable";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useTheme } from "@/components/useTheme";
import { ClientOption, DroneOption, EvaluationOption, FilterParams, MissionPlanningLogbookItem, PilotOption, PlanningOption } from "@/config/types/logbook";
import axios from "axios";
import { Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

interface FiltersState {
  clients: ClientOption[];
  pilots: PilotOption[];
  evaluations: EvaluationOption[];
  plannings: PlanningOption[];
  drones: DroneOption[];
}

export default function MissionPlanningLogbookPage() {
  const { isDark } = useTheme();
  const { t } = useTranslation();
  const [data, setData] = useState<MissionPlanningLogbookItem[]>([]);
  const [filters, setFilters] = useState<FiltersState>({
    clients: [],
    pilots: [],
    evaluations: [],
    plannings: [],
    drones: [],
  });
  const [loading, setLoading] = useState(false);
  const [filtersLoading, setFiltersLoading] = useState(false);

  const fetchFilters = useCallback(async () => {
    setFiltersLoading(true);
    try {
      const res = await axios.post("/api/logbooks/mission/filter", {});
      const json = res.data;
      if (json.code === 200) {
        setFilters({
          clients: json.clients?.data ?? [],
          pilots: json.pilots?.data ?? [],
          evaluations: json.evaluations?.data ?? [],
          plannings: json.plannings?.data ?? [],
          drones: json.drones?.data ?? [],
        });
      }
    } catch (e: any) {
      toast.error(e?.message ?? t('logbooks.missionPlanning.filterError'));
    } finally {
      setFiltersLoading(false);
    }
  }, []);

  const fetchData = useCallback(async (params: Partial<FilterParams>) => {
    setLoading(true);
    try {
      const res = await axios.post("/api/logbooks/mission/list", { ...params });
      const json = res.data;
      if (json.code === 200) {
        setData(json.data ?? []);
      } else {
        toast.error(json.message ?? t('logbooks.missionPlanning.loadError'));
        setData([]);
      }
    } catch (e: any) {
      toast.error(e?.message ?? t('logbooks.missionPlanning.networkError'));
      setData([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchFilters();
    fetchData({});
  }, [fetchFilters, fetchData]);

  return (
    <div
      className={`min-h-screen transition-colors duration-300 ${
        isDark ? "bg-slate-950 text-slate-100" : "bg-slate-50 text-gray-900"
      } font-sans`}
    >
      <div
        className={`sticky top-0 z-30 backdrop-blur-md transition-colors ${
          isDark
            ? "bg-[#0c0f1a] border-b border-slate-800 text-slate-100"
            : "bg-white/80 border-b border-slate-200 text-slate-900 shadow-[0_1px_3px_rgba(0,0,0,0.06)]"
        } px-6 py-4`}
      >
        <div className="mx-auto max-w-[1800px] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-1 h-6 rounded-full bg-violet-600" />
            <div>
              <h1
                className={`font-semibold text-base tracking-tight ${
                  isDark ? "text-slate-100" : "text-slate-900"
                }`}
              >
                {t('logbooks.missionPlanning.logbook')}
              </h1>
              <p className={`text-xs ${isDark ? "text-slate-500" : "text-slate-400"}`}>
                {t('logbooks.missionPlanning.logbookSubtitle')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => fetchData({})}
              disabled={loading}
              className={`h-8 gap-1.5 text-xs transition-all ${
                isDark
                  ? "border-slate-800 bg-[#0c0f1a] text-slate-300 hover:bg-slate-800 hover:text-slate-100"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              {t('logbooks.missionPlanning.refresh')}
            </Button>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-[1800px] space-y-4 px-6 py-5">
        {filtersLoading ? (
          <div
            className={`rounded-xl border p-5 ${
              isDark
                ? "border-slate-800 bg-slate-950"
                : "border-slate-200 bg-white shadow-sm"
            }`}
          >
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {Array.from({ length: 7 }).map((_, i) => (
                <div key={i} className="space-y-1.5">
                  <Skeleton className={`h-2.5 w-16 ${isDark ? "bg-slate-800" : "bg-slate-100"}`} />
                  <Skeleton className={`h-8 w-full ${isDark ? "bg-slate-800" : "bg-slate-100"}`} />
                </div>
              ))}
            </div>
            <div
              className={`mt-5 pt-4 border-t flex gap-2 ${
                isDark ? "border-slate-800" : "border-slate-200"
              }`}
            >
              <Skeleton className={`h-8 w-24 ${isDark ? "bg-slate-800" : "bg-slate-100"}`} />
              <Skeleton className={`h-8 w-20 ${isDark ? "bg-slate-800" : "bg-slate-100"}`} />
            </div>
          </div>
        ) : (
          <FilterPanel
            clients={filters.clients}
            pilots={filters.pilots}
            evaluations={filters.evaluations}
            plannings={filters.plannings}
            drones={filters.drones}
            loading={loading}
            onSearch={(params) => fetchData(params)}
            isDark={isDark}
          />
        )}

        <MissionLogbookTable data={data} loading={loading} isDark={isDark} />
      </div>
    </div>
  );
}
