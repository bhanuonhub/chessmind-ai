import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import authRoutes from "./routes/auth.js";
import chessRoutes from "./routes/chess.js";
import agentRoutes from "./routes/agent.js";
import { pool } from "./config/db.js";
import { shutdownStockfishEngine } from "./services/stockfishEngine.js";

dotenv.config();

const app = express();
app.use(cors({ origin: process.env.FRONTEND_URL || "*" }));
app.use(express.json({ limit: "2mb" }));

app.get("/api/health", (_, res) => res.json({ status: "ok", service: "ChessMind AI" }));

app.use("/api/auth", authRoutes);
app.use("/api/chess", chessRoutes);
app.use("/api/agent", agentRoutes);

const PORT = process.env.PORT || 5000;
const server = app.listen(PORT, () => {
  console.log(`ChessMind AI Backend running on port ${PORT}`);
});

let isShuttingDown = false;
async function shutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`${signal} received; closing ChessMind services`);
  const forceExit = setTimeout(() => process.exit(1), 10_000);
  forceExit.unref();
  server.close(async () => {
    await shutdownStockfishEngine();
    await pool.end();
    clearTimeout(forceExit);
    process.exit(0);
  });
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
