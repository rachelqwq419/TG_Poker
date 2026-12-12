import { createShuffledDeck, evaluateBestHand } from "./cards";
import { distributePots } from "./pot";
import type {
  PlayerActionType,
  PlayerSeat,
  PublicPlayerView,
  PublicTableView,
  TableConfig,
  TableState,
} from "./types";
import { VERA_BOT_ID, VERA_BOT_NAME } from "./veraAi";

export const DEFAULT_CONFIG: TableConfig = {
  mode: "cash",
  smallBlind: 1,
  bigBlind: 2,
  minBuyIn: 20,
  maxBuyIn: 200,
  maxSeats: 6,
  turnTimeoutSec: 25,
};

export function createTableState(
  roomId: string,
  config: Partial<TableConfig> = {}
): TableState {
  const merged: TableConfig = { ...DEFAULT_CONFIG, ...config };
  return {
    roomId,
    handNumber: 0,
    config: merged,
    street: "waiting",
    seats: Array.from({ length: merged.maxSeats }, () => null),
    deck: [],
    communityCards: [],
    dealerSeat: 0,
    sbSeat: 0,
    bbSeat: 0,
    actionSeat: null,
    turnDeadline: null,
    currentBet: 0,
    minRaiseIncrement: merged.bigBlind,
    pot: 0,
    winners: [],
    logs: ["牌桌已建立，等待玩家入座！"],
    veraQuote: null,
    lastEventText: "牌桌已建立，等待玩家入座！",
    countdownType: null,
    countdownDeadline: null,
  };
}

function pushLog(state: TableState, msg: string): void {
  state.logs.push(msg);
  if (state.logs.length > 40) {
    state.logs = state.logs.slice(-40);
  }
}

export function findNextSeat(
  seats: (PlayerSeat | null)[],
  fromSeat: number,
  predicate: (p: PlayerSeat) => boolean
): number | null {
  const n = seats.length;
  for (let offset = 1; offset <= n; offset++) {
    const idx = (fromSeat + offset) % n;
    const p = seats[idx];
    if (p && predicate(p)) return idx;
  }
  return null;
}

export function countSeatedPlayers(state: TableState): number {
  return state.seats.filter((s) => s !== null && !s.pendingLeave).length;
}

export function seatPlayer(
  state: TableState,
  params: {
    userId: string;
    name: string;
    photoUrl: string;
    buyIn: number;
    seatIndex?: number;
    isBot?: boolean;
  }
): PlayerSeat {
  const existing = state.seats.find((s) => s?.userId === params.userId);
  if (existing) {
    existing.connected = true;
    existing.disconnectedAt = null;
    existing.pendingLeave = false;
    return existing;
  }

  let idx = params.seatIndex;
  if (idx !== undefined) {
    if (idx < 0 || idx >= state.config.maxSeats || state.seats[idx] !== null) {
      throw new Error("該座位已被佔用或無效");
    }
  } else {
    idx = state.seats.findIndex((s) => s === null);
    if (idx === -1) {
      throw new Error("牌桌已滿（最多 6 人）");
    }
  }

  const inActiveHand =
    state.street !== "waiting" && state.street !== "showdown";

  const seat: PlayerSeat = {
    seatIndex: idx,
    userId: params.userId,
    name: params.name,
    photoUrl: params.photoUrl,
    isBot: Boolean(params.isBot),
    stack: params.buyIn,
    betThisStreet: 0,
    totalContributed: 0,
    holeCards: [],
    folded: inActiveHand,
    allIn: false,
    actedThisStreet: false,
    connected: true,
    disconnectedAt: null,
    sittingOut: inActiveHand,
    pendingLeave: false,
    ready: Boolean(params.isBot),
    lastInteractionAt: Date.now(),
    consecutiveTimeouts: 0,
    afkWarned: false,
  };

  state.seats[idx] = seat;
  pushLog(state, `${params.name} 攜帶 ${params.buyIn} 籌碼入座 (${idx + 1}號位)`);
  return seat;
}

