import 'server-only';
import { Agent, fetch as undiciFetch } from 'undici';
import { createHash } from 'crypto';

const CONNECT_TIMEOUT_MS = 10_000;

/**
 * D-Flight failure responses aren't always the JSON API error they claim to
 * be — a misconfigured/blocked request can get back the PreProduction
 * portal's HTML login/error page instead. Dumping that raw body into an
 * Error message makes it unreadable wherever it surfaces (logs, and
 * eventually the UI via listDFlightUspaces' `error` field), so this extracts
 * a short, human-readable reason instead. The full raw body is still logged
 * server-side by each call site before this runs.
 */
function describeDFlightError(status: number, body: string): string {
  const trimmed = body.trim();
  if (!trimmed) return `HTTP ${status}`;
  if (trimmed.startsWith('<')) {
    return `HTTP ${status} (D-Flight returned an HTML error page instead of a valid response — the request may be blocked, misconfigured, or unauthorized)`;
  }
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    const message = parsed?.error_description ?? parsed?.message ?? parsed?.error;
    if (typeof message === 'string' && message.trim()) return `HTTP ${status}: ${message}`;
    // D-Flight mission-management result bodies (result_code/result_desc) are
    // passed through whole so the UI can show every field in its error modal.
    if (parsed?.result_code != null) return `HTTP ${status}: ${trimmed}`;
  } catch {
    // Not JSON either — fall through to a truncated raw snippet below.
  }
  return `HTTP ${status}: ${trimmed.slice(0, 300)}`;
}

export interface DFlightConfig {
  base_url: string;
  username: string;
  password?: string;
  client_id: string;
}

export interface DFlightTokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: string;
}

export interface DFlightDroneResult {
  id: string;
  name: string;
  owner: string;
  serialNumber: string | null;
  fcsSerialNumber: string | null;
  gcsSerialNumber: string | null;
  easaOperatorCode: string | null;
  matriculationNumber: string | null;
  status: string | null;
  qrCodeActivationStatus: string | null;
  usage: string | null;
  takeOffMass: string | null;
  'model.modelName': string | null;
  'model.manufacturer.name': string | null;
  uasClassId: string | null;
  manufacturerId: string | null;
  timeOfDelete: string | null;
  insuranceCompany: string | null;
  insuranceExpiryDate: string | null;
  qrCodeImage: string | null;
  modelId: string | null;
}

export interface DFlightModelResult {
  id: string;
  modelCode: string | null;
  modelName: string | null;
  manufacturerId: string | null;
  uasClassId: string | null;
  mtom: string | null;
  tempMin: string | null;
  tempMax: string | null;
}

export interface DFlightManufacturerResult {
  id: string;
  name: string | null;
}

export interface DFlightUasClassResult {
  id: string;
  label: string | null;
}

export interface DFlightDronePageResult {
  result_kind: string;
  result_code: number;
  data: Array<{ resultView: Record<string, string | null> }>;
}

function createUndiciAgent(pfxContent: string, pfxPassword: string, baseUrl: string): Agent {
  if (!pfxContent) {
    throw new Error(
      'D-Flight digital certificate is missing. ' +
      'A PFX certificate file is required for authentication.'
    );
  }
  if (!pfxPassword) {
    throw new Error(
      'D-Flight certificate password is missing. ' +
      'The password for your PFX certificate is required.'
    );
  }


  const pfx = Buffer.from(pfxContent, 'base64');

  const safeBaseUrl = baseUrl.startsWith('http') ? baseUrl : `https://${baseUrl}`;
  const url = new URL(safeBaseUrl);
  const hostname = url.hostname;

  return new Agent({
    connect: {
      pfx,
      passphrase: pfxPassword,
      rejectUnauthorized: false,
      timeout: CONNECT_TIMEOUT_MS,
      servername: hostname,
    },
  });
}

// Cache for the process lifetime — TLS Agent creation is expensive
let _agent: Agent | null = null;
let _currentPfxContent: string | null = null;
let _currentPfxPassword: string | null = null;
let _currentBaseUrl: string | null = null;

