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
  let joinDrawerOpen = false;

  const $ = (id) => document.getElementById(id);

  const STREET_NAMES = {
    waiting: "等待開局",
    preflop: "翻前輪 (Preflop)",
    flop: "翻牌圈 (Flop)",
    turn: "轉牌圈 (Turn)",
    river: "河牌圈 (River)",
    showdown: "攤牌結算 (Showdown)",
  };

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

  function formatCard(card, mini = false, highlight = false) {
    if (card === "hidden") {
      return `<div class="card back ${mini ? "mini" : ""}"></div>`;
    }
    const r = card[0] === "T" ? "10" : card[0];
    const sMap = { s: "♠", h: "♥", d: "♦", c: "♣" };
    const s = sMap[card[1]] || card[1];
    const isRed = card[1] === "h" || card[1] === "d";
    return `<div class="card ${isRed ? "red" : ""} ${mini ? "mini" : ""} ${
      highlight ? "highlight" : ""
    }"><span>${r}</span><span>${s}</span></div>`;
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

    banner.classList.remove("my-turn");

    if (state.street === "waiting") {
      const count = state.seats.filter((s) => s !== null && s.stack > 0).length;
      mainEl.textContent =
        count < 2
          ? "⏳ 等待玩家入座中（至少需要 2 位玩家即可開局）"
          : "✅ 玩家已就緒，隨時可以開始發牌！";
      subEl.textContent = state.lastEventText || "觀戰者可點擊下方「我要入座」加入牌桌";
      return;
    }

    if (state.street === "showdown") {
      mainEl.textContent = "🏁 本手結算完成！5 秒後將自動開始下一手";
      subEl.textContent = state.lastEventText || "可點擊「離座結算」或「即時中止練習」";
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

  function render(state) {
    const isPractice = state.config.mode === "practice";
    $("mode-badge").textContent = isPractice ? "🤖 薇拉練習場 (免費)" : "真錢對戰";
    $("mode-badge").className = `badge ${isPractice ? "badge-practice" : "badge-cash"}`;
    $("blinds-badge").textContent = `盲注 ${state.config.smallBlind}/${state.config.bigBlind}`;
    $("street-pill").textContent = STREET_NAMES[state.street] || state.street;
    $("pot-display").textContent = `總底池 ${state.pot}`;

    updateStatusBanner(state);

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

    // Community cards
    $("community-cards").innerHTML = (state.communityCards || [])
      .map((c) => formatCard(c, false, winningCards.has(c)))
      .join("");

    // Center flash for latest action
    if (state.lastEventText && state.lastEventText !== lastFlashEvent) {
      lastFlashEvent = state.lastEventText;
      const flashEl = $("center-flash");
      flashEl.textContent = `⚡ ${state.lastEventText}`;
      flashEl.classList.remove("hidden");
      flashEl.style.animation = "none";
      void flashEl.offsetWidth;
      flashEl.style.animation = "";
      clearTimeout(flashEl._timer);
      flashEl._timer = setTimeout(() => flashEl.classList.add("hidden"), 2600);
    }

    // Vera quote
    if (state.veraQuote && isPractice) {
      $("vera-bubble").textContent = `薇拉：「${state.veraQuote}」`;
      $("vera-bubble").classList.remove("hidden");
    } else {
      $("vera-bubble").classList.add("hidden");
    }

    // Winner banner
    if (state.street === "showdown" && state.winners?.length) {
      $("winner-banner").innerHTML = state.winners
        .map((w) => `🏆 ${escapeHtml(w.name)} +${w.amount}（${escapeHtml(w.handName)}）`)
        .join("<br/>");
      $("winner-banner").classList.remove("hidden");
    } else {
      $("winner-banner").classList.add("hidden");
    }

    // Seats (rotate so mySeatIndex is at pos-0)
    const maxSeats = state.config.maxSeats || 6;
    const baseSeat = state.mySeatIndex !== null ? state.mySeatIndex : 0;
    let seatsHtml = "";

    for (let i = 0; i < maxSeats; i++) {
      const visualPos = (i - baseSeat + maxSeats) % maxSeats;
      const p = state.seats[i];
      if (!p) {
        seatsHtml += `<div class="seat-pod empty pos-${visualPos}">空位 ${i + 1}</div>`;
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

      const cardsHtml = (p.holeCards || [])
        .map((c) => formatCard(isMe && peekHidden ? "hidden" : c, true, winningCards.has(c)))
        .join("");

      const avatarSrc = p.isBot ? "/vera-avatar.jpg" : p.photoUrl;

      let actionTagHtml = "";
      if (p.lastActionText) {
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

      seatsHtml += `
        <div class="seat-pod pos-${visualPos} ${isTurn ? "active-turn" : ""} ${
        p.folded ? "folded" : ""
      }" ${isMe ? 'id="my-seat-pod"' : ""}>
          <div class="seat-top">
            <img class="avatar" src="${avatarSrc}" alt="" />
            <div class="seat-meta">
              <div class="seat-name">${escapeHtml(p.name)}${isMe ? " (你)" : ""}</div>
              <div class="seat-stack">${p.stack}</div>
            </div>
          </div>
          <div class="seat-badges">
            ${roles.join("")}
            ${p.betThisStreet > 0 ? `<span class="bet-chip">${p.betThisStreet}</span>` : ""}
            ${actionTagHtml}
          </div>
          <div class="seat-cards">${cardsHtml}</div>
          ${timerHtml}
        </div>
      `;
    }

    $("seats-layer").innerHTML = seatsHtml;
    if ($("my-seat-pod")) {
      $("my-seat-pod").onclick = () => {
        peekHidden = !peekHidden;
        render(latestState);
      };
    }

    // Sound alert when it becomes my turn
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

    if (state.myHandName) {
      $("my-hand-bar").classList.remove("hidden");
      $("my-hand-text").textContent = `你的目前牌型：${state.myHandName}`;
    }

    const mySeat = state.seats[state.mySeatIndex];
    const isMyTurn =
      state.actionSeat === state.mySeatIndex &&
      state.street !== "waiting" &&
      state.street !== "showdown";

    if (isMyTurn && mySeat) {
      $("panel-action").classList.remove("hidden");
      $("btn-stop-practice-turn").classList.toggle("hidden", !isPractice);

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

    // Seated, waiting or between hands
    $("panel-between").classList.remove("hidden");
    const seatedCount = state.seats.filter((s) => s !== null && s.stack > 0).length;
    const isBetween = state.street === "waiting" || state.street === "showdown";

    $("btn-start-hand").classList.toggle("hidden", !(isBetween && seatedCount >= 2));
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

  // Spectator drawer toggles
  $("btn-toggle-join").onclick = () => {
    joinDrawerOpen = !joinDrawerOpen;
    if (latestState) renderControls(latestState);
  };
  $("btn-collapse-join").onclick = () => {
    joinDrawerOpen = false;
    if (latestState) renderControls(latestState);
  };

  // Modals (Rules & Hand Rankings)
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

  // Event listeners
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

  $("btn-sound").onclick = () => {
    soundEnabled = !soundEnabled;
    $("btn-sound").textContent = soundEnabled ? "🔊" : "🔇";
  };

  $("btn-logs").onclick = () => $("logs-drawer").classList.toggle("hidden");
  $("btn-close-logs").onclick = () => $("logs-drawer").classList.add("hidden");

  // Periodic timer & status countdown refresh
  setInterval(() => {
    if (latestState) {
      updateStatusBanner(latestState);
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

  connect();
})();
