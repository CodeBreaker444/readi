export type AutoApproval =
  | { kind: 'flight_request'; requestRef: string }
  | { kind: 'geofence' }
  | { kind: 'opm_auto_auth'; opmName: string };

const FLIGHT_REQUEST_RE = /^Auto-approved: linked to flight request (.+?), whose location is inside the operation zones of the mission system\.?$/;
const OPM_AUTO_AUTH_RE = /^Auto-approved: Auto Auth is enabled for OPM (.+?)\.?$/;

export const GEOFENCE_AUTO_APPROVAL_NOTE =
  'Auto-approved: the mission plan is inside the geofence of the system and clear of red and unsurveyed zones.';

export function flightRequestAutoApprovalNote(requestRef: string): string {
  return `Auto-approved: linked to flight request ${requestRef}, whose location is inside the operation zones of the mission system.`;
}

/** Note stored when a request reaches an OPM who has Auto Auth enabled. */
export function opmAutoAuthApprovalNote(opmName: string): string {
  return `Auto-approved: Auto Auth is enabled for OPM ${opmName}.`;
}

export function parseAutoApproval(note: string | null | undefined): AutoApproval | null {
  if (!note) return null;
  const text = note.trim();
  if (text === GEOFENCE_AUTO_APPROVAL_NOTE) return { kind: 'geofence' };
  const m = FLIGHT_REQUEST_RE.exec(text);
  if (m) return { kind: 'flight_request', requestRef: m[1] };
  const o = OPM_AUTO_AUTH_RE.exec(text);
  if (o) return { kind: 'opm_auto_auth', opmName: o[1] };
  return null;
}

/** Translated text for an auto-approval (i18n keys under operations.opmApproval.autoNote). */
export function autoApprovalText(t: (key: string, opts?: Record<string, unknown>) => string, auto: AutoApproval): string {
  if (auto.kind === 'geofence') return t('operations.opmApproval.autoNote.geofence');
  if (auto.kind === 'opm_auto_auth') return t('operations.opmApproval.autoNote.opmAutoAuth', { name: auto.opmName });
  return t('operations.opmApproval.autoNote.flightRequest', { ref: auto.requestRef });
}