function getAgent(pfxContent: string, pfxPassword: string, baseUrl: string): Agent {
  // Recreate agent if PFX credentials or baseUrl changed
  if (!_agent || _currentPfxContent !== pfxContent || _currentPfxPassword !== pfxPassword || _currentBaseUrl !== baseUrl) {
    _currentPfxContent = pfxContent;
    _currentPfxPassword = pfxPassword;
    _currentBaseUrl = baseUrl;
    _agent = createUndiciAgent(pfxContent, pfxPassword, baseUrl);
  }
  return _agent;
}

 
// Pre-production hosts: pre.d-flight.it, pre-ussp.d-flight.it, ...
function isDFlightPreHost(hostname: string): boolean {
  return /^pre(-[a-z0-9-]+)?\.d-flight\.it$/i.test(hostname);
}

 
export function getDFlightBaseUrlError(baseUrl: string, clientId: string): string | null {
  try {
    const u = new URL(baseUrl.startsWith('http') ? baseUrl : `https://${baseUrl}`);
    if (!isDFlightPreHost(u.hostname)) return null;
    const segments = u.pathname.split('/').filter(Boolean);
    if (segments.includes(clientId)) return null;
    return `The D-Flight URL must include the client ID. Enter it as ${u.origin}/${clientId || '<client-id>'}`;
  } catch {
    return 'Invalid D-Flight URL.';
  }
}

function dflightUrl(safeBaseUrl: string, clientId: string, path: string): string {
  const error = getDFlightBaseUrlError(safeBaseUrl, clientId);
  if (error) throw new Error(error);
  return `${safeBaseUrl.replace(/\/+$/, '')}/${path}`;
}

 
function writeRequestHeaders(safeBaseUrl: string): Record<string, string> {
  const origin = new URL(safeBaseUrl).origin;
  return {
    Origin: origin,
    Referer: `${origin}/`,
    'X-Requested-With': 'XMLHttpRequest',
  };
}

interface DFetchResponse {
  ok: boolean;
  status: number;
  statusText: string;
  headers: Record<string, string>;
  setCookies: string[];
  text: () => Promise<string>;
  json: () => Promise<unknown>;
  arrayBuffer: () => Promise<ArrayBuffer>;
}

async function dFetch(
  url: string,
  init: Parameters<typeof undiciFetch>[1],
  pfxContent?: string,
  pfxPassword?: string,
  baseUrl?: string,
): Promise<DFetchResponse> {
  // D-Flight's pre-production gateway requires mTLS — the tenant's own
  // certificate/password uploaded via D-Flight settings, never an env fallback.
  const isPreEnv = isDFlightPreHost(new URL(url).hostname);
  if (isPreEnv && (!pfxContent || !pfxPassword)) {
    throw new Error(
      'D-Flight certificate is required for the pre-production environment. ' +
      'Upload the certificate and its password from the D-Flight settings page.'
    );
  }

  // Node's global fetch() (WHATWG-spec, undici-backed) has no `agent` option —
  // only `dispatcher`, and only undici's own Agent satisfies that interface.
  // A plain node:https.Agent passed as `agent` is silently ignored, so the
  // client certificate never reaches the TLS handshake. Route through
  // undici's fetch with an explicit dispatcher to actually present it.
  const dispatcher = pfxContent && pfxPassword ? getAgent(pfxContent, pfxPassword, baseUrl ?? url) : undefined;
  const response = await undiciFetch(url, {
    ...init,
    ...(dispatcher ? { dispatcher } : {}),
  } as Parameters<typeof undiciFetch>[1]);

  // Convert native fetch response to undici-compatible format.
  // Read raw bytes once and derive text/json from them — decoding straight to
  // text (as before) corrupts binary bodies like PDFs, since invalid UTF-8
  // byte sequences get replaced with U+FFFD and can't be recovered.
  const buffer = Buffer.from(await response.arrayBuffer());
  const undiciResponse = {
    ok: response.ok,
    status: response.status,
    statusText: response.statusText,
    headers: Object.fromEntries(response.headers.entries()),
    // Object.fromEntries(...entries()) silently drops/merges repeated
    // Set-Cookie headers per the Fetch spec — getSetCookie() (Node 18.14+)
    // is the only reliable way to read them, needed to check for a CSRF
    // cookie (e.g. XSRF-TOKEN) D-Flight might expect echoed back on writes.
    setCookies: typeof (response.headers as any).getSetCookie === 'function'
      ? (response.headers as any).getSetCookie()
      : [],
    text: async () => buffer.toString('utf-8'),
    json: async () => JSON.parse(buffer.toString('utf-8')),
    arrayBuffer: async () => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
  } as any;

  return undiciResponse;
}


