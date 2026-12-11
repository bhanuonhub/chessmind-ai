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
  playerColor: z.enum(["auto", "w", "b", "unknown"]).default("auto"),
  saveToDb: z.boolean().default(true),
  maxPlies: z.number().int().min(1).max(160).default(120),
});

const saveGameSchema = z.object({
  title: z.string().min(1).max(100),
  pgn: pgnSchema,
  playerColor: z.enum(["w", "b"]),
});

async function getGameMetadata(pgn, playerColorChoice, username) {
  const game = new Chess();
  game.loadPgn(pgn);
  const headers = game.header();
  const history = game.history({ verbose: true });
  const playerColor = playerColorChoice === "w" || playerColorChoice === "b"
    ? playerColorChoice
    : playerColorChoice === "unknown"
      ? null
      : String(headers.White || "").toLowerCase() === String(username || "").toLowerCase()
        ? "w"
        : String(headers.Black || "").toLowerCase() === String(username || "").toLowerCase() ? "b" : null;
  let result = headers.Result || "*";
  if (result === "*" && game.isCheckmate()) result = game.turn() === "w" ? "0-1" : "1-0";
  if (result === "*" && game.isDraw()) result = "1/2-1/2";
  const playerResult = result === "*" ? "unfinished" : result === "1/2-1/2" ? "draw" : playerColor ? (result === (playerColor === "w" ? "1-0" : "0-1") ? "win" : "loss") : null;

  let openingName = "Unknown";
  try {
    const openingPosition = headers.FEN ? new Chess(headers.FEN) : new Chess();
    history.slice(0, Math.min(8, history.length)).forEach((move) => openingPosition.move({ from: move.from, to: move.to, ...(move.promotion ? { promotion: move.promotion } : {}) }));
    const opening = await runOpeningExplorer({ fen: openingPosition.fen() });
    if (opening.openingName && opening.openingName !== "Out of Masters Opening Book" && opening.openingName !== "Unnamed Opening") openingName = opening.openingName;
  } catch (err) {
    console.warn("Opening lookup skipped while saving a game:", err.message);
  }
  return { result, playerColor, playerResult, openingName };
}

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

  const { title, pgn, playerColor, saveToDb, maxPlies } = parsed.data;
  try {
    const { summary, moveAnalysis, evaluationGraph } = await analyzeGamePgn({ pgn, maxPlies });
    const { blunders, mistakes, inaccuracies } = summary;
    const gameMetadata = await getGameMetadata(pgn, playerColor, req.user.username);
    Object.assign(summary, gameMetadata);

    let savedGame = null;
    if (saveToDb) {
      const dbRes = await query(
        `INSERT INTO games (user_id, title, pgn, result, opening_name, blunders_count, mistakes_count, inaccuracies_count, analysis_summary)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id, title, result, opening_name, created_at`,
        [
          req.user.userId,
          title,
          pgn,
          gameMetadata.result,
          gameMetadata.openingName,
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

router.post("/games", authenticateToken, async (req, res) => {
  const parsed = saveGameSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json(validationErrorResponse(parsed.error));
  try {
    const metadata = await getGameMetadata(parsed.data.pgn, parsed.data.playerColor, req.user.username);
    const analysisSummary = { source: "play-vs-stockfish", playerColor: metadata.playerColor, playerResult: metadata.playerResult };
    const result = await query(
      `INSERT INTO games (user_id, title, pgn, result, opening_name, analysis_summary)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, title, result, opening_name, created_at`,
      [req.user.userId, parsed.data.title, parsed.data.pgn, metadata.result, metadata.openingName, JSON.stringify(analysisSummary)]
    );
    return res.status(201).json({ game: { ...result.rows[0], analysis_summary: analysisSummary } });
  } catch (err) {
    return res.status(500).json({ error: "Could not save the completed game", message: err.message });
  }
});

router.get("/games", authenticateToken, async (req, res) => {
  try {
    const result = await query(
      "SELECT id, title, pgn, result, opening_name, blunders_count, mistakes_count, inaccuracies_count, analysis_summary, created_at FROM games WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100",
      [req.user.userId]
    );
    res.json({ games: result.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/games/:gameId", authenticateToken, async (req, res) => {
  const parsedId = z.string().uuid().safeParse(req.params.gameId);
  if (!parsedId.success) return res.status(400).json({ error: "Invalid game ID" });
  try {
    const result = await query(
      "SELECT id, title, pgn, result, opening_name, blunders_count, mistakes_count, inaccuracies_count, analysis_summary, created_at FROM games WHERE id = $1 AND user_id = $2",
      [parsedId.data, req.user.userId]
    );
    if (!result.rows[0]) return res.status(404).json({ error: "Game not found" });
    return res.json({ game: result.rows[0] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

export default router;
