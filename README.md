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
