import { z } from "zod";
import { Chess } from "chess.js";
import { DynamicStructuredTool } from "@langchain/core/tools";
import { query } from "../config/db.js";

async function fetchWithRetry(url, options = {}, retries = 1) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    if (res.status === 429 && retries > 0) {
      await new Promise((r) => setTimeout(r, 1200));
      return fetchWithRetry(url, options, retries - 1);
    }
    return res;
  } finally {
    clearTimeout(timeout);
  }
}

const PIECE_VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };

function staticEvaluateBoard(chess) {
  if (chess.isCheckmate()) {
    return chess.turn() === "w" ? -10000 : 10000;
  }
  if (chess.isDraw()) return 0;

  let score = 0;
  const board = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
      if (!piece) continue;
      let val = PIECE_VALUES[piece.type] || 0;
      if ((r === 3 || r === 4) && (c === 3 || c === 4)) val += 25;
      score += piece.color === "w" ? val : -val;
    }
  }
  return score;
}

export function findBestMoveMinimax(fen, depth = 2) {
  const chess = new Chess(fen);
  const moves = chess.moves({ verbose: true });
  if (moves.length === 0) return { bestMove: null, evalCp: staticEvaluateBoard(chess) };

  const isMaximizing = chess.turn() === "w";
  let bestMove = moves[0];
  let bestScore = isMaximizing ? -Infinity : Infinity;

  function alphabeta(node, d, alpha, beta, maximizing) {
    if (d === 0 || node.isGameOver()) return staticEvaluateBoard(node);
    const legal = node.moves();
    if (maximizing) {
      let maxEval = -Infinity;
      for (const m of legal) {
        node.move(m);
        const ev = alphabeta(node, d - 1, alpha, beta, false);
        node.undo();
        maxEval = Math.max(maxEval, ev);
        alpha = Math.max(alpha, ev);
        if (beta <= alpha) break;
      }
      return maxEval;
    } else {
      let minEval = Infinity;
      for (const m of legal) {
        node.move(m);
        const ev = alphabeta(node, d - 1, alpha, beta, true);
        node.undo();
        minEval = Math.min(minEval, ev);
        beta = Math.min(beta, ev);
        if (beta <= alpha) break;
      }
      return minEval;
    }
  }

  for (const m of moves) {
    chess.move(m);
    const score = alphabeta(chess, depth - 1, -Infinity, Infinity, !isMaximizing);
    chess.undo();
    if (isMaximizing ? score > bestScore : score < bestScore) {
      bestScore = score;
      bestMove = m;
    }
  }

  return {
    bestMove: bestMove.san,
    bestMoveUci: `${bestMove.from}${bestMove.to}${bestMove.promotion || ""}`,
    evalCp: bestScore,
  };
}

export const EvalInputSchema = z.object({
  fen: z.string().min(10).describe("Valid FEN string of the chess position"),
});

export const EvalOutputSchema = z.object({
  source: z.string(),
  fen: z.string(),
  evaluationCp: z.number().nullable(),
  mateIn: z.number().nullable(),
  bestMove: z.string(),
  principalVariation: z.array(z.string()),
  turn: z.enum(["w", "b"]),
});

export async function runStockfishEvaluation({ fen }) {
  const chess = new Chess(fen);
  const url = `https://lichess.org/api/cloud-eval?fen=${encodeURIComponent(fen)}&multiPv=1`;

  try {
    const res = await fetchWithRetry(url);
    if (res.ok) {
      const data = await res.json();
      const pv = data.pvs?.[0];
      if (pv) {
        const movesArr = pv.moves ? pv.moves.split(" ") : [];
        return EvalOutputSchema.parse({
          source: "Stockfish Cloud Engine (Lichess)",
          fen,
          evaluationCp: pv.cp ?? null,
          mateIn: pv.mate ?? null,
          bestMove: movesArr[0] || "N/A",
          principalVariation: movesArr.slice(0, 5),
          turn: chess.turn(),
        });
      }
    }
  } catch {
    // Fallback below
  }

  const local = findBestMoveMinimax(fen, 2);
  return EvalOutputSchema.parse({
    source: "Local ChessMind Alpha-Beta Fallback Engine",
    fen,
    evaluationCp: local.evalCp,
    mateIn: null,
    bestMove: local.bestMove || "Game Over",
    principalVariation: local.bestMove ? [local.bestMove] : [],
    turn: chess.turn(),
  });
}

