import { Worker } from "node:worker_threads";
import { Chess } from "chess.js";
import { z } from "zod";
import { fenSchema } from "../validation/chessInputs.js";

const ENGINE_SOURCE = "Stockfish 19 Lite WASM (UCI)";
const MAX_DEPTH = 20;
const MAX_MULTIPV = 3;
const MAX_THINK_TIME_MS = 10_000;
const MAX_PENDING_REQUESTS = 5;
const READY_TIMEOUT_MS = 10_000;
const SEARCH_TIMEOUT_MS = 20_000;
const STOP_GRACE_MS = 1_500;

const VariationSchema = z.object({
  multipv: z.number().int().positive(),
  evaluationCp: z.number().nullable(),
  mateIn: z.number().nullable(),
  bestMove: z.string().nullable(),
  bestMoveUci: z.string().nullable(),
  principalVariation: z.array(z.string()),
});

export const EvalOutputSchema = z.object({
  source: z.literal(ENGINE_SOURCE),
  fen: fenSchema,
  turn: z.enum(["w", "b"]),
  depth: z.number().int().nonnegative(),
  evaluationPerspective: z.literal("white"),
  evaluationCp: z.number().nullable(),
  mateIn: z.number().nullable(),
  bestMove: z.string().nullable(),
  bestMoveUci: z.string().nullable(),
  principalVariation: z.array(z.string()),
  variations: z.array(VariationSchema),
});

export const StockfishInputSchema = z.object({
  fen: fenSchema,
  depth: z.number().int().min(1).max(MAX_DEPTH).default(12),
  multiPv: z.number().int().min(1).max(MAX_MULTIPV).default(3),
  thinkTimeMs: z.number().int().min(500).max(MAX_THINK_TIME_MS).default(3_000),
});

let worker = null;
let readyPromise = null;
let resolveReady = null;
let rejectReady = null;
let readyTimer = null;
let activeSearch = null;
let queuedJobs = [];
let processingQueue = false;
let shuttingDown = false;
let outstandingRequests = 0;

function sendCommand(command) {
  if (!worker) throw new Error("Stockfish worker is not running");
  worker.postMessage({ command });
}

function resetWorker(expectedWorker = worker) {
  if (expectedWorker && worker !== expectedWorker) return;
  const oldWorker = worker;
  worker = null;
  readyPromise = null;
  if (readyTimer) clearTimeout(readyTimer);
  readyTimer = null;
  resolveReady = null;
  rejectReady = null;
  return oldWorker ? oldWorker.terminate().catch(() => {}) : Promise.resolve();
}

function failWorker(error, expectedWorker) {
  if (expectedWorker && worker !== expectedWorker) return;
  if (rejectReady) rejectReady(error);
  if (activeSearch) {
    const search = activeSearch;
    activeSearch = null;
    clearTimeout(search.timeout);
    clearTimeout(search.stopTimeout);
    search.reject(error);
  }
  resetWorker(expectedWorker);
}

function parseUciInfo(line) {
  const tokens = line.trim().split(/\s+/);
  const depthAt = tokens.indexOf("depth");
  const scoreAt = tokens.indexOf("score");
  const pvAt = tokens.indexOf("pv");
  if (depthAt < 0 || scoreAt < 0 || pvAt < 0) return null;

  const depth = Number(tokens[depthAt + 1]);
  const multipvAt = tokens.indexOf("multipv");
  const multipv = multipvAt >= 0 ? Number(tokens[multipvAt + 1]) : 1;
  const scoreType = tokens[scoreAt + 1];
  const scoreValue = Number(tokens[scoreAt + 2]);
  if (!Number.isFinite(depth) || !Number.isFinite(multipv) || !Number.isFinite(scoreValue)) return null;
  if (scoreType !== "cp" && scoreType !== "mate") return null;

  return {
    depth,
    multipv,
    scoreType,
    scoreValue,
    moves: tokens.slice(pvAt + 1),
  };
}

function toWhitePerspective(info, turn) {
  const sign = turn === "w" ? 1 : -1;
  return {
    evaluationCp: info?.scoreType === "cp" ? info.scoreValue * sign : null,
    mateIn: info?.scoreType === "mate" ? info.scoreValue * sign : null,
  };
}

function variationToSan(fen, uciMoves) {
  const chess = new Chess(fen);
  const sanMoves = [];
  for (const uci of uciMoves) {
    if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) break;
    const move = chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      ...(uci[4] ? { promotion: uci[4] } : {}),
    });
    if (!move) throw new Error(`Stockfish returned an illegal principal-variation move: ${uci}`);
    sanMoves.push(move.san);
  }
  return sanMoves;
}

function handleWorkerLine(line, sourceWorker) {
  if (worker !== sourceWorker) return;
  const text = String(line).trim();
  if (text === "uciok") {
    sendCommand("isready");
    return;
  }
  if (text === "readyok" && resolveReady) {
    clearTimeout(readyTimer);
    readyTimer = null;
    const resolve = resolveReady;
    resolveReady = null;
    rejectReady = null;
    resolve(sourceWorker);
    return;
  }

  const search = activeSearch;
  if (!search) return;
  if (text.startsWith("info ")) {
    const info = parseUciInfo(text);
    if (!info || info.multipv > search.multiPv) return;
    const existing = search.lines.get(info.multipv);
    if (!existing || info.depth >= existing.depth) search.lines.set(info.multipv, info);
    return;
  }
  if (text.startsWith("bestmove ")) {
    activeSearch = null;
    clearTimeout(search.timeout);
    clearTimeout(search.stopTimeout);
    if (search.timedOut) {
      search.reject(new Error(`Stockfish exceeded the ${SEARCH_TIMEOUT_MS} ms analysis limit`));
      return;
    }
    const bestMoveUci = text.split(/\s+/)[1];
    search.resolve(buildResult(search, bestMoveUci));
  }
}

