import type { ErrorRequestHandler, RequestHandler } from "express";

export class HttpError extends Error {
  statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = "HttpError";
    this.statusCode = statusCode;
  }
}

// Internet-exposed services receive a constant trickle of requests for paths
// that do not exist (health probes, scanners, misconfigured clients). Log each
// method+path at most once per minute so a bad client or health-check path can
// be identified from the Render logs without flooding them.
const notFoundLogIntervalMs = 60_000;
const notFoundLogTimes = new Map<string, number>();

function shouldLogNotFound(key: string): boolean {
  const now = Date.now();
  const lastLogged = notFoundLogTimes.get(key) ?? 0;

  if (now - lastLogged < notFoundLogIntervalMs) {
    return false;
  }

  notFoundLogTimes.set(key, now);

  if (notFoundLogTimes.size > 200) {
    for (const [route, loggedAt] of notFoundLogTimes) {
      if (now - loggedAt >= notFoundLogIntervalMs) {
        notFoundLogTimes.delete(route);
      }
    }
  }

  return true;
}

export const notFoundHandler: RequestHandler = (req, res) => {
  if (shouldLogNotFound(`${req.method} ${req.path}`)) {
    console.warn(
      `[404] ${req.method} ${req.originalUrl} origin="${req.get("origin") ?? "-"}" ua="${req.get("user-agent") ?? "-"}"`
    );
  }

  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
};

export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  const statusCode =
    typeof error?.statusCode === "number"
      ? error.statusCode
      : error?.message === "Not allowed by CORS"
        ? 403
        : 500;

  if (statusCode >= 500) {
    console.error("Unhandled request error:", error);
  }

  res.status(statusCode).json({
    success: false,
    message:
      statusCode >= 500
        ? "Internal server error"
        : error?.message || "Request failed",
  });
};
