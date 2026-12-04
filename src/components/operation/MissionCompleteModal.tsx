"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import axios from "axios";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  FileUp,
  Loader2,
  Wrench,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { FlightLogsTab } from "./FlightLogsTab";
import { MaintenanceTab } from "./MaintenanceTab";
import { PostFlightTab, type MissionResultOption, type PostFlightState } from "./PostFlightTab";


interface ComponentInfo {
  component_id: number;
  component_type: string | null;
  component_code: string | null;
  serial_number: string | null;
  current_hours: number;
  current_flights: number;
  current_days: number;
  limit_hour: number;
  limit_flight: number;
  limit_day: number;
  maintenance_cycle_type: string;
  last_maintenance_date: string | null;
  activation_date: string | null;
  status: "OK" | "ALERT" | "DUE";
  trigger: string[];
  battery_cycle_ratio: number;
}

interface SystemData {
  tool_id: number;
  tool_code: string;
  tool_name: string;
  system_status: "OK" | "ALERT" | "DUE";
  components: ComponentInfo[];
}

interface ComponentInput {
  component_id: number;
  add_flights: number;
  add_hours: number;
  manual_cycles_input?: boolean;
}

interface FlightLog {
  log_id: number;
  log_source: "manual" | "flytbase";
  original_filename: string;
  flytbase_flight_id: string | null;
  uploaded_at: string;
  download_url: string;
}

interface MaintenanceLogEntry {
  component_id: number;
  component_code: string | null;
  add_hours: number;
  add_flights: number;
  applied_at: string;
}

interface FlytbaseFlight {
  flight_id: string;
  flight_name?: string;
  start_time?: number;
  end_time?: number;
  duration?: number;
  distance?: number;
  drone_name?: string;
  pilot_name?: string;
  mission_name?: string;
  status?: string;
}

export interface FlytbaseOrganization {
  organization_id: number;
  org_name: string;
  org_id: string;
  client_id?: number | null;
}

interface Props {
  open: boolean;
  onClose: () => void;
  onSkip?: () => void;
  toolId: number;
  missionId: number;
  isDark: boolean;
}


function hhmmToMinutes(hhmm: number): number {
  const h = Math.floor(hhmm);
  const m = Math.round((hhmm - h) * 100);
  return h * 60 + m;
}

function secondsToHhmm(seconds: number): number {
  if (seconds <= 0) return 0;
  const totalMinutes = Math.round(seconds / 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return h + m / 100;
}

const DEFAULT_ADD_HOURS_MINUTES = 30;

/** Convert an ISO timestamp to the "YYYY-MM-DDTHH:MM" format for datetime-local inputs */
function isoToLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return "";
  }
}


