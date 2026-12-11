import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import authRoutes from "./routes/auth.js";
import chessRoutes from "./routes/chess.js";
import agentRoutes from "./routes/agent.js";

dotenv.config();

const app = express();
app.use(cors({ origin: process.env.FRONTEND_URL || "*" }));
app.use(express.json({ limit: "2mb" }));

app.get("/api/health", (_, res) => res.json({ status: "ok", service: "ChessMind AI" }));

app.use("/api/auth", authRoutes);
app.use("/api/chess", chessRoutes);
app.use("/api/agent", agentRoutes);

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`ChessMind AI Backend running on port ${PORT}`);
});
