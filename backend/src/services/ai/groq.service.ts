import { env } from "../../config/env.js";
import {
  AIError,
  type AIMessage,
  type AIRequestOptions,
} from "./types.js";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const DEFAULT_MAX_OUTPUT_TOKENS = 4096;
const MIN_ATTEMPT_MS = 1_000;
const MAX_RETRY_DELAY_MS = 8_000;
const DEFAULT_RETRY_AFTER_MS = 1_000;

// Groq exposes the same OpenAI-compatible schema for every model. Chat starts
// with Qwen because it has the lowest time-to-first-token. Structured JSON
// generation starts with gpt-oss-20b at low reasoning effort: it produces the
// same roadmap in roughly half the time of the larger reasoning models. The
// Llama IDs keep keys with the classic Groq catalog working.
const CHAT_MODELS = [
  "qwen/qwen3.8-27b",
  "openai/gpt-oss-20b",
  "openai/gpt-oss-120b",
  "llama-3.1-8b-instant",
  "llama-3.3-70b-versatile",
];
const STRUCTURED_MODELS = [
  "openai/gpt-oss-20b",
  "qwen/qwen3.8-27b",
  "openai/gpt-oss-120b",
  "llama-3.3-70b-versatile",
  "llama-3.1-8b-instant",
];

const MAX_RETRIES = Math.max(0, env.aiMaxRetries);
const MAX_COOLDOWN_WAIT_MS = 1_500;
const modelCooldowns = new Map<string, number>();

export const isGroqConfigured = (): boolean => Boolean(env.groqApiKey);

/**
 * Model IDs this API can use, in preferred order. Served from configuration so
 * OpenAI-compatible clients can discover models without an extra Groq request.
 */
export const getConfiguredModels = (): string[] =>
  Array.from(new Set([...env.groqModels, ...STRUCTURED_MODELS, ...CHAT_MODELS]));

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const modelOrder = (json: boolean): string[] =>
  Array.from(
    new Set([...env.groqModels, ...(json ? STRUCTURED_MODELS : CHAT_MODELS)])
  );

const parseRetryAfterMs = (value: string | null): number | undefined => {
  if (!value) return undefined;

  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);

  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.max(0, date - Date.now());

  return undefined;
};

const readError = async (
  response: Response
): Promise<{ message: string; retryAfterMs?: number }> => {
  const raw = await response.text().catch(() => "");
  let message = `Groq request failed with status ${response.status}`;

  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      message = parsed?.error?.message || raw.slice(0, 300);
    } catch {
      message = raw.slice(0, 300);
    }
  }

  return {
    message,
    retryAfterMs: parseRetryAfterMs(response.headers.get("retry-after")),
  };
};

const isRetryableStatus = (status: number): boolean =>
  status === 408 || status === 409 || status === 429 || status >= 500;

const isJsonModeRejection = (status: number, message: string): boolean =>
  status === 400 && /response_format|json/i.test(message);

const asAIError = (error: unknown, fallback: string): AIError => {
  if (error instanceof AIError) return error;

  if (error instanceof Error) {
    const timedOut =
      error.name === "TimeoutError" || error.name === "AbortError";

    return new AIError(
      timedOut ? `${fallback}: request timed out` : `${fallback}: ${error.message}`,
      {
        code: timedOut ? "timeout" : "upstream_error",
        statusCode: timedOut ? 504 : 503,
      }
    );
  }

  return new AIError(fallback, { code: "unavailable", statusCode: 503 });
};

const assertConfigured = (): void => {
  if (!isGroqConfigured()) {
    throw new AIError(
      "GROQ_API_KEY is not configured. Add it to the environment before using AI features.",
      { code: "not_configured", statusCode: 503 }
    );
  }
};

const buildBody = (
  model: string,
  messages: AIMessage[],
  options: AIRequestOptions,
  stream: boolean,
  jsonMode: boolean
): Record<string, unknown> => {
  const body: Record<string, unknown> = {
    model,
    messages: messages.map(({ role, content }) => ({ role, content })),
    temperature: options.temperature ?? 0.2,
    max_tokens: options.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
    stream,
  };

  // Native JSON mode keeps structured responses parseable and avoids spending
  // output tokens on markdown fences or commentary. gpt-oss-20b rejects JSON
  // mode when its output hits max_tokens, wasting a round trip, so it is sent
  // as a plain request and validated/repaired after the fact.
  if (jsonMode && !/^openai\/gpt-oss-20b/i.test(model)) {
    body.response_format = { type: "json_object" };
  }

  // gpt-oss models expose a reasoning budget. Low effort keeps fallbacks fast
  // (and prevents small token budgets from being consumed by hidden reasoning).
  if (/^openai\/gpt-oss/i.test(model)) body.reasoning_effort = "low";

  return body;
};