export async function getDFlightToken(
  config: DFlightConfig,
  pfxContent?: string,
  pfxPassword?: string,
): Promise<DFlightTokenResponse> {
  const baseUrl = config.base_url.startsWith('http') ? config.base_url : `https://${config.base_url}`;
  const isPreEnv = isDFlightPreHost(new URL(baseUrl).hostname);

  const url = dflightUrl(baseUrl, config.client_id, 'iam/token');
  console.log('url:', url);
  const res = await dFetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      ...(isPreEnv ? { 'User-Agent': 'PostmanRuntime/7.36.0', Accept: '*/*', ...writeRequestHeaders(baseUrl) } : {}),
    },
    body: new URLSearchParams({
      grant_type: 'password',
      client_id: config.client_id,
      username: config.username,
      ...(config.password ? { password: config.password } : {}),
      scope: 'openid email profile user-data personal-data pilot-license dflight-identification',
    }).toString(),
  },  pfxContent, pfxPassword, baseUrl);

  console.log(`D-Flight token status: ${res.status}`);
  if (res.setCookies?.length) {
    console.log('D-Flight token response Set-Cookie:', res.setCookies);
  }
  if (!res.ok) {
    const text = await res.text();
    // console.error('D-Flight token request failed:', text);
    throw new Error(`D-Flight token request failed: ${describeDFlightError(res.status, text)}`);
  }

  return res.json() as Promise<DFlightTokenResponse>;
}

export async function refreshDFlightToken(
  config: DFlightConfig,
  refreshToken: string,
  pfxContent: string,
  pfxPassword: string,
): Promise<DFlightTokenResponse> {
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: config.client_id,
    refresh_token: refreshToken,
  });

  // Ensure base_url has https:// prefix
  const baseUrl = config.base_url.startsWith('http') ? config.base_url : `https://${config.base_url}`;
  const url = dflightUrl(baseUrl, config.client_id, 'iam/token/refresh');

  console.log(`D-Flight token refresh URL: ${url}`);

  const res = await dFetch(url, {
    method:  'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body:    body.toString(),
  }, pfxContent, pfxPassword, baseUrl);

  console.log(`D-Flight token refresh status: ${res.status}`);
  if (!res.ok) {
    const text = await res.text();
    console.error('D-Flight token refresh request failed:', text);
    throw new Error(`D-Flight token refresh request failed: ${describeDFlightError(res.status, text)}`);
  }

  return res.json() as Promise<DFlightTokenResponse>;
}

function mapDroneResultView(v: Record<string, string | null>): DFlightDroneResult {
  return {
    id:                        v['id']                        ?? '',
    name:                      v['name']                      ?? '',
    owner:                     v['owner']                     ?? '',
    serialNumber:              v['serialNumber']              ?? null,
    fcsSerialNumber:           v['fcsSerialNumber']           ?? null,
    gcsSerialNumber:           v['gcsSerialNumber']           ?? null,
    easaOperatorCode:          v['easaOperatorCode']          ?? null,
    matriculationNumber:       v['matriculationNumber']       ?? null,
    status:                    v['status']                    ?? null,
    qrCodeActivationStatus:    v['qrCodeActivationStatus']    ?? null,
    qrCodeImage:               v['qrCode']                    ?? v['qrCodeImage'] ?? null,
    usage:                     v['usage']                     ?? null,
    takeOffMass:               v['takeOffMass']               ?? null,
    'model.modelName':         null,
    'model.manufacturer.name': null,
    timeOfDelete:              v['timeOfDelete']              ?? null,
    insuranceCompany:          v['companyName']               ?? null,
    insuranceExpiryDate:       v['insuranceExpireDate']       ?? null,
    uasClassId:                null,
    modelId:                   v['model.id']                  ?? null,
    manufacturerId:            null,
  };
}

