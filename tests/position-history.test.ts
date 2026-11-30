import { describe, expect, it } from "vitest";
import { createMatch } from "../src/domain/game";
import { exchangeValue, recoveryPosition } from "../src/domain/positionHistory";
import { emptySetup, type Color, type PositionHistoryEntry } from "../src/domain/types";

const start = createMatch([], emptySetup(), "classic");
const entry = (turn: Color, capturedValue = 0): PositionHistoryEntry => ({
  before: { ...start, turn },
  capturedCount: capturedValue ? 1 : 0,
  capturedValue,
});

describe("automatic position saves", () => {
  it("uses the agreed values for standard pieces", () => {
    const values = Object.fromEntries(start.board.flatMap((piece) =>
      piece ? [[piece.role, exchangeValue(piece, [])]] : [],
    ));
    expect(values).toMatchObject({ pawn: 3, knight: 9, bishop: 10, rook: 15, queen: 27 });
  });

  it("saves before a single unequal loss, excluding one-point trades and growth", () => {
    const player = entry("white", 9);
    expect(recoveryPosition([player, entry("black", 10)], start)).toBeNull();
    expect(recoveryPosition([player, entry("black", 11)], start)).toBe(player.before);
    const evolved = { ...start, stats: { ...start.stats!, white: { ...start.stats!.white, evolutions: 1 } } };
    expect(recoveryPosition([player, entry("black", 11)], evolved)).toBeNull();
  });

  it("uses the first checkpoint for consecutive losses even after even trades", () => {
    const first = entry("white", 3);
    expect(recoveryPosition([first, entry("black", 3), entry("white", 9), entry("black", 10)], start)).toBe(first.before);
    expect(recoveryPosition([first, entry("black"), entry("white", 9), entry("black", 10)], start)).toBeNull();
  });
});
