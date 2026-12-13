export type AIMessageRole = "system" | "user" | "assistant";

export interface AIMessage {
  role: AIMessageRole;
  content: string;
}

export interface AIRequestOptions {
  /** Ask the provider to return JSON only (enables native JSON mode). */
  json?: boolean;
  /** Maximum tokens to generate. */
  maxOutputTokens?: number;
  temperature?: number;
  /** Total time budget in ms, shared across retries and model fallbacks. */
  timeoutMs?: number;
}

export type AIErrorCode =
  | "not_configured"
  | "rate_limited"
  | "timeout"
  | "invalid_response"
  | "upstream_error"
  | "unavailable";

/**
 * Error thrown by the AI layer. Controllers can forward statusCode/retryAfter
 * without leaking provider internals to the browser.
 */
export class AIError extends Error {
  readonly code: AIErrorCode;
  readonly statusCode: number;
  readonly retryAfterSeconds?: number;

  constructor(
    message: string,
    options: {
      code: AIErrorCode;
      statusCode: number;
      retryAfterSeconds?: number;
    }
  ) {
    super(message);
    this.name = "AIError";
    this.code = options.code;
    this.statusCode = options.statusCode;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}
