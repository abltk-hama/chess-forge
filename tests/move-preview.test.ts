import { expect, it } from "vitest";
import { createMatch } from "../src/domain/game";
import { previewMove } from "../src/domain/movePreview";
import { emptySetup } from "../src/domain/types";

it("warns when the opponent can immediately capture the moved queen", () => {
  const match = createMatch([], emptySetup(), "classic");
  const board = Array.from({ length: 64 }, () => null) as typeof match.board;
  board[60] = match.board[60];
  board[4] = match.board[4];
  board[59] = match.board[59];
  board[0] = match.board[0];
  const result = previewMove({ ...match, board }, { from: { row: 7, col: 3 }, to: { row: 0, col: 3 } }, []);
  expect(result.label).toBe("悪化しそう");
  expect(result.reasons.some((reason) => reason.includes("次の手で"))).toBe(true);
});