interface CompletionRequest {
  model: string;
  messages: AIMessage[];
  options: AIRequestOptions;
  stream: boolean;
  deadline: number;
}

/**
 * One model request with retry/backoff for transient failures. Rate-limit
 * responses are remembered per model so later requests skip (or briefly wait
 * for) a model that has already exhausted its quota instead of hammering it.
 */
const requestCompletion = async ({
  model,
  messages,
  options,
  stream,
  deadline,
}: CompletionRequest): Promise<Response> => {
  let attempt = 0;
  let jsonMode = Boolean(options.json);

  for (;;) {
    const remaining = deadline - Date.now();
    if (remaining <= MIN_ATTEMPT_MS) {
      throw new AIError("AI request timed out before a response was received.", {
        code: "timeout",
        statusCode: 504,
      });
    }

    const cooldownMs = (modelCooldowns.get(model) ?? 0) - Date.now();
    if (cooldownMs > 0) {
      // A long rate-limit cooldown should not stall the whole request while a
      // healthy fallback model is available. Short cooldowns are worth waiting
      // out on the current model.
      if (cooldownMs > MAX_COOLDOWN_WAIT_MS) {
        throw new AIError(`Groq model ${model} is rate limited.`, {
          code: "rate_limited",
          statusCode: 429,
          retryAfterSeconds: Math.max(1, Math.ceil(cooldownMs / 1000)),
        });
      }
      await sleep(cooldownMs);
    }

    try {
      const response = await fetch(GROQ_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.groqApiKey}`,
          "Content-Type": "application/json",
          Accept: stream ? "text/event-stream" : "application/json",
        },
        body: JSON.stringify(
          buildBody(model, messages, options, stream, jsonMode)
        ),
        signal: AbortSignal.timeout(Math.max(MIN_ATTEMPT_MS, remaining)),
      });

      if (response.ok) return response;

      const { message, retryAfterMs } = await readError(response);

      // A few Groq models reject response_format. The prompts already require
      // JSON, so retry the same model once without the flag.
      if (jsonMode && isJsonModeRejection(response.status, message)) {
        jsonMode = false;
        attempt += 1;
        console.warn(
          `[Groq] ${model} rejected JSON mode; retrying without it.`
        );
        continue;
      }

      if (response.status === 429) {
        const waitMs = retryAfterMs ?? DEFAULT_RETRY_AFTER_MS;
        modelCooldowns.set(model, Date.now() + waitMs);

        const error = new AIError(`Groq rate limit reached for ${model}.`, {
          code: "rate_limited",
          statusCode: 429,
          retryAfterSeconds: Math.max(1, Math.ceil(waitMs / 1000)),
        });

        if (attempt >= MAX_RETRIES || waitMs >= remaining - MIN_ATTEMPT_MS) {
          throw error;
        }

        attempt += 1;
        await sleep(Math.min(waitMs, MAX_RETRY_DELAY_MS));
        continue;
      }

      if (response.status === 401 || response.status === 403) {
        throw new AIError(
          `Groq authentication failed. Check GROQ_API_KEY. (${message})`,
          { code: "not_configured", statusCode: 503 }
        );
      }

      const retryable = isRetryableStatus(response.status);
      const error = new AIError(`${model}: ${message}`, {
        code: retryable ? "upstream_error" : "invalid_response",
        statusCode: retryable ? 503 : 502,
      });

      if (!retryable || attempt >= MAX_RETRIES) throw error;

      attempt += 1;
      const delay = Math.min(
        500 * 2 ** (attempt - 1) + Math.floor(Math.random() * 250),
        MAX_RETRY_DELAY_MS,
        Math.max(0, remaining - MIN_ATTEMPT_MS)
      );
      if (delay > 0) await sleep(delay);
    } catch (error) {
      if (error instanceof AIError) throw error;

      const wrapped = asAIError(
        error,
        `Groq request failed for ${model}`
      );

      if (attempt >= MAX_RETRIES) throw wrapped;

      attempt += 1;
      const delay = Math.min(
        500 * 2 ** (attempt - 1),
        MAX_RETRY_DELAY_MS,
        Math.max(0, remaining - MIN_ATTEMPT_MS)
      );
      if (delay > 0) await sleep(delay);
    }
  }
};

export const generateAIResponse = async (
  messages: AIMessage[],
  options: AIRequestOptions = {}
): Promise<string> => {
  assertConfigured();

  const deadline = Date.now() + (options.timeoutMs ?? env.aiRequestTimeoutMs);
  const models = modelOrder(Boolean(options.json));
  let lastError: AIError | undefined;

  for (const model of models) {
    if (deadline - Date.now() <= MIN_ATTEMPT_MS) break;

    try {
      const startedAt = Date.now();
      const response = await requestCompletion({
        model,
        messages,
        options,
        stream: false,
        deadline,
      });

      const data: any = await response.json().catch(() => null);
      const message = data?.choices?.[0]?.message;
      const content = message?.content;
      const reasoning = message?.reasoning;

      // Reasoning models put hidden chain-of-thought in `reasoning`. Only use it
      // as a structured-JSON safety net; never surface it in chat replies.
      const text =
        typeof content === "string" && content.trim()
          ? content
          : options.json && typeof reasoning === "string" && reasoning.trim()
            ? reasoning
            : "";

      if (text.trim()) {
        console.log(`[Groq] ${model} responded in ${Date.now() - startedAt}ms`);
        return text;
      }

      lastError = new AIError(`${model} returned an empty response`, {
        code: "invalid_response",
        statusCode: 502,
      });
    } catch (error) {
      lastError = asAIError(error, "Groq generation failed");
      console.warn(`[Groq] ${model} failed:`, lastError.message);

      // A missing/invalid API key will fail for every model; stop early.
      if (lastError.code === "not_configured") break;
    }
  }

  throw (
    lastError ??
    new AIError("Groq generation failed for every configured model.", {
      code: "unavailable",
      statusCode: 503,
    })
  );
};

interface SseEvent {
  text?: string;
  done?: boolean;
  error?: string;
}

const parseSseLine = (line: string): SseEvent | null => {
  const trimmed = line.trim();
  if (!trimmed.startsWith("data:")) return null;

  const payload = trimmed.slice(5).trim();
  if (!payload) return null;
  if (payload === "[DONE]") return { done: true };

  try {
    const event = JSON.parse(payload);
    if (event?.error) {
      return { error: event.error.message || "Groq stream error" };
    }

    // Only forward user-visible content. Some models stream `reasoning`
    // deltas first; those must stay hidden.
    const text =
      typeof event?.choices?.[0]?.delta?.content === "string"
        ? event.choices[0].delta.content
        : "";

    return text ? { text } : null;
  } catch {
    // Keep-alive or partial frame; the next read completes it.
    return null;
  }
};

export async function* streamAIResponse(
  messages: AIMessage[],
  options: AIRequestOptions = {}
): AsyncGenerator<string> {
  assertConfigured();

  const deadline = Date.now() + (options.timeoutMs ?? env.aiRequestTimeoutMs);
  const models = modelOrder(false);
  let lastError: AIError | undefined;

  for (const model of models) {
    if (deadline - Date.now() <= MIN_ATTEMPT_MS) break;

    let emitted = false;
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;

    try {
      const response = await requestCompletion({
        model,
        messages,
        options,
        stream: true,
        deadline,
      });

      if (!response.body) {
        throw new AIError("Groq returned an empty stream.", {
          code: "invalid_response",
          statusCode: 502,
        });
      }

      reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finished = false;

      while (!finished) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          const parsed = parseSseLine(line);
          if (!parsed) continue;

          if (parsed.error) {
            throw new AIError(parsed.error, {
              code: "upstream_error",
              statusCode: 502,
            });
          }
          if (parsed.done) {
            finished = true;
            break;
          }
          if (parsed.text) {
            emitted = true;
            yield parsed.text;
          }
        }
      }

      // Flush a final frame that arrived without a trailing newline.
      if (!finished && buffer.trim()) {
        const parsed = parseSseLine(buffer);
        if (parsed?.text) {
          emitted = true;
          yield parsed.text;
        }
      }

      if (emitted) return;
      lastError = new AIError(`${model} returned an empty response`, {
        code: "invalid_response",
        statusCode: 502,
      });
    } catch (error) {
      lastError = asAIError(error, `Groq streaming failed for ${model}`);

      // Once bytes reached the client we cannot safely replay on another model.
      if (emitted) throw lastError;

      if (lastError.code === "not_configured") break;

      console.warn(`[Groq] stream ${model} failed:`, lastError.message);
    } finally {
      if (reader) {
        try {
          await reader.cancel();
        } catch {
          // The stream may already be closed.
        }
      }
    }
  }

  throw (
    lastError ??
    new AIError("Groq streaming failed for every configured model.", {
      code: "unavailable",
      statusCode: 503,
    })
  );
}
