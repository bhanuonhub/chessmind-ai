export default function AgentTracePanel({ result, onApprove, onReject, loading }) {
  if (loading) {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-lg p-4 text-sm text-emerald-400 animate-pulse">
        Agent is planning and calling chess tools...
      </div>
    );
  }

  if (!result) return null;

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-lg p-4 space-y-4">
      <div>
        <h3 className="text-sm font-semibold uppercase tracking-wider text-emerald-400 mb-2">
          1. Agent Execution Plan
        </h3>
        <ol className="list-decimal list-inside space-y-1 text-sm text-slate-300">
          {(result.plan || []).map((step, idx) => (
            <li key={idx}>{step}</li>
          ))}
        </ol>
      </div>

      <div>
        <h3 className="text-sm font-semibold uppercase tracking-wider text-sky-400 mb-2">
          2. Tool Call Trace ({result.toolLogs?.length || 0} calls)
        </h3>
        <div className="space-y-2 max-h-72 overflow-y-auto">
          {(result.toolLogs || []).map((log, idx) => (
            <div key={idx} className="bg-slate-950 border border-slate-800 rounded p-3 text-xs">
              <div className="flex justify-between items-center mb-1">
                <span className="font-mono font-bold text-amber-300">{log.name}</span>
                <span className="text-slate-400">
                  {log.timeTakenMs} ms •{" "}
                  <span className={log.status === "error" ? "text-red-400" : "text-emerald-400"}>
                    {log.status}
                  </span>
                </span>
              </div>
              <div className="text-slate-400">
                <strong>Inputs:</strong>{" "}
                <code className="text-slate-200">{JSON.stringify(log.inputs)}</code>
              </div>
              <div className="text-slate-400 mt-1 break-words">
                <strong>Observed Output:</strong>{" "}
                <code className="text-slate-300">{JSON.stringify(log.output)}</code>
              </div>
            </div>
          ))}
        </div>
      </div>

      {result.pendingApproval && (
        <div className="bg-amber-950/60 border border-amber-600 rounded p-4 space-y-2">
          <div className="text-amber-300 font-semibold text-sm">
            ⚠ Approval Required: Risky / Irreversible Action
          </div>
          <p className="text-xs text-slate-200">
            The agent wants to execute <code>{result.pendingApproval.toolName}</code> with inputs{" "}
            <code>{JSON.stringify(result.pendingApproval.inputs)}</code>.{" "}
            {result.pendingApproval.reason}
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => onApprove(result.pendingApproval)}
              className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs px-3 py-1.5 rounded font-medium"
            >
              Approve & Execute
            </button>
            <button
              onClick={onReject}
              className="bg-red-700 hover:bg-red-600 text-white text-xs px-3 py-1.5 rounded font-medium"
            >
              Reject
            </button>
          </div>
        </div>
      )}

      <div>
        <h3 className="text-sm font-semibold uppercase tracking-wider text-purple-400 mb-1">
          3. Agent Coach Response
        </h3>
        <div className="bg-slate-950 border border-slate-800 rounded p-3 text-sm text-slate-100 whitespace-pre-wrap">
          {result.finalResponse}
        </div>
      </div>
    </div>
  );
}
