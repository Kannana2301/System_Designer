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
| `GEMINI_API_KEY` | Gemini API key; required for AI analysis, roadmap, architecture, and chat when using Gemini |
| `GEMINI_MODEL` | Optional model override. Default is fast-first: `gemini-3.6-flash`, then `gemini-3.1-flash-lite` |
| `AI_PROVIDER` | Optional: `gemini` (default) or `groq` |
| `AI_THINKING_BUDGET` | Optional; defaults to `0` (disables Gemini 3.x thinking for lower latency). Use `-1` to let the model decide |
| `AI_REQUEST_TIMEOUT_MS` | Optional; total per-request time budget across model fallbacks (default `45000`) |
| `GROQ_API_KEY` | Optional Groq API key; enables the faster Groq provider |
| `GROQ_MODEL` | Optional Groq model override, for example `llama-3.3-70b-versatile` |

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

### AI latency and provider choice

- Gemini requests are fast-first: `gemini-3.6-flash`, then
  `gemini-3.1-flash-lite`, then `gemini-3.5-flash-lite`, then
  `gemini-3.8-flash`. The total request deadline is shared across fallbacks.
- `AI_THINKING_BUDGET=0` disables Gemini 3.x hidden reasoning. Leaving thinking
  enabled can consume the output budget and add tens of seconds to structured
  JSON requests.
- Chat responses stream through `POST /api/projects/:id/chat/stream`, so the
  first text appears immediately instead of waiting for the full answer.
- To use Groq instead, set `AI_PROVIDER=groq` and `GROQ_API_KEY`. Start with
  `GROQ_MODEL=llama-3.3-70b-versatile` for balanced quality/latency, or
  `llama-3.1-8b-instant` when the fastest possible output matters more.
  Groq is optional; Gemini remains the default with no extra configuration.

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
- **Render logs show repeated `GET /v1/models 404`** – This API does not serve
  `/v1/models` and is not OpenAI-compatible. The request comes from outside the
  app: usually a Render health-check path, an uptime monitor, or an
  OpenAI-compatible client whose base URL was set to this backend. Set the
  health-check path to `/api/health` (or `/health`) and remove this URL from
  any OpenAI client. Unknown routes are now logged with their `Origin` and
  `User-Agent` (once per path per minute) so the caller can be identified.
- **`GEMINI_API_KEY is not configured` in Render logs** – Authentication and
  project CRUD still work, but AI generation is disabled until the key is set.
- **AI generation fails with a model error** – Set `GEMINI_MODEL` to a model
  available to your key (for example `gemini-3.6-flash`). If `AI_PROVIDER=groq`,
  check `GROQ_API_KEY` and `GROQ_MODEL` instead.
- **Health check returns 503** – The service is running but MongoDB is not
  connected. Verify `MONGODB_URI`, then check the Atlas IP allowlist.
