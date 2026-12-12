<div align="center">

# ♠️ Vera Texas Hold'em (`TG_Poker`)

**Real-Time Multiplayer No-Limit Texas Hold'em for Telegram Groups**

[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers%20%2B%20Durable%20Objects-F38020?logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![WebSockets](https://img.shields.io/badge/Realtime-WebSocket%20Hibernation-0EA5E9)](#architecture)
[![Rake](https://img.shields.io/badge/Table%20Rake-0%25-16A34A)](#2-live-gameplay-showdown--0-rake-payouts)

[English](#english) · [繁體中文](#繁體中文)

</div>

---

## English

**Vera Texas Hold'em (`TG_Poker`)** brings 2–6 player **No-Limit Texas Hold'em** straight into Telegram groups and forum topics via `/poker` (integrated with [Vera-bot](https://github.com/rachelqwq419/Vera-bot)). Built on **Cloudflare Workers + SQLite-backed Durable Objects**, every room runs with instant WebSocket synchronization, zero cold-start sleep, **0% rake**, escrow-backed group Coin integration, and a zero-token solo practice mode against Vera AI.

---

### 1. Spectator Lobby, Flexible Buy-In & 10s Ready Countdown

- **Spectator Mode First**: Joining a room puts you in Spectator Mode so active hands are never disrupted; expand the bottom drawer anytime to sit down.
- **Custom Stakes & Free Buy-In**: On an empty table, choose `1/2`, `2/5`, or `5/10` Coin blinds and buy in anywhere from `10BB–100BB` (or start **Play vs Vera** solo practice with virtual chips and 0 LLM tokens).
- **All-Player Ready Check**: A hand never starts prematurely when the 2nd player joins—once every seated player clicks **Ready**, a 10-second countdown begins (automatically pausing if someone cancels or a new player joins).

<p align="center">
  <img src="docs/images/lobby.jpg" width="260" alt="Spectator & Buy-In Lobby" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="docs/images/ready-countdown.jpg" width="260" alt="Ready Check & 10s Countdown" />
</p>

---

### 2. Live Gameplay, Showdown & 0% Rake Payouts

- **Strict Server-Side Privacy**: Cryptographically unbiased shuffle (`crypto.getRandomValues`) with per-socket card filtering—opponent hole cards stay hidden on the server until Showdown. Tap your own seat anytime to mask or peek at your hand.
- **Clear Turn & Hand Guidance**: A glowing top banner tracks whose turn it is with a 25s timer, while your current best hand strength updates live above quick-bet presets (`Min`, `1/2 Pot`, `1x Pot`, `All-in`) and raise slider.
- **Side Pots, 0% Rake & Post-Hand Confirm**: Multi-tier All-in Side Pots settle automatically with **0% rake**. At Showdown, winning cards highlight with confetti and wait for all players to click **Confirm Next Hand** (5s countdown) before dealing again.

<p align="center">
  <img src="docs/images/gameplay-flop.jpg" width="260" alt="Live Flop Gameplay" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="docs/images/showdown.jpg" width="260" alt="Showdown & Confirm Next Hand" />
</p>

---

### 3. Built-In Guides & 3-Layer Anti-AFK Protection

- **Rules & 10-Tier Hand Rankings**: Always-available top-bar modals explain the 4 betting streets, actions, and full **Royal Flush (#1) → High Card (#10)** visual examples for newcomers.
- **Zero-Stall Anti-AFK Refunds**:
  1. **3-Minute Idle Kick**: Warns at 2m30s with an *"I'm Here"* button; auto-cashes out and refunds remaining Coins at 3m.
  2. **60-Second Disconnect Refund**: Closing or backgrounding the window auto-refunds after 60s.
  3. **2 Consecutive Turn Timeouts**: Automatically folds and refunds at the end of the hand.

<p align="center">
  <img src="docs/images/rules.jpg" width="260" alt="Built-in Rules Guide" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="docs/images/hand-rankings.jpg" width="260" alt="Hand Rankings Cheat Sheet" />
</p>

---

### Architecture

```text
Telegram Group (/poker via Vera-bot)
   │  HMAC-SHA256 signed launch URL (?room=...&uid=...&uname=...&ts=...&sig=...)
   ▼
Cloudflare Worker (src/index.ts)
   ├── Static Assets (public/)        ──► Responsive poker table WebApp
   ├── /api/avatar/:userId            ──► Telegram avatar proxy (via Vera-bot + fallback)
   ├── /api/balance                   ──► External Coin API balance lookup
   └── /ws/:roomId                    ──► Durable Object PokerRoom (1 instance per room)
                                          ├── WebSocket Hibernation API
                                          ├── DO Alarms (turn timer, countdowns, AFK check)
                                          └── SQLite storage (room_state & escrow_ledger)
```

<details>
<summary><strong>Project Structure & Deployment Guide</strong></summary>

```text
TG_Poker/
├── docs/images/            # Product walkthrough screenshots
├── public/
│   ├── index.html          # Floating WebApp UI, Rules & Hand Rankings modals
│   ├── style.css           # Luxury table & mobile 3-tier layout
│   ├── app.js              # WebSocket client, SVG cards, sound & confetti
│   └── vera-avatar.jpg     # Vera bot avatar asset
├── src/
│   ├── index.ts            # Worker entrypoint & avatar/balance routes
│   ├── roomDO.ts           # PokerRoom Durable Object (WebSocket, Alarms, Escrow)
│   ├── auth.ts             # HMAC-SHA256 URL token verification
│   ├── coinClient.ts       # External Coin API client (/get, /transfer)
│   ├── env.ts              # Worker environment bindings
│   └── engine/
│       ├── types.ts        # Game state & public view types
│       ├── cards.ts        # Cryptographic shuffle & 7-card best-5 evaluator
│       ├── pot.ts          # Main pot, side pots & odd-chip distribution
│       ├── table.ts        # No-Limit Hold'em state machine & privacy masking
│       └── veraAi.ts       # Zero-token algorithmic practice AI
├── test/
│   └── engine.test.ts      # Vitest unit tests for evaluator, side pots & rules
├── wrangler.jsonc          # Cloudflare Workers + Durable Objects + Assets config
├── tsconfig.json
└── package.json
```

1. **Prerequisites**: Node.js 20+, Cloudflare `wrangler` CLI, a Telegram Bot with `/setinline` and `/newgame` (`texas_poker`) enabled in `@BotFather`, and an external Coin API (`GET /get?key={uid}`, `POST /transfer`).
2. **Verify locally**:
   ```bash
   npm install
   npm run typecheck
   npm test
   ```
3. **Configure Secrets** (`npx wrangler secret put <KEY>`):
   - `COIN_API_URL`, `COIN_API_KEY`, `BOT_WALLET_ID`
   - `TELEGRAM_TOKEN` (optional fallback for profile photos)
   - `POKER_SIGNING_SECRET` (shared HMAC-SHA256 secret matching `Vera-bot`)
4. **Deploy**:
   ```bash
   npm run deploy
   ```
   Then set `POKER_WEBAPP_URL` and the matching `POKER_SIGNING_SECRET` on your `Vera-bot` Worker.

</details>

---

## 繁體中文

**薇拉的德州撲克（`TG_Poker`）** 是專為 Telegram 群組與話題打造的即時多人無限注德州撲克 WebApp，直接透過群組內 [Vera-bot](https://github.com/rachelqwq419/Vera-bot) 的 `/poker` 指令即可開桌。後端運行於 **Cloudflare Workers + SQLite Durable Objects**，免除休眠冷啟動、提供毫秒級 WebSocket 同步、**0% 抽水**、安全託管群組 Coin，並內建**零 LLM Token 消耗的單人薇拉陪練模式**。

---

### 1. 觀戰大廳、自由買入與 10 秒準備倒數

- **預設觀戰不打擾**：進房後先處於觀戰模式，可直接觀看檯面動態；點擊下方按鈕即可展開入座面板。
- **盲注與買入自由調整**：空桌時可切換 `1/2`、`2/5`、`5/10` 盲注級別，並於 `10BB～100BB` 範圍內自由帶入籌碼（亦可隨時點擊「單人同薇拉練習」，免 Coin 免 AI Token 免費開練）。
- **全員準備才開局**：第 2 人入座不會偷跑發牌；每位玩家透過牌桌中央醒目按鈕確認準備後，才會進入 **10 秒自動開局倒數**（期間有人取消或新玩家入座會自動暫停）。

<p align="center">
  <img src="docs/images/lobby.jpg" width="260" alt="觀戰與買入大廳" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="docs/images/ready-countdown.jpg" width="260" alt="全員準備 10 秒倒數" />
</p>

---

### 2. 即時連線對戰、攤牌高亮與 0% 抽水結算

- **底牌嚴格保密**：採用密碼學隨機洗牌（`crypto.getRandomValues`），對手底牌僅存於伺服器端直到攤牌才公開；點擊自己頭像亦可隨時遮蔽／顯示防窺。
- **即時行動與牌型提示**：頂部黃色提示條即時顯示「輪到誰行動」與 25 秒倒數，控制區上方同步顯示目前最佳牌型，並提供 `最小加注`、`1/2 底池`、`1x 底池`、`All-in` 快捷鍵與滑桿。
- **多層邊池、0% 抽水與局後確認**：All-in 自動拆分主池與邊池、贏家實拿 **100% 底池（0% 抽水）**。攤牌時獲勝五張牌發光並撒出彩帶，待全員按下「確認結果，準備下一手」後才倒數 5 秒開下一局；離座時立即將剩餘籌碼退回錢包。

<p align="center">
  <img src="docs/images/gameplay-flop.jpg" width="260" alt="翻牌圈即時對戰" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="docs/images/showdown.jpg" width="260" alt="攤牌結算與確認下一手" />
</p>

---

### 3. 新手規則對照表與三層防掛機退幣

- **📖 規則與 🃏 牌型速查**：頂部按鈕隨時打開「4 輪下注基本規則」與「第 1 名皇家同花順 → 第 10 名高牌」十種牌型範例，新手也能零門檻上手。
- **三層防呆自動請離（確保不卡房、不掉幣）**：
  1. **在線 3 分鐘無動作**：2 分半發出警告並提供「👋 我還在」按鈕，滿 3 分鐘自動離座退幣。
  2. **關閉視窗／背景待機 60 秒**：自動結算退還剩餘 Coin 並釋出座位。
  3. **連續 2 次行動超時**：該手牌結束後自動請離退幣。

<p align="center">
  <img src="docs/images/rules.jpg" width="260" alt="德州撲克基本規則" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="docs/images/hand-rankings.jpg" width="260" alt="牌型大小一覽" />
</p>

---

<details>
<summary><strong>開發驗證與 Cloudflare Workers 部署指令</strong></summary>

- **本地驗證與測試**：
  ```bash
  npm install
  npm run typecheck
  npm test
  ```
- **設定 Secrets**（`npx wrangler secret put <NAME>`）：
  - `COIN_API_URL`、`COIN_API_KEY`、`BOT_WALLET_ID`
  - `TELEGRAM_TOKEN`（選填，頭像代理備援）
  - `POKER_SIGNING_SECRET`（與 `Vera-bot` 共用的 HMAC-SHA256 簽章密鑰）
- **部署上線**：
  ```bash
  npm run deploy
  ```

</details>
