import test, { after } from "node:test";
import assert from "node:assert/strict";
import { analyzeGamePgn } from "./gameAnalysis.js";
import { shutdownStockfishEngine } from "./stockfishEngine.js";

test("PGN analysis uses Stockfish per position and returns real alternatives", async () => {
  const result = await analyzeGamePgn({
    pgn: "1. e4 e5 2. Nf3 Nc6",
    maxPlies: 4,
    depth: 8,
  });

  assert.equal(result.summary.totalMoves, 2);
  assert.equal(result.summary.totalPlies, 4);
  assert.equal(result.summary.analyzedPlies, 4);
  assert.equal(result.summary.truncated, false);
  assert.equal(result.summary.source, "Stockfish 19 Lite WASM (UCI)");
  assert.equal(result.moveAnalysis.length, 4);
  assert.equal(typeof result.moveAnalysis[0].evaluationCp, "number");
  assert.equal(typeof result.moveAnalysis[0].bestAlternativeUci, "string");
  assert.equal(result.moveAnalysis[0].evaluationPerspective, "white");
  assert.equal(result.moveAnalysis[0].candidateMoves.length, 3);
  assert.equal(Array.isArray(result.moveAnalysis[0].principalVariation), true);
  assert.equal(typeof result.moveAnalysis[0].accuracy, "number");
  assert.equal(result.evaluationGraph.length, 5);
  assert.equal(typeof result.summary.gameAccuracy, "number");
  assert.equal(typeof result.summary.whiteAccuracy, "number");
  assert.equal(typeof result.summary.blackAccuracy, "number");
});

test("PGN analysis reports when the requested ply cap truncates a game", async () => {
  const result = await analyzeGamePgn({
    pgn: "1. e4 e5 2. Nf3 Nc6",
    maxPlies: 2,
    depth: 6,
  });

  assert.equal(result.summary.totalPlies, 4);
  assert.equal(result.summary.analyzedPlies, 2);
  assert.equal(result.summary.truncated, true);
  assert.equal(result.moveAnalysis.length, 2);
  assert.equal(result.evaluationGraph.length, 3);
});

after(async () => {
  await shutdownStockfishEngine();
});
