import { useState } from "react";
import api from "../api/client";
import AgentTracePanel from "../components/AgentTracePanel";
import { getApiErrorMessage } from "../api/errors";

const SAMPLE_PGN = `1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O`;

export default function AnalysisPage() {
  const [title, setTitle] = useState("Ruy Lopez Practice Game");
  const [pgn, setPgn] = useState(SAMPLE_PGN);
  const [analysis, setAnalysis] = useState(null);
  const [agentResult, setAgentResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const runAnalysis = async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await api.post("/chess/analyze-pgn", { title, pgn, saveToDb: true });
      setAnalysis(data);
    } catch (err) {
      setAnalysis(null);
      setError(getApiErrorMessage(err, "Game analysis failed. Please try again."));
    } finally {
      setLoading(false);
    }
  };

  const askCoachOnGame = async () => {
    if (!analysis) return;
    setLoading(true);
    setError("");
    try {
      const { data } = await api.post("/agent/ask", {
        goal: "Analyze my latest saved games and this game summary, check opening statistics for the final position, and recommend 3 focused training exercises.",
        context: {
          summary: analysis.summary,
          finalFen: analysis.moveAnalysis[analysis.moveAnalysis.length - 1]?.fen,
        },
      });
      setAgentResult(data);
    } catch (err) {
      setError(getApiErrorMessage(err, "The coaching request failed. Please try again."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto p-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="space-y-4">
        <h2 className="text-xl font-bold">PGN Game Analysis</h2>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="w-full bg-slate-900 border border-slate-700 rounded p-2 text-sm"
          placeholder="Game title"
        />
        <textarea
          rows={5}
          value={pgn}
          onChange={(e) => setPgn(e.target.value)}
          className="w-full bg-slate-900 border border-slate-700 rounded p-2 text-xs font-mono"
        />
        {error && <div role="alert" className="bg-red-950/70 border border-red-800 text-red-200 rounded p-3 text-sm">{error}</div>}
        <div className="flex gap-3">
          <button
            onClick={runAnalysis}
            disabled={loading}
            className="bg-emerald-600 hover:bg-emerald-500 px-4 py-2 rounded text-sm font-medium"
          >
            {loading ? "Working…" : "Analyze & Save PGN"}
          </button>
          {analysis && (
            <button
              onClick={askCoachOnGame}
              disabled={loading}
              className="bg-sky-600 hover:bg-sky-500 px-4 py-2 rounded text-sm font-medium"
            >
              Get AI Coaching Plan
            </button>
          )}
        </div>

        {analysis && (
          <div className="bg-slate-900 border border-slate-800 rounded p-4 space-y-3">
            <div className="flex gap-4 text-sm">
              <span>Moves: <strong>{analysis.summary.totalMoves}</strong></span>
              <span>Plies analyzed: <strong>{analysis.summary.analyzedPlies}/{analysis.summary.totalPlies}</strong></span>
              <span className="text-red-400">Blunders: <strong>{analysis.summary.blunders}</strong></span>
              <span className="text-amber-400">Mistakes: <strong>{analysis.summary.mistakes}</strong></span>
              <span className="text-sky-400">Inaccuracies: <strong>{analysis.summary.inaccuracies}</strong></span>
            </div>
            {analysis.summary.truncated && <div className="text-amber-300 text-xs">This game exceeded the analysis limit; the first {analysis.summary.analyzedPlies} plies were analyzed.</div>}
            <div className="text-[11px] text-slate-500">{analysis.summary.source} · scores from White's perspective</div>
            <div className="max-h-60 overflow-y-auto text-xs space-y-1">
              {analysis.moveAnalysis.map((m) => (
                <div key={m.ply} className="grid grid-cols-[auto_1fr_auto] gap-3 items-center bg-slate-950 px-2 py-1 rounded">
                  <span>{m.ply}. {m.move}</span>
                  <span className="text-slate-400">{m.mateIn !== null ? `Mate ${m.mateIn}` : m.evaluationCp === null ? "Score unavailable" : `White ${(m.evaluationCp / 100).toFixed(2)} pawns`}</span>
                  <span
                    className={
                      m.classification === "Blunder"
                        ? "text-red-400"
                        : m.classification === "Mistake"
                        ? "text-amber-400"
                        : m.classification === "Inaccuracy"
                        ? "text-sky-400"
                        : m.classification === "Good"
                        ? "text-emerald-400"
                        : "text-slate-400"
                    }
                  >
                    {m.classification} {m.classification !== "Good" && m.bestAlternative ? `(Best: ${m.bestAlternative})` : ""}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div>
        <AgentTracePanel result={agentResult} loading={loading} />
      </div>
    </div>
  );
}
