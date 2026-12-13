import type { Response } from "express";
import { AIError } from "../services/ai/index.js";

/**
 * Sends an AI-layer error using the same { success, message } shape as the rest
 * of the API. Returns false when the error is unrelated so controllers can keep
 * their existing handling.
 */
export const sendAIErrorResponse = (
  res: Response,
  error: unknown
): boolean => {
  if (!(error instanceof AIError)) return false;

  if (error.retryAfterSeconds) {
    res.setHeader("Retry-After", String(error.retryAfterSeconds));
  }

  res.status(error.statusCode).json({
    success: false,
    message: error.message,
  });

  return true;
};
