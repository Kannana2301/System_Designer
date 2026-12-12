import { env } from "../../config/env.js";
import type { AIMessage, AIRequestOptions } from "./types.js";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

const DEFAULT_MODELS = [
  "llama-3.3-70b-versatile",
  "llama-3.1-8b-instant",
  "openai/gpt-oss-20b",
];

const MODELS = Array.from(new Set([...env.groqModels, ...DEFAULT_MODELS]));
const DEFAULT_MAX_OUTPUT_TOKENS = 4096;

export const isGroqConfigured = (): boolean => Boolean(env.groqApiKey);

const buildBody = (
  model: string,
  messages: AIMessage[],
  options: AIRequestOptions,
  stream: boolean
) => ({
  model,
  messages: messages.map(({ role, content }) => ({ role, content })),
  temperature: options.temperature ?? 0.2,
  max_tokens: options.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
  stream,
  ...(options.json ? { response_format: { type: "json_object" } } : {}),
});

const readError = async (response: Response): Promise<string> => {
  const raw = await response.text().catch(() => "");
  if (!raw) return `Groq request failed with status ${response.status}`;
  try {
    const parsed = JSON.parse(raw);
    return parsed?.error?.message || raw.slice(0, 300);
  } catch {
    return raw.slice(0, 300);
  }
};

const assertConfigured = () => {
  if (!isGroqConfigured()) {
    throw new Error(
      "GROQ_API_KEY is not configured. Add it or use AI_PROVIDER=gemini."
    );
  }
};

export const generateAIResponse = async (
  messages: AIMessage[],
  options: AIRequestOptions = {}
): Promise<string> => {
  assertConfigured();

  const deadline = Date.now() + (options.timeoutMs ?? env.aiRequestTimeoutMs);
  let lastError: any = null;

  for (const model of MODELS) {
    const remaining = deadline - Date.now();
    if (remaining <= 1_000) break;

    try {
      const startedAt = Date.now();
      const response = await fetch(GROQ_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.groqApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(buildBody(model, messages, options, false)),
        signal: AbortSignal.timeout(remaining),
      });

      if (!response.ok) {
        throw new Error(await readError(response));
      }

      const data: any = await response.json();
      const text = data?.choices?.[0]?.message?.content;
      if (text && String(text).trim()) {
        console.log(`[Groq] ${model} responded in ${Date.now() - startedAt}ms`);
        return String(text);
      }
      lastError = new Error(`${model} returned an empty response`);
    } catch (error: any) {
      lastError = error;
      console.warn(`[Groq] ${model} failed:`, error?.message || error);
    }
  }

  throw new Error(
    `Groq generation failed. Check GROQ_API_KEY and GROQ_MODEL. Last error: ${
      lastError?.message || lastError
    }`
  );
};

export async function* streamAIResponse(
  messages: AIMessage[],
  options: AIRequestOptions = {}
): AsyncGenerator<string> {
  assertConfigured();

  const deadline = Date.now() + (options.timeoutMs ?? env.aiRequestTimeoutMs);
  let lastError: any = null;

  for (const model of MODELS) {
    const remaining = deadline - Date.now();
    if (remaining <= 1_000) break;

    let emitted = false;
    try {
      const response = await fetch(GROQ_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.groqApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(buildBody(model, messages, options, true)),
        signal: AbortSignal.timeout(remaining),
      });

      if (!response.ok) throw new Error(await readError(response));
      if (!response.body) throw new Error("Groq returned an empty stream");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;
          const payload = trimmed.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;

          try {
            const event = JSON.parse(payload);
            const delta = event?.choices?.[0]?.delta?.content;
            if (delta) {
              emitted = true;
              yield String(delta);
            }
          } catch {
            // Ignore keep-alive/partial frames; the next read will complete them.
          }
        }
      }

      if (emitted) return;
      lastError = new Error(`${model} returned an empty response`);
    } catch (error: any) {
      lastError = error;
      if (emitted) throw error;
      console.warn(`[Groq] stream ${model} failed:`, error?.message || error);
    }
  }

  throw new Error(
    `Groq streaming failed. Check GROQ_API_KEY and GROQ_MODEL. Last error: ${
      lastError?.message || lastError
    }`
  );
}
