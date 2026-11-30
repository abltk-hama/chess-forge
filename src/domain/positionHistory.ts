import { activeDefinition, pieceValue } from "./ai";
import { cost } from "./cost";
import type { Definition, Match, Piece, PositionHistoryEntry } from "./types";

export function exchangeValue(piece: Piece, definitions: Definition[]): number {
  if (piece.role !== "custom") return Math.round(pieceValue(piece, definitions) * 3 / 100);
  const definition = definitions.find(({ id }) => id === piece.definitionId);
  return definition ? cost(activeDefinition(piece, definition)) : 0;
}

export function recoveryPosition(history: PositionHistoryEntry[], after: Match): Match | null {
  const [reply, player, previousReply, previousPlayer] = history.slice(-4).reverse();
  if (reply?.before.turn !== "black" || !reply.capturedCount || player?.before.turn !== "white") return null;
  if (previousReply?.before.turn === "black" && previousReply.capturedCount && previousPlayer?.before.turn === "white") {
    return previousPlayer.before;
  }
  const evolved = (after.stats?.white.evolutions ?? 0) > (player.before.stats?.white.evolutions ?? 0);
  const evenTrade = player.capturedCount > 0 && Math.abs(reply.capturedValue - player.capturedValue) <= 1;
  return evolved || evenTrade ? null : player.before;
}
