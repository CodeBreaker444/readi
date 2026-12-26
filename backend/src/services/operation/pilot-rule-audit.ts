import { logEvent } from '@/backend/services/auditLog/audit-log';
import type { SessionUser } from '@/lib/auth/server-session';

/**
 * Audit a request the PIC pilot rules refused (PX007: setting another pilot,
 * PX009: changing a mission flown by someone else), so blocked attempts show
 * up in the audit log next to the changes that went through.
 */
export function logPilotRuleRejected(
  user: Pick<SessionUser, 'userId' | 'fullname' | 'email' | 'role' | 'ownerId'>,
  params: {
    code: 'PX007' | 'PX009';
    description: string;
    entityId?: number;
    metadata?: Record<string, unknown>;
  },
): void {
  logEvent({
    eventType: 'REJECTED',
    entityType: 'operation',
    entityId: params.entityId,
    description: `${params.description} [${params.code}]`,
    userId: user.userId,
    userName: user.fullname,
    userEmail: user.email,
    userRole: user.role,
    ownerId: user.ownerId,
    metadata: { errorCode: params.code, ...params.metadata },
  });
}
