import { useState } from "react";
import { Chess } from "chess.js";
import { Chessboard } from "react-chessboard";
import api from "../api/client";
import AgentTracePanel from "../components/AgentTracePanel";

export default function PlayPage() {
  const [game, setGame] = useState(new Chess());
  const [difficulty, setDifficulty] = useState("medium");
  const [status, setStatus] = useState("Your move (White)");
  const [agentResult, setAgentResult] = useState(null);
  const [agentLoading, setAgentLoading] = useState(false);

  const onDrop = async (sourceSquare, targetSquare) => {
    const nextGame = new Chess(game.fen());
    const move = nextGame.move({ from: sourceSquare, to: targetSquare, promotion: "q" });
    if (!move) return false;

    setGame(nextGame);
    if (nextGame.isGameOver()) {
      setStatus("Game Over!");
      return true;
    }

    setStatus("AI is thinking...");
    try {
      const { data } = await api.post("/chess/ai-move", {
        fen: nextGame.fen(),
        difficulty,
      });
      if (data.fen) {
        const aiGame = new Chess(data.fen);
        setGame(aiGame);
        setStatus(
          aiGame.isGameOver()
            ? "Game Over!"
            : `AI played ${data.move} (${data.source}). Your turn.`
        );
      }
    } catch {
      setStatus("Error getting AI move");
    }
    return true;
  };

  const askAgentAboutPosition = async () => {
    setAgentLoading(true);
    try {
      const { data } = await api.post("/agent/ask", {
        goal: "Evaluate my current chess board position with Stockfish, check if it matches any known opening in the Lichess Opening Explorer, and explain the best plan for White.",
        context: { fen: game.fen() },
      });
      setAgentResult(data);
    } finally {
      setAgentLoading(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto p-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <h2 className="text-xl font-bold">Play Against ChessMind AI</h2>
          <select
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value)}
            className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-sm"
          >
            <option value="easy">Easy</option>
            <option value="medium">Medium</option>
            <option value="hard">Hard (Stockfish)</option>
          </select>
        </div>

        <div className="max-w-[460px]">
          <Chessboard position={game.fen()} onPieceDrop={onDrop} />
        </div>

        <div className="text-sm text-slate-300">{status}</div>

        <div className="flex gap-3">
          <button
            onClick={() => {
              setGame(new Chess());
              setStatus("New game started. Your move (White).");
              setAgentResult(null);
            }}
            className="bg-slate-800 hover:bg-slate-700 px-3 py-1.5 rounded text-sm"
          >
            Reset Board
          </button>
          <button
            onClick={askAgentAboutPosition}
            className="bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 rounded text-sm font-medium"
          >
            Ask AI Coach About This Position
          </button>
        </div>
      </div>

      <div>
        <AgentTracePanel result={agentResult} loading={agentLoading} />
      </div>
    </div>
  );
}
