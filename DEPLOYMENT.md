# Deploying to GitHub, Render, and Vercel

This repository contains a Next.js frontend and an Express/TypeScript API:

- Deploy `backend` as a Render web service.
- Deploy `frontend` as a Vercel project.

## 1. Push a copy to your GitHub account

Only publish this project if you have the owner's permission. Create a new,
empty GitHub repository (do not initialize it with a README or other files).
From the `System-Designer` directory, point `origin` at that repository and
push the existing `main` branch:

```powershell
git remote set-url origin https://github.com/YOUR_USERNAME/YOUR_REPOSITORY.git
git push -u origin main
```

This replaces the current `origin` URL; it does not delete the friend's
repository. Confirm the new URL with `git remote -v` before pushing. To keep
the original remote as `upstream` instead, use:

```powershell
git remote rename origin upstream
git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPOSITORY.git
git push -u origin main
```

Never commit `.env` files, API keys, database credentials, or JWT secrets.
The repository's ignore files exclude environment files; keep using those
rules and rotate any credentials that were already exposed.

## 2. Deploy the API on Render

In Render, create a Blueprint from your GitHub repository and use the
`render.yaml` file at the repository root. The Blueprint sets the backend
root directory, build/start commands, Node version, and health-check route.

If you configure the service manually instead, use these settings:

| Setting | Value |
| --- | --- |
| Root Directory | `backend` |
| Build Command | `npm ci --include=dev && npm run build` |
| Start Command | `npm start` |
| Health Check Path | `/api/health` |
| Node Version | `22.x` |

`--include=dev` is required. Render sets `NODE_ENV=production` during the
build, so a plain `npm ci` skips `devDependencies`; without TypeScript, `tsc`
cannot run and `dist/server.js` is never created. That produces:

```
Error: Cannot find module '/opt/render/project/src/backend/dist/server.js'
```

If you see that error, confirm the build command above and check the build log
for `tsc` output before redeploying. If the Render service already exists,
update its **Build Command** in **Settings** (or sync the Blueprint) first;
editing `render.yaml` alone does not change a service that was created
manually.

Set these environment variables in Render (Blueprint: **Environment**):

| Variable | Value |
| --- | --- |
| `MONGODB_URI` | Your MongoDB connection string (required) |
| `MONGODB_DB_NAME` | Optional database name; defaults to `system_designer` |
| `JWT_SECRET` | A long random secret; must be at least 32 characters in production (required) |
| `CLIENT_URL` | The deployed frontend origin, for example `https://your-app.vercel.app` |
| `CLIENT_URLS` | Optional comma-separated extra allowed origins (preview/custom domains) |
| `GROQ_API_KEY` | Groq API key; required for AI analysis, tech stack, roadmap, architecture, and chat |
| `GROQ_MODEL` | Optional comma-separated model override. Default structured order: `openai/gpt-oss-20b`, `qwen/qwen3.8-27b`, `openai/gpt-oss-120b`, `llama-3.3-70b-versatile`, `llama-3.1-8b-instant` |
| `AI_REQUEST_TIMEOUT_MS` | Optional; total per-request time budget across retries and model fallbacks (default `45000`) |
| `AI_MAX_RETRIES` | Optional; transient retries per model before falling back to the next model (default `1`) |

The backend validates `MONGODB_URI` and `JWT_SECRET` at startup and exits with
an actionable message if either is missing, rather than failing later on the
first request. Generate a secret with:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

`PORT` is assigned by Render automatically. After deploying, confirm the
service responds at `https://YOUR_RENDER_SERVICE.onrender.com/api/health`.

## 3. Deploy the frontend on Vercel or Netlify

For Vercel, import the same GitHub repository and set **Root Directory** to
`frontend`. For Netlify, set the base directory to `frontend` as well; the
repository includes `@netlify/plugin-nextjs`.

Add this environment variable for Production (and Preview if needed):

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | The Render service base URL, without a trailing slash |

`NEXT_PUBLIC_*` values are baked in at build time. After changing this
variable, trigger a new deployment; editing it alone does not update an
already-built site. If the frontend cannot reach the API, logins and project
loading will fail with an "Unable to reach the API" message.

Deploy the frontend, then set Render's `CLIENT_URL` to the deployed frontend
origin exactly (scheme included, no trailing slash) and redeploy the backend.
If you use a custom frontend domain, add it to `CLIENT_URL` or `CLIENT_URLS`.

### Verify production connectivity

`NEXT_PUBLIC_*` variables are compiled into the frontend bundle. Setting the
variable in Vercel does **not** update an existing deployment; redeploy after
changing it. Confirm the variable is present for the environment you are
viewing (Production and, if used, Preview).

1. Confirm the API is live:
   `https://YOUR_RENDER_SERVICE.onrender.com/api/health` should return
   `"database":"connected"`. The shorter `/health` path is also supported.
