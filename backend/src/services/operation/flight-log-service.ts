'use server';

import { env } from '@/backend/config/env';
import { prisma } from '@/lib/prisma';
import { serialInList } from '@/lib/serial-number';
import { getFlytbaseCredentials, getFlytbaseCredentialsForCompany } from '@/backend/services/integrations/flytbase-service';
import { getOrganizationCredentials } from '@/backend/services/integrations/flytbase-organization-service';
import { GutmaWaypoint, parseGutmaFlightData, parseGutmaFlightPreview } from '@/backend/services/integrations/gutma-parser';
import { assertMissionEditable } from '@/backend/services/operation/mission-lock';
import { COMPLETED_STATUS_CODE_ALIASES, resolveOwnerStatusId } from '@/backend/services/operation/operation-board-service';
import { BUCKET, getPresignedDownloadUrl, s3 } from '@/lib/s3Client';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import JSZip from 'jszip';

const GUTMA_DOWNLOAD_MAX_ATTEMPTS = 5;
const GUTMA_DOWNLOAD_RETRY_DELAY_MS = 1_000;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchGutmaFromFlytbase(
  gutmaUrl: string,
  creds: { token: string; orgId: string }
): Promise<Response> {
  let lastError: unknown;
  let lastWasTimeout = false;

  for (let attempt = 1; attempt <= GUTMA_DOWNLOAD_MAX_ATTEMPTS; attempt++) {
    try {
      const upstream = await fetch(gutmaUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${creds.token}`,
          'org-id': creds.orgId,
        },
        signal: AbortSignal.timeout(30_000),
      });

      if (upstream.ok) return upstream;

      const errText = await upstream.text().catch(() => '');
      lastError = new Error(`FlytBase returned ${upstream.status}: ${errText.slice(0, 200)}`);
      lastWasTimeout = false;
    } catch (err: any) {
      lastError = err;
      lastWasTimeout = err?.name === 'TimeoutError';
    }

    console.error(
      `[attachFlytbaseFlightLog] GUTMA download attempt ${attempt}/${GUTMA_DOWNLOAD_MAX_ATTEMPTS} failed`,
      lastError
    );
    if (attempt < GUTMA_DOWNLOAD_MAX_ATTEMPTS) {
      await sleep(GUTMA_DOWNLOAD_RETRY_DELAY_MS * attempt);
    }
  }

  if (lastWasTimeout) {
    const msg = 'No GUTMA data available for this flight.';
    throw Object.assign(new Error(msg), { code: 'FLYTBASE_TIMEOUT' });
  }
  if (lastError instanceof Error && /^FlytBase returned/.test(lastError.message)) {
    throw lastError;
  }
  throw Object.assign(new Error('Failed to reach FlytBase.'), { code: 'FLYTBASE_TIMEOUT' });
}

export interface FlightLog {
  log_id: number;
  log_source: 'manual' | 'flytbase';
  original_filename: string;
  flytbase_flight_id: string | null;
  uploaded_at: string;
  download_url: string;
}

/**
 * mission_flight_logs has no owner column, so every lookup by a client-supplied
 * mission id must first confirm the mission belongs to the caller's company.
 */
async function assertMissionOwned(missionId: number, ownerId: number) {
  const mission = await prisma.pilot_mission.findFirst({
    where: { pilot_mission_id: missionId, fk_owner_id: ownerId },
    select: { status_name: true },
  });
  if (!mission) throw Object.assign(new Error('Mission not found'), { code: 'MISSION_NOT_FOUND' });
  return mission;
}

export async function getFlightLogsForMission(missionId: number, ownerId: number): Promise<FlightLog[]> {
  await assertMissionOwned(missionId, ownerId);
  const data = await prisma.mission_flight_logs.findMany({
    where: { fk_mission_id: BigInt(missionId) },
    orderBy: { uploaded_at: 'desc' },
    select: {
      log_id: true,
      log_source: true,
      original_filename: true,
      flytbase_flight_id: true,
      uploaded_at: true,
      s3_key: true,
    },
  });

  return Promise.all(
    data.map(async (log) => ({
      log_id: Number(log.log_id),
      log_source: log.log_source as 'manual' | 'flytbase',
      original_filename: log.original_filename ?? '',
      flytbase_flight_id: log.flytbase_flight_id ?? null,
      uploaded_at: log.uploaded_at?.toISOString() ?? '',
      download_url: await getPresignedDownloadUrl(log.s3_key, 3600),
    }))
  );
}

export interface FlightLogWaypointsResult {
  log_id: number;
  original_filename: string;
  waypoints: GutmaWaypoint[];
}

/**
 * Reads the most recently attached/uploaded flight log for a mission 
 * and parses its GUTMA waypoints for use in the Flight Path Map.
 */
export async function getFlightLogWaypoints(missionId: number, ownerId: number): Promise<FlightLogWaypointsResult | null> {
  await assertMissionOwned(missionId, ownerId);
  const log = await prisma.mission_flight_logs.findFirst({
    where: { fk_mission_id: BigInt(missionId) },
    orderBy: { uploaded_at: 'desc' },
    select: { log_id: true, s3_key: true, original_filename: true },
  });
  if (!log) return null;

  const downloadUrl = await getPresignedDownloadUrl(log.s3_key, 300);
  const res = await fetch(downloadUrl);
  if (!res.ok) return null;

  let raw: any;
  try {
    raw = await res.json();
  } catch {
    return null;
  }

  const parsed = parseGutmaFlightData(raw);
  if (parsed.waypoints.length === 0) return null;

  return {
    log_id: Number(log.log_id),
    original_filename: log.original_filename ?? '',
    waypoints: parsed.waypoints,
  };
}

/**
 * Full GUTMA preview (map, aircraft/GCS/payload info, waypoint table) for an
 * already-attached flight log, read straight from our own S3 copy — no live
 * FlytBase call. Used by the "manage system" flight-log viewer so a flight
 * archived/deleted on FlytBase's side, an expired token, or a rate limit
 * doesn't break viewing a log we already have a durable copy of.
 */
export async function getFlightLogGutmaPreview(logId: number, ownerId: number) {
  const log = await prisma.mission_flight_logs.findUnique({
    where: { log_id: BigInt(logId) },
    select: { log_id: true, fk_mission_id: true, s3_key: true, flytbase_flight_id: true },
  });
  if (!log) throw new Error('Flight log not found');

  const mission = await prisma.pilot_mission.findUnique({
    where: { pilot_mission_id: Number(log.fk_mission_id) },
    select: { fk_owner_id: true },
  });
  if (!mission || mission.fk_owner_id !== ownerId) throw new Error('Access denied');

  const downloadUrl = await getPresignedDownloadUrl(log.s3_key, 300);
  const res = await fetch(downloadUrl);
  if (!res.ok) throw new Error('Failed to read the archived flight log from storage.');

  let raw: any;
  try {
    raw = await res.json();
  } catch {
    throw new Error('The archived flight log is not a readable GUTMA file.');
  }

  return parseGutmaFlightPreview(log.flytbase_flight_id ?? String(log.log_id), raw);
}

const ALLOWED_EXTENSIONS = ['.zip', '.json', '.xml', '.gutma'];

async function getDroneSerialNumbersForMission(missionId: number): Promise<string[]> {
  const mission = await prisma.pilot_mission.findUnique({
    where: { pilot_mission_id: missionId },
    select: { fk_tool_id: true },
  });

  if (!mission?.fk_tool_id) return [];

  const droneComponents = await prisma.tool_component.findMany({
    where: {
      fk_tool_id: mission.fk_tool_id,
      component_active: 'Y',
      OR: [
        { component_type: { equals: 'DRONE', mode: 'insensitive' } },
        { component_type: { equals: 'AIRCRAFT', mode: 'insensitive' } },
      ],
      serial_number: { not: null },
    },
    select: { serial_number: true },
  });

  return droneComponents
    .map((c) => c.serial_number?.trim() || null)
    .filter((s): s is string => !!s);
}

function extractSerialNumberFromGutma(gutma: any): string | null {
  const sn = parseGutmaFlightData(gutma).aircraft?.serial_number;
  return typeof sn === 'string' ? sn.trim() || null : null;
}

/** Parses the GUTMA JSON payload out of a manually uploaded file (.gutma/.json direct, or the first such entry inside a .zip). */
async function parseGutmaJsonFromFile(file: File): Promise<any | null> {
  const ext = '.' + (file.name.split('.').pop()?.toLowerCase() ?? '');
  const buffer = await file.arrayBuffer();

  if (ext === '.gutma' || ext === '.json') {
    try {
      return JSON.parse(new TextDecoder().decode(buffer));
    } catch {
      return null;
    }
  }

  if (ext === '.zip') {
    try {
      const zip = await JSZip.loadAsync(buffer);
      for (const [name, entry] of Object.entries(zip.files)) {
        if (!entry.dir && (name.endsWith('.gutma') || name.endsWith('.json'))) {
          const buf = await entry.async('arraybuffer');
          try {
            return JSON.parse(new TextDecoder().decode(buf));
          } catch {
            continue;
          }
        }
      }
    } catch {
      return null;
    }
  }

  return null;
}

/** Reads the drone serial number (and raw aircraft block) out of an uploaded log file, without persisting anything — used to surface it in the UI before the mission is created/attached. */
export async function previewUploadedFlightLog(
  file: File
): Promise<{ serial_number: string | null; aircraft: Record<string, any> | null }> {
  const gutma = await parseGutmaJsonFromFile(file);
  if (!gutma) return { serial_number: null, aircraft: null };

  const parsed = parseGutmaFlightData(gutma);
  const sn = parsed.aircraft?.serial_number;
  return {
    serial_number: typeof sn === 'string' ? sn.trim() || null : null,
    aircraft: parsed.aircraft ?? null,
  };
}

/**
 * Marks a mission COMPLETED — an attached log is proof the flight already
 * happened, regardless of what stage the mission was in before (e.g. a
 * mission created ad hoc from Control Center). Kept separate from the
 * best-effort GUTMA field enrichment below so a malformed/unparseable log
 * can never silently leave the mission stuck at SCHEDULED.
 */
async function markMissionCompleted(missionId: number): Promise<string | null> {
   const owner = await prisma.pilot_mission.findUnique({
    where: { pilot_mission_id: missionId },
    select: { fk_owner_id: true },
  });
  const completedStatusId = owner
    ? await resolveOwnerStatusId(owner.fk_owner_id, COMPLETED_STATUS_CODE_ALIASES, 3)
    : 3;
  const updated = await prisma.pilot_mission.update({
    where: { pilot_mission_id: missionId },
    data: { status_name: 'COMPLETED', fk_mission_status_id: completedStatusId },
    select: { mission_code: true },
  });
  // Flight requests linked to the mission follow it to COMPLETED (and the client's DCC gets the termination).
  // Loaded lazily to keep this module out of the flight request service's import graph. Never throws.
  const { syncFlightRequestsForMission } = await import('@/backend/services/mission/flight-request-mission-service');
  await syncFlightRequestsForMission(missionId);
  return updated.mission_code ?? null;
}

/**
 * Best-effort sync of a mission's post-flight fields (actual start/end,
 * duration, distance, battery) from a parsed GUTMA payload. Failures here
 * must not affect the COMPLETED status set by markMissionCompleted.
 */
async function syncPostFlightFieldsFromGutma(missionId: number, gutma: any): Promise<void> {
  const parsed = parseGutmaFlightData(gutma);
  const missionUpdate: Record<string, unknown> = {};

  const startMs = parsed.start_time ? new Date(parsed.start_time).getTime() : NaN;
  const endMs = parsed.end_time ? new Date(parsed.end_time).getTime() : NaN;

  if (!isNaN(startMs)) missionUpdate.actual_start = new Date(startMs);
  // Fall back to "now" for the end date so a completed mission always has one,
  // even if the GUTMA payload is missing an end timestamp.
  missionUpdate.actual_end = !isNaN(endMs) ? new Date(endMs) : new Date();
  if (!isNaN(startMs) && !isNaN(endMs) && endMs > startMs) {
    missionUpdate.flight_duration = Math.round((endMs - startMs) / 60000);
  }
  if (parsed.distance_m != null) missionUpdate.distance_flown = parsed.distance_m;
  if (parsed.battery_charge_start != null) missionUpdate.battery_charge_start = parsed.battery_charge_start;
  if (parsed.battery_charge_end != null) missionUpdate.battery_charge_end = parsed.battery_charge_end;

  await prisma.pilot_mission.update({
    where: { pilot_mission_id: missionId },
    data: missionUpdate,
  });
}

async function extractSerialNumberFromFile(file: File): Promise<string | null> {
  const ext = '.' + (file.name.split('.').pop()?.toLowerCase() ?? '');
  const buffer = await file.arrayBuffer();

  if (ext === '.gutma' || ext === '.json') {
    try {
      const parsed = JSON.parse(new TextDecoder().decode(buffer));
      return extractSerialNumberFromGutma(parsed);
    } catch {
      return null;
    }
  }

  if (ext === '.zip') {
    try {
      const zip = await JSZip.loadAsync(buffer);
      for (const [name, entry] of Object.entries(zip.files)) {
        if (!entry.dir && (name.endsWith('.gutma') || name.endsWith('.json'))) {
          const buf = await entry.async('arraybuffer');
          try {
            const parsed = JSON.parse(new TextDecoder().decode(buf));
            const sn = extractSerialNumberFromGutma(parsed);
            if (sn) return sn;
          } catch {
            continue;
          }
        }
      }
    } catch {
      return null;
    }
  }

  if (ext === '.xml') {
    try {
      const text = new TextDecoder().decode(buffer);
      const snMatch = text.match(/<serialNumber[^>]*>([^<]+)<\/serialNumber>/i) ||
                     text.match(/<serial_number[^>]*>([^<]+)<\/serial_number>/i) ||
                     text.match(/serialNumber[\s]*=[\s]*"([^"]+)"/i);
      return snMatch?.[1]?.trim() || null;
    } catch {
      return null;
    }
  }

  return null;
}

export async function uploadManualFlightLog(
  missionId: number,
  userId: number,
  ownerId: number,
  file: File
): Promise<void> {
  const MAX_SIZE = 50 * 1024 * 1024;
  if (file.size > MAX_SIZE) throw new Error('File too large (max 50 MB)');

  const ext = '.' + (file.name.split('.').pop()?.toLowerCase() ?? '');
  if (!ALLOWED_EXTENSIONS.includes(ext)) {
    throw new Error(`Invalid file type. Allowed: ${ALLOWED_EXTENSIONS.join(', ')}`);
  }

  const mission = await assertMissionOwned(missionId, ownerId);
  assertMissionEditable(mission.status_name);

  // Validate serial number from log matches one of the mission's drone components
  const missionDroneSerials = await getDroneSerialNumbersForMission(missionId);
  if (missionDroneSerials.length > 0) {
    const logSn = await extractSerialNumberFromFile(file);
    if (logSn && !serialInList(missionDroneSerials, logSn)) {
      throw new Error(`No system is present with the serial number ${logSn}`);
    }
  }

  const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const s3Key = `flight-logs/mission/${missionId}/${Date.now()}_${safe}`;

  const buffer = Buffer.from(await file.arrayBuffer());
  await s3.send(
    new PutObjectCommand({
      Bucket: BUCKET,
      Key: s3Key,
      Body: buffer,
      ContentType: file.type || 'application/octet-stream',
      ContentDisposition: `attachment; filename="${file.name}"`,
      ServerSideEncryption: 'AES256',
    })
  );

  await prisma.mission_flight_logs.create({
    data: {
      fk_mission_id: BigInt(missionId),
      log_source: 'manual',
      s3_key: s3Key,
      original_filename: file.name,
      uploaded_by: BigInt(userId),
    },
  });

  await markMissionCompleted(missionId);

  try {
    const gutma = await parseGutmaJsonFromFile(file);
    if (gutma) await syncPostFlightFieldsFromGutma(missionId, gutma);
  } catch (err) {
    // Best-effort — a parsing/sync failure shouldn't fail the upload itself.
    console.error('[uploadManualFlightLog] GUTMA field sync failed:', err);
  }
}

export async function attachFlytbaseFlightLog(
  missionId: number,
  userId: number,
  ownerId: number,
  flightId: string,
  organizationId: number | null = null
): Promise<{ missionCode: string | null }> {
  const mission = await assertMissionOwned(missionId, ownerId);
  assertMissionEditable(mission.status_name);

  // A flight log can only ever be attached to one mission — reject if it's already linked
  // to a mission within this same company (mission_flight_logs has no owner column of its
  // own, so we resolve it through the mission it's linked to).
  const existingLink = await prisma.mission_flight_logs.findFirst({
    where: { flytbase_flight_id: flightId, log_source: 'flytbase' },
    select: { log_id: true, fk_mission_id: true },
  });
  if (existingLink) {
    const existingMission = await prisma.pilot_mission.findUnique({
      where: { pilot_mission_id: Number(existingLink.fk_mission_id) },
      select: { fk_owner_id: true },
    });
    if (existingMission?.fk_owner_id === ownerId) {
      throw new Error('This flight log is already attached to a mission.');
    }
  }

  const creds = organizationId
    ? await getOrganizationCredentials(organizationId, ownerId)
    : (await getFlytbaseCredentials(userId)) ?? (await getFlytbaseCredentialsForCompany(ownerId, userId));
  if (!creds) throw new Error('No FlytBase integration configured. Please add your API token first.');

  const gutmaUrl = `${env.FLYTBASE_URL}/v2/flight/report/download/gutma?${new URLSearchParams({ flightIds: flightId })}`;

  const upstream = await fetchGutmaFromFlytbase(gutmaUrl, creds);

  let gutma: any;
  try {
    gutma = await upstream.json();
  } catch {
    throw new Error('GUTMA data unavailable for this flight.');
  }

  // Block when the GUTMA log's aircraft doesn't match one of the mission's
  // assigned drone components — a log from one drone must never be attached
  // to a different one. The mission's tool can have more than one active
  // drone/aircraft component, so check the log's serial against all of them.
  const missionDroneSerials = await getDroneSerialNumbersForMission(missionId);
  if (missionDroneSerials.length > 0) {
    const logSn = extractSerialNumberFromGutma(gutma);
    if (logSn && !serialInList(missionDroneSerials, logSn)) {
      throw new Error(`No system is present with the serial number ${logSn}`);
    }
  }

  const filename: string = gutma?.file?.filename ?? `FlytBase_Export_${flightId}.gutma`;
  const s3Key = `flight-logs/mission/${missionId}/${filename}`;

  await s3.send(
    new PutObjectCommand({
      Bucket: BUCKET,
      Key: s3Key,
      Body: JSON.stringify(gutma),
      ContentType: 'application/json',
      ContentDisposition: `attachment; filename="${filename}"`,
      ServerSideEncryption: 'AES256',
    })
  );

  await prisma.mission_flight_logs.create({
    data: {
      fk_mission_id: BigInt(missionId),
      log_source: 'flytbase',
      s3_key: s3Key,
      original_filename: filename,
      flytbase_flight_id: flightId,
      uploaded_by: BigInt(userId),
    },
  });

  const missionCode = await markMissionCompleted(missionId);

  // Prefill the mission's post-flight fields from the GUTMA log so Edit
  // Mission's Mission Log / Post Flight tabs reflect the attached flight
  // without requiring a separate manual sync step.
  try {
    await syncPostFlightFieldsFromGutma(missionId, gutma);
  } catch (err) {
    // Best-effort — a parsing/sync failure shouldn't fail the attach itself.
    console.error('[attachFlytbaseFlightLog] GUTMA field sync failed:', err);
  }

  return { missionCode };
}
