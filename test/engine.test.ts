import { describe, expect, it } from "vitest";
import { evaluateBestHand } from "../src/engine/cards";
import { distributePots } from "../src/engine/pot";
import {
  addPracticeBot,
  applyPlayerAction,
  createTableState,
  handleTurnTimeout,
  seatPlayer,
  startNewHand,
  toPublicView,
} from "../src/engine/table";
import { decideVeraAction, VERA_BOT_ID } from "../src/engine/veraAi";

describe("Hand evaluator", () => {
  it("ranks Royal Flush above Straight Flush and Four of a Kind", () => {
    const royal = evaluateBestHand(["As", "Ks", "Qs", "Js", "Ts", "2c", "3d"]);
    const sf = evaluateBestHand(["9h", "8h", "7h", "6h", "5h", "Ac", "Kd"]);
    const quads = evaluateBestHand(["Ah", "Ad", "Ac", "As", "Kh", "2d", "3c"]);

    expect(royal.categoryName).toBe("皇家同花順");
    expect(sf.categoryName).toBe("同花順");
    expect(quads.categoryName).toBe("四條");
    expect(royal.score).toBeGreaterThan(sf.score);
    expect(sf.score).toBeGreaterThan(quads.score);
  });

  it("handles Wheel straight (A-2-3-4-5) correctly and loses to 6-high straight", () => {
    const wheel = evaluateBestHand(["As", "2d", "3c", "4h", "5s", "Kc", "9d"]);
    const sixHigh = evaluateBestHand(["2s", "3d", "4c", "5h", "6s", "Ac", "Kd"]);
    expect(wheel.categoryName).toBe("順子");
    expect(sixHigh.score).toBeGreaterThan(wheel.score);
  });

  it("compares kickers accurately for One Pair", () => {
    const pairAcesKingKicker = evaluateBestHand(["As", "Ad", "Kc", "8h", "4s", "2c", "3d"]);
    const pairAcesQueenKicker = evaluateBestHand(["Ah", "Ac", "Qd", "8s", "4c", "2d", "3h"]);
    expect(pairAcesKingKicker.score).toBeGreaterThan(pairAcesQueenKicker.score);
  });
});

describe("Side pots & 0% rake distribution", () => {
  it("splits main pot and side pot accurately for uneven all-ins", () => {
    const state = createTableState("r1");
    const p1 = seatPlayer(state, { userId: "u1", name: "P1", photoUrl: "", buyIn: 20 });
    const p2 = seatPlayer(state, { userId: "u2", name: "P2", photoUrl: "", buyIn: 100 });
    const p3 = seatPlayer(state, { userId: "u3", name: "P3", photoUrl: "", buyIn: 100 });

    // P1 all-in 20 (strongest hand: trip Aces)
    p1.stack = 0;
    p1.totalContributed = 20;
    p1.holeCards = ["As", "Ad"];

    // P2 all-in 100 (second strongest: pair of Kings)
    p2.stack = 0;
    p2.totalContributed = 100;
    p2.holeCards = ["Ks", "Kd"];

    // P3 folded after putting 50
    p3.stack = 50;
    p3.totalContributed = 50;
    p3.folded = true;
    p3.holeCards = ["2c", "7h"];

    const winners = distributePots(state.seats, ["Ac", "9d", "4s", "8c", "3h"], 0);
    // Main pot: 20 * 3 = 60 -> P1 wins 60
    // Side pot: 30 (from P3 folded) + 80 (from P2) = 110 -> P2 wins 110
    expect(p1.stack).toBe(60);
    expect(p2.stack).toBe(110);
    expect(p3.stack).toBe(50);
    expect(winners.reduce((sum, w) => sum + w.amount, 0)).toBe(170);
  });
});

