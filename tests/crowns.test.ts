import { describe, expect, it } from "vitest";
import { errors } from "../src/domain/cost";
import { createMatch, legal, play } from "../src/domain/game";
import { emptySetup, idx, type CrownType, type Definition, type Match, type Piece, type Pos } from "../src/domain/types";

const definition = (type: CrownType): Definition => ({
  id: `crown-${type}`, name: type, symbol: type.slice(0, 2).toUpperCase(), isCrown: true, crownType: type,
  patterns: [{ kind: "direction", vectors: [{ dx: 0, dy: -1 }], range: 1, usage: "both" }],
});
const piece = (id: string, color: "white" | "black", role: Piece["role"], extras: Partial<Piece> = {}): Piece => ({ id, color, role, moved: true, ...extras });
const state = (): Match => ({ board: Array(64).fill(null), turn: "white", preset: "royal-any", enPassant: null, lost: { white: 0, black: 0 }, targets: { white: 2, black: 1 }, history: [], winner: null, draw: false, message: "", ply: 0, stats: { white: { captures: 0, losses: 0, evolutions: 0, kingDepth: 8 }, black: { captures: 0, losses: 0, evolutions: 0, kingDepth: 8 } } });
const put = (match: Match, pos: Pos, value: Piece) => { match.board[idx(pos)] = value; };

describe("Crown types", () => {
  it("requires a Crown type while keeping Crown pricing bundled", () => {
    const crown = definition("domination");
    expect(errors(crown)).not.toContain("Crownの種類を選択してください。");
    expect(errors({ ...crown, crownType: undefined })).toContain("Crownの種類を選択してください。");
  });

  it("earns domination support and spends it on relocation", () => {
    const crown = definition("domination"), match = state();
    put(match, { row: 7, col: 4 }, piece("king-w", "white", "king"));
    put(match, { row: 0, col: 4 }, piece("king-b", "black", "king"));
    put(match, { row: 6, col: 3 }, piece("crown", "white", "custom", { definitionId: crown.id, crownKind: "domination", crownPower: 2 }));
    put(match, { row: 5, col: 3 }, piece("ally", "white", "pawn"));
    const action = legal(match, { row: 6, col: 3 }, [crown]).find((move) => move.crownAction === "domination-relocate" && move.to.row === 3 && move.to.col === 3)!;
    const next = play(match, action, [crown]);
    expect(next.board[idx({ row: 3, col: 3 })]?.id).toBe("ally");
    expect(next.board.find((item) => item?.id === "crown")?.crownPower).toBe(0);
  });

  it("guardian protection removes captures during the opponent turn", () => {
    const crown = definition("guardian"), match = state();
    put(match, { row: 7, col: 4 }, piece("king-w", "white", "king"));
    put(match, { row: 0, col: 4 }, piece("king-b", "black", "king"));
    put(match, { row: 6, col: 3 }, piece("crown", "white", "custom", { definitionId: crown.id, crownKind: "guardian", crownPower: 5 }));
    put(match, { row: 4, col: 3 }, piece("ally", "white", "pawn"));
    put(match, { row: 4, col: 0 }, piece("rook", "black", "rook"));
    const protect = legal(match, { row: 6, col: 3 }, [crown]).find((move) => move.crownAction === "guardian-protect")!;
    const next = play(match, protect, [crown]);
    expect(legal(next, { row: 4, col: 0 }, [crown]).some((move) => move.to.row === 4 && move.to.col === 3)).toBe(false);
  });

  it("moves up to three allies with the prosperity grand march", () => {
    const crown = definition("prosperity"), match = state();
    put(match, { row: 7, col: 4 }, piece("king-w", "white", "king"));
    put(match, { row: 0, col: 4 }, piece("king-b", "black", "king"));
    put(match, { row: 6, col: 3 }, piece("crown", "white", "custom", { definitionId: crown.id, crownKind: "prosperity", crownPower: 5 }));
    put(match, { row: 5, col: 2 }, piece("a", "white", "pawn"));
    put(match, { row: 5, col: 4 }, piece("b", "white", "pawn"));
    const action = legal(match, { row: 6, col: 3 }, [crown]).find((move) => move.crownAction === "prosperity-grand-march" && move.chain?.length === 2)!;
    const next = play(match, action, [crown]);
    expect(next.board[idx({ row: 4, col: 2 })]?.id).toBe("a");
    expect(next.board[idx({ row: 4, col: 4 })]?.id).toBe("b");
    expect(next.board.find((item) => item?.id === "crown")?.crownPower).toBe(0);
  });

  it("allows the black Queen slot to differ when white uses a Crown", () => {
    const crown = definition("domination"), formation = Array<string | null>(16).fill(null);
    formation[3] = crown.id;
    const match = createMatch([crown], { ...emptySetup(), formation, opponentQueen: null }, "classic");
    expect(match.board[idx({ row: 7, col: 3 })]?.definitionId).toBe(crown.id);
    expect(match.board[idx({ row: 0, col: 3 })]?.role).toBe("queen");
    expect(match.targets).toEqual({ white: 2, black: 1 });
  });

  it("wins by checking with thirty domination support", () => {
    const crown = definition("domination"), match = state();
    put(match, { row: 7, col: 4 }, piece("king-w", "white", "king"));
    put(match, { row: 0, col: 4 }, piece("king-b", "black", "king"));
    put(match, { row: 6, col: 3 }, piece("crown", "white", "custom", { definitionId: crown.id, crownKind: "domination", crownPower: 30 }));
    put(match, { row: 1, col: 0 }, piece("rook", "white", "rook"));
    const checkingMove = legal(match, { row: 1, col: 0 }, [crown]).find((move) => move.to.row === 1 && move.to.col === 4)!;
    const next = play(match, checkingMove, [crown]);
    expect(next.winner).toBe("white");
    expect(next.message).toContain("制圧の王冠");
  });
});
