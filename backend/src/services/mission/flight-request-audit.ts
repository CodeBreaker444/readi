import { logEvent, type AuditEventType } from '@/backend/services/auditLog/audit-log';

export interface FlightRequestActor {
  userId?: number;
  userName?: string;
  userEmail?: string;
  userRole?: string;
}

export function actorFromUser(u: { userId: number; fullname?: string; email?: string; role?: string }): FlightRequestActor {
  return { userId: u.userId, userName: u.fullname, userEmail: u.email, userRole: u.role };
}

/** A client's DCC calling the external API with an API key. */
export function actorFromApiKey(k: { key_name: string }): FlightRequestActor {
  return { userName: `API key '${k.key_name}'`, userRole: 'API' };
}

/** Audit entry for a flight request (entity type `flight_request`). Never throws. */
export function logFlightRequestEvent(params: {
  eventType: AuditEventType;
  requestId: number;
  ownerId: number;
  description: string;
  actor?: FlightRequestActor;
  metadata?: Record<string, unknown>;
}): void {
  logEvent({
    eventType: params.eventType,
    entityType: 'flight_request',
    entityId: params.requestId,
    description: params.description,
    ownerId: params.ownerId,
    ...params.actor,
    metadata: params.metadata,
  });
}
