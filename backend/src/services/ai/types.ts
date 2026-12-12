export type AIMessageRole = "system" | "user" | "assistant";

export interface AIMessage {
  role: AIMessageRole;
  content: string;
}

export interface AIRequestOptions {
  /** Ask the provider to return JSON only (enables native JSON mode). */
  json?: boolean;
  /** Maximum tokens to generate, including any hidden reasoning tokens. */
  maxOutputTokens?: number;
  temperature?: number;
  /** Total time budget in ms, shared across model fallbacks. */
  timeoutMs?: number;
  /** Gemini only: 0 disables thinking, -1 lets the model decide. */
  thinkingBudget?: number;
}
