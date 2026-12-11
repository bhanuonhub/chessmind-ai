import { useEffect, useState } from "react";
import api from "../api/client";
import AgentTracePanel from "../components/AgentTracePanel";

export default function CoachDashboardPage() {
  const [goal, setGoal] = useState(
    "Check my saved games in the database and fetch recent Lichess games for 'DrNykterstein' to compare opening choices and suggest a personalized training plan."
  );
  const [agentResult, setAgentResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [games, setGames] = useState([]);

  const loadGames = async () => {
    const { data } = await api.get("/chess/games");
    setGames(data.games || []);
  };

  useEffect(() => {
    loadGames();
  }, []);

  const runAgent = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const { data } = await api.post("/agent/ask", { goal });
      setAgentResult(data);
    } finally {
      setLoading(false);
    }
  };

  const handleApprove = async (pending) => {
    setLoading(true);
    try {
      const { data } = await api.post("/agent/approve", {
        toolName: pending.toolName,
        inputs: pending.inputs,
      });
      setAgentResult(data);
      await loadGames();
    } finally {
      setLoading(false);
    }
  };

  const handleReject = () => {
    setAgentResult((prev) => ({
      ...prev,
      pendingApproval: null,
      finalResponse: "Action rejected by user. No changes were made to the database.",
    }));
  };

  return (
    <div className="max-w-6xl mx-auto p-6 space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="space-y-4">
          <h2 className="text-xl font-bold">AI Chess Coach & Autonomous Tool Agent</h2>
          <form onSubmit={runAgent} className="space-y-3">
            <textarea
              rows={4}
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded p-3 text-sm"
              placeholder="Ask your chess agent anything..."
            />
            <button
              type="submit"
              disabled={loading}
              className="bg-emerald-600 hover:bg-emerald-500 px-4 py-2 rounded text-sm font-semibold"
            >
              Run LangGraph Agent
            </button>
          </form>

          <div className="bg-slate-900 border border-slate-800 rounded-lg p-4">
            <h3 className="text-sm font-semibold text-slate-300 mb-2">
              Saved Games History ({games.length})
            </h3>
            <div className="space-y-2 max-h-56 overflow-y-auto text-xs">
              {games.map((g) => (
                <div key={g.id} className="bg-slate-950 p-2 rounded flex justify-between items-center">
                  <div>
                    <div className="font-semibold text-slate-200">{g.title}</div>
                    <div className="text-slate-500">ID: {g.id}</div>
                  </div>
                  <div className="text-right">
                    <span className="text-red-400">Blunders: {g.blunders_count}</span> •{" "}
                    <span className="text-amber-400">Mistakes: {g.mistakes_count}</span>
                    <div>
                      <button
                        onClick={() =>
                          setGoal(`Delete my saved game with ID ${g.id} from the database.`)
                        }
                        className="text-red-400 underline mt-1"
                      >
                        Ask Agent to Delete (Tests Approval Gate)
                      </button>
                    </div>
                  </div>
                </div>
              ))}
              {games.length === 0 && (
                <p className="text-slate-500">No games saved yet. Analyze a PGN first!</p>
              )}
            </div>
          </div>
        </div>

        <AgentTracePanel
          result={agentResult}
          loading={loading}
          onApprove={handleApprove}
          onReject={handleReject}
        />
      </div>
    </div>
  );
}
