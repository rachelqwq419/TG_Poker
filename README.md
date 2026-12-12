# Vera Texas Hold'em (`TG_Poker`)

[English](#english) | [繁體中文](#繁體中文)

> **Real-time multiplayer No-Limit Texas Hold'em for Telegram Groups** — powered by **Cloudflare Workers**, **SQLite-backed Durable Objects**, and **WebSocket Hibernation**, with **0% rake**, escrow-backed group Coin integration, and a zero-token solo practice AI mode.

---

## English

### Overview

**Vera Texas Hold'em (`TG_Poker`)** is a real-time multiplayer poker WebApp launched directly inside Telegram group chats and forum topics via `/poker` (integrated with [Vera-bot](https://github.com/rachelqwq419/Vera-bot)). Players open the Telegram floating game window, spectate live tables, buy in with group Coins, play full No-Limit Texas Hold'em with 2–6 players, or challenge Vera AI in a free zero-token practice mode.

### Key Features

- **Real-Time 2–6 Player No-Limit Texas Hold'em**
  - Authentic dealer button (`D`), Small Blind (`SB`), Big Blind (`BB`), and Heads-Up rotation rules.
  - Configurable blind levels (`1/2`, `2/5`, `5/10` Coin) with flexible `10BB–100BB` buy-in and between-hand rebuys.
  - Full No-Limit betting (`Fold`, `Check`, `Call`, `Raise`, `All-in`) with quick-bet presets (`Min`, `1/2 Pot`, `1x Pot`, `All-in`), strict Min-Raise validation, multi-tier **Side Pots**, and odd-chip clockwise distribution.
- **Privacy-First Server Authority**
  - Cryptographically unbiased Fisher-Yates shuffle (`crypto.getRandomValues`).
  - Hole cards are strictly filtered per WebSocket connection on the server and never leaked to opponents until Showdown.
  - Signed HMAC-SHA256 launch tokens prevent URL `uid` spoofing.
- **0% Rake & Escrow-Safe Coin API Integration**
  - **One-time Buy-in / Cash-out**: Players transfer their chosen buy-in once to `BOT_WALLET_ID` when sitting down, play at zero latency with table chips, and receive their exact remaining stack back upon leaving—with **0% rake**.
  - **SQLite Escrow Ledger**: Each room persists active table state and escrowed balances inside Durable Object SQLite storage (`ctx.storage.sql`).
- **Multiplayer Ready & Anti-AFK Safeguards**
  - **Ready Check & Countdown**: Requires all seated players to click Ready (10s start countdown) before dealing, and Confirm (5s next-hand countdown) after Showdown.
  - **3-Layer AFK Auto-Kick**: Warns at 2m30s and auto-refunds at 3m of inactivity, auto-refunds 60s after disconnect/backgrounding, and auto-leaves after 2 consecutive turn timeouts (25s per turn).
- **Zero-Token Solo Practice Mode ("Play vs Vera")**
  - Pure algorithmic poker AI (preflop hand strength + postflop evaluator + pot odds + character quotes) using virtual chips—**0 LLM tokens** and **0 real Coins**, with instant abort anytime.
- **Beginner-Friendly UI/UX**
  - Spectator mode by default before sitting down.
  - Live turn & waiting status banner, 5-street progress bar, real-time current hand strength indicator, built-in **Rules** guide, and visual **10-Tier Hand Rankings** cheat sheet.

### Screenshots

| Spectator & Buy-In Lobby | Ready & 10s Countdown | Live Flop Gameplay |
| :---: | :---: | :---: |
| ![Lobby](docs/images/lobby.jpg) | ![Ready Countdown](docs/images/ready-countdown.jpg) | ![Flop Gameplay](docs/images/gameplay-flop.jpg) |

| Showdown & Confirm Next Hand | Rules Guide | Hand Rankings |
| :---: | :---: | :---: |
| ![Showdown](docs/images/showdown.jpg) | ![Rules](docs/images/rules.jpg) | ![Hand Rankings](docs/images/hand-rankings.jpg) |

### Architecture

```text
Telegram Group (/poker via Vera-bot)
   │  HMAC-signed WebApp launch URL (?room=...&uid=...&uname=...&ts=...&sig=...)
   ▼
Cloudflare Worker (src/index.ts)
   ├── Static Assets (public/)        ──► Mobile & desktop poker table UI
   ├── /api/avatar/:userId            ──► Telegram avatar proxy (via Vera-bot + fallback)
   ├── /api/balance                   ──► Coin API balance lookup
   └── /ws/:roomId                    ──► Durable Object PokerRoom (1 isolate per room)
                                          ├── WebSocket Hibernation API
                                          ├── DO Alarms (turn timer, countdowns, AFK check)
                                          └── SQLite storage (room_state & escrow_ledger)
```

### Project Structure

```text
TG_Poker/
├── public/
│   ├── index.html          # Floating WebApp UI, Rules & Hand Rankings modals
│   ├── style.css           # Responsive luxury table & mobile 3-tier layout
│   ├── app.js              # WebSocket client, SVG cards, sound & confetti
│   └── vera-avatar.jpg     # Vera bot avatar asset
├── src/
│   ├── index.ts            # Cloudflare Worker entrypoint & avatar/balance routes
│   ├── roomDO.ts           # PokerRoom Durable Object (WebSocket, Alarms, Escrow)
│   ├── auth.ts             # HMAC-SHA256 URL token verification
│   ├── coinClient.ts       # External Coin API client (/get, /transfer)
│   ├── env.ts              # Worker environment bindings
│   └── engine/
│       ├── types.ts        # Game state & public view types
│       ├── cards.ts        # Secure shuffle & 7-card best-5 evaluator
│       ├── pot.ts          # Main pot, side pots & odd-chip distribution
│       ├── table.ts        # No-Limit Hold'em state machine & privacy masking
│       └── veraAi.ts       # Zero-token algorithmic practice AI
├── test/
│   └── engine.test.ts      # Vitest unit tests for evaluator, side pots & rules
├── wrangler.jsonc          # Cloudflare Workers + Durable Objects + Assets config
├── tsconfig.json
└── package.json
```

### Deployment & Setup

#### 1. Prerequisites
- Node.js 20+
- A [Cloudflare](https://dash.cloudflare.com/) account (`wrangler` CLI)
- A Telegram Bot with **Inline Mode** (`/setinline`) and a **Game** (`/newgame`, short name `texas_poker`) configured in `@BotFather`
- External Coin API (`GET /get?key={uid}` and `POST /transfer` with `X-API-Key`)

#### 2. Install & Verify Locally

```bash
npm install
npm run typecheck
npm test
```

#### 3. Configure Secrets (`wrangler secret put`)

| Secret / Variable | Required | Description |
| :--- | :---: | :--- |
| `COIN_API_URL` | Yes | Base URL of the external Coin API |
| `COIN_API_KEY` | Yes | API key sent via `X-API-Key` header |
| `BOT_WALLET_ID` | Yes | Escrow wallet ID holding table buy-ins |
| `TELEGRAM_TOKEN` | Optional | Bot token fallback for Telegram profile photos |
| `POKER_SIGNING_SECRET` | Recommended | Shared HMAC-SHA256 secret matching `Vera-bot` |

Copy `.dev.vars.example` to `.dev.vars` for local `npm run dev` testing.

#### 4. Deploy to Cloudflare Workers

```bash
npm run deploy
```

Then configure `POKER_WEBAPP_URL` and the same `POKER_SIGNING_SECRET` on your `Vera-bot` Worker so `/poker` issues signed launch links.

---

## 繁體中文

### 專案簡介

**薇拉的德州撲克（`TG_Poker`）** 是專為 Telegram 群組與話題打造的即時多人無限注德州撲克遊戲。玩家在群組內輸入 `/poker`（整合於 [Vera-bot](https://github.com/rachelqwq419/Vera-bot)）即可開啟浮動遊戲視窗，支援 **2～6 人即時連線對戰**、**0% 抽水**、對接群組原有 Coin 金流託管，並內建**零 LLM Token 消耗的單人薇拉陪練模式**。

### 核心功能特色

- **完整 2～6 人無限注德州撲克規則**
  - 支援標準莊家鈕（`D`）、小盲（`SB`）、大盲（`BB`）順時針輪轉，2 人局自動套用單挑（Heads-Up）盲注與先手規則。
  - 空桌可切換盲注級別（`1/2`、`2/5`、`5/10` Coin），支援 `10BB～100BB` 自由買入與局間補碼。
  - 支援棄牌、過牌、跟注、自由加注滑桿、快捷加注（最小加注、`1/2 底池`、`1x 底池`、`All-in`），嚴格檢核 Min-Raise 與多層 **邊池（Side Pot）** 拆分結算。
- **底牌嚴格保密與防偽驗證**
  - 採用密碼學安全隨機洗牌（`crypto.getRandomValues`）。
  - 所有底牌由伺服器依 WebSocket 連線身分過濾，局中不會將對手底牌傳給前端，直到攤牌才公開。
  - 透過 HMAC-SHA256 簽章網址防止竄改 `uid`。
- **0% 抽水與買入託管安全機制**
  - **入座買入、離座退幣**：入座時一次將買入金額轉入 `BOT_WALLET_ID` 託管，局內毫秒級結算、**0% 抽水**，離座時自動將剩餘籌碼全額退回錢包。
  - **SQLite 託管帳本**：每個房間透過 Durable Object 內置 SQLite 持久化牌桌狀態與託管餘額。
- **多人準備倒數與三層防掛機保護**
  - **全員準備／確認機制**：第 2 人入座不會偷跑，須場內玩家點擊「準備開局」後倒數 **10 秒**自動發牌；攤牌結束須全員點擊「確認結果」後倒數 **5 秒**進入下一手。
  - **防卡房自動請離**：在線無動作 2 分 30 秒發出警告、滿 **3 分鐘**自動離座並退還 Coin；關閉視窗／背景待機 **60 秒**自動退幣請離；局中連續 2 次行動超時將於該手結束後自動請離。
- **單人同薇拉免費練習（0 Token）**
  - 純演算法撲克 AI（翻前牌力＋翻後牌型與底池賠率計算＋薇拉專屬台詞），使用虛擬籌碼計數，不消耗 AI Token 與真實 Coin，並支援隨時「即時中止練習」。
- **新手友善介面設計**
  - 進房預設「觀戰模式」，不影響他人對局亦可隨時加入；支援即時顯示目前牌型、五階段進度條、行動提醒與內建「**📖 規則說明**」、「**🃏 牌型大小一覽表**」。

### 畫面預覽

| 觀戰與買入大廳 | 全員準備 10 秒倒數 | 翻牌圈即時對戰 |
| :---: | :---: | :---: |
| ![Lobby](docs/images/lobby.jpg) | ![Ready Countdown](docs/images/ready-countdown.jpg) | ![Flop Gameplay](docs/images/gameplay-flop.jpg) |

| 攤牌結算與確認下一手 | 新手規則說明 | 十種牌型大小對照 |
| :---: | :---: | :---: |
| ![Showdown](docs/images/showdown.jpg) | ![Rules](docs/images/rules.jpg) | ![Hand Rankings](docs/images/hand-rankings.jpg) |

### 技術架構與部署

- **執行環境**：Cloudflare Workers + Durable Objects（`new_sqlite_classes` + WebSocket Hibernation）+ Static Assets（免 Render 15 分鐘休眠）
- **本地驗證指令**：
  ```bash
  npm install
  npm run typecheck
  npm test
  ```
- **部署指令**：
  ```bash
  npm run deploy
  ```
- **環境密鑰（`wrangler secret put`）**：`COIN_API_URL`、`COIN_API_KEY`、`BOT_WALLET_ID`、`TELEGRAM_TOKEN`（選填）、`POKER_SIGNING_SECRET`（須與 `Vera-bot` 一致）。
