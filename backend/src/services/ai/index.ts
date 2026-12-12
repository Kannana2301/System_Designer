import { env } from "../../config/env.js";
import {
  generateAIResponse as generateWithGemini,
  streamAIResponse as streamWithGemini,
} from "./gemini.service.js";
import {
  generateAIResponse as generateWithGroq,
  streamAIResponse as streamWithGroq,
  isGroqConfigured,
} from "./groq.service.js";
import type { AIMessage, AIRequestOptions } from "./types.js";

export type { AIMessage, AIRequestOptions } from "./types.js";
export type AIProvider = "gemini" | "groq";

export const getAIProvider = (): AIProvider => {
  if (env.aiProvider === "groq") {
    if (isGroqConfigured()) return "groq";
    console.warn(
      "[AI] AI_PROVIDER=groq but GROQ_API_KEY is missing; falling back to Gemini."
    );
  }
  return "gemini";
};

export const generateAIResponse = (
  messages: AIMessage[],
  options?: AIRequestOptions
): Promise<string> => {
  const provider = getAIProvider();
  return provider === "groq"
    ? generateWithGroq(messages, options)
    : generateWithGemini(messages, options);
};

export async function* streamAIResponse(
  messages: AIMessage[],
  options?: AIRequestOptions
): AsyncGenerator<string> {
  const provider = getAIProvider();
  if (provider === "groq") {
    yield* streamWithGroq(messages, options);
    return;
  }
  yield* streamWithGemini(messages, options);
}
