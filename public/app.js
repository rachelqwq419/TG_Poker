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

  const $ = (id) => document.getElementById(id);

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
      showToast("連線中，請稍候...");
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

  function render(state) {
    const isPractice = state.config.mode === "practice";
    $("mode-badge").textContent = isPractice ? "🤖 薇拉練習場 (免費)" : "真錢桌";
    $("mode-badge").className = `badge ${isPractice ? "badge-practice" : "badge-cash"}`;
    $("blinds-badge").textContent = `盲注 ${state.config.smallBlind}/${state.config.bigBlind}`;
    $("pot-display").textContent = `底池 ${state.pot}`;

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
        .map((w) => `🏆 ${escapeHtml(w.name)} +${w.amount} (${escapeHtml(w.handName)})`)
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
      const isTurn = state.actionSeat === i && state.street !== "showdown" && state.street !== "waiting";
      const roles = [];
      if (state.handNumber > 0) {
        if (state.dealerSeat === i) roles.push(`<span class="role-chip role-D">D</span>`);
        if (state.sbSeat === i) roles.push(`<span class="role-chip role-SB">SB</span>`);
        if (state.bbSeat === i) roles.push(`<span class="role-chip role-BB">BB</span>`);
      }

      const cardsHtml = (p.holeCards || [])
        .map((c) => formatCard(isMe && peekHidden ? "hidden" : c, true, winningCards.has(c)))
        .join("");

      const avatarSrc = p.isBot
        ? "https://api.dicebear.com/7.x/bottts/svg?seed=Vera&backgroundColor=7c3aed"
        : p.photoUrl;

      let timerHtml = "";
      if (isTurn && state.turnDeadline) {
        const remain = Math.max(0, state.turnDeadline - Date.now());
        const pct = Math.min(100, (remain / (state.config.turnTimeoutSec * 1000)) * 100);
        timerHtml = `<div class="timer-bar"><div class="timer-fill" style="width:${pct}%"></div></div>`;
      }

      seatsHtml += `
        <div class="seat-pod pos-${visualPos} ${isTurn ? "active-turn" : ""} ${p.folded ? "folded" : ""}" ${
        isMe ? 'id="my-seat-pod"' : ""
      }>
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
            ${p.lastActionText ? `<span>${escapeHtml(p.lastActionText)}</span>` : ""}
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
    if (state.actionSeat !== null && state.actionSeat === state.mySeatIndex && lastTurnSeat !== state.actionSeat) {
      playTone(660, 0.12, "triangle");
    }
    lastTurnSeat = state.actionSeat;

    renderControls(state);
  }

  function renderControls(state) {
    $("panel-lobby").classList.add("hidden");
    $("panel-between").classList.add("hidden");
    $("panel-action").classList.add("hidden");

    const isSeated = state.mySeatIndex !== null;
    const isPractice = state.config.mode === "practice";

    if (!isSeated) {
      $("panel-lobby").classList.remove("hidden");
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
    $("btn-switch-cash").classList.toggle("hidden", !isPractice);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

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
    send({ type: "join_cash", buyIn: Number($("buyin-slider").value) });
  };

  $("btn-start-practice").onclick = () => {
    playTone(520, 0.08);
    send({ type: "start_practice" });
  };

  $("btn-start-hand").onclick = () => send({ type: "next_hand" });
  $("btn-reset-practice").onclick = () => send({ type: "reset_practice_chips" });
  $("btn-switch-cash").onclick = () => send({ type: "switch_to_cash" });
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

  // Periodic timer bar refresh
  setInterval(() => {
    if (latestState && latestState.actionSeat !== null && latestState.turnDeadline) {
      const fill = document.querySelector(".seat-pod.active-turn .timer-fill");
      if (fill) {
        const remain = Math.max(0, latestState.turnDeadline - Date.now());
        const pct = Math.min(100, (remain / (latestState.config.turnTimeoutSec * 1000)) * 100);
        fill.style.width = `${pct}%`;
      }
    }
  }, 500);

  connect();
})();
