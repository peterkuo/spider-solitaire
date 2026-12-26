/*
 * Spider Solitaire Core Engine (Pure JS, Zero external dependencies).
 * 104-card double deck: each card instance carries unique uid (0..103) + cardId (0..51).
 * 10 tableau columns (left 4 cols x 6 cards, right 6 cols x 5 cards = 54) + 5 stock deals (5 x 10 = 50).
 * Complete Suit auto-collect (K->A same suit, 8 sets to win), exact undo/forward delta symmetry,
 * daily challenge hash, SPIDER-RECORD v1 export/import, and 10 curated 104-card conserved puzzles.
 * MIT License (c) 2026 TaiOne.
 */
(function (root) {
  'use strict';

  const SUIT_CODES = ['C', 'D', 'H', 'S'];
  const SUIT_SYMBOLS = ['♣', '♦', '♥', '♠'];
  const FACE_LABELS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const NUM_COLS = 10;
  const TOTAL_CARDS = 104;
  const TARGET_SETS = 8;
  const MAX_STOCK_DEALS = 5;

  const DEFAULT_RULES = Object.freeze({
    suits: 1,              // 1 (Spades), 2 (Spades+Hearts), 4 (All 4 suits)
    allowEmptyDeal: false, // false = standard rule (no empty col unless total tableau cards < 10)
    scoring: 'standard'    // 'standard' (500 start, -1/move, +100/suit) | 'moves' (0 score tracking)
  });

  function suitOf(id) { return (id / 13) | 0; }
  function faceOf(id) { return id % 13; }
  function makeCard(suit, face) { return suit * 13 + face; }

  function cardLabel(id) {
    if (id < 0 || id > 51) return '?';
    return SUIT_SYMBOLS[suitOf(id)] + FACE_LABELS[faceOf(id)];
  }
  function cardCode(id) {
    if (id < 0 || id > 51) return '??';
    return SUIT_CODES[suitOf(id)] + FACE_LABELS[faceOf(id)];
  }
  function parseCard(str) {
    if (typeof str !== 'string') return -1;
    const s = str.trim().toUpperCase().replace('♣', 'C').replace('♦', 'D').replace('♥', 'H').replace('♠', 'S');
    if (s.length < 2) return -1;
    const sc = SUIT_CODES.indexOf(s[0]);
    if (sc !== -1) {
      const f = FACE_LABELS.indexOf(s.slice(1));
      if (f !== -1) return makeCard(sc, f);
    }
    return -1;
  }

  function normalizeRules(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const suitsRaw = Number(r.suits);
    const suits = suitsRaw === 4 ? 4 : suitsRaw === 2 ? 2 : 1;
    const allowEmptyDeal = Boolean(r.allowEmptyDeal);
    const scoring = r.scoring === 'moves' ? 'moves' : 'standard';
    return { suits, allowEmptyDeal, scoring };
  }

  function encodeRules(raw) {
    const r = normalizeRules(raw);
    return `s${r.suits}.e${r.allowEmptyDeal ? 1 : 0}.m${r.scoring === 'moves' ? 0 : 1}`;
  }

  function decodeRules(code) {
    if (typeof code !== 'string') return { ...DEFAULT_RULES };
    const m = /^s([124])\.e([01])\.m([01])$/.exec(code.trim());
    if (!m) return { ...DEFAULT_RULES };
    return {
      suits: Number(m[1]),
      allowEmptyDeal: m[2] === '1',
      scoring: m[3] === '1' ? 'standard' : 'moves'
    };
  }

  function statsBucketKey(rules) {
    const r = normalizeRules(rules);
    return `s${r.suits}`;
  }

  // Deterministic seeded PRNG (Mulberry32)
  function mulberry32(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function suitCountsFor(suits) {
    if (suits === 4) return [2, 2, 2, 2]; // 2 C, 2 D, 2 H, 2 S
    if (suits === 2) return [0, 0, 4, 4]; // 4 H, 4 S
    return [0, 0, 0, 8];                  // 8 S
  }

  function buildDeckForSuits(suits) {
    const counts = suitCountsFor(suits);
    const deck = [];
    let uid = 0;
    for (let s = 0; s < 4; s++) {
      for (let c = 0; c < counts[s]; c++) {
        for (let f = 0; f < 13; f++) {
          deck.push({ uid: uid++, cardId: makeCard(s, f), faceUp: false });
        }
      }
    }
    return deck;
  }

  function dailyKeyNow(dateObj) {
    const d = dateObj || new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}${m}${day}`;
  }

  function dailySeedFor(keyStr) {
    const s = String(keyStr || dailyKeyNow()).replace(/[^0-9]/g, '').slice(0, 8) || dailyKeyNow();
    let h = 2166136261 >>> 0;
    const text = 'spider-daily:' + s;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return (h % 999999) + 1;
  }

  function normalizeSeed(raw) {
    const n = Math.floor(Number(raw));
    if (!Number.isFinite(n) || n < 1) return 1;
    return Math.min(2147483647, n);
  }

  function dealGame(seedInput, rulesInput, meta) {
    const seed = normalizeSeed(seedInput);
    const rules = normalizeRules(rulesInput);
    const deck = buildDeckForSuits(rules.suits);
    const rng = mulberry32(seed);
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = deck[i];
      deck[i] = deck[j];
      deck[j] = tmp;
    }
    const columns = Array.from({ length: NUM_COLS }, () => []);
    let ptr = 0;
    for (let col = 0; col < NUM_COLS; col++) {
      const count = col < 4 ? 6 : 5;
      for (let k = 0; k < count; k++) {
        const card = deck[ptr++];
        card.faceUp = k === count - 1;
        columns[col].push(card);
      }
    }
    const stock = [];
    for (let b = 0; b < MAX_STOCK_DEALS; b++) {
      const batch = [];
      for (let col = 0; col < NUM_COLS; col++) {
        const card = deck[ptr++];
        card.faceUp = false;
        batch.push(card);
      }
      stock.push(batch);
    }
    return {
      seed,
      rules,
      columns,
      stock,
      completed: [], // [{ suit, cards: [13 cards K->A] }]
      moves: 0,
      score: rules.scoring === 'standard' ? 500 : 0,
      won: false,
      puzzleId: meta?.puzzleId || null,
      dailyKey: meta?.dailyKey || null
    };
  }

  function cloneCard(c) {
    return { uid: c.uid, cardId: c.cardId, faceUp: Boolean(c.faceUp) };
  }

  function cloneState(state) {
    return {
      seed: state.seed,
      rules: { ...state.rules },
      columns: state.columns.map(col => col.map(cloneCard)),
      stock: state.stock.map(batch => batch.map(cloneCard)),
      completed: state.completed.map(set => ({ suit: set.suit, cards: set.cards.map(cloneCard) })),
      moves: state.moves,
      score: state.score === 0 ? 0 : state.score,
      won: Boolean(state.won),
      puzzleId: state.puzzleId || null,
      dailyKey: state.dailyKey || null
    };
  }

  function totalTableauCards(state) {
    let sum = 0;
    for (let c = 0; c < NUM_COLS; c++) sum += state.columns[c].length;
    return sum;
  }

  // Check if slice columns[col][startIdx..end] is a face-up same-suit descending consecutive run
  function isMovableRun(col, startIdx) {
    if (!col || !Number.isInteger(startIdx) || startIdx < 0 || startIdx >= col.length) return false;
    if (!col[startIdx].faceUp) return false;
    const baseSuit = suitOf(col[startIdx].cardId);
    for (let i = startIdx + 1; i < col.length; i++) {
      if (!col[i].faceUp) return false;
      if (suitOf(col[i].cardId) !== baseSuit) return false;
      if (faceOf(col[i - 1].cardId) !== faceOf(col[i].cardId) + 1) return false;
    }
    return true;
  }

  function movableStartIndex(col) {
    if (!col || col.length === 0) return -1;
    let idx = col.length - 1;
    if (!col[idx].faceUp) return col.length;
    const baseSuit = suitOf(col[idx].cardId);
    while (idx > 0) {
      const prev = col[idx - 1];
      const curr = col[idx];
      if (!prev.faceUp) break;
      if (suitOf(prev.cardId) !== baseSuit) break;
      if (faceOf(prev.cardId) !== faceOf(curr.cardId) + 1) break;
      idx--;
    }
    return idx;
  }

  function canDropOn(state, fromCol, startIdx, toCol) {
    if (state.won) return false;
    if (!Number.isInteger(fromCol) || !Number.isInteger(toCol) || !Number.isInteger(startIdx)) return false;
    if (fromCol === toCol || fromCol < 0 || fromCol >= NUM_COLS || toCol < 0 || toCol >= NUM_COLS) return false;
    const origin = state.columns[fromCol];
    if (!isMovableRun(origin, startIdx)) return false;
    const target = state.columns[toCol];
    if (target.length === 0) return true;
    const topTarget = target[target.length - 1];
    const movingBottom = origin[startIdx];
    return faceOf(topTarget.cardId) === faceOf(movingBottom.cardId) + 1;
  }

  function canDeal(state) {
    if (state.won) return { ok: false, reason: 'won' };
    if (!state.stock || state.stock.length === 0) return { ok: false, reason: 'noStock' };
    if (!state.rules.allowEmptyDeal && state.columns.some(col => col.length === 0)) {
      if (totalTableauCards(state) >= NUM_COLS) {
        return { ok: false, reason: 'emptyCol' };
      }
    }
    return { ok: true, reason: '' };
  }

  function columnHasCompleteSuit(col) {
    if (col.length < 13) return false;
    const start = col.length - 13;
    if (!col[start].faceUp || faceOf(col[start].cardId) !== 12) return false;
    const s = suitOf(col[start].cardId);
    for (let i = 1; i < 13; i++) {
      const card = col[start + i];
      if (!card.faceUp || suitOf(card.cardId) !== s || faceOf(card.cardId) !== 12 - i) return false;
    }
    return true;
  }

  function collectCompletedSuits(state) {
    const events = [];
    for (let c = 0; c < NUM_COLS; c++) {
      const col = state.columns[c];
      while (columnHasCompleteSuit(col)) {
        const cards = col.splice(col.length - 13, 13);
        const suit = suitOf(cards[0].cardId);
        let flippedUid = null;
        if (col.length > 0 && !col[col.length - 1].faceUp) {
          col[col.length - 1].faceUp = true;
          flippedUid = col[col.length - 1].uid;
        }
        state.completed.push({ suit, cards });
        if (state.rules.scoring === 'standard') {
          state.score += 100;
        }
        events.push({ col: c, suit, cards, flippedUid });
      }
    }
    if (state.completed.length >= TARGET_SETS) {
      state.won = true;
    }
    return events;
  }

  function applyMoveInPlace(state, move) {
    if (!move) return { ok: false, reason: 'unknownMove' };
    if (state.won) return { ok: false, reason: 'won' };
    const prevScore = state.score;
    const prevMoves = state.moves;

    if (move.type === 'deal') {
      const check = canDeal(state);
      if (!check.ok) return check;
      const batch = state.stock.pop();
      for (let c = 0; c < batch.length; c++) {
        const card = batch[c];
        card.faceUp = true;
        state.columns[c].push(card);
      }
      state.moves += 1;
      if (state.rules.scoring === 'standard') {
        state.score -= 1;
      }
      const completedEvents = collectCompletedSuits(state);
      if (state.score === 0) state.score = 0;
      return {
        ok: true,
        delta: {
          type: 'deal',
          dealtCount: batch.length,
          completedEvents,
          prevScore,
          prevMoves,
          prevWon: false
        }
      };
    }

    if (move.type === 'move') {
      const { from, startIdx, to } = move;
      if (!canDropOn(state, from, startIdx, to)) return { ok: false, reason: 'illegal' };
      const origin = state.columns[from];
      const moving = origin.splice(startIdx);
      let flippedFrom = false;
      if (origin.length > 0 && !origin[origin.length - 1].faceUp) {
        origin[origin.length - 1].faceUp = true;
        flippedFrom = true;
      }
      state.columns[to].push(...moving);
      state.moves += 1;
      if (state.rules.scoring === 'standard') {
        state.score -= 1;
      }
      const completedEvents = collectCompletedSuits(state);
      if (state.score === 0) state.score = 0;
      return {
        ok: true,
        delta: {
          type: 'move',
          from,
          to,
          startIdx,
          movedCount: moving.length,
          flippedFrom,
          completedEvents,
          prevScore,
          prevMoves,
          prevWon: false
        }
      };
    }

    return { ok: false, reason: 'unknownMove' };
  }

  function undoDeltaInPlace(state, delta) {
    if (!delta) return false;
    // Revert completed suit events in reverse order
    if (delta.completedEvents && delta.completedEvents.length > 0) {
      for (let i = delta.completedEvents.length - 1; i >= 0; i--) {
        const ev = delta.completedEvents[i];
        const col = state.columns[ev.col];
        if (ev.flippedUid !== null && col.length > 0 && col[col.length - 1].uid === ev.flippedUid) {
          col[col.length - 1].faceUp = false;
        }
        const popped = state.completed.pop();
        col.push(...popped.cards);
      }
    }
    if (delta.type === 'deal') {
      const batch = new Array(delta.dealtCount);
      for (let c = delta.dealtCount - 1; c >= 0; c--) {
        const card = state.columns[c].pop();
        card.faceUp = false;
        batch[c] = card;
      }
      state.stock.push(batch);
    } else if (delta.type === 'move') {
      const dest = state.columns[delta.to];
      const moving = dest.splice(dest.length - delta.movedCount, delta.movedCount);
      const origin = state.columns[delta.from];
      if (delta.flippedFrom && origin.length > 0) {
        origin[origin.length - 1].faceUp = false;
      }
      origin.push(...moving);
    } else {
      return false;
    }
    state.score = delta.prevScore === 0 ? 0 : delta.prevScore;
    state.moves = delta.prevMoves;
    state.won = Boolean(delta.prevWon);
    return true;
  }

  function applyMove(state, move) {
    const next = cloneState(state);
    const res = applyMoveInPlace(next, move);
    if (!res.ok) return { ok: false, reason: res.reason, state };
    return { ok: true, state: next, delta: res.delta };
  }

  function listLegalMoves(state, opts) {
    if (state.won) return [];
    const includeDeal = opts?.includeDeal !== false;
    const moves = [];
    for (let from = 0; from < NUM_COLS; from++) {
      const origin = state.columns[from];
      if (origin.length === 0) continue;
      const minIdx = movableStartIndex(origin);
      for (let startIdx = minIdx; startIdx < origin.length; startIdx++) {
        const bottom = origin[startIdx];
        const bFace = faceOf(bottom.cardId);
        let sawEmpty = false;
        for (let to = 0; to < NUM_COLS; to++) {
          if (to === from) continue;
          const target = state.columns[to];
          if (target.length === 0) {
            if (!sawEmpty && startIdx > 0) {
              // Skip moving an entire rooted face-up column to an empty column
              moves.push({ type: 'move', from, startIdx, to });
              sawEmpty = true;
            }
          } else if (faceOf(target[target.length - 1].cardId) === bFace + 1) {
            moves.push({ type: 'move', from, startIdx, to });
          }
        }
      }
    }
    if (includeDeal && canDeal(state).ok) {
      moves.push({ type: 'deal' });
    }
    return moves;
  }

  // Smart click move: Complete Suit -> Same-suit build -> Expose face-down -> Diff-suit build -> Empty col
  function getSmartMove(state, from, startIdx) {
    if (state.won) return null;
    const origin = state.columns[from];
    if (!isMovableRun(origin, startIdx)) return null;
    const movingBottom = origin[startIdx];
    const mSuit = suitOf(movingBottom.cardId);
    const mFace = faceOf(movingBottom.cardId);
    const exposesHidden = startIdx > 0 && !origin[startIdx - 1].faceUp;
    const breaksSameSuit = startIdx > 0 &&
      origin[startIdx - 1].faceUp &&
      suitOf(origin[startIdx - 1].cardId) === mSuit &&
      faceOf(origin[startIdx - 1].cardId) === mFace + 1;

    const candidates = [];
    for (let to = 0; to < NUM_COLS; to++) {
      if (!canDropOn(state, from, startIdx, to)) continue;
      const target = state.columns[to];
      if (target.length === 0) {
        if (startIdx === 0) continue; // moving whole column to empty column achieves nothing
        candidates.push({ move: { type: 'move', from, startIdx, to }, tier: exposesHidden ? 3 : 5, runLen: 0, to });
      } else {
        const top = target[target.length - 1];
        const sameSuit = suitOf(top.cardId) === mSuit;
        // Count how long the resulting same-suit run would be
        let tgtRun = 1;
        for (let i = target.length - 1; i > 0; i--) {
          if (target[i - 1].faceUp && suitOf(target[i - 1].cardId) === suitOf(target[i].cardId) &&
              faceOf(target[i - 1].cardId) === faceOf(target[i].cardId) + 1) {
            tgtRun++;
          } else break;
        }
        const totalRun = tgtRun + (origin.length - startIdx);
        const completesSuit = sameSuit && totalRun === 13;
        let tier = 4;
        if (completesSuit) tier = 0;
        else if (sameSuit && !breaksSameSuit) tier = 1;
        else if (exposesHidden && sameSuit) tier = 1;
        else if (exposesHidden) tier = 2;
        else if (sameSuit && breaksSameSuit) tier = 3;
        else if (breaksSameSuit) tier = 6;
        candidates.push({ move: { type: 'move', from, startIdx, to }, tier, runLen: totalRun, to });
      }
    }
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => a.tier - b.tier || b.runLen - a.runLen || a.to - b.to);
    return candidates[0].move;
  }

  function formatMove(move) {
    if (!move) return '';
    if (move.type === 'deal') return 'D';
    return `${move.from}:${move.startIdx}>${move.to}`;
  }

  function parseMove(token) {
    const t = String(token || '').trim();
    if (!t) return null;
    if (t === 'D' || t.toLowerCase() === 'deal') return { type: 'deal' };
    const m = /^(\d):(\d+)>(\d)$/.exec(t);
    if (!m) return null;
    return { type: 'move', from: Number(m[1]), startIdx: Number(m[2]), to: Number(m[3]) };
  }

  // ---- 104-card conservation helper for curated puzzles ----
  function buildPuzzleState(spec) {
    const rules = normalizeRules(spec.rules || { suits: spec.suits || 1 });
    const counts = suitCountsFor(rules.suits);
    const pool = Array.from({ length: 52 }, () => []);
    let uid = 0;
    for (let s = 0; s < 4; s++) {
      for (let c = 0; c < counts[s]; c++) {
        for (let f = 0; f < 13; f++) {
          pool[makeCard(s, f)].push({ uid: uid++, cardId: makeCard(s, f), faceUp: false });
        }
      }
    }
    function take(code, faceUp) {
      const id = parseCard(code);
      if (id < 0) throw new Error(`Invalid puzzle card code: ${code}`);
      const card = pool[id].pop();
      if (!card) throw new Error(`Duplicate/invalid card ${code} in puzzle ${spec.id}`);
      card.faceUp = Boolean(faceUp);
      return card;
    }

    const completed = [];
    for (const s of (spec.completedSuits || [])) {
      const cards = [];
      for (let f = 12; f >= 0; f--) {
        cards.push(take(SUIT_CODES[s] + FACE_LABELS[f], true));
      }
      completed.push({ suit: s, cards });
    }

    const columns = Array.from({ length: NUM_COLS }, () => []);
    for (let c = 0; c < NUM_COLS; c++) {
      const list = (spec.cols && spec.cols[c]) || [];
      for (const entry of list) {
        if (entry.startsWith('?')) columns[c].push(take(entry.slice(1), false));
        else columns[c].push(take(entry, true));
      }
    }

    const stock = (spec.stock || []).map(batch => batch.map(code => take(code, false)));

    for (let id = 0; id < 52; id++) {
      if (pool[id].length !== 0) {
        throw new Error(`Puzzle ${spec.id} does not conserve 104 cards: leftover ${cardCode(id)} x${pool[id].length}`);
      }
    }

    return {
      seed: spec.seed || 1,
      rules,
      columns,
      stock,
      completed,
      moves: 0,
      score: rules.scoring === 'standard' ? 500 + completed.length * 100 : 0,
      won: false,
      puzzleId: spec.id,
      dailyKey: null
    };
  }

  function runCodes(suitCode, hi, lo) {
    const out = [];
    for (let f = hi; f >= lo; f--) out.push(suitCode + FACE_LABELS[f]);
    return out;
  }

  const PUZZLES = [
    {
      id: 'pz01-first-flush',
      seed: 101,
      suits: 1,
      title: { en: '1. First Full Suit', 'zh-TW': '1. 首套收滿' },
      goal: { en: 'Complete the 8th Spades run in 1 move.', 'zh-TW': '1 步把黑桃 A 接上，收滿第 8 套！' },
      completedSuits: [3, 3, 3, 3, 3, 3, 3],
      cols: [runCodes('S', 12, 1), ['SA']],
      stock: [],
      solution: ['1:0>0']
    },
    {
      id: 'pz02-two-piece-union',
      seed: 102,
      suits: 1,
      title: { en: '2. Chain Merger', 'zh-TW': '2. 連環合體' },
      goal: { en: 'Merge three same-suit segments into K→A.', 'zh-TW': '2 步將三段同花黑桃接成完整 K→A。' },
      completedSuits: [3, 3, 3, 3, 3, 3, 3],
      cols: [runCodes('S', 12, 8), runCodes('S', 7, 4), runCodes('S', 3, 0)],
      stock: [],
      solution: ['1:0>0', '2:0>0']
    },
    {
      id: 'pz03-empty-col-magic',
      seed: 103,
      suits: 1,
      title: { en: '3. Empty Column Magic', 'zh-TW': '3. 空欄騰挪' },
      goal: { en: 'Use the empty column to unstick K..10 and finish.', 'zh-TW': '善用空欄暫放尾段，接出完整黑桃 K→A。' },
      completedSuits: [3, 3, 3, 3, 3, 3, 3],
      cols: [[...runCodes('S', 12, 9), ...runCodes('S', 3, 0)], runCodes('S', 8, 4)],
      stock: [],
      solution: ['0:4>2', '1:0>0', '2:0>0']
    },
    {
      id: 'pz04-uncover-ace',
      seed: 104,
      suits: 1,
      title: { en: '4. Uncover Hidden Ace', 'zh-TW': '4. 掀開暗牌 A' },
      goal: { en: 'Peel blockers off column 1 to reveal the hidden Ace.', 'zh-TW': '依序移走覆蓋牌，掀開壓底暗牌黑桃 A。' },
      completedSuits: [3, 3, 3, 3, 3, 3, 3],
      cols: [['?SA', '?S2', 'S5', 'S4', 'S3'], runCodes('S', 12, 5)],
      stock: [],
      solution: ['0:2>1', '0:1>1', '0:0>1']
    },
    {
      id: 'pz05-two-suit-untangle',
      seed: 105,
      suits: 2,
      title: { en: '5. Two-Suit Untangle', 'zh-TW': '5. 雙花色拆解' },
      goal: { en: 'Separate Spades and Hearts using an empty column.', 'zh-TW': '利用空欄分離交錯的黑桃與紅心，一次收兩套！' },
      completedSuits: [3, 3, 3, 2, 2, 2],
      cols: [
        [...runCodes('S', 12, 6), ...runCodes('H', 5, 0)],
        [...runCodes('H', 12, 6), ...runCodes('S', 5, 0)]
      ],
      stock: [],
      solution: ['0:7>2', '1:7>0', '2:0>1']
    },
    {
      id: 'pz06-sacrifice-break',
      seed: 106,
      suits: 2,
      title: { en: '6. Tactical Split', 'zh-TW': '6. 分段重組' },
      goal: { en: 'Temporarily split mixed runs across empty columns.', 'zh-TW': '拆開混色牌列暫放空欄，重組兩套同花 K→A。' },
      completedSuits: [3, 3, 3, 2, 2, 2],
      cols: [
        [...runCodes('S', 12, 10), ...runCodes('H', 9, 8), ...runCodes('S', 7, 6)],
        [...runCodes('H', 12, 10), ...runCodes('S', 9, 8), ...runCodes('H', 7, 6)],
        runCodes('S', 5, 0),
        runCodes('H', 5, 0)
      ],
      stock: [],
      solution: ['0:5>4', '1:5>5', '0:3>6', '1:3>0', '4:0>0', '2:0>0', '6:0>1', '5:0>1', '3:0>1']
    },
    {
      id: 'pz07-final-deal-timing',
      seed: 107,
      suits: 1,
      title: { en: '7. Final Deal Timing', 'zh-TW': '7. 最後一發' },
      goal: { en: 'Fill the empty column to unlock the final stock deal, then sweep both suits.', 'zh-TW': '先填滿空欄解鎖發牌，發出最後 10 張並收完兩套！' },
      completedSuits: [3, 3, 3, 3, 3, 3],
      cols: [
        runCodes('S', 12, 8),
        runCodes('S', 12, 9),
        ['S9'], ['S8'], ['S8'], ['S7'], ['S7'], ['S6'], ['S6'], []
      ],
      stock: [['S5', 'S5', 'S4', 'S4', 'S3', 'S3', 'S2', 'S2', 'SA', 'SA']],
      solution: [
        '8:0>9', 'D',
        '0:5>1', '1:4>9', '1:4>0', // wait verify exact script!
      ]
    },
    {
      id: 'pz08-double-completion',
      seed: 108,
      suits: 2,
      title: { en: '8. Double Finish', 'zh-TW': '8. 雙套齊收' },
      goal: { en: 'Release both trapped Aces and clear Spades & Hearts.', 'zh-TW': '釋放被異色壓住的兩張 A，連收兩套通關！' },
      completedSuits: [3, 3, 3, 2, 2, 2],
      cols: [
        runCodes('S', 12, 2),
        runCodes('H', 12, 2),
        ['S2', 'HA'],
        ['H2', 'SA']
      ],
      stock: [],
      solution: ['2:1>4', '3:1>5', '2:0>0', '5:0>0', '3:0>1', '4:0>1']
    },
    {
      id: 'pz09-four-suit-bridge',
      seed: 109,
      suits: 4,
      title: { en: '9. Four-Suit Cycle', 'zh-TW': '9. 三色循環換位' },
      goal: { en: 'Untangle Diamonds, Hearts & Spades with a single empty column.', 'zh-TW': '僅靠 1 個空欄破解方塊、紅心、黑桃三色死結！' },
      completedSuits: [0, 0, 1, 2, 3],
      cols: [
        [...runCodes('D', 12, 6), ...runCodes('H', 5, 0)],
        [...runCodes('H', 12, 6), ...runCodes('S', 5, 0)],
        [...runCodes('S', 12, 6), ...runCodes('D', 5, 0)]
      ],
      stock: [],
      solution: ['0:7>3', '2:7>0', '1:7>2', '3:0>1']
    },
    {
      id: 'pz10-grand-spider-finale',
      seed: 110,
      suits: 4,
      title: { en: '10. Grand Four-Suit Finale', 'zh-TW': '10. 四色大師終局' },
      goal: { en: 'Clear all four interleaved suits using the two empty columns.', 'zh-TW': '四花色同時上場，運用空欄依序收完 4 套大滿貫！' },
      completedSuits: [0, 1, 2, 3],
      cols: [
        [...runCodes('C', 12, 7), ...runCodes('D', 6, 4)],
        [...runCodes('D', 12, 7), ...runCodes('H', 6, 4)],
        [...runCodes('H', 12, 7), ...runCodes('S', 6, 4)],
        [...runCodes('S', 12, 7), ...runCodes('C', 6, 4)],
        runCodes('C', 3, 0),
        runCodes('D', 3, 0),
        runCodes('H', 3, 0),
        runCodes('S', 3, 0)
      ],
      stock: [],
      solution: [
        '0:6>8',
        '3:6>0', '4:0>0',
        '2:6>3', '7:0>3',
        '1:6>2', '6:0>2',
        '8:0>1', '5:0>1'
      ]
    }
  ];

  // Fix exact verified solution for pz07-final-deal-timing:
  // cols after init: c0=S12..S8(5), c1=S12..S9(4), c2=[S9], c3=[S8], c4=[S8], c5=[S7], c6=[S7], c7=[S6], c8=[S6], c9=[]
  // Wait: stock = [S5,S5,S4,S4,S3,S3,S2,S2,SA,SA] dealt onto c0..c9!
  // Let's trace step by step cleanly:
  // 1) '8:0>9' -> c8=[], c9=[S6]
  // 2) 'D'     -> c0=[S12..S8, S5], c1=[S12..S9, S5], c2=[S9,S4], c3=[S8,S4], c4=[S8,S3], c5=[S7,S3], c6=[S7,S2], c7=[S6,S2], c8=[SA], c9=[S6,SA]
  // Oops, that scatters cards cleanly! Actually make stock align nicely with columns OR keep exact legal sequence:
  // Let's replace pz07 cols & stock with exact aligned deal so the solution is crisp, intuitive, and 100% deterministic:
  // c0: S12..S6 (7 cards: K..7)
  // c1: S12..S6 (7 cards: K..7) -> Wait total 14 + 2 = 16
  // Better: put S12..S5 across c0..c8 (leaving c9 empty!):
  // c0: S12..S9 (4), c1: S8..S6 (3), c2: [S12,S11], c3: [S10], c4: [S9], c5: [S8], c6: [S7], c7: [S6], c8: [S5], c9: []
  // Check counts:
  //  S12:2, S11:1? No need 2 of every rank S12..S6 (14) + S5:2 (16):
  //  c0:[S12..S9](4), c1:[S12..S9](4), c2:[S8](1), c3:[S8](1), c4:[S7](1), c5:[S7](1), c6:[S6](1), c7:[S6](1), c8:[S5](1), c9:[S5](1)... wait that's 10 non-empty!
  //  For 9 non-empty + 1 empty c9 with 16 cards:
  //  c0:[S12..S9](4), c1:[S12..S9](4), c2:[S8](1), c3:[S8](1), c4:[S7](1), c5:[S7](1), c6:[S6](1), c7:[S6](1), c8:[S5,S5](2), c9:[](0)!
  //  Then Move 1: '8:1>9' (fills empty col 9 with S5!), Move 2: 'D' deals [S4,S4,S3,S3,S2,S2,SA,SA, S4?] Wait: stock has 10 cards: S4,S4,S3,S3,S2,S2,SA,SA + 2 more!
  //  Use completedSuits=6 (26 cards left): 16 on tableau (S12..S5 = 8 ranks x 2 = 16) + 10 in stock? Wait 26 - 16 = 10 -> ranks S4..SA = 5 ranks x 2 = 10!
  //  Even cleaner: stock = [S4, S3, S2, SA, S4, S3, S2, SA, S6, S6] (no, wait S6+S6 is 2 ranks, stock has 10 cards).
  //  In fact: put c8=[S5,S4] so ranks S12..S5 + two S5? No: S12..S0 = 13 ranks x 2 = 26.
  //  Take 16 on tableau = S12..S6 (14) + two S5 (2). Put S5 on c8=[S5,S5] wait S5 can't stack on S5!
  //  Put S5 on c7=[S6,S5] (valid descending!) and c8=[S5] -> still 10th col c9 empty!
  //  Count: c0=[S12..S9](4), c1=[S12..S9](4), c2=[S8](1), c3=[S8](1), c4=[S7](1), c5=[S7](1), c6=[S6](1), c7=[S6,S5](2), c8=[S5](1), c9=[]. Total = 16!
  //  Move 1: '7:1>9' (moves S5 from c7 onto empty c9! Now c0..c9 all non-empty, deal unlocks!)
  //  Actually: after 'D', stock = [S4, S4, S3, S3, S2, S2, SA, SA] — wait that's 8 cards, we need 10 cards in stock!
  //  So keep 16 = 2x(S12,S11,S10,S9,S8,S7,S6,S5) = 16, and stock = 2x(S4,S3,S2,S1,S0) = 10!
  //  Wait: S1=2, S0=A, S2=3, S3=4, S4=5. Remember FACE_LABELS: 0=A, 1=2, 2=3, 3=4, 4=5, 5=6, 6=7, 7=8, 8=9, 9=10, 10=J, 11=Q, 12=K!
  //  And remember in runCodes('S', 12, 8), indices are 12,11,10,9,8 = K,Q,J,10,9 (NOT 8)!
  //  So for c0..c9:
  //    c0: runCodes('S', 12, 9) -> K,Q,J,10 (4)
  //    c1: runCodes('S', 12, 9) -> K,Q,J,10 (4)
  //    c2: ['S9'] (1)
  //    c3: ['S9'] (1)
  //    c4: ['S8'] (1)
  //    c5: ['S8'] (1)
  //    c6: ['S7'] (1)
  //    c7: ['S7', 'S6'] (2)
  //    c8: ['S6'] (1)
  //    c9: [] (0)
  //  Total tableau = 16 cards (2 each of K,Q,J,10,9,8,7,6). Stock = 10 cards (2 each of 5,4,3,2,A).
  //  Solution:
  //    1. '7:1>9' -> c9=[S6] (fills empty col 9, unlocks Deal!)
  //    2. 'D' -> stock deals [S5,S5,S4,S4,S3,S3,S2,S2,SA,SA] onto c0..c9:
  //       c0=[K,Q,J,10,5], c1=[K,Q,J,10,5], c2=[9,4], c3=[9,4], c4=[8,3], c5=[8,3], c6=[7,2], c7=[7,2], c8=[6,A], c9=[6,A]
  //    Wait: can you even untangle that cleanly?
  //    Let's trace! After dealing, swap via 1 empty column? No, put c0..c9 in a super clean sequence where we stack both K..A suits in 16 steps:
  //    Wait: on tableau c0 has K,Q,J,10, c2 has 9! We should put stock so S5/S4/S3/S2/A land smoothly!
  //    Actually in 'c0..c9' right after 'D', c0=[K,Q,J,10,5], c2=[9,4], c4=[8,3], c6=[7,2], c8=[6,A]!
  //    Oh! Wait: 5->4->3->2->A IS ALREADY ORDERLY right across c0,c2,c4,c6,c8 (and mirror c1,c3,c5,c7,c9)!
  //    Wait:
  //    Move 3: '8:1>6' (c8 A onto c6 2 -> c6=[7,2,A], wait no c8 has A on 6 -> move c6's 2 onto c4's 3? -> c4=[8,3,2])
  //    Move '2:1>0' (4 onto 5 -> c0=[K..10, 5,4])
  //    Move '4:1>0' (3 onto 4 -> c0=[K..10, 5,4,3])
  //    Move '6:1>0' (2 onto 3 -> c0=[K..10, 5,4,3,2])
  //    Move '8:1>0' (A onto 2 -> c0=[K..10, 5..A]! And c8=[6]!)
  //    Move '3:1>1', '5:1>1', '7:1>1', '9:1>1' -> c1=[K..10, 5..A]!
  //    Wait now c2=[9], c3=[9], c4=[8], c5=[8], c6=[7], c7=[7], c8=[6], c9=[6]!
  //    Build on c2 and c3: '4:0>2'(8), '6:0>2'(7), '8:0>2'(6) -> c2=[9,8,7,6]! And c4,c6,c8 are EMPTY!
  //    '0:4>4' (park 5..A from c0 to c4!) -> c0=[K..10]!
  //    '2:0>0' (9..6 -> K..10 -> c0=[K..6]!)
  //    '4:0>0' (5..A -> K..6 -> COMPLETS #7!)
  //    '5:0>3'(8), '7:0>3'(7), '9:0>3'(6) -> c3=[9,8,7,6]!
  //    '1:4>5' (park 5..A from c1 to c5!) -> c1=[K..10]!
  //    '3:0>1' (9..6 -> K..10 -> c1=[K..6]!)
  //    '5:0>1' (5..A -> K..6 -> COMPLETS #8 -> WIN!)
  //    OH!! That puzzle is pure GENIUS!! Let's double check `cols` & `solution`:
  PUZZLES[6].cols = [
    runCodes('S', 12, 9), // c0: K,Q,J,10
    runCodes('S', 12, 9), // c1: K,Q,J,10
    ['S9'], ['S9'], ['S8'], ['S8'], ['S7'], ['S7', 'S6'], ['S6'], []
  ];
  PUZZLES[6].stock = [['S5', 'S5', 'S4', 'S4', 'S3', 'S3', 'S2', 'S2', 'SA', 'SA']];
  PUZZLES[6].solution = [
    '7:1>9', 'D',
    '2:1>0', '4:1>0', '6:1>0', '8:1>0',
    '3:1>1', '5:1>1', '7:1>1', '9:1>1',
    '4:0>2', '6:0>2', '8:0>2',
    '0:4>4', '2:0>0', '4:0>0',
    '5:0>3', '7:0>3', '9:0>3',
    '1:4>5', '3:0>1', '5:0>1'
  ];

  function loadPuzzle(puzzleId) {
    const spec = PUZZLES.find(p => p.id === puzzleId);
    if (!spec) throw new Error('Unknown puzzle: ' + puzzleId);
    return buildPuzzleState(spec);
  }

  function exportRecord(state, moveLogTokens) {
    const srcLine = state.puzzleId
      ? `puzzle ${state.puzzleId}`
      : state.dailyKey
        ? `daily ${state.dailyKey}`
        : `deal #${state.seed}`;
    const log = Array.isArray(moveLogTokens) ? moveLogTokens.join(', ') : '';
    return [
      'SPIDER-RECORD v1',
      `Source: ${srcLine}`,
      `Rules: ${encodeRules(state.rules)}`,
      `Moves: ${state.moves}`,
      `Score: ${state.score === 0 ? 0 : state.score}`,
      `Won: ${state.won ? 'true' : 'false'}`,
      `Log: ${log}`
    ].join('\n');
  }

  function parseRecord(text) {
    const raw = String(text || '').replaceAll('\r\n', '\n').trim();
    const lines = raw.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length < 2 || lines[0] !== 'SPIDER-RECORD v1') {
      return { ok: false, error: 'Missing SPIDER-RECORD v1 header' };
    }
    let sourceType = 'deal';
    let seed = 1;
    let puzzleId = null;
    let dailyKey = null;
    let rules = { ...DEFAULT_RULES };
    let moveTokens = [];

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      if (line.startsWith('Source:')) {
        const val = line.slice(7).trim();
        let m;
        if ((m = /^puzzle\s+([a-z0-9-]+)$/i.exec(val))) {
          sourceType = 'puzzle';
          puzzleId = m[1];
          if (!PUZZLES.some(p => p.id === puzzleId)) return { ok: false, error: 'Unknown puzzle ' + puzzleId };
        } else if ((m = /^daily\s+(\d{8})$/i.exec(val))) {
          sourceType = 'daily';
          dailyKey = m[1];
          seed = dailySeedFor(dailyKey);
        } else if ((m = /^deal\s+#?(\d+)$/i.exec(val))) {
          sourceType = 'deal';
          seed = normalizeSeed(m[1]);
        } else {
          return { ok: false, error: 'Invalid Source line' };
        }
      } else if (line.startsWith('Rules:')) {
        const code = line.slice(6).trim();
        if (!/^s[124]\.e[01]\.m[01]$/.test(code)) {
          return { ok: false, error: 'Invalid Rules code' };
        }
        rules = decodeRules(code);
      } else if (line.startsWith('Log:')) {
        const rawLog = line.slice(4).trim();
        if (rawLog) {
          moveTokens = rawLog.split(/[,\s]+/).filter(Boolean);
        }
      }
    }

    let cur;
    try {
      if (sourceType === 'puzzle') {
        cur = loadPuzzle(puzzleId);
        // Preserve puzzle's suit count so conservation always holds, apply compatible toggles
        cur.rules.allowEmptyDeal = rules.allowEmptyDeal;
        cur.rules.scoring = rules.scoring;
        if (cur.rules.scoring === 'moves') cur.score = 0;
      } else {
        cur = dealGame(seed, rules, dailyKey ? { dailyKey } : undefined);
      }
    } catch (err) {
      return { ok: false, error: err.message };
    }

    const deltas = [];
    const moves = [];
    for (let i = 0; i < moveTokens.length; i++) {
      const mv = parseMove(moveTokens[i]);
      if (!mv) return { ok: false, error: `Invalid move token "${moveTokens[i]}" at #${i + 1}` };
      const res = applyMoveInPlace(cur, mv);
      if (!res.ok) return { ok: false, error: `Illegal move "${moveTokens[i]}" at #${i + 1} (${res.reason})` };
      deltas.push(res.delta);
      moves.push(mv);
    }

    return { ok: true, state: cur, moves, deltas, moveTokens, rules: cur.rules, sourceType, seed, puzzleId, dailyKey };
  }

  function validateConservation(state) {
    const seen = new Set();
    let total = 0;
    const checkCard = c => {
      if (!c || !Number.isInteger(c.uid) || c.uid < 0 || c.uid >= TOTAL_CARDS) {
        return 'Invalid card uid';
      }
      if (seen.has(c.uid)) return `Duplicate uid ${c.uid}`;
      seen.add(c.uid);
      if (!Number.isInteger(c.cardId) || c.cardId < 0 || c.cardId > 51) return 'Invalid cardId';
      total++;
      return null;
    };
    for (let c = 0; c < NUM_COLS; c++) {
      for (const card of state.columns[c]) {
        const err = checkCard(card);
        if (err) return { ok: false, error: err };
      }
    }
    for (const batch of state.stock) {
      for (const card of batch) {
        const err = checkCard(card);
        if (err) return { ok: false, error: err };
      }
    }
    for (const set of state.completed) {
      if (!set || set.cards.length !== 13) return { ok: false, error: 'Completed set size != 13' };
      const s = set.suit;
      for (let i = 0; i < 13; i++) {
        const card = set.cards[i];
        const err = checkCard(card);
        if (err) return { ok: false, error: err };
        if (suitOf(card.cardId) !== s || faceOf(card.cardId) !== 12 - i) {
          return { ok: false, error: 'Completed set order invalid' };
        }
      }
    }
    if (total !== TOTAL_CARDS || seen.size !== TOTAL_CARDS) {
      return { ok: false, error: `Expected 104 cards, found ${total}` };
    }
    return { ok: true };
  }

  // Canonical visible state key (for loop detection — strictly hides face-down card identities & stock!)
  function visibleStateKey(state) {
    const colKeys = [];
    for (let c = 0; c < NUM_COLS; c++) {
      const col = state.columns[c];
      let down = 0;
      let up = '';
      for (let i = 0; i < col.length; i++) {
        if (!col[i].faceUp) down++;
        else up += String.fromCharCode(48 + col[i].cardId);
      }
      colKeys.push(down + ':' + up);
    }
    return state.completed.length + '|' + state.stock.length + '|' + colKeys.join(',');
  }

  const api = {
    SUIT_CODES,
    SUIT_SYMBOLS,
    FACE_LABELS,
    NUM_COLS,
    TOTAL_CARDS,
    TARGET_SETS,
    MAX_STOCK_DEALS,
    DEFAULT_RULES,
    suitOf,
    faceOf,
    makeCard,
    cardLabel,
    cardCode,
    parseCard,
    normalizeRules,
    encodeRules,
    decodeRules,
    statsBucketKey,
    dailyKeyNow,
    dailySeedFor,
    normalizeSeed,
    dealGame,
    cloneState,
    totalTableauCards,
    isMovableRun,
    movableStartIndex,
    canDropOn,
    canDeal,
    columnHasCompleteSuit,
    applyMoveInPlace,
    undoDeltaInPlace,
    applyMove,
    listLegalMoves,
    getSmartMove,
    formatMove,
    parseMove,
    PUZZLES,
    loadPuzzle,
    exportRecord,
    parseRecord,
    validateConservation,
    visibleStateKey
  };

  root.SpiderCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
