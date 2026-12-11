import { z } from "zod";
import { DynamicStructuredTool } from "@langchain/core/tools";
import { query } from "../config/db.js";
import { fenSchema } from "../validation/chessInputs.js";
import {
  EvalOutputSchema,
  StockfishInputSchema,
  runStockfishEvaluation,
} from "../services/stockfishEngine.js";

export { EvalOutputSchema, runStockfishEvaluation };
export const EvalInputSchema = StockfishInputSchema;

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

export const OpeningInputSchema = z.object({
  fen: fenSchema.describe("FEN string of the opening position"),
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
