import express from "express";
import { z } from "zod";
import { authenticateToken } from "../middleware/auth.js";
import { runChessAgent } from "../agent/chessAgent.js";
import { query } from "../config/db.js";

const router = express.Router();

const agentAskSchema = z.object({
  goal: z.string().min(3).max(1000),
  context: z.record(z.any()).optional(),
});

const approveSchema = z.object({
  toolName: z.string(),
  inputs: z.record(z.any()),
});

router.post("/ask", authenticateToken, async (req, res) => {
  const parsed = agentAskSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  try {
    const result = await runChessAgent({
      userId: req.user.userId,
      goal: parsed.data.goal,
      context: parsed.data.context || {},
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: "Agent execution failed", message: err.message });
  }
});

router.post("/approve", authenticateToken, async (req, res) => {
  const parsed = approveSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  try {
    const result = await runChessAgent({
      userId: req.user.userId,
      goal: `Execute approved tool ${parsed.data.toolName}`,
      approvedAction: parsed.data,
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: "Approval execution failed", message: err.message });
  }
});

router.get("/logs", authenticateToken, async (req, res) => {
  try {
    const resDb = await query(
      "SELECT id, goal, plan, tool_calls, final_response, status, created_at FROM agent_logs WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10",
      [req.user.userId]
    );
    res.json({ logs: resDb.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
