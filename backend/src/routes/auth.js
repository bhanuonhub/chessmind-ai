import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { query } from "../config/db.js";
import { authenticateToken } from "../middleware/auth.js";

const router = express.Router();

const registerSchema = z.object({
  email: z.string().email(),
  username: z.string().min(3).max(30),
  password: z.string().min(6),
  lichessUsername: z.string().optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

router.post("/register", async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
  }

  const { email, username, password, lichessUsername } = parsed.data;
  try {
    const existing = await query("SELECT id FROM users WHERE email = $1 OR username = $2", [
      email,
      username,
    ]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: "Email or username already registered" });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const result = await query(
      `INSERT INTO users (email, username, password_hash, lichess_username)
       VALUES ($1, $2, $3, $4)
       RETURNING id, email, username, lichess_username, rating`,
      [email, username, passwordHash, lichessUsername || null]
    );

    const user = result.rows[0];
    const token = jwt.sign(
      { userId: user.id, username: user.username, email: user.email },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );

    res.status(201).json({ token, user });
  } catch (err) {
  console.error("REGISTRATION ERROR:", err);

  res.status(500).json({
    error: "Registration failed",
    message: err.message,
  });
}
});

router.post("/login", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid credentials format" });
  }

  const { email, password } = parsed.data;
  try {
    const result = await query("SELECT * FROM users WHERE email = $1", [email]);
    const user = result.rows[0];
    if (!user) {
      return res.status(401).json({ error: "Invalid email or password" });
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      return res.status(401).json({ error: "Invalid email or password" });
    }

    const token = jwt.sign(
      { userId: user.id, username: user.username, email: user.email },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );

    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        lichess_username: user.lichess_username,
        rating: user.rating,
      },
    });
  } catch (err) {
    res.status(500).json({ error: "Login failed", message: err.message });
  }
});

router.get("/me", authenticateToken, async (req, res) => {
  try {
    const result = await query(
      "SELECT id, email, username, lichess_username, rating, created_at FROM users WHERE id = $1",
      [req.user.userId]
    );
    if (!result.rows[0]) return res.status(404).json({ error: "User not found" });
    res.json({ user: result.rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put("/rating", authenticateToken, async (req, res) => {
  const parsed = z.object({ rating: z.number().int().min(100).max(4000) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Rating must be a whole number from 100 to 4000" });
  try {
    const result = await query("UPDATE users SET rating = $1 WHERE id = $2 RETURNING id, rating", [parsed.data.rating, req.user.userId]);
    if (!result.rows[0]) return res.status(404).json({ error: "User not found" });
    return res.json({ user: result.rows[0] });
  } catch (err) { return res.status(500).json({ error: "Could not update rating", message: err.message }); }
});

export default router;
