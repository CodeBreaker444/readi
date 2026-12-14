/**
 * Token limits for the AI chat feature.
 * Platform limit is set to Groq free-tier daily quota for the configured Groq model.
 */
export const TOKEN_LIMITS = {
  /** Max tokens a single user may consume per day */
  PER_USER_DAILY: 25_000,

  /** Groq free-tier hard ceiling — shared across the entire platform */
  PLATFORM_DAILY: 500_000,
} as const;

export const GROQ_MODEL = 'openai/gpt-oss-120b';

/**
 * gpt-oss models are reasoning models; low effort keeps reasoning tokens from
 * consuming the small max_tokens budgets used by the classifier/picker calls.
 */
export const GROQ_REASONING: { reasoning_effort?: 'low' } =
  GROQ_MODEL.includes('gpt-oss') ? { reasoning_effort: 'low' } : {};
