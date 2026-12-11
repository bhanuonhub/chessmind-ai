import { Chess } from "chess.js";

const value = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const rayDirections = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

export function findTacticalMotifs(fen) {
  const chess = new Chess(fen);
  const mover = chess.turn();
  const enemy = mover === "w" ? "b" : "w";
  const boardPieces = [];
  for (const rank of "87654321") for (const file of "abcdefgh") {
    const square = `${file}${rank}`;
    const piece = chess.get(square);
    if (piece) boardPieces.push({ square, ...piece });
  }

  const alerts = [];
  const attacked = boardPieces.filter((p) => p.color === enemy && p.type !== "k" && chess.isAttacked(p.square, mover));
  const loose = attacked.filter((p) => chess.attackers(p.square, mover).length > chess.attackers(p.square, enemy).length);
  if (loose.length) alerts.push({ title: "Loose or attacked pieces", detail: `${loose.map((p) => `${p.type.toUpperCase()} on ${p.square}`).join(", ")} ${loose.length === 1 ? "has" : "have"} more attackers than defenders. Check the exchange before capturing.` });

  let fork = null;
  let skewer = null;
  let discovered = null;
  let mate = null;
  for (const candidate of chess.moves({ verbose: true })) {
    const after = new Chess(fen);
    after.move({ from: candidate.from, to: candidate.to, ...(candidate.promotion ? { promotion: candidate.promotion } : {}) });
    const movedPiece = after.get(candidate.to);
    if (!movedPiece) continue;
    if (!mate && after.isCheckmate()) mate = candidate.san;

    const forked = boardPieces.filter((p) => p.color === enemy && p.type !== "k" && p.square !== candidate.to && value[p.type] > value[movedPiece.type] && after.attackers(p.square, mover).includes(candidate.to));
    if (!fork && movedPiece.type !== "k" && forked.length >= 2) fork = { san: candidate.san, pieces: forked.slice(0, 2) };

    for (const p of boardPieces) {
      if (discovered || p.color !== enemy || p.type === "k" || after.get(p.square)?.color !== enemy || chess.isAttacked(p.square, mover) || !after.isAttacked(p.square, mover)) continue;
      const reveal = after.attackers(p.square, mover).find((from) => from !== candidate.to && ["b", "r", "q"].includes(after.get(from)?.type));
      if (reveal) discovered = { san: candidate.san, target: p, attacker: reveal };
    }

    if (!skewer && ["b", "r", "q"].includes(movedPiece.type)) {
      const fromFile = candidate.to.charCodeAt(0) - 97;
      const fromRank = Number(candidate.to[1]) - 1;
      for (const [df, dr] of rayDirections) {
        const diagonal = df !== 0 && dr !== 0;
        if ((movedPiece.type === "b" && !diagonal) || (movedPiece.type === "r" && diagonal)) continue;
        let file = fromFile + df, rank = fromRank + dr;
        const targets = [];
        while (file >= 0 && file < 8 && rank >= 0 && rank < 8) {
          const square = `${String.fromCharCode(97 + file)}${rank + 1}`;
          const piece = after.get(square);
          if (piece) {
            if (piece.color === enemy) targets.push({ square, ...piece });
            else break;
            if (targets.length === 2) break;
          }
          file += df; rank += dr;
        }
        if (targets.length === 2 && value[targets[0].type] > value[targets[1].type] && value[targets[0].type] >= 5) {
          skewer = { san: candidate.san, front: targets[0], behind: targets[1] };
          break;
        }
      }
    }
    if (fork && skewer && discovered && mate) break;
  }

  if (mate) alerts.push({ title: "Checkmate in one", detail: `${mate} is checkmate in this position.` });
  if (skewer) alerts.push({ title: "Skewer opportunity", detail: `${skewer.san} attacks the ${skewer.front.type.toUpperCase()} on ${skewer.front.square}; the ${skewer.behind.type.toUpperCase()} on ${skewer.behind.square} is behind it on the same line.` });
  if (discovered) alerts.push({ title: "Discovered attack", detail: `${discovered.san} uncovers the ${chess.get(discovered.attacker).type.toUpperCase()} on ${discovered.attacker} against the ${discovered.target.type.toUpperCase()} on ${discovered.target.square}.` });
  if (fork) alerts.push({ title: "Fork opportunity", detail: `${fork.san} attacks ${fork.pieces.map((p) => `${p.type.toUpperCase()} on ${p.square}`).join(" and ")}.` });

  const king = boardPieces.find((p) => p.color === mover && p.type === "k");
  if (king) {
    const kf = king.square.charCodeAt(0), kr = Number(king.square[1]);
    for (const [df, dr] of rayDirections) {
      let f = kf + df, r = kr + dr, blocker = null;
      while (f >= 97 && f <= 104 && r >= 1 && r <= 8) {
        const square = `${String.fromCharCode(f)}${r}`;
        const piece = chess.get(square);
        if (piece) {
          if (!blocker && piece.color === mover) blocker = { square, piece };
          else if (blocker && piece.color === enemy && (piece.type === "q" || ((df === 0 || dr === 0) && piece.type === "r") || (Math.abs(df) === Math.abs(dr) && piece.type === "b"))) {
            alerts.push({ title: "Pinned piece", detail: `${blocker.piece.type.toUpperCase()} on ${blocker.square} is pinned to the king by a ${piece.type.toUpperCase()} on ${square}.` });
            break;
          } else break;
        }
        f += df; r += dr;
      }
    }
  }
  return alerts;
}
