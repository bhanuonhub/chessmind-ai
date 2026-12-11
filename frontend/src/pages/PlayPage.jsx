import { useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Chessboard } from "react-chessboard";
import api from "../api/client";
import AgentTracePanel from "../components/AgentTracePanel";
import { getApiErrorMessage } from "../api/errors";

const fmtScore = (cp, mate) => mate !== null && mate !== undefined
  ? `M${Math.abs(mate)}`
  : cp == null ? "—" : `${cp > 0 ? "+" : ""}${(cp / 100).toFixed(2)}`;

export default function PlayPage() {
  const [game, setGame] = useState(() => new Chess());
  const [fenText, setFenText] = useState(() => new Chess().fen());
  const [difficulty, setDifficulty] = useState("medium");
  const [positionAnalysis, setPositionAnalysis] = useState(null);
  const [analyzedFen, setAnalyzedFen] = useState("");
  const [positionLoading, setPositionLoading] = useState(false);
  const [status, setStatus] = useState("Ready to play · White to move");
  const [agentResult, setAgentResult] = useState(null);
  const [agentLoading, setAgentLoading] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(null);
  const [boardWidth, setBoardWidth] = useState(480);
  const boardWrap = useRef(null);
  const requestId = useRef(0);

  useEffect(() => {
    if (!boardWrap.current) return undefined;
    const observer = new ResizeObserver(([entry]) => setBoardWidth(Math.max(260, Math.min(520, Math.floor(entry.contentRect.width)))));
    observer.observe(boardWrap.current);
    return () => observer.disconnect();
  }, []);

  const validMoves = useMemo(() => selected ? game.moves({ square: selected, verbose: true }) : [], [game, selected]);
  const squareStyles = useMemo(() => {
    const styles = {};
    const history = game.history({ verbose: true });
    const last = history.at(-1);
    if (last) {
      styles[last.from] = { background: "rgba(248, 193, 78, .42)" };
      styles[last.to] = { background: "rgba(248, 193, 78, .5)" };
    }
    if (selected) styles[selected] = { ...(styles[selected] || {}), background: "rgba(75, 203, 142, .52)" };
    for (const move of validMoves) {
      const isCapture = Boolean(move.captured || move.flags.includes("e"));
      styles[move.to] = {
        ...(styles[move.to] || {}),
        background: isCapture
          ? "radial-gradient(transparent 52%, rgba(226,83,80,.78) 56%, rgba(226,83,80,.78) 66%, transparent 70%)"
          : "radial-gradient(rgba(22,35,30,.32) 18%, transparent 21%)",
      };
    }
    return styles;
  }, [game, selected, validMoves]);

  const arrows = useMemo(() => (positionAnalysis?.variations || []).slice(0, 3)
    .filter((line) => line.bestMoveUci?.length >= 4)
    .map((line, index) => [line.bestMoveUci.slice(0, 2), line.bestMoveUci.slice(2, 4), ["#f8c14e", "#42c9a0", "#7c9cff"][index]]), [positionAnalysis]);

  const analyzePosition = async (fen, { updateBoard = false } = {}) => {
    const thisRequest = ++requestId.current;
    setPositionLoading(true);
    setError("");
    try {
      const position = new Chess(fen.trim());
      const cleanFen = position.fen();
      if (updateBoard) {
        setGame(position);
        setFenText(cleanFen);
        setSelected(null);
        setAgentResult(null);
      }
      const { data } = await api.post("/chess/analyze-position", { fen: cleanFen, depth: 12, multiPv: 3 });
      if (thisRequest === requestId.current) {
        setPositionAnalysis(data);
        setAnalyzedFen(cleanFen);
      }
    } catch (err) {
      if (thisRequest === requestId.current) {
        setPositionAnalysis(null);
        setError(getApiErrorMessage(err, err.message || "Position analysis failed."));
      }
    } finally {
      if (thisRequest === requestId.current) setPositionLoading(false);
    }
  };

  const analyzeFen = () => analyzePosition(fenText, { updateBoard: true });

  useEffect(() => {
    const fen = game.fen();
    if (fen === analyzedFen) return undefined;
    const timer = setTimeout(() => analyzePosition(fen), 180);
    return () => clearTimeout(timer);
  }, [game, analyzedFen]);

  const applyHumanMove = async (from, to) => {
    const nextGame = new Chess(game.fen());
    let move;
    try { move = nextGame.move({ from, to, promotion: "q" }); } catch { return false; }
    if (!move) return false;
    setGame(nextGame);
    setFenText(nextGame.fen());
    setSelected(null);
    setPositionAnalysis(null);
    setAnalyzedFen("");
    setStatus(nextGame.isGameOver() ? "Game complete" : "Stockfish is thinking…");
    setError("");
    if (nextGame.isGameOver()) return true;
    try {
      const { data } = await api.post("/chess/ai-move", { fen: nextGame.fen(), difficulty });
      if (data.fen) {
        const aiGame = new Chess(data.fen);
        setGame(aiGame);
        setFenText(aiGame.fen());
        setStatus(aiGame.isGameOver() ? "Game complete" : `ChessMind played ${data.move} · Your turn`);
      }
    } catch (err) {
      setStatus("Engine move unavailable");
      setError(getApiErrorMessage(err, "The chess move request failed."));
    }
    return true;
  };

  const onSquareClick = (square) => {
    if (selected && validMoves.some((move) => move.to === square)) {
      applyHumanMove(selected, square);
      return;
    }
    const piece = game.get(square);
    if (piece && piece.color === game.turn()) setSelected(square);
    else setSelected(null);
  };
  const onDrop = (from, to) => applyHumanMove(from, to);

  const askAgentAboutPosition = async () => {
    setAgentLoading(true); setError("");
    try {
      const { data } = await api.post("/agent/ask", {
        goal: "Evaluate my current chess board position with Stockfish, check if it matches any known opening in the Lichess Opening Explorer, and explain the best plan for White.",
        context: { fen: game.fen() },
      });
      setAgentResult(data);
    } catch (err) { setError(getApiErrorMessage(err, "The coaching request failed.")); }
    finally { setAgentLoading(false); }
  };

  const reset = () => {
    requestId.current += 1;
    const fresh = new Chess();
    setGame(fresh); setFenText(fresh.fen()); setPositionAnalysis(null); setAnalyzedFen("");
    setSelected(null); setStatus("New game · White to move"); setAgentResult(null); setError("");
  };

  const evalCp = positionAnalysis?.evaluationCp;
  const evalPct = evalCp == null ? 50 : 50 + 48 * Math.tanh(evalCp / 450);
  const turnLabel = game.turn() === "w" ? "White to move" : "Black to move";

  return (
    <main className="min-h-[calc(100vh-4rem)] bg-[#0b1111] text-[#edf3ee]">
      <div className="mx-auto max-w-[1440px] px-4 py-7 sm:px-7 lg:px-10">
        <header className="mb-7 flex flex-col gap-5 border-b border-white/[.08] pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[.24em] text-emerald-300"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_12px_#34d399]"/>ChessMind Studio</div>
            <h1 className="text-3xl font-semibold tracking-[-.04em] sm:text-[40px]">Make your next move <span className="text-[#80918b]">count.</span></h1>
            <p className="mt-2 max-w-2xl text-sm text-[#91a09a]">Play, explore any position, and see what the engine sees.</p>
          </div>
          <div className="flex items-center gap-3">
            <label className="text-xs uppercase tracking-widest text-[#81908a]" htmlFor="difficulty">Engine</label>
            <select id="difficulty" value={difficulty} onChange={(e) => setDifficulty(e.target.value)} className="rounded-xl border border-white/10 bg-[#141d1b] px-4 py-2.5 text-sm outline-none focus:border-emerald-400/60">
              <option value="easy">Casual</option><option value="medium">Balanced</option><option value="hard">Strong</option>
            </select>
            <button onClick={reset} className="rounded-xl border border-white/10 bg-white/[.04] px-4 py-2.5 text-sm transition hover:bg-white/[.09]">New game</button>
          </div>
        </header>

        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.12fr)_minmax(330px,.78fr)]">
          <section className="overflow-hidden rounded-[26px] border border-white/[.09] bg-[#111a18] shadow-[0_24px_80px_rgba(0,0,0,.24)]">
            <div className="flex items-center justify-between border-b border-white/[.07] px-5 py-4 sm:px-6">
              <div className="flex items-center gap-3"><div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-300/10 text-lg text-emerald-200">♟</div><div><div className="text-sm font-medium">Live board</div><div className="mt-0.5 text-xs text-[#81908a]">{status}</div></div></div>
              <div className="hidden items-center gap-2 text-[11px] text-[#82918b] sm:flex"><span className="h-2 w-2 rounded-full bg-emerald-400"/>STOCKFISH CONNECTED</div>
            </div>
            <div className="grid gap-0 lg:grid-cols-[54px_minmax(0,1fr)]">
              <div className="hidden items-center justify-center py-6 lg:flex"><div className="relative h-full min-h-[360px] w-3 overflow-hidden rounded-full bg-[#dce2dd] shadow-inner"><div className="absolute bottom-0 w-full bg-[#38bd8b] transition-[height] duration-500" style={{height:`${evalPct}%`}}/><span className="absolute -bottom-6 left-1/2 -translate-x-1/2 text-[9px] text-[#80918b]">W</span><span className="absolute -top-5 left-1/2 -translate-x-1/2 text-[9px] text-[#80918b]">B</span></div></div>
              <div className="min-w-0 p-4 sm:p-6">
                <div ref={boardWrap} className="mx-auto w-full max-w-[520px] overflow-hidden rounded-xl shadow-[0_18px_55px_rgba(0,0,0,.4)]">
                  <Chessboard position={game.fen()} boardWidth={boardWidth} onPieceDrop={onDrop} onSquareClick={onSquareClick} customArrows={arrows} customSquareStyles={squareStyles} customDarkSquareStyle={{backgroundColor:"#54786c"}} customLightSquareStyle={{backgroundColor:"#dce7d8"}} customBoardStyle={{borderRadius:"10px"}} animationDuration={180} />
                </div>
                <div className="mx-auto mt-4 flex max-w-[520px] items-center justify-between gap-3 text-xs">
                  <span className="text-[#8d9a94]">{game.isCheck() ? "Check" : turnLabel}</span>
                  <span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-[#81908a]"><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-emerald-300"/>Legal move</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full border border-rose-400"/>Capture</span><span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-amber-300"/>Last move</span></span>
                </div>
              </div>
            </div>
          </section>

          <aside className="space-y-5">
            <section className="rounded-[26px] border border-white/[.09] bg-[#111a18] p-5 shadow-[0_18px_55px_rgba(0,0,0,.2)] sm:p-6">
              <div className="flex items-start justify-between"><div><p className="text-[11px] font-semibold uppercase tracking-[.2em] text-[#83938c]">Position evaluation</p><p className="mt-2 text-xs text-[#84928c]">White’s perspective · Stockfish depth {positionAnalysis?.depth || 12}</p></div><span className={`rounded-full px-2.5 py-1 text-[10px] font-medium ${positionLoading ? "bg-amber-400/10 text-amber-200" : "bg-emerald-300/10 text-emerald-200"}`}>{positionLoading ? "ANALYZING" : positionAnalysis ? "ENGINE READY" : "WAITING"}</span></div>
              <div className="mt-5 flex items-end justify-between"><div className="text-5xl font-semibold tracking-[-.06em]">{fmtScore(evalCp, positionAnalysis?.mateIn)}<span className="ml-2 text-sm font-normal tracking-normal text-[#82908a]">{positionAnalysis?.mateIn != null ? "mate" : "pawns"}</span></div><div className="pb-1 text-right"><div className="text-sm font-medium text-emerald-200">{positionAnalysis?.bestMove || "—"}</div><div className="mt-1 text-[10px] uppercase tracking-widest text-[#82908a]">Best move</div></div></div>
              <div className="mt-5 h-2 overflow-hidden rounded-full bg-[#dce2dd]"><div className="h-full rounded-full bg-[#38bd8b] transition-all duration-500" style={{width:`${evalPct}%`}}/></div>
              <div className="mt-5 border-t border-white/[.07] pt-4"><div className="mb-3 flex items-center justify-between"><span className="text-sm font-medium">Candidate lines</span><span className="text-[10px] uppercase tracking-widest text-[#778780]">Up to 3 lines</span></div>
                {(positionAnalysis?.variations || []).slice(0,3).map((line,index)=><div key={line.multipv} className="mb-2 flex items-center gap-3 rounded-xl bg-white/[.035] px-3 py-2.5"><span className="h-2 w-2 rounded-full" style={{backgroundColor:["#f8c14e","#42c9a0","#7c9cff"][index]}}/><span className="w-5 text-xs text-[#74827c]">{line.multipv}.</span><span className="min-w-12 text-sm font-semibold">{line.bestMove || "—"}</span><span className="truncate text-xs text-[#85928c]">{(line.principalVariation || []).slice(0,5).join(" ")}</span><span className="ml-auto text-xs tabular-nums text-[#c5d0c9]">{fmtScore(line.evaluationCp,line.mateIn)}</span></div>)}
                {!positionAnalysis && <p className="rounded-xl bg-white/[.035] px-3 py-4 text-xs text-[#7f8d86]">{positionLoading ? "Stockfish is calculating real candidate lines…" : "Make a move or load a FEN to see engine lines."}</p>}
                <div className="mt-3 flex items-center gap-2 text-[10px] text-[#78867f]"><span className="text-amber-300">↗</span>Best line <span className="text-emerald-300">↗</span>Alternative 2 <span className="text-indigo-300">↗</span>Alternative 3 · arrows on board</div>
              </div>
            </section>

            <section className="rounded-[26px] border border-white/[.09] bg-[#111a18] p-5 shadow-[0_18px_55px_rgba(0,0,0,.16)] sm:p-6">
              <div className="flex items-center justify-between"><div><p className="text-[11px] font-semibold uppercase tracking-[.2em] text-[#83938c]">Position lab</p><h2 className="mt-1 text-lg font-medium">Analyze a FEN</h2></div><span className="rounded-lg bg-white/[.05] px-2 py-1 font-mono text-[10px] text-[#84918b]">FEN</span></div>
              <p className="mt-2 text-xs leading-relaxed text-[#85928c]">Paste a position and Stockfish will load it and calculate best moves immediately.</p>
              <textarea rows={3} value={fenText} onChange={(event)=>setFenText(event.target.value)} onKeyDown={(event)=>{if(event.key==="Enter"&&(event.ctrlKey||event.metaKey)) analyzeFen();}} aria-label="FEN position" placeholder="Paste FEN position…" className="mt-4 w-full resize-y rounded-xl border border-white/[.09] bg-[#0b1111] p-3 font-mono text-xs leading-relaxed text-[#d4ded7] outline-none transition placeholder:text-[#56645d] focus:border-emerald-300/40" />
              <div className="mt-3 flex gap-2"><button onClick={analyzeFen} disabled={positionLoading} className="flex-1 rounded-xl bg-[#45c994] px-4 py-3 text-sm font-semibold text-[#092018] transition hover:bg-[#63d9aa] disabled:cursor-wait disabled:opacity-60">{positionLoading ? "Analyzing position…" : "Analyze position  ↗"}</button><button onClick={()=>setFenText(game.fen())} className="rounded-xl border border-white/10 px-3 text-xs text-[#9ba8a1] transition hover:bg-white/[.06]">Current</button></div>
            </section>

            <div className="rounded-[26px] border border-white/[.09] bg-[#111a18] p-5 sm:p-6"><div className="mb-4 flex items-center justify-between"><div><p className="text-[11px] font-semibold uppercase tracking-[.2em] text-[#83938c]">Your second opinion</p><h2 className="mt-1 text-lg font-medium">AI chess coach</h2></div><span className="text-lg">✦</span></div><p className="mb-4 text-xs leading-relaxed text-[#85928c]">Ask the ChessMind agent to combine engine analysis and opening knowledge into a practical plan.</p><button onClick={askAgentAboutPosition} disabled={agentLoading} className="w-full rounded-xl border border-emerald-300/25 bg-emerald-300/[.08] px-4 py-3 text-sm font-medium text-emerald-100 transition hover:bg-emerald-300/[.14] disabled:opacity-50">{agentLoading ? "Coach is reviewing…" : "Explain this position"}</button>{agentResult&&<div className="mt-4"><AgentTracePanel result={agentResult} loading={agentLoading}/></div>}</div>
          </aside>
        </div>
        {error&&<div role="alert" className="mt-5 rounded-2xl border border-rose-400/20 bg-rose-400/[.08] px-4 py-3 text-sm text-rose-200">{error}</div>}
      </div>
    </main>
  );
}
