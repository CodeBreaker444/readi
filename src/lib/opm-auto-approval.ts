/**
 * OPM approvals that Readi decides itself (no OPM involved). The note stored on the mission
 * stays in English (it is also read by audit/support); the UI recognises it with
 * `parseAutoApproval` and shows a translated text and an "Auto-approved" badge instead.
 */

export type AutoApproval =
  | { kind: 'flight_request'; requestRef: string }
  | { kind: 'geofence' };

const FLIGHT_REQUEST_RE = /^Auto-approved: linked to flight request (.+?), whose location is inside the operation zones of the mission system\.?$/;

export const GEOFENCE_AUTO_APPROVAL_NOTE =
  'Auto-approved: the mission plan is inside the geofence of the system and clear of red and unsurveyed zones.';

export function flightRequestAutoApprovalNote(requestRef: string): string {
  return `Auto-approved: linked to flight request ${requestRef}, whose location is inside the operation zones of the mission system.`;
}

export function parseAutoApproval(note: string | null | undefined): AutoApproval | null {
  if (!note) return null;
  const text = note.trim();
  if (text === GEOFENCE_AUTO_APPROVAL_NOTE) return { kind: 'geofence' };
  const m = FLIGHT_REQUEST_RE.exec(text);
  if (m) return { kind: 'flight_request', requestRef: m[1] };
  return null;
}

/** Translated text for an auto-approval (i18n keys under operations.opmApproval.autoNote). */
export function autoApprovalText(t: (key: string, opts?: Record<string, unknown>) => string, auto: AutoApproval): string {
  return auto.kind === 'geofence'
    ? t('operations.opmApproval.autoNote.geofence')
    : t('operations.opmApproval.autoNote.flightRequest', { ref: auto.requestRef });
}