export function removePracticeBot(state: TableState): void {
  const idx = state.seats.findIndex((s) => s?.userId === VERA_BOT_ID);
  if (idx !== -1) {
    state.seats[idx] = null;
  }
}

export function addPracticeBot(state: TableState, buyIn = 200): PlayerSeat {
  return seatPlayer(state, {
    userId: VERA_BOT_ID,
    name: VERA_BOT_NAME,
    photoUrl: "",
    buyIn,
    isBot: true,
  });
}

function postBlind(
  state: TableState,
  seat: PlayerSeat,
  amount: number
): number {
  const actual = Math.min(seat.stack, amount);
  seat.stack -= actual;
  seat.betThisStreet += actual;
  seat.totalContributed += actual;
  state.pot += actual;
  if (seat.stack === 0) {
    seat.allIn = true;
  }
  return actual;
}

export function startNewHand(state: TableState, nowMs = Date.now()): boolean {
  // Remove players who left or busted in practice/cash
  for (let i = 0; i < state.seats.length; i++) {
    const s = state.seats[i];
    if (!s) continue;
    if (s.pendingLeave) {
      state.seats[i] = null;
      continue;
    }
    if (s.stack <= 0) {
      s.sittingOut = true;
    } else {
      s.sittingOut = false;
    }
  }

  const eligible = state.seats.filter(
    (s): s is PlayerSeat => s !== null && s.stack > 0 && !s.sittingOut
  );
  if (eligible.length < 2) {
    state.street = "waiting";
    state.actionSeat = null;
    state.turnDeadline = null;
    return false;
  }

  state.handNumber += 1;
  state.deck = createShuffledDeck();
  state.communityCards = [];
  state.winners = [];
  state.veraQuote = null;
  state.countdownType = null;
  state.countdownDeadline = null;
  state.pot = 0;
  state.currentBet = 0;
  state.minRaiseIncrement = state.config.bigBlind;

  // Reset per-hand player fields
  for (const s of state.seats) {
    if (!s) continue;
    s.betThisStreet = 0;
    s.totalContributed = 0;
    s.holeCards = [];
    s.folded = s.sittingOut || s.stack <= 0;
    s.allIn = false;
    s.actedThisStreet = false;
    s.ready = s.isBot;
    s.lastActionText = undefined;
  }

  // Rotate dealer button
  const nextDealer = findNextSeat(
    state.seats,
    state.handNumber === 1 ? state.config.maxSeats - 1 : state.dealerSeat,
    (p) => !p.folded
  );
  state.dealerSeat = nextDealer!;

  // Assign SB and BB (Heads-Up: Dealer is SB)
  if (eligible.length === 2) {
    state.sbSeat = state.dealerSeat;
    state.bbSeat = findNextSeat(state.seats, state.sbSeat, (p) => !p.folded)!;
  } else {
    state.sbSeat = findNextSeat(state.seats, state.dealerSeat, (p) => !p.folded)!;
    state.bbSeat = findNextSeat(state.seats, state.sbSeat, (p) => !p.folded)!;
  }

  const sbPlayer = state.seats[state.sbSeat]!;
  const bbPlayer = state.seats[state.bbSeat]!;

  const sbPosted = postBlind(state, sbPlayer, state.config.smallBlind);
  const bbPosted = postBlind(state, bbPlayer, state.config.bigBlind);
  sbPlayer.lastActionText = `SB ${sbPosted}`;
  bbPlayer.lastActionText = `BB ${bbPosted}`;

  state.currentBet = Math.max(sbPosted, bbPosted);
  state.minRaiseIncrement = state.config.bigBlind;

  // Deal 2 hole cards clockwise from SB
  let cur = state.sbSeat;
  for (let i = 0; i < eligible.length; i++) {
    const p = state.seats[cur]!;
    p.holeCards = [state.deck.pop()!, state.deck.pop()!];
    cur = findNextSeat(state.seats, cur, (pl) => !pl.folded)!;
  }

  state.street = "preflop";
  state.lastEventText = `第 ${state.handNumber} 手開始，請留意行動順序`;
  pushLog(
    state,
    `--- 第 ${state.handNumber} 手開始 (盲注 ${state.config.smallBlind}/${state.config.bigBlind}) ---`
  );

  // First to act preflop:
  // Heads-up: SB (dealer) acts first. 3+: left of BB acts first.
  const firstActor =
    eligible.length === 2
      ? findNextSeat(
          state.seats,
          state.bbSeat,
          (p) => !p.folded && !p.allIn
        )
      : findNextSeat(
          state.seats,
          state.bbSeat,
          (p) => !p.folded && !p.allIn
        );

  // Check if everyone is already all-in from blinds
  const canActCount = state.seats.filter(
    (s) => s && !s.folded && !s.allIn
  ).length;

  if (canActCount <= 1 && firstActor === null) {
    runOutToShowdown(state);
  } else if (canActCount === 1 && firstActor !== null) {
    // One player still needs to call BB if SB was all-in and BB has chips, or vice versa
    const p = state.seats[firstActor]!;
    if (p.betThisStreet >= state.currentBet) {
      runOutToShowdown(state);
    } else {
      state.actionSeat = firstActor;
      state.turnDeadline = nowMs + state.config.turnTimeoutSec * 1000;
    }
  } else {
    state.actionSeat = firstActor;
    state.turnDeadline =
      firstActor !== null ? nowMs + state.config.turnTimeoutSec * 1000 : null;
  }

  return true;
}

