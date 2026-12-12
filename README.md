<div align="center">

# ♠️ Vera Texas Hold'em (`TG_Poker`)

**Real-Time Multiplayer No-Limit Texas Hold'em for Telegram Groups**

[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers%20%2B%20Durable%20Objects-F38020?logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![WebSockets](https://img.shields.io/badge/Realtime-WebSocket%20Hibernation-0EA5E9)](#architecture)
[![Rake](https://img.shields.io/badge/Table%20Rake-0%25-16A34A)](#key-features)

[English](#english) · [繁體中文](#繁體中文)

</div>

---

## English

**Vera Texas Hold'em (`TG_Poker`)** brings full 2–6 player **No-Limit Texas Hold'em** straight into Telegram group chats and forum topics via `/poker` (powered by [Vera-bot](https://github.com/rachelqwq419/Vera-bot)). Hosted on **Cloudflare Workers + SQLite-backed Durable Objects**, every table runs with sub-50ms WebSocket updates, zero cold-start sleep, **0% rake**, escrow-backed group Coin integration, and a zero-token solo practice mode against Vera AI.

---

### Feature Walkthrough

<table>
  <tr>
    <td width="250" align="center">
      <img src="docs/images/lobby.jpg" width="230" alt="Spectator & Buy-In Lobby" />
    </td>
    <td valign="top">
      <h3>1. Spectator Mode & Flexible Buy-In Lobby</h3>
      <p>Players enter any group table in <strong>Spectator Mode</strong> first—never interrupting an active hand. From the expandable bottom drawer, anyone can:</p>
      <ul>
        <li><strong>Configure Table Stakes</strong> (when empty): switch between <code>1/2</code>, <code>2/5</code>, or <code>5/10</code> Coin blinds.</li>
        <li><strong>Choose Buy-In Freely</strong>: pick any stack between <code>10BB–100BB</code> (e.g., <code>20–200 Coin</code> on a <code>1/2</code> table).</li>
        <li><strong>One-Tap Solo Practice</strong>: launch a free virtual-chip match against Vera AI without spending Coins or LLM tokens.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>2. All-Player Ready Check & 10s Start Countdown</h3>
      <p>No more premature dealing the moment a 2nd player sits down. The table waits for every seated player to confirm before starting:</p>
      <ul>
        <li><strong>Clear Center Call-to-Action</strong>: each unready player sees a prominent <em>Ready</em> button right in the middle of the felt alongside per-seat status badges.</li>
        <li><strong>10-Second Auto-Start</strong>: once all seated players (2–6) are ready, a synchronized 10-second countdown begins—automatically pausing if someone cancels or a new friend joins.</li>
      </ul>
    </td>
    <td width="250" align="center">
      <img src="docs/images/ready-countdown.jpg" width="230" alt="Ready Check & 10s Countdown" />
    </td>
  </tr>
  <tr>
    <td width="250" align="center">
      <img src="docs/images/gameplay-flop.jpg" width="230" alt="Live Flop Gameplay" />
    </td>
    <td valign="top">
      <h3>3. Real-Time Gameplay, Privacy & Smart Action Controls</h3>
      <p>Built for effortless one-handed play on mobile and spacious clarity on desktop:</p>
      <ul>
        <li><strong>Strict Hole Card Privacy</strong>: opponent cards stay hidden on the server until Showdown; tap your own seat anytime to toggle card masking.</li>
        <li><strong>Live Turn & Hand Guidance</strong>: a glowing top banner shows who we are waiting on with a 25-second turn timer, while your current best hand (e.g., <em>High Card / Two Pair</em>) updates live above the controls.</li>
        <li><strong>True No-Limit Betting</strong>: quick presets (<code>Min</code>, <code>1/2 Pot</code>, <code>1x Pot</code>, <code>All-in</code>), smooth raise slider, and automatic multi-tier <strong>Side Pots</strong>.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>4. Showdown Highlights & Post-Hand Confirmation</h3>
      <p>At Showdown, non-folded hands are revealed and the winning 5-card combination lights up with celebratory confetti:</p>
      <ul>
        <li><strong>0% Rake Payouts</strong>: winners take 100% of each pot (with odd chips awarded clockwise from the dealer).</li>
        <li><strong>Review Before Continuing</strong>: players inspect the final board and click <em>Confirm Next Hand</em>; once everyone confirms, a 5-second countdown deals the next hand.</li>
        <li><strong>Escrow Cash-Out</strong>: leaving the table immediately transfers your exact remaining chip stack back to your Coin wallet.</li>
      </ul>
    </td>
    <td width="250" align="center">
      <img src="docs/images/showdown.jpg" width="230" alt="Showdown & Confirm Next Hand" />
    </td>
  </tr>
  <tr>
    <td width="250" align="center">
      <img src="docs/images/rules.jpg" width="230" alt="Built-in Rules Guide" />
    </td>
    <td valign="top">
      <h3>5. Built-In Rules & 3-Layer Anti-AFK Protection</h3>
      <p>New players can tap <strong>Rules</strong> anytime for a concise breakdown of the 4 betting streets, action choices, and escrow Coin flow.</p>
      <p>To prevent idle players from stalling a group room:</p>
      <ul>
        <li><strong>3-Minute AFK Auto-Kick</strong>: warns at 2m30s and auto-refunds Coins at 3m of inactivity.</li>
        <li><strong>60s Background/Disconnect Refund</strong>: closing the window auto-cashes out after 60s.</li>
        <li><strong>2 Consecutive Timeouts</strong>: auto-leaves & refunds at the end of the hand.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>6. Instant 10-Tier Hand Rankings Reference</h3>
      <p>Forgot whether a <em>Flush</em> beats a <em>Straight</em>? Tap <strong>Hand Rankings</strong> in the top bar for an always-accessible, ordered visual cheat sheet—from <strong>Royal Flush (#1)</strong> down to <strong>High Card (#10)</strong> with clear card examples.</p>
    </td>
    <td width="250" align="center">
      <img src="docs/images/hand-rankings.jpg" width="230" alt="Hand Rankings Cheat Sheet" />
    </td>
  </tr>
</table>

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

### Project Structure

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

### Deployment & Setup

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

---

## 繁體中文

**薇拉的德州撲克（`TG_Poker`）** 是專為 Telegram 群組與話題打造的即時多人無限注德州撲克 WebApp，直接透過群組內 [Vera-bot](https://github.com/rachelqwq419/Vera-bot) 的 `/poker` 指令即可開桌。後端運行於 **Cloudflare Workers + SQLite Durable Objects**，免除冷啟動休眠、提供毫秒級 WebSocket 同步、**0% 抽水**、安全託管群組 Coin，並內建**零 LLM Token 消耗的單人薇拉陪練模式**。

---

### 功能展示與玩法說明

<table>
  <tr>
    <td width="250" align="center">
      <img src="docs/images/lobby.jpg" width="230" alt="觀戰與買入大廳" />
    </td>
    <td valign="top">
      <h3>1. 觀戰模式與自由買入大廳</h3>
      <p>點擊開桌進入後預設為<strong>觀戰模式</strong>，不干擾正在進行的牌局，也可隨時展開下方入座面板：</p>
      <ul>
        <li><strong>自選盲注級別</strong>：空桌時可自由切換 <code>1/2</code>、<code>2/5</code> 或 <code>5/10</code> Coin 盲注。</li>
        <li><strong>彈性買入額度</strong>：可於 <code>10BB～100BB</code>（例如 1/2 桌為 <code>20～200 Coin</code>）自由調整帶入籌碼。</li>
        <li><strong>免費單人練習</strong>：隨時可開啟「單人同薇拉練習」，使用虛擬籌碼計數，不扣真實 Coin、亦不消耗 AI Token。</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>2. 全員準備確認與 10 秒開局倒數</h3>
      <p>徹底解決第 2 個人剛入座就直接偷跑發牌的問題，確保所有人就緒才開戰：</p>
      <ul>
        <li><strong>場中獨立準備按鈕</strong>：每位尚未準備的玩家在牌桌正中央都會看到醒目的準備按鈕，座位上亦清楚標示已準備／未準備狀態。</li>
        <li><strong>10 秒倒數發牌</strong>：當場上 2～6 位玩家全部按下準備後，進入 10 秒自動開局倒數；期間若有人取消或新朋友入座，倒數會自動暫停。</li>
      </ul>
    </td>
    <td width="250" align="center">
      <img src="docs/images/ready-countdown.jpg" width="230" alt="全員準備 10 秒倒數" />
    </td>
  </tr>
  <tr>
    <td width="250" align="center">
      <img src="docs/images/gameplay-flop.jpg" width="230" alt="翻牌圈即時對戰" />
    </td>
    <td valign="top">
      <h3>3. 即時連線對戰、底牌保密與流暢操作</h3>
      <p>針對手機直式與電腦寬螢幕分別最佳化排版，資訊清晰不重疊：</p>
      <ul>
        <li><strong>底牌嚴格保密</strong>：對局期間僅自己可見手中 2 張底牌，伺服器絕不洩漏對手手牌；點擊自己頭像還可隨時遮蔽／顯示防窺。</li>
        <li><strong>醒目行動與牌型提示</strong>：上方黃色橫條即時提示「輪到誰行動」與 25 秒倒數，下方同步顯示「目前牌型」（如高牌、兩對、同花等）。</li>
        <li><strong>完整無限注操作</strong>：支援<code>最小加注</code>、<code>1/2 底池</code>、<code>1x 底池</code>、<code>All-in</code> 快捷鍵與滑桿微調，並自動拆分多層<strong>邊池（Side Pot）</strong>。</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>4. 攤牌高亮慶祝與局後確認機制</h3>
      <p>進入攤牌階段時，未棄牌玩家的底牌將同時亮出，最佳五張獲勝牌型會自動發光標示並撒出慶祝彩帶：</p>
      <ul>
        <li><strong>0% 抽水全額派彩</strong>：贏家實拿全數底池，支援平手拆池與順時針奇數籌碼分配。</li>
        <li><strong>確認結果再繼續</strong>：保留時間讓大家看清楚牌型，全員點擊「確認結果，準備下一手」後才倒數 5 秒開下一手。</li>
        <li><strong>離座自動退幣</strong>：點擊「離座結算」立即將剩餘籌碼全數退回玩家原本的 Coin 錢包。</li>
      </ul>
    </td>
    <td width="250" align="center">
      <img src="docs/images/showdown.jpg" width="230" alt="攤牌結算與確認下一手" />
    </td>
  </tr>
  <tr>
    <td width="250" align="center">
      <img src="docs/images/rules.jpg" width="230" alt="德州撲克基本規則" />
    </td>
    <td valign="top">
      <h3>5. 新手規則指引與三層防掛機保護</h3>
      <p>隨時點擊頂部 <strong>📖 規則</strong> 按鈕，即可查看翻前／翻牌／轉牌／河牌流程、行動說明與 0% 抽水託管機制。</p>
      <p>同時內建三層防呆保護，避免有人忘記關視窗卡死房間：</p>
      <ul>
        <li><strong>在線 3 分鐘無動作</strong>：2 分半發出警告，滿 3 分鐘自動請離並退還所有剩餘 Coin。</li>
        <li><strong>關閉視窗／背景待機 60 秒</strong>：自動結算退幣並釋出座位。</li>
        <li><strong>連續 2 次行動超時</strong>：該手結束後自動離座退幣。</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>6. 十種牌型大小一覽表（防呆速查）</h3>
      <p>對局途中突然忘記「同花」跟「順子」哪個大？點擊頂部 <strong>🃏 牌型</strong> 按鈕即可立刻開啟由第 1 名<strong>皇家同花順</strong>到第 10 名<strong>高牌</strong>的完整圖文對照表。</p>
    </td>
    <td width="250" align="center">
      <img src="docs/images/hand-rankings.jpg" width="230" alt="牌型大小一覽" />
    </td>
  </tr>
</table>

---

### 部署與環境設定

- **執行架構**：Cloudflare Workers + Durable Objects（`new_sqlite_classes` + WebSocket Hibernation）+ Static Assets
- **本地檢查與測試**：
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
