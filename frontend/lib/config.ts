/**
 * Base URL for the Render API. NEXT_PUBLIC_API_URL is inlined at build time,
 * so it must be set in the frontend hosting provider (Vercel/Netlify) before
 * running the production build.
 */
const configuredApiUrl = process.env.NEXT_PUBLIC_API_URL?.trim();

export const API_URL = (
  configuredApiUrl || 'http://localhost:8000'
).replace(/\/+$/, '');

export const IS_API_URL_CONFIGURED = Boolean(configuredApiUrl);

export const API_URL_USES_LOCALHOST =
  /^https?:\/\/(localhost|127\.0\.0\.1)(?::\d+)?\/?$/i.test(API_URL);

export const apiUrl = (path: string): string =>
  `${API_URL}${path.startsWith('/') ? path : `/${path}`}`;

export function apiReachabilityError(): string {
  const browserOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'the browser origin';

  if (
    typeof window !== 'undefined' &&
    !['localhost', '127.0.0.1'].includes(window.location.hostname) &&
    API_URL_USES_LOCALHOST
  ) {
    return `Unable to reach the API: this frontend build is pointing at ${API_URL}. Set NEXT_PUBLIC_API_URL to your Render backend URL in Vercel (Production and Preview) and redeploy.`;
  }

  if (!IS_API_URL_CONFIGURED) {
    return `Unable to reach the API: NEXT_PUBLIC_API_URL was not set when this build was created. Set it in Vercel and redeploy.`;
  }

  return `Unable to reach the API at ${API_URL}. Check that the Render service is running and that CLIENT_URL or CLIENT_URLS allows ${browserOrigin}.`;
}