export async function getDFlightDrones(
  baseUrl:     string,
  accessToken: string,
  owner:       string,
  clientId:    string,
  pfxContent?:  string,
  pfxPassword?: string,
  pageSize = 100,
): Promise<DFlightDroneResult[]> {
  const drones: DFlightDroneResult[] = [];
  let pageNumber = 0;

  // Ensure baseUrl has https:// prefix
  const safeBaseUrl = baseUrl.startsWith('http') ? baseUrl : `https://${baseUrl}`;

  for (;;) {
    const params = new URLSearchParams({
      owner,
      pageNumber: String(pageNumber),
      pageSize:   String(pageSize),
    });

    const res = await dFetch(
      dflightUrl(safeBaseUrl, clientId, `drone-management/v2/api/drones?${params.toString()}`),
      {
        method:  'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept:        'application/json',
        },
      },
      pfxContent,
      pfxPassword,
      safeBaseUrl,
    );

    console.log(`D-Flight drones status (page ${pageNumber}): ${res.status}`);
    if (!res.ok) {
      const text = await res.text();
      console.error('D-Flight drones request failed:', text);
      throw new Error(`D-Flight drones request failed: ${describeDFlightError(res.status, text)}`);
    }

    const json = (await res.json()) as DFlightDronePageResult;
    const pageItems = Array.isArray(json.data) ? json.data : [];
// console.log('item:',json.data)
    if (pageNumber === 0 && pageItems[0]) {
      console.log('D-Flight raw drone resultView keys:', Object.keys(pageItems[0].resultView ?? {}));
      console.log('D-Flight raw drone resultView (first item):', JSON.stringify(pageItems[0].resultView, null, 2));
    }

    drones.push(...pageItems.map((item) => mapDroneResultView(item.resultView ?? {})));

    if (pageItems.length < pageSize) break;
    pageNumber += 1;
  }

  return drones;
}

export async function getDFlightDroneById(
  baseUrl:     string,
  accessToken: string,
  owner:       string,
  droneId:     string,
  clientId:    string,
  pfxContent:  string,
  pfxPassword: string,
): Promise<DFlightDroneResult | null> {
  const safeBaseUrl = baseUrl.startsWith('http') ? baseUrl : `https://${baseUrl}`;

  const params = new URLSearchParams({
    owner,
    droneId,
  });

  const res = await dFetch(
    dflightUrl(safeBaseUrl, clientId, `drone-management/v2/api/drones?${params.toString()}`),
    {
      method:  'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept:        'application/json',
      },
    },
    pfxContent,
    pfxPassword,
    safeBaseUrl,
  );

  console.log(`D-Flight drone by ID status: ${res.status}`);
  if (!res.ok) {
    const text = await res.text();
    console.error('D-Flight drone by ID request failed:', text);
    throw new Error(`D-Flight drone by ID request failed: ${describeDFlightError(res.status, text)}`);
  }

  const json = (await res.json()) as DFlightDronePageResult;
  const pageItems = Array.isArray(json.data) ? json.data : [];

  if (pageItems.length === 0) return null;

  return mapDroneResultView(pageItems[0].resultView ?? {});
}

export async function getDFlightUasClass(
  baseUrl:     string,
  accessToken: string,
  classId:     string,
  clientId:    string,
  pfxContent?:  string,
  pfxPassword?: string,
): Promise<DFlightUasClassResult | null> {
  const safeBaseUrl = baseUrl.startsWith('http') ? baseUrl : `https://${baseUrl}`;

  const res = await dFetch(
    dflightUrl(safeBaseUrl, clientId, `drone-management/v2/api/uas-class/${encodeURIComponent(classId)}`),
    {
      method:  'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept:        'application/json',
      },
    },
    pfxContent,
    pfxPassword,
    safeBaseUrl,
  );

  if (!res.ok) return null;

  const json = (await res.json()) as { data?: Record<string, unknown> };
  const record = json.data;
  if (!record) return null;

  const label = record['name'] as string | undefined;
  return { id: classId, label: label ?? null };
}

