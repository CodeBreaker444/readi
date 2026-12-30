"use client";

import '@/lib/i18n/config';
import { OperationFilterPanel } from "@/components/logbook/OperationFilterPanel";
import { OperationLogbookTable } from "@/components/logbook/OperationLogbookTable";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useTheme } from "@/components/useTheme";
import {
  ClientOption,
  DroneOption,
  MissionCategoryOption,
  MissionPlanOption,
  MissionResultOption,
  MissionStatusOption,
  MissionTypeOption,
  OperationFilterParams,
  OperationLogbookItem,
  PilotOption,
} from "@/config/types/logbook";
import axios from "axios";
import { Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

interface FiltersState {
  pilots: PilotOption[];
  clients: ClientOption[];
  drones: DroneOption[];
  missionTypes: MissionTypeOption[];
  missionCategories: MissionCategoryOption[];
  missionResults: MissionResultOption[];
  missionStatuses: MissionStatusOption[];
  missionPlans: MissionPlanOption[];
  missionGroupLabels: string[];
}

export default function OperationLogbookPage() {
  const { isDark } = useTheme();
  const { t } = useTranslation();
  const [data, setData] = useState<OperationLogbookItem[]>([]);
  const [filters, setFilters] = useState<FiltersState>({
    pilots: [],
    clients: [],
    drones: [],
    missionTypes: [],
    missionCategories: [],
    missionResults: [],
    missionStatuses: [],
    missionPlans: [],
    missionGroupLabels: [],
  });
  const [loading, setLoading] = useState(true);
  const [filtersLoading, setFiltersLoading] = useState(true);


  const fetchFilters =  useCallback(async () => {
    setFiltersLoading(true);
    try {
      const res = await axios.post("/api/logbooks/operation/filter", {});
      const json = res.data;
      if (json.code === 200) {
        setFilters({
          pilots: json.pilots?.data ?? [],
          clients: json.clients?.data ?? [],
          drones: json.drones?.data ?? [],
          missionTypes: json.missionTypes?.data ?? [],
          missionCategories: json.missionCategories?.data ?? [],
          missionResults: json.missionResults?.data ?? [],
          missionStatuses: json.missionStatuses?.data ?? [],
          missionPlans: json.missionPlans?.data ?? [],
          missionGroupLabels: json.missionGroupLabels?.data ?? [],
        });
      }
    } catch (e: any) {
      toast.error(e?.message ?? t('logbooks.operationLogbook.filterError'));
    } finally {
      setFiltersLoading(false);
    }
  },[]);


  const fetchData = useCallback(async(params: Partial<OperationFilterParams>) => {
    setLoading(true);
    try {
      const res = await axios.post("/api/logbooks/operation/list", {
        ...params,
        user_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      const json = res.data;
      if (json.code === 200) {
        setData(json.data ?? []);
      } else {
        toast.error(json.message ?? t('logbooks.operationLogbook.loadError'));
        setData([]);
      }
    } catch (e: any) {
      toast.error(e?.message ?? t('logbooks.operationLogbook.networkError'));
      setData([]);
    } finally {
      setLoading(false);
    }
  },[]);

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
                {t('logbooks.operationLogbook.title')}
              </h1>
              <p className={`text-xs ${isDark ? "text-slate-500" : "text-slate-400"}`}>
                {t('logbooks.operationLogbook.subtitle')}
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
              {t('logbooks.operationLogbook.refresh')}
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
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {Array.from({ length: 10 }).map((_, i) => (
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
          <OperationFilterPanel
            pilots={filters.pilots}
            clients={filters.clients}
            drones={filters.drones}
            missionTypes={filters.missionTypes}
            missionCategories={filters.missionCategories}
            missionResults={filters.missionResults}
            missionStatuses={filters.missionStatuses}
            missionPlans={filters.missionPlans}
            missionGroupLabels={filters.missionGroupLabels}
            loading={loading}
            onSearch={(params) => fetchData(params)}
            isDark={isDark}
          />
        )}

        <OperationLogbookTable data={data} loading={loading} isDark={isDark} />
      </div>
    </div>
  );
}