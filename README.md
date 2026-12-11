# ChessMind AI (Theme 2: Tool-Using & API Agents)

## Architecture Overview
User Goal -> React UI -> Express API (JWT) -> LangGraph StateGraph:
  1. Planner Node: Generates a step-by-step execution plan
  2. Agent Node (Gemini Function Calling): Dynamically selects tools
  3. Tool Node (Zod Input/Output Validation + Timing + Error/Rate-Limit Handling):
     - `evaluate_position_stockfish` (Lichess Cloud Stockfish + local minimax fallback)
     - `query_lichess_opening_explorer` (Lichess Masters Explorer API)
     - `fetch_lichess_player_games` (Lichess User Games API)
     - `get_player_performance_db` (Supabase PostgreSQL)
     - `delete_saved_game` (Risky action -> pauses for explicit user approval)
  4. Trace Logger: Stores plan & tool calls in `agent_logs` and streams trace to UI.

## Local Setup
1. Create a Supabase project and run `supabase_schema.sql` in SQL Editor.
2. Backend:
   cd backend
   cp .env.example .env   # Fill DATABASE_URL, JWT_SECRET, GOOGLE_API_KEY
   npm install
   npm run dev
3. Frontend:
   cd frontend
   cp .env.example .env   # VITE_API_URL=http://localhost:5000/api
   npm install
   npm run dev

## Deployment
- Backend: Deploy `backend/` on Render or Railway (set env vars `DATABASE_URL`, `JWT_SECRET`, `GOOGLE_API_KEY`, `FRONTEND_URL`).
- Frontend: Deploy `frontend/` on Vercel or Netlify (set `VITE_API_URL` to your deployed backend `/api` URL).

## Stockfish engine and license
- Position and PGN analysis run the actual Stockfish 19.0.2 Lite single-threaded WASM engine in a Node.js worker. Scores are reported from White's perspective; mate results remain mate scores rather than being converted to invented centipawns.
- The engine package is licensed under GPL-3.0. The full license is in `licenses/stockfish-GPL-3.0.txt`. Review the GPL-3.0 terms and keep the license and attribution with redistributed copies of the project.
- The UCI worker has one active search at a time, a bounded request queue, startup and search timeouts, and graceful shutdown cleanup.

## Position analysis API
- `POST /api/chess/analyze-position` accepts `{ "fen": "...", "depth": 12, "multiPv": 3 }` and returns Stockfish's best move, evaluation, and up to three principal variations.
- `POST /api/chess/analyze-pgn` replays legal PGN moves and evaluates each resulting position with Stockfish. Long games are capped at 120 plies by default; the response states when analysis was truncated.