2. Confirm CORS for the deployed frontend:
   ```powershell
   curl.exe -i -X OPTIONS https://YOUR_RENDER_SERVICE.onrender.com/api/auth/login `
     -H "Origin: https://YOUR_VERCEL_APP.vercel.app" `
     -H "Access-Control-Request-Method: POST"
   ```
   The response must include
   `access-control-allow-origin: https://YOUR_VERCEL_APP.vercel.app`.
3. Check the Render startup log for
   `Allowed frontend origin(s): ...`; it must include the exact Vercel origin.
4. If the frontend still reports `Unable to reach the API`, open the deployed
   site's browser console. The error now prints the API URL the bundle is
   using. If it is `http://localhost:8000`, the frontend was built without
   `NEXT_PUBLIC_API_URL` (or with the wrong environment scope).

### AI latency, rate limits, and fallback

- Groq is the only AI provider. Set `GROQ_API_KEY` before starting the API.
- Structured requests (analysis, tech stack, roadmap, architecture) try the
  fastest model first, `openai/gpt-oss-20b`, then `qwen/qwen3.8-27b`,
  `openai/gpt-oss-120b`, `llama-3.3-70b-versatile`, and `llama-3.1-8b-instant`.
  gpt-oss models run with `reasoning_effort: "low"` so hidden reasoning tokens
  do not slow the response down.
- Chat uses the fastest model first (`qwen/qwen3.8-27b`) and falls back to the
  other models when needed. The built-in order is selected automatically, so a
  key that only has Llama or gpt-oss models still works.
- Override the order with `GROQ_MODEL` (comma-separated). The first listed model
  is tried first.
- The total request deadline is shared across retries and model fallbacks;
  `AI_REQUEST_TIMEOUT_MS` defaults to `45000`.
- On HTTP 429 the API honours `Retry-After`, skips models that are cooling down,
  and returns a `Retry-After` header to the browser.
- Chat responses stream through `POST /api/projects/:id/chat/stream`, so the
  first text appears immediately. If streaming fails before the first token,
  the backend automatically falls back to a normal completion.

## 4. Troubleshooting

- **`Cannot find module .../backend/dist/server.js`** – The backend build
  did not run or did not emit `dist`. Use
  `npm ci --include=dev && npm run build` and check that `npm run build`
  succeeds in the Render log.
- **CORS errors in the browser** – Add the exact frontend origin to
  `CLIENT_URL` (or `CLIENT_URLS`) and redeploy the backend.
- **401 errors immediately after opening the dashboard** – You are not signed
  in or the stored token is stale; log in again. The dashboard and project
  pages redirect to `/login` when no token is present.
- **`Unable to reach the API` in the deployed frontend** – The browser cannot
  complete the request to the backend. Check in this order: the Render service
  is awake; `NEXT_PUBLIC_API_URL` was set before the Vercel build and points to
  the `onrender.com` URL; the variable is scoped to the environment being
  viewed; and `CLIENT_URL` on Render exactly matches the Vercel origin. A hard
  refresh is not enough because the API URL is baked into the JS bundle;
  redeploy the frontend.
- **Render logs show `GET /health 404`** – The backend serves both `/health`
  and `/api/health`, so a 404 means the request reached a different service or
  an old build is still running. Confirm the service URL and redeploy the
  backend.
- **Render logs show repeated `GET /v1/models 404`** – Older builds returned 404
  here. The backend now answers `/v1/models` from its local model configuration
  (cached for one hour) so OpenAI-compatible clients and probes no longer see a
  failure. It does not call Groq. If you still see 404s, the request is reaching
  a different service or an old build is running; redeploy the backend. Health
  checks should use `/api/health` (or `/health`). Unknown routes are logged with
  their `Origin` and `User-Agent` (once per path per minute) so callers can be
  identified.
- **`GROQ_API_KEY is not configured` in Render logs** – Authentication and
  project CRUD still work, but AI generation is disabled until the key is set.
- **AI generation fails with a model error** – Set `GROQ_MODEL` to a model
  available to your Groq account (for example `qwen/qwen3.8-27b` or
  `llama-3.3-70b-versatile`), or remove the override to use the built-in
  fast-first fallback order. Confirm `GROQ_API_KEY` is set in the same Render
  environment. You can list the models available to your key with:
  `curl https://api.groq.com/openai/v1/models -H "Authorization: Bearer $GROQ_API_KEY"`.
- **AI requests return 429** – The Groq rate limit was reached. The API returns
  a `Retry-After` header and automatically tries the next configured model.
  Wait for the indicated time, raise the Groq plan limit, or add another model
  to `GROQ_MODEL`.
- **Health check returns 503** – The service is running but MongoDB is not
  connected. Verify `MONGODB_URI`, then check the Atlas IP allowlist.