export async function getDFlightModel(
  baseUrl:     string,
  accessToken: string,
  modelId:     string,
  clientId:    string,
  pfxContent?:  string,
  pfxPassword?: string,
): Promise<DFlightModelResult | null> {
  const safeBaseUrl = baseUrl.startsWith('http') ? baseUrl : `https://${baseUrl}`;

  const res = await dFetch(
    dflightUrl(safeBaseUrl, clientId, `drone-management/v2/api/models/search?id=${encodeURIComponent(modelId)}`),
    {
      method:  'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept:        'application/json',
      },
    },
    pfxContent,
    pfxPassword,
    safeBaseUrl,
  );

  if (!res.ok) return null;

  const json = (await res.json()) as { data?: unknown[] };
  const record = Array.isArray(json.data) ? (json.data[0] as Record<string, unknown> | undefined) : undefined;
  if (!record) return null;

  const modelCode      = record['code']           as string | undefined;
  const modelName      = record['model']          as string | undefined;
  const manufacturerId = record['manufacturerId'] as string | number | undefined;
  const uasClassId     = record['id_uas_class']   as string | number | undefined;
  const mtom           = record['mtow']           as string | number | undefined;
  const tempMin        = record['minTemp']        as string | number | undefined;
  const tempMax        = record['maxTemp']        as string | number | undefined;

  return {
    id:             modelId,
    modelCode:      modelCode ?? null,
    modelName:      modelName ?? null,
    manufacturerId: manufacturerId != null ? String(manufacturerId) : null,
    uasClassId:     uasClassId     != null ? String(uasClassId)     : null,
    mtom:           mtom          != null ? String(mtom)           : null,
    tempMin:        tempMin       != null ? String(tempMin)        : null,
    tempMax:        tempMax       != null ? String(tempMax)        : null,
  };
}

export async function getDFlightManufacturer(
  baseUrl:        string,
  accessToken:    string,
  manufacturerId: string,
  clientId:       string,
  pfxContent?:     string,
  pfxPassword?:    string,
): Promise<DFlightManufacturerResult | null> {
  const safeBaseUrl = baseUrl.startsWith('http') ? baseUrl : `https://${baseUrl}`;

  const res = await dFetch(
    dflightUrl(safeBaseUrl, clientId, `drone-management/v2/api/manufacturer/${encodeURIComponent(manufacturerId)}`),
    {
      method:  'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept:        'application/json',
      },
    },
    pfxContent,
    pfxPassword,
    safeBaseUrl,
  );

  if (!res.ok) return null;

  const json = (await res.json()) as { data?: Record<string, unknown> };
  const record = json.data;
  if (!record) return null;

  const name = record['name'] as string | undefined;
  return { id: manufacturerId, name: name ?? null };
}

export interface DFlightUspaceResult {
  id: string;
  name: string | null;
  /** Outer ring(s) of the U-space's registered horizontal projection — the area D-Flight actually validates a submitted geofence/trajectory against. Null when the record carried no usable geometry. */
  boundary: { lat: number; lng: number }[][] | null;
  /**
   * The U-space's registered `protection_buffers_horizontal` constraint (meters) —
   * D-Flight's "h_buffer(::int) is outside U-space constraint" (HORIZONTAL_BUFFER_CHECK_KO,
   * errorCode 100172) rejects any submitted h_buffer larger than this, independent of
   * where the geofence sits geographically. Null when the record didn't carry one, in
   * which case callers should fall back to a conservative default rather than assume
   * the app's flat DFLIGHT_CIRCLE_MAX_RADIUS_M is always accepted.
   */
  maxHBufferM: number | null;
}

