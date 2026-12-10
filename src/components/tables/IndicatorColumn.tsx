import { FeatureGate } from "@/components/permissions/FeatureGate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SpiKpiDefinition } from "@/config/types/safetyMng";
import { createColumnHelper } from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ClipboardList, Pencil, RefreshCw, ToggleLeft, ToggleRight } from "lucide-react";

const columnHelper = createColumnHelper<SpiKpiDefinition>();

export const getIndicatorColumns = (
  isDark: boolean,
  onEdit: (row: SpiKpiDefinition) => void,
  onToggle: (row: SpiKpiDefinition) => void,
  isToggling: number | null,
  areaColors: Record<string, string>,
  t: any,
  onLogValue?: (row: SpiKpiDefinition) => void,
) => [
    columnHelper.accessor("indicator_code", {
      header: t('safety.spiKpi.table.indicatorCode'),
      cell: (info) => (
        <span className={`text-xs font-semibold ${isDark ? "text-slate-300" : "text-gray-700"}`}>
          {info.getValue()}
        </span>
      ),
    }),
    columnHelper.accessor("indicator_area", {
      header: t('safety.spiKpi.table.area'),
      cell: (info) => (
        <Badge
          variant="outline"
          className={`text-[10px] font-bold py-0 ${areaColors[info.getValue()] || "border-gray-200" + (isDark ? " text-gray-100" : " text-gray-900")}`}
        >
          {info.getValue()}
        </Badge>
      ),
    }),
    columnHelper.display({
      id: "details",
      header: t('safety.spiKpi.table.name'),
      cell: ({ row }) => (
        <div>
          <p className={`text-xs font-semibold ${isDark ? "text-slate-300" : "text-gray-700"}`}>
            {row.original.indicator_name}
          </p>
          <p className={`text-xs truncate max-w-xs ${isDark ? "text-slate-500" : "text-gray-400"}`}>
            {row.original.indicator_desc}
          </p>
        </div>
      ),
    }),
    columnHelper.display({
      id: "target",
   header: t('safety.spiKpi.table.target'),
      cell: ({ row }) => {
        const lowerIsBetter = row.original.target_direction === 'LOWER_IS_BETTER'
        return (
          <div className="text-xs flex items-center gap-1">
            <span className={isDark ? "text-slate-300" : "text-gray-700"}>{row.original.target_value}</span>
            <span className={`text-[10px] italic ${isDark ? "text-gray-500" : "text-gray-400"}`}>
              {row.original.unit}
            </span>
            <span title={lowerIsBetter ? t('safety.spiKpi.form.lowerIsBetter') : t('safety.spiKpi.form.higherIsBetter')}>
              {lowerIsBetter
                ? <ArrowDown className="w-3 h-3 text-gray-400" />
                : <ArrowUp className="w-3 h-3 text-gray-400" />}
            </span>
          </div>
        )
      },
    }),
    columnHelper.accessor("is_active", {
    header: t('safety.spiKpi.table.status'),
      cell: (info) => {
        const active = info.getValue() === 1;
        return (
          <div className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${active
              ? "bg-green-50 text-green-700 border-green-200 dark:bg-green-500/15 dark:text-green-300 dark:border-green-500/30"
              : "bg-gray-50 text-gray-600 border-gray-200 dark:bg-slate-800/50 dark:text-slate-300 dark:border-slate-700"
            }`}>
            <span className={`w-1.5 h-1.5 rounded-full ${active ? "bg-green-600 animate-pulse" : "bg-gray-400"}`} />
        {active ? t('safety.spiKpi.table.active') : t('safety.spiKpi.table.disabled')}
          </div>
        );
      },
    }),
    columnHelper.display({
      id: "actions",
      header: "",
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-2">
          {onLogValue && (
            <Button
              size="icon"
              variant="ghost"
              onClick={() => onLogValue(row.original)}
              title={t('safety.spiKpi.table.logMeasurement')}
              className="h-8 w-8 text-violet-600 hover:text-violet-700 hover:bg-violet-50"
            >
              <ClipboardList className="w-3.5 h-3.5" />
            </Button>
          )}
          <FeatureGate feature="safety_spi_kpi_definitions" require="edit">
            <Button
              size="icon"
              variant="ghost"
              onClick={() => onEdit(row.original)}
              className="h-8 w-8 text-blue-600 hover:text-blue-700 hover:bg-blue-50"
            >
              <Pencil className="w-3.5 h-3.5" />
            </Button>
          </FeatureGate>
          <FeatureGate feature="safety_spi_kpi_definitions" require="edit">
            <Button
              size="icon"
              variant="ghost"
              onClick={() => onToggle(row.original)}
              disabled={isToggling === row.original.id}
              className={`h-8 w-8 ${row.original.is_active === 1
                  ? "text-orange-500 hover:bg-orange-50"
                  : "text-gray-400 hover:bg-gray-100"
                }`}
            >
              {isToggling === row.original.id ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : row.original.is_active === 1 ? (
                <ToggleRight className="w-5 h-5" />
              ) : (
                <ToggleLeft className="w-5 h-5" />
              )}
            </Button>
          </FeatureGate>
        </div>
      ),
    }),
  ];