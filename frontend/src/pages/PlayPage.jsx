import { useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Chessboard } from "react-chessboard";
import api from "../api/client";
import AgentTracePanel from "../components/AgentTracePanel";
import { getApiErrorMessage } from "../api/errors";

const fmtScore = (cp, mate) => mate !== null && mate !== undefined
  ? `M${Math.abs(mate)}`
  : cp == null ? "—" : `${cp > 0 ? "+" : ""}${(cp / 100).toFixed(2)}`;
const START_FEN = new Chess().fen();
const makeMoveRecord = (move) => ({
  from: move.from,
  to: move.to,
  promotion: move.promotion,
  san: move.san,
  color: move.color,
});
const replayPosition = (initialFen, moves, ply) => {
  const replay = new Chess(initialFen);
  moves.slice(0, ply).forEach((move) => replay.move({
    from: move.from,
    to: move.to,
    ...(move.promotion ? { promotion: move.promotion } : {}),
  }));
  return replay;
};

export default function PlayPage() {
  const [game, setGame] = useState(() => new Chess());
  const [fenText, setFenText] = useState(() => new Chess().fen());
  const [initialFen, setInitialFen] = useState(START_FEN);
  const [moveHistory, setMoveHistory] = useState([]);
  const [cursor, setCursor] = useState(0);
  const [orientation, setOrientation] = useState("white");
  const [depth, setDepth] = useState(12);
  const [thinkTimeMs, setThinkTimeMs] = useState(3000);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [difficulty, setDifficulty] = useState("medium");
  const [positionAnalysis, setPositionAnalysis] = useState(null);
  const [analyzedFen, setAnalyzedFen] = useState("");
  const [positionLoading, setPositionLoading] = useState(false);
  const [status, setStatus] = useState("Ready to play · White to move");
  const [agentResult, setAgentResult] = useState(null);
  const [agentLoading, setAgentLoading] = useState(false);
  const [aiThinking, setAiThinking] = useState(false);
  const [pgnLoading, setPgnLoading] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(null);
  const [boardWidth, setBoardWidth] = useState(480);
  const boardWrap = useRef(null);
  const pgnInput = useRef(null);
  const requestId = useRef(0);
  const playRequestId = useRef(0);
  const [analysisStartedAt, setAnalysisStartedAt] = useState(0);

  useEffect(() => {
    if (!boardWrap.current) return undefined;
    const observer = new ResizeObserver(([entry]) => setBoardWidth(Math.max(260, Math.min(520, Math.floor(entry.contentRect.width)))));
    observer.observe(boardWrap.current);
    return () => observer.disconnect();
  }, []);

  const validMoves = useMemo(() => selected ? game.moves({ square: selected, verbose: true }) : [], [game, selected]);
  const squareStyles = useMemo(() => {
    const styles = {};
    const last = moveHistory[cursor - 1];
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
  }, [game, selected, validMoves, moveHistory, cursor]);

  const arrows = useMemo(() => (positionAnalysis?.variations || []).slice(0, 3)
    .filter((line) => line.bestMoveUci?.length >= 4)
    .map((line, index) => [line.bestMoveUci.slice(0, 2), line.bestMoveUci.slice(2, 4), ["#f8c14e", "#42c9a0", "#7c9cff"][index]]), [positionAnalysis]);

  const analyzePosition = async (fen, { updateBoard = false } = {}) => {
    const thisRequest = ++requestId.current;
    const thisDepth = depth;
    const thisThinkTimeMs = thinkTimeMs;
    setPositionLoading(true);
    setAnalysisStartedAt(Date.now());
    setElapsedMs(0);
    setPositionAnalysis(null);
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
      const { data } = await api.post("/chess/analyze-position", {
        fen: cleanFen,
        depth: thisDepth,
        multiPv: 3,
        thinkTimeMs: thisThinkTimeMs,
      });
      if (thisRequest === requestId.current) {
        setPositionAnalysis(data);
        setAnalyzedFen(`${cleanFen}|${thisDepth}|${thisThinkTimeMs}`);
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

  const analyzeFen = () => {
    try {
      const position = new Chess(fenText.trim());
      const cleanFen = position.fen();
      cancelAnalysis();
      playRequestId.current += 1;
      setAiThinking(false);
      setInitialFen(cleanFen);
      setMoveHistory([]);
      setCursor(0);
      setGame(position);
      setFenText(cleanFen);
      setSelected(null);
      setPositionAnalysis(null);
      setAnalyzedFen("");
      setAgentResult(null);
      setStatus("FEN position loaded · ready to analyze");
    } catch {
      setError("Enter a valid FEN position before analyzing.");
    }
  };

  useEffect(() => {
    const fen = game.fen();
    const analysisKey = `${fen}|${depth}|${thinkTimeMs}`;
    if (analysisKey === analyzedFen || aiThinking) return undefined;
    const timer = setTimeout(() => analyzePosition(fen), 180);
    return () => clearTimeout(timer);
  }, [game, analyzedFen, depth, thinkTimeMs, aiThinking]);

  useEffect(() => {
    if (!positionLoading || !analysisStartedAt) return undefined;
    const timer = setInterval(() => setElapsedMs(Date.now() - analysisStartedAt), 100);
    return () => clearInterval(timer);
  }, [positionLoading, analysisStartedAt]);

  const cancelAnalysis = () => {
    requestId.current += 1;
    setPositionLoading(false);
    setAnalysisStartedAt(0);
  };

  const navigateTo = (ply) => {
    const target = Math.max(0, Math.min(moveHistory.length, ply));
    cancelAnalysis();
    playRequestId.current += 1;
    setAiThinking(false);
    const next = replayPosition(initialFen, moveHistory, target);
    setCursor(target);
    setGame(next);
    setFenText(next.fen());
    setSelected(null);
    setPositionAnalysis(null);
    setAnalyzedFen("");
    setStatus(target === moveHistory.length ? "Latest position" : `Reviewing move ${target} of ${moveHistory.length}`);
  };

  const undoMove = () => navigateTo(cursor - 1);
  const redoMove = () => navigateTo(cursor + 1);

  const restartGame = () => {
    cancelAnalysis();
    playRequestId.current += 1;
    setAiThinking(false);
    const next = new Chess(initialFen);
    setMoveHistory([]);
    setCursor(0);
    setGame(next);
    setFenText(next.fen());
    setSelected(null);
    setPositionAnalysis(null);
    setAnalyzedFen("");
    setAgentResult(null);
    setStatus(`Game restarted · ${next.turn() === "w" ? "White" : "Black"} to move`);
    setError("");
  };

  const startNewGame = () => {
    cancelAnalysis();
    const next = new Chess();
    setInitialFen(next.fen());
    setOrientation("white");
    setGame(next);
    setFenText(next.fen());
    setMoveHistory([]);
    setCursor(0);
    setSelected(null);
    setPositionAnalysis(null);
    setAnalyzedFen("");
    setAgentResult(null);
    setStatus("New game · White to move");
    setError("");
    setAiThinking(false);
    playRequestId.current += 1;
  };

  const onPgnFile = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setPgnLoading(true);
    setError("");
    try {
      const pgn = await file.text();
      const imported = new Chess();
      imported.loadPgn(pgn);
      const fenHeader = pgn.match(/^\[FEN\s+"([^"]+)"\]/im)?.[1];
      const start = fenHeader ? new Chess(fenHeader).fen() : START_FEN;
      const replay = new Chess(start);
      const moves = imported.history({ verbose: true }).map((move) => {
        const applied = replay.move({ from: move.from, to: move.to, ...(move.promotion ? { promotion: move.promotion } : {}) });
        return makeMoveRecord(applied);
      });
      setInitialFen(start);
      cancelAnalysis();
      setMoveHistory(moves);
      setCursor(moves.length);
      setGame(replay);
      setFenText(replay.fen());
      setSelected(null);
      setPositionAnalysis(null);
      setAnalyzedFen("");
      setAgentResult(null);
      setStatus(`PGN loaded · ${moves.length} half-moves`);
      playRequestId.current += 1;
      setAiThinking(false);
    } catch (err) {
      setError(`Could not read this PGN: ${err.message || "check the file format"}`);
    } finally {
      setPgnLoading(false);
      event.target.value = "";
    }
  };

  const exportPgn = () => {
    try {
      const exportGame = replayPosition(initialFen, moveHistory, cursor);
      exportGame.header("Event", "ChessMind AI Game");
      const pgn = exportGame.pgn({ maxWidth: 80 });
      const url = URL.createObjectURL(new Blob([pgn], { type: "application/x-chess-pgn" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "chessmind-game.pgn";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(getApiErrorMessage(err, "Could not export this game as PGN."));
    }
  };

  const applyHumanMove = async (from, to) => {
    if (aiThinking) return false;
    const nextGame = new Chess(game.fen());
    let move;
    try { move = nextGame.move({ from, to, promotion: "q" }); } catch { return false; }
    if (!move) return false;
    const movesAfterHuman = [...moveHistory.slice(0, cursor), makeMoveRecord(move)];
    cancelAnalysis();
    const playRequest = ++playRequestId.current;
    setMoveHistory(movesAfterHuman);
    setCursor(movesAfterHuman.length);
    setGame(nextGame);
    setFenText(nextGame.fen());
    setSelected(null);
    setPositionAnalysis(null);
    setAnalyzedFen("");
    setStatus(nextGame.isGameOver() ? "Game complete" : "Stockfish is thinking…");
    setError("");
    if (nextGame.isGameOver()) return true;
    setAiThinking(true);
    try {
      const { data } = await api.post("/chess/ai-move", {
        fen: nextGame.fen(),
        difficulty,
        depth,
        thinkTimeMs,
      });
      if (data.fen && playRequest === playRequestId.current) {
        const aiGame = new Chess(nextGame.fen());
        const aiMove = data.from && data.to
          ? aiGame.move({ from: data.from, to: data.to, ...(data.promotion ? { promotion: data.promotion } : {}) })
          : null;
        const serverPosition = new Chess(data.fen);
        if (aiMove) {
          const completeHistory = [...movesAfterHuman, makeMoveRecord(aiMove)];
          setMoveHistory(completeHistory);
          setCursor(completeHistory.length);
        }
        setGame(serverPosition);
        setFenText(serverPosition.fen());
        setStatus(serverPosition.isGameOver() ? "Game complete" : `ChessMind played ${data.move} · Your turn`);
      }
    } catch (err) {
      if (playRequest === playRequestId.current) {
        setStatus("Engine move unavailable");
        setError(getApiErrorMessage(err, "The chess move request failed."));
      }
    } finally { if (playRequest === playRequestId.current) setAiThinking(false); }
    return true;
  };

  const onSquareClick = (square) => {
    if (aiThinking) return;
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

  const reset = startNewGame;

  const evalCp = positionAnalysis?.evaluationCp;
  const evalPct = evalCp == null ? 50 : 50 + 48 * Math.tanh(evalCp / 450);
  const turnLabel = game.turn() === "w" ? "White to move" : "Black to move";
  const startsBlack = new Chess(initialFen).turn() === "b";
  const firstMoveNumber = Number(initialFen.split(/\s+/)[5]) || 1;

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
            <div className="flex flex-wrap items-center gap-2 border-b border-white/[.07] px-4 py-3 sm:px-6">
              <button onClick={() => navigateTo(0)} disabled={cursor === 0 || aiThinking} aria-label="Go to first move" className="rounded-lg border border-white/10 px-2.5 py-2 text-xs text-[#aab7b0] hover:bg-white/[.06] disabled:opacity-35">|◀</button>
              <button onClick={undoMove} disabled={cursor === 0 || aiThinking} aria-label="Undo move" className="rounded-lg border border-white/10 px-3 py-2 text-xs text-[#aab7b0] hover:bg-white/[.06] disabled:opacity-35">↶ Undo</button>
              <button onClick={redoMove} disabled={cursor >= moveHistory.length || aiThinking} aria-label="Redo move" className="rounded-lg border border-white/10 px-3 py-2 text-xs text-[#aab7b0] hover:bg-white/[.06] disabled:opacity-35">↷ Redo</button>
              <button onClick={() => navigateTo(moveHistory.length)} disabled={cursor >= moveHistory.length || aiThinking} aria-label="Go to latest move" className="rounded-lg border border-white/10 px-2.5 py-2 text-xs text-[#aab7b0] hover:bg-white/[.06] disabled:opacity-35">▶|</button>
              <button onClick={restartGame} disabled={aiThinking} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-[#aab7b0] hover:bg-white/[.06] disabled:opacity-35">Restart</button>
              <button onClick={() => setOrientation((side) => side === "white" ? "black" : "white")} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-[#aab7b0] hover:bg-white/[.06]">Flip board</button>
              <span className="mx-1 hidden h-5 w-px bg-white/10 sm:block" />
              <input ref={pgnInput} type="file" accept=".pgn,application/x-chess-pgn,text/plain" className="hidden" onChange={onPgnFile} />
              <button onClick={() => pgnInput.current?.click()} disabled={pgnLoading || aiThinking} className="rounded-lg border border-emerald-300/20 bg-emerald-300/[.06] px-3 py-2 text-xs text-emerald-100 hover:bg-emerald-300/[.12] disabled:opacity-40">{pgnLoading ? "Loading PGN…" : "Upload PGN"}</button>
              <button onClick={exportPgn} disabled={cursor === 0} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-[#aab7b0] hover:bg-white/[.06] disabled:opacity-35">Export PGN</button>
            </div>
            <div className="grid gap-0 lg:grid-cols-[54px_minmax(0,1fr)]">
              <div className="hidden items-center justify-center py-6 lg:flex"><div className="relative h-full min-h-[360px] w-3 overflow-hidden rounded-full bg-[#dce2dd] shadow-inner"><div className="absolute bottom-0 w-full bg-[#38bd8b] transition-[height] duration-500" style={{height:`${evalPct}%`}}/><span className="absolute -bottom-6 left-1/2 -translate-x-1/2 text-[9px] text-[#80918b]">W</span><span className="absolute -top-5 left-1/2 -translate-x-1/2 text-[9px] text-[#80918b]">B</span></div></div>
              <div className="min-w-0 p-4 sm:p-6">
                <div ref={boardWrap} className="mx-auto w-full max-w-[520px] overflow-hidden rounded-xl shadow-[0_18px_55px_rgba(0,0,0,.4)]">
                  <Chessboard position={game.fen()} boardWidth={boardWidth} boardOrientation={orientation} arePiecesDraggable={!aiThinking} onPieceDrop={onDrop} onSquareClick={onSquareClick} customArrows={arrows} customSquareStyles={squareStyles} customDarkSquareStyle={{backgroundColor:"#54786c"}} customLightSquareStyle={{backgroundColor:"#dce7d8"}} customBoardStyle={{borderRadius:"10px"}} animationDuration={180} />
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
              <div className="mt-4 grid grid-cols-2 gap-2">
                <label className="rounded-xl border border-white/[.07] bg-white/[.025] px-3 py-2"><span className="block text-[9px] uppercase tracking-[.16em] text-[#81908a]">Search depth</span><select value={depth} onChange={(event)=>setDepth(Number(event.target.value))} className="mt-1 w-full bg-transparent text-xs text-[#e1e9e3] outline-none"><option className="bg-[#111a18]" value={8}>Depth 8 · quick</option><option className="bg-[#111a18]" value={10}>Depth 10</option><option className="bg-[#111a18]" value={12}>Depth 12 · balanced</option><option className="bg-[#111a18]" value={14}>Depth 14</option><option className="bg-[#111a18]" value={16}>Depth 16</option><option className="bg-[#111a18]" value={18}>Depth 18</option><option className="bg-[#111a18]" value={20}>Depth 20 · deep</option></select></label>
                <label className="rounded-xl border border-white/[.07] bg-white/[.025] px-3 py-2"><span className="block text-[9px] uppercase tracking-[.16em] text-[#81908a]">Think time</span><select value={thinkTimeMs} onChange={(event)=>setThinkTimeMs(Number(event.target.value))} className="mt-1 w-full bg-transparent text-xs text-[#e1e9e3] outline-none"><option className="bg-[#111a18]" value={1000}>1 second</option><option className="bg-[#111a18]" value={2000}>2 seconds</option><option className="bg-[#111a18]" value={3000}>3 seconds</option><option className="bg-[#111a18]" value={5000}>5 seconds</option><option className="bg-[#111a18]" value={8000}>8 seconds</option><option className="bg-[#111a18]" value={10000}>10 seconds</option></select></label>
              </div>
              {positionLoading&&<div className="mt-4" role="progressbar" aria-label="Stockfish analysis in progress" aria-valuetext={`Analyzing for ${(elapsedMs/1000).toFixed(1)} seconds`}><div className="h-1.5 overflow-hidden rounded-full bg-white/[.08]"><div className="h-full w-1/3 rounded-full bg-emerald-300 animate-pulse"/></div><div className="mt-2 flex justify-between text-[10px] text-[#82918b]"><span>Stockfish searching · {(elapsedMs/1000).toFixed(1)}s</span><span>Depth ≤ {depth} · {thinkTimeMs/1000}s cap</span></div></div>}
              <div className="mt-5 flex items-end justify-between"><div className="text-5xl font-semibold tracking-[-.06em]">{fmtScore(evalCp, positionAnalysis?.mateIn)}<span className="ml-2 text-sm font-normal tracking-normal text-[#82908a]">{positionAnalysis?.mateIn != null ? "mate" : "pawns"}</span></div><div className="pb-1 text-right"><div className="text-sm font-medium text-emerald-200">{positionAnalysis?.bestMove || "—"}</div><div className="mt-1 text-[10px] uppercase tracking-widest text-[#82908a]">Best move</div></div></div>
              <div className="mt-5 h-2 overflow-hidden rounded-full bg-[#dce2dd]"><div className="h-full rounded-full bg-[#38bd8b] transition-all duration-500" style={{width:`${evalPct}%`}}/></div>
              <div className="mt-5 border-t border-white/[.07] pt-4"><div className="mb-3 flex items-center justify-between"><span className="text-sm font-medium">Candidate lines</span><span className="text-[10px] uppercase tracking-widest text-[#778780]">Up to 3 lines</span></div>
                {(positionAnalysis?.variations || []).slice(0,3).map((line,index)=><div key={line.multipv} className="mb-2 flex items-center gap-3 rounded-xl bg-white/[.035] px-3 py-2.5"><span className="h-2 w-2 rounded-full" style={{backgroundColor:["#f8c14e","#42c9a0","#7c9cff"][index]}}/><span className="w-5 text-xs text-[#74827c]">{line.multipv}.</span><span className="min-w-12 text-sm font-semibold">{line.bestMove || "—"}</span><span className="truncate text-xs text-[#85928c]">{(line.principalVariation || []).slice(0,5).join(" ")}</span><span className="ml-auto text-xs tabular-nums text-[#c5d0c9]">{fmtScore(line.evaluationCp,line.mateIn)}</span></div>)}
                {!positionAnalysis && <p className="rounded-xl bg-white/[.035] px-3 py-4 text-xs text-[#7f8d86]">{positionLoading ? "Stockfish is calculating real candidate lines…" : "Make a move or load a FEN to see engine lines."}</p>}
                <div className="mt-3 flex items-center gap-2 text-[10px] text-[#78867f]"><span className="text-amber-300">↗</span>Best line <span className="text-emerald-300">↗</span>Alternative 2 <span className="text-indigo-300">↗</span>Alternative 3 · arrows on board</div>
              </div>
            </section>

            <section className="rounded-[26px] border border-white/[.09] bg-[#111a18] p-5 shadow-[0_18px_55px_rgba(0,0,0,.16)] sm:p-6">
              <div className="mb-4 flex items-center justify-between"><div><p className="text-[11px] font-semibold uppercase tracking-[.2em] text-[#83938c]">Game notation</p><h2 className="mt-1 text-lg font-medium">Move history</h2></div><span className="rounded-lg bg-white/[.05] px-2 py-1 text-[10px] tabular-nums text-[#84918b]">{cursor} / {moveHistory.length} plies</span></div>
              <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
                {moveHistory.length === 0&&<p className="rounded-xl bg-white/[.035] px-3 py-4 text-xs text-[#7f8d86]">Moves will appear here. Upload a PGN to review a completed game.</p>}
                {Array.from({length:Math.ceil(moveHistory.length/2)},(_,row)=>{
                  const whitePly=row*2+(startsBlack?1:0);
                  const blackPly=row*2+(startsBlack?0:1);
                  return <div key={row} className="grid grid-cols-[34px_1fr_1fr] items-center gap-1 rounded-lg px-2 py-1 text-xs odd:bg-white/[.025]"><span className="text-[#6f7d76]">{firstMoveNumber+row}.</span>{moveHistory[whitePly]?<button onClick={()=>navigateTo(whitePly+1)} className={`rounded px-2 py-1 text-left hover:bg-white/[.07] ${cursor===whitePly+1?"bg-emerald-300/10 text-emerald-200":"text-[#c8d2cb]"}`}>{moveHistory[whitePly].san}</button>:<span/>}{moveHistory[blackPly]?<button onClick={()=>navigateTo(blackPly+1)} className={`rounded px-2 py-1 text-left hover:bg-white/[.07] ${cursor===blackPly+1?"bg-emerald-300/10 text-emerald-200":"text-[#c8d2cb]"}`}>{moveHistory[blackPly].san}</button>:<span/>}</div>;
                })}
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
