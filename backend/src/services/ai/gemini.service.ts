import { env } from "../../config/env.js";
import { genAI, isGeminiConfigured } from "../../config/gemini.js";
import type { AIMessage, AIRequestOptions } from "./types.js";

// Fast stable models first. gemini-3.8-flash is capable but noticeably slower,
// so it is a last-resort fallback rather than the default.
const DEFAULT_MODELS = [
  "gemini-3.6-flash",
  "gemini-3.1-flash-lite",
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
];

const MODELS = Array.from(new Set([...env.geminiModels, ...DEFAULT_MODELS]));
const DEFAULT_MAX_OUTPUT_TOKENS = 4096;

const buildGenerationConfig = (
  modelName: string,
  options: AIRequestOptions
): Record<string, unknown> => {
  const config: Record<string, unknown> = {
    temperature: options.temperature ?? 0.2,
    maxOutputTokens: options.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
  };

  if (options.json) config.responseMimeType = "application/json";

  // Thinking is disabled by default: on Gemini 3.x it silently consumes the
  // output budget and can turn a fast structured response into a timeout.
  const thinkingBudget = options.thinkingBudget ?? env.aiThinkingBudget;
  if (thinkingBudget >= 0 && /^gemini-(3|4)/i.test(modelName)) {
    config.thinkingConfig = { thinkingBudget };
  }

  return config;
};

const toContents = (messages: AIMessage[]) =>
  messages
    .filter((message) => message.role !== "system")
    .map((message) => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: message.content }],
    }));

const getSystemInstruction = (messages: AIMessage[]) =>
  messages.find((message) => message.role === "system")?.content;

const createModel = (
  modelName: string,
  systemInstruction: string | undefined,
  generationConfig: Record<string, unknown>
) =>
  genAI.getGenerativeModel({
    model: modelName,
    systemInstruction,
    generationConfig: generationConfig as any,
  });

const withoutThinking = (config: Record<string, unknown>) => {
  const next = { ...config };
  delete next.thinkingConfig;
  return next;
};

const isBadRequest = (error: any): boolean =>
  error?.status === 400 ||
  /\[400 Bad Request\]|invalid argument/i.test(String(error?.message || ""));

const assertConfigured = () => {
  if (!isGeminiConfigured()) {
    throw new Error(
      "GEMINI_API_KEY is not configured. Add it to the Render environment variables."
    );
  }
};

export const generateAIResponse = async (
  messages: AIMessage[],
  options: AIRequestOptions = {}
): Promise<string> => {
  assertConfigured();

  const contents = toContents(messages);
  const systemInstruction = getSystemInstruction(messages);
  const deadline = Date.now() + (options.timeoutMs ?? env.aiRequestTimeoutMs);
  let lastError: any = null;

  for (const modelName of MODELS) {
    const remaining = deadline - Date.now();
    if (remaining <= 1_000) break;

    try {
      const startedAt = Date.now();
      const generationConfig = buildGenerationConfig(modelName, options);
      let result: any;

      try {
        result = await createModel(
          modelName,
          systemInstruction,
          generationConfig
        ).generateContent({ contents }, { timeout: remaining });
      } catch (error) {
        // Some Gemini models (for example 3.5 flash-lite) reject thinkingConfig.
        // Retry once without it instead of failing over to a slower model.
        if (!generationConfig.thinkingConfig || !isBadRequest(error)) throw error;

        const retryRemaining = deadline - Date.now();
        if (retryRemaining <= 1_000) throw error;

        console.warn(
          `[Gemini] ${modelName} rejected thinkingConfig; retrying without it.`
        );
        result = await createModel(
          modelName,
          systemInstruction,
          withoutThinking(generationConfig)
        ).generateContent({ contents }, { timeout: retryRemaining });
      }

      const text = result.response.text();
      if (text && text.trim()) {
        console.log(
          `[Gemini] ${modelName} responded in ${Date.now() - startedAt}ms`
        );
        return text;
      }
      lastError = new Error(`${modelName} returned an empty response`);
    } catch (error: any) {
      lastError = error;
      console.warn(`[Gemini] ${modelName} failed:`, error?.message || error);
    }
  }

  const message =
    lastError?.message || "All Gemini models failed to generate a response.";
  throw new Error(
    `AI generation failed. Check GEMINI_API_KEY and GEMINI_MODEL. Last error: ${message}`
  );
};

export async function* streamAIResponse(
  messages: AIMessage[],
  options: AIRequestOptions = {}
): AsyncGenerator<string> {
  assertConfigured();

  const contents = toContents(messages);
  const systemInstruction = getSystemInstruction(messages);
  const deadline = Date.now() + (options.timeoutMs ?? env.aiRequestTimeoutMs);
  let lastError: any = null;

  for (const modelName of MODELS) {
    const remaining = deadline - Date.now();
    if (remaining <= 1_000) break;

    let emitted = false;
    try {
      const generationConfig = buildGenerationConfig(modelName, options);
      let result: any;

      try {
        result = await createModel(
          modelName,
          systemInstruction,
          generationConfig
        ).generateContentStream({ contents }, { timeout: remaining });
      } catch (error) {
        if (!generationConfig.thinkingConfig || !isBadRequest(error)) throw error;

        const retryRemaining = deadline - Date.now();
        if (retryRemaining <= 1_000) throw error;

        console.warn(
          `[Gemini] stream ${modelName} rejected thinkingConfig; retrying without it.`
        );
        result = await createModel(
          modelName,
          systemInstruction,
          withoutThinking(generationConfig)
        ).generateContentStream({ contents }, { timeout: retryRemaining });
      }

      for await (const chunk of result.stream) {
        const text = chunk.text();
        if (text) {
          emitted = true;
          yield text;
        }
      }

      if (emitted) return;
      lastError = new Error(`${modelName} returned an empty response`);
    } catch (error: any) {
      lastError = error;
      // Once bytes reached the client we cannot safely replay on another model.
      if (emitted) throw error;
      console.warn(`[Gemini] stream ${modelName} failed:`, error?.message || error);
    }
  }

  const message =
    lastError?.message || "All Gemini models failed to generate a response.";
  throw new Error(
    `AI streaming failed. Check GEMINI_API_KEY and GEMINI_MODEL. Last error: ${message}`
  );
}