function runOutToShowdown(state: TableState): void {
  while (state.communityCards.length < 5) {
    state.communityCards.push(state.deck.pop()!);
  }
  finishShowdown(state);
}

function finishShowdown(state: TableState): void {
  state.street = "showdown";
  state.actionSeat = null;
  state.turnDeadline = null;
  state.winners = distributePots(
    state.seats,
    state.communityCards,
    state.dealerSeat
  );
  for (const w of state.winners) {
    pushLog(state, `🏆 ${w.name} 贏得 ${w.amount} (${w.handName})`);
  }
}

function advanceStreetOrShowdown(state: TableState, nowMs: number): void {
  const active = state.seats.filter((s): s is PlayerSeat => s !== null && !s.folded);

  // Everyone else folded
  if (active.length <= 1) {
    finishShowdown(state);
    return;
  }

  // Reset street bets
  for (const s of state.seats) {
    if (!s) continue;
    s.betThisStreet = 0;
    s.actedThisStreet = false;
  }
  state.currentBet = 0;
  state.minRaiseIncrement = state.config.bigBlind;

  if (state.street === "preflop") {
    state.street = "flop";
    state.communityCards.push(
      state.deck.pop()!,
      state.deck.pop()!,
      state.deck.pop()!
    );
  } else if (state.street === "flop") {
    state.street = "turn";
    state.communityCards.push(state.deck.pop()!);
  } else if (state.street === "turn") {
    state.street = "river";
    state.communityCards.push(state.deck.pop()!);
  } else if (state.street === "river") {
    finishShowdown(state);
    return;
  }

  const canBet = active.filter((p) => !p.allIn);
  if (canBet.length <= 1) {
    runOutToShowdown(state);
    return;
  }

  // Postflop: first active non-all-in player left of dealer
  const firstActor = findNextSeat(
    state.seats,
    state.dealerSeat,
    (p) => !p.folded && !p.allIn
  );
  state.actionSeat = firstActor;
  state.turnDeadline =
    firstActor !== null ? nowMs + state.config.turnTimeoutSec * 1000 : null;
}

