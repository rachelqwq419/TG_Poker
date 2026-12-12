import type { HandWinnerInfo, PlayerSeat, SidePot, Card } from "./types";
import { evaluateBestHand } from "./cards";

/**
 * Builds Main Pot and any Side Pots from all players' totalContributed.
 * Folded players' chips remain in the pots, but only non-folded players are eligible to win.
 */
export function buildSidePots(seats: (PlayerSeat | null)[]): SidePot[] {
  const contributors = seats.filter(
    (s): s is PlayerSeat => s !== null && s.totalContributed > 0
  );
  if (contributors.length === 0) return [];

  const levels = Array.from(
    new Set(contributors.map((c) => c.totalContributed))
  ).sort((a, b) => a - b);

  const pots: SidePot[] = [];
  let prevLevel = 0;

  for (const level of levels) {
    const slice = level - prevLevel;
    let potAmount = 0;
    const eligible: string[] = [];

    for (const c of contributors) {
      if (c.totalContributed >= level) {
        potAmount += slice;
        if (!c.folded) {
          eligible.push(c.userId);
        }
      } else if (c.totalContributed > prevLevel) {
        potAmount += c.totalContributed - prevLevel;
      }
    }

    if (potAmount > 0) {
      // Merge consecutive pots that have the exact same eligible winners
      const prevPot = pots[pots.length - 1];
      if (
        prevPot &&
        prevPot.eligibleUserIds.length === eligible.length &&
        prevPot.eligibleUserIds.every((id, idx) => id === eligible[idx])
      ) {
        prevPot.amount += potAmount;
      } else {
        pots.push({ amount: potAmount, eligibleUserIds: eligible });
      }
    }
    prevLevel = level;
  }

  return pots;
}

/**
 * Resolves all pots at showdown (or uncontested win) with 0% rake.
 * Odd chips go clockwise starting from left of dealerSeat.
 */
export function distributePots(
  seats: (PlayerSeat | null)[],
  communityCards: Card[],
  dealerSeat: number
): HandWinnerInfo[] {
  const pots = buildSidePots(seats);
  const winners: HandWinnerInfo[] = [];

  const activePlayers = seats.filter(
    (s): s is PlayerSeat => s !== null && !s.folded && s.holeCards.length === 2
  );

  // If everyone else folded, single survivor takes everything without needing 5 community cards
  if (activePlayers.length === 1) {
    const sole = activePlayers[0];
    const total = pots.reduce((sum, p) => sum + p.amount, 0);
    sole.stack += total;
    winners.push({
      userId: sole.userId,
      name: sole.name,
      amount: total,
      handName: "對手全數棄牌",
      bestFive: [],
      potIndex: 0,
    });
    return winners;
  }

  // Evaluate each active player's best 5-card hand
  const evalMap = new Map<string, ReturnType<typeof evaluateBestHand>>();
  for (const p of activePlayers) {
    evalMap.set(p.userId, evaluateBestHand([...p.holeCards, ...communityCards]));
  }

  const maxSeats = seats.length;

  pots.forEach((pot, potIndex) => {
    const contenders = pot.eligibleUserIds
      .map((uid) => seats.find((s) => s?.userId === uid))
      .filter((s): s is PlayerSeat => s !== undefined && s !== null && !s.folded);

    if (contenders.length === 0) return;

    let bestScore = -1;
    let potWinners: PlayerSeat[] = [];

    for (const c of contenders) {
      const ev = evalMap.get(c.userId)!;
      if (ev.score > bestScore) {
        bestScore = ev.score;
        potWinners = [c];
      } else if (ev.score === bestScore) {
        potWinners.push(c);
      }
    }

    // Sort winners clockwise starting from left of dealer for odd-chip rule
    potWinners.sort((a, b) => {
      const distA = (a.seatIndex - dealerSeat - 1 + maxSeats) % maxSeats;
      const distB = (b.seatIndex - dealerSeat - 1 + maxSeats) % maxSeats;
      return distA - distB;
    });

    const share = Math.floor(pot.amount / potWinners.length);
    let remainder = pot.amount % potWinners.length;

    for (const w of potWinners) {
      const extra = remainder > 0 ? 1 : 0;
      if (remainder > 0) remainder--;
      const payout = share + extra;
      w.stack += payout;
      const ev = evalMap.get(w.userId)!;
      winners.push({
        userId: w.userId,
        name: w.name,
        amount: payout,
        handName: ev.categoryName,
        bestFive: ev.bestFive,
        potIndex,
      });
    }
  });

  return winners;
}
