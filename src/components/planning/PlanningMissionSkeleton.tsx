"use client";

import { Skeleton } from "../ui/skeleton";
import { useTheme } from "../useTheme";

export const PlanningMissionSkeleton = () => {
  const { isDark } = useTheme();

  const bar = isDark ? "bg-slate-800" : "";
  const card = `rounded-xl border p-5 space-y-4 ${
    isDark ? "bg-[#0c0f1a] border-slate-800" : "bg-white border-slate-200"
  }`;

  return (
    <div className={`container mx-auto p-6 space-y-4 ${isDark ? "bg-slate-950" : ""}`}>
      <Skeleton className={`h-6 w-64 ${bar}`} />
      <Skeleton className={`h-8 w-48 ${bar}`} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {[0, 1].map((i) => (
          <div key={i} className={card}>
            <div className="flex items-center justify-between">
              <Skeleton className={`h-5 w-48 ${bar}`} />
              <Skeleton className={`h-7 w-7 ${bar}`} />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Skeleton className={`h-9 ${bar}`} />
              <Skeleton className={`h-9 ${bar}`} />
              <Skeleton className={`h-9 ${bar}`} />
            </div>
            <Skeleton className={`h-9 w-full ${bar}`} />
            <Skeleton className={`h-9 w-1/3 ml-auto ${bar}`} />
          </div>
        ))}
      </div>

      {[0, 1].map((i) => (
        <div key={i} className={card}>
          <div className="flex items-center justify-between">
            <Skeleton className={`h-5 w-56 ${bar}`} />
            <Skeleton className={`h-7 w-7 ${bar}`} />
          </div>
          {[0, 1, 2, 3].map((r) => (
            <Skeleton key={r} className={`h-8 w-full ${bar}`} />
          ))}
        </div>
      ))}
    </div>
  );
};