describe("Table state machine & privacy", () => {
  it("masks opponents hole cards until showdown", () => {
    const state = createTableState("r2");
    seatPlayer(state, { userId: "u1", name: "Alice", photoUrl: "", buyIn: 100 });
    seatPlayer(state, { userId: "u2", name: "Bob", photoUrl: "", buyIn: 100 });

    expect(startNewHand(state, 1000)).toBe(true);
    expect(state.street).toBe("preflop");

    const aliceView = toPublicView(state, "u1");
    expect(aliceView.seats[0]?.holeCards[0]).not.toBe("hidden");
    expect(aliceView.seats[1]?.holeCards).toEqual(["hidden", "hidden"]);
  });

  it("enforces min-raise and completes full hand to showdown", () => {
    const state = createTableState("r3", { smallBlind: 1, bigBlind: 2 });
    seatPlayer(state, { userId: "u1", name: "Alice", photoUrl: "", buyIn: 100 });
    seatPlayer(state, { userId: "u2", name: "Bob", photoUrl: "", buyIn: 100 });

    startNewHand(state, 1000);
    // Heads-up: dealerSeat is SB and acts first preflop
    const firstActor = state.seats[state.actionSeat!]!;
    const secondActor = state.seats[state.actionSeat === 0 ? 1 : 0]!;

    expect(() =>
      applyPlayerAction(state, firstActor.userId, "raise", 3, 2000)
    ).toThrow();

    // Valid raise to 6
    applyPlayerAction(state, firstActor.userId, "raise", 6, 2000);
    expect(state.currentBet).toBe(6);

    // Second player calls
    applyPlayerAction(state, secondActor.userId, "call", undefined, 3000);
    expect(state.street).toBe("flop");
    expect(state.communityCards).toHaveLength(3);

    // Check through flop, turn, river
    for (const expectedStreet of ["turn", "river", "showdown"] as const) {
      const a1 = state.seats[state.actionSeat!]!;
      applyPlayerAction(state, a1.userId, "check", undefined, 4000);
      const a2 = state.seats[state.actionSeat!]!;
      applyPlayerAction(state, a2.userId, "check", undefined, 5000);
      expect(state.street).toBe(expectedStreet);
    }

    // Total chips conserved (0% rake)
    const totalStacks =
      (state.seats[0]?.stack ?? 0) + (state.seats[1]?.stack ?? 0);
    expect(totalStacks).toBe(200);
  });

  it("auto-folds or auto-checks on turn timeout and marks pendingLeave after 2 timeouts", () => {
    const state = createTableState("r4", { turnTimeoutSec: 25 });
    const p1 = seatPlayer(state, { userId: "u1", name: "Alice", photoUrl: "", buyIn: 100 });
    seatPlayer(state, { userId: "u2", name: "Bob", photoUrl: "", buyIn: 100 });

    startNewHand(state, 1000);
    expect(handleTurnTimeout(state, 20000)).toBe(false);
    expect(handleTurnTimeout(state, 26001)).toBe(true);
    expect(state.street).toBe("showdown");
    expect(p1.consecutiveTimeouts).toBe(1);
    expect(p1.pendingLeave).toBe(false);

    // Second consecutive timeout on next hand marks pendingLeave
    startNewHand(state, 30000);
    // In 2-player, dealer button rotated to Bob, so Bob is SB first; advance Bob's action to Alice
    const firstActor = state.seats[state.actionSeat!]!;
    if (firstActor.userId === "u2") {
      applyPlayerAction(state, "u2", "raise", 6, 31000);
    }
    expect(handleTurnTimeout(state, 60000)).toBe(true);
    expect(p1.consecutiveTimeouts).toBe(2);
    expect(p1.pendingLeave).toBe(true);
  });

  it("supports 0-Token Vera practice bot decisions", () => {
    const state = createTableState("r5", { mode: "practice" });
    seatPlayer(state, { userId: "u1", name: "Alice", photoUrl: "", buyIn: 200 });
    addPracticeBot(state, 200);
    startNewHand(state, 1000);

    // Play until it's Vera's turn or showdown
    if (state.seats[state.actionSeat!]?.userId !== VERA_BOT_ID) {
      applyPlayerAction(state, "u1", "call", undefined, 2000);
    }
    if (state.street !== "showdown" && state.seats[state.actionSeat!]?.userId === VERA_BOT_ID) {
      const decision = decideVeraAction(state);
      expect(["fold", "check", "call", "raise", "allin"]).toContain(decision.action);
      expect(decision.quote.length).toBeGreaterThan(0);
    }
  });
});
