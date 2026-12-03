export type OperationStatus = 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | 'ABORTED';

export const DFLIGHT_CIRCLE_MAX_RADIUS_M = 250;

export interface DFlightTrajectoryCircle {
  type: 'circle';
  center: { lat: number; lng: number };
  radius_m: number;
}

export interface Operation {
  pilot_mission_id: number;
  mission_code: string;
  mission_name: string;
  mission_description: string | null;
  scheduled_start: string | null;
  actual_start: string | null;
  actual_end: string | null;
  flight_duration: number | null;
  location: string | null;
  location_latitude?: number | null;
  location_longitude?: number | null;
  location_pseudo_name?: string | null;
  distance_flown: number | null;
  max_altitude: number | null;
  notes: string | null;
  fk_pilot_user_id: number;
  fk_tool_id: number | null;
  has_operation_zones?: boolean;
  fk_mission_status_id: number | null;
  fk_planning_id: number | null;
  fk_erp_group_id?: number | null;
  fk_mission_type_id?: number | null;
  fk_mission_category_id?: number | null;
  fk_luc_procedure_id?: number | null;
  luc_procedure_progress?: Record<string, Record<string, string>> | null;
  luc_completed_at?: string | null;
  pilot_name?: string | null;
  tool_code?: string | null;
  primary_component_code?: string | null;
  status_name?: string | null;
  client_name?: string | null;
  category_name?: string | null;
  type_name?: string | null;
  planning_name?: string | null;
  attachment_count?: number;
  flight_mode?: string | null;
  op_type?: string | null;
  mission_metadata?: {
    visual_observers?: { user_id: number; name: string }[];
    flight_mode?: string;
    op_type?: string;
    is_recurrent?: boolean;
    recurrent_days_of_week?: number[];
    recurrent_end_date?: string;
    recurring_group_id?: string;
    uspace_id?: string;
    is_imported?: boolean;
    location_latitude?: number;
    location_longitude?: number;
    location_pseudo_name?: string;
  } | null;
  dflight_mission_id?: string | null;
  dflight_flight_authorisation_status?: string | null;
  dflight_skip_authorization?: boolean | null;
  opm_approval_status?: 'PENDING' | 'APPROVED' | 'DENIED' | null;
  opm_approval_department?: string | null;
  opm_approval_note?: string | null;
  opm_approval_decided_at?: string | null;
  opm_approval_decided_by_admin?: boolean;
  opm_approval_auto?: boolean;
  dflight_trajectory_data?: DFlightTrajectoryCircle | null;
  is_imported?: boolean;
  created_at: string;
  updated_at: string;
}

export interface ListOperationsQuerySchema {
  page: number;
  pageSize: number;
  status?: string;
  search?: string;
  pilot_id?: number;
  tool_id?: number;
  client_id?: number;
  date_start?: string;
  date_end?: string;
  group_label?: string;
}
export type CreateOperationSchema = {
  mission_code: string;
  mission_name: string;
  mission_description?: string | null;
  status_name: string;
  scheduled_start?: string | null;
  actual_end?: string | null;
  location?: string | null;
  location_latitude?: number | null;
  location_longitude?: number | null;
  location_pseudo_name?: string | null;
  notes?: string | null;
  fk_pilot_user_id: number;
  fk_tool_id?: number | null;
  fk_client_id?: number | null;
  fk_planning_id?: number | null;
  fk_mission_planning_id?: number | null;
  fk_mission_type_id?: number | null;
  fk_mission_category_id?: number | null;
  fk_luc_procedure_id: number;
  flight_mode?: string | null;
  op_type?: string | null;
  mission_group_label?: string | null;
  is_recurrent?: boolean;
  recurrent_days_of_week?: number[] | null;
  recurrent_end_date?: string | null;
  uspace_id?: string | null;
  dflight_skip_authorization?: boolean;
  dflight_trajectory_data?: DFlightTrajectoryCircle | null;
};
export type UpdateOperationSchema = {
  mission_code?: string;
  mission_name?: string;
  mission_description?: string | null;
  scheduled_start?: string | null;
  actual_start?: string | null;
  actual_end?: string | null;
  flight_duration?: number | null;
  location?: string | null;
  location_latitude?: number | null;
  location_longitude?: number | null;
  location_pseudo_name?: string | null;
  notes?: string | null;
  fk_pilot_user_id?: number;
  fk_tool_id?: number | null;
  fk_client_id?: number | null;
  fk_planning_id?: number | null;
  fk_mission_status_id?: number;
  distance_flown?: number | null;
  max_altitude?: number | null;
  flight_mode?: string | null;
  op_type?: string | null;
  mission_group_label?: string | null;
  uspace_id?: string | null;
  dflight_skip_authorization?: boolean;
  dflight_trajectory_data?: DFlightTrajectoryCircle | null;
};
export interface OperationAttachment {
  attachment_id: number;
  fk_ticket_id: number;
  file_name: string;
  file_key: string;
  file_type: string | null;
  file_size: number | null;
  file_description: string | null;
  s3_bucket: string;
  s3_region: string;
  s3_url: string;
  uploaded_by: string | null;
  uploaded_at: string;
  download_url?: string;
}

export interface CreateOperationInput {
  mission_code: string;
  mission_name: string;
  mission_description?: string;
  scheduled_start?: string;
  location?: string;
  notes?: string;
  fk_pilot_user_id: number;
  fk_tool_id?: number;
  fk_planning_id?: number;
}

export interface UpdateOperationInput extends Partial<CreateOperationInput> {
  actual_start?: string;
  actual_end?: string;
  flight_duration?: number;
  distance_flown?: number;
  max_altitude?: number;
  fk_mission_status_id?: number;
}