function buildResult(search, bestMoveUci) {
  const legalBestMove = bestMoveUci && bestMoveUci !== "(none)" && bestMoveUci !== "0000";
  let bestMove = null;
  if (legalBestMove) {
    bestMove = variationToSan(search.fen, [bestMoveUci])[0] || null;
    if (!bestMove) throw new Error(`Stockfish returned an invalid best move: ${bestMoveUci}`);
  }

  const variations = [...search.lines.values()]
    .sort((a, b) => a.multipv - b.multipv)
    .map((info) => {
      const bestMoveUciForLine = info.moves[0] || null;
      const moveIsUsable = bestMoveUciForLine && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(bestMoveUciForLine);
      return {
        multipv: info.multipv,
        ...toWhitePerspective(info, search.turn),
        bestMove: moveIsUsable ? variationToSan(search.fen, [bestMoveUciForLine])[0] || null : null,
        bestMoveUci: moveIsUsable ? bestMoveUciForLine : null,
        principalVariation: variationToSan(search.fen, info.moves),
      };
    });

  const primary = search.lines.get(1);
  const principalVariation = primary ? variationToSan(search.fen, primary.moves) : [];
  return EvalOutputSchema.parse({
    source: ENGINE_SOURCE,
    fen: search.fen,
    turn: search.turn,
    depth: primary?.depth || 0,
    evaluationPerspective: "white",
    ...toWhitePerspective(primary, search.turn),
    bestMove,
    bestMoveUci: legalBestMove ? bestMoveUci : null,
    principalVariation,
    variations,
  });
}

function ensureWorker() {
  if (readyPromise) return readyPromise;
  if (shuttingDown) return Promise.reject(new Error("Stockfish is shutting down"));

  const sourceWorker = new Worker(new URL("./stockfishWorker.js", import.meta.url), {
    type: "module",
    execArgv: [],
  });
  worker = sourceWorker;
  readyPromise = new Promise((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
    readyTimer = setTimeout(() => {
      failWorker(new Error("Stockfish did not become ready in time"), sourceWorker);
    }, READY_TIMEOUT_MS);

    sourceWorker.on("message", (message) => {
      if (message?.type === "line") handleWorkerLine(message.line, sourceWorker);
    });
    sourceWorker.once("error", (error) => failWorker(error, sourceWorker));
    sourceWorker.once("exit", (code) => {
      if (worker === sourceWorker) {
        failWorker(new Error(`Stockfish worker exited unexpectedly with code ${code}`), sourceWorker);
      }
    });
    sourceWorker.postMessage({ command: "uci" });
  });
  return readyPromise;
}

function runSearch({ fen, depth, multiPv, thinkTimeMs }) {
  const turn = new Chess(fen).turn();
  return new Promise((resolve, reject) => {
    activeSearch = {
      fen,
      turn,
      depth,
      multiPv,
      lines: new Map(),
      resolve,
      reject,
      timedOut: false,
      timeout: null,
      stopTimeout: null,
    };
    const search = activeSearch;
    search.timeout = setTimeout(() => {
      if (activeSearch !== search) return;
      search.timedOut = true;
      try {
        sendCommand("stop");
      } catch {
        failWorker(new Error("Stockfish worker stopped during analysis"));
        return;
      }
      search.stopTimeout = setTimeout(() => {
        if (activeSearch !== search) return;
        activeSearch = null;
        search.reject(new Error(`Stockfish exceeded the ${SEARCH_TIMEOUT_MS} ms analysis limit`));
        void resetWorker();
      }, STOP_GRACE_MS);
    }, SEARCH_TIMEOUT_MS);

    try {
      sendCommand(`setoption name MultiPV value ${multiPv}`);
      sendCommand(`position fen ${fen}`);
      sendCommand(`go depth ${depth} movetime ${thinkTimeMs}`);
    } catch (error) {
      activeSearch = null;
      clearTimeout(search.timeout);
      reject(error);
    }
  });
}

async function processQueue() {
  if (processingQueue) return;
  processingQueue = true;
  try {
    while (queuedJobs.length > 0) {
      const job = queuedJobs.shift();
      try {
        await ensureWorker();
        job.resolve(await runSearch(job.input));
      } catch (error) {
        job.reject(error);
      }
    }
  } finally {
    processingQueue = false;
  }
}

export function runStockfishEvaluation(input) {
  const parsed = StockfishInputSchema.parse(input);
  if (shuttingDown) return Promise.reject(new Error("Stockfish is shutting down"));
  if (outstandingRequests >= MAX_PENDING_REQUESTS) {
    const error = new Error("Stockfish is busy. Please retry in a moment.");
    error.code = "STOCKFISH_BUSY";
    return Promise.reject(error);
  }

  return new Promise((resolve, reject) => {
    outstandingRequests += 1;
    let settled = false;
    const settle = (callback, value) => {
      if (settled) return;
      settled = true;
      outstandingRequests = Math.max(0, outstandingRequests - 1);
      callback(value);
    };
    queuedJobs.push({
      input: parsed,
      resolve: (value) => settle(resolve, value),
      reject: (error) => settle(reject, error),
    });
    void processQueue();
  });
}

export async function shutdownStockfishEngine() {
  shuttingDown = true;
  const shutdownError = new Error("Stockfish worker shut down");
  for (const job of queuedJobs.splice(0)) job.reject(shutdownError);
  if (activeSearch) {
    const search = activeSearch;
    activeSearch = null;
    clearTimeout(search.timeout);
    clearTimeout(search.stopTimeout);
    search.reject(shutdownError);
  }
  await resetWorker();
}
