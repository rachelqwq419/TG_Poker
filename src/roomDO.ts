import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env";
import { getCoinBalance, transferCoin } from "./coinClient";
import {
  addPracticeBot,
  applyPlayerAction,
  countSeatedPlayers,
  createTableState,
  handleTurnTimeout,
  removePracticeBot,
  seatPlayer,
  startNewHand,
  toPublicView,
} from "./engine/table";
import type { PlayerActionType, TableState } from "./engine/types";
import { decideVeraAction, VERA_BOT_ID } from "./engine/veraAi";

const DISCONNECT_GRACE_MS = 60_000; // 斷線或切換至後台 60 秒自動退幣請離
const AFK_WARN_MS = 150_000; // 2 分 30 秒無動作發送警告
const AFK_KICK_MS = 180_000; // 3 分鐘無動作自動踢出並退幣

interface WsMeta {
  userId: string;
  userName: string;
}

type ClientMsg =
  | { type: "join_cash"; buyIn: number; seatIndex?: number }
  | { type: "rebuy"; amount: number }
  | { type: "leave" }
  | { type: "start_practice" }
  | { type: "stop_practice" }
  | { type: "reset_practice_chips" }
  | { type: "switch_to_cash" }
  | { type: "start_hand" }
  | { type: "next_hand" }
  | { type: "set_ready"; ready: boolean }
  | { type: "stay_active" }
  | { type: "set_stakes"; smallBlind: number; bigBlind: number }
  | { type: "update_photo"; photoUrl: string }
  | { type: "action"; action: PlayerActionType; amount?: number }
  | { type: "ping" };

