(() => {
  const tg = window.Telegram?.WebApp;
  if (tg) {
    tg.ready();
    tg.expand();
  }

  const params = new URLSearchParams(window.location.search);
  const room = params.get("room") || "test_room";
  const uid = params.get("uid") || String(Math.floor(1000 + Math.random() * 9000));
  const uname = params.get("uname") || `Player_${uid.slice(-4)}`;
  const ts = params.get("ts") || "";
  const sig = params.get("sig") || "";

  let ws = null;
  let latestState = null;
  let walletBalance = 0;
  let soundEnabled = true;
  let peekHidden = false;
  let lastTurnSeat = null;
  let lastFlashEvent = null;
  let lastWinnerHand = null;
  let joinDrawerOpen = false;

  const $ = (id) => document.getElementById(id);

  const STREET_NAMES = {
    waiting: "等待開局",
    preflop: "翻前輪",
    flop: "翻牌圈",
    turn: "轉牌圈",
    river: "河牌圈",
    showdown: "攤牌結算",
  };
  const STREET_ORDER = ["preflop", "flop", "turn", "river", "showdown"];

  // Audio feedback
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  let audioCtx = null;
  function playTone(freq, dur = 0.08, type = "sine") {
    if (!soundEnabled || !AudioCtx) return;
    try {
      if (!audioCtx) audioCtx = new AudioCtx();
      if (audioCtx.state === "suspended") audioCtx.resume();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.15, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + dur);
    } catch {
      // Ignore audio errors
    }
  }

  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.add("hidden"), 3200);
  }

  const SUIT_SVGS = {
    s: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C9 7 4 10.5 4 14.5C4 17 6 19 8.5 19C9.9 19 11.1 18.3 11.8 17.2C11.6 19.1 10.7 20.8 9 22H15C13.3 20.8 12.4 19.1 12.2 17.2C12.9 18.3 14.1 19 15.5 19C18 19 20 17 20 14.5C20 10.5 15 7 12 2Z"/></svg>',
    h: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21.35L10.55 20.03C5.4 15.36 2 12.28 2 8.5C2 5.42 4.42 3 7.5 3C9.24 3 10.91 3.81 12 5.09C13.09 3.81 14.76 3 16.5 3C19.58 3 22 5.42 22 8.5C22 12.28 18.6 15.36 13.45 20.04L12 21.35Z"/></svg>',
    d: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2L20 12L12 22L4 12L12 2Z"/></svg>',
    c: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3C9.8 3 8 4.8 8 7C8 8.3 8.6 9.4 9.6 10.1C7.1 10.2 5 12.2 5 14.7C5 17.2 7 19.2 9.5 19.2C10.7 19.2 11.8 18.7 12.5 17.9C12.3 19.5 11.4 21 9.5 22H14.5C12.6 21 11.7 19.5 11.5 17.9C12.2 18.7 13.3 19.2 14.5 19.2C17 19.2 19 17.2 19 14.7C19 12.2 16.9 10.2 14.4 10.1C15.4 9.4 16 8.3 16 7C16 4.8 14.2 3 12 3Z"/></svg>',
  };

  function formatCard(card, variant = "board", highlight = false) {
    const clsExtra = variant === "mini" ? "mini" : variant === "mine" ? "mine" : "";
    if (card === "hidden") {
      return `<div class="card back ${clsExtra}"></div>`;
    }
    const r = card[0] === "T" ? "10" : card[0];
    const suitSvg = SUIT_SVGS[card[1]] || "";
    const isRed = card[1] === "h" || card[1] === "d";
    const isCourt = ["J", "Q", "K", "A"].includes(r);
    const centerHtml = isCourt
      ? `<span class="c-court">${r}</span>${suitSvg}`
      : suitSvg;
    return `
      <div class="card ${isRed ? "red" : ""} ${clsExtra} ${highlight ? "highlight" : ""}">
        <div class="c-corner c-tl"><span>${r}</span>${suitSvg}</div>
        <div class="c-center">${centerHtml}</div>
        <div class="c-corner c-br"><span>${r}</span>${suitSvg}</div>
      </div>`;
  }

  function send(payload) {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      showToast("正在連線至伺服器，請稍候...");
      return;
    }
    ws.send(JSON.stringify(payload));
  }

  function connect() {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const qs = new URLSearchParams({ room, uid, uname, ts, sig }).toString();
    ws = new WebSocket(`${proto}//${location.host}/ws/${encodeURIComponent(room)}?${qs}`);

    ws.onopen = () => {
      const tgPhoto = tg?.initDataUnsafe?.user?.photo_url;
      if (tgPhoto) {
        send({ type: "update_photo", photoUrl: tgPhoto });
      }
    };

    ws.onmessage = (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (msg.type === "state") {
        latestState = msg.data;
        render(latestState);
      } else if (msg.type === "balance") {
        walletBalance = msg.balance;
        $("wallet-badge").textContent = `💰 ${walletBalance} Coin`;
      } else if (msg.type === "error") {
        showToast(`⚠️ ${msg.message}`);
      } else if (msg.type === "info") {
        $("afk-banner").classList.add("hidden");
        showToast(msg.message);
      } else if (msg.type === "afk_warn") {
        $("afk-msg").textContent = msg.message;
        $("afk-banner").classList.remove("hidden");
        playTone(520, 0.18, "triangle");
      } else if (msg.type === "kicked") {
        $("afk-banner").classList.add("hidden");
        showToast(msg.message);
      }
    };

    ws.onclose = () => {
      setTimeout(connect, 2000);
    };
  }

  function updateStatusBanner(state) {
    const banner = $("status-banner");
    const mainEl = $("status-main");
    const subEl = $("status-sub");
    const isSeated = state.mySeatIndex !== null;
    const mySeat = isSeated ? state.seats[state.mySeatIndex] : null;

    banner.classList.remove("my-turn");

    if (state.street === "waiting" || state.street === "showdown") {
      const eligible = state.seats.filter((s) => s !== null && s.stack > 0);
      const readyCount = eligible.filter((s) => s.ready).length;
      const total = eligible.length;

      if (state.countdownDeadline) {
        const sec = Math.max(0, Math.ceil((state.countdownDeadline - Date.now()) / 1000));
        banner.classList.add("my-turn");
        mainEl.textContent =
          state.countdownType === "start"
            ? `🚀 全員已準備！${sec} 秒後自動發牌開局...`
            : `🚀 全員已確認結果！${sec} 秒後自動開始下一手...`;
        subEl.textContent = `已就緒 ${readyCount}/${total} 位玩家`;
        return;
      }

      if (state.street === "waiting") {
        if (total < 2) {
          mainEl.textContent = `⏳ 等待玩家入座中（目前 ${total}/2 人，需滿 2 人開局）`;
        } else if (mySeat && mySeat.stack > 0 && !mySeat.ready) {
          banner.classList.add("my-turn");
          mainEl.textContent = `📣 請點擊場中間「準備開局」按鈕！（已準備 ${readyCount}/${total}）`;
        } else {
          mainEl.textContent = `⏳ 正在等待其他玩家按下「準備開局」（已準備 ${readyCount}/${total}）`;
        }
        subEl.textContent = state.lastEventText || "全員準備後將倒數 10 秒自動開始";
        return;
      }

      // Showdown waiting for all players to confirm
      if (mySeat && mySeat.stack > 0 && !mySeat.ready) {
        banner.classList.add("my-turn");
        mainEl.textContent = `🏁 本手結束！請查看牌型並點擊場中間「確認繼續」（${readyCount}/${total}）`;
      } else {
        mainEl.textContent = `⏳ 已確認結果！等待其他玩家確認繼續（${readyCount}/${total}）`;
      }
      subEl.textContent = state.lastEventText || "全員確認後 5 秒將開始下一手";
      return;
    }

    const actor = state.actionSeat !== null ? state.seats[state.actionSeat] : null;
    const remainSec = state.turnDeadline
      ? Math.max(0, Math.ceil((state.turnDeadline - Date.now()) / 1000))
      : 0;

    if (actor && state.actionSeat === state.mySeatIndex) {
      banner.classList.add("my-turn");
      const toCall = Math.max(0, state.currentBet - actor.betThisStreet);
      const hint =
        toCall === 0 ? "目前可選擇 過牌 或 加注" : `目前需跟注 ${toCall}，或選擇 加注 / 棄牌`;
      mainEl.textContent = `🎯 輪到你行動！${hint}（剩餘 ${remainSec} 秒）`;
    } else if (actor) {
      const prefix = isSeated ? "⏳ 正在等待" : "👀 觀戰中：目前等待";
      mainEl.textContent = `${prefix} ${actor.name} 思考行動中...（剩餘 ${remainSec} 秒）`;
    } else {
      mainEl.textContent = `🃏 目前階段：${STREET_NAMES[state.street] || state.street}`;
    }

    subEl.textContent = state.lastEventText
      ? `最新動態：${state.lastEventText}`
      : `目前階段：${STREET_NAMES[state.street] || state.street}`;
  }

  function renderCenterReadyBox(state) {
    const box = $("ready-box");
    if (state.street !== "waiting" && state.street !== "showdown") {
      box.classList.add("hidden");
      box.innerHTML = "";
      return;
    }

    const eligible = state.seats.filter((s) => s !== null && s.stack > 0);
    const readyCount = eligible.filter((s) => s.ready).length;
    const total = eligible.length;
    const isSeated = state.mySeatIndex !== null;
    const mySeat = isSeated ? state.seats[state.mySeatIndex] : null;

    if (total === 0) {
      box.classList.add("hidden");
      box.innerHTML = "";
      return;
    }

    box.classList.remove("hidden");

    if (state.countdownDeadline) {
      const sec = Math.max(0, Math.ceil((state.countdownDeadline - Date.now()) / 1000));
      const label = state.countdownType === "start" ? "後自動發牌" : "後開始下一手";
      const cancelBtn =
        mySeat && mySeat.stack > 0
          ? `<button id="btn-cancel-ready" class="btn-unready-sm">暫停倒數</button>`
          : "";
      box.innerHTML = `
        <div class="ready-countdown-pill">
          <span>🚀 全員就緒！</span>
          <span class="countdown-num">${sec}</span>
          <span>秒${label}</span>
          ${cancelBtn}
        </div>`;
      if ($("btn-cancel-ready")) {
        $("btn-cancel-ready").onclick = () => send({ type: "set_ready", ready: false });
      }
      return;
    }

    if (mySeat) {
      if (mySeat.stack <= 0) {
        box.innerHTML = `<div class="ready-wait-pill">💰 籌碼不足，請先點擊下方補充或重領籌碼</div>`;
        return;
      }
      if (!mySeat.ready) {
        const btnText =
          state.street === "showdown"
            ? `✅ 確認結果，準備下一手 (${readyCount}/${total})`
            : `✅ 點擊準備開局 (${readyCount}/${total})`;
        box.innerHTML = `<button id="btn-hero-ready" class="btn-ready-hero">${btnText}</button>`;
        $("btn-hero-ready").onclick = () => {
          playTone(740, 0.08);
          send({ type: "set_ready", ready: true });
        };
      } else {
        box.innerHTML = `
          <div class="ready-wait-pill">
            <span>⏳ 你已準備，等待其他玩家 (${readyCount}/${total})</span>
            <button id="btn-hero-unready" class="btn-unready-sm">取消準備</button>
          </div>`;
        $("btn-hero-unready").onclick = () => send({ type: "set_ready", ready: false });
      }
      return;
    }

    // Spectator view
    box.innerHTML = `<div class="ready-wait-pill">👀 目前準備進度：${readyCount}/${total} 位玩家已準備</div>`;
  }

  function renderStreetSteps(street) {
    const idx = STREET_ORDER.indexOf(street);
    document.querySelectorAll("#street-steps span").forEach((el) => {
      const s = el.dataset.step;
      const sIdx = STREET_ORDER.indexOf(s);
      el.classList.remove("active", "done");
      if (idx >= 0) {
        if (sIdx === idx) el.classList.add("active");
        else if (sIdx < idx) el.classList.add("done");
      }
    });
  }

  function render(state) {
    const isPractice = state.config.mode === "practice";
    $("mode-badge").textContent = isPractice ? "🤖 薇拉練習場 (免費)" : "真錢對戰";
    $("mode-badge").className = `badge ${isPractice ? "badge-practice" : "badge-cash"}`;
    $("blinds-badge").textContent = `盲注 ${state.config.smallBlind}/${state.config.bigBlind}`;
    $("pot-display").innerHTML = `💰 總底池 <strong>${state.pot}</strong>`;

    renderStreetSteps(state.street);
    updateStatusBanner(state);
    renderCenterReadyBox(state);

    // Logs
    $("logs-list").innerHTML = state.logs
      .map((l) => `<div>• ${escapeHtml(l)}</div>`)
      .join("");
    $("logs-list").scrollTop = $("logs-list").scrollHeight;

    // Winning card set
    const winningCards = new Set();
    for (const w of state.winners || []) {
      for (const c of w.bestFive || []) winningCards.add(c);
    }

    // Community cards (always render 5 slots for clean visual structure)
    const comm = state.communityCards || [];
    let commHtml = "";
    for (let i = 0; i < 5; i++) {
      if (comm[i]) {
        commHtml += formatCard(comm[i], "board", winningCards.has(comm[i]));
      } else {
        commHtml += `<div class="card-slot"></div>`;
      }
    }
    $("community-cards").innerHTML = commHtml;

    if (state.street === "waiting") {
      lastWinnerHand = null;
      lastFlashEvent = null;
    }

    // Center feedback: avoid stacking 3 banners; Showdown winner banner takes priority over flash
    const isShowdownWithWinner = state.street === "showdown" && state.winners?.length;
    if (isShowdownWithWinner) {
      $("center-flash").classList.add("hidden");
      $("winner-banner").innerHTML = state.winners
        .map((w) => `🏆 ${escapeHtml(w.name)} +${w.amount}（${escapeHtml(w.handName)}）`)
        .join("<br/>");
      $("winner-banner").classList.remove("hidden");

      const iWon = state.winners.some((w) => w.userId === uid);
      if (iWon && lastWinnerHand !== state.handNumber) {
        lastWinnerHand = state.handNumber;
        playTone(880, 0.25, "triangle");
        if (typeof window.confetti === "function") {
          window.confetti({ particleCount: 70, spread: 65, origin: { y: 0.6 } });
        }
      }
    } else {
      $("winner-banner").classList.add("hidden");
      if (state.lastEventText && state.lastEventText !== lastFlashEvent) {
        lastFlashEvent = state.lastEventText;
        const flashEl = $("center-flash");
        flashEl.textContent = `⚡ ${state.lastEventText}`;
        flashEl.classList.remove("hidden");
        flashEl.style.animation = "none";
        void flashEl.offsetWidth;
        flashEl.style.animation = "";
        clearTimeout(flashEl._timer);
        flashEl._timer = setTimeout(() => flashEl.classList.add("hidden"), 2400);
      }
    }

    // Vera quote (hide during showdown winner banner so ready box stays spacious)
    if (state.veraQuote && isPractice && !isShowdownWithWinner) {
      $("vera-bubble").textContent = `薇拉：「${state.veraQuote}」`;
      $("vera-bubble").classList.remove("hidden");
    } else {
      $("vera-bubble").classList.add("hidden");
    }

    // Seats (rotate so mySeatIndex is at pos-0)
    const maxSeats = state.config.maxSeats || 6;
    const baseSeat = state.mySeatIndex !== null ? state.mySeatIndex : 0;
    const isMobile = window.innerWidth <= 640;
    let seatsHtml = "";
    let mobileOppHtml = "";
    let mobileMeHtml = "";

    for (let i = 0; i < maxSeats; i++) {
      const visualPos = (i - baseSeat + maxSeats) % maxSeats;
      const p = state.seats[i];
      if (!p) {
        if (!isMobile) {
          seatsHtml += `<div class="seat-pod empty pos-${visualPos}">＋ 空位 ${i + 1}</div>`;
        }
        continue;
      }

      const isMe = p.userId === uid;
      const isTurn =
        state.actionSeat === i && state.street !== "showdown" && state.street !== "waiting";
      const roles = [];
      if (state.handNumber > 0) {
        if (state.dealerSeat === i) roles.push(`<span class="role-chip role-D">D</span>`);
        if (state.sbSeat === i) roles.push(`<span class="role-chip role-SB">SB</span>`);
        if (state.bbSeat === i) roles.push(`<span class="role-chip role-BB">BB</span>`);
      }

      // Opponents do NOT show card backs during play; only reveal cards at showdown when not folded
      const shouldShowOpponentCards =
        state.street === "showdown" &&
        !p.folded &&
        (p.holeCards || []).some((c) => c !== "hidden");

      const cardsHtml = isMe
        ? (p.holeCards || [])
            .map((c) => formatCard(peekHidden ? "hidden" : c, "mine", winningCards.has(c)))
            .join("")
        : shouldShowOpponentCards
        ? (p.holeCards || [])
            .map((c) => formatCard(c, "mini", winningCards.has(c)))
            .join("")
        : "";

      const avatarSrc = p.isBot ? "/vera-avatar.jpg" : p.photoUrl;

      let actionTagHtml = "";
      if (state.street === "waiting" || state.street === "showdown") {
        if (p.stack > 0) {
          actionTagHtml = p.ready
            ? `<span class="action-tag act-call">✅ 已準備</span>`
            : `<span class="action-tag act-fold">⏳ 未準備</span>`;
        } else {
          actionTagHtml = `<span class="action-tag act-fold">待補碼</span>`;
        }
      } else if (p.lastActionText) {
        let actCls = "act-blind";
        if (p.lastActionText.includes("All-in")) actCls = "act-allin";
        else if (p.lastActionText.includes("加注") || p.lastActionText.includes("下注")) actCls = "act-raise";
        else if (p.lastActionText.includes("跟注")) actCls = "act-call";
        else if (p.lastActionText.includes("過牌")) actCls = "act-check";
        else if (p.lastActionText.includes("棄牌")) actCls = "act-fold";
        actionTagHtml = `<span class="action-tag ${actCls}">${escapeHtml(p.lastActionText)}</span>`;
      }

      let timerHtml = "";
      if (isTurn && state.turnDeadline) {
        const remain = Math.max(0, state.turnDeadline - Date.now());
        const pct = Math.min(100, (remain / (state.config.turnTimeoutSec * 1000)) * 100);
        timerHtml = `<div class="timer-bar"><div class="timer-fill" style="width:${pct}%"></div></div>`;
      }

      if (isMe) {
        const pod = `
          <div id="my-seat-pod" class="seat-pod pos-${visualPos} is-me ${
          isTurn ? "active-turn" : ""
        } ${p.folded ? "folded" : ""}">
            <div class="seat-me-left">
              <div class="seat-top">
                <img class="avatar" src="${avatarSrc}" alt="" />
                <div class="seat-meta">
                  <div class="seat-name">${escapeHtml(p.name)} (你)</div>
                  <div class="seat-stack">💰 ${p.stack}</div>
                </div>
              </div>
              <div class="seat-badges">
                ${roles.join("")}
                ${p.betThisStreet > 0 ? `<span class="bet-chip">注 ${p.betThisStreet}</span>` : ""}
                ${actionTagHtml}
              </div>
            </div>
            <div class="seat-cards">${cardsHtml}</div>
            ${timerHtml}
          </div>
        `;
        seatsHtml += pod;
        mobileMeHtml = pod;
      } else {
        const pod = `
          <div class="seat-pod pos-${visualPos} ${isTurn ? "active-turn" : ""} ${
          p.folded ? "folded" : ""
        }">
            <div class="seat-top">
              <img class="avatar" src="${avatarSrc}" alt="" />
              <div class="seat-meta">
                <div class="seat-name">${escapeHtml(p.name)}</div>
                <div class="seat-stack">💰 ${p.stack}</div>
              </div>
            </div>
            <div class="seat-badges">
              ${roles.join("")}
              ${p.betThisStreet > 0 ? `<span class="bet-chip">注 ${p.betThisStreet}</span>` : ""}
              ${actionTagHtml}
            </div>
            ${cardsHtml ? `<div class="seat-cards">${cardsHtml}</div>` : ""}
            ${timerHtml}
          </div>
        `;
        seatsHtml += pod;
        mobileOppHtml += pod;
      }
    }

    if (isMobile) {
      $("seats-layer").innerHTML =
        (mobileOppHtml ? `<div class="mobile-opponents-row">${mobileOppHtml}</div>` : "") +
        mobileMeHtml;
    } else {
      $("seats-layer").innerHTML = seatsHtml;
    }
    if ($("my-seat-pod")) {
      $("my-seat-pod").onclick = () => {
        peekHidden = !peekHidden;
        render(latestState);
      };
    }

    if (
      state.actionSeat !== null &&
      state.actionSeat === state.mySeatIndex &&
      lastTurnSeat !== state.actionSeat
    ) {
      playTone(660, 0.12, "triangle");
    }
    lastTurnSeat = state.actionSeat;

    renderControls(state);
  }

  function renderControls(state) {
    $("panel-spectate").classList.add("hidden");
    $("panel-between").classList.add("hidden");
    $("panel-action").classList.add("hidden");
    $("my-hand-bar").classList.add("hidden");

    const isSeated = state.mySeatIndex !== null;
    const isPractice = state.config.mode === "practice";

    if (!isSeated) {
      $("panel-spectate").classList.remove("hidden");
      $("join-drawer").classList.toggle("hidden", !joinDrawerOpen);

      const anySeated = state.seats.some((s) => s !== null);
      $("stakes-row").classList.toggle("hidden", anySeated || isPractice);
      $("btn-start-practice").classList.toggle("hidden", anySeated && !isPractice);

      const slider = $("buyin-slider");
      slider.min = state.config.minBuyIn;
      slider.max = state.config.maxBuyIn;
      if (Number(slider.value) < state.config.minBuyIn) slider.value = state.config.minBuyIn;
      if (Number(slider.value) > state.config.maxBuyIn) slider.value = state.config.maxBuyIn;
      $("buyin-val").textContent = slider.value;
      return;
    }

    if (state.myHandName || isPractice) {
      $("my-hand-bar").classList.remove("hidden");
      $("my-hand-text").textContent = state.myHandName || "等待開局";
    }
    $("btn-stop-practice-turn").classList.toggle("hidden", !isPractice);

    const mySeat = state.seats[state.mySeatIndex];
    const isMyTurn =
      state.actionSeat === state.mySeatIndex &&
      state.street !== "waiting" &&
      state.street !== "showdown";

    if (isMyTurn && mySeat) {
      $("panel-action").classList.remove("hidden");

      const toCall = Math.max(0, state.currentBet - mySeat.betThisStreet);
      const maxTotal = mySeat.betThisStreet + mySeat.stack;
      const minRaiseTo = Math.min(maxTotal, state.minRaiseTo);

      $("btn-call-check").textContent =
        toCall === 0
          ? "過牌 Check"
          : toCall >= mySeat.stack
          ? `跟注 All-in (${mySeat.stack})`
          : `跟注 ${toCall}`;

      const slider = $("raise-slider");
      slider.min = minRaiseTo;
      slider.max = maxTotal;
      if (Number(slider.value) < minRaiseTo || Number(slider.value) > maxTotal) {
        slider.value = minRaiseTo;
      }
      const canRaise = mySeat.stack > toCall;
      $("btn-raise").disabled = !canRaise;
      $("raise-amount-label").textContent = slider.value;
      $("btn-raise").textContent =
        Number(slider.value) >= maxTotal ? `All-in ${maxTotal}` : `加注至 ${slider.value}`;
      return;
    }

    $("panel-between").classList.remove("hidden");
    const isBetween = state.street === "waiting" || state.street === "showdown";

    $("btn-start-hand").classList.add("hidden");
    $("btn-rebuy").classList.toggle(
      "hidden",
      !(isBetween && !isPractice && mySeat && mySeat.stack < state.config.maxBuyIn)
    );
    $("btn-reset-practice").classList.toggle("hidden", !(isBetween && isPractice));
    $("btn-stop-practice").classList.toggle("hidden", !isPractice);
    $("btn-leave").classList.toggle("hidden", isPractice);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  $("btn-toggle-join").onclick = () => {
    joinDrawerOpen = !joinDrawerOpen;
    if (latestState) renderControls(latestState);
  };
  $("btn-collapse-join").onclick = () => {
    joinDrawerOpen = false;
    if (latestState) renderControls(latestState);
  };

  $("btn-rules").onclick = () => $("modal-rules").classList.remove("hidden");
  $("btn-hands").onclick = () => $("modal-hands").classList.remove("hidden");
  document.querySelectorAll(".modal-close").forEach((btn) => {
    btn.onclick = () => $(btn.dataset.close).classList.add("hidden");
  });
  document.querySelectorAll(".modal-backdrop").forEach((bg) => {
    bg.onclick = (e) => {
      if (e.target === bg) bg.classList.add("hidden");
    };
  });

  $("buyin-slider").oninput = (e) => {
    $("buyin-val").textContent = e.target.value;
  };

  $("raise-slider").oninput = (e) => {
    const val = Number(e.target.value);
    $("raise-amount-label").textContent = val;
    const max = Number(e.target.max);
    $("btn-raise").textContent = val >= max ? `All-in ${val}` : `加注至 ${val}`;
  };

  document.querySelectorAll("#stakes-row .pill-btn").forEach((btn) => {
    btn.onclick = () => {
      send({
        type: "set_stakes",
        smallBlind: Number(btn.dataset.sb),
        bigBlind: Number(btn.dataset.bb),
      });
    };
  });

  document.querySelectorAll(".quick-bets .pill-btn").forEach((btn) => {
    btn.onclick = () => {
      if (!latestState || latestState.mySeatIndex === null) return;
      const mySeat = latestState.seats[latestState.mySeatIndex];
      const maxTotal = mySeat.betThisStreet + mySeat.stack;
      const minRaiseTo = Math.min(maxTotal, latestState.minRaiseTo);
      const q = btn.dataset.quick;
      let target = minRaiseTo;
      if (q === "half") target = Math.round(latestState.currentBet + latestState.pot * 0.5);
      else if (q === "pot") target = Math.round(latestState.currentBet + latestState.pot);
      else if (q === "allin") target = maxTotal;
      target = Math.max(minRaiseTo, Math.min(maxTotal, target));
      $("raise-slider").value = target;
      $("raise-slider").dispatchEvent(new Event("input"));
    };
  });

  $("btn-join-cash").onclick = () => {
    playTone(880, 0.06);
    joinDrawerOpen = false;
    send({ type: "join_cash", buyIn: Number($("buyin-slider").value) });
  };

  $("btn-start-practice").onclick = () => {
    playTone(520, 0.08);
    joinDrawerOpen = false;
    send({ type: "start_practice" });
  };

  $("btn-start-hand").onclick = () => send({ type: "next_hand" });
  $("btn-reset-practice").onclick = () => send({ type: "reset_practice_chips" });
  $("btn-stop-practice").onclick = () => send({ type: "stop_practice" });
  $("btn-stop-practice-turn").onclick = () => send({ type: "stop_practice" });
  $("btn-leave").onclick = () => send({ type: "leave" });

  $("btn-rebuy").onclick = () => {
    if (!latestState || latestState.mySeatIndex === null) return;
    const mySeat = latestState.seats[latestState.mySeatIndex];
    const maxAdd = latestState.config.maxBuyIn - mySeat.stack;
    if (maxAdd <= 0) return;
    const add = Math.min(maxAdd, latestState.config.bigBlind * 20);
    send({ type: "rebuy", amount: add });
  };

  $("btn-fold").onclick = () => {
    playTone(220, 0.1, "sawtooth");
    send({ type: "action", action: "fold" });
  };

  $("btn-call-check").onclick = () => {
    if (!latestState || latestState.mySeatIndex === null) return;
    const mySeat = latestState.seats[latestState.mySeatIndex];
    const toCall = Math.max(0, latestState.currentBet - mySeat.betThisStreet);
    playTone(toCall === 0 ? 500 : 750, 0.07);
    send({ type: "action", action: toCall === 0 ? "check" : "call" });
  };

  $("btn-raise").onclick = () => {
    playTone(920, 0.08);
    const val = Number($("raise-slider").value);
    const max = Number($("raise-slider").max);
    send({
      type: "action",
      action: val >= max ? "allin" : "raise",
      amount: val,
    });
  };

  $("btn-stay-active").onclick = () => {
    $("afk-banner").classList.add("hidden");
    send({ type: "stay_active" });
  };

  $("btn-sound").onclick = () => {
    soundEnabled = !soundEnabled;
    $("btn-sound").textContent = soundEnabled ? "🔊" : "🔇";
  };

  $("btn-logs").onclick = () => $("logs-drawer").classList.toggle("hidden");
  $("btn-close-logs").onclick = () => $("logs-drawer").classList.add("hidden");

  setInterval(() => {
    if (latestState) {
      updateStatusBanner(latestState);
      if (latestState.countdownDeadline) {
        const numEl = document.querySelector(".countdown-num");
        if (numEl) {
          numEl.textContent = String(
            Math.max(0, Math.ceil((latestState.countdownDeadline - Date.now()) / 1000))
          );
        }
      }
      if (latestState.actionSeat !== null && latestState.turnDeadline) {
        const fill = document.querySelector(".seat-pod.active-turn .timer-fill");
        if (fill) {
          const remain = Math.max(0, latestState.turnDeadline - Date.now());
          const pct = Math.min(100, (remain / (latestState.config.turnTimeoutSec * 1000)) * 100);
          fill.style.width = `${pct}%`;
        }
      }
    }
  }, 500);

  window.addEventListener("resize", () => {
    if (latestState) render(latestState);
  });

  connect();
})();