export function applyPlayerAction(
  state: TableState,
  userId: string,
  action: PlayerActionType,
  raiseToAmount?: number,
  nowMs = Date.now(),
  veraQuote?: string
): void {
  if (state.street === "waiting" || state.street === "showdown") {
    throw new Error("目前非行動階段");
  }
  if (state.actionSeat === null) {
    throw new Error("目前無人需要行動");
  }

  const actor = state.seats[state.actionSeat];
  if (!actor || actor.userId !== userId) {
    throw new Error("還沒輪到你行動");
  }

  if (veraQuote) {
    state.veraQuote = veraQuote;
  }

  const toCall = Math.max(0, state.currentBet - actor.betThisStreet);

  if (action === "fold") {
    actor.folded = true;
    actor.actedThisStreet = true;
    actor.lastActionText = "棄牌";
    state.lastEventText = `${actor.name} 選擇了 棄牌`;
    pushLog(state, `${actor.name} 棄牌`);
  } else if (action === "check") {
    if (toCall > 0) {
      throw new Error(`目前需跟注 ${toCall}，無法過牌`);
    }
    actor.actedThisStreet = true;
    actor.lastActionText = "過牌";
    state.lastEventText = `${actor.name} 選擇了 過牌`;
    pushLog(state, `${actor.name} 過牌`);
  } else if (action === "call") {
    const pay = Math.min(actor.stack, toCall);
    actor.stack -= pay;
    actor.betThisStreet += pay;
    actor.totalContributed += pay;
    state.pot += pay;
    actor.actedThisStreet = true;
    if (actor.stack === 0) {
      actor.allIn = true;
      actor.lastActionText = `All-in ${actor.betThisStreet}`;
      state.lastEventText = `${actor.name} 跟注 All-in (${actor.betThisStreet})`;
      pushLog(state, `${actor.name} 跟注 All-in (${actor.betThisStreet})`);
    } else {
      actor.lastActionText = pay === 0 ? "過牌" : `跟注 ${pay}`;
      state.lastEventText = pay === 0 ? `${actor.name} 選擇了 過牌` : `${actor.name} 跟注 ${pay}`;
      pushLog(state, `${actor.name} 跟注 ${pay}`);
    }
  } else if (action === "allin" || action === "raise") {
    const maxTotal = actor.betThisStreet + actor.stack;
    const targetTotal =
      action === "allin"
        ? maxTotal
        : Math.floor(raiseToAmount ?? 0);

    if (targetTotal <= actor.betThisStreet) {
      throw new Error("加注金額必須大於目前下注");
    }
    if (targetTotal > maxTotal) {
      throw new Error("籌碼不足");
    }

    const isAllIn = targetTotal === maxTotal;
    const minFullRaiseTo = state.currentBet + state.minRaiseIncrement;

    if (!isAllIn && targetTotal < Math.max(minFullRaiseTo, state.config.bigBlind)) {
      throw new Error(
        `最小加注額為 ${Math.max(minFullRaiseTo, state.config.bigBlind)}`
      );
    }

    const diff = targetTotal - actor.betThisStreet;
    actor.stack -= diff;
    actor.betThisStreet = targetTotal;
    actor.totalContributed += diff;
    state.pot += diff;
    actor.actedThisStreet = true;
    if (isAllIn) actor.allIn = true;

    if (targetTotal > state.currentBet) {
      const increment = targetTotal - state.currentBet;
      const isFullRaise = increment >= state.minRaiseIncrement;
      if (isFullRaise) {
        state.minRaiseIncrement = increment;
      }
      state.currentBet = targetTotal;

      // Reopen action for other active players who can still act
      for (const s of state.seats) {
        if (!s || s.userId === actor.userId || s.folded || s.allIn) continue;
        if (isFullRaise || s.betThisStreet < state.currentBet) {
          s.actedThisStreet = false;
        }
      }
    }

    actor.lastActionText = isAllIn
      ? `All-in ${targetTotal}`
      : state.currentBet === targetTotal && toCall === 0
      ? `下注 ${targetTotal}`
      : `加注至 ${targetTotal}`;
    state.lastEventText = `${actor.name} ${actor.lastActionText}`;
    pushLog(state, `${actor.name} ${actor.lastActionText}`);
  }

  // Check if hand ended by fold
  const remaining = state.seats.filter((s) => s !== null && !s.folded);
  if (remaining.length <= 1) {
    finishShowdown(state);
    return;
  }

  // Check if current betting street is finished
  const nextActor = findNextSeat(
    state.seats,
    actor.seatIndex,
    (p) =>
      !p.folded &&
      !p.allIn &&
      (!p.actedThisStreet || p.betThisStreet < state.currentBet)
  );

  if (nextActor === null) {
    advanceStreetOrShowdown(state, nowMs);
  } else {
    state.actionSeat = nextActor;
    state.turnDeadline = nowMs + state.config.turnTimeoutSec * 1000;
  }
}

