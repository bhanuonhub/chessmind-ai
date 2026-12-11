import express from "express";
import { z } from "zod";
import { Chess } from "chess.js";
import { authenticateToken } from "../middleware/auth.js";
import { query } from "../config/db.js";
import { EvalInputSchema, runStockfishEvaluation, OpeningInputSchema, runOpeningExplorer } from "../tools/chessTools.js";
import { analyzeGamePgn } from "../services/gameAnalysis.js";
import { fenSchema, pgnSchema, validationErrorResponse } from "../validation/chessInputs.js";

const router = express.Router();

const moveSchema = z.object({
  fen: fenSchema,
  difficulty: z.enum(["easy", "medium", "hard"]).default("medium"),
  depth: z.number().int().min(1).max(20).default(12),
  thinkTimeMs: z.number().int().min(500).max(10_000).default(3_000),
});

const analyzePgnSchema = z.object({
  title: z.string().min(1).max(100).default("Uploaded PGN Game"),
  pgn: pgnSchema,
  saveToDb: z.boolean().default(true),
  maxPlies: z.number().int().min(1).max(160).default(120),
});

router.post("/opening-explorer", authenticateToken, async (req, res) => {
  const parsed = OpeningInputSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json(validationErrorResponse(parsed.error));
  try {
    return res.json(await runOpeningExplorer(parsed.data));
  } catch (err) {
    return res.status(502).json({ error: "Lichess Opening Explorer is temporarily unavailable", code: "OPENING_EXPLORER_UNAVAILABLE", message: err.message });
  }
});

router.post("/analyze-position", authenticateToken, async (req, res) => {
  const parsed = EvalInputSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json(validationErrorResponse(parsed.error));

  try {
    const result = await runStockfishEvaluation(parsed.data);
    return res.json(result);
  } catch (err) {
    return res.status(503).json({
      error: "Stockfish is temporarily unavailable",
      code: err.code || "ENGINE_UNAVAILABLE",
      message: err.message,
    });
  }
});

router.post("/ai-move", authenticateToken, async (req, res) => {
  const parsed = moveSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json(validationErrorResponse(parsed.error));

  const { fen, difficulty, depth, thinkTimeMs } = parsed.data;
  try {
    const chess = new Chess(fen);
    if (chess.isGameOver()) {
      return res.json({ gameOver: true, fen: chess.fen() });
    }

    if (difficulty === "easy") {
      const moves = chess.moves({ verbose: true });
      const randomMove = moves[Math.floor(Math.random() * moves.length)];
      chess.move(randomMove);
      return res.json({
        move: randomMove.san,
        from: randomMove.from,
        to: randomMove.to,
        fen: chess.fen(),
        source: "Casual AI",
      });
    }

    const sf = await runStockfishEvaluation({
      fen,
      depth,
      multiPv: difficulty === "hard" ? 3 : 1,
      thinkTimeMs,
    });
    if (!sf.bestMoveUci) {
      return res.status(409).json({ error: "No legal move is available in this position", code: "GAME_OVER" });
    }
    const applied = chess.move({
      from: sf.bestMoveUci.slice(0, 2),
      to: sf.bestMoveUci.slice(2, 4),
      ...(sf.bestMoveUci[4] ? { promotion: sf.bestMoveUci[4] } : {}),
    });
    if (!applied) throw new Error("Stockfish returned a move that is not legal in the current position");
    return res.json({
      move: applied.san,
      from: applied.from,
      to: applied.to,
      fen: chess.fen(),
      evaluationCp: sf.evaluationCp,
      mateIn: sf.mateIn,
      evaluationPerspective: sf.evaluationPerspective,
      source: sf.source,
      depth: sf.depth,
    });
  } catch (err) {
    res.status(503).json({
      error: "Stockfish is temporarily unavailable",
      code: err.code || "ENGINE_UNAVAILABLE",
      message: err.message,
    });
  }
});

router.post("/analyze-pgn", authenticateToken, async (req, res) => {
  const parsed = analyzePgnSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json(validationErrorResponse(parsed.error));

  const { title, pgn, saveToDb, maxPlies } = parsed.data;
  try {
    const { summary, moveAnalysis, evaluationGraph } = await analyzeGamePgn({ pgn, maxPlies });
    const { blunders, mistakes, inaccuracies } = summary;

    let savedGame = null;
    if (saveToDb) {
      const dbRes = await query(
        `INSERT INTO games (user_id, title, pgn, blunders_count, mistakes_count, inaccuracies_count, analysis_summary)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [
          req.user.userId,
          title,
          pgn,
          blunders,
          mistakes,
          inaccuracies,
          JSON.stringify(summary),
        ]
      );
      savedGame = dbRes.rows[0];
    }

    res.json({
      summary,
      moveAnalysis,
      evaluationGraph,
      savedGame,
    });
  } catch (err) {
    const engineUnavailable = err.code?.startsWith("STOCKFISH_") || /Stockfish/.test(err.message);
    res.status(engineUnavailable ? 503 : 500).json({
      error: engineUnavailable ? "Stockfish analysis is temporarily unavailable" : "Unable to analyze game",
      code: err.code || (engineUnavailable ? "ENGINE_UNAVAILABLE" : "ANALYSIS_FAILED"),
      message: err.message,
    });
  }
});

router.get("/games", authenticateToken, async (req, res) => {
  try {
    const result = await query(
      "SELECT id, title, result, opening_name, blunders_count, mistakes_count, inaccuracies_count, created_at FROM games WHERE user_id = $1 ORDER BY created_at DESC",
      [req.user.userId]
    );
    res.json({ games: result.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