export class PokerRoom extends DurableObject<Env> {
  private stateData: TableState | null = null;
  private nextAlarmReason: "vera" | "timeout" | "countdown" | "afk_check" | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS room_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        state_json TEXT NOT NULL,
        alarm_reason TEXT
      );
      CREATE TABLE IF NOT EXISTS escrow_ledger (
        user_id TEXT PRIMARY KEY,
        user_name TEXT NOT NULL,
        amount INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
  }

  private getState(roomId = "default"): TableState {
    if (this.stateData) return this.stateData;

    const row = this.ctx.storage.sql
      .exec<{ state_json: string; alarm_reason: string | null }>(
        `SELECT state_json, alarm_reason FROM room_state WHERE id = 1`
      )
      .toArray()[0];

    if (row) {
      this.stateData = JSON.parse(row.state_json) as TableState;
      this.nextAlarmReason =
        (row.alarm_reason as "vera" | "timeout" | "countdown" | "afk_check" | null) ?? null;
      return this.stateData;
    }

    this.stateData = createTableState(roomId);
    this.saveState();
    return this.stateData;
  }

  private saveState(): void {
    if (!this.stateData) return;
    this.ctx.storage.sql.exec(
      `INSERT INTO room_state (id, state_json, alarm_reason)
       VALUES (1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         state_json = excluded.state_json,
         alarm_reason = excluded.alarm_reason`,
      JSON.stringify(this.stateData),
      this.nextAlarmReason
    );
  }

  private upsertEscrow(userId: string, userName: string, amount: number): void {
    if (amount <= 0) {
      this.ctx.storage.sql.exec(
        `DELETE FROM escrow_ledger WHERE user_id = ?`,
        userId
      );
      return;
    }
    this.ctx.storage.sql.exec(
      `INSERT INTO escrow_ledger (user_id, user_name, amount, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         user_name = excluded.user_name,
         amount = excluded.amount,
         updated_at = excluded.updated_at`,
      userId,
      userName,
      amount,
      Date.now()
    );
  }

  private async scheduleAlarm(): Promise<void> {
    const state = this.getState();
    if (
      state.street !== "waiting" &&
      state.street !== "showdown" &&
      state.actionSeat !== null
    ) {
      const actor = state.seats[state.actionSeat];
      if (actor?.userId === VERA_BOT_ID) {
        this.nextAlarmReason = "vera";
        this.saveState();
        await this.ctx.storage.setAlarm(Date.now() + 1200);
        return;
      }
      if (state.turnDeadline) {
        this.nextAlarmReason = "timeout";
        this.saveState();
        await this.ctx.storage.setAlarm(state.turnDeadline);
        return;
      }
    }

    if (
      (state.street === "waiting" || state.street === "showdown") &&
      state.countdownDeadline
    ) {
      this.nextAlarmReason = "countdown";
      this.saveState();
      await this.ctx.storage.setAlarm(state.countdownDeadline);
      return;
    }

    // Arm AFK / disconnect check alarm whenever any human is seated in waiting/showdown
    let earliestCheck: number | null = null;
    for (const s of state.seats) {
      if (!s || s.isBot) continue;
      let candidate: number;
      if (!s.connected && s.disconnectedAt) {
        candidate = s.disconnectedAt + DISCONNECT_GRACE_MS;
      } else {
        const lastAct = s.lastInteractionAt ?? Date.now();
        candidate = s.afkWarned ? lastAct + AFK_KICK_MS : lastAct + AFK_WARN_MS;
      }
      if (earliestCheck === null || candidate < earliestCheck) {
        earliestCheck = candidate;
      }
    }

    if (earliestCheck !== null) {
      this.nextAlarmReason = "afk_check";
      this.saveState();
      await this.ctx.storage.setAlarm(Math.max(Date.now() + 1000, earliestCheck));
      return;
    }

    this.nextAlarmReason = null;
    this.saveState();
    await this.ctx.storage.deleteAlarm();
  }

  private touchSeatActivity(state: TableState, userId: string): void {
    const seat = state.seats.find((s) => s?.userId === userId);
    if (seat) {
      seat.lastInteractionAt = Date.now();
      seat.afkWarned = false;
      seat.consecutiveTimeouts = 0;
    }
  }

  private evaluateReadyCountdown(state: TableState): void {
    if (state.street !== "waiting" && state.street !== "showdown") {
      state.countdownType = null;
      state.countdownDeadline = null;
      return;
    }

    // Remove busted non-bot seats or mark sittingOut; only count players with stack > 0
    const eligible = state.seats.filter(
      (s): s is NonNullable<typeof s> => s !== null && s.stack > 0 && !s.pendingLeave
    );

    if (eligible.length >= 2 && eligible.every((s) => s.ready)) {
      const targetType = state.street === "waiting" ? "start" : "next";
      if (!state.countdownDeadline || state.countdownType !== targetType) {
        const delayMs = targetType === "start" ? 10_000 : 5_000;
        state.countdownType = targetType;
        state.countdownDeadline = Date.now() + delayMs;
        state.lastEventText =
          targetType === "start"
            ? "全員已準備！10 秒後自動開始遊戲！"
            : "全員已確認！5 秒後自動開始下一手！";
      }
    } else {
      if (state.countdownDeadline) {
        state.countdownType = null;
        state.countdownDeadline = null;
      }
    }
  }

  private broadcastState(): void {
    const state = this.getState();
    for (const ws of this.ctx.getWebSockets()) {
      const meta = ws.deserializeAttachment() as WsMeta | null;
      if (!meta) continue;
      try {
        ws.send(
          JSON.stringify({
            type: "state",
            data: toPublicView(state, meta.userId),
          })
        );
      } catch {
        // Ignore closed socket
      }
    }
  }

  private sendToUser(userId: string, payload: unknown): void {
    const msg = JSON.stringify(payload);
    for (const ws of this.ctx.getWebSockets()) {
      const meta = ws.deserializeAttachment() as WsMeta | null;
      if (meta?.userId === userId) {
        try {
          ws.send(msg);
        } catch {
          // Ignore
        }
      }
    }
  }

  private resetTableState(
    state: TableState,
    mode: "cash" | "practice",
    message: string
  ): void {
    state.config.mode = mode;
    state.handNumber = 0;
    state.street = "waiting";
    state.seats = Array.from({ length: state.config.maxSeats }, () => null);
    state.deck = [];
    state.communityCards = [];
    state.dealerSeat = 0;
    state.sbSeat = 0;
    state.bbSeat = 0;
    state.actionSeat = null;
    state.turnDeadline = null;
    state.currentBet = 0;
    state.minRaiseIncrement = state.config.bigBlind;
    state.pot = 0;
    state.winners = [];
    state.veraQuote = null;
    state.lastEventText = message;
    state.logs = [message];
  }

  private syncCashEscrow(state: TableState): void {
    if (state.config.mode !== "cash") return;
    for (const s of state.seats) {
      if (s && !s.isBot) {
        this.upsertEscrow(s.userId, s.name, s.stack);
      }
    }
  }

  private async cashOutSeat(seatIndex: number): Promise<void> {
    const state = this.getState();
    const seat = state.seats[seatIndex];
    if (!seat) return;

    const uid = seat.userId;
    const uname = seat.name;
    const stackToReturn = seat.stack;

    if (state.config.mode === "cash" && !seat.isBot) {
      if (stackToReturn > 0) {
        const ok = await transferCoin(
          this.env,
          this.env.BOT_WALLET_ID,
          uid,
          stackToReturn
        );
        if (!ok) {
          this.sendToUser(uid, {
            type: "error",
            message: "退還 Coin 至錢包失敗，籌碼已安全保留在託管帳本，請稍後再試",
          });
          return;
        }
        this.sendToUser(uid, {
          type: "info",
          message: `已結算並退還 ${stackToReturn} Coin 至你的錢包`,
        });
      }
      this.upsertEscrow(uid, uname, 0);
      const newBal = await getCoinBalance(this.env, uid);
      this.sendToUser(uid, { type: "balance", balance: newBal });
    }

    state.seats[seatIndex] = null;
    state.logs.push(`${uname} 已離座`);
  }

  private async processPendingLeaves(): Promise<void> {
    const state = this.getState();
    for (let i = 0; i < state.seats.length; i++) {
      const s = state.seats[i];
      if (s && s.pendingLeave) {
        await this.cashOutSeat(i);
      }
    }
    const humanCount = state.seats.filter((s) => s !== null && !s.isBot).length;
    if (humanCount === 0) {
      this.resetTableState(state, "cash", "所有玩家已離座，牌桌已重置等待開局！");
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const roomId = url.searchParams.get("room") || "default";
    const userId = url.searchParams.get("uid") || "";
    const userName = url.searchParams.get("uname") || `Player_${userId.slice(-4)}`;

    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ userId, userName } satisfies WsMeta);

    const state = this.getState(roomId);
    const existing = state.seats.find((s) => s?.userId === userId);
    if (existing) {
      existing.connected = true;
      existing.disconnectedAt = null;
      existing.name = userName;
      this.saveState();
    }

    server.send(
      JSON.stringify({
        type: "state",
        data: toPublicView(state, userId),
      })
    );

    if (userId) {
      this.ctx.waitUntil(
        getCoinBalance(this.env, userId).then((bal) => {
          try {
            server.send(JSON.stringify({ type: "balance", balance: bal }));
          } catch {
            // Ignore
          }
        })
      );
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string") return;
    const meta = ws.deserializeAttachment() as WsMeta | null;
    if (!meta) return;

    let msg: ClientMsg;
    try {
      msg = JSON.parse(message) as ClientMsg;
    } catch {
      return;
    }

    if (msg.type === "ping") {
      ws.send(JSON.stringify({ type: "pong" }));
      return;
    }

    const state = this.getState();
    const { userId, userName } = meta;
    const photoUrl = `/api/avatar/${encodeURIComponent(userId)}?uname=${encodeURIComponent(userName)}`;

    try {
      if (msg.type === "join_cash") {
        if (state.config.mode === "practice") {
          throw new Error("目前為單人練習模式，請先切換回真錢對戰桌");
        }
        const buyIn = Math.floor(msg.buyIn);
        if (buyIn < state.config.minBuyIn || buyIn > state.config.maxBuyIn) {
          throw new Error(
            `買入金額須介於 ${state.config.minBuyIn} ～ ${state.config.maxBuyIn} Coin`
          );
        }
        if (state.seats.some((s) => s?.userId === userId)) {
          throw new Error("你已經在座位上了");
        }

        const bal = await getCoinBalance(this.env, userId);
        if (bal < buyIn) {
          throw new Error(`餘額不足！你目前餘額為 ${bal} Coin`);
        }

        const transferred = await transferCoin(
          this.env,
          userId,
          this.env.BOT_WALLET_ID,
          buyIn
        );
        if (!transferred) {
          throw new Error("Coin 扣款失敗，請確認錢包餘額或稍後再試");
        }

        removePracticeBot(state);
        seatPlayer(state, {
          userId,
          name: userName,
          photoUrl,
          buyIn,
          seatIndex: msg.seatIndex,
        });
        this.upsertEscrow(userId, userName, buyIn);

        const newBal = await getCoinBalance(this.env, userId);
        this.sendToUser(userId, { type: "balance", balance: newBal });

        // Never auto-start immediately when 2nd+ player sits down; require all players to click Ready
        state.lastEventText = `${userName} 已入座！請所有玩家點擊「準備開局」`;
        this.evaluateReadyCountdown(state);
      } else if (msg.type === "stay_active") {
        this.touchSeatActivity(state, userId);
        this.sendToUser(userId, { type: "info", message: "已確認你還在線上，繼續保留座位！" });
      } else if (msg.type === "set_ready") {
        if (state.street !== "waiting" && state.street !== "showdown") {
          throw new Error("目前牌局尚在進行中");
        }
        const seat = state.seats.find((s) => s?.userId === userId);
        if (!seat) throw new Error("你尚未入座");
        if (msg.ready && seat.stack <= 0) {
          throw new Error("籌碼不足，請先補充籌碼或重新領取籌碼");
        }
        this.touchSeatActivity(state, userId);
        seat.ready = Boolean(msg.ready);
        if (seat.ready) {
          state.lastEventText =
            state.street === "showdown"
              ? `${userName} 已確認結果，準備下一手`
              : `${userName} 已準備就緒`;
        } else {
          state.lastEventText = `${userName} 取消了準備`;
        }
        this.evaluateReadyCountdown(state);
      } else if (msg.type === "rebuy") {
        if (state.config.mode !== "cash") {
          throw new Error("練習模式請使用免費重置籌碼");
        }
        if (state.street !== "waiting" && state.street !== "showdown") {
          throw new Error("請等這手牌結束後再補碼");
        }
        const seat = state.seats.find((s) => s?.userId === userId);
        if (!seat) throw new Error("你尚未入座");

        const amount = Math.floor(msg.amount);
        if (amount <= 0 || seat.stack + amount > state.config.maxBuyIn) {
          throw new Error(`補碼後總籌碼不可超過 ${state.config.maxBuyIn} Coin`);
        }

        const bal = await getCoinBalance(this.env, userId);
        if (bal < amount) throw new Error(`餘額不足 (${bal} Coin)`);

        const ok = await transferCoin(
          this.env,
          userId,
          this.env.BOT_WALLET_ID,
          amount
        );
        if (!ok) throw new Error("補碼轉帳失敗");

        seat.stack += amount;
        seat.sittingOut = false;
        this.touchSeatActivity(state, userId);
        this.upsertEscrow(userId, userName, seat.stack);
        const newBal = await getCoinBalance(this.env, userId);
        this.sendToUser(userId, { type: "balance", balance: newBal });
        state.logs.push(`${userName} 補碼 ${amount} Coin`);
        this.evaluateReadyCountdown(state);
      } else if (msg.type === "leave") {
        const idx = state.seats.findIndex((s) => s?.userId === userId);
        if (idx !== -1) {
          const seat = state.seats[idx]!;
          if (state.street === "waiting" || state.street === "showdown") {
            await this.cashOutSeat(idx);
            const remainingHumans = state.seats.filter((s) => s !== null && !s.isBot).length;
            if (state.config.mode === "practice" || remainingHumans === 0) {
              this.resetTableState(state, "cash", "已離座，牌桌已重置等待新玩家！");
            } else {
              this.evaluateReadyCountdown(state);
            }
          } else {
            seat.pendingLeave = true;
            if (state.actionSeat === idx) {
              applyPlayerAction(state, userId, "fold");
            } else {
              seat.folded = true;
            }
            if ((state.street as string) === "showdown") {
              await this.processPendingLeaves();
            } else {
              this.sendToUser(userId, {
                type: "info",
                message: "已預約離座，本手結束後將自動退還剩餘籌碼",
              });
            }
          }
        }
      } else if (msg.type === "start_practice") {
        const hasRealCashPlayers =
          state.config.mode === "cash" &&
          state.seats.some((s) => s !== null && !s.isBot);
        if (hasRealCashPlayers) {
          throw new Error("目前真錢桌已有玩家在座，無法直接切換為練習模式");
        }
        this.resetTableState(state, "practice", "已開啟薇拉單人練習場（免費虛擬籌碼）！");
        seatPlayer(state, {
          userId,
          name: userName,
          photoUrl,
          buyIn: 200,
        });
        addPracticeBot(state, 200);
        startNewHand(state);
      } else if (msg.type === "reset_practice_chips") {
        if (state.config.mode !== "practice") {
          throw new Error("僅限練習模式使用");
        }
        if (state.street !== "waiting" && state.street !== "showdown") {
          throw new Error("請等這手牌結束");
        }
        state.handNumber = 0;
        for (const s of state.seats) {
          if (s) {
            s.stack = 200;
            s.sittingOut = false;
            s.lastInteractionAt = Date.now();
            s.afkWarned = false;
          }
        }
        startNewHand(state);
      } else if (msg.type === "stop_practice" || msg.type === "switch_to_cash") {
        if (state.config.mode !== "practice") return;
        this.resetTableState(
          state,
          "cash",
          "已結束單人練習並切換回真錢對戰桌，請選擇買入金額入座！"
        );
      } else if (msg.type === "set_stakes") {
        if (state.street !== "waiting" || countSeatedPlayers(state) > 0) {
          throw new Error("僅限空桌等待時調整盲注級別");
        }
        const sb = Math.floor(msg.smallBlind);
        const bb = Math.floor(msg.bigBlind);
        if (sb <= 0 || bb < sb * 2) {
          throw new Error("無效的盲注設定");
        }
        state.config.smallBlind = sb;
        state.config.bigBlind = bb;
        state.config.minBuyIn = bb * 10;
        state.config.maxBuyIn = bb * 100;
        state.minRaiseIncrement = bb;
        state.logs.push(`盲注已調整為 ${sb}/${bb} Coin（買入 ${bb * 10}～${bb * 100}）`);
      } else if (msg.type === "start_hand" || msg.type === "next_hand") {
        if (state.street !== "waiting" && state.street !== "showdown") {
          throw new Error("牌局尚在進行中");
        }
        const seat = state.seats.find((s) => s?.userId === userId);
        if (!seat) throw new Error("你尚未入座");
        if (seat.stack <= 0) throw new Error("籌碼不足，請先補充籌碼");
        this.touchSeatActivity(state, userId);
        seat.ready = true;
        this.evaluateReadyCountdown(state);
      } else if (msg.type === "update_photo") {
        const seat = state.seats.find((s) => s?.userId === userId);
        if (seat && msg.photoUrl && /^https:\/\//.test(msg.photoUrl)) {
          seat.photoUrl = msg.photoUrl;
        }
      } else if (msg.type === "action") {
        this.touchSeatActivity(state, userId);
        applyPlayerAction(state, userId, msg.action, msg.amount);
        if (state.street === "showdown") {
          this.syncCashEscrow(state);
          await this.processPendingLeaves();
        }
      }

      this.saveState();
      this.broadcastState();
      await this.scheduleAlarm();
    } catch (err: any) {
      ws.send(
        JSON.stringify({
          type: "error",
          message: err?.message || "操作失敗",
        })
      );
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const meta = ws.deserializeAttachment() as WsMeta | null;
    if (!meta) return;

    const state = this.getState();
    const stillConnected = this.ctx.getWebSockets().some((client) => {
      if (client === ws) return false;
      const m = client.deserializeAttachment() as WsMeta | null;
      return m?.userId === meta.userId;
    });

    if (!stillConnected) {
      const seat = state.seats.find((s) => s?.userId === meta.userId);
      if (seat) {
        seat.connected = false;
        seat.disconnectedAt = Date.now();
        this.saveState();
        this.broadcastState();
        await this.scheduleAlarm();
      }
    }
  }

  async alarm(): Promise<void> {
    const state = this.getState();
    const reason = this.nextAlarmReason;

    if (reason === "vera") {
      if (
        state.street !== "waiting" &&
        state.street !== "showdown" &&
        state.actionSeat !== null &&
        state.seats[state.actionSeat]?.userId === VERA_BOT_ID
      ) {
        const decision = decideVeraAction(state);
        applyPlayerAction(
          state,
          VERA_BOT_ID,
          decision.action,
          decision.raiseTo,
          Date.now(),
          decision.quote
        );
        if ((state.street as string) === "showdown") {
          await this.processPendingLeaves();
        }
      }
    } else if (reason === "timeout") {
      handleTurnTimeout(state, Date.now());
      if (state.street === "showdown") {
        this.syncCashEscrow(state);
        await this.processPendingLeaves();
      }
    } else if (reason === "countdown") {
      if (state.street === "waiting" || state.street === "showdown") {
        await this.processPendingLeaves();
        const eligible = state.seats.filter(
          (s): s is NonNullable<typeof s> => s !== null && s.stack > 0 && !s.pendingLeave
        );
        if (eligible.length >= 2 && eligible.every((s) => s.ready)) {
          startNewHand(state);
        } else {
          state.countdownType = null;
          state.countdownDeadline = null;
        }
      }
    } else if (reason === "afk_check") {
      const now = Date.now();
      for (let i = 0; i < state.seats.length; i++) {
        const s = state.seats[i];
        if (!s || s.isBot) continue;

        const isDisconnectedTimeout =
          !s.connected &&
          s.disconnectedAt &&
          now - s.disconnectedAt >= DISCONNECT_GRACE_MS - 500;
        const lastAct = s.lastInteractionAt ?? now;
        const isAfkTimeout = now - lastAct >= AFK_KICK_MS - 500;

        if (isDisconnectedTimeout || isAfkTimeout) {
          const kickedUid = s.userId;
          const kickedName = s.name;
          const reasonMsg = isDisconnectedTimeout
            ? "⏰ 偵測到你已離線或背景待機超過 60 秒，系統已自動幫你離座並退還剩餘籌碼！"
            : "⏰ 因超過 3 分鐘未進行任何操作，系統已自動請離並退還剩餘籌碼！";
          await this.cashOutSeat(i);
          this.sendToUser(kickedUid, { type: "kicked", message: reasonMsg });
          state.lastEventText = `${kickedName} 因長時間未動作已自動離座`;
        } else if (s.connected && !s.afkWarned && now - lastAct >= AFK_WARN_MS - 500) {
          s.afkWarned = true;
          this.sendToUser(s.userId, {
            type: "afk_warn",
            message: "⚠️ 你已超過 2 分半鐘無操作，30 秒後將自動離座退幣！",
          });
        }
      }

      const remainingHumans = state.seats.filter((s) => s !== null && !s.isBot).length;
      if (remainingHumans === 0) {
        this.resetTableState(state, "cash", "牌桌無人或已閒置超時，已重置等待新玩家！");
      } else {
        this.evaluateReadyCountdown(state);
      }
    }

    this.saveState();
    this.broadcastState();
    await this.scheduleAlarm();
  }
}