export async function getDFlightUspaceList(
  baseUrl:       string,
  accessToken:   string,
  ussIdentifier: string,
  clientId:      string,
  pfxContent?:    string,
  pfxPassword?:   string,
): Promise<DFlightUspaceResult[]> {
  const safeBaseUrl = baseUrl.startsWith('http') ? baseUrl : `https://${baseUrl}`;

  const params = new URLSearchParams({ ussIdentifier });

  const res = await dFetch(
    dflightUrl(safeBaseUrl, clientId, `geo-awareness/uss/api/retrieve-uspace-list?${params.toString()}`),
    {
      method:  'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept:        'application/json',
      },
    },
    pfxContent,
    pfxPassword,
    safeBaseUrl,
  );

  if (!res.ok) {
    const text = await res.text();
    console.error('D-Flight uspace list request failed:', text);
    // Empty-body 403s carry the real reason in WWW-Authenticate (e.g. insufficient_scope).
    const challenge = res.headers['www-authenticate'];
    throw new Error(
      `D-Flight uspace list request failed: ${describeDFlightError(res.status, text)}` +
      (challenge ? ` — ${challenge}` : ''),
    );
  }

  const json = (await res.json()) as unknown;

  const records = Array.isArray(json)
    ? json
    : Array.isArray((json as any)?.UsaList)
      ? (json as any).UsaList
      : Array.isArray((json as any)?.data)
        ? (json as any).data
        : [];

  // D-Flight rejects a submitted geofence/trajectory as "h_buffer is outside
  // of U-space constraint" (errorCode 100172) when it falls outside the
  // selected U-space's registered horizontal projection. Each geometry entry
  // carries that projection as GeoJSON (coordinates as [lng, lat]) — extract
  // it so the map can show the real zone and validate against it, instead of
  // guessing a center from the U-space's display name.
  const extractBoundary = (u: Record<string, unknown>): { lat: number; lng: number }[][] | null => {
    const geometry = u['geometry'];
    if (!Array.isArray(geometry)) return null;
    const rings: { lat: number; lng: number }[][] = [];
    for (const entry of geometry) {
      const coords = (entry as any)?.horizontalProjection?.coordinates;
      if (!Array.isArray(coords)) continue;
      for (const ring of coords) {
        if (!Array.isArray(ring)) continue;
        const points = ring
          .filter((p: unknown): p is [number, number] => Array.isArray(p) && p.length >= 2)
          .map(([lng, lat]: [number, number]) => ({ lat, lng }));
        if (points.length >= 3) rings.push(points);
      }
    }
    return rings.length > 0 ? rings : null;
  };

  const extractMaxHBufferM = (u: Record<string, unknown>): number | null => {
    const attrs = (u['extendedProperties'] as any)
      ?.uspace_non_spatial_data
      ?.uspace_non_spatial_details_data
      ?.uspace_constraints
      ?.attributes_data;
    const raw = attrs?.['protection_buffers_horizontal'];
    const n = typeof raw === 'string' || typeof raw === 'number' ? Number(raw) : NaN;
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  return records
    .map((record: unknown) => {
      const r = record as Record<string, unknown>;
      const u = (r['uspace_data'] ?? r) as Record<string, unknown>;
      const id = (u['identifier'] ?? u['id'] ?? u['uspaceId'] ?? u['uspace_id'] ?? u['code']) as string | number | undefined;
      const name = (u['name'] ?? u['uspaceName'] ?? u['uspace_name'] ?? u['message'] ?? u['description']) as string | undefined;
      return {
        id: id != null ? String(id) : '',
        name: name ?? null,
        boundary: extractBoundary(u),
        maxHBufferM: extractMaxHBufferM(u),
      };
    })
    .filter((u: DFlightUspaceResult) => u.id !== '');
}

export interface DFlightUserInfo {
  operatorRegistrationNumber: string | null;
  easaOperatorId: string | null;
}

export async function getDFlightUserInfo(
  baseUrl:     string,
  accessToken: string,
  clientId:    string,
  pfxContent?:  string,
  pfxPassword?: string,
): Promise<DFlightUserInfo> {
  const safeBaseUrl = baseUrl.startsWith('http') ? baseUrl : `https://${baseUrl}`;

  const res = await dFetch(
    dflightUrl(safeBaseUrl, clientId, 'iam/userinfo'),
    {
      method:  'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept:        'application/json',
      },
    },
    pfxContent,
    pfxPassword,
    safeBaseUrl,
  );

  if (res.setCookies?.length) {
    console.log('D-Flight userinfo response Set-Cookie:', res.setCookies);
  }
  if (!res.ok) {
    throw new Error(`D-Flight userinfo request failed (${res.status})`);
  }
  const json = (await res.json()) as Record<string, unknown>;
  // console.log('userinfo dflight:', JSON.stringify(json, null, 2));
  const userData = json['userData'] as Record<string, unknown> | undefined;
  return {
    operatorRegistrationNumber: (userData?.['OperatorRegistrationNumber'] as string | undefined) ?? null,
    easaOperatorId: (userData?.['OperatorIdentifier'] as string | undefined) ?? null,
  };
}

export interface DFlightStatusHistory {
  ltu: string;
  status: string;
}

