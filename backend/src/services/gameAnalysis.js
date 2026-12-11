import { Chess } from "chess.js";
import { runStockfishEvaluation } from "./stockfishEngine.js";

function classifyLoss(lossCp) {
  if (lossCp === null) return "Unrated (mate score)";
  if (lossCp >= 300) return "Blunder";
  if (lossCp >= 100) return "Mistake";
  if (lossCp >= 50) return "Inaccuracy";
  return "Good";
}

function moverCanBeCaptured(position, move, color) {
  const targetPiece = position.get(move.to);
  if (!targetPiece || targetPiece.color !== color) return false;
  return position.moves({ verbose: true }).some((reply) => reply.to === move.to && Boolean(reply.captured));
}

function moveAccuracy(lossCp) {
  if (lossCp === null) return null;
  // A transparent CPL-based estimate, not an official rating or platform metric.
  return Math.max(0, Math.min(100, 100 * Math.exp(-lossCp / 100)));
}

function roundedAverage(values) {
  return values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
}

export async function analyzeGamePgn({ pgn, maxPlies = 120, depth = 10 }) {
  const sourceGame = new Chess();
  sourceGame.loadPgn(pgn);
  const history = sourceGame.history({ verbose: true });
  if (history.length === 0) throw new Error("No legal moves were found in the PGN");

  const startingFen = sourceGame.header().FEN;
  const replay = startingFen ? new Chess(startingFen) : new Chess();
  const analyzedPlies = Math.min(history.length, maxPlies);
  const moveAnalysis = [];
  let blunders = 0;
  let mistakes = 0;
  let inaccuracies = 0;
  let brilliantMoves = 0;
  const accuracyByColor = { w: [], b: [] };
  const errorsByMoveRange = { white: { early: 0, middle: 0, late: 0 }, black: { early: 0, middle: 0, late: 0 } };
  const blunderPatterns = [];
  let beforeEval = await runStockfishEvaluation({ fen: replay.fen(), depth, multiPv: 3 });
  const evaluationGraph = [{ ply: 0, evaluationCp: beforeEval.evaluationCp, mateIn: beforeEval.mateIn }];

  for (let index = 0; index < analyzedPlies; index += 1) {
    const move = history[index];
    const fenBefore = replay.fen();
    const played = replay.move(move.san);
    if (!played) throw new Error(`PGN replay stopped at ply ${index + 1}`);

    const afterEval = await runStockfishEvaluation({ fen: replay.fen(), depth, multiPv: 3 });
    const bothHaveCentipawns = beforeEval.evaluationCp !== null && afterEval.evaluationCp !== null;
    const lossCp = bothHaveCentipawns
      ? Math.max(
          0,
          Math.round(
            move.color === "w"
              ? beforeEval.evaluationCp - afterEval.evaluationCp
              : afterEval.evaluationCp - beforeEval.evaluationCp
          )
        )
      : null;
    const bestLine = beforeEval.variations.find((line) => line.multipv === 1);
    const playedUci = `${played.from}${played.to}${played.promotion || ""}`;
    const isEngineBestMove = playedUci === beforeEval.bestMoveUci || playedUci === bestLine?.bestMoveUci;
    const isBrilliant = lossCp !== null && lossCp <= 10 && isEngineBestMove && moverCanBeCaptured(replay, played, move.color);
    const classification = isBrilliant ? "Brilliant" : classifyLoss(lossCp);
    const accuracy = moveAccuracy(lossCp);
    if (accuracy !== null) accuracyByColor[move.color].push(accuracy);
    if (isBrilliant) brilliantMoves += 1;
    if (classification === "Blunder") blunders += 1;
    if (classification === "Mistake") mistakes += 1;
    if (classification === "Inaccuracy") inaccuracies += 1;
    if (["Blunder", "Mistake", "Inaccuracy"].includes(classification)) {
      const range = Math.ceil((index + 1) / 2) <= 10 ? "early" : Math.ceil((index + 1) / 2) <= 30 ? "middle" : "late";
      errorsByMoveRange[move.color === "w" ? "white" : "black"][range] += 1;
      if (classification === "Blunder") blunderPatterns.push({ moveNumber: Math.ceil((index + 1) / 2), color: move.color, move: played.san, lossCp, bestAlternative: beforeEval.bestMove, range });
    }

    moveAnalysis.push({
      ply: index + 1,
      move: played.san,
      color: played.color,
      fenBefore,
      fen: replay.fen(),
      evaluationCp: afterEval.evaluationCp,
      mateIn: afterEval.mateIn,
      evaluationPerspective: afterEval.evaluationPerspective,
      lossCp,
      classification,
      accuracy,
      isEngineBestMove,
      bestAlternative: beforeEval.bestMove,
      bestAlternativeUci: beforeEval.bestMoveUci,
      principalVariation: beforeEval.principalVariation,
      candidateMoves: beforeEval.variations.map((line) => ({
        rank: line.multipv,
        move: line.bestMove,
        moveUci: line.bestMoveUci,
        evaluationCp: line.evaluationCp,
        mateIn: line.mateIn,
        principalVariation: line.principalVariation,
      })),
      source: afterEval.source,
    });
    evaluationGraph.push({ ply: index + 1, evaluationCp: afterEval.evaluationCp, mateIn: afterEval.mateIn });
    beforeEval = afterEval;
  }

  return {
    summary: {
      totalMoves: Math.ceil(history.length / 2),
      totalPlies: history.length,
      analyzedPlies,
      truncated: analyzedPlies < history.length,
      blunders,
      mistakes,
      inaccuracies,
      brilliantMoves,
      errorsByMoveRange,
      blunderPatterns,
      whiteAccuracy: roundedAverage(accuracyByColor.w),
      blackAccuracy: roundedAverage(accuracyByColor.b),
      gameAccuracy: roundedAverage([...accuracyByColor.w, ...accuracyByColor.b]),
      accuracyMethod: "Mean of 100 × exp(−centipawn loss / 100) per rated move; mate-score moves are excluded.",
      source: "Stockfish 19 Lite WASM (UCI)",
      evaluationPerspective: "white",
    },
    moveAnalysis,
    evaluationGraph,
  };
}