export function handleTurnTimeout(state: TableState, nowMs = Date.now()): boolean {
  if (
    state.actionSeat === null ||
    state.turnDeadline === null ||
    nowMs < state.turnDeadline
  ) {
    return false;
  }
  const actor = state.seats[state.actionSeat];
  if (!actor) return false;

  actor.consecutiveTimeouts = (actor.consecutiveTimeouts ?? 0) + 1;
  if (actor.consecutiveTimeouts >= 2 && !actor.isBot) {
    actor.pendingLeave = true;
    pushLog(state, `⏰ ${actor.name} 連續 2 次行動超時，本手結束後將自動請離退幣`);
  }

  const toCall = Math.max(0, state.currentBet - actor.betThisStreet);
  applyPlayerAction(
    state,
    actor.userId,
    toCall === 0 ? "check" : "fold",
    undefined,
    nowMs
  );
  return true;
}

export function toPublicView(
  state: TableState,
  viewerUserId: string
): PublicTableView {
  let mySeatIndex: number | null = null;
  const isShowdown = state.street === "showdown";

  const seats: (PublicPlayerView | null)[] = state.seats.map((s) => {
    if (!s) return null;
    if (s.userId === viewerUserId) {
      mySeatIndex = s.seatIndex;
    }
    const showCards =
      s.userId === viewerUserId || (isShowdown && !s.folded && s.holeCards.length === 2);

    return {
      seatIndex: s.seatIndex,
      userId: s.userId,
      name: s.name,
      photoUrl: s.photoUrl,
      isBot: s.isBot,
      stack: s.stack,
      betThisStreet: s.betThisStreet,
      totalContributed: s.totalContributed,
      holeCards: showCards
        ? s.holeCards
        : s.holeCards.map(() => "hidden" as const),
      folded: s.folded,
      allIn: s.allIn,
      connected: s.connected,
      sittingOut: s.sittingOut,
      ready: s.ready,
      lastActionText: s.lastActionText,
    };
  });

  let myHandName: string | null = null;
  if (mySeatIndex !== null) {
    const me = state.seats[mySeatIndex];
    if (me && !me.folded && me.holeCards.length === 2) {
      if (state.communityCards.length >= 3) {
        myHandName = evaluateBestHand([...me.holeCards, ...state.communityCards]).categoryName;
      } else if (me.holeCards[0][0] === me.holeCards[1][0]) {
        myHandName = "口袋對子";
      } else {
        myHandName = "高牌（等待翻牌）";
      }
    }
  }

  return {
    roomId: state.roomId,
    handNumber: state.handNumber,
    config: state.config,
    street: state.street,
    seats,
    communityCards: state.communityCards,
    dealerSeat: state.dealerSeat,
    sbSeat: state.sbSeat,
    bbSeat: state.bbSeat,
    actionSeat: state.actionSeat,
    turnDeadline: state.turnDeadline,
    currentBet: state.currentBet,
    minRaiseTo: Math.max(
      state.currentBet + state.minRaiseIncrement,
      state.config.bigBlind
    ),
    pot: state.pot,
    winners: state.winners,
    logs: state.logs,
    veraQuote: state.veraQuote,
    lastEventText: state.lastEventText ?? null,
    countdownType: state.countdownType ?? null,
    countdownDeadline: state.countdownDeadline ?? null,
    myHandName,
    mySeatIndex,
  };
}
