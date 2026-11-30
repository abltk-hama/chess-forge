import { evaluate } from "./ai";
import { allLegal, pieceText, play } from "./game";
import { idx, type Definition, type Match, type Move, type Piece } from "./types";

export interface MovePreview {
  label: string;
  reasons: string[];
}

function needsPlacement(match: Match) {
  return !!(match.pendingSummon || match.pendingContract ||
    match.pendingRebirth?.owner === match.turn ||
    match.pendingCommandPlans?.some((plan) => plan.owner === match.turn));
}

export function previewMove(before: Match, move: Move, defs: Definition[]): MovePreview {
  const reasons: string[] = [];
  const mover = before.board[idx(move.from)];
  const after = play(before, move, defs, (captured) => {
    if (captured.length) reasons.push(`この手で ${captured.map((piece) => pieceText(piece, defs)).join("、")} を取れます。`);
  });
  const beforeById = new Map(before.board.flatMap((piece) => piece ? [[piece.id, piece] as const] : []));
  for (const piece of after.board) {
    if (piece?.color !== before.turn || piece.role !== "custom") continue;
    const previous = beforeById.get(piece.id);
    if (!previous) continue;
    const name = pieceText(piece, defs);
    if (piece.growthStage && piece.growthStage > (previous.growthStage ?? (previous.evolved ? 1 : 0))) reasons.push(`${name} が成長します。`);
    else if (piece.evolved && !previous.evolved && defs.some((def) => def.id === piece.definitionId && def.transformation))
      reasons.push(`${name} が変身します。`);
  }
  if (after.winner === before.turn) return { label: "この手で勝利", reasons };
  if (after.draw) return { label: "この手で引き分け", reasons };
  if (after.pendingSummon) reasons.push("召喚する駒の配置先を選べます。");
  if (!after.winner && !after.draw && needsPlacement(after)) {
    return { label: "評価保留", reasons: [...reasons, "追加の配置先によって戦況が変わります。"] };
  }

  const sign = before.turn === "black" ? 1 : -1;
  const baseline = sign * evaluate(before, defs);
  const replies = after.winner || after.draw ? [] : allLegal(after, defs);
  let worst = Infinity;
  let worstCapture: string | undefined;
  let worstLoses = false;
  let moverThreat: string | undefined;
  let incomplete = false;
  for (const reply of replies) {
    let captures: Piece[] = [];
    const response = play(after, reply, defs, (pieces) => { captures = pieces; });
    incomplete ||= !response.winner && !response.draw && needsPlacement(response);
    const attacker = after.board[idx(reply.from)];
    const warning = (target: Piece) => attacker
      ? `相手の ${pieceText(attacker, defs)} が次の手で ${pieceText(target, defs)} を取れます。`
      : `相手は次の手で ${pieceText(target, defs)} を取れます。`;
    const movedTarget = captures.find((piece) => piece.id === mover?.id);
    if (movedTarget) moverThreat ??= warning(movedTarget);
    const value = sign * evaluate(response, defs);
    if (value < worst) {
      worst = value;
      worstCapture = captures[0] ? warning(captures[0]) : undefined;
      worstLoses = response.winner === after.turn;
    }
  }
  if (moverThreat) reasons.push(moverThreat);
  if (worstCapture && worstCapture !== moverThreat) reasons.push(worstCapture);
  if (worstLoses) return { label: "悪化しそう", reasons: [...reasons, "相手の次の手で負ける可能性があります。"] };
  if (incomplete) return { label: "評価保留", reasons: [...reasons, "相手の返しに追加の配置が発生するため、評価が変わる可能性があります。"] };
  const delta = (replies.length ? worst : sign * evaluate(after, defs)) - baseline;
  // A pawn is worth 100 in the existing evaluation. Ignore small differences.
  const label = delta >= 50 ? "改善しそう" : delta <= -50 ? "悪化しそう" : "大きな変化なし";
  if (!reasons.length) reasons.push("相手の次の一手まで、駒の価値・動きやすさ・安全性を含めて比較しています。");
  return { label, reasons };
}
