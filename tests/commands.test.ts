import { describe, expect, it } from "vitest";
import { commandCost, errors } from "../src/domain/cost";
import { legal, placeCommandPlan, play } from "../src/domain/game";
import { idx, type Command, type Definition, type Match, type Piece, type Pos } from "../src/domain/types";

const definition = (command: Command): Definition => ({ id: `cmd-${command.kind}`, name: command.kind, symbol: "CM", isCrown: false, command, patterns: [{ kind: "direction", vectors: [{ dx: 0, dy: -1 }], range: 1, usage: "move" }] });
const piece = (id: string, color: "white" | "black", role: Piece["role"], extras: Partial<Piece> = {}): Piece => ({ id, color, role, moved: true, ...extras });
const state = (): Match => ({ board: Array(64).fill(null), turn: "white", preset: "royal-any", enPassant: null, lost: { white: 0, black: 0 }, targets: { white: 1, black: 1 }, history: [], winner: null, draw: false, message: "", ply: 0, stats: { white: { captures: 0, losses: 0, evolutions: 0, kingDepth: 8 }, black: { captures: 0, losses: 0, evolutions: 0, kingDepth: 8 } } });
const put = (match: Match, pos: Pos, value: Piece) => { match.board[idx(pos)] = value; };
const kings = (match: Match) => { put(match, { row: 7, col: 4 }, piece("kw", "white", "king")); put(match, { row: 0, col: 4 }, piece("kb", "black", "king")); };

