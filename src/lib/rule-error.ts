/**
 * An expected, user-facing failure: wrong state ("already in TESTING"), not found, or a rule
 * the request breaks. Routes return its message to the client through `ruleError()` in
 * api-error.ts, so the message must be written for users and never carry raw DB/exception text.
 * Anything else a service throws stays a generic 500.
 */
export class RuleError extends Error {
  constructor(message: string, public readonly httpStatus: number = 400) {
    super(message);
    this.name = 'RuleError';
  }
}