export const OpeningInputSchema = z.object({
  fen: z.string().min(10).describe("FEN string of the opening position"),
});

export const OpeningOutputSchema = z.object({
  openingName: z.string(),
  eco: z.string(),
  totalGames: z.number(),
  whiteWinRatePct: z.number(),
  drawRatePct: z.number(),
  blackWinRatePct: z.number(),
  topContinuations: z.array(
    z.object({
      san: z.string(),
      games: z.number(),
      whiteWins: z.number(),
      draws: z.number(),
      blackWins: z.number(),
    })
  ),
});

export async function runOpeningExplorer({ fen }) {
  const url = `https://explorer.lichess.ovh/masters?fen=${encodeURIComponent(fen)}&topGames=0`;
  const res = await fetchWithRetry(url);
  if (!res.ok) {
    throw new Error(`Lichess Opening Explorer returned HTTP ${res.status}`);
  }
  const data = await res.json();
  const total = (data.white || 0) + (data.draws || 0) + (data.black || 0);

  if (total === 0) {
    return OpeningOutputSchema.parse({
      openingName: data.opening?.name || "Out of Masters Opening Book",
      eco: data.opening?.eco || "N/A",
      totalGames: 0,
      whiteWinRatePct: 0,
      drawRatePct: 0,
      blackWinRatePct: 0,
      topContinuations: [],
    });
  }

  return OpeningOutputSchema.parse({
    openingName: data.opening?.name || "Unnamed Opening",
    eco: data.opening?.eco || "N/A",
    totalGames: total,
    whiteWinRatePct: Number(((data.white / total) * 100).toFixed(1)),
    drawRatePct: Number(((data.draws / total) * 100).toFixed(1)),
    blackWinRatePct: Number(((data.black / total) * 100).toFixed(1)),
    topContinuations: (data.moves || []).slice(0, 5).map((m) => ({
      san: m.san,
      games: (m.white || 0) + (m.draws || 0) + (m.black || 0),
      whiteWins: m.white || 0,
      draws: m.draws || 0,
      blackWins: m.black || 0,
    })),
  });
}

export const LichessGamesInputSchema = z.object({
  username: z.string().min(2).describe("Lichess username to fetch recent games for"),
  maxGames: z.number().int().min(1).max(10).default(5),
});

export const LichessGamesOutputSchema = z.object({
  username: z.string(),
  gamesFound: z.number(),
  games: z.array(
    z.object({
      id: z.string(),
      speed: z.string(),
      white: z.string(),
      black: z.string(),
      winner: z.string(),
      opening: z.string(),
      movesPreview: z.string(),
    })
  ),
});

export async function runFetchLichessGames({ username, maxGames = 5 }) {
  const url = `https://lichess.org/api/games/user/${encodeURIComponent(
    username
  )}?max=${maxGames}&opening=true&pgnInJson=true`;

  const res = await fetchWithRetry(url, {
    headers: { Accept: "application/x-ndjson" },
  });

  if (res.status === 404) {
    return LichessGamesOutputSchema.parse({ username, gamesFound: 0, games: [] });
  }
  if (!res.ok) {
    throw new Error(`Lichess Games API returned HTTP ${res.status}`);
  }

  const text = await res.text();
  const lines = text.trim().split("\n").filter(Boolean);
  const parsedGames = lines.map((line) => {
    const g = JSON.parse(line);
    return {
      id: g.id,
      speed: g.speed || "unknown",
      white: g.players?.white?.user?.name || "Anonymous",
      black: g.players?.black?.user?.name || "Anonymous",
      winner: g.winner || "draw",
      opening: g.opening?.name || "Unknown Opening",
      movesPreview: (g.moves || "").split(" ").slice(0, 12).join(" "),
    };
  });

  return LichessGamesOutputSchema.parse({
    username,
    gamesFound: parsedGames.length,
    games: parsedGames,
  });
}

