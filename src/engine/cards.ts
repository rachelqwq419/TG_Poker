import type { Card, RankChar, Suit } from "./types";

const SUITS: Suit[] = ["s", "h", "d", "c"];
const RANKS: RankChar[] = [
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "T",
  "J",
  "Q",
  "K",
  "A",
];

export const RANK_VALUE: Record<RankChar, number> = {
  "2": 2,
  "3": 3,
  "4": 4,
  "5": 5,
  "6": 6,
  "7": 7,
  "8": 8,
  "9": 9,
  T: 10,
  J: 11,
  Q: 12,
  K: 13,
  A: 14,
};

export interface HandEvalResult {
  score: number;
  category: number;
  categoryName: string;
  bestFive: Card[];
}

export function createShuffledDeck(): Card[] {
  const deck: Card[] = [];
  for (const s of SUITS) {
    for (const r of RANKS) {
      deck.push(`${r}${s}`);
    }
  }
  // Cryptographically unbiased Fisher-Yates shuffle
  const buf = new Uint32Array(1);
  for (let i = deck.length - 1; i > 0; i--) {
    const limit = Math.floor(0x100000000 / (i + 1)) * (i + 1);
    let rand: number;
    do {
      crypto.getRandomValues(buf);
      rand = buf[0];
    } while (rand >= limit);
    const j = rand % (i + 1);
    const tmp = deck[i];
    deck[i] = deck[j];
    deck[j] = tmp;
  }
  return deck;
}

function encodeScore(category: number, kickers: number[]): number {
  let s = category;
  for (let i = 0; i < 5; i++) {
    s = s * 15 + (kickers[i] ?? 0);
  }
  return s;
}

function evaluateFive(cards: Card[]): HandEvalResult {
  const ranks = cards.map((c) => RANK_VALUE[c[0] as RankChar]).sort((a, b) => b - a);
  const suits = cards.map((c) => c[1]);
  const isFlush = suits.every((s) => s === suits[0]);

  // Check straight (including A-2-3-4-5 wheel)
  const uniqueRanks = Array.from(new Set(ranks));
  let straightHigh = 0;
  if (uniqueRanks.length === 5) {
    if (uniqueRanks[0] - uniqueRanks[4] === 4) {
      straightHigh = uniqueRanks[0];
    } else if (
      uniqueRanks[0] === 14 &&
      uniqueRanks[1] === 5 &&
      uniqueRanks[2] === 4 &&
      uniqueRanks[3] === 3 &&
      uniqueRanks[4] === 2
    ) {
      straightHigh = 5;
    }
  }

  // Count rank frequencies
  const counts = new Map<number, number>();
  for (const r of ranks) {
    counts.set(r, (counts.get(r) ?? 0) + 1);
  }
  const groups = Array.from(counts.entries()).sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1];
    return b[0] - a[0];
  });

  if (isFlush && straightHigh > 0) {
    return {
      score: encodeScore(8, [straightHigh]),
      category: 8,
      categoryName: straightHigh === 14 ? "皇家同花順" : "同花順",
      bestFive: cards,
    };
  }

  if (groups[0][1] === 4) {
    return {
      score: encodeScore(7, [groups[0][0], groups[1][0]]),
      category: 7,
      categoryName: "四條",
      bestFive: cards,
    };
  }

  if (groups[0][1] === 3 && groups[1][1] === 2) {
    return {
      score: encodeScore(6, [groups[0][0], groups[1][0]]),
      category: 6,
      categoryName: "葫蘆",
      bestFive: cards,
    };
  }

  if (isFlush) {
    return {
      score: encodeScore(5, ranks),
      category: 5,
      categoryName: "同花",
      bestFive: cards,
    };
  }

  if (straightHigh > 0) {
    return {
      score: encodeScore(4, [straightHigh]),
      category: 4,
      categoryName: "順子",
      bestFive: cards,
    };
  }

  if (groups[0][1] === 3) {
    return {
      score: encodeScore(3, [groups[0][0], groups[1][0], groups[2][0]]),
      category: 3,
      categoryName: "三條",
      bestFive: cards,
    };
  }

  if (groups[0][1] === 2 && groups[1][1] === 2) {
    return {
      score: encodeScore(2, [groups[0][0], groups[1][0], groups[2][0]]),
      category: 2,
      categoryName: "兩對",
      bestFive: cards,
    };
  }

  if (groups[0][1] === 2) {
    return {
      score: encodeScore(1, [
        groups[0][0],
        groups[1][0],
        groups[2][0],
        groups[3][0],
      ]),
      category: 1,
      categoryName: "一對",
      bestFive: cards,
    };
  }

  return {
    score: encodeScore(0, ranks),
    category: 0,
    categoryName: "高牌",
    bestFive: cards,
  };
}

/**
 * Evaluates the best 5-card Texas Hold'em hand out of 5, 6, or 7 cards.
 */
export function evaluateBestHand(cards: Card[]): HandEvalResult {
  if (cards.length < 5) {
    throw new Error(`Need at least 5 cards to evaluate, got ${cards.length}`);
  }
  if (cards.length === 5) {
    return evaluateFive(cards);
  }

  let best: HandEvalResult | null = null;
  const n = cards.length;
  for (let a = 0; a < n - 4; a++) {
    for (let b = a + 1; b < n - 3; b++) {
      for (let c = b + 1; c < n - 2; c++) {
        for (let d = c + 1; d < n - 1; d++) {
          for (let e = d + 1; e < n; e++) {
            const res = evaluateFive([
              cards[a],
              cards[b],
              cards[c],
              cards[d],
              cards[e],
            ]);
            if (!best || res.score > best.score) {
              best = res;
            }
          }
        }
      }
    }
  }
  return best!;
}
