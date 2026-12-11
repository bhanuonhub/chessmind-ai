import express from "express";
import { z } from "zod";
import { Chess } from "chess.js";
import { authenticateToken } from "../middleware/auth.js";
import { query } from "../config/db.js";
import { findBestMoveMinimax, runStockfishEvaluation } from "../tools/chessTools.js";

const router = express.Router();

const moveSchema = z.object({
  fen: z.string().min(10),
  difficulty: z.enum(["easy", "medium", "hard"]).default("medium"),
});

const analyzePgnSchema = z.object({
  title: z.string().min(1).max(100).default("Uploaded PGN Game"),
  pgn: z.string().min(5),
  saveToDb: z.boolean().default(true),
});

router.post("/ai-move", authenticateToken, async (req, res) => {
  const parsed = moveSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const { fen, difficulty } = parsed.data;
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

    if (difficulty === "hard") {
      const sf = await runStockfishEvaluation({ fen });
      const bestMoveUci = sf.bestMove;
      const evalCp = sf.evaluationCp ?? 0;
      if (bestMoveUci && bestMoveUci.length >= 4) {
        const applied = chess.move({
          from: bestMoveUci.slice(0, 2),
          to: bestMoveUci.slice(2, 4),
          promotion: bestMoveUci[4] || "q",
        });
        if (applied) {
          return res.json({
            move: applied.san,
            from: applied.from,
            to: applied.to,
            fen: chess.fen(),
            evalCp,
            source: sf.source,
          });
        }
      }
    }

    const depth = difficulty === "hard" ? 3 : 2;
    const local = findBestMoveMinimax(fen, depth);
    const applied = chess.move(local.bestMove);
    res.json({
      move: applied.san,
      from: applied.from,
      to: applied.to,
      fen: chess.fen(),
      evalCp: local.evalCp,
      source: "ChessMind Minimax Engine",
    });
  } catch (err) {
    res.status(400).json({ error: "Invalid FEN or move error", message: err.message });
  }
});

router.post("/analyze-pgn", authenticateToken, async (req, res) => {
  const parsed = analyzePgnSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const { title, pgn, saveToDb } = parsed.data;
  try {
    const chess = new Chess();
    chess.loadPgn(pgn);
    const history = chess.history({ verbose: true });
    if (history.length === 0) {
      return res.status(400).json({ error: "No valid moves found in PGN" });
    }

    const replay = new Chess();
    let prevEval = 0;
    let blunders = 0;
    let mistakes = 0;
    let inaccuracies = 0;
    const moveAnalysis = [];

    const limit = Math.min(history.length, 40);
    for (let i = 0; i < limit; i++) {
      const m = history[i];
      const beforeBest = findBestMoveMinimax(replay.fen(), 1);
      replay.move(m.san);
      const afterEval = findBestMoveMinimax(replay.fen(), 1).evalCp;

      const evalDiff = m.color === "w" ? prevEval - afterEval : afterEval - prevEval;
      let classification = "Good";
      if (evalDiff >= 250) {
        classification = "Blunder";
        blunders++;
      } else if (evalDiff >= 120) {
        classification = "Mistake";
        mistakes++;
      } else if (evalDiff >= 60) {
        classification = "Inaccuracy";
        inaccuracies++;
      }

      moveAnalysis.push({
        ply: i + 1,
        move: m.san,
        color: m.color,
        fen: replay.fen(),
        evalCp: afterEval,
        bestAlternative: beforeBest.bestMove,
        classification,
      });

      prevEval = afterEval;
    }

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
          JSON.stringify({ totalPlies: history.length, analyzedPlies: limit }),
        ]
      );
      savedGame = dbRes.rows[0];
    }

    res.json({
      summary: { totalMoves: history.length, blunders, mistakes, inaccuracies },
      moveAnalysis,
      savedGame,
    });
  } catch (err) {
    res.status(400).json({ error: "Failed to parse PGN", message: err.message });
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
