import { Component, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Chessboard } from "react-chessboard";
import { findTacticalMotifs } from "../utils/tacticalMotifs";
import { getBoardTheme } from "../utils/boardThemes";
import api from "../api/client";
import AgentTracePanel from "../components/AgentTracePanel";
import { getApiErrorMessage } from "../api/errors";
import { useLocation } from "react-router-dom";

const SAMPLE_PGN = `1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O`;
const formatEval = (cp, mate) => mate !== null && mate !== undefined
  ? `${mate > 0 ? "+" : ""}M${mate}`
  : cp === null || cp === undefined ? "—" : `${cp > 0 ? "+" : ""}${(cp / 100).toFixed(2)}`;
const classificationStyle = {
  Brilliant: "border-fuchsia-300/20 bg-fuchsia-300/10 text-fuchsia-200",
  Blunder: "border-rose-300/20 bg-rose-300/10 text-rose-200",
  Mistake: "border-amber-300/20 bg-amber-300/10 text-amber-100",
  Inaccuracy: "border-sky-300/20 bg-sky-300/10 text-sky-100",
  Good: "border-emerald-300/20 bg-emerald-300/10 text-emerald-100",
};

function EvaluationGraph({ points, selectedPly, onSelect }) {
  if (!points?.length) return null;
  const width = 920;
  const height = 220;
  const pad = { top: 20, right: 18, bottom: 30, left: 45 };
  const innerWidth = width - pad.left - pad.right;
  const innerHeight = height - pad.top - pad.bottom;
  const maxPly = Math.max(1, points.length - 1);
  const limit = Math.max(2, Math.min(8, Math.ceil(Math.max(...points.map((point) => Math.abs(point.evaluationCp || 0))) / 100)));
  const x = (ply) => pad.left + (ply / maxPly) * innerWidth;
  const chartScore = (point) => point.evaluationCp ?? (point.mateIn == null ? 0 : Math.sign(point.mateIn) * limit * 100);
  const y = (cp) => pad.top + ((limit - Math.max(-limit * 100, Math.min(limit * 100, cp || 0)) / 100) / (2 * limit)) * innerHeight;
  const path = points.map((point, index) => `${index ? "L" : "M"}${x(point.ply)},${y(chartScore(point))}`).join(" ");
  const active = points[Math.min(selectedPly, points.length - 1)];

  return (
    <div className="mt-4 overflow-hidden rounded-2xl border border-white/[.08] bg-[#0b1111] p-3 sm:p-4">
      <div className="mb-2 flex items-center justify-between text-[11px] text-[#94a39c]"><span>White advantage · pawns</span><span>Click a point to inspect that move</span></div>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Stockfish evaluation graph" className="w-full">
        {[limit, 0, -limit].map((value) => <g key={value}><line x1={pad.left} x2={width - pad.right} y1={y(value * 100)} y2={y(value * 100)} stroke={value === 0 ? "#718078" : "#25312c"} strokeDasharray={value === 0 ? "0" : "4 5"}/><text x="4" y={y(value * 100) + 4} fill="#82918a" fontSize="11">{value > 0 ? "+" : ""}{value.toFixed(1)}</text></g>)}
        <path d={path} fill="none" stroke="#55d6a1" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
        {points.map((point) => <circle key={point.ply} cx={x(point.ply)} cy={y(chartScore(point))} r={point.ply === selectedPly ? 6 : 3.5} fill={point.ply === selectedPly ? "#f4c35e" : "#55d6a1"} stroke="#0b1111" strokeWidth="2" className="cursor-pointer" onClick={() => onSelect(point.ply)}><title>{point.ply === 0 ? "Start" : `Ply ${point.ply}`} · {formatEval(point.evaluationCp, point.mateIn)}</title></circle>)}
        <text x={pad.left} y={height - 6} fill="#82918a" fontSize="11">Start</text><text x={width - pad.right} y={height - 6} textAnchor="end" fill="#82918a" fontSize="11">Ply {points.at(-1)?.ply}</text>
      </svg>
      <div className="mt-1 text-right font-mono text-xs text-[#d7e1db]">{active?.ply === 0 ? "Start" : `Ply ${active?.ply}`} · {formatEval(active?.evaluationCp, active?.mateIn)}</div>
    </div>
  );
}