describe("command abilities", () => {
  it("uses the approved command prices and rejects facilities", () => {
    expect(commandCost({ kind: "burn", delay: 2, range: 2 })).toBe(6);
    expect(commandCost({ kind: "burn", delay: 1, range: 3 })).toBe(9);
    expect(commandCost({ kind: "plan", delay: 1, range: 2, area: "large" })).toBe(10);
    expect(commandCost({ kind: "exile", delay: 2, minDistance: 3 })).toBe(3);
    expect(commandCost({ kind: "exile", delay: 1, minDistance: 2 })).toBe(7);
    expect(commandCost({ kind: "disrupt", delay: 1, range: 3 })).toBe(6);
    const commander = definition({ kind: "burn", delay: 2, range: 2 });
    expect(errors({ ...commander, facility: { kind: "fortress" }, patterns: [] })).toContain("施設に指揮は設定できません。");
  });

  it("resolves burn at the next owner turn and disables affected enemies", () => {
    const commander = definition({ kind: "burn", delay: 1, range: 2 }), match = state(); kings(match);
    put(match, { row: 5, col: 3 }, piece("commander", "white", "custom", { definitionId: commander.id }));
    put(match, { row: 3, col: 3 }, piece("victim", "black", "rook"));
    put(match, { row: 1, col: 0 }, piece("runner", "black", "pawn"));
    const order = legal(match, { row: 5, col: 3 }, [commander]).find((move) => move.commandAction === "burn" && move.to.row === 3 && move.to.col === 3)!;
    const blackTurn = play(match, order, [commander]);
    const reply = legal(blackTurn, { row: 1, col: 0 }, [commander])[0];
    const resolved = play(blackTurn, reply, [commander]);
    expect(resolved.board.find((item) => item?.id === "victim")?.burnedUntil).toBeDefined();
    expect(legal({ ...resolved, turn: "black" }, { row: 3, col: 3 }, [commander])).toHaveLength(0);
  });

  it("resolves planned movement before the normal turn", () => {
    const commander = definition({ kind: "plan", delay: 1, range: 2, area: "large" }), match = state(); kings(match);
    put(match, { row: 5, col: 3 }, piece("commander", "white", "custom", { definitionId: commander.id }));
    put(match, { row: 5, col: 4 }, piece("ally", "white", "pawn"));
    put(match, { row: 1, col: 0 }, piece("runner", "black", "pawn"));
    const order = legal(match, { row: 5, col: 3 }, [commander]).find((move) => move.commandAction === "plan")!;
    const blackTurn = play(match, order, [commander]);
    const resolved = play(blackTurn, legal(blackTurn, { row: 1, col: 0 }, [commander])[0], [commander]);
    expect(resolved.pendingCommandPlans?.[0].targetId).toBe("ally");
    const destination = resolved.pendingCommandPlans![0].candidates.find((pos) => pos.row === 3 && pos.col === 4)!;
    const placed = placeCommandPlan(resolved, destination);
    expect(placed.board[idx(destination)]?.id).toBe("ally");
    expect(placed.turn).toBe("white");
  });

  it("records only eligible direction distance for exile", () => {
    const match = state(); kings(match); match.turn = "black";
    put(match, { row: 3, col: 0 }, piece("rook", "black", "rook"));
    const rookMove = legal(match, { row: 3, col: 0 }, []).find((move) => move.to.col === 3)!;
    const afterRook = play(match, rookMove, []);
    expect(afterRook.lastMoveDirectionDistance).toBe(3);
    const knightState = state(); kings(knightState); knightState.turn = "black";
    put(knightState, { row: 3, col: 3 }, piece("knight", "black", "knight"));
    const afterKnight = play(knightState, legal(knightState, { row: 3, col: 3 }, [])[0], []);
    expect(afterKnight.lastMoveDirectionDistance).toBe(0);
  });

  it("offers exile only after an eligible long direction move and resolves it", () => {
    const commander = definition({ kind: "exile", delay: 1, minDistance: 3 }), match = state(); kings(match); match.turn = "black";
    put(match, { row: 5, col: 7 }, piece("commander", "white", "custom", { definitionId: commander.id }));
    put(match, { row: 3, col: 0 }, piece("rook", "black", "rook"));
    put(match, { row: 1, col: 0 }, piece("runner", "black", "pawn"));
    const afterLongMove = play(match, legal(match, { row: 3, col: 0 }, [commander]).find((move) => move.to.col === 3)!, [commander]);
    const order = legal(afterLongMove, { row: 5, col: 7 }, [commander]).find((move) => move.commandAction === "exile")!;
    expect(order.commandTargetId).toBe("rook");
    const blackTurn = play(afterLongMove, order, [commander]);
    const resolved = play(blackTurn, legal(blackTurn, { row: 1, col: 0 }, [commander])[0], [commander]);
    expect(resolved.board.find((item) => item?.id === "rook")?.exiledUntil).toBeDefined();
    expect(legal({ ...resolved, turn: "black" }, { row: 3, col: 3 }, [commander])).toHaveLength(0);
  });

  it("disrupts a facility and clears its existing watch state", () => {
    const commander = definition({ kind: "disrupt", delay: 1, range: 3 });
    const tower: Definition = { id: "tower", name: "tower", symbol: "TW", isCrown: false, patterns: [], facility: { kind: "watchtower", directions: "orthogonal" } };
    const match = state(); kings(match);
    put(match, { row: 4, col: 3 }, piece("commander", "white", "custom", { definitionId: commander.id }));
    put(match, { row: 2, col: 3 }, piece("tower-piece", "black", "custom", { definitionId: tower.id }));
    put(match, { row: 1, col: 0 }, piece("runner", "black", "pawn"));
    match.facilityWatches = [{ towerId: "tower-piece", targetId: "commander", directions: "orthogonal" }];
    match.facilityTargets = [{ towerId: "tower-piece", targetId: "commander", remaining: 1 }];
    const order = legal(match, { row: 4, col: 3 }, [commander, tower]).find((move) => move.commandAction === "disrupt")!;
    const blackTurn = play(match, order, [commander, tower]);
    const resolved = play(blackTurn, legal(blackTurn, { row: 1, col: 0 }, [commander, tower])[0], [commander, tower]);
    expect(resolved.board.find((item) => item?.id === "tower-piece")?.disruptedUntil).toBeDefined();
    expect(resolved.facilityWatches).toHaveLength(0);
    expect(resolved.facilityTargets).toHaveLength(0);
  });
});
