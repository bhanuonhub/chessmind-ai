import test from "node:test";
import assert from "node:assert/strict";
import { fenSchema, pgnSchema } from "./chessInputs.js";

test("FEN validation accepts a legal starting position", () => {
  const result = fenSchema.safeParse(
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
  );
  assert.equal(result.success, true);
});

test("FEN validation rejects malformed positions", () => {
  assert.equal(fenSchema.safeParse("this is not a FEN").success, false);
});

test("PGN validation accepts a legal game and rejects invalid input", () => {
  assert.equal(pgnSchema.safeParse("1. e4 e5 2. Nf3 Nc6").success, true);
  assert.equal(pgnSchema.safeParse("[Event \"Broken\"]").success, false);
  assert.equal(pgnSchema.safeParse("not a legal chess game").success, false);
});
