import { useState } from "react";
import { Chess } from "chess.js";
import { Chessboard } from "react-chessboard";
import api from "../api/client";
import AgentTracePanel from "../components/AgentTracePanel";
import { getApiErrorMessage } from "../api/errors";

export default function PlayPage() {
  const [game, setGame] = useState(new Chess());
  const [fenText, setFenText] = useState(() => new Chess().fen());
  const [difficulty, setDifficulty] = useState("medium");
  const [positionAnalysis, setPositionAnalysis] = useState(null);
  const [positionLoading, setPositionLoading] = useState(false);
  const [status, setStatus] = useState("Your move (White)");
  const [agentResult, setAgentResult] = useState(null);
  const [agentLoading, setAgentLoading] = useState(false);
  const [error, setError] = useState("");

  const onDrop = async (sourceSquare, targetSquare) => {
    const nextGame = new Chess(game.fen());
    const move = nextGame.move({ from: sourceSquare, to: targetSquare, promotion: "q" });
    if (!move) return false;

    setGame(nextGame);
    setFenText(nextGame.fen());
    setPositionAnalysis(null);
    if (nextGame.isGameOver()) {
      setStatus("Game Over!");
      return true;
    }

    setStatus("AI is thinking...");
    setError("");
    try {
      const { data } = await api.post("/chess/ai-move", {
        fen: nextGame.fen(),
        difficulty,
      });
      if (data.fen) {
        const aiGame = new Chess(data.fen);
        setGame(aiGame);
        setFenText(aiGame.fen());
        setStatus(
          aiGame.isGameOver()
            ? "Game Over!"
            : `AI played ${data.move} (${data.source}). Your turn.`
        );
      }
    } catch (err) {
      setStatus("Could not get an AI move");
      setError(getApiErrorMessage(err, "The chess move request failed."));
    }
    return true;
  };

  const analyzeFen = async () => {
    setPositionLoading(true);
    setError("");
    try {
      let position;
      try {
        position = new Chess(fenText.trim());
      } catch {
        throw new Error("Enter a valid FEN position before analyzing.");
      }
      const fen = position.fen();
      setGame(position);
      setFenText(fen);
      setAgentResult(null);
      const { data } = await api.post("/chess/analyze-position", {
        fen,
        depth: 12,
        multiPv: 3,
      });
      setPositionAnalysis(data);
    } catch (err) {
      setPositionAnalysis(null);
      setError(getApiErrorMessage(err, err.message || "Position analysis failed."));
    } finally {
      setPositionLoading(false);
    }
  };

  const askAgentAboutPosition = async () => {
    setAgentLoading(true);
    setError("");
    try {
      const { data } = await api.post("/agent/ask", {
        goal: "Evaluate my current chess board position with Stockfish, check if it matches any known opening in the Lichess Opening Explorer, and explain the best plan for White.",
        context: { fen: game.fen() },
      });
      setAgentResult(data);
    } catch (err) {
      setError(getApiErrorMessage(err, "The coaching request failed."));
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
            <option value="medium">Medium (Stockfish)</option>
            <option value="hard">Hard (Stockfish)</option>
          </select>
        </div>

        <div className="max-w-[460px]">
          <Chessboard position={game.fen()} onPieceDrop={onDrop} />
        </div>

        <div className="text-sm text-slate-300">{status}</div>

        {error && <div role="alert" className="max-w-[460px] bg-red-950/70 border border-red-800 text-red-200 rounded p-3 text-sm">{error}</div>}
        <div className="flex gap-3">
          <button
            onClick={() => {
              setGame(new Chess());
              setFenText(new Chess().fen());
              setPositionAnalysis(null);
              setStatus("New game started. Your move (White).");
              setAgentResult(null);
              setError("");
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

        <section className="max-w-[460px] bg-slate-900 border border-slate-800 rounded-lg p-4 space-y-3">
          <div>
            <h3 className="font-semibold text-emerald-300">Analyze any FEN position</h3>
            <p className="text-xs text-slate-400 mt-1">Stockfish returns the best move, evaluation, and candidate lines.</p>
          </div>
          <textarea
            rows={2}
            value={fenText}
            onChange={(event) => setFenText(event.target.value)}
            aria-label="FEN position"
            className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-xs font-mono"
          />
          <button
            onClick={analyzeFen}
            disabled={positionLoading}
            className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 px-3 py-2 rounded text-sm font-medium"
          >
            {positionLoading ? "Stockfish is analyzing…" : "Load & Analyze Position"}
          </button>
          {positionAnalysis && (
            <div className="bg-slate-950 border border-slate-800 rounded p-3 space-y-2 text-sm">
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                <span>Best move: <strong className="text-emerald-300">{positionAnalysis.bestMove || "No legal move"}</strong></span>
                {positionAnalysis.bestMoveUci && <span className="font-mono text-xs text-slate-400">{positionAnalysis.bestMoveUci}</span>}
              </div>
              <div>
                Evaluation: <strong>{positionAnalysis.mateIn !== null
                  ? `Mate in ${Math.abs(positionAnalysis.mateIn)} for ${positionAnalysis.mateIn > 0 ? "White" : positionAnalysis.mateIn < 0 ? "Black" : "the side to move"}`
                  : positionAnalysis.evaluationCp === null
                  ? "Unavailable"
                  : `${positionAnalysis.evaluationCp >= 0 ? "+" : ""}${(positionAnalysis.evaluationCp / 100).toFixed(2)} pawns for White`}</strong>
              </div>
              <div className="text-xs text-slate-300">Principal variation: {positionAnalysis.principalVariation.join(" ") || "No line available"}</div>
              <div className="text-[11px] text-slate-500">{positionAnalysis.source} · depth {positionAnalysis.depth} · score from White's perspective</div>
              {positionAnalysis.variations.length > 1 && (
                <div className="border-t border-slate-800 pt-2 space-y-1">
                  <div className="text-xs font-semibold text-slate-300">Other candidate moves</div>
                  {positionAnalysis.variations.slice(1).map((line) => (
                    <div key={line.multipv} className="text-xs text-slate-400">
                      {line.multipv}. {line.bestMove || "—"} · {line.mateIn !== null ? `mate ${line.mateIn}` : line.evaluationCp === null ? "no score" : `${(line.evaluationCp / 100).toFixed(2)} pawns`}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      <div>
        <AgentTracePanel result={agentResult} loading={agentLoading} />
      </div>
    </div>
  );
}
