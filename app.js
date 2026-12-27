/*
 * Spider Solitaire Classic UI Controller — Dual-Pane Desktop / 10-Col Full-Viewport 3-Tab Mobile.
 * Uses pure SpiderCore, SpiderAI, PokerCards, QrEncode. Zero external dependencies.
 * MIT License (c) 2026 TaiOne.
 */
(() => {
  'use strict';

  const Core = window.SpiderCore;
  const AI = window.SpiderAI;
  const Cards = window.PokerCards;

  const PREF_KEY = 'spider-solitaire:v1:prefs';
  const STATS_KEY = 'spider-solitaire:v1:stats';
  const GAME_KEY = 'spider-solitaire:v1:game';
  const SCHEMA_VERSION = 1;

  // Safe browser storage wrapper (handles private mode / quota / corrupted JSON gracefully)
  function storageRead(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : fallback;
    } catch {
      return fallback;
    }
  }
  function storageWrite(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }
  function storageClear(key) {
    try { localStorage.removeItem(key); } catch { /* ignore */ }
  }

  // Application preferences
  const prefs = Object.assign({
    schemaVersion: SCHEMA_VERSION,
    lang: '',
    felt: 'pine',
    shellTheme: 'warm',
    shellCustomColor: '#e6dfd3',
    fourColor: false,
    level: 6,
    evalOn: false,
    rules: { ...Core.DEFAULT_RULES }
  }, storageRead(PREF_KEY, {}));
  prefs.rules = Core.normalizeRules(prefs.rules);
  const rawInitLevel = Number(prefs.level);
  prefs.level = Number.isInteger(rawInitLevel) && rawInitLevel >= 1 && rawInitLevel <= 6 ? rawInitLevel : 6;

  const statsMap = storageRead(STATS_KEY, { schemaVersion: SCHEMA_VERSION, buckets: {} });
  if (!statsMap.buckets || typeof statsMap.buckets !== 'object') statsMap.buckets = {};

  let state = null;
  let initialSnapshot = null;
  let moveTokens = [];    // exact tokens matching history[1..n]
  let undoDeltas = [];    // exact deltas matching moveTokens[0..n-1]
  let histIndex = 0;      // number of applied moves (0..moveTokens.length)
  let visitedKeys = new Set();
  let countedWin = false;
  let countedPlay = false;
  let canCountPlay = false;
  let elapsedSec = 0;
  let timerHandle = null;
  let selectedRun = null; // { col, startIdx }
  let hintTarget = null;  // { move }
  let lastEval = null;
  let dragCtx = null;
  let resultDismissed = false;
  let resetConfirmAt = 0;
  let newRoundConfirmAt = 0;
  let toastTimer = null;

  // DOM helpers
  const $ = id => document.getElementById(id);

  function currentLang() {
    const urlLang = new URLSearchParams(location.search).get('lang');
    if (urlLang && window.messages[urlLang]) return urlLang;
    if (prefs.lang && window.messages[prefs.lang]) return prefs.lang;
    return window.detectLanguage(navigator.languages, navigator.language);
  }

  function t(key, vars) {
    const dict = window.messages[document.documentElement.lang] || window.messages.en;
    let str = dict[key] ?? window.messages.en[key] ?? '';
    if (vars && typeof vars === 'object') {
      for (const [k, v] of Object.entries(vars)) {
        str = str.replaceAll(`{${k}}`, String(v));
      }
    }
    return str;
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, '0')}`;
  }

  function showToast(msg) {
    const el = $('appToast');
    if (!el) return;
    el.textContent = msg;
    clearTimeout(toastTimer);
    try {
      if (typeof el.showPopover === 'function') {
        if (!el.matches(':popover-open')) el.showPopover();
      } else {
        el.classList.add('show');
      }
    } catch {
      el.classList.add('show');
    }
    toastTimer = setTimeout(() => {
      try {
        if (typeof el.hidePopover === 'function' && el.matches(':popover-open')) el.hidePopover();
      } catch { /* ignore */ }
      el.classList.remove('show');
    }, 1850);
  }

  const SHELL_PRESETS = {
    warm: { tone: 'light', bg: '#f4f1e8' },
    parchment: { tone: 'light', bg: '#ded8ca' },
    moss: { tone: 'light', bg: '#d1ddd5' },
    stone: { tone: 'light', bg: '#d7dcd9' },
    pineDark: { tone: 'dark', bg: '#17211d' },
    walnut: { tone: 'dark', bg: '#1e1b18' }
  };
  const SHELL_CUSTOM_VARS = ['--bg', '--surface', '--surface-2', '--line', '--ink', '--muted', '--accent', '--accent-ink', '--danger'];
  function parseHexColor(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return null;
    const v = parseInt(m[1], 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }
  function rgbToHex(rgb) {
    return '#' + rgb.map(n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('');
  }
  function mixRgb(a, b, r) {
    return [a[0] + (b[0] - a[0]) * r, a[1] + (b[1] - a[1]) * r, a[2] + (b[2] - a[2]) * r];
  }
  function relLum(rgb) {
    const f = c => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
  }
  function contrastRatio(a, b) {
    const l1 = relLum(a), l2 = relLum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }
  function applyShellTheme() {
    const root = document.documentElement;
    const theme = ['warm', 'parchment', 'moss', 'stone', 'pineDark', 'walnut', 'custom'].includes(prefs.shellTheme) ? prefs.shellTheme : 'warm';
    const customHex = parseHexColor(prefs.shellCustomColor) ? prefs.shellCustomColor : '#e6dfd3';
    for (const v of SHELL_CUSTOM_VARS) root.style.removeProperty(v);
    let metaBg = '#f4f1e8';
    if (theme === 'custom') {
      const bg = parseHexColor(customHex);
      const isDark = relLum(bg) < 0.25;
      const white = [255, 255, 255], black = [0, 0, 0];
      const surface = isDark ? mixRgb(bg, white, 0.065) : mixRgb(bg, white, relLum(bg) > 0.78 ? 0.55 : 0.28);
      const surface2 = isDark ? mixRgb(bg, white, 0.13) : mixRgb(bg, black, 0.075);
      const line = isDark ? mixRgb(bg, white, 0.26) : mixRgb(bg, black, 0.18);
      let ink = isDark ? [237, 244, 240] : [22, 24, 21];
      if (contrastRatio(ink, bg) < 7 || contrastRatio(ink, surface) < 7) {
        ink = contrastRatio(white, bg) >= contrastRatio(black, bg) ? white : black;
      }
      const tone = relLum(ink) > 0.5 ? 'dark' : 'light';
      let muted = mixRgb(ink, surface, 0.28);
      if (contrastRatio(muted, surface) < 4.8) muted = mixRgb(ink, surface, 0.16);
      metaBg = rgbToHex(bg);
      root.dataset.shell = 'custom';
      root.dataset.themeTone = tone;
      root.style.setProperty('--bg', metaBg);
      root.style.setProperty('--surface', rgbToHex(surface));
      root.style.setProperty('--surface-2', rgbToHex(surface2));
      root.style.setProperty('--line', rgbToHex(line));
      root.style.setProperty('--ink', rgbToHex(ink));
      root.style.setProperty('--muted', rgbToHex(muted));
      root.style.setProperty('--accent', tone === 'dark' ? '#83d4ad' : '#284a3b');
      root.style.setProperty('--accent-ink', tone === 'dark' ? '#102019' : '#f7f4ec');
      root.style.setProperty('--danger', tone === 'dark' ? '#ff8a80' : '#a8261c');
    } else {
      const preset = SHELL_PRESETS[theme] || SHELL_PRESETS.warm;
      root.dataset.shell = SHELL_PRESETS[theme] ? theme : 'warm';
      root.dataset.themeTone = preset.tone;
      metaBg = preset.bg;
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', metaBg);
    const swatchKeys = {
      warm: 'shellWarm', parchment: 'shellParchment', moss: 'shellMoss',
      stone: 'shellStone', pineDark: 'shellPineDark', walnut: 'shellWalnut'
    };
    document.querySelectorAll('#helpShellSwatches .shell-swatch').forEach(btn => {
      const key = btn.dataset.swatch;
      const on = key === (SHELL_PRESETS[theme] ? theme : (theme === 'custom' ? '' : 'warm'));
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      const label = t(swatchKeys[key] || 'shellWarm');
      if (label) { btn.setAttribute('aria-label', label); btn.title = label; }
    });
    const shellGrp = $('helpShellSwatches');
    if (shellGrp) shellGrp.setAttribute('aria-label', t('shellTheme'));
    const inp = $('helpShellColor');
    if (inp) { inp.value = customHex; inp.setAttribute('aria-label', t('shellCustom')); }
    const customWrap = inp?.closest('.shell-swatch-custom');
    if (customWrap) { customWrap.classList.toggle('active', theme === 'custom'); customWrap.title = t('shellCustom'); }
  }

  function applyTheme() {
    const felt = ['pine', 'linen', 'navy', 'dark'].includes(prefs.felt) ? prefs.felt : 'pine';
    document.documentElement.dataset.felt = felt;
    for (const id of ['feltSelect', 'helpFeltSelect']) {
      if ($(id)) $(id).value = felt;
    }
    for (const id of ['fourColorToggle', 'helpFourColor']) {
      if ($(id)) $(id).checked = Boolean(prefs.fourColor);
    }
    applyShellTheme();
  }

  function applyLocale() {
    const lang = currentLang();
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.title = t('appTitle');

    for (const el of document.querySelectorAll('[data-text]')) {
      const key = el.dataset.text;
      const val = t(key);
      if (key.startsWith('help') && val.includes('<strong>')) el.innerHTML = val;
      else if (key === 'installApple' || key === 'installAndroid') el.innerHTML = val;
      else el.textContent = val;
    }

    const verEl = $('version');
    if (verEl && typeof RELEASE === 'string') {
      verEl.textContent = `${RELEASE} by TaiOne`;
    }
    applyShellTheme();

    // Populate language selector
    const langSel = $('language');
    if (langSel) {
      langSel.replaceChildren();
      const autoOpt = document.createElement('option');
      autoOpt.value = '';
      autoOpt.textContent = t('autoLang');
      langSel.append(autoOpt);
      for (const [code, label] of Object.entries(window.LANG_NAMES)) {
        const opt = document.createElement('option');
        opt.value = code;
        opt.textContent = label;
        langSel.append(opt);
      }
      langSel.value = prefs.lang || '';
    }

    // Populate level selector
    const lvlSel = $('levelSelect');
    if (lvlSel) {
      lvlSel.replaceChildren();
      for (let lv = 1; lv <= 6; lv++) {
        const opt = document.createElement('option');
        opt.value = String(lv);
        opt.textContent = `${t('levelPrefix')}${lv}`;
        lvlSel.append(opt);
      }
      lvlSel.value = String(prefs.level);
    }

    renderAll();
  }

  function rulesLabel(rules) {
    const r = Core.normalizeRules(rules);
    const parts = [t('suitsShort', { n: r.suits })];
    parts.push(r.allowEmptyDeal ? t('relaxedShort') : t('standardShort'));
    if (r.scoring === 'moves') parts.push(t('movesModeShort'));
    return parts.join(' · ');
  }

  function bucketOf(rules) {
    const k = Core.statsBucketKey(rules);
    const raw = statsMap.buckets[k];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      statsMap.buckets[k] = { played: 0, wins: 0, bestScore: null, bestMoves: null, bestTime: null };
    } else {
      raw.played = Number.isInteger(raw.played) && raw.played >= 0 ? raw.played : 0;
      raw.wins = Number.isInteger(raw.wins) && raw.wins >= 0 ? Math.min(raw.wins, raw.played) : 0;
      raw.bestScore = typeof raw.bestScore === 'number' && Number.isFinite(raw.bestScore) ? raw.bestScore : null;
      raw.bestMoves = Number.isInteger(raw.bestMoves) && raw.bestMoves >= 0 ? raw.bestMoves : null;
      raw.bestTime = typeof raw.bestTime === 'number' && Number.isFinite(raw.bestTime) && raw.bestTime >= 0 ? Math.floor(raw.bestTime) : null;
    }
    return statsMap.buckets[k];
  }

  function saveGame() {
    if (!state) return;
    storageWrite(GAME_KEY, {
      schemaVersion: SCHEMA_VERSION,
      seed: state.seed,
      rules: state.rules,
      dailyKey: state.dailyKey || null,
      puzzleId: state.puzzleId || null,
      tokens: moveTokens.slice(0, histIndex),
      elapsedSec,
      countedWin,
      countedPlay,
      canCountPlay
    });
  }

  function rebuildVisited() {
    visitedKeys = new Set();
    if (!initialSnapshot) return;
    const tmp = Core.cloneState(initialSnapshot);
    visitedKeys.add(Core.visibleStateKey(tmp));
    for (let i = 0; i < histIndex; i++) {
      const mv = Core.parseMove(moveTokens[i]);
      if (!mv || !Core.applyMoveInPlace(tmp, mv).ok) break;
      visitedKeys.add(Core.visibleStateKey(tmp));
    }
  }

  function startTimer() {
    clearInterval(timerHandle);
    timerHandle = setInterval(() => {
      if (!state || state.won || document.hidden) return;
      elapsedSec++;
      const el = $('hudTime');
      if (el) el.textContent = formatTime(elapsedSec);
    }, 1000);
  }

  function cancelDrag() {
    if (!dragCtx) return;
    dragCtx = null;
    const ghost = $('dragGhost');
    if (ghost) { ghost.hidden = true; ghost.replaceChildren(); }
    clearDropHighlights();
    for (const el of document.querySelectorAll('.is-dragging')) el.classList.remove('is-dragging');
  }

  function cleanup() {
    clearInterval(timerHandle);
    timerHandle = null;
    clearTimeout(toastTimer);
    toastTimer = null;
    cancelDrag();
  }

  function initRoundFromState(newState, opts) {
    cancelDrag();
    state = Core.cloneState(newState);
    initialSnapshot = Core.cloneState(newState);
    moveTokens = [];
    undoDeltas = [];
    histIndex = 0;
    selectedRun = null;
    hintTarget = null;
    lastEval = null;
    countedWin = false;
    countedPlay = false;
    resultDismissed = false;
    canCountPlay = !state.puzzleId && !opts?.skipCount;
    newRoundConfirmAt = 0;
    elapsedSec = 0;
    rebuildVisited();
    saveGame();
    if (prefs.evalOn) runEval();
    renderAll();
    startTimer();
  }

  function loadDeal(seed, rulesOverride, meta) {
    const rules = Core.normalizeRules(rulesOverride || prefs.rules);
    const st = Core.dealGame(seed, rules, meta);
    initRoundFromState(st);
  }

  function loadDaily(keyStr) {
    const dk = keyStr || Core.dailyKeyNow();
    const seed = Core.dailySeedFor(dk);
    loadDeal(seed, prefs.rules, { dailyKey: dk });
  }

  function loadPuzzleById(puzzleId) {
    try {
      const st = Core.loadPuzzle(puzzleId);
      initRoundFromState(st, { skipCount: true });
      return true;
    } catch (err) {
      showToast(err.message);
      return false;
    }
  }

  function replaySameDeal() {
    if (!initialSnapshot) return;
    initRoundFromState(initialSnapshot, { skipCount: true });
  }

  function executeMove(move) {
    if (!state || state.won || !move) return false;
    const prevSets = state.completed.length;
    const res = Core.applyMoveInPlace(state, move);
    if (!res.ok) {
      if (move.type === 'deal' && res.reason === 'emptyCol') {
        showToast(t('emptyColBlocked'));
        const b = $('statusBanner');
        if (b) { b.textContent = t('emptyColBlocked'); b.hidden = false; }
      } else if (move.type === 'deal' && res.reason === 'noStock') {
        showToast(t('noStockToast'));
      }
      return false;
    }

    // Truncate forward branch on new move
    if (histIndex < moveTokens.length) {
      moveTokens = moveTokens.slice(0, histIndex);
      undoDeltas = undoDeltas.slice(0, histIndex);
    }
    moveTokens.push(Core.formatMove(move));
    undoDeltas.push(res.delta);
    histIndex = moveTokens.length;
    selectedRun = null;
    hintTarget = null;
    visitedKeys.add(Core.visibleStateKey(state));

    if (canCountPlay && !countedPlay) {
      const b = bucketOf(state.rules);
      b.played += 1;
      countedPlay = true;
      storageWrite(STATS_KEY, statsMap);
    }

    if (state.completed.length > prevSets && !state.won) {
      showToast(t('suitCompletedToast'));
    }

    if (state.won && !countedWin) {
      countedWin = true;
      if (state.puzzleId) {
        showToast(t('puzzleSolvedToast'));
      } else if (countedPlay) {
        const b = bucketOf(state.rules);
        b.wins += 1;
        if (state.rules.scoring === 'standard') {
          if (b.bestScore === null || state.score > b.bestScore) b.bestScore = state.score;
        }
        if (b.bestMoves === null || state.moves < b.bestMoves) b.bestMoves = state.moves;
        if (b.bestTime === null || elapsedSec < b.bestTime) b.bestTime = elapsedSec;
        storageWrite(STATS_KEY, statsMap);
      }
    }

    saveGame();
    if (prefs.evalOn) runEval();
    else lastEval = null;
    renderAll();
    return true;
  }

  function undoStep() {
    if (!state || histIndex <= 0) return false;
    cancelDrag();
    const delta = undoDeltas[histIndex - 1];
    Core.undoDeltaInPlace(state, delta);
    histIndex -= 1;
    selectedRun = null;
    hintTarget = null;
    rebuildVisited();
    saveGame();
    if (prefs.evalOn) runEval();
    else lastEval = null;
    renderAll();
    return true;
  }

  function forwardStep() {
    if (!state || histIndex >= moveTokens.length) return false;
    cancelDrag();
    const mv = Core.parseMove(moveTokens[histIndex]);
    const res = Core.applyMoveInPlace(state, mv);
    if (!res.ok) return false;
    undoDeltas[histIndex] = res.delta;
    histIndex += 1;
    selectedRun = null;
    hintTarget = null;
    visitedKeys.add(Core.visibleStateKey(state));
    saveGame();
    if (prefs.evalOn) runEval();
    else lastEval = null;
    renderAll();
    return true;
  }

  function jumpToStep(targetStep) {
    cancelDrag();
    const step = Math.max(0, Math.min(moveTokens.length, targetStep));
    while (histIndex > step) {
      Core.undoDeltaInPlace(state, undoDeltas[histIndex - 1]);
      histIndex--;
    }
    while (histIndex < step) {
      const mv = Core.parseMove(moveTokens[histIndex]);
      const res = Core.applyMoveInPlace(state, mv);
      if (!res.ok) break;
      undoDeltas[histIndex] = res.delta;
      histIndex++;
    }
    selectedRun = null;
    hintTarget = null;
    rebuildVisited();
    saveGame();
    if (prefs.evalOn) runEval();
    else lastEval = null;
    renderAll();
  }

  function describeMove(mv) {
    if (!mv) return '';
    if (mv.type === 'deal') return t('evalDealAction');
    const col = state.columns[mv.from];
    const card = col && col[mv.startIdx];
    const label = card ? Cards.cardLabel(card.cardId) : '?';
    return `${label} · ${t('evalColLabel')}${mv.from + 1} → ${t('evalColLabel')}${mv.to + 1}`;
  }

  function runEval() {
    if (!state) return null;
    lastEval = AI.analyzePosition(state, prefs.level, visitedKeys);
    if (lastEval && lastEval.move) hintTarget = { move: lastEval.move };
    else hintTarget = null;
    return lastEval;
  }

  function toggleEval() {
    prefs.evalOn = !prefs.evalOn;
    storageWrite(PREF_KEY, prefs);
    if (prefs.evalOn) {
      runEval();
      setSideTab('eval');
    } else {
      lastEval = null;
      hintTarget = null;
    }
    renderAll();
  }

  function showOneHint() {
    const res = AI.analyzePosition(state, prefs.level, visitedKeys);
    lastEval = res;
    if (res.move) {
      hintTarget = { move: res.move };
      showToast(t('evalHintToast'));
    } else {
      hintTarget = null;
      showToast(t('evalNoMoves'));
    }
    renderAll();
  }

  function renderCompletedAndStock() {
    const row = $('completedRow');
    if (row) {
      const slots = row.children;
      for (let i = 0; i < 8; i++) {
        const slot = slots[i];
        const set = state.completed[i];
        if (set) {
          slot.classList.add('filled');
          const kId = Core.makeCard(set.suit, 12);
          slot.innerHTML = Cards.renderCardSVG(kId, { fourColor: prefs.fourColor, spiderStrip: true });
        } else {
          slot.classList.remove('filled');
          slot.innerHTML = '';
        }
      }
    }

    const stockBtn = $('stockBtn');
    const stockVis = $('stockVisual');
    const stockBadge = $('stockBadge');
    const dealsLeft = state.stock.length;
    const dealCheck = Core.canDeal(state);

    if (stockVis) {
      stockVis.replaceChildren();
      for (let i = 0; i < dealsLeft; i++) {
        const d = document.createElement('span');
        d.className = 'stock-mini';
        stockVis.append(d);
      }
    }
    if (stockBadge) stockBadge.textContent = `×${dealsLeft}`;
    if (stockBtn) {
      stockBtn.disabled = dealsLeft === 0 || state.won;
      stockBtn.classList.toggle('blocked', dealsLeft > 0 && !dealCheck.ok);
      stockBtn.classList.toggle('hinted', Boolean(hintTarget?.move?.type === 'deal'));
    }
    const dealDock = $('tableDealBtn');
    if (dealDock) {
      dealDock.disabled = dealsLeft === 0 || state.won;
    }
  }

  function computeColOffsets(col, colH, colW) {
    const n = col.length;
    if (n <= 1) return [0];
    const cardH = colW * (100 / 70);
    const maxBottom = Math.max(0, colH - cardH - 4);
    let downCount = 0;
    let upCount = 0;
    for (let i = 0; i < n - 1; i++) {
      if (col[i].faceUp) upCount++;
      else downCount++;
    }
    const isNarrow = window.innerWidth <= 959;
    let downStep = isNarrow ? 7 : 10;
    // Card strip height is ~32.5% of card height, so ideal upStep reveals full rank+suit cleanly
    let upStep = Math.max(isNarrow ? 17 : 22, Math.round(cardH * 0.34));
    const needed = downCount * downStep + upCount * upStep;
    if (needed > maxBottom && needed > 0) {
      const ratio = maxBottom / needed;
      downStep = Math.max(3, downStep * ratio);
      upStep = Math.max(11, upStep * ratio);
      const adj = downCount * downStep + upCount * upStep;
      if (adj > maxBottom && adj > 0) {
        const k = maxBottom / adj;
        downStep *= k;
        upStep *= k;
      }
    }
    const offsets = [0];
    let y = 0;
    for (let i = 0; i < n - 1; i++) {
      y += col[i].faceUp ? upStep : downStep;
      offsets.push(Math.round(y));
    }
    return offsets;
  }

  function renderTableau() {
    const grid = $('tableauGrid');
    if (!grid) return;
    const isNarrow = window.innerWidth <= 959;

    for (let c = 0; c < Core.NUM_COLS; c++) {
      const colEl = $('col' + c);
      if (!colEl) continue;
      const col = state.columns[c];
      const colH = colEl.clientHeight || (isNarrow ? 500 : 520);
      const colW = colEl.clientWidth || (isNarrow ? 36 : 74);
      const offsets = computeColOffsets(col, colH, colW);
      const minMovable = Core.movableStartIndex(col);

      colEl.classList.toggle('has-cards', col.length > 0);
      colEl.classList.toggle('hint-target', Boolean(hintTarget?.move?.type === 'move' && hintTarget.move.to === c));
      colEl.replaceChildren();

      for (let i = 0; i < col.length; i++) {
        const card = col[i];
        const isMovable = card.faceUp && i >= minMovable;
        const isLocked = card.faceUp && i < minMovable;
        const isSel = Boolean(selectedRun && selectedRun.col === c && i >= selectedRun.startIdx);
        const isHint = Boolean(
          hintTarget?.move?.type === 'move' &&
          hintTarget.move.from === c &&
          i >= hintTarget.move.startIdx
        );

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'scard' +
          (card.faceUp ? '' : ' is-down') +
          (isMovable ? ' is-movable' : '') +
          (isLocked ? ' is-locked' : '') +
          (isSel ? ' is-selected' : '') +
          (isHint ? ' hinted' : '');
        btn.style.top = offsets[i] + 'px';
        btn.style.zIndex = String(i + 1);
        btn.dataset.col = String(c);
        btn.dataset.idx = String(i);
        btn.tabIndex = isMovable ? 0 : -1;
        btn.setAttribute('aria-label', card.faceUp
          ? `${Cards.cardLabel(card.cardId)} ${t('colAria')} ${c + 1}`
          : `${t('colAria')} ${c + 1}`);
        btn.innerHTML = Cards.renderCardSVG(card.cardId, {
          faceDown: !card.faceUp,
          fourColor: prefs.fourColor,
          selected: isSel,
          hinted: isHint,
          locked: isLocked,
          spiderStrip: true
        });
        colEl.append(btn);
      }
    }
  }

  function renderHUDAndSide() {
    const score = state.score === 0 ? 0 : state.score;
    $('hudScore').textContent = state.rules.scoring === 'moves' ? '—' : String(score);
    $('hudMoves').textContent = String(state.moves);
    $('hudSets').textContent = `${state.completed.length}/8`;
    $('hudTime').textContent = formatTime(elapsedSec);
    $('ruleTag').textContent = rulesLabel(state.rules);

    const badge = $('modeBadge');
    if (state.puzzleId) badge.textContent = t('puzzleBadge');
    else if (state.dailyKey) badge.textContent = t('dailyBadge', { daily: state.dailyKey });
    else badge.textContent = t('dealBadge', { seed: state.seed });

    // Status banner
    const banner = $('statusBanner');
    const dealCheck = Core.canDeal(state);
    if (state.won) {
      banner.hidden = true;
    } else if (lastEval && lastEval.status === 'deadlock') {
      banner.textContent = t('deadlockBanner');
      banner.hidden = false;
    } else if (state.stock.length > 0 && !dealCheck.ok && dealCheck.reason === 'emptyCol') {
      banner.textContent = t('emptyColBlocked');
      banner.hidden = false;
    } else {
      banner.hidden = true;
    }

    // Puzzle banner
    const pzBanner = $('puzzleBanner');
    if (state.puzzleId) {
      const spec = Core.PUZZLES.find(p => p.id === state.puzzleId);
      const lang = document.documentElement.lang;
      $('puzzleBannerTitle').textContent = spec?.title[lang] || spec?.title.en || state.puzzleId;
      $('puzzleBannerGoal').textContent = spec?.goal[lang] || spec?.goal.en || '';
      pzBanner.hidden = false;
    } else {
      pzBanner.hidden = true;
    }

    // Undo / Forward enable states
    const canUndo = histIndex > 0;
    const canFwd = histIndex < moveTokens.length;
    $('undoBtn').disabled = !canUndo;
    $('tableUndoBtn').disabled = !canUndo;
    $('redoBtn').disabled = !canFwd;

    // Eval button state
    $('evalToggleBtn').setAttribute('aria-pressed', String(Boolean(prefs.evalOn)));
    const stTag = $('evalStatusTag');
    stTag.textContent = prefs.evalOn ? t('evalOn') : t('evalOff');
    stTag.classList.toggle('on', Boolean(prefs.evalOn));
    stTag.setAttribute('aria-pressed', String(Boolean(prefs.evalOn)));

    // Stats (separated by 1/2/4 suits)
    const b = bucketOf(state.rules);
    $('statWins').textContent = String(b.wins);
    $('statRate').textContent = b.played > 0 ? `${Math.round((b.wins * 100) / b.played)}%` : '0%';
    $('statBestScore').textContent = b.bestScore !== null ? String(b.bestScore) : '—';
    $('statBestMoves').textContent = b.bestMoves !== null ? String(b.bestMoves) : '—';

    // Move log
    const log = $('moveLog');
    log.replaceChildren();
    if (moveTokens.length === 0) {
      const li = document.createElement('li');
      li.className = 'empty-log';
      li.textContent = t('noMovesLog');
      log.append(li);
    } else {
      for (let i = 0; i < moveTokens.length; i++) {
        const li = document.createElement('li');
        li.textContent = moveTokens[i] === 'D' ? t('evalDealAction') : moveTokens[i];
        if (i === histIndex - 1) li.classList.add('current');
        const stepNum = i + 1;
        li.addEventListener('click', () => jumpToStep(stepNum));
        log.append(li);
      }
      const curItem = log.querySelector('.current');
      if (curItem) curItem.scrollIntoView({ block: 'nearest' });
    }

    // Victory overlay
    const result = $('roundResult');
    if (state.won && !resultDismissed) {
      if (state.puzzleId) {
        $('resultSub').textContent = t('wonPuzzleSub', { score, moves: state.moves, time: formatTime(elapsedSec) });
      } else if (state.rules.scoring === 'moves') {
        $('resultSub').textContent = t('wonSubMoves', { seed: state.seed, moves: state.moves, time: formatTime(elapsedSec) });
      } else {
        $('resultSub').textContent = t('wonSub', { seed: state.seed, score, moves: state.moves, time: formatTime(elapsedSec) });
      }
      result.hidden = false;
    } else {
      if (!state.won) resultDismissed = false;
      result.hidden = true;
    }

    renderEvalPanel();
  }

  function renderEvalPanel() {
    const body = $('evalBody');
    const mobBar = $('mobileEvalBar');
    if (!lastEval) {
      body.innerHTML = `<p class="eval-empty">${t('evalPrompt')}</p>`;
      mobBar.hidden = true;
      return;
    }
    const m = lastEval.metrics || {};
    const statusText = lastEval.status === 'won' ? t('evalWon')
      : lastEval.status === 'deadlock' ? t('evalDeadlock')
      : lastEval.status === 'stuck' ? t('evalStuck')
      : t('evalOk');
    const statusClass = lastEval.status === 'deadlock' ? 'eval-warn' : 'eval-ok';

    body.replaceChildren();
    const sum = document.createElement('div');
    sum.className = 'eval-summary';
    sum.innerHTML = `<span class="eval-rate">${statusText}</span><span class="eval-badge">${t('levelPrefix')}${prefs.level} · ${lastEval.ms}ms</span>`;
    body.append(sum);

    const metrics = document.createElement('div');
    metrics.className = 'eval-metrics';
    metrics.innerHTML =
      `<div class="eval-metric"><span>${t('evalMetricEmpty')}</span><strong>${m.emptyCols ?? 0}</strong></div>` +
      `<div class="eval-metric"><span>${t('evalMetricLinks')}</span><strong>${m.sameLinks ?? 0}</strong></div>` +
      `<div class="eval-metric"><span>${t('evalMetricDown')}</span><strong>${m.downLeft ?? 0}</strong></div>`;
    body.append(metrics);

    if (lastEval.topMoves && lastEval.topMoves.length > 0) {
      const ul = document.createElement('ul');
      ul.className = 'eval-move-list';
      for (const it of lastEval.topMoves) {
        const li = document.createElement('li');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'eval-move-item';
        const tagKey = it.tag === 'complete' ? 'evalTagComplete'
          : it.tag === 'flip' ? 'evalTagFlip'
          : it.tag === 'deal' ? 'evalTagDeal'
          : it.tag === 'best' ? 'evalTagBest' : 'evalTagAlt';
        btn.innerHTML = `<span class="eval-cards-txt">${describeMove(it.move)}</span><span class="eval-meta">${t(tagKey)}</span>`;
        btn.addEventListener('click', () => executeMove(it.move));
        li.append(btn);
        ul.append(li);
      }
      body.append(ul);

      const actRow = document.createElement('div');
      actRow.className = 'eval-actions';
      const stepBtn = document.createElement('button');
      stepBtn.type = 'button';
      stepBtn.className = 'act-btn primary';
      stepBtn.textContent = t('evalStepBtn');
      stepBtn.disabled = state.won || !lastEval.move;
      stepBtn.addEventListener('click', () => {
        const cur = lastEval?.move ? lastEval : runEval();
        if (cur?.move) executeMove(cur.move);
      });
      actRow.append(stepBtn);
      body.append(actRow);
    } else {
      const note = document.createElement('div');
      note.className = statusClass;
      note.textContent = t('evalNoMoves');
      body.append(note);
    }

    if (prefs.evalOn && lastEval.move && !state.won) {
      mobBar.textContent = `${t('evalTagBest')}: ${describeMove(lastEval.move)}`;
      mobBar.hidden = false;
    } else {
      mobBar.hidden = true;
    }
  }

  function renderAll() {
    if (!state) return;
    renderCompletedAndStock();
    renderTableau();
    renderHUDAndSide();
  }

  // ---- Tabs ----
  function setMobileTab(tab) {
    $('workspace').dataset.tab = tab;
    for (const btn of document.querySelectorAll('.mobile-tabs .tab-btn')) {
      btn.classList.toggle('active', btn.dataset.tabTarget === tab);
    }
    if (tab === 'table') requestAnimationFrame(renderTableau);
  }

  function setSideTab(tab) {
    $('paneSide').dataset.sideTab = tab;
    for (const btn of document.querySelectorAll('.side-tab-btn')) {
      const active = btn.dataset.sideTarget === tab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    }
  }

  // ---- Pointer Drag-and-Drop + Smart Single-Tap ----
  function clearDropHighlights() {
    for (const el of document.querySelectorAll('.drop-valid')) el.classList.remove('drop-valid');
  }

  function highlightValidDrops(fromCol, startIdx) {
    clearDropHighlights();
    for (let to = 0; to < Core.NUM_COLS; to++) {
      if (Core.canDropOn(state, fromCol, startIdx, to)) {
        $('col' + to)?.classList.add('drop-valid');
      }
    }
  }

  function findColAtPoint(clientX, clientY) {
    const el = document.elementFromPoint(clientX, clientY);
    const grid = $('tableauGrid');
    if (!el || !grid || (el !== grid && !grid.contains(el))) return -1;
    const hitCol = el.closest('.spider-col');
    if (hitCol) return Number(hitCol.dataset.col);
    for (let c = 0; c < Core.NUM_COLS; c++) {
      const colEl = $('col' + c);
      if (!colEl) continue;
      const r = colEl.getBoundingClientRect();
      if (clientX >= r.left - 3 && clientX <= r.right + 3 && clientY >= r.top && clientY <= r.bottom) {
        return c;
      }
    }
    return -1;
  }

  function setupTableauPointerEvents() {
    const grid = $('tableauGrid');
    grid.addEventListener('pointerdown', ev => {
      const cardEl = ev.target.closest('.scard');
      if (!cardEl || !state || state.won) return;
      const fromCol = Number(cardEl.dataset.col);
      const startIdx = Number(cardEl.dataset.idx);
      if (!Core.isMovableRun(state.columns[fromCol], startIdx)) return;

      ev.preventDefault();
      const rect = cardEl.getBoundingClientRect();
      dragCtx = {
        pointerId: ev.pointerId,
        fromCol,
        startIdx,
        startX: ev.clientX,
        startY: ev.clientY,
        offX: ev.clientX - rect.left,
        offY: ev.clientY - rect.top,
        cardW: rect.width,
        moved: false
      };
      try { cardEl.setPointerCapture(ev.pointerId); } catch { /* ignore */ }
    });

    grid.addEventListener('pointermove', ev => {
      if (!dragCtx || ev.pointerId !== dragCtx.pointerId) return;
      const dist = Math.hypot(ev.clientX - dragCtx.startX, ev.clientY - dragCtx.startY);
      if (!dragCtx.moved && dist > 6) {
        dragCtx.moved = true;
        const ghost = $('dragGhost');
        ghost.replaceChildren();
        ghost.style.width = dragCtx.cardW + 'px';
        const cards = state.columns[dragCtx.fromCol].slice(dragCtx.startIdx);
        const step = Math.max(16, Math.round(dragCtx.cardW * 0.36));
        for (let i = 0; i < cards.length; i++) {
          const d = document.createElement('div');
          d.className = 'drag-ghost-card';
          d.style.top = (i * step) + 'px';
          d.innerHTML = Cards.renderCardSVG(cards[i].cardId, { fourColor: prefs.fourColor, spiderStrip: true });
          ghost.append(d);
        }
        ghost.hidden = false;
        const colEl = $('col' + dragCtx.fromCol);
        for (const el of colEl.querySelectorAll('.scard')) {
          if (Number(el.dataset.idx) >= dragCtx.startIdx) el.classList.add('is-dragging');
        }
        highlightValidDrops(dragCtx.fromCol, dragCtx.startIdx);
      }
      if (dragCtx.moved) {
        const ghost = $('dragGhost');
        ghost.style.transform = `translate3d(${Math.round(ev.clientX - dragCtx.offX)}px, ${Math.round(ev.clientY - dragCtx.offY)}px, 0)`;
      }
    });

    function finishPointer(ev) {
      if (!dragCtx || ev.pointerId !== dragCtx.pointerId) return;
      const ctx = dragCtx;
      dragCtx = null;
      $('dragGhost').hidden = true;
      clearDropHighlights();

      if (ctx.moved) {
        // Locate target column under pointer (empty columns have pointer-events: none)
        const toCol = findColAtPoint(ev.clientX, ev.clientY);
        if (toCol >= 0 && Core.canDropOn(state, ctx.fromCol, ctx.startIdx, toCol)) {
          executeMove({ type: 'move', from: ctx.fromCol, startIdx: ctx.startIdx, to: toCol });
          return;
        }
        renderTableau();
      } else {
        // Smart single tap! If already had another selected run and clicking a valid destination, land it
        if (selectedRun && selectedRun.col !== ctx.fromCol) {
          if (Core.canDropOn(state, selectedRun.col, selectedRun.startIdx, ctx.fromCol)) {
            executeMove({ type: 'move', from: selectedRun.col, startIdx: selectedRun.startIdx, to: ctx.fromCol });
            return;
          }
        }
        const smart = Core.getSmartMove(state, ctx.fromCol, ctx.startIdx);
        if (smart) {
          executeMove(smart);
        } else {
          selectedRun = (selectedRun && selectedRun.col === ctx.fromCol && selectedRun.startIdx === ctx.startIdx)
            ? null
            : { col: ctx.fromCol, startIdx: ctx.startIdx };
          renderTableau();
        }
      }
    }

    grid.addEventListener('pointerup', finishPointer);
    grid.addEventListener('pointercancel', finishPointer);

    // Allow clicking an empty column to drop selected run (cols use pointer-events: none)
    grid.addEventListener('click', ev => {
      if (!selectedRun || ev.target.closest('.scard')) return;
      const toCol = findColAtPoint(ev.clientX, ev.clientY);
      if (toCol >= 0 && Core.canDropOn(state, selectedRun.col, selectedRun.startIdx, toCol)) {
        executeMove({ type: 'move', from: selectedRun.col, startIdx: selectedRun.startIdx, to: toCol });
      }
    });

    // Keyboard activation (Enter / Space) for focused movable cards
    grid.addEventListener('keydown', ev => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      const cardEl = ev.target.closest('.scard');
      if (!cardEl || !state || state.won) return;
      const fromCol = Number(cardEl.dataset.col);
      const startIdx = Number(cardEl.dataset.idx);
      if (!Core.isMovableRun(state.columns[fromCol], startIdx)) return;
      ev.preventDefault();
      if (selectedRun && selectedRun.col !== fromCol) {
        if (Core.canDropOn(state, selectedRun.col, selectedRun.startIdx, fromCol)) {
          executeMove({ type: 'move', from: selectedRun.col, startIdx: selectedRun.startIdx, to: fromCol });
          return;
        }
      }
      const smart = Core.getSmartMove(state, fromCol, startIdx);
      if (smart) {
        executeMove(smart);
      } else {
        selectedRun = (selectedRun && selectedRun.col === fromCol && selectedRun.startIdx === startIdx)
          ? null
          : { col: fromCol, startIdx };
        renderTableau();
      }
    });
  }

  // ---- Share URL & QR Dialog ----
  function buildShareUrl() {
    const base = location.protocol === 'file:'
      ? 'https://peterkuo.github.io/spider-solitaire/'
      : (location.origin + location.pathname);
    const rCode = Core.encodeRules(state.rules);
    let hash;
    if (state.puzzleId) hash = `#puzzle=${encodeURIComponent(state.puzzleId)}&r=${rCode}`;
    else if (state.dailyKey) hash = `#daily=${state.dailyKey}&r=${rCode}`;
    else hash = `#deal=${state.seed}&r=${rCode}`;
    return base + hash;
  }

  function openShareDialog() {
    const shareUrl = buildShareUrl();
    const rText = rulesLabel(state.rules);
    const timeStr = formatTime(elapsedSec);
    if (state.puzzleId) {
      const spec = Core.PUZZLES.find(p => p.id === state.puzzleId);
      const title = spec?.title[document.documentElement.lang] || spec?.title.en || state.puzzleId;
      $('shareDesc').textContent = state.won
        ? t('shareDescPuzzleWon', { title, rules: rText, moves: state.moves, time: timeStr })
        : t('shareDescPuzzle', { title, rules: rText });
    } else if (state.dailyKey) {
      if (state.won) {
        $('shareDesc').textContent = state.rules.scoring === 'moves'
          ? t('shareDescDailyWonMoves', { daily: state.dailyKey, seed: state.seed, rules: rText, moves: state.moves, time: timeStr })
          : t('shareDescDailyWon', { daily: state.dailyKey, seed: state.seed, rules: rText, moves: state.moves, time: timeStr, score: state.score });
      } else {
        $('shareDesc').textContent = t('shareDescDaily', { daily: state.dailyKey, seed: state.seed, rules: rText });
      }
    } else if (state.won) {
      $('shareDesc').textContent = state.rules.scoring === 'moves'
        ? t('shareDescDealWonMoves', { seed: state.seed, rules: rText, moves: state.moves, time: timeStr })
        : t('shareDescDealWon', { seed: state.seed, rules: rText, moves: state.moves, time: timeStr, score: state.score });
    } else {
      $('shareDesc').textContent = t('shareDescDeal', { seed: state.seed, rules: rText });
    }
    $('shareUrlInput').value = shareUrl;
    const qrBox = $('shareQrBox');
    qrBox.replaceChildren();
    try {
      const qr = window.QrEncode(shareUrl, 'M');
      qrBox.innerHTML = qr.toSvg({ size: 184, margin: 2 });
    } catch {
      qrBox.textContent = 'QR unavailable';
    }
    $('shareNativeBtn').hidden = !navigator.share;
    $('shareDialog').showModal();
  }

  async function copyText(str) {
    try {
      await navigator.clipboard.writeText(str);
      showToast(t('copied'));
    } catch {
      showToast(t('copyFailed'));
    }
  }

  // ---- Puzzle List Dialog ----
  function openPuzzleDialog() {
    const list = $('puzzleList');
    list.replaceChildren();
    const lang = document.documentElement.lang;
    for (const pz of Core.PUZZLES) {
      const card = document.createElement('article');
      card.className = 'puzzle-item';
      const h = document.createElement('h3');
      h.textContent = pz.title[lang] || pz.title.en;
      const p = document.createElement('p');
      p.textContent = pz.goal[lang] || pz.goal.en;
      const acts = document.createElement('div');
      acts.className = 'puzzle-item-actions';
      const play = document.createElement('button');
      play.type = 'button';
      play.className = 'mini-btn';
      play.textContent = t('dealJumpBtn');
      play.addEventListener('click', () => {
        loadPuzzleById(pz.id);
        $('puzzleDialog').close();
        setMobileTab('table');
      });
      acts.append(play);
      card.append(h, p, acts);
      list.append(card);
    }
    $('puzzleDialog').showModal();
  }

  // ---- Mode / Rules Dialog ----
  function openModeDialog() {
    $('rSuits').value = String(prefs.rules.suits);
    $('rScoring').value = prefs.rules.scoring;
    $('rAllowEmptyDeal').checked = Boolean(prefs.rules.allowEmptyDeal);
    $('dealJumpInput').value = String(state?.seed || 1);
    $('modeDialog').showModal();
  }

  // ---- Record I/O Dialog ----
  function openIODialog() {
    $('ioTextarea').value = Core.exportRecord(state, moveTokens.slice(0, histIndex));
    $('ioStatus').textContent = '';
    $('ioDialog').showModal();
  }

  // ---- Deep-link Hash Loader ----
  function tryLoadFromHash() {
    const raw = (location.hash || '').replace(/^#/, '');
    if (!raw) return false;
    const params = new URLSearchParams(raw);
    const rCode = params.get('r');
    const ruleObj = rCode ? Core.decodeRules(rCode) : prefs.rules;

    if (params.has('puzzle')) {
      const pid = params.get('puzzle');
      try {
        const st = Core.loadPuzzle(pid);
        st.rules.allowEmptyDeal = ruleObj.allowEmptyDeal;
        st.rules.scoring = ruleObj.scoring;
        if (st.rules.scoring === 'moves') st.score = 0;
        initRoundFromState(st, { skipCount: true });
        return true;
      } catch (err) {
        showToast(err.message);
      }
    }
    if (params.has('daily')) {
      const dk = params.get('daily');
      if (/^\d{8}$/.test(dk)) {
        prefs.rules = ruleObj;
        storageWrite(PREF_KEY, prefs);
        loadDeal(Core.dailySeedFor(dk), ruleObj, { dailyKey: dk });
        return true;
      }
    }
    if (params.has('deal')) {
      const seed = Core.normalizeSeed(params.get('deal'));
      prefs.rules = ruleObj;
      storageWrite(PREF_KEY, prefs);
      loadDeal(seed, ruleObj);
      return true;
    }
    return false;
  }

  function tryRestoreSavedGame() {
    const saved = storageRead(GAME_KEY, null);
    if (!saved || saved.schemaVersion !== SCHEMA_VERSION) return false;
    try {
      let cur;
      if (saved.puzzleId) {
        cur = Core.loadPuzzle(saved.puzzleId);
        const savedRules = Core.normalizeRules(saved.rules);
        cur.rules.allowEmptyDeal = savedRules.allowEmptyDeal;
        cur.rules.scoring = savedRules.scoring;
        if (cur.rules.scoring === 'moves') cur.score = 0;
      } else {
        cur = Core.dealGame(saved.seed || 1, saved.rules || prefs.rules, saved.dailyKey ? { dailyKey: saved.dailyKey } : undefined);
      }
      const initCopy = Core.cloneState(cur);
      const deltas = [];
      const toks = Array.isArray(saved.tokens) ? saved.tokens : [];
      for (const tok of toks) {
        const mv = Core.parseMove(tok);
        if (!mv) return false;
        const r = Core.applyMoveInPlace(cur, mv);
        if (!r.ok) return false;
        deltas.push(r.delta);
      }
      state = cur;
      initialSnapshot = initCopy;
      moveTokens = toks.slice();
      undoDeltas = deltas;
      histIndex = toks.length;
      elapsedSec = (typeof saved.elapsedSec === 'number' && Number.isFinite(saved.elapsedSec) && saved.elapsedSec >= 0)
        ? Math.floor(saved.elapsedSec) : 0;
      countedWin = Boolean(saved.countedWin);
      countedPlay = typeof saved.countedPlay === 'boolean' ? saved.countedPlay : (!cur.puzzleId && toks.length > 0);
      canCountPlay = typeof saved.canCountPlay === 'boolean' ? saved.canCountPlay : (!cur.puzzleId && !countedPlay);
      rebuildVisited();
      startTimer();
      return true;
    } catch {
      return false;
    }
  }

  function bindEvents() {
    $('language').addEventListener('change', ev => {
      prefs.lang = ev.target.value;
      storageWrite(PREF_KEY, prefs);
      applyLocale();
    });
    $('levelSelect').addEventListener('change', ev => {
      const lv = Number(ev.target.value);
      prefs.level = Number.isInteger(lv) && lv >= 1 && lv <= 6 ? lv : 6;
      storageWrite(PREF_KEY, prefs);
      if (prefs.evalOn) runEval();
      renderAll();
    });
    $('helpFeltSelect').addEventListener('change', ev => {
      prefs.felt = ev.target.value;
      storageWrite(PREF_KEY, prefs);
      applyTheme();
    });
    $('helpFourColor').addEventListener('change', ev => {
      prefs.fourColor = ev.target.checked;
      storageWrite(PREF_KEY, prefs);
      applyTheme();
      renderAll();
    });
    document.querySelectorAll('#helpShellSwatches .shell-swatch').forEach(btn => {
      btn.addEventListener('click', () => { prefs.shellTheme = btn.dataset.swatch; storageWrite(PREF_KEY, prefs); applyShellTheme(); });
    });
    $('helpShellColor')?.addEventListener('input', ev => {
      prefs.shellCustomColor = ev.target.value;
      prefs.shellTheme = 'custom';
      storageWrite(PREF_KEY, prefs);
      applyShellTheme();
    });

    $('shareBtn').addEventListener('click', openShareDialog);
    $('resultShareBtn').addEventListener('click', openShareDialog);
    $('help').addEventListener('click', () => $('helpDialog').showModal());
    $('modeBtn').addEventListener('click', openModeDialog);
    $('tableModeBtn')?.addEventListener('click', openModeDialog);
    $('ioBtn').addEventListener('click', openIODialog);
    $('puzzleBtn').addEventListener('click', openPuzzleDialog);
    $('dailyBtn').addEventListener('click', () => loadDaily());

    $('stockBtn').addEventListener('click', () => executeMove({ type: 'deal' }));
    $('tableDealBtn').addEventListener('click', () => executeMove({ type: 'deal' }));
    $('undoBtn').addEventListener('click', undoStep);
    $('tableUndoBtn').addEventListener('click', undoStep);
    $('redoBtn').addEventListener('click', forwardStep);
    $('evalToggleBtn').addEventListener('click', toggleEval);
    $('evalStatusTag').addEventListener('click', toggleEval);
    $('resultDismissBtn').addEventListener('click', () => {
      resultDismissed = true;
      $('roundResult').hidden = true;
    });
    $('tableHintBtn').addEventListener('click', showOneHint);
    $('puzzleHintBtn').addEventListener('click', showOneHint);

    const newGame = () => loadDeal(Math.floor(Math.random() * 999999) + 1);
    const confirmNewGame = () => {
      if (state && state.moves > 0 && !state.won) {
        const now = Date.now();
        if (now - newRoundConfirmAt > 3500) {
          newRoundConfirmAt = now;
          showToast(t('newRoundConfirm'));
          return;
        }
      }
      newRoundConfirmAt = 0;
      newGame();
    };
    $('newRoundBtn').addEventListener('click', confirmNewGame);
    $('resultNextBtn').addEventListener('click', newGame);
    $('replayDealBtn').addEventListener('click', replaySameDeal);
    $('resultReplayBtn').addEventListener('click', replaySameDeal);

    $('resetStatsBtn').addEventListener('click', () => {
      const now = Date.now();
      if (now - resetConfirmAt > 3500) {
        resetConfirmAt = now;
        showToast(t('resetStatsConfirm'));
        return;
      }
      resetConfirmAt = 0;
      statsMap.buckets[Core.statsBucketKey(state.rules)] = { played: 0, wins: 0, bestScore: null, bestMoves: null, bestTime: null };
      storageWrite(STATS_KEY, statsMap);
      renderHUDAndSide();
    });

    // Mode dialog actions
    $('dealJumpBtn').addEventListener('click', () => {
      prefs.rules = Core.normalizeRules({
        suits: Number($('rSuits').value),
        scoring: $('rScoring').value,
        allowEmptyDeal: $('rAllowEmptyDeal').checked
      });
      storageWrite(PREF_KEY, prefs);
      loadDeal(Core.normalizeSeed($('dealJumpInput').value), prefs.rules);
      $('modeDialog').close();
    });
    $('modeDailyBtn').addEventListener('click', () => {
      prefs.rules = Core.normalizeRules({
        suits: Number($('rSuits').value),
        scoring: $('rScoring').value,
        allowEmptyDeal: $('rAllowEmptyDeal').checked
      });
      storageWrite(PREF_KEY, prefs);
      loadDaily();
      $('modeDialog').close();
    });
    $('modePuzzleBtn')?.addEventListener('click', () => {
      $('modeDialog').close();
      openPuzzleDialog();
    });
    $('applyModeBtn').addEventListener('click', () => {
      prefs.rules = Core.normalizeRules({
        suits: Number($('rSuits').value),
        scoring: $('rScoring').value,
        allowEmptyDeal: $('rAllowEmptyDeal').checked
      });
      storageWrite(PREF_KEY, prefs);
      loadDeal(Math.floor(Math.random() * 999999) + 1, prefs.rules);
      $('modeDialog').close();
    });

    // I/O dialog
    $('ioCopyBtn').addEventListener('click', () => copyText($('ioTextarea').value));
    $('ioDownloadBtn').addEventListener('click', () => {
      const blob = new Blob([$('ioTextarea').value], { type: 'text/plain;charset=utf-8' });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.setAttribute('href', blobUrl);
      a.download = `spider-deal-${state.seed}.txt`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    });
    $('ioImportBtn').addEventListener('click', () => {
      const parsed = Core.parseRecord($('ioTextarea').value);
      if (!parsed.ok) {
        $('ioStatus').textContent = t('ioInvalid', { err: parsed.error });
        return;
      }
      let initState;
      if (parsed.sourceType === 'puzzle') {
        initState = Core.loadPuzzle(parsed.puzzleId);
        initState.rules.allowEmptyDeal = parsed.rules.allowEmptyDeal;
        initState.rules.scoring = parsed.rules.scoring;
        if (initState.rules.scoring === 'moves') initState.score = 0;
      } else {
        initState = Core.dealGame(parsed.seed, parsed.rules, parsed.dailyKey ? { dailyKey: parsed.dailyKey } : undefined);
      }
      cancelDrag();
      state = parsed.state;
      initialSnapshot = initState;
      moveTokens = parsed.moveTokens.slice();
      undoDeltas = parsed.deltas.slice();
      histIndex = moveTokens.length;
      countedWin = Boolean(state.won);
      countedPlay = false;
      resultDismissed = false;
      canCountPlay = false;
      selectedRun = null;
      hintTarget = null;
      elapsedSec = 0;
      rebuildVisited();
      saveGame();
      startTimer();
      if (prefs.evalOn) runEval();
      else lastEval = null;
      renderAll();
      $('ioStatus').textContent = t('ioLoaded', { n: histIndex });
      showToast(t('ioLoaded', { n: histIndex }));
    });

    // Share dialog buttons
    $('shareCopyLinkBtn').addEventListener('click', () => copyText($('shareUrlInput').value));
    $('shareCopyRecordBtn').addEventListener('click', () => copyText(Core.exportRecord(state, moveTokens.slice(0, histIndex))));
    $('shareNativeBtn').addEventListener('click', () => {
      if (navigator.share) {
        navigator.share({ title: t('appTitle'), text: $('shareDesc').textContent, url: $('shareUrlInput').value }).catch(() => {});
      }
    });

    // Generic dialog close buttons
    for (const btn of document.querySelectorAll('[data-close]')) {
      btn.addEventListener('click', () => $(btn.dataset.close)?.close());
    }

    // Mobile & Desktop side tabs
    for (const btn of document.querySelectorAll('.mobile-tabs .tab-btn')) {
      btn.addEventListener('click', () => setMobileTab(btn.dataset.tabTarget));
    }
    for (const btn of document.querySelectorAll('.side-tab-btn')) {
      btn.addEventListener('click', () => setSideTab(btn.dataset.sideTarget));
    }

    // Keyboard shortcuts
    document.addEventListener('keydown', ev => {
      if (ev.target.closest('input, textarea, select')) return;
      if (ev.key === '?') { $('helpDialog').showModal(); return; }
      if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && ev.key.toLowerCase() === 'z') {
        ev.preventDefault(); undoStep();
      } else if ((ev.ctrlKey || ev.metaKey) && (ev.key.toLowerCase() === 'y' || (ev.shiftKey && ev.key.toLowerCase() === 'z'))) {
        ev.preventDefault(); forwardStep();
      } else if (ev.key.toLowerCase() === 'd' && !ev.ctrlKey && !ev.metaKey) {
        executeMove({ type: 'deal' });
      } else if (ev.key.toLowerCase() === 'h' && !ev.ctrlKey && !ev.metaKey) {
        showOneHint();
      }
    });

    // Fatal escape hatch buttons (never calls banned reload API)
    $('fatalResetBtn').addEventListener('click', () => {
      storageClear(PREF_KEY);
      storageClear(STATS_KEY);
      storageClear(GAME_KEY);
      location.replace(location.href);
    });
    $('fatalReloadBtn').addEventListener('click', () => {
      location.replace(location.href);
    });

    // Adaptive column card spacing on resize
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => {
        if (state) renderTableau();
      });
      ro.observe($('tableauGrid'));
    } else {
      window.addEventListener('resize', () => { if (state) renderTableau(); });
    }

    setupTableauPointerEvents();
  }

  function showFatal(msg) {
    $('fatalMsg').textContent = String(msg || 'Unknown error');
    $('fatalOverlay').hidden = false;
  }

  window.addEventListener('error', ev => showFatal(ev.message));
  window.addEventListener('unhandledrejection', ev => showFatal(ev.reason?.message || ev.reason));
  window.addEventListener('pagehide', cleanup);
  window.addEventListener('pageshow', () => { if (state && !timerHandle) startTimer(); });

  // Public diagnostic hooks (used by E2E and installed-mode update guard)
  window.spiderCanRefresh = () => !state || state.moves === 0 || state.won;
  window.SpiderApp = {
    getState: () => state ? Core.cloneState(state) : null,
    getEval: () => lastEval,
    loadDeal: (seed, rules) => loadDeal(seed, rules),
    loadDaily: dk => loadDaily(dk),
    loadPuzzle: pid => loadPuzzleById(pid),
    playMove: mv => executeMove(mv),
    undo: undoStep,
    forward: forwardStep,
    cleanup
  };

  function boot() {
    applyTheme();
    bindEvents();
    if (!tryLoadFromHash()) {
      if (!tryRestoreSavedGame()) {
        loadDeal(1, prefs.rules);
      }
    }
    applyLocale();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