function convertDFlightDateToIso(dateStr: string): string {
  // Convert DD/MM/YYYY HH:mm:ss to ISO format YYYY-MM-DDTHH:mm:ss
  const parts = dateStr.match(/(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2}):(\d{2})/);
  if (!parts) return dateStr;
  
  const [, day, month, year, hours, minutes, seconds] = parts;
  return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}`;
}

export interface DFlightDroneDeclaration {
  declarationId: string;
  droneId: string;
  authorizedScenarios: string[];
  statusHistory: DFlightStatusHistory[];
}

export async function getDFlightDroneDeclarations(
  baseUrl:                   string,
  accessToken:               string,
  operatorRegistrationNumber: string,
  droneId:                   string,
  clientId:                  string,
  pfxContent?:                string,
  pfxPassword?:               string,
): Promise<DFlightDroneDeclaration[]> {
  const params = new URLSearchParams({
    droneid: droneId,
    statusHistory: 'true',
  });

  const safeBaseUrl = baseUrl.startsWith('http') ? baseUrl : `https://${baseUrl}`;
  const url = dflightUrl(safeBaseUrl, clientId, `user-management/users/dronedeclarations/operators/${encodeURIComponent(operatorRegistrationNumber)}?${params.toString()}`);

  console.log(`Fetching drone declarations for operator: ${operatorRegistrationNumber}, drone: ${droneId}`);
  console.log(`URL: ${url}`);

  const res = await dFetch(
    url,
    {
      method:  'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept:        'application/json',
      },
    },
    pfxContent,
    pfxPassword,
    safeBaseUrl,
  );

  if (!res.ok) {
    const errorText = await res.text();
    console.error('D-Flight drone declarations error:', errorText);
    throw new Error(`D-Flight drone declarations request failed: ${describeDFlightError(res.status, errorText)}`);
  }

  const json = await res.json() as unknown;
  const records = Array.isArray(json) ? json : (Array.isArray((json as any).data) ? (json as any).data : []);
console.log('user management:',records)
  return records.map((record: unknown) => {
    const r = record as Record<string, unknown>;
    return {
      declarationId: (r['id'] as string | undefined) ?? '',
      droneId: (r['droneId'] as string | undefined) ?? '',
      authorizedScenarios: Array.isArray(r['authorizedScenarios'])
        ? (r['authorizedScenarios'] as string[]).map(String)
        : [],
      statusHistory: Array.isArray(r['statusHistory'])
        ? (r['statusHistory'] as unknown[]).map((h: unknown) => {
            const ltuRaw = String((h as Record<string, unknown>)['ltu'] ?? '');
            // Convert DD/MM/YYYY HH:mm:ss to ISO format
            const ltu = ltuRaw ? convertDFlightDateToIso(ltuRaw) : '';
            return {
              ltu,
              status: String((h as Record<string, unknown>)['newStatus'] ?? ''),
            };
          })
        : [],
    };
  });
}

export interface DFlightMissionTrajectoryElement {
  trj_element_type: string;
  trj_element: string;
  h_buffer: number;
  v_buffer: number;
  min_operative_height: number;
  max_operative_height: number;
  entry_date_time: string;
  exit_date_time: string;
  buffer_entry_date_time: string;
  buffer_exit_date_time: string;
}

export interface DFlightCreateMissionInput {
  mission_name: string;
  description?: string;
  drone_id: string;
  mission_type: string;
  flight_condition_type: string;
  operator_id: string;
  easa_operator_id: string;
  start_date_time: string;
  end_date_time: string;
  mission_duration: number;
  max_height: number;
  max_speed: number;
  block_condition?: boolean;
  geo_data: {
    mission_reference_frame: string;
    trajectory_data: DFlightMissionTrajectoryElement[];
  } | null;
  operational_scanario: string;
  uas_operational_category: string;
  notam_code?: string;
  is_automatic_clearance?: boolean;
  uspace_id: string;
}

export interface DFlightMissionResult {
  mission_id: string;
  tech_version: string;
  mission_status?: string;
  flight_authorisation_status?: string;
}

