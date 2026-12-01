(() => {
  "use strict";

  // ---- config -------------------------------------------------------------
  const EPOCH = "2026-12-01";          // puzzle #1
  const ROUNDS = 5;
  const MIN = 50_000, MAX = 4_000_000; // slider range (log scale)
  const DAY_MS = 86_400_000;

  // ---- tiny helpers -------------------------------------------------------
  const $ = (id) => document.getElementById(id);
  const store = {
    get(k, fallback) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch { return fallback; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode etc. */ } },
  };
  const gbp = (n) => "£" + Math.round(n).toLocaleString("en-GB");
  const shortGbp = (n) => n >= 1e6 ? "£" + (n / 1e6).toFixed(n >= 1e7 ? 0 : 2).replace(/\.?0+$/, "") + "m" : "£" + Math.round(n / 1000) + "k";

  function londonParts(d = new Date()) {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
    }).formatToParts(d);
    const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, h: +p.hour, m: +p.minute, s: +p.second };
  }
  const dayNumber = (iso) => Math.round((Date.parse(iso + "T00:00:00Z") - Date.parse(EPOCH + "T00:00:00Z")) / DAY_MS) + 1;

  function rng(seed) { // mulberry32
    return () => {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function pickHouses(all, seed) {
    const r = rng(seed * 2654435761);
    const idx = all.map((_, i) => i);
    for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
    const chosen = [], counties = new Set();
    for (const i of idx) {
      const h = all[i];
      if (counties.has(h.county)) continue;
      counties.add(h.county); chosen.push(h);
      if (chosen.length === ROUNDS) break;
    }
    return chosen;
  }

  // ---- scoring ------------------------------------------------------------
  function score(guess, actual) {
    const err = Math.abs(Math.log(guess / actual));
    return Math.max(0, Math.round(100 * (1 - err / Math.LN2))); // 2x off (either way) = 0
  }
  function band(guess, actual) {
    const pct = Math.abs(guess - actual) / actual;
    if (pct <= 0.10) return { sq: "🟩", cls: "g" };
    if (pct <= 0.25) return { sq: "🟨", cls: "y" };
    if (pct <= 0.50) return { sq: "🟧", cls: "o" };
    return { sq: "🟥", cls: "r" };
  }
  function verdict(total) {
    if (total >= 450) return "Estate agent material. Suspiciously good.";
    if (total >= 375) return "Sharp eye. You've been on Rightmove again.";
    if (total >= 275) return "Solid. You know your postcodes.";
    if (total >= 150) return "Not bad. A few curveballs in there.";
    return "Were you guessing in 1998 prices?";
  }

  // ---- slider (log scale) -------------------------------------------------
  const toPrice = (v) => MIN * Math.pow(MAX / MIN, v / 1000);
  const toSlider = (p) => Math.round(1000 * Math.log(p / MIN) / Math.log(MAX / MIN));
  function nice(p) {
    const step = p < 100_000 ? 1000 : p < 1_000_000 ? 5000 : 25_000;
    return Math.round(p / step) * step;
  }
  function parseGuess(text) {
    const t = String(text).toLowerCase().replace(/[£,\s]/g, "");
    const m = t.match(/^(\d+(?:\.\d+)?)(k|m)?$/);
    if (!m) return NaN;
    return parseFloat(m[1]) * (m[2] === "m" ? 1e6 : m[2] === "k" ? 1e3 : 1);
  }

  // ---- state --------------------------------------------------------------
  let houses = [], round = 0, guesses = [], practice = false, puzzleNo = 0, map, marker;
  const todayIso = londonParts().date;
  puzzleNo = Math.max(1, dayNumber(todayIso));
  const saveKey = () => `pguk-day-${puzzleNo}`;

  // ---- map ----------------------------------------------------------------
  function showMap(h) {
    if (typeof L === "undefined") { $("map").hidden = true; return; }
    if (!map) {
      map = L.map("map", { zoomControl: false, attributionControl: true, scrollWheelZoom: false });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 18, attribution: "© OpenStreetMap",
      }).addTo(map);
      L.control.zoom({ position: "bottomright" }).addTo(map);
      map.attributionControl.setPrefix(false);
    }
    map.setView([h.lat, h.lng], 14);
    if (marker) marker.remove();
    marker = L.circle([h.lat, h.lng], { radius: 180, color: "#0f766e", weight: 2, fillOpacity: 0.15 }).addTo(map);
    setTimeout(() => map.invalidateSize(), 0);
  }

  // ---- rendering ----------------------------------------------------------
  function renderProgress() {
    $("progress").innerHTML = "";
    for (let i = 0; i < ROUNDS; i++) {
      const s = document.createElement("span");
      if (i < guesses.length) s.className = band(guesses[i], houses[i].price).cls;
      else if (i === round) s.className = "current";
      $("progress").append(s);
    }
  }

  function renderRound() {
    const h = houses[round];
    $("game").hidden = false; $("done").hidden = true;
    $("guessForm").hidden = false; $("reveal").hidden = true;
    renderProgress();
    const badges = [h.type, h.tenure];
    if (h.newBuild) badges.push("New build");
    $("badges").innerHTML = badges.map((b) => `<span class="badge">${b}</span>`).join("");
    $("street").textContent = h.street;
    $("place").textContent = `${h.town}, ${h.county} · ${h.postcodeDistrict}`;
    const sold = new Date(h.date + "T12:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    $("sold").textContent = `Sold ${sold} · House ${round + 1} of ${ROUNDS}`;
    setGuess(250_000);
    showMap(h);
  }

  function setGuess(p, fromText) {
    p = Math.min(MAX * 2, Math.max(10_000, p));
    $("slider").value = String(toSlider(Math.min(MAX, Math.max(MIN, p))));
    if (!fromText) $("guessText").value = Math.round(p).toLocaleString("en-GB");
  }

  function currentGuess() {
    const typed = parseGuess($("guessText").value);
    return Number.isFinite(typed) && typed >= 1000 ? typed : nice(toPrice(+$("slider").value));
  }

  function reveal(g) {
    const h = houses[round];
    const b = band(g, h.price), pts = score(g, h.price);
    const diff = g - h.price, pct = Math.round(Math.abs(diff) / h.price * 100);
    $("guessForm").hidden = true; $("reveal").hidden = false;
    $("revealEmoji").textContent = b.sq;
    $("revealActual").textContent = gbp(h.price);
    $("revealDetail").textContent = diff === 0 ? "Spot on!" :
      `You said ${gbp(g)}: ${pct}% ${diff > 0 ? "too high" : "too low"}`;
    $("revealPoints").textContent = pts;
    $("nextBtn").textContent = round === ROUNDS - 1 ? "See your score" : "Next house →";
    renderProgress();
    $("nextBtn").focus();
  }

  function finish() {
    $("game").hidden = true; $("done").hidden = false;
    const pts = guesses.map((g, i) => score(g, houses[i].price));
    const total = pts.reduce((a, b) => a + b, 0);
    $("finalScore").textContent = total;
    $("finalSquares").textContent = guesses.map((g, i) => band(g, houses[i].price).sq).join("");
    $("verdict").textContent = verdict(total);
    $("recap").innerHTML = houses.map((h, i) => `
      <li><div><div>${band(guesses[i], h.price).sq} ${h.type}, ${h.street}</div>
      <div class="r-where">${h.town}, ${h.county}</div></div>
      <div class="r-nums"><div><b>${shortGbp(h.price)}</b></div><div class="r-where">you: ${shortGbp(guesses[i])}</div></div></li>`).join("");
    $("shareBtn").hidden = practice;
    $("puzzleLabel").textContent = practice ? "Practice round" : `Puzzle #${puzzleNo} · ${prettyDate(todayIso)}`;
    tickCountdown();
  }

  function recordStats(total) {
    const s = store.get("pguk-stats", { played: 0, total: 0, best: 0, streak: 0, maxStreak: 0, last: 0 });
    if (s.last === puzzleNo) return;
    s.played++; s.total += total; s.best = Math.max(s.best, total);
    s.streak = s.last === puzzleNo - 1 ? s.streak + 1 : 1;
    s.maxStreak = Math.max(s.maxStreak, s.streak); s.last = puzzleNo;
    store.set("pguk-stats", s);
  }

  function renderStats() {
    const s = store.get("pguk-stats", { played: 0, total: 0, best: 0, streak: 0, maxStreak: 0, last: 0 });
    const streak = s.last >= puzzleNo - 1 ? s.streak : 0;
    const items = [["Played", s.played], ["Average", s.played ? Math.round(s.total / s.played) : "–"],
      ["Best", s.played ? s.best : "–"], ["Streak", streak]];
    $("statsGrid").innerHTML = items.map(([k, v]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`).join("");
  }

  const prettyDate = (iso) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

  let cdTimer;
  function tickCountdown() {
    clearInterval(cdTimer);
    const draw = () => {
      const { h, m, s } = londonParts();
      const left = 86400 - (h * 3600 + m * 60 + s);
      const pad = (n) => String(n).padStart(2, "0");
      $("countdown").textContent = `${pad(Math.floor(left / 3600))}:${pad(Math.floor(left % 3600 / 60))}:${pad(left % 60)}`;
      if (londonParts().date !== todayIso) location.reload();
    };
    draw(); cdTimer = setInterval(draw, 1000);
  }

  async function share() {
    const total = guesses.reduce((a, g, i) => a + score(g, houses[i].price), 0);
    const squares = guesses.map((g, i) => band(g, houses[i].price).sq).join("");
    const url = location.origin + location.pathname;
    const text = `Price Guess UK #${puzzleNo} 🏠 ${total}/500\n${squares}\n${url}`;
    try {
      if (navigator.share && matchMedia("(pointer: coarse)").matches) { await navigator.share({ text }); return; }
      await navigator.clipboard.writeText(text);
      $("toast").textContent = "Copied! Paste it in the group chat.";
    } catch {
      $("toast").textContent = text;
    }
  }

  // ---- flow ---------------------------------------------------------------
  function start(all, isPractice) {
    practice = isPractice;
    houses = pickHouses(all, practice ? Math.floor(Math.random() * 1e9) : puzzleNo);
    guesses = practice ? [] : store.get(saveKey(), { guesses: [] }).guesses;
    round = guesses.length;
    $("puzzleLabel").textContent = practice ? "Practice round (doesn't count)" : `Puzzle #${puzzleNo} · ${prettyDate(todayIso)}`;
    if (round >= ROUNDS) finish(); else renderRound();
  }

  async function init() {
    let all;
    try {
      all = await (await fetch("data/properties.json", { cache: "no-cache" })).json();
    } catch {
      $("puzzleLabel").textContent = "Couldn't load today's houses. Check your connection and refresh.";
      return;
    }

    $("slider").addEventListener("input", () => {
      $("guessText").value = nice(toPrice(+$("slider").value)).toLocaleString("en-GB");
    });
    $("guessText").addEventListener("input", () => {
      const p = parseGuess($("guessText").value);
      if (Number.isFinite(p) && p > 0) setGuess(p, true);
    });
    $("guessText").addEventListener("focus", (e) => e.target.select());
    $("guessForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const g = Math.round(currentGuess());
      guesses.push(g);
      if (!practice) store.set(saveKey(), { guesses });
      reveal(g);
    });
    $("nextBtn").addEventListener("click", () => {
      round++;
      if (round < ROUNDS) { renderRound(); return; }
      if (!practice) recordStats(guesses.reduce((a, g, i) => a + score(g, houses[i].price), 0));
      finish();
    });
    $("shareBtn").addEventListener("click", share);
    $("practiceBtn").addEventListener("click", () => { $("toast").textContent = ""; start(all, true); });
    $("helpBtn").addEventListener("click", () => $("helpDlg").showModal());
    $("statsBtn").addEventListener("click", () => { renderStats(); $("statsDlg").showModal(); });

    if (!store.get("pguk-seen-help", false)) { $("helpDlg").showModal(); store.set("pguk-seen-help", true); }
    start(all, false);
  }

  init();
})();
