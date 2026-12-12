import dotenv from "dotenv";

dotenv.config();

const trimTrailingSlash = (value: string): string => value.replace(/\/+$/, "");

const toList = (value?: string): string[] =>
  (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .map(trimTrailingSlash);

const toNumber = (value: string | undefined, fallback: number): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const clientURL = trimTrailingSlash(
  process.env.CLIENT_URL || "http://localhost:3000"
);

const clientURLs = Array.from(
  new Set([
    clientURL,
    ...toList(process.env.CLIENT_URLS),
    "http://localhost:3000",
    "http://127.0.0.1:3000",
  ])
);

export const env = {
  nodeEnv: process.env.NODE_ENV || "development",
  isProduction: process.env.NODE_ENV === "production",
  port: Number(process.env.PORT) || 8000,
  mongoURI: process.env.MONGODB_URI?.trim() || "",
  dbName: process.env.MONGODB_DB_NAME || "system_designer",
  jwtSecret: process.env.JWT_SECRET || "",
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() || "",
  geminiModels: toList(process.env.GEMINI_MODEL || process.env.GEMINI_MODELS),
  groqApiKey: process.env.GROQ_API_KEY?.trim() || "",
  groqModels: toList(process.env.GROQ_MODEL || process.env.GROQ_MODELS),
  // 0 disables "thinking" for Gemini 3.x/4.x. Thinking tokens count toward
  // maxOutputTokens and are the main hidden source of latency/truncated JSON.
  aiThinkingBudget: toNumber(process.env.AI_THINKING_BUDGET, 0),
  aiRequestTimeoutMs: toNumber(process.env.AI_REQUEST_TIMEOUT_MS, 45_000),
  clientURL,
  clientURLs,
  aiProvider: (process.env.AI_PROVIDER || "gemini").trim().toLowerCase(),
};

/**
 * Fail fast with actionable messages instead of crashing later on the first
 * login attempt or database query.
 */
export const validateEnv = (): void => {
  const missing: string[] = [];

  if (!env.mongoURI) missing.push("MONGODB_URI");
  if (!env.jwtSecret) missing.push("JWT_SECRET");

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variable(s): ${missing.join(", ")}. ` +
        "Set them in Render -> Environment (or in backend/.env for local development)."
    );
  }

  if (env.jwtSecret.length < 32 && env.isProduction) {
    throw new Error(
      "JWT_SECRET must be at least 32 characters long in production. " +
        "Generate one with: node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\""
    );
  }

  if (!env.geminiApiKey && !env.groqApiKey) {
    console.warn(
      "No AI provider is configured. Set GEMINI_API_KEY (or GROQ_API_KEY with AI_PROVIDER=groq); AI generation endpoints will fail."
    );
  }

  if (env.isProduction && /localhost|127\.0\.0\.1/i.test(env.clientURL)) {
    console.warn(
      `CLIENT_URL is still "${env.clientURL}" in production. Set it to the exact Vercel origin (for example https://frontend-delta-self-43.vercel.app) or browser requests will be blocked by CORS.`
    );
  }
};