function MoveReview({ move, index, onSelect }) {
  const line = move.principalVariation?.length ? move.principalVariation.join(" ") : "No principal variation returned";
  const alternatives = move.candidateMoves || [];
  const best = alternatives[0];
  const loss = move.lossCp === null ? "Mate score changed; centipawn loss is not comparable." : move.lossCp === 0 ? "This move preserved the engine evaluation." : `The played move gave up about ${(move.lossCp / 100).toFixed(2)} pawns versus Stockfish's pre-move evaluation.`;
  return (
    <details onToggle={(event) => event.currentTarget.open && onSelect(move.ply)} className="group rounded-xl border border-white/[.07] bg-[#101816]">
      <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 px-3 py-3 sm:px-4">
        <span className="min-w-0 truncate text-sm"><span className="mr-2 font-mono text-[#728078]">{Math.ceil(move.ply / 2)}{move.color === "w" ? "." : "..."}</span><strong className="font-semibold">{move.move}</strong><span className="ml-2 text-xs text-[#82918a]">{move.color === "w" ? "White" : "Black"}</span></span>
        <span className="hidden font-mono text-xs text-[#a8b5ae] sm:inline">{formatEval(move.evaluationCp, move.mateIn)}</span>
        <span className={`rounded-lg border px-2 py-1 text-[10px] font-medium ${classificationStyle[move.classification] || "border-white/10 text-[#9aa79f]"}`}>{move.classification}</span>
      </summary>
      <div className="border-t border-white/[.06] px-3 py-3 text-xs sm:px-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg bg-white/[.035] p-3"><div className="text-[10px] uppercase tracking-wider text-[#82918a]">Engine comparison</div><p className="mt-1 text-[#d1dbd5]">{best?.move || move.bestAlternative ? `Stockfish ranked ${best?.move || move.bestAlternative} first${best?.evaluationCp != null || best?.mateIn != null ? ` at ${formatEval(best.evaluationCp, best.mateIn)}` : ""}.` : "Stockfish did not return a candidate for this position."} {loss}</p></div>
          <div className="rounded-lg bg-white/[.035] p-3"><div className="text-[10px] uppercase tracking-wider text-[#82918a]">Move quality</div><p className="mt-1 text-[#d1dbd5]">{move.classification}{move.accuracy == null ? " · accuracy unavailable from this analysis response" : ` · ${move.accuracy.toFixed(0)}% CPL-based move estimate`}{move.isEngineBestMove ? " · engine top move" : ""}</p></div>
          <div className="rounded-lg bg-white/[.035] p-3"><div className="text-[10px] uppercase tracking-wider text-[#82918a]">Principal variation</div><p className="mt-1 font-mono leading-relaxed text-[#d1dbd5]">{line}</p></div>
        </div>
        {alternatives.length > 0 && <div className="mt-3 overflow-x-auto"><div className="mb-2 text-[10px] uppercase tracking-wider text-[#82918a]">Top engine lines · same starting position</div><table className="w-full min-w-[480px] text-left text-xs"><thead className="text-[#77857e]"><tr><th className="pb-2 font-medium">Rank</th><th className="pb-2 font-medium">First move</th><th className="pb-2 font-medium">White eval</th><th className="pb-2 font-medium">Variation</th></tr></thead><tbody>{alternatives.map((candidate) => <tr key={candidate.rank} className="border-t border-white/[.05]"><td className="py-2 text-[#84928b]">{candidate.rank}</td><td className="py-2 font-semibold text-[#dfe8e1]">{candidate.move || "—"}</td><td className="py-2 font-mono text-[#aebbb3]">{formatEval(candidate.evaluationCp, candidate.mateIn)}</td><td className="py-2 font-mono text-[#8d9b94]">{candidate.principalVariation.join(" ") || "—"}</td></tr>)}</tbody></table></div>}
      </div>
    </details>
  );
}

class AnalysisRenderBoundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error) { console.error("PGN review render failed", error); }
  render() {
    if (this.state.error) return <main className="min-h-[calc(100vh-4rem)] bg-[#0b1111] px-6 py-12 text-[#edf3ee]"><div role="alert" className="mx-auto max-w-2xl rounded-2xl border border-rose-300/20 bg-rose-300/[.07] p-5"><h1 className="text-lg font-semibold">The game review could not be displayed.</h1><p className="mt-2 text-sm text-rose-100/80">{this.state.error.message || "Refresh the page and try the analysis again."}</p></div></main>;
    return this.props.children;
  }
}

function AnalysisPageContent() {
  const location = useLocation();
  const [title, setTitle] = useState(() => location.state?.title || "Ruy Lopez Practice Game");
  const [pgn, setPgn] = useState(() => location.state?.pgn || SAMPLE_PGN);
  const [playerColor, setPlayerColor] = useState(() => location.state?.playerColor || "auto");
  const [analysis, setAnalysis] = useState(null);
  const [agentResult, setAgentResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selectedPly, setSelectedPly] = useState(0);
  const [opening, setOpening] = useState(null);
  const [openingLoading, setOpeningLoading] = useState(false);
  const [openingError, setOpeningError] = useState("");
  const [openingPreviewFen, setOpeningPreviewFen] = useState("");
  const [repertoire, setRepertoire] = useState(() => { try { return JSON.parse(localStorage.getItem("chessmind-repertoire") || "[]"); } catch { return []; } });
  const [boardTheme] = useState(() => localStorage.getItem("chessmind-board-theme") || "wood");
  const fileInput = useRef(null);

  const runAnalysis = async () => {
    setLoading(true); setError(""); setAnalysis(null); setAgentResult(null);
    try {
      const { data } = await api.post("/chess/analyze-pgn", { title, pgn, playerColor, saveToDb: true });
      if (!data?.summary || !Array.isArray(data.moveAnalysis)) throw new Error("The analysis service returned an incomplete game review. Please retry after the engine finishes deploying.");
      setAnalysis(data); setSelectedPly(0);
    } catch (err) { setError(getApiErrorMessage(err, "Game analysis failed. Please try again.")); }
    finally { setLoading(false); }
  };

  const uploadPgn = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try { setPgn(await file.text()); setTitle(file.name.replace(/\.pgn$/i, "") || "Uploaded PGN Game"); setError(""); }
    catch { setError("Could not read the selected PGN file."); }
    finally { event.target.value = ""; }
  };

  const askCoachOnGame = async () => {
    if (!analysis) return;
    setLoading(true); setError("");
    try {
      const { data } = await api.post("/agent/ask", {
        goal: "Analyze my latest saved games and this game summary, check opening statistics for the final position, and recommend 3 focused training exercises.",
        context: { summary: analysis.summary, finalFen: analysis.moveAnalysis[analysis.moveAnalysis.length - 1]?.fen },
      });
      setAgentResult(data);
    } catch (err) { setError(getApiErrorMessage(err, "The coaching request failed. Please try again.")); }
    finally { setLoading(false); }
  };

  const graphPoints = analysis && (analysis.evaluationGraph || analysis.moveAnalysis.map((move) => ({
    ply: move.ply,
    evaluationCp: move.evaluationCp,
    mateIn: move.mateIn,
  })));
  const advancedReviewReady = Boolean(analysis?.evaluationGraph && analysis.moveAnalysis.every((move) => Array.isArray(move.candidateMoves) && move.accuracy != null));
  const moveAtSelectedPly = analysis?.moveAnalysis.find((move) => move.ply === selectedPly);
  const selectedMovePosition = selectedPly === 0 ? analysis?.moveAnalysis[0]?.fenBefore : moveAtSelectedPly?.fen;
  const boardFen = openingPreviewFen || selectedMovePosition;
  const tacticalAlerts = useMemo(() => boardFen ? findTacticalMotifs(boardFen) : [], [boardFen]);
  const boardColors = getBoardTheme(boardTheme);
  const selectedGraphPoint = graphPoints?.find((point) => point.ply === selectedPly);
  const sideToMove = boardFen ? new Chess(boardFen).turn() : "w";
  const mateThreat = selectedGraphPoint?.mateIn != null && Math.sign(selectedGraphPoint.mateIn) === (sideToMove === "w" ? 1 : -1)
    ? [{ title: "Forced mate threat", detail: `Stockfish sees mate in ${Math.abs(selectedGraphPoint.mateIn)} for the side to move at this analyzed position.` }]
    : [];
  const positionAlerts = [...tacticalAlerts, ...mateThreat];
  const exploreOpening = async () => {
    if (!boardFen) return;
    setOpeningLoading(true); setOpeningError(""); setOpening(null); setOpeningPreviewFen("");
    try { const { data } = await api.post("/chess/opening-explorer", { fen: boardFen }); setOpening(data); }
    catch (err) { setOpeningError(getApiErrorMessage(err, "Could not load Lichess opening data.")); }
    finally { setOpeningLoading(false); }
  };
  const previewContinuation = async (san) => {
    try {
      const next = new Chess(boardFen); next.move(san); const nextFen = next.fen();
      setOpeningPreviewFen(nextFen); setOpeningLoading(true); setOpeningError("");
      const { data } = await api.post("/chess/opening-explorer", { fen: nextFen }); setOpening(data);
    } catch (err) { setOpeningError(getApiErrorMessage(err, "That continuation could not be explored right now.")); }
    finally { setOpeningLoading(false); }
  };
  const saveOpeningToRepertoire = () => {
    if (!opening || !boardFen) return;
    const item = { id: `${opening.eco}-${boardFen}`, name: opening.openingName, eco: opening.eco, fen: boardFen, savedAt: new Date().toISOString() };
    const next = [item, ...repertoire.filter((entry) => entry.id !== item.id)].slice(0, 30);
    setRepertoire(next); localStorage.setItem("chessmind-repertoire", JSON.stringify(next));
  };
  const removeFromRepertoire = (id) => {
    const next = repertoire.filter((item) => item.id !== id);
    setRepertoire(next); localStorage.setItem("chessmind-repertoire", JSON.stringify(next));
  };
  const downloadReport = () => {
    if (!analysis) return;
    const lines = [`# ${title}`, "", `- Opening: ${analysis.summary.openingName || "Unknown"}`, `- Result: ${analysis.summary.playerResult || analysis.summary.result || "Unknown"}`, `- Accuracy: ${analysis.summary.gameAccuracy ?? "—"}%`, `- White / Black accuracy: ${analysis.summary.whiteAccuracy ?? "—"}% / ${analysis.summary.blackAccuracy ?? "—"}%`, `- Blunders: ${analysis.summary.blunders} · Mistakes: ${analysis.summary.mistakes} · Inaccuracies: ${analysis.summary.inaccuracies}`, "", "## Move analysis", "", "| Ply | Move | Classification | Eval (White) | Loss (cp) | Best alternative |", "|---:|---|---|---:|---:|---|"];
    analysis.moveAnalysis.forEach((move) => lines.push(`| ${move.ply} | ${move.color === "w" ? "White" : "Black"} ${move.move} | ${move.classification} | ${formatEval(move.evaluationCp, move.mateIn)} | ${move.lossCp ?? "—"} | ${move.bestAlternative || "—"} |`));
    lines.push("", "## PGN", "", pgn);
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/markdown" })); const link = document.createElement("a"); link.href = url; link.download = `${title.replace(/[^a-z0-9-_]+/gi, "-")}-analysis.md`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const openRepertoireEntry = async (item) => {
    setSelectedPly(0); setOpeningPreviewFen(item.fen); setOpeningLoading(true); setOpeningError("");
    try { const { data } = await api.post("/chess/opening-explorer", { fen: item.fen }); setOpening(data); }
    catch (err) { setOpeningError(getApiErrorMessage(err, "Could not reload this repertoire position.")); }
    finally { setOpeningLoading(false); }
  };
  return (
    <main className="min-h-[calc(100vh-4rem)] bg-[#0b1111] px-4 py-7 text-[#edf3ee] sm:px-7 lg:px-10">
      <div className="mx-auto max-w-[1440px]">
        <header className="mb-6 border-b border-white/[.08] pb-5"><p className="text-[11px] font-semibold uppercase tracking-[.24em] text-emerald-300">CHESSMIND REVIEW</p><h1 className="mt-2 text-3xl font-semibold tracking-[-.04em] sm:text-4xl">Understand every <span className="text-[#80918b]">turn.</span></h1><p className="mt-2 text-sm text-[#91a09a]">Stockfish evaluations, move quality and a position-by-position game review.</p></header>
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(300px,.48fr)]">
          <section className="space-y-5">
            <div className="rounded-[24px] border border-white/[.09] bg-[#111a18] p-4 sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-medium">PGN game</h2><p className="mt-1 text-xs text-[#85928c]">Paste notation or upload a .pgn file.</p></div><input ref={fileInput} type="file" accept=".pgn,application/x-chess-pgn,text/plain" className="hidden" onChange={uploadPgn}/><button onClick={() => fileInput.current?.click()} className="rounded-xl border border-white/10 px-3 py-2 text-xs text-[#c4d0c8] hover:bg-white/[.06]">Upload PGN file</button></div>
              <input value={title} onChange={(event) => setTitle(event.target.value)} className="mb-3 w-full rounded-xl border border-white/[.09] bg-[#0b1111] p-3 text-sm outline-none focus:border-emerald-300/40" placeholder="Game title" aria-label="Game title"/>
              <textarea rows={6} value={pgn} onChange={(event) => setPgn(event.target.value)} className="w-full rounded-xl border border-white/[.09] bg-[#0b1111] p-3 font-mono text-xs leading-relaxed text-[#d4ded7] outline-none focus:border-emerald-300/40" aria-label="PGN notation" placeholder="Paste PGN notation here…"/>
              <div className="mt-3 flex flex-wrap items-center gap-3"><label className="text-xs text-[#9aa89f]">My side <select value={playerColor} onChange={(e) => setPlayerColor(e.target.value)} className="ml-2 rounded-lg border border-white/10 bg-[#0b1111] px-2 py-2"><option value="auto">Auto-detect</option><option value="w">White</option><option value="b">Black</option><option value="unknown">Unknown</option></select></label><button onClick={runAnalysis} disabled={loading || !pgn.trim()} className="rounded-xl bg-[#45c994] px-4 py-3 text-sm font-semibold text-[#092018] transition hover:bg-[#63d9aa] disabled:cursor-wait disabled:opacity-60">{loading ? "Stockfish is analyzing…" : "Analyze game with Stockfish ↗"}</button>{analysis&&<button onClick={downloadReport} className="rounded-xl border border-emerald-300/20 px-4 py-3 text-sm text-emerald-100">Download report</button>}{analysis&&<button onClick={askCoachOnGame} disabled={loading} className="rounded-xl border border-sky-300/20 bg-sky-300/[.06] px-4 py-3 text-sm text-sky-100 hover:bg-sky-300/[.12] disabled:opacity-50">Get AI coaching plan</button>}{loading&&<span role="status" className="text-xs text-[#9aa89f]">Analyzing up to 120 half-moves with Stockfish. This can take a few minutes.</span>}</div>
              {error&&<div role="alert" className="mt-4 rounded-xl border border-rose-300/20 bg-rose-300/[.07] p-3 text-sm text-rose-200">{error}</div>}
            </div>
            {analysis&&<>
              <div className="rounded-[24px] border border-white/[.09] bg-[#111a18] p-4 sm:p-5">
                <div className="mb-4 flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-medium">Game accuracy</h2><p className="mt-1 text-xs text-[#85928c]">A transparent estimate derived from Stockfish centipawn loss, not an official rating.</p></div><div className="rounded-xl border border-emerald-300/20 bg-emerald-300/[.06] px-4 py-2 text-center"><div className="text-[10px] uppercase tracking-wider text-[#90a198]">Combined</div><strong className="text-2xl text-emerald-200">{analysis.summary.gameAccuracy == null ? "—" : `${analysis.summary.gameAccuracy}%`}</strong></div></div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4"><div className="rounded-xl bg-white/[.035] p-3"><div className="text-[10px] uppercase text-[#85928c]">White</div><strong className="text-xl">{analysis.summary.whiteAccuracy == null ? "—" : `${analysis.summary.whiteAccuracy}%`}</strong></div><div className="rounded-xl bg-white/[.035] p-3"><div className="text-[10px] uppercase text-[#85928c]">Black</div><strong className="text-xl">{analysis.summary.blackAccuracy == null ? "—" : `${analysis.summary.blackAccuracy}%`}</strong></div><div className="rounded-xl bg-rose-300/[.05] p-3"><div className="text-[10px] uppercase text-[#85928c]">Blunders / mistakes</div><strong className="text-xl text-rose-200">{analysis.summary.blunders} <span className="text-[#84928b]">/</span> {analysis.summary.mistakes}</strong></div><div className="rounded-xl bg-fuchsia-300/[.05] p-3"><div className="text-[10px] uppercase text-[#85928c]">Brilliant moves</div><strong className="text-xl text-fuchsia-200">{analysis.summary.brilliantMoves ?? "—"}</strong></div></div>
                <p className="mt-3 text-[10px] leading-relaxed text-[#75837c]">{analysis.summary.accuracyMethod || "Accuracy values require the latest analysis API."} Brilliant is a conservative engine-approved sacrifice heuristic; review the line yourself.</p>
                {!advancedReviewReady&&<div role="status" className="mt-3 rounded-xl border border-amber-300/15 bg-amber-300/[.04] px-3 py-2 text-xs text-amber-100">The API is still returning its previous analysis format. Engine candidate comparisons and accuracy metrics appear after the backend redeploy completes.</div>}
                {analysis.summary.truncated&&<p className="mt-3 text-xs text-amber-200">Analyzed {analysis.summary.analyzedPlies} of {analysis.summary.totalPlies} plies due to the game analysis limit.</p>}
                <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#9aa89f]"><span>{analysis.summary.totalMoves} moves</span><span>{analysis.summary.analyzedPlies}/{analysis.summary.totalPlies} plies analyzed</span><span className="text-sky-200">Inaccuracies: {analysis.summary.inaccuracies}</span><span className="text-emerald-200">Good: {analysis.moveAnalysis.filter((move) => move.classification === "Good").length}</span></div>
                <EvaluationGraph points={graphPoints} selectedPly={selectedPly} onSelect={(ply) => { setSelectedPly(ply); setOpeningPreviewFen(""); setOpening(null); }}/>
                {moveAtSelectedPly&&<div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-300/15 bg-amber-300/[.04] px-3 py-2 text-xs text-[#c8d3cc]"><span className="text-amber-200">Graph selection: ply {moveAtSelectedPly.ply} · {moveAtSelectedPly.color === "w" ? "White" : "Black"} {moveAtSelectedPly.move}</span><span>Eval {formatEval(moveAtSelectedPly.evaluationCp, moveAtSelectedPly.mateIn)}</span><button className="ml-auto text-emerald-200 underline" onClick={() => document.getElementById(`review-move-${selectedPly}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}>Review move</button></div>}
                {boardFen&&<div className="mt-4 grid gap-4 lg:grid-cols-[minmax(260px,.85fr)_minmax(0,1.15fr)]">
                  <section className="rounded-2xl border border-white/[.08] bg-[#0b1111] p-3"><div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-medium">Position preview</h3><span className="font-mono text-[10px] text-[#82918a]">{new Chess(boardFen).turn() === "w" ? "White" : "Black"} to move</span></div><div className="mx-auto max-w-[420px] rounded-[3px] bg-[#211e1d] p-1"><Chessboard position={boardFen} boardWidth={352} arePiecesDraggable={false} customDarkSquareStyle={boardColors.dark} customLightSquareStyle={boardColors.light} customBoardStyle={{ borderRadius: "2px" }} /></div><button onClick={exploreOpening} disabled={openingLoading} className="mt-3 w-full rounded-xl border border-emerald-300/20 bg-emerald-300/[.06] px-3 py-2 text-xs text-emerald-100 hover:bg-emerald-300/[.12] disabled:opacity-50">{openingLoading ? "Checking Lichess database…" : "Recognize opening & explore ↗"}</button><p className="mt-2 break-all font-mono text-[9px] text-[#718078]">{boardFen}</p></section>
                  <div className="space-y-3">
                    <section className="rounded-2xl border border-white/[.08] bg-[#0b1111] p-4"><div className="flex items-center justify-between gap-2"><div><h3 className="text-sm font-medium">Tactical scan</h3><p className="mt-1 text-[10px] text-[#82918a]">Legal move and attack map motifs · verify exchanges yourself.</p></div><span className="text-[10px] text-[#738078]">{positionAlerts.length} alert{positionAlerts.length === 1 ? "" : "s"}</span></div>{positionAlerts.length ? <div className="mt-3 space-y-2">{positionAlerts.map((alert) => <div key={`${alert.title}-${alert.detail}`} className="rounded-xl border border-amber-300/10 bg-amber-300/[.045] p-3"><div className="text-xs font-medium text-amber-100">{alert.title}</div><p className="mt-1 text-[11px] text-[#c2cec7]">{alert.detail}</p></div>)}</div> : <p className="mt-3 rounded-xl bg-white/[.035] p-3 text-xs text-[#98a69e]">No obvious loose pieces, forks, pins, skewers, discovered attacks or mate threats were detected.</p>}</section>
                    <section className="rounded-2xl border border-white/[.08] bg-[#0b1111] p-4"><div className="flex items-center justify-between gap-2"><div><h3 className="text-sm font-medium">Opening explorer</h3><p className="mt-1 text-[10px] text-[#82918a]">Master game statistics from the Lichess Opening Explorer.</p></div>{opening&&<button onClick={saveOpeningToRepertoire} className="rounded-lg border border-emerald-300/20 px-2.5 py-1.5 text-[10px] text-emerald-100">Save to repertoire</button>}</div>{openingError&&<p role="alert" className="mt-3 text-xs text-rose-200">{openingError}</p>}{opening&&<><div className="mt-3 flex items-baseline gap-2"><strong className="text-sm text-emerald-100">{opening.openingName}</strong><span className="font-mono text-[10px] text-[#82918a]">{opening.eco}</span></div><p className="mt-1 text-[10px] text-[#9aa79f]">{opening.totalGames.toLocaleString()} master games · White {opening.whiteWinRatePct}% · Draw {opening.drawRatePct}% · Black {opening.blackWinRatePct}%</p>{opening.topContinuations.length>0&&<div className="mt-3 space-y-1">{opening.topContinuations.map((line) => <button key={line.san} onClick={() => previewContinuation(line.san)} className="flex w-full items-center justify-between rounded-lg bg-white/[.035] px-3 py-2 text-left text-[11px] hover:bg-white/[.07]"><span className="font-mono text-emerald-100">{line.san}</span><span className="text-[#96a49c]">{line.games.toLocaleString()} games · W/D/L {line.whiteWins}/{line.draws}/{line.blackWins}</span></button>)}</div>}</>}</section>
                  </div>
                </div>}
                <div className="mt-4 text-[10px] text-[#75837c]">{analysis.summary.source} · evaluations shown from White's perspective</div>
              </div>
              <div className="rounded-[24px] border border-white/[.09] bg-[#111a18] p-4 sm:p-5"><div className="mb-3"><h2 className="text-lg font-medium">Move-by-move review</h2><p className="mt-1 text-xs text-[#85928c]">Open a move for its principal variation, best-move reasoning and candidate comparison.</p></div><div className="space-y-2">{analysis.moveAnalysis.map((move) => <div id={`review-move-${move.ply}`} key={move.ply}><MoveReview move={move} index={move.ply} onSelect={(ply) => { setSelectedPly(ply); setOpeningPreviewFen(""); }}/></div>)}</div></div>
            </>}
          </section>
          <aside className="space-y-5"><div className="rounded-[24px] border border-white/[.09] bg-[#111a18] p-5"><p className="text-[11px] font-semibold uppercase tracking-[.2em] text-[#83938c]">How labels work</p><h2 className="mt-1 text-lg font-medium">Engine-backed review</h2><p className="mt-2 text-xs leading-relaxed text-[#85928c]">Each move is compared with Stockfish's evaluation before and after it. Losses of 50, 100 and 300 centipawns mark an inaccuracy, mistake and blunder. The graph tracks White's actual engine score at each position.</p><div className="mt-4 space-y-2 text-xs">{[["Brilliant", "Top engine move, ≤10 cp loss, and the moved piece can be captured."], ["Good", "Less than 50 cp lost."], ["Inaccuracy", "50–99 cp lost."], ["Mistake", "100–299 cp lost."], ["Blunder", "300+ cp lost." ]].map(([label, text])=><div key={label} className="flex gap-2"><span className={`shrink-0 rounded-md border px-2 py-1 ${classificationStyle[label]}`}>{label}</span><span className="pt-1 text-[#9aa79f]">{text}</span></div>)}</div><p className="mt-4 text-[10px] leading-relaxed text-[#75837c]">Classification depends on the selected engine depth and time. Brilliant detection is a conservative heuristic, not a formal chess standard.</p></div>
          <div className="rounded-[24px] border border-white/[.09] bg-[#111a18] p-5"><p className="text-[11px] font-semibold uppercase tracking-[.2em] text-[#83938c]">Your saved lines</p><h2 className="mt-1 text-lg font-medium">Opening repertoire</h2><p className="mt-1 text-[10px] text-[#82918a]">Saved in this browser on this device.</p>{repertoire.length ? <div className="mt-3 space-y-2">{repertoire.map((item) => <div key={item.id} className="flex items-center gap-2 rounded-xl bg-white/[.035] p-2.5"><button onClick={() => openRepertoireEntry(item)} className="min-w-0 flex-1 text-left"><span className="block truncate text-xs text-emerald-100">{item.name}</span><span className="font-mono text-[10px] text-[#82918a]">{item.eco}</span></button><button aria-label={`Remove ${item.name}`} onClick={() => removeFromRepertoire(item.id)} className="rounded-lg px-2 py-1 text-xs text-rose-200 hover:bg-rose-300/10">Remove</button></div>)}</div> : <p className="mt-3 text-xs text-[#89978f]">Explore a position and save its recognized opening here.</p>}</div>{agentResult&&<AgentTracePanel result={agentResult} loading={loading}/>}</aside>
        </div>
      </div>
    </main>
  );
}

export default function AnalysisPage() {
  return <AnalysisRenderBoundary><AnalysisPageContent /></AnalysisRenderBoundary>;
}
