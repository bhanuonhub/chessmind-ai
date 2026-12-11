import { Chess } from "chess.js";
import { runStockfishEvaluation } from "./stockfishEngine.js";

function classifyLoss(lossCp) {
  if (lossCp === null) return "Unrated (mate score)";
  if (lossCp >= 300) return "Blunder";
  if (lossCp >= 100) return "Mistake";
  if (lossCp >= 50) return "Inaccuracy";
  return "Good";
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
  let beforeEval = await runStockfishEvaluation({ fen: replay.fen(), depth, multiPv: 1 });

  for (let index = 0; index < analyzedPlies; index += 1) {
    const move = history[index];
    const fenBefore = replay.fen();
    const played = replay.move(move.san);
    if (!played) throw new Error(`PGN replay stopped at ply ${index + 1}`);

    const afterEval = await runStockfishEvaluation({ fen: replay.fen(), depth, multiPv: 1 });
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
    const classification = classifyLoss(lossCp);
    if (classification === "Blunder") blunders += 1;
    if (classification === "Mistake") mistakes += 1;
    if (classification === "Inaccuracy") inaccuracies += 1;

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
      bestAlternative: beforeEval.bestMove,
      bestAlternativeUci: beforeEval.bestMoveUci,
      principalVariation: beforeEval.principalVariation,
      source: afterEval.source,
    });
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
      source: "Stockfish 19 Lite WASM (UCI)",
      evaluationPerspective: "white",
    },
    moveAnalysis,
  };
}