export async function createDFlightMission(
  baseUrl:     string,
  accessToken: string,
  input:       DFlightCreateMissionInput,
  clientId:    string,
  pfxContent?:  string,
  pfxPassword?: string,
  /** Set to update an already-created D-Flight mission instead of creating a new one. */
  existing?:    { mission_id: string; tech_version: string },
): Promise<DFlightMissionResult> {
  const safeBaseUrl = baseUrl.startsWith('http') ? baseUrl : `https://${baseUrl}`;

  const res = await dFetch(
    dflightUrl(
      safeBaseUrl,
      clientId,
      existing
        ? `mission-management/mission/${encodeURIComponent(existing.mission_id)}?techVersion=${encodeURIComponent(existing.tech_version)}`
        : 'mission-management/mission',
    ),
    {
      method: existing ? 'PUT' : 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...writeRequestHeaders(safeBaseUrl),
      },
      body: JSON.stringify({
        mission_id: existing?.mission_id ?? -1,
        mission_status: 'SAVED',
        ...(existing && { tech_version: existing.tech_version }),
        ...input,
      }),
    },
    pfxContent,
    pfxPassword,
    safeBaseUrl,
  );

  console.log(`D-Flight create mission status: ${res.status}`);
  if (res.setCookies?.length) {
    console.log('D-Flight create mission response Set-Cookie:', res.setCookies);
  }
  if (!res.ok) {
    const text = await res.text();
    console.error('D-Flight create mission request failed:', text);
    console.error('D-Flight create mission response headers:', res.headers);
    throw new Error(`D-Flight create mission request failed: ${describeDFlightError(res.status, text)}`);
  }

  return res.json() as Promise<DFlightMissionResult>;
}

export async function getDFlightMission(
  baseUrl:     string,
  accessToken: string,
  missionId:   string,
  clientId:    string,
  pfxContent?:  string,
  pfxPassword?: string,
): Promise<DFlightMissionResult> {
  const safeBaseUrl = baseUrl.startsWith('http') ? baseUrl : `https://${baseUrl}`;

  const res = await dFetch(
    dflightUrl(safeBaseUrl, clientId, `mission-management/mission/${encodeURIComponent(missionId)}`),
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
    },
    pfxContent,
    pfxPassword,
    safeBaseUrl,
  );

  console.log(`D-Flight read mission status: ${res.status}`);
  if (!res.ok) {
    const text = await res.text();
    console.error('D-Flight read mission request failed:', text);
    throw new Error(`D-Flight read mission request failed: ${describeDFlightError(res.status, text)}`);
  }

  return res.json() as Promise<DFlightMissionResult>;
}

export async function withdrawDFlightMission(
  baseUrl:     string,
  accessToken: string,
  missionId:   string,
  techVersion: string,
  clientId:    string,
  pfxContent?:  string,
  pfxPassword?: string,
): Promise<void> {
  const safeBaseUrl = baseUrl.startsWith('http') ? baseUrl : `https://${baseUrl}`;

  const res = await dFetch(
    dflightUrl(safeBaseUrl, clientId, `mission-management/mission/${encodeURIComponent(missionId)}`),
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        ...writeRequestHeaders(safeBaseUrl),
      },
      body: JSON.stringify({ techVersion }),
    },
    pfxContent,
    pfxPassword,
    safeBaseUrl,
  );

  console.log(`D-Flight withdraw mission status: ${res.status}`);
  if (!res.ok) {
    const text = await res.text();
    console.error('D-Flight withdraw mission request failed:', text);
    throw new Error(`D-Flight withdraw mission request failed: ${describeDFlightError(res.status, text)}`);
  }
}

export async function getDFlightDeclarationPdf(
  baseUrl:       string,
  accessToken:   string,
  declarationId: string,
  clientId:      string,
  pfxContent?:    string,
  pfxPassword?:   string,
): Promise<Uint8Array> {
  const safeBaseUrl = baseUrl.startsWith('http') ? baseUrl : `https://${baseUrl}`;

  const res = await dFetch(
    dflightUrl(safeBaseUrl, clientId, `user-management/users/dronedeclarations/${encodeURIComponent(declarationId)}/pdf`),
    {
      method:  'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    pfxContent,
    pfxPassword,
    safeBaseUrl,
  );

  if (!res.ok) {
    throw new Error(`D-Flight declaration PDF request failed (${res.status})`);
  }

  const arrayBuffer = await res.arrayBuffer();
  return new Uint8Array(arrayBuffer);
}