export const DbHistoryInputSchema = z.object({
  limit: z.number().int().min(1).max(20).default(5),
});

export const DbHistoryOutputSchema = z.object({
  totalGamesStored: z.number(),
  totalBlunders: z.number(),
  totalMistakes: z.number(),
  recentGames: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      openingName: z.string(),
      result: z.string(),
      blunders: z.number(),
      mistakes: z.number(),
    })
  ),
});

export async function runGetPlayerPerformance(userId, { limit = 5 }) {
  const res = await query(
    `SELECT id, title, opening_name, result, blunders_count, mistakes_count
     FROM games WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
    [userId, limit]
  );

  const statsRes = await query(
    `SELECT COUNT(*)::int AS total,
            COALESCE(SUM(blunders_count),0)::int AS blunders,
            COALESCE(SUM(mistakes_count),0)::int AS mistakes
     FROM games WHERE user_id = $1`,
    [userId]
  );

  const stats = statsRes.rows[0] || { total: 0, blunders: 0, mistakes: 0 };

  return DbHistoryOutputSchema.parse({
    totalGamesStored: stats.total,
    totalBlunders: stats.blunders,
    totalMistakes: stats.mistakes,
    recentGames: res.rows.map((r) => ({
      id: r.id,
      title: r.title,
      openingName: r.opening_name,
      result: r.result,
      blunders: r.blunders_count,
      mistakes: r.mistakes_count,
    })),
  });
}

export const DeleteGameInputSchema = z.object({
  gameId: z.string().uuid().describe("UUID of the saved game to permanently delete"),
});

export const DeleteGameOutputSchema = z.object({
  deleted: z.boolean(),
  gameId: z.string(),
  message: z.string(),
});

export async function runDeleteSavedGame(userId, { gameId }) {
  const res = await query(
    "DELETE FROM games WHERE id = $1 AND user_id = $2 RETURNING id",
    [gameId, userId]
  );
  return DeleteGameOutputSchema.parse({
    deleted: res.rowCount > 0,
    gameId,
    message: res.rowCount > 0 ? "Game permanently deleted." : "Game not found or unauthorized.",
  });
}

export function createChessTools(userId) {
  const definitions = [
    {
      name: "evaluate_position_stockfish",
      description:
        "Evaluates a chess position (FEN) using Stockfish engine and returns centipawn score, mate-in, best move, and principal variation.",
      schema: EvalInputSchema,
      risky: false,
      execute: (args) => runStockfishEvaluation(args),
    },
    {
      name: "query_lichess_opening_explorer",
      description:
        "Looks up a chess position (FEN) in the Lichess Masters Opening Explorer to get opening name, ECO code, win/draw/loss rates, and top continuations.",
      schema: OpeningInputSchema,
      risky: false,
      execute: (args) => runOpeningExplorer(args),
    },
    {
      name: "fetch_lichess_player_games",
      description:
        "Retrieves recent public games for a given Lichess username including openings, speeds, results, and opening moves.",
      schema: LichessGamesInputSchema,
      risky: false,
      execute: (args) => runFetchLichessGames(args),
    },
    {
      name: "get_player_performance_db",
      description:
        "Queries the authenticated user's saved chess games, blunder counts, mistake counts, and openings from the ChessMind database.",
      schema: DbHistoryInputSchema,
      risky: false,
      execute: (args) => runGetPlayerPerformance(userId, args),
    },
    {
      name: "delete_saved_game",
      description:
        "RISKY IRREVERSIBLE ACTION: Permanently deletes a saved game by its UUID from the user's database history. Only call if the user explicitly asks to delete a game.",
      schema: DeleteGameInputSchema,
      risky: true,
      execute: (args) => runDeleteSavedGame(userId, args),
    },
  ];

  const lcTools = definitions.map(
    (def) =>
      new DynamicStructuredTool({
        name: def.name,
        description: def.description,
        schema: def.schema,
        func: async (input) => JSON.stringify(await def.execute(input)),
      })
  );

  const registry = Object.fromEntries(definitions.map((d) => [d.name, d]));
  return { lcTools, registry };
}
