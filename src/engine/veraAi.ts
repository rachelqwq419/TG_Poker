import { evaluateBestHand, RANK_VALUE } from "./cards";
import type { Card, PlayerActionType, RankChar, TableState } from "./types";

export const VERA_BOT_ID = "vera_ai_practice";
export const VERA_BOT_NAME = "薇拉 Vera";

const QUOTES = {
  raise: [
    "哼哼～呢手牌你跟唔跟得起呀？",
    "薇拉加注囉，唔好話我冇提醒你～",
    "氣勢唔可以輸，推上去先！",
  ],
  allin: [
    "All-in！敢唔敢接薇拉呢鋪？",
    "全下！酒館老闆娘係唔會眨眼嘅～",
  ],
  call: [
    "好，我跟埋你睇下一張！",
    "唔貴，陪你玩多轉～",
  ],
  check: [
    "先過牌睇定啲先。",
    "讓畀你表演住先啦～",
  ],
  fold: [
    "呢把算你走運，先讓畀你～",
    "牌太醜喇，薇拉唔陪你玩呢鋪。",
  ],
};

function pickQuote(list: string[]): string {
  return list[Math.floor(Math.random() * list.length)];
}

/**
 * Simple Chen-inspired preflop hand strength (0..100)
 */
function preflopStrength(hole: Card[]): number {
  const r1 = RANK_VALUE[hole[0][0] as RankChar];
  const r2 = RANK_VALUE[hole[1][0] as RankChar];
  const high = Math.max(r1, r2);
  const low = Math.min(r1, r2);
  const suited = hole[0][1] === hole[1][1];
  const gap = high - low;

  let score = high * 3;
  if (r1 === r2) {
    score = Math.max(55, high * 5.5);
  } else {
    if (suited) score += 10;
    if (gap === 1) score += 8;
    else if (gap === 2) score += 4;
    else if (gap >= 4) score -= 6;
    if (high >= 12 && low >= 10) score += 12;
  }
  return Math.max(0, Math.min(100, Math.round(score)));
}

/**
 * Pure algorithmic 0-Token poker decision for Vera in practice mode.
 */
export function decideVeraAction(state: TableState): {
  action: PlayerActionType;
  raiseTo?: number;
  quote: string;
} {
  const vera = state.seats.find((s) => s?.userId === VERA_BOT_ID);
  if (!vera || vera.folded || vera.allIn) {
    return { action: "check", quote: "" };
  }

  const toCall = Math.max(0, state.currentBet - vera.betThisStreet);
  const maxTotal = vera.betThisStreet + vera.stack;
  const minRaiseTo = Math.min(
    maxTotal,
    Math.max(
      state.currentBet + state.minRaiseIncrement,
      state.config.bigBlind
    )
  );
  const potOdds = toCall > 0 ? toCall / (state.pot + toCall) : 0;
  const rng = Math.random();

  if (state.street === "preflop") {
    const strength = preflopStrength(vera.holeCards);

    if (toCall === 0) {
      if (strength >= 58 || (strength >= 42 && rng < 0.35)) {
        const target = Math.min(maxTotal, state.config.bigBlind * 3);
        if (target >= minRaiseTo && vera.stack > 0) {
          return { action: "raise", raiseTo: target, quote: pickQuote(QUOTES.raise) };
        }
      }
      return { action: "check", quote: pickQuote(QUOTES.check) };
    }

    // Facing a bet preflop
    if (strength >= 78 && vera.stack > toCall && rng < 0.55) {
      const target = Math.min(
        maxTotal,
        Math.max(minRaiseTo, state.currentBet * 2 + state.config.bigBlind)
      );
      if (target >= maxTotal) {
        return { action: "allin", quote: pickQuote(QUOTES.allin) };
      }
      return { action: "raise", raiseTo: target, quote: pickQuote(QUOTES.raise) };
    }

    if (strength >= 42 || toCall <= state.config.bigBlind || (potOdds < 0.25 && strength >= 32)) {
      return { action: "call", quote: pickQuote(QUOTES.call) };
    }

    return { action: "fold", quote: pickQuote(QUOTES.fold) };
  }

  // Postflop evaluation
  const ev = evaluateBestHand([...vera.holeCards, ...state.communityCards]);
  const cat = ev.category; // 0=high card, 1=pair, 2=two pair, 3=trips, 4+=straight+

  if (toCall === 0) {
    if (cat >= 2 || (cat === 1 && rng < 0.55) || (cat === 0 && rng < 0.14)) {
      const betSize = Math.max(
        minRaiseTo,
        Math.min(maxTotal, Math.round(state.pot * (cat >= 3 ? 0.75 : 0.5)))
      );
      if (betSize >= maxTotal) {
        return { action: "allin", quote: pickQuote(QUOTES.allin) };
      }
      if (betSize >= minRaiseTo) {
        return { action: "raise", raiseTo: betSize, quote: pickQuote(QUOTES.raise) };
      }
    }
    return { action: "check", quote: pickQuote(QUOTES.check) };
  }

  // Facing a bet postflop
  if (cat >= 3 && vera.stack > toCall && rng < 0.65) {
    const target = Math.min(
      maxTotal,
      Math.max(minRaiseTo, state.currentBet * 2)
    );
    if (target >= maxTotal) {
      return { action: "allin", quote: pickQuote(QUOTES.allin) };
    }
    return { action: "raise", raiseTo: target, quote: pickQuote(QUOTES.raise) };
  }

  if (cat >= 2 || (cat === 1 && potOdds <= 0.36) || (cat === 0 && potOdds <= 0.12 && rng < 0.3)) {
    return { action: "call", quote: pickQuote(QUOTES.call) };
  }

  return { action: "fold", quote: pickQuote(QUOTES.fold) };
}