export function MissionCompleteModal({ open, onClose, onSkip, toolId, missionId, isDark }: Props) {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<"maintenance" | "logs" | "postFlight">("maintenance");

  // Maintenance state
  const [loadingMaint, setLoadingMaint] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [systemData, setSystemData] = useState<SystemData | null>(null);
  const [maintenanceLog, setMaintenanceLog] = useState<MaintenanceLogEntry[] | null>(null);
  const maintenanceApplied = !!maintenanceLog && maintenanceLog.length > 0;
  const [inputs, setInputs] = useState<Record<number, ComponentInput>>({});
  const [hoursRaw, setHoursRaw] = useState<Record<number, string>>({});
  const [cyclesRaw, setCyclesRaw] = useState<Record<number, string>>({});
  const [manualCyclesInput, setManualCyclesInput] = useState<Record<number, boolean>>({});

  // Logs state
  const [logs, setLogs] = useState<FlightLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [fbWindow, setFbWindow] = useState(30);
  const [loadingFlights, setLoadingFlights] = useState(false);
  const [flights, setFlights] = useState<FlytbaseFlight[]>([]);
  const [selectedFlight, setSelectedFlight] = useState<string | null>(null);
  const [attachingFlight, setAttachingFlight] = useState(false);
  const [flightsError, setFlightsError] = useState<string | null>(null);
  const [autoSyncingFlight, setAutoSyncingFlight] = useState(false);
  const [autoSyncedIds, setAutoSyncedIds] = useState<Set<number>>(new Set());

  // Organization selection for FlytBase flights
  const [organizations, setOrganizations] = useState<FlytbaseOrganization[]>([]);
  const [selectedOrganization, setSelectedOrganization] = useState<FlytbaseOrganization | null>(null);
  const [orgLoading, setOrgLoading] = useState(false);
  // false: only the orgs linked to the mission's client; true: every org assigned to the user
  const [showAllOrgs, setShowAllOrgs] = useState(false);
  // Bumped on every organizations request so a slower, older response can't overwrite a newer one
  const orgRequestRef = useRef(0);

  const selectedOrgIdRef = useRef<number | null>(null);
  useEffect(() => {
    selectedOrgIdRef.current = selectedOrganization?.organization_id ?? null;
  }, [selectedOrganization]);

  // Post-flight state
  const [loadingPostFlight, setLoadingPostFlight] = useState(true);
  const [submittingPostFlight, setSubmittingPostFlight] = useState(false);
  const [resultOptions, setResultOptions] = useState<MissionResultOption[]>([]);
  const [postFlightFromLog, setPostFlightFromLog] = useState(false);
  const [waypoints, setWaypoints] = useState<any[]>([]);
  const [loadingWaypoints, setLoadingWaypoints] = useState(false);
  const [postFlight, setPostFlight] = useState<PostFlightState>({
    actual_start: "",
    actual_end: "",
    result_id: null,
    flight_duration_min: "",
    distance_m: "",
    battery_charge_start: "",
    battery_charge_end: "",
    incident_flag: false,
    rth_unplanned: false,
    link_loss: false,
    deviation_flag: false,
    weather_temp: "",
    notes: "",
  });

  const loadMaintenance = useCallback(async () => {
    setLoadingMaint(true);
    try {
      const { data } = await axios.get(`/api/operation/board/maintenance-cycle?tool_id=${toolId}`);
      if (data.code === 1 && data.data) {
        const sys = data.data as SystemData;
        setSystemData(sys);
        const init: Record<number, ComponentInput> = {};
        const initRaw: Record<number, string> = {};
        const initCyclesRaw: Record<number, string> = {};
        const initManual: Record<number, boolean> = {};
        for (const c of sys.components) {
          const ratio = c.battery_cycle_ratio || 1;
          const remainingFlights = c.limit_flight - c.current_flights;
          const canPrefillFlight = c.limit_flight > 0 && remainingFlights >= ratio;

          const remainingHourMin = c.limit_hour > 0
            ? hhmmToMinutes(c.limit_hour) - hhmmToMinutes(c.current_hours)
            : 0;
          const canPrefillHours = c.limit_hour > 0 && remainingHourMin >= DEFAULT_ADD_HOURS_MINUTES;
          const defaultAddHours = canPrefillHours ? secondsToHhmm(DEFAULT_ADD_HOURS_MINUTES * 60) : 0;

          init[c.component_id] = { component_id: c.component_id, add_flights: canPrefillFlight ? 1 : 0, add_hours: defaultAddHours };
          initRaw[c.component_id] = canPrefillHours ? defaultAddHours.toFixed(2) : "";
          initCyclesRaw[c.component_id] = "";
          initManual[c.component_id] = false;
        }
        setInputs(init);
        setHoursRaw(initRaw);
        setCyclesRaw(initCyclesRaw);
        setManualCyclesInput(initManual);
      }
    } catch (e: any) {
      toast.error(e.response?.data?.message ?? t("operations.missionComplete.toast.loadError"));
    } finally {
      setLoadingMaint(false);
    }
  }, [toolId, t]);

  const loadMaintenanceLog = useCallback(async () => {
    try {
      const { data } = await axios.get(`/api/operation/board/maintenance-cycle/log?mission_id=${missionId}`);
      if (data.code === 1) setMaintenanceLog(data.data ?? []);
    } catch (e) {
      console.error("Failed to load maintenance log:", e);
    }
  }, [missionId]);

  const waypointsRequestRef = useRef(0);
  const waypointsAttemptedLogIdRef = useRef<number | null>(null);

 
  const loadWaypoints = useCallback(async (logId: number) => {
    waypointsAttemptedLogIdRef.current = logId;
    const requestId = ++waypointsRequestRef.current;
    setLoadingWaypoints(true);
    try {
      const { data } = await axios.get(`/api/operation/board/flight-logs/waypoints?mission_id=${missionId}`);
      if (requestId !== waypointsRequestRef.current) return;
      if (data.code === 1) {
        // data is null when the log has no GPS points: no map, but not an error.
        setWaypoints(data.data?.waypoints ?? []);
      } else {
        setWaypoints([]);
        toast.error(data.message ?? t("operations.missionComplete.toast.loadError"));
      }
    } catch (err: any) {
      if (requestId !== waypointsRequestRef.current) return;
      console.error("Error in fetching waypoints:", err);
      setWaypoints([]);
      toast.error(err.response?.data?.message ?? t("operations.missionComplete.toast.loadError"));
    } finally {
      if (requestId === waypointsRequestRef.current) setLoadingWaypoints(false);
    }
  }, [missionId, t]);

  const loadLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const { data } = await axios.get(`/api/operation/board/flight-logs?mission_id=${missionId}`);
      if (data.code === 1) {
        setLogs(data.data ?? []);
        // Load waypoints from the FlytBase log if there is one
        const flytbaseLog = data.data?.find((log: FlightLog) => log.log_source === "flytbase");
        if (flytbaseLog) {
          loadWaypoints(flytbaseLog.log_id);
        } else {
          // No log: drop any request in flight and a previous mission's path.
          waypointsRequestRef.current++;
          waypointsAttemptedLogIdRef.current = null;
          setWaypoints([]);
          setLoadingWaypoints(false);
        }
      }
    } catch (err) {
      console.log("Error in Fetching logs:", err);
    } finally {
      setLoadingLogs(false);
    }
  }, [missionId, loadWaypoints]);

  const loadPostFlight = useCallback(async () => {
    setLoadingPostFlight(true);
    try {
      const { data } = await axios.get(`/api/operation/board/post-flight?mission_id=${missionId}`);
      if (data.code === 1 && data.data) {
        const { flight, result_options } = data.data;
        setResultOptions(result_options ?? []);
        setPostFlight({
          actual_start: isoToLocalInput(flight?.actual_start),
          actual_end: isoToLocalInput(flight?.actual_end),
          result_id: flight?.fk_mission_result_type_id ?? null,
          flight_duration_min: flight?.flight_duration != null ? String(flight.flight_duration) : "",
          distance_m: flight?.distance_flown != null ? String(flight.distance_flown) : "",
          battery_charge_start: flight?.battery_charge_start != null ? String(flight.battery_charge_start) : "",
          battery_charge_end: flight?.battery_charge_end != null ? String(flight.battery_charge_end) : "",
          incident_flag: flight?.incident_flag ?? false,
          rth_unplanned: flight?.rth_unplanned ?? false,
          link_loss: flight?.link_loss ?? false,
          deviation_flag: flight?.deviation_flag ?? false,
          weather_temp: flight?.weather_temperature != null ? String(flight.weather_temperature) : "",
          notes: flight?.notes ?? "",
        });
      }
    } catch (e: any) {
      toast.error(e.response?.data?.message ?? t("operations.missionComplete.toast.loadError"));
    } finally {
      setLoadingPostFlight(false);
    }
  }, [missionId, t]);

  /**
   * Load the organization list.
   * all=false: orgs assigned to the user and linked to the mission's client.
   * all=true:  every org assigned to the user.
   * keepSelection: keep the current org if it is still listed (used when toggling);
   * false on open, so a previous mission's choice doesn't carry over.
   */
  const loadOrganizations = useCallback(async (all: boolean, keepSelection: boolean) => {
    const requestId = ++orgRequestRef.current;
    setOrgLoading(true);
    try {
      const url = all
        ? "/api/flytbase/my-organizations"
        : `/api/flytbase/my-organizations?missionId=${missionId}`;
      const { data } = await axios.get(url);
      if (requestId !== orgRequestRef.current) return;
      const orgs: FlytbaseOrganization[] = data.organizations || [];
      const currentId = keepSelection ? selectedOrgIdRef.current : null;
      const kept = currentId != null ? orgs.find((o) => o.organization_id === currentId) : undefined;
      // Otherwise preselect the org linked to the mission's client; the user can still change it.
      const linked = orgs.find((o) => o.organization_id === data.default_organization_id);
      const next = kept ?? linked ?? (orgs.length > 0 ? orgs[0] : null);
      setOrganizations(orgs);
      setShowAllOrgs(all);
      setSelectedOrganization(next);
      // Flights listed so far belong to the previous org: drop them if the org changed.
      if ((next?.organization_id ?? null) !== selectedOrgIdRef.current) {
        setFlights([]);
        setSelectedFlight(null);
        setFlightsError(null);
      }
    } catch (err) {
      if (requestId !== orgRequestRef.current) return;
      console.error('Failed to fetch organizations:', err);
      if (keepSelection) {
        // Toggle failed: keep the current list and mode as they were.
        toast.error(t("operations.missionComplete.toast.loadError"));
      } else {
        // Opening failed: don't leave a previous mission's organizations on screen.
        setOrganizations([]);
        setSelectedOrganization(null);
        setShowAllOrgs(all);
      }
    } finally {
      if (requestId === orgRequestRef.current) setOrgLoading(false);
    }
  }, [missionId, t]);

  const handleToggleShowAllOrgs = () => {
    loadOrganizations(!showAllOrgs, true);
  };

  useEffect(() => {
    if (open && toolId > 0) {
      loadMaintenance();
      loadMaintenanceLog();
      loadLogs();
      loadPostFlight();
      // Each open starts from the client-scoped list.
      setShowAllOrgs(false);
      loadOrganizations(false, false);
    }
  }, [open, toolId, loadMaintenance, loadMaintenanceLog, loadLogs, loadPostFlight, loadOrganizations]);

  // Load waypoints when switching to the post-flight tab if a FlytBase log exists but
  // they were never requested for it. Once per log, so a failed or empty result
  // doesn't refetch in a loop.
  useEffect(() => {
    if (activeTab !== "postFlight" || loadingWaypoints) return;
    const flytbaseLog = logs.find((log: FlightLog) => log.log_source === "flytbase");
    if (flytbaseLog && waypointsAttemptedLogIdRef.current !== flytbaseLog.log_id) {
      loadWaypoints(flytbaseLog.log_id);
    }
  }, [activeTab, logs, loadingWaypoints, loadWaypoints]);

  const handleOrganizationChange = (organizationId: number) => {
    const org = organizations.find((o) => o.organization_id === organizationId) ?? null;
    setSelectedOrganization(org);
    setFlights([]);
    setSelectedFlight(null);
    setFlightsError(null);
  };

  const handleHoursChange = (compId: number, rawValue: string) => {
    if (rawValue === "") {
      setHoursRaw((prev) => ({ ...prev, [compId]: "" }));
      setInputs((prev) => ({ ...prev, [compId]: { ...prev[compId], add_hours: 0 } }));
      return;
    }
    if (!/^\d{0,3}(\.\d{0,2})?$/.test(rawValue)) return;
    if (rawValue.includes(".")) {
      const minutesPart = rawValue.split(".")[1];
      if (minutesPart && minutesPart.length === 2) {
        const minutes = parseInt(minutesPart, 10);
        if (minutes > 59) return;
      }
    }
    const numValue = parseFloat(rawValue) || 0;
    if (numValue > 999.59) return;
    const comp = systemData?.components.find((c) => c.component_id === compId);
    if (comp && comp.limit_hour > 0) {
      const remainingMin = hhmmToMinutes(comp.limit_hour) - hhmmToMinutes(comp.current_hours);
      if (hhmmToMinutes(numValue) > remainingMin) return;
    }
    setHoursRaw((prev) => ({ ...prev, [compId]: rawValue }));
    setInputs((prev) => ({ ...prev, [compId]: { ...prev[compId], add_hours: numValue } }));
  };

  const handleToggleFlight = (compId: number) => {
    setInputs((prev) => ({
      ...prev,
      [compId]: { ...prev[compId], add_flights: prev[compId]?.add_flights === 1 ? 0 : 1 },
    }));
  };

  const handleManualCyclesToggle = (compId: number, checked: boolean) => {
    setManualCyclesInput((prev) => ({ ...prev, [compId]: checked }));
    setCyclesRaw((prev) => ({ ...prev, [compId]: "" }));
    setInputs((prev) => ({
      ...prev,
      [compId]: {
        ...prev[compId],
        add_flights: 0,
        manual_cycles_input: checked,
      },
    }));
    setAutoSyncedIds((prev) => {
      const next = new Set(prev);
      next.delete(compId);
      return next;
    });
  };

  const handleCyclesChange = (compId: number, rawValue: string) => {
    if (rawValue === "") {
      setCyclesRaw((prev) => ({ ...prev, [compId]: "" }));
      setInputs((prev) => ({
        ...prev,
        [compId]: { ...prev[compId], add_flights: 0, manual_cycles_input: true },
      }));
      return;
    }
    if (!/^\d{0,4}(\.\d{0,2})?$/.test(rawValue)) return;

    const numValue = parseFloat(rawValue) || 0;
    const comp = systemData?.components.find((c) => c.component_id === compId);
    if (comp && comp.limit_flight > 0) {
      const remaining = Math.round((comp.limit_flight - comp.current_flights) * 100) / 100;
      if (numValue > remaining) return;
    }

    setCyclesRaw((prev) => ({ ...prev, [compId]: rawValue }));
    setInputs((prev) => ({
      ...prev,
      [compId]: { ...prev[compId], add_flights: numValue, manual_cycles_input: true },
    }));
    setAutoSyncedIds((prev) => {
      const next = new Set(prev);
      next.delete(compId);
      return next;
    });
  };

  const handleResetHours = (compId: number) => {
    setInputs((prev) => ({ ...prev, [compId]: { ...prev[compId], add_hours: 0 } }));
    setHoursRaw((prev) => ({ ...prev, [compId]: "" }));
  };

  const handleSubmitMaintenance = async () => {
    if (!systemData || maintenanceApplied) return;
    const components = Object.values(inputs).filter((i) => i.add_flights > 0 || i.add_hours > 0);
    if (components.length === 0) { onClose(); return; }
    setSubmitting(true);
    try {
      const { data } = await axios.post("/api/operation/board/maintenance-cycle/update", {
        tool_id: toolId,
        mission_id: missionId,
        components,
      });
      if (data.code === 1) {
        toast.success(t("operations.missionComplete.toast.updateSuccess"));
        onClose();
      } else if (data.alreadyApplied) {
        toast.error(t("operations.missionComplete.toast.maintenanceAlreadyApplied"));
        loadMaintenanceLog();
      } else {
        toast.error(data.message || t("operations.missionComplete.toast.loadError"));
      }
    } catch (e: any) {
      toast.error(e.response?.data?.message ?? t("operations.missionComplete.toast.loadError"));
    } finally {
      setSubmitting(false);
    }
  };

  const handlePostFlightChange = <K extends keyof PostFlightState>(
    field: K,
    value: PostFlightState[K]
  ) => {
    setPostFlight((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmitPostFlight = async () => {
    const payload: Record<string, unknown> = {
      mission_id: missionId,
      flight_duration: postFlight.flight_duration_min ? parseInt(postFlight.flight_duration_min, 10) : null,
      actual_start: postFlight.actual_start ? new Date(postFlight.actual_start).toISOString() : null,
      actual_end: postFlight.actual_end ? new Date(postFlight.actual_end).toISOString() : null,
      distance_flown: postFlight.distance_m ? parseFloat(postFlight.distance_m) : null,
      battery_charge_start: postFlight.battery_charge_start ? parseFloat(postFlight.battery_charge_start) : null,
      battery_charge_end: postFlight.battery_charge_end ? parseFloat(postFlight.battery_charge_end) : null,
      incident_flag: postFlight.incident_flag,
      rth_unplanned: postFlight.rth_unplanned,
      link_loss: postFlight.link_loss,
      deviation_flag: postFlight.deviation_flag,
      weather_temperature: postFlight.weather_temp ? parseFloat(postFlight.weather_temp) : null,
      notes: postFlight.notes || null,
      fk_mission_result_type_id: postFlight.result_id,
    };

    setSubmittingPostFlight(true);
    try {
      const { data } = await axios.post("/api/operation/board/post-flight", payload);
      if (data.code === 1) {
        toast.success(t("operations.missionComplete.toast.postFlightSuccess"));
        onClose();
      } else {
        toast.error(data.message || t("operations.missionComplete.toast.loadError"));
      }
    } catch (e: any) {
      toast.error(e.response?.data?.message ?? t("operations.missionComplete.toast.loadError"));
    } finally {
      setSubmittingPostFlight(false);
    }
  };

  const ALLOWED_EXTENSIONS = [".zip", ".json", ".xml", ".gutma"];

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    const ext = "." + file.name.split(".").pop()?.toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      toast.error(t("operations.missionComplete.toast.invalidFileType", { types: ALLOWED_EXTENSIONS.join(", ") }));
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append("mission_id", String(missionId));
      form.append("file", file);
      const { data } = await axios.post("/api/operation/board/flight-logs/upload", form);
      if (data.code === 1) {
        toast.success(t("operations.missionComplete.toast.uploadSuccess"));
        loadLogs();
        loadPostFlight();
        setPostFlightFromLog(true);
      } else {
        toast.error(data.message ?? t("operations.missionComplete.toast.uploadFailed"));
      }
    } catch (e: any) {
      toast.error(e.response?.data?.message ?? t("operations.missionComplete.toast.uploadFailed"));
    } finally {
      setUploading(false);
    }
  };

  const handleFetchFlights = async () => {
    if (!selectedOrganization) {
      setFlightsError(t("operations.missionComplete.toast.noOrgSelected", "Select a FlytBase organization first."));
      return;
    }
    setLoadingFlights(true);
    setFlights([]);
    setSelectedFlight(null);
    setFlightsError(null);
    try {
      const { data } = await axios.get(
        `/api/flytbase/flights?window=${fbWindow}&organizationId=${selectedOrganization.organization_id}`
      );
      if (data.success) {
        setFlights(data.flights ?? []);
        if ((data.flights ?? []).length === 0) {
          setFlightsError(t("operations.missionComplete.toast.noFlightsFound"));
        }
      } else {
        setFlightsError(data.message ?? t("operations.missionComplete.toast.loadError"));
      }
    } catch (e: any) {
      setFlightsError(e.response?.data?.message ?? t("operations.missionComplete.toast.loadError"));
    } finally {
      setLoadingFlights(false);
    }
  };

  const handleWindowChange = (minutes: number) => {
    setFbWindow(minutes);
    setFlights([]);
    setSelectedFlight(null);
    setFlightsError(null);
  };

  const handleSelectFlight = (id: string) => {
    setSelectedFlight(id === selectedFlight ? null : id);
  };

  const handleAttachFlight = async () => {
    if (!selectedFlight) return;
    if (!selectedOrganization) {
      setFlightsError(t("operations.missionComplete.toast.noOrgSelected", "Select a FlytBase organization first."));
      return;
    }
    const organizationId = selectedOrganization.organization_id;
    setAttachingFlight(true);
    setFlightsError(null);
    // Capture listing metadata before state is cleared
    const selectedFlightMeta = flights.find((f) => f.flight_id === selectedFlight) ?? null;
    try {
      const { data } = await axios.post("/api/operation/board/flight-logs/flytbase", {
        mission_id: missionId,
        flight_id: selectedFlight,
        organization_id: organizationId,
      });
      if (data.code === 1) {
        toast.success(t("operations.missionComplete.toast.attachSuccess"));
        const flightId = selectedFlight;
        setSelectedFlight(null);
        setFlights([]);
        // Reloads the logs and, from the newly stored log, its waypoints.
        loadLogs();

        setAutoSyncingFlight(true);
        try {
          const { data: previewRes } = await axios.get(
            `/api/flytbase/flights/preview?flightId=${flightId}&organizationId=${organizationId}`
          );
          if (previewRes.success && previewRes.data && systemData) {
            const preview = previewRes.data;

            let durationHhmm = 0;
            let durationSeconds = 0;
            if (preview.start_time && preview.end_time) {
              const start = new Date(preview.start_time).getTime();
              const end = new Date(preview.end_time).getTime();
              if (!isNaN(start) && !isNaN(end) && end > start) {
                durationSeconds = Math.round((end - start) / 1000);
                durationHhmm = secondsToHhmm(durationSeconds);
              }
            }
            if (durationSeconds === 0 && selectedFlightMeta?.duration && selectedFlightMeta.duration > 0) {
              durationSeconds = selectedFlightMeta.duration;
              durationHhmm = secondsToHhmm(durationSeconds);
            }

            // Sync maintenance inputs
            const gutmaSnMap = new Map<string, "aircraft" | "gcs" | "battery">();
            if (preview.aircraft?.serial_number?.trim()) {
              gutmaSnMap.set(preview.aircraft.serial_number.trim(), "aircraft");
            }
            if (preview.gcs?.serial_number?.trim()) {
              gutmaSnMap.set(preview.gcs.serial_number.trim(), "gcs");
            }
            for (const p of preview.payload ?? []) {
              if (p.serial_number?.trim()) {
                gutmaSnMap.set(p.serial_number.trim(), "battery");
              }
            }

            const newSyncedIds = new Set<number>();
            setInputs((prev) => {
              const next = { ...prev };
              for (const comp of systemData.components) {
                if (!comp.serial_number) continue;
                const sn = comp.serial_number.trim();
                if (!gutmaSnMap.has(sn)) continue;
                if (manualCyclesInput[comp.component_id]) continue;
                newSyncedIds.add(comp.component_id);
                const ratio = comp.battery_cycle_ratio || 1;
                const remainingFlights = comp.limit_flight - comp.current_flights;
                const canSyncFlight = comp.limit_flight > 0 && remainingFlights >= ratio;
                const current = next[comp.component_id] ?? { component_id: comp.component_id, add_flights: 0, add_hours: 0 };
                next[comp.component_id] = {
                  ...current,
                  add_flights: canSyncFlight ? 1 : current.add_flights,
                  add_hours: comp.limit_hour > 0 && durationHhmm > 0 ? durationHhmm : current.add_hours,
                };
              }
              return next;
            });
            setHoursRaw((prev) => {
              const next = { ...prev };
              for (const comp of systemData.components) {
                if (!comp.serial_number) continue;
                if (!gutmaSnMap.has(comp.serial_number.trim())) continue;
                if (comp.limit_hour > 0 && durationHhmm > 0) {
                  next[comp.component_id] = String(durationHhmm);
                }
              }
              return next;
            });
            setAutoSyncedIds(newSyncedIds);

            // Sync post-flight fields from GUTMA
            const durationTotalMinutes = Math.round(durationSeconds / 60);
            const previewDistanceM: number | null = preview.distance_m ?? null;
            const previewBattStart: number | null = preview.battery_charge_start ?? null;
            const previewBattEnd: number | null = preview.battery_charge_end ?? null;
            setPostFlight((prev) => ({
              ...prev,
              flight_duration_min: durationTotalMinutes > 0 ? String(durationTotalMinutes) : prev.flight_duration_min,
              actual_start: preview.start_time ? isoToLocalInput(preview.start_time) : prev.actual_start,
              actual_end: preview.end_time ? isoToLocalInput(preview.end_time) : prev.actual_end,
              distance_m: previewDistanceM != null && previewDistanceM > 0 ? String(previewDistanceM) : prev.distance_m,
              battery_charge_start: previewBattStart != null ? String(previewBattStart) : prev.battery_charge_start,
              battery_charge_end: previewBattEnd != null ? String(previewBattEnd) : prev.battery_charge_end,
            }));
            if (durationTotalMinutes > 0 || preview.start_time || preview.end_time || previewDistanceM || previewBattStart != null || previewBattEnd != null) {
              setPostFlightFromLog(true);
            }

            if (newSyncedIds.size > 0) {
              toast.success(t("operations.missionComplete.toast.autoSyncSuccess", { count: newSyncedIds.size }));
              setActiveTab("maintenance");
            }
          }
        } catch {
        } finally {
          setAutoSyncingFlight(false);
        }
      } else {
        setFlightsError(data.message ?? t("operations.missionComplete.toast.loadError"));
      }
    } catch (e: any) {
      setFlightsError(e.response?.data?.message ?? t("operations.missionComplete.toast.loadError"));
    } finally {
      setAttachingFlight(false);
    }
  };

  if (!open) return null;

  const hasComponents = systemData && systemData.components.length > 0;

  const tabs = [
    { key: "maintenance" as const, icon: Wrench, label: t("operations.missionComplete.tabs.maintenance") },
    { key: "logs" as const, icon: FileUp, label: t("operations.missionComplete.tabs.flightLogs"), badge: logs.length > 0 ? logs.length : undefined },
    { key: "postFlight" as const, icon: ClipboardList, label: t("operations.missionComplete.tabs.postFlight") },
  ];

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) (onSkip ?? onClose)(); }}>
      <DialogContent
        className={cn(
          "max-w-[95vw] md:max-w-[90vw] xl:max-w-[1200px] w-full h-[85vh] overflow-hidden flex flex-col p-0",
          isDark ? "bg-[#0f1419] border-white/8" : "bg-white border-slate-200"
        )}
      >
        <DialogHeader
          className={cn(
            "relative overflow-hidden px-4 pt-5 sm:px-6 sm:pt-6 pb-0 shrink-0",
            isDark ? "bg-slate-900/60" : "bg-slate-50"
          )}
        >
          {isDark && (
            <div className="pointer-events-none absolute right-0 top-0 h-20 w-20 rounded-bl-full bg-linear-to-bl from-violet-500/10 to-transparent" />
          )}
          <div className="flex items-center gap-3 mb-3">
            <div className={cn("flex h-9 w-9 items-center justify-center rounded-lg shrink-0", isDark ? "bg-violet-500/10 text-violet-400" : "bg-violet-50 text-violet-600")}>
              <CheckCircle2 className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <DialogTitle className={cn("text-sm sm:text-base font-bold truncate", isDark ? "text-white" : "text-slate-900")}>
                {t("operations.missionComplete.title")}
              </DialogTitle>
              {systemData && (
                <p className={cn("mt-0.5 text-[11px] sm:text-[12px] truncate", isDark ? "text-slate-500" : "text-slate-400")}>
                  {systemData.tool_code}
                </p>
              )}
            </div>
          </div>

          <div className={cn("flex border-b overflow-x-auto scrollbar-none", isDark ? "border-white/6" : "border-slate-200")}>
            {tabs.map((tab) => (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={cn(
                  "flex items-center cursor-pointer gap-2 px-4 sm:px-5 py-3 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap",
                  activeTab === tab.key
                    ? isDark ? "border-violet-400 text-violet-400" : "border-violet-600 text-violet-600"
                    : isDark ? "border-transparent text-slate-500 hover:text-slate-300" : "border-transparent text-slate-500 hover:text-slate-700"
                )}
              >
                <tab.icon className="h-3.5 w-3.5 shrink-0" />
                {tab.label}
                {tab.badge != null && (
                  <span className={cn("ml-1 rounded-full px-1.5 py-0 text-[10px] font-semibold", isDark ? "bg-violet-500/20 text-violet-300" : "bg-violet-100 text-violet-700")}>
                    {tab.badge}
                  </span>
                )}
              </button>
            ))}
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4">
          {activeTab === "maintenance" && (
            <MaintenanceTab
              loadingMaint={loadingMaint}
              systemData={systemData}
              inputs={inputs}
              hoursRaw={hoursRaw}
              cyclesRaw={cyclesRaw}
              manualCyclesInput={manualCyclesInput}
              autoSyncedIds={autoSyncedIds}
              isDark={isDark}
              maintenanceApplied={maintenanceApplied}
              maintenanceLog={maintenanceLog}
              onToggleFlight={handleToggleFlight}
              onManualCyclesToggle={handleManualCyclesToggle}
              onCyclesChange={handleCyclesChange}
              onHoursChange={handleHoursChange}
              onResetHours={handleResetHours}
            />
          )}
          {activeTab === "logs" && (
            <FlightLogsTab
              logs={logs}
              loadingLogs={loadingLogs}
              uploading={uploading}
              fileInputRef={fileInputRef}
              fbWindow={fbWindow}
              loadingFlights={loadingFlights}
              flights={flights}
              selectedFlight={selectedFlight}
              attachingFlight={attachingFlight}
              autoSyncingFlight={autoSyncingFlight}
              flightsError={flightsError}
              isDark={isDark}
              organizations={organizations}
              selectedOrganization={selectedOrganization}
              orgLoading={orgLoading}
              showAllOrgs={showAllOrgs}
              onToggleShowAllOrgs={handleToggleShowAllOrgs}
              onOrganizationChange={handleOrganizationChange}
              onFileChange={handleFileChange}
              onWindowChange={handleWindowChange}
              onFetchFlights={handleFetchFlights}
              onSelectFlight={handleSelectFlight}
              onAttachFlight={handleAttachFlight}
            />
          )}
          {activeTab === "postFlight" && (
            <PostFlightTab
              data={postFlight}
              resultOptions={resultOptions}
              loading={loadingPostFlight}
              fromLog={postFlightFromLog}
              isDark={isDark}
              onChange={handlePostFlightChange}
              waypoints={waypoints}
              loadingWaypoints={loadingWaypoints}
            />
          )}
        </div>

        <div className={cn("flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 sm:px-6 py-4 border-t shrink-0", isDark ? "border-white/[0.06] bg-slate-900/30" : "border-slate-200 bg-slate-50")}>
          {onSkip && !maintenanceApplied ? (
            <div className={cn("flex items-center gap-1.5 rounded-lg px-3 py-2 text-[11px]", isDark ? "bg-amber-500/10 text-amber-400 border border-amber-500/20" : "bg-amber-50 text-amber-600 border border-amber-200")}>
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>{t("operations.missionComplete.footer.updateWarning")}</span>
            </div>
          ) : (
            <div className="hidden sm:block" />
          )}
          <div className="flex items-center justify-end gap-2 w-full sm:w-auto">
            <Button
              variant="outline"
              onClick={onSkip ?? onClose}
              className={cn(
                "h-9 px-4 text-sm cursor-pointer flex-1 sm:flex-initial",
                onSkip
                  ? isDark ? "border-amber-500/40 text-amber-400 hover:bg-amber-500/10" : "border-amber-300 text-amber-600 hover:bg-amber-50"
                  : isDark ? "border-slate-600 text-slate-300 hover:bg-slate-700" : ""
              )}
            >
              {onSkip
                ? t("operations.missionComplete.footer.backToInProgress")
                : t("operations.missionComplete.footer.close")
              }
            </Button>

            {onSkip && maintenanceApplied && (
              <Button
                onClick={onClose}
                className="h-9 cursor-pointer px-4 text-sm bg-emerald-600 hover:bg-emerald-500 text-white flex-1 sm:flex-initial"
              >
                {t("operations.missionComplete.footer.saveToDone")}
              </Button>
            )}

            {activeTab === "maintenance" && !maintenanceApplied && (
              <Button
                onClick={handleSubmitMaintenance}
                disabled={submitting || loadingMaint || !hasComponents}
                className="h-9 cursor-pointer px-4 text-sm bg-violet-600 hover:bg-violet-500 text-white flex-1 sm:flex-initial"
              >
                {submitting
                  ? <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> {t("operations.missionComplete.footer.updating")}</>
                  : t("operations.missionComplete.footer.updateMaintenance")
                }
              </Button>
            )}

            {activeTab === "postFlight" && (
              <Button
                onClick={handleSubmitPostFlight}
                disabled={submittingPostFlight || loadingPostFlight}
                className="h-9 cursor-pointer px-4 text-sm bg-violet-600 hover:bg-violet-500 text-white flex-1 sm:flex-initial"
              >
                {submittingPostFlight
                  ? <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> {t("operations.missionComplete.footer.saving")}</>
                  : t("operations.missionComplete.footer.savePostFlight")
                }
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}