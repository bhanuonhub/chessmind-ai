import { z } from "zod";
import { Chess } from "chess.js";

export function isValidFen(fen) {
  if (typeof fen !== "string" || !fen.trim()) return false;
  try {
    new Chess(fen);
    return true;
  } catch {
    return false;
  }
}

export function validatePgn(pgn) {
  if (typeof pgn !== "string" || !pgn.trim()) return false;
  try {
    const game = new Chess();
    game.loadPgn(pgn);
    return game.history().length > 0;
  } catch {
    return false;
  }
}

export const fenSchema = z
  .string()
  .min(1)
  .refine(isValidFen, "Must be a valid chess FEN position");

export const pgnSchema = z
  .string()
  .trim()
  .min(5, "PGN must include at least one move")
  .max(100_000, "PGN is too large (maximum 100 KB)")
  .refine(validatePgn, "PGN is invalid or contains no legal moves");

export function validationErrorResponse(error) {
  return {
    error: "Request validation failed",
    code: "VALIDATION_ERROR",
    details: error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
      code: issue.code,
    })),
  };
}
