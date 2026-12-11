import { useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Chessboard } from "react-chessboard";
import api from "../api/client";
import AgentTracePanel from "../components/AgentTracePanel";
import { getApiErrorMessage } from "../api/errors";
import { findTacticalMotifs } from "../utils/tacticalMotifs";
import { getBoardTheme } from "../utils/boardThemes";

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
  const [playerColor, setPlayerColor] = useState("w");
  const [saveStatus, setSaveStatus] = useState("");
  const [positionAnalysis, setPositionAnalysis] = useState(null);
  const [analyzedFen, setAnalyzedFen] = useState("");
  const [positionLoading, setPositionLoading] = useState(false);
  const [status, setStatus] = useState("Ready to play · White to move");
  const [agentResult, setAgentResult] = useState(null);
  const [coachQuestion, setCoachQuestion] = useState("");
  const [candidateA, setCandidateA] = useState("1");
  const [candidateB, setCandidateB] = useState("2");
  const [puzzle, setPuzzle] = useState(null);
  const [puzzleFen, setPuzzleFen] = useState("");
  const [puzzleStatus, setPuzzleStatus] = useState("");
  const [puzzleSolved, setPuzzleSolved] = useState(false);
  const [boardTheme, setBoardTheme] = useState(() => localStorage.getItem("chessmind-board-theme") || "wood");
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

  const undoMove = () => {
    const lastMove = moveHistory[cursor - 1];
    navigateTo(lastMove && lastMove.color !== playerColor ? cursor - 2 : cursor - 1);
  };
  const redoMove = () => navigateTo(cursor + 1);

  const restartGame = () => {
    cancelAnalysis();
    const request = ++playRequestId.current;
    const next = new Chess(initialFen);
    setMoveHistory([]);
    setCursor(0);
    setGame(next);
    setFenText(next.fen());
    setSelected(null);
    setPositionAnalysis(null);
    setAnalyzedFen("");
    setAgentResult(null);
    setAiThinking(next.turn() !== playerColor);
    setStatus(next.turn() === playerColor ? `Game restarted · ${next.turn() === "w" ? "White" : "Black"} to move` : "Game restarted · Stockfish is thinking…");
    setError("");
    setSaveStatus("");
    if (next.turn() !== playerColor) void requestComputerMove(next, [], request);
  };

  const startNewGame = (chosenColor = playerColor) => {
    cancelAnalysis();
    const next = new Chess();
    setInitialFen(next.fen());
    setPlayerColor(chosenColor);
    setOrientation(chosenColor === "w" ? "white" : "black");
    setGame(next);
    setFenText(next.fen());
    setMoveHistory([]);
    setCursor(0);
    setSelected(null);
    setPositionAnalysis(null);
    setAnalyzedFen("");
    setAgentResult(null);
    setStatus(chosenColor === "w" ? "New game · White to move" : "New game · Stockfish is thinking…");
    setError("");
    setAiThinking(false);
    playRequestId.current += 1;
    setSaveStatus("");
    if (chosenColor === "b") {
      const request = playRequestId.current;
      setAiThinking(true);
      void requestComputerMove(next, [], request);
    }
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

  const requestComputerMove = async (position, priorHistory, playRequest) => {
    try {
      const { data } = await api.post("/chess/ai-move", { fen: position.fen(), difficulty, depth, thinkTimeMs });
      if (data.fen && playRequest === playRequestId.current) {
        const aiGame = new Chess(position.fen());
        const aiMove = data.from && data.to ? aiGame.move({ from: data.from, to: data.to, ...(data.promotion ? { promotion: data.promotion } : {}) }) : null;
        const serverPosition = new Chess(data.fen);
        const completeHistory = aiMove ? [...priorHistory, makeMoveRecord(aiMove)] : priorHistory;
        setMoveHistory(completeHistory); setCursor(completeHistory.length); setGame(serverPosition); setFenText(serverPosition.fen());
        setStatus(serverPosition.isGameOver() ? "Game complete" : `ChessMind played ${data.move} · Your turn`);
      }
    } catch (err) {
      if (playRequest === playRequestId.current) { setStatus("Engine move unavailable"); setError(getApiErrorMessage(err, "The chess move request failed.")); }
    } finally { if (playRequest === playRequestId.current) setAiThinking(false); }
  };

  const applyHumanMove = async (from, to) => {
    if (aiThinking) return false;
    if (game.turn() !== playerColor) return false;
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
    await requestComputerMove(nextGame, movesAfterHuman, playRequest);
    return true;
  };

  const saveCompletedGame = async () => {
    try {
      const finalPosition = replayPosition(initialFen, moveHistory, moveHistory.length);
      if (!finalPosition.isGameOver()) return setError("Finish the game before saving it as completed.");
      const result = finalPosition.isCheckmate() ? (finalPosition.turn() === "w" ? "0-1" : "1-0") : "1/2-1/2";
      const exportGame = replayPosition(initialFen, moveHistory, moveHistory.length);
      exportGame.header("Event", "ChessMind AI vs Stockfish"); exportGame.header("White", playerColor === "w" ? "You" : "ChessMind AI"); exportGame.header("Black", playerColor === "b" ? "You" : "ChessMind AI"); exportGame.header("Result", result);
      const { data } = await api.post("/chess/games", { title: `Stockfish game · ${new Date().toLocaleDateString()}`, pgn: exportGame.pgn({ maxWidth: 80 }), playerColor });
      setSaveStatus(`Saved to your library${data.game?.opening_name ? ` · ${data.game.opening_name}` : ""}`); setError("");
    } catch (err) { setError(getApiErrorMessage(err, "Could not save this completed game.")); }
  };

  const onSquareClick = (square) => {
    if (aiThinking) return;
    if (selected && validMoves.some((move) => move.to === square)) {
      applyHumanMove(selected, square);
      return;
    }
    const piece = game.get(square);
    if (piece && piece.color === game.turn() && piece.color === playerColor) setSelected(square);
    else setSelected(null);
  };
  const onDrop = (from, to) => applyHumanMove(from, to);

  const askAgentAboutPosition = async () => {
    const goal = coachQuestion.trim() || "Explain this chess position, its best continuation, and any threats.";
    return askCoach(goal);
  };

  const askCoach = async (goal, extraContext = {}) => {
    setAgentLoading(true); setError("");
    try {
      const { data } = await api.post("/agent/ask", {
        goal,
        context: { fen: game.fen(), stockfish: positionAnalysis ? { evaluationCp: positionAnalysis.evaluationCp, mateIn: positionAnalysis.mateIn, bestMove: positionAnalysis.bestMove, variations: positionAnalysis.variations } : null, recentMoves: moveHistory.slice(-20).map((move) => move.san), ...extraContext },
      });
      setAgentResult(data);
    } catch (err) { setError(getApiErrorMessage(err, "The coaching request failed.")); }
    finally { setAgentLoading(false); }
  };

  const compareCandidates = () => {
    const a = positionAnalysis?.variations?.find((line) => String(line.multipv) === candidateA);
    const b = positionAnalysis?.variations?.find((line) => String(line.multipv) === candidateB);
    if (!a || !b || a === b) return;
    void askCoach(`Compare the chess candidate moves ${a.bestMove} and ${b.bestMove}. Explain their strategic differences, concrete lines, and which is safer or stronger. Use the supplied engine evaluations and variations as evidence.`, { candidateComparison: [a, b] });
  };

  const createPuzzle = () => {
    if (!positionAnalysis?.bestMoveUci) return;
    const solutionBoard = new Chess(game.fen());
    const move = solutionBoard.move({ from: positionAnalysis.bestMoveUci.slice(0, 2), to: positionAnalysis.bestMoveUci.slice(2, 4), ...(positionAnalysis.bestMoveUci[4] ? { promotion: positionAnalysis.bestMoveUci[4] } : {}) });
    if (!move) return setError("Stockfish did not return a legal puzzle move for this position.");
    setPuzzle({ fen: game.fen(), bestMoveUci: positionAnalysis.bestMoveUci, bestMove: move.san, principalVariation: positionAnalysis.principalVariation, evaluationCp: positionAnalysis.evaluationCp, mateIn: positionAnalysis.mateIn, depth: positionAnalysis.depth });
    setPuzzleFen(game.fen()); setPuzzleSolved(false); setPuzzleStatus("Find Stockfish’s top move for the side to move.");
  };

  const playPuzzleMove = (from, to) => {
    if (!puzzle || puzzleSolved) return false;
    const attempt = new Chess(puzzleFen);
    let move;
    try { move = attempt.move({ from, to, promotion: "q" }); } catch { return false; }
    if (!move) return false;
    const uci = `${move.from}${move.to}${move.promotion || ""}`;
    if (uci !== puzzle.bestMoveUci) {
      setPuzzleStatus(`Stockfish’s top move at depth ${puzzle.depth} is ${puzzle.bestMove}. Try another move.`);
      return false;
    }
    setPuzzleFen(attempt.fen()); setPuzzleSolved(true);
    setPuzzleStatus(`Solved: ${move.san} is Stockfish’s top move at depth ${puzzle.depth}. Evaluation: ${fmtScore(puzzle.evaluationCp, puzzle.mateIn)}. Principal variation: ${puzzle.principalVariation?.join(" ") || "not returned"}`);
    return true;
  };

  const revealPuzzleSolution = () => {
    if (!puzzle) return;
    const answer = new Chess(puzzle.fen);
    answer.move({ from: puzzle.bestMoveUci.slice(0, 2), to: puzzle.bestMoveUci.slice(2, 4), ...(puzzle.bestMoveUci[4] ? { promotion: puzzle.bestMoveUci[4] } : {}) });
    setPuzzleFen(answer.fen()); setPuzzleSolved(true);
    setPuzzleStatus(`Solution: ${puzzle.bestMove} is Stockfish’s top move at depth ${puzzle.depth}. Evaluation: ${fmtScore(puzzle.evaluationCp, puzzle.mateIn)}. Principal variation: ${puzzle.principalVariation?.join(" ") || "not returned"}`);
  };

  const changeBoardTheme = (theme) => {
    setBoardTheme(theme); localStorage.setItem("chessmind-board-theme", theme);
  };

  const reset = startNewGame;

  const evalCp = positionAnalysis?.evaluationCp;
  const boardColors = getBoardTheme(boardTheme);
  const tacticalAlerts = useMemo(() => findTacticalMotifs(game.fen()), [game]);
  const engineMateThreat = positionAnalysis?.mateIn != null && Math.sign(positionAnalysis.mateIn) === (game.turn() === "w" ? 1 : -1)
    ? { title: "Forced mate threat", detail: `Stockfish sees mate in ${Math.abs(positionAnalysis.mateIn)} for the side to move at the current search depth.` }
    : null;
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
            <label className="text-xs uppercase tracking-widest text-[#81908a]" htmlFor="player-side">Play as</label>
            <select id="player-side" value={playerColor} onChange={(e) => startNewGame(e.target.value)} className="rounded-xl border border-white/10 bg-[#141d1b] px-3 py-2.5 text-sm outline-none focus:border-emerald-400/60"><option value="w">White</option><option value="b">Black</option></select>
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
              <label className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs text-[#aab7b0]">Board theme<select aria-label="Board theme" value={boardTheme} onChange={(event) => changeBoardTheme(event.target.value)} className="bg-transparent text-[#f0d0ae] outline-none"><option className="bg-[#211e1d]" value="wood">Warm wood</option><option className="bg-[#111a18]" value="classic">Classic green</option></select></label>
              <span className="mx-1 hidden h-5 w-px bg-white/10 sm:block" />
              <input ref={pgnInput} type="file" accept=".pgn,application/x-chess-pgn,text/plain" className="hidden" onChange={onPgnFile} />
              <button onClick={() => pgnInput.current?.click()} disabled={pgnLoading || aiThinking} className="rounded-lg border border-emerald-300/20 bg-emerald-300/[.06] px-3 py-2 text-xs text-emerald-100 hover:bg-emerald-300/[.12] disabled:opacity-40">{pgnLoading ? "Loading PGN…" : "Upload PGN"}</button>
              <button onClick={exportPgn} disabled={cursor === 0} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-[#aab7b0] hover:bg-white/[.06] disabled:opacity-35">Export PGN</button>
              {game.isGameOver() && cursor === moveHistory.length && <button onClick={saveCompletedGame} className="rounded-lg border border-emerald-300/20 bg-emerald-300/[.06] px-3 py-2 text-xs text-emerald-100">Save completed game</button>}
              {saveStatus && <span role="status" className="text-xs text-emerald-200">{saveStatus}</span>}
            </div>
            <div className="grid gap-0 lg:grid-cols-[54px_minmax(0,1fr)]">
              <div className="hidden items-center justify-center py-6 lg:flex"><div className="relative h-full min-h-[360px] w-3 overflow-hidden rounded-full bg-[#dce2dd] shadow-inner"><div className="absolute bottom-0 w-full bg-[#38bd8b] transition-[height] duration-500" style={{height:`${evalPct}%`}}/><span className="absolute -bottom-6 left-1/2 -translate-x-1/2 text-[9px] text-[#80918b]">W</span><span className="absolute -top-5 left-1/2 -translate-x-1/2 text-[9px] text-[#80918b]">B</span></div></div>
              <div className="min-w-0 p-4 sm:p-6">
                <div ref={boardWrap} className={`mx-auto w-full max-w-[520px] overflow-hidden rounded-[3px] p-1 shadow-[0_18px_55px_rgba(0,0,0,.4)] ${boardTheme === "wood" ? "bg-[#211e1d]" : "bg-[#111a18]"}`}>
                  <Chessboard position={game.fen()} boardWidth={boardWidth} boardOrientation={orientation} arePiecesDraggable={!aiThinking} onPieceDrop={onDrop} onSquareClick={onSquareClick} customArrows={arrows} customSquareStyles={squareStyles} customDarkSquareStyle={boardColors.dark} customLightSquareStyle={boardColors.light} customBoardStyle={{borderRadius:"2px"}} animationDuration={180} />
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
                <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-white/[.06] p-3"><span className="mr-auto text-xs font-medium">Compare candidates</span><select aria-label="First candidate" value={candidateA} onChange={(event) => setCandidateA(event.target.value)} className="rounded-lg bg-[#18211e] px-2 py-2 text-xs">{(positionAnalysis?.variations || []).map((line) => <option key={line.multipv} value={String(line.multipv)}>{line.multipv}. {line.bestMove}</option>)}</select><span className="text-xs text-[#778780]">vs</span><select aria-label="Second candidate" value={candidateB} onChange={(event) => setCandidateB(event.target.value)} className="rounded-lg bg-[#18211e] px-2 py-2 text-xs">{(positionAnalysis?.variations || []).map((line) => <option key={line.multipv} value={String(line.multipv)}>{line.multipv}. {line.bestMove}</option>)}</select><button onClick={compareCandidates} disabled={agentLoading || (positionAnalysis?.variations?.length ?? 0) < 2 || candidateA === candidateB} className="rounded-lg border border-sky-300/20 px-3 py-2 text-xs text-sky-100 disabled:opacity-40">Explain the difference</button></div>
                <button onClick={createPuzzle} disabled={!positionAnalysis?.bestMoveUci || positionLoading} className="mt-3 w-full rounded-xl border border-amber-300/20 bg-amber-300/[.06] px-3 py-2.5 text-xs text-amber-100 hover:bg-amber-300/[.1] disabled:opacity-40">Turn this position into a puzzle</button>
              </div>
            </section>

            <section className="rounded-[26px] border border-amber-200/10 bg-[#171714] p-5 shadow-[0_18px_55px_rgba(0,0,0,.16)] sm:p-6"><div className="flex items-center justify-between"><div><p className="text-[11px] font-semibold uppercase tracking-[.2em] text-amber-200/70">Threat radar</p><h2 className="mt-1 text-lg font-medium">Tactical motifs</h2></div><span className="text-xs text-[#9c968a]">{tacticalAlerts.length + (engineMateThreat ? 1 : 0)} found</span></div><p className="mt-1 text-[10px] text-[#9c968a]">Patterns are candidate alerts; Stockfish lines show the calculated continuation.</p>{[...tacticalAlerts, ...(engineMateThreat ? [engineMateThreat] : [])].length ? <div className="mt-3 space-y-2">{[...tacticalAlerts, ...(engineMateThreat ? [engineMateThreat] : [])].map((alert) => <div key={`${alert.title}-${alert.detail}`} className="rounded-xl border border-amber-100/[.08] bg-amber-100/[.035] p-3"><div className="text-xs font-medium text-amber-100">{alert.title}</div><p className="mt-1 text-[11px] leading-relaxed text-[#cbc4b6]">{alert.detail}</p></div>)}</div> : <p className="mt-3 rounded-xl bg-white/[.035] p-3 text-xs text-[#a49e93]">No obvious skewer, discovered attack, fork, pin or immediate mate was found for the side to move.</p>}</section>

            {puzzle&&<section className="rounded-[26px] border border-emerald-200/15 bg-[#101816] p-5 shadow-[0_18px_55px_rgba(0,0,0,.16)] sm:p-6"><div className="flex items-start justify-between gap-3"><div><p className="text-[11px] font-semibold uppercase tracking-[.2em] text-emerald-200/70">Position puzzle</p><h2 className="mt-1 text-lg font-medium">Find the engine’s top move</h2><p className="mt-1 text-[10px] text-[#82918a]">One move generated from this position’s actual Stockfish analysis.</p></div><button onClick={() => setPuzzle(null)} className="text-xs text-[#9aa79f]">Close</button></div><div className="mt-4 mx-auto max-w-[300px] rounded-[3px] bg-[#211e1d] p-1"><Chessboard position={puzzleFen || puzzle.fen} boardWidth={280} arePiecesDraggable={!puzzleSolved} onPieceDrop={playPuzzleMove} customDarkSquareStyle={boardColors.dark} customLightSquareStyle={boardColors.light} customBoardStyle={{ borderRadius: "2px" }} /></div><p role="status" className={`mt-3 rounded-xl p-3 text-xs ${puzzleSolved ? "bg-emerald-300/[.08] text-emerald-100" : "bg-white/[.035] text-[#c3cec7]"}`}>{puzzleStatus}</p>{puzzleSolved&&<button onClick={() => void askCoach(`Explain why ${puzzle.bestMove} is Stockfish's top move in this puzzle position. Explain the tactic and continue through the verified principal variation.`, { puzzle: { fen: puzzle.fen, bestMove: puzzle.bestMove, evaluationCp: puzzle.evaluationCp, mateIn: puzzle.mateIn, principalVariation: puzzle.principalVariation } })} disabled={agentLoading} className="mt-3 w-full rounded-xl border border-sky-300/20 px-3 py-2.5 text-xs text-sky-100 disabled:opacity-40">Ask the coach to explain the solution</button>}<button onClick={revealPuzzleSolution} disabled={puzzleSolved} className="mt-3 w-full text-xs text-[#9ba79f] underline disabled:opacity-40">Reveal solution</button></section>}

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

            <div className="rounded-[26px] border border-white/[.09] bg-[#111a18] p-5 sm:p-6"><div className="mb-3 flex items-center justify-between"><div><p className="text-[11px] font-semibold uppercase tracking-[.2em] text-[#83938c]">Your second opinion</p><h2 className="mt-1 text-lg font-medium">AI chess coach</h2></div><span className="text-lg">✦</span></div><p className="mb-3 text-xs leading-relaxed text-[#85928c]">Ask about this position in your own words. The coach receives the FEN, recent moves, and available Stockfish lines.</p><textarea value={coachQuestion} onChange={(event) => setCoachQuestion(event.target.value)} maxLength={1000} rows={3} aria-label="Ask the AI chess coach about this position" placeholder="Why is this move bad? What is my opponent threatening?" className="w-full resize-y rounded-xl border border-white/[.09] bg-[#0b1111] p-3 text-xs leading-relaxed text-[#d4ded7] outline-none focus:border-emerald-300/40"/><button onClick={askAgentAboutPosition} disabled={agentLoading || !coachQuestion.trim()} className="mt-2 w-full rounded-xl border border-emerald-300/25 bg-emerald-300/[.08] px-4 py-3 text-sm font-medium text-emerald-100 transition hover:bg-emerald-300/[.14] disabled:opacity-50">{agentLoading ? "Coach is reviewing…" : "Ask about this position"}</button><div className="mt-3 grid grid-cols-1 gap-2"><button onClick={() => void askCoach("What is the opponent threatening in this position? Identify concrete threats from the supplied FEN and engine lines.")} disabled={agentLoading} className="rounded-lg bg-white/[.035] px-3 py-2 text-left text-[11px] text-[#c6d0ca] hover:bg-white/[.07] disabled:opacity-40">Explain the opponent’s threats</button><button onClick={() => void askCoach("Explain why the latest move was bad or strong. Compare it to Stockfish’s top continuation and give a better alternative.")} disabled={agentLoading || !moveHistory.length} className="rounded-lg bg-white/[.035] px-3 py-2 text-left text-[11px] text-[#c6d0ca] hover:bg-white/[.07] disabled:opacity-40">Why was my last move good or bad?</button><button onClick={() => void askCoach("Explain why this position is winning, equal, or losing for each side. Ground the explanation in Stockfish's score and variations.")} disabled={agentLoading} className="rounded-lg bg-white/[.035] px-3 py-2 text-left text-[11px] text-[#c6d0ca] hover:bg-white/[.07] disabled:opacity-40">Why is this position winning or losing?</button></div><button onClick={() => void askCoach("Create a personalized chess training plan from my recent games and repeated mistakes. Return three focused exercises, their goals, and a practical weekly schedule. Use my saved performance history and this position if useful.", { recentMoves: moveHistory.slice(-40).map((move) => move.san), currentEvaluation: positionAnalysis ? { evaluationCp: positionAnalysis.evaluationCp, mateIn: positionAnalysis.mateIn, bestMove: positionAnalysis.bestMove } : null })} disabled={agentLoading} className="mt-3 w-full rounded-xl border border-sky-300/20 bg-sky-300/[.05] px-4 py-2.5 text-xs text-sky-100 disabled:opacity-50">Generate my training plan</button>{agentResult&&<div className="mt-4"><AgentTracePanel result={agentResult} loading={agentLoading}/></div>}</div>
          </aside>
        </div>
        {error&&<div role="alert" className="mt-5 rounded-2xl border border-rose-400/20 bg-rose-400/[.08] px-4 py-3 text-sm text-rose-200">{error}</div>}
      </div>
    </main>
  );
}
