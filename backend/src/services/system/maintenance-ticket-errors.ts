/**
 * Expected, user-facing maintenance ticket failures (wrong state, not found, rule violated).
 * Routes catch this and return its message, so it must never carry raw DB/exception text.
 * Lives outside maintenance-ticket.ts because that file is "use server" and may only export async functions.
 */
import { RuleError } from '@/lib/rule-error';

export class TicketRuleError extends RuleError {
  constructor(message: string, httpStatus: number = 400) {
    super(message, httpStatus);
    this.name = 'TicketRuleError';
  }
}
