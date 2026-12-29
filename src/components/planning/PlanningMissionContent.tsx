"use client";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuthorization } from "@/components/authorization/AuthorizationProvider";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { FC, useCallback, useEffect, useRef, useState } from "react";
import EditPlanningRequestCard from "./EditPlanningRequestCard";
import MissionPlanningLogbookAddNew from "./MissionPlanningLogbookAddNew";
import MissionPlanningLogbookTable from "./MissionPlanningLogbookTable";
import MissionTestLogbookModal from "./MissionTestLogbookModal";
import RepositoryFilesCard from "./RepositoryFilesCard";

import type {
  DroneTool,
  PlanningData,
  PlanningLogbookRow,
  RepositoryFile
} from "@/config/types/evaluation-planning";
import { usePermissions } from "@/components/permissions/PermissionsProvider";
import { SessionUser } from "@/lib/auth/server-session";
import { applyFresh, REFRESH_MS, settleAll, useAutoRefresh } from "@/components/useAutoRefresh";
import axios from "axios";
import { getRequestErrorMessage } from "@/lib/api-error-message";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import Breadcrumbs from "../Breadcrumbs";
import { useTheme } from "../useTheme";
import { PlanningCommunicationTable } from "../tables/PlanningCommunicationTable";
import { PlanningMissionSkeleton } from "./PlanningMissionSkeleton";
import { PlanningTaskTableSection } from "./PlanningTaskTableSection";
interface PlanningMissionProps {
  user: SessionUser
}
export const PlanningMissionContent: FC<PlanningMissionProps> = ({ user }) => {
  const { t } = useTranslation();
  const { requireAuthorization } = useAuthorization();
  const { isDark } = useTheme();
  const searchParams = useSearchParams();
  const router = useRouter();

  const { canEdit, canDelete } = usePermissions();
  const userCanEditPlanning = canEdit('planning_evaluation');
  const userCanAddMission = canEdit('logbook_planned_mission');
  const userCanDeleteLogbook = canDelete('logbook_planned_mission');

  const c_id = parseInt(searchParams.get("c_id") || "0");
  const e_id = parseInt(searchParams.get("e_id") || "0");
  const p_id = parseInt(searchParams.get("p_id") || "0");

  const [planningData, setPlanningData] = useState<PlanningData | null>(null);
  const [logbookList, setLogbookList] = useState<PlanningLogbookRow[]>([]);
  const [droneTools, setDroneTools] = useState<DroneTool[]>([]);
  const [repoLogbookFiles, setRepoLogbookFiles] = useState<RepositoryFile[]>([]);
  const [repoTestFiles, setRepoTestFiles] = useState<RepositoryFile[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [initialLoad, setInitialLoad] = useState<boolean>(true);
  const [openedRowId, setOpenedRowId] = useState<number | null>(null);

  const [showEditPlanning, setShowEditPlanning] = useState<boolean>(true);
  const [showAddNewMission, setShowAddNewMission] = useState<boolean>(true);
  const [showLogbookTable, setShowLogbookTable] = useState<boolean>(true);
  const [showRepoFiles, setShowRepoFiles] = useState<boolean>(true);

  const [deleteDialogOpen, setDeleteDialogOpen] = useState<boolean>(false);
  const [idToDelete, setIdToDelete] = useState<number | null>(null);

  const [testModalOpen, setTestModalOpen] = useState<boolean>(false);
  const [testModalRow, setTestModalRow] = useState<PlanningLogbookRow | null>(null);

  const [commRefreshKey, setCommRefreshKey] = useState(0);

  const isInitialLoadRef = useRef(true);

  useEffect(() => {
    if (!c_id || !e_id || !p_id) {
      router.replace("/planning/planning-dashboard");
    }
  }, [c_id, e_id, p_id, router]);

  const loadPageData = useCallback(async () => {
    if (!p_id) return;
    if (isInitialLoadRef.current) setLoading(true);

    try {
      const [
        planningRes,
        logbookRes,
        toolsRes,
        repoLogbookRes,
        repoTestRes,
      ] = await Promise.all([
        axios.post("/api/evaluation/planning/planning-data", { e_id: p_id }),
        axios.post("/api/evaluation/planning/logbook", { p_id }),
        axios.post("/api/evaluation/planning/drone", {
          client_id: c_id,
          active: "ALL",
          status: "ALL",
        }),
        axios.post("/api/evaluation/planning/repository", {
          id: p_id,
          repository_type: "mission_planning_logbook",
        }),
        axios.post("/api/evaluation/planning/repository", {
          id: p_id,
          repository_type: "mission_planning_test_logbook",
        }),
      ]);

      setPlanningData(planningRes.data.data ?? null);
      setLogbookList(logbookRes.data.data ?? []);
      setDroneTools(toolsRes.data.data ?? []);
      setRepoLogbookFiles(repoLogbookRes.data.data ?? []);
      setRepoTestFiles(repoTestRes.data.data ?? []);

    } catch (err: any) {
      console.error("Failed to load page data:", err);
      toast.error(t("planning.missionPlanning.loadError"));
    } finally {
      setLoading(false);
      if (isInitialLoadRef.current) {
        isInitialLoadRef.current = false;
        setInitialLoad(false);
      }
    }
  }, [p_id, c_id, t]);

  useEffect(() => {
    loadPageData();
  }, [loadPageData]);

  // The planning itself is left out: it fills the edit form, and a refresh would overwrite what is being typed.
  // Tasks and communications refresh themselves.
  useAutoRefresh(async (isCurrent) => {
    const [logbookRes, repoLogbookRes, repoTestRes] = await settleAll([
      axios.post("/api/evaluation/planning/logbook", { p_id }),
      axios.post("/api/evaluation/planning/repository", { id: p_id, repository_type: "mission_planning_logbook" }),
      axios.post("/api/evaluation/planning/repository", { id: p_id, repository_type: "mission_planning_test_logbook" }),
    ] as const);
    if (!isCurrent()) return;
    applyFresh(setLogbookList, logbookRes?.data.data);
    applyFresh(setRepoLogbookFiles, repoLogbookRes?.data.data);
    applyFresh(setRepoTestFiles, repoTestRes?.data.data);
  }, REFRESH_MS.standard, { enabled: p_id > 0, isBusy: () => loading || idToDelete !== null });

  const handleOpenRow = (missionPlanningId: number) => {
    setOpenedRowId(missionPlanningId);
    setShowAddNewMission(true);
    setShowEditPlanning(true);
  };

  const confirmDelete = (id: number) => {
    setIdToDelete(id);
    setDeleteDialogOpen(true);
  };

  const handleDeleteLogbook = async () => {
    if (idToDelete === null) return;

    try {
      await requireAuthorization({
        actionType: 'delete',
        entityType: 'mission_planning_logbook',
        entityId: String(idToDelete),
        label: `Delete Mission Planning Logbook: #${idToDelete}`,
      });
    } catch {
      return;
    }

    const previousList = [...logbookList];
    try {
      setLogbookList((prev) =>
        prev.filter((item) => item.mission_planning_id !== idToDelete)
      );
      if (openedRowId === idToDelete) setOpenedRowId(null);
      await axios.post("/api/evaluation/planning/delete-mission-planning", {
        mission_planning_id: idToDelete,
      });
      toast.success(t("planning.missionPlanning.deleteSuccess"));
    } catch (err) {
      setLogbookList(previousList);
      console.error("Delete failed:", err);
      toast.error(getRequestErrorMessage(err, t("planning.missionPlanning.deleteFailed")));
    } finally {
      setIdToDelete(null);
      setDeleteDialogOpen(false);
    }
  };

  const handleAddMissionPlanning = async (
    formData: FormData
  ): Promise<{ success: boolean }> => {
    try {
      await axios.post(
        "/api/evaluation/planning/add-mission-planning",
        formData
      );
      await loadPageData();
      setOpenedRowId(null);
      toast.success(t("planning.missionPlanning.addSuccess"));
      return { success: true };
    } catch (err: any) {
      console.error("Add failed:", err);
      const data = axios.isAxiosError(err) ? err.response?.data : undefined;
      const fieldMsg = data?.errors
        ? (Object.values(data.errors).flat().find(Boolean) as string | undefined)
        : undefined;
      toast.error(fieldMsg ?? data?.message ?? t("planning.missionPlanning.addFailed"));
      return { success: false };
    }
  };

  const handleUpdatePlanning = async (
    formData: Record<string, unknown>
  ): Promise<{ success: boolean }> => {
    try {
      await axios.post("/api/evaluation/planning/update-planning", formData);
      await loadPageData();
      toast.success(t("planning.missionPlanning.updated"));
      return { success: true };
    } catch (err) {
      console.error("Update failed:", err);
      const data = axios.isAxiosError(err) ? err.response?.data : undefined;
      const fieldMsg = data?.errors
        ? (Object.values(data.errors).flat().find(Boolean) as string | undefined)
        : undefined;
      toast.error(fieldMsg ?? data?.message ?? data?.error ?? t("planning.evaluation.updateFailed"));
      return { success: false };
    }
  };

  const handleManageLogbook = (row: PlanningLogbookRow) => {
    router.push(
      `/planning/planning-mission?c_id=${c_id}&e_id=${e_id}&p_id=${p_id}&mp_id=${row.mission_planning_id}`
    );
  };

  const handleOpenTestLogbook = (row: PlanningLogbookRow) => {
    setTestModalRow(row);
    setTestModalOpen(true);
  };

  const handleTestModalStatusChanged = () => {
    loadPageData();
  };

  const ToggleIcon = ({ show }: { show: boolean }) =>
    show ? (
      <ChevronUp className="h-4 w-4" />
    ) : (
      <ChevronDown className="h-4 w-4" />
    );

  if (loading && initialLoad) {
    return (
      <PlanningMissionSkeleton />
    );
  }

  const breadcrumbItems = [
    {
      label: t("planning.dashboard.title"),
      href: "/planning/planning-dashboard",
    },
    { label: t("planning.missionPlanning.planningMission"), href: "#" },
  ];

  return (
    <div className={`w-full min-h-screen px-3 sm:px-6 space-y-4 ${isDark ? "bg-slate-950" : ""}`}>
      <div
        className={`top-0 py-2 z-10 backdrop-blur-md transition-all -mx-3 sm:-mx-6 mt-0 mb-6 px-3 sm:px-6 py-4 ${isDark
          ? "bg-[#0c0f1a] border-b border-slate-800"
          : "bg-white/80 border-b border-slate-200 shadow-[0_1px_3px_rgba(0,0,0,0.06)]"
          }`}
      >
        <div className="mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-1 h-8 rounded-full bg-violet-600 shrink-0" />
            <div className="min-w-0">
              <h1
                className={`font-semibold text-base tracking-tight flex flex-wrap items-center gap-x-2 gap-y-0.5 ${isDark ? "text-slate-100" : "text-slate-900"
                  }`}
              >
                {t("planning.missionPlanning.planningMission")}
                {planningData?.planning_code && (
                  <span
                    className={`font-normal text-sm opacity-70 ${isDark ? "text-slate-400" : "text-slate-500"
                      }`}
                  >
                    — {planningData.planning_code}
                  </span>
                )}
              </h1>
              <p
                className={`text-xs ${isDark ? "text-slate-500" : "text-slate-400"
                  }`}
              >
                {t("planning.missionPlanning.subtitle")}
              </p>
            </div>
          </div>
        </div>
      </div>

      <Breadcrumbs items={breadcrumbItems} isDark={isDark} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {userCanEditPlanning && (
          <Card className={isDark ? "bg-slate-950 border-slate-800" : "bg-white"}>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className={`text-base ${isDark ? "text-slate-100" : "text-slate-900"}`}>
                {t("planning.editPlanning.editTitle")}
              </CardTitle>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowEditPlanning(!showEditPlanning)}
                className={isDark ? "hover:bg-slate-800 text-slate-400" : ""}
              >
                <ToggleIcon show={showEditPlanning} />
              </Button>
            </CardHeader>
            {showEditPlanning && (
              <CardContent className="p-0">
                <EditPlanningRequestCard
                  isDark={isDark}
                  planningData={planningData}
                  clinetId={c_id}
                  evaluationId={e_id}
                  planningId={p_id}
                  onUpdate={handleUpdatePlanning}
                />
              </CardContent>
            )}
          </Card>
        )}

        {userCanAddMission && (
          <Card className={isDark ? "bg-slate-950 border-slate-800" : "bg-white"}>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className={`text-base ${isDark ? "text-slate-100" : "text-slate-900"}`}>
                {t("planning.missionPlanning.addNew")}
              </CardTitle>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowAddNewMission(!showAddNewMission)}
                className={isDark ? "hover:bg-slate-800 text-slate-400" : ""}
              >
                <ToggleIcon show={showAddNewMission} />
              </Button>
            </CardHeader>
            {showAddNewMission && (
              <CardContent className="p-0">
                <MissionPlanningLogbookAddNew
                  isDark={isDark}
                  planningId={p_id}
                  evaluationId={e_id}
                  clientId={c_id}
                  droneTools={droneTools}
                  onSubmit={handleAddMissionPlanning}
                  defaultLimitJson={planningData?.default_limit_json || ""}
                />
              </CardContent>
            )}
          </Card>
        )}
      </div>

      <Card className={isDark ? "bg-slate-950 border-slate-800" : "bg-white"}>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className={`text-base ${isDark ? "text-slate-100" : "text-slate-900"}`}>
            {t("planning.missionPlanning.logbook")}
          </CardTitle>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowLogbookTable(!showLogbookTable)}
            className={isDark ? "hover:bg-slate-800 text-slate-400" : ""}
          >
            <ToggleIcon show={showLogbookTable} />
          </Button>
        </CardHeader>
        {showLogbookTable && (
          <CardContent>
            <MissionPlanningLogbookTable
              isDark={isDark}
              data={logbookList}
              openedRowId={openedRowId}
              onOpen={handleOpenRow}
              onDelete={confirmDelete}
              onManage={handleManageLogbook}
              onTestLogbook={handleOpenTestLogbook}
              canDelete={userCanDeleteLogbook}
            />
          </CardContent>
        )}
      </Card>


      <PlanningTaskTableSection
        isDark={isDark}
        planningId={p_id}
        clientId={c_id}
        evaluationId={e_id}
        ownerId={user.ownerId}
        onCommunicationSent={() => setCommRefreshKey((k) => k + 1)}
      />

      <PlanningCommunicationTable planningId={p_id} refreshKey={commRefreshKey} />

      <Card className={isDark ? "bg-slate-950 border-slate-800" : ""}>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className={`text-base ${isDark ? "text-slate-100" : ""}`}>
            {t("planning.missionPlanning.repositoryFiles")}
          </CardTitle>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowRepoFiles(!showRepoFiles)}
            className={isDark ? "hover:bg-slate-800 text-slate-400" : ""}
          >
            <ToggleIcon show={showRepoFiles} />
          </Button>
        </CardHeader>
        {showRepoFiles && (
          <CardContent className="p-0">
            <RepositoryFilesCard
              logbookFiles={repoLogbookFiles}
              testFiles={repoTestFiles}
              onFileDeleted={loadPageData}
              isDark={isDark}
            />
          </CardContent>
        )}
      </Card>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent className={isDark ? "bg-[#0c0f1a] border-slate-800 text-slate-100" : ""}>
          <AlertDialogHeader>
            <AlertDialogTitle className={isDark ? "text-slate-100" : ""}>
              {t("planning.missionPlanning.deleteTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription className={isDark ? "text-slate-400" : ""}>
              {t("planning.missionPlanning.deleteDesc")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className={isDark ? "bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700 hover:text-white" : ""}>
              {t("planning.form.no")}
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteLogbook} className="bg-red-600 hover:bg-red-700 text-white">
              {t("planning.actions.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {testModalRow && (
        <MissionTestLogbookModal
          isDark={isDark}
          open={testModalOpen}
          onOpenChange={setTestModalOpen}
          missionPlanningId={testModalRow.mission_planning_id}
          planningId={p_id}
          evaluationId={e_id}
          missionPlanningActive={testModalRow.mission_planning_active ?? "N"}
          onStatusChanged={handleTestModalStatusChanged}
        />
      )}
    </div>
  );
}