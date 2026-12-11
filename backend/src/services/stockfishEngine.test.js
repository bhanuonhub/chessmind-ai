import test, { after } from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { runStockfishEvaluation, shutdownStockfishEngine } from "./stockfishEngine.js";

after(async () => {
  await shutdownStockfishEngine();
});

test("Stockfish returns legal moves, actual scores, and multiple principal variations", async () => {
  const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const result = await runStockfishEvaluation({ fen, depth: 8, multiPv: 3 });
  const game = new Chess(fen);
  const applied = game.move({
    from: result.bestMoveUci.slice(0, 2),
    to: result.bestMoveUci.slice(2, 4),
    ...(result.bestMoveUci[4] ? { promotion: result.bestMoveUci[4] } : {}),
  });

  assert.ok(applied, "engine best move must be legal");
  assert.equal(result.source, "Stockfish 19 Lite WASM (UCI)");
  assert.equal(result.bestMove, applied.san);
  assert.equal(result.evaluationPerspective, "white");
  assert.equal(typeof result.evaluationCp, "number");
  assert.equal(result.variations.length, 3);
});

test("mate scores use White's perspective for either side to move", async () => {
  const whiteMates = await runStockfishEvaluation({
    fen: "7k/5Q2/6K1/8/8/8/8/8 w - - 0 1",
    depth: 8,
    multiPv: 1,
  });
  const blackMates = await runStockfishEvaluation({
    fen: "8/8/8/8/8/6k1/5q2/7K b - - 0 1",
    depth: 8,
    multiPv: 1,
  });

  assert.equal(whiteMates.mateIn, 1);
  assert.equal(whiteMates.evaluationCp, null);
  assert.equal(blackMates.mateIn, -1);
  assert.equal(blackMates.evaluationCp, null);
});

test("centipawn scores are also reported from White's perspective when Black is to move", async () => {
  const result = await runStockfishEvaluation({
    fen: "8/7k/8/8/8/8/4Q3/7K b - - 0 1",
    depth: 8,
    multiPv: 1,
  });
  assert.equal(result.turn, "b");
  assert.equal(result.evaluationPerspective, "white");
  assert.ok(result.evaluationCp > 500, `expected White to be ahead, got ${result.evaluationCp} cp`);
});

test("engine requests are serialized and the pending queue is bounded", async () => {
  const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const requests = Array.from({ length: 6 }, () =>
    runStockfishEvaluation({ fen, depth: 5, multiPv: 1 })
  );
  const outcomes = await Promise.allSettled(requests);

  assert.equal(outcomes.filter((item) => item.status === "fulfilled").length, 5);
  const rejected = outcomes.find((item) => item.status === "rejected");
  assert.equal(rejected.reason.code, "STOCKFISH_BUSY");
});