export interface OperationsListResponse {
  data: Operation[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AttachmentUploadResponse {
  attachment: OperationAttachment;
  presignedDownloadUrl: string;
}

export interface PilotOption {
  user_id: number;
  first_name: string;
  last_name: string;
}

export interface ToolOption {
  tool_id: number;
  tool_name: string;
  tool_code: string;
}


export type MissionStatusCode = "00" | "05" | "10" | "99" | "101";

export interface MissionLimitValues {
  MISSION_LIMIT_ROUTE_ALTITUDE_MT: number;
  MISSION_LIMIT_TAKE_OFF_ALTITUDE_MT: number;
  MISSION_LIMIT_GO_TO_SAFE_ALTITUDE_MT: number;
  MISSION_LIMIT_ROUTE_SPEED_MS: number;
  MISSION_LIMIT_ON_RF_LINK_LOSS: string;
}

export interface MissionPlanningLimit {
  MISSION_LIMIT_VALUES: MissionLimitValues;
}

export interface Mission {
  mission_id: number;
  mission_code: string | null;
  op_type: string | null;
  fk_owner_id: number;
  fk_vehicle_id: number;
  fk_pic_id: number;
  fk_status_id: number;
  fk_mission_type_id: number;
  fk_mission_category_id: number;
  fk_result_id: number;
  fk_client_id: number;
  fk_mission_planning_id: number;
  mission_status_code: MissionStatusCode;
  mission_status_desc: string;
  mission_type_desc: string;
  mission_category_desc: string;
  mission_result_desc: string;
  mission_planning_code: string;
  mission_planning_desc: string;
  mission_planning_limit_json: string;
  pic_fullname: string;
  client_name: string;
  vehicle_code: string;
  vehicle_desc: string;
  /** The mission's system has operation zones defined (drives the zones map button). */
  has_operation_zones?: boolean;
  mission_name: string | null;
  planned_at: string | null;
  official_start: string | null;
  official_end: string | null;
  date_start: string;
  time_start: string;
  date_end: string | null;
  time_end: string | null;
  flown_time: number | null;
  flown_meter: number | null;
  mission_notes: string | null;
  mission_group_label: string | null;
  recurring_group_id: string | null;
  mission_waypoint: string | null;
  incident_flag: number;
  rth_unplanned: number;
  link_loss: number;
  deviation_flag: number;
  maintenance_status?: 'OK' | 'ALERT' | 'DUE' | 'IN_MAINTENANCE';
  last_closed_ticket?: {
    ticket_id: number;
    closed_at: string;
    note: string | null;
  } | null;
  fk_luc_procedure_id: number | null;
  luc_procedure_progress: Record<string, Record<string, string>> | null;
  luc_completed_at: string | null;
  dflight_mission_id?: string | null;
  dflight_mission_status?: string | null;
  dflight_flight_authorisation_status?: string | null;
  dflight_flight_clearance_status?: string | null;
  dflight_skip_authorization?: boolean | null;
  opm_approval_status?: 'PENDING' | 'APPROVED' | 'DENIED' | null;
  opm_approval_decided_at?: string | null;
  opm_approval_decided_by_admin?: boolean;
  opm_approval_auto?: boolean;
}

export interface MissionBoardData {
  scheduled: Mission[];
  in_progress: Mission[];
  done: Mission[];
}

export interface UpdateMissionStatusPayload {
  owner_id: number;
  mission_id: number;
  vehicle_id: number | null;
  status_id: number;
  workflow_mission_status: "_START" | "_END" | "_REVERT";
  pilot_id?: number | null;
}


export type OperationCalenderStatus = 'Scheduled' | 'In Progress' | 'Completed' | 'Cancelled'

export type OperationItem = {
  pilot_mission_id: number
  mission_name: string | null
  mission_code: string | null
  scheduled_start: string | null
  scheduled_end: string | null
  actual_start: string | null
  actual_end: string | null
  status_name: OperationCalenderStatus | null
  fk_pilot_user_id: number | null
  fk_tool_id: number | null
  fk_mission_type_id: number | null
  fk_mission_category_id: number | null
  fk_planning_id: number | null
  fk_owner_id: number
  location: string | null
  notes: string | null
  pilot_name?: string | null
  vehicle_code?: string | null
  tool_status?: string | null
}

export type OperationCalendarEvent = {
  id: string
  title: string
  start: string
  end: string
  color: string
  status: OperationCalenderStatus | null
  operation: OperationItem
  tool_status?: string | null
}

export type CreateOperationCalendarInput = {
  mission_name: string
  mission_code?: string
  scheduled_start: string
  scheduled_end: string
  fk_pilot_user_id: number
  fk_tool_id?: number | null
  fk_client_id?: number | null
  fk_mission_type_id?: number | null
  fk_mission_category_id?: number | null
  fk_planning_id?: number | null
  location?: string
  notes?: string
  status_name?: string
  fk_luc_procedure_id: number
  luc_procedure_steps?: Record<string, unknown> | null
  created_by_user_id?: number
}

export type CalendarEvent = OperationCalendarEvent


export interface PilotDeclaration {
  declaration_id: number;
  fk_user_id: number;
  fk_tool_id: number | null;
  declaration_type: string | null;
  declaration_date: string | null;
  declaration_data: Record<string, unknown> | null;
  checklist_completed: boolean;
  declared_at: string | null;
}

export interface InsertPilotDeclarationPayload {
  fk_tool_id?: number | null;
  declaration_type: string;
  declaration_data: Record<string, unknown>;
}

export interface DailyDeclarationCheckResponse {
  code: number;
  check_daily_declaration: "Y" | "N";
}