// Gate 1: Independent Reference Model Differential Verification (Zero shared runtime code)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const Core = createRequire(import.meta.url)('../spider-core.js');

// Independent reference helpers
const refSuit = id => Math.floor(id / 13);
const refFace = id => id % 13;

function refIsSameSuitRun(col, startIdx) {
  if (!col || startIdx < 0 || startIdx >= col.length) return false;
  if (!col[startIdx].faceUp) return false;
  const s = refSuit(col[startIdx].cardId);
  for (let i = startIdx + 1; i < col.length; i++) {
    if (!col[i].faceUp || refSuit(col[i].cardId) !== s || refFace(col[i - 1].cardId) !== refFace(col[i].cardId) + 1) {
      return false;
    }
  }
  return true;
}

function refCanDrop(state, from, startIdx, to) {
  if (state.won || from === to || from < 0 || from > 9 || to < 0 || to > 9) return false;
  if (!refIsSameSuitRun(state.columns[from], startIdx)) return false;
  const dst = state.columns[to];
  if (dst.length === 0) return true;
  return refFace(dst[dst.length - 1].cardId) === refFace(state.columns[from][startIdx].cardId) + 1;
}

function refCanDeal(state) {
  if (state.won || state.stock.length === 0) return false;
  if (!state.rules.allowEmptyDeal && state.columns.some(c => c.length === 0)) {
    const total = state.columns.reduce((acc, c) => acc + c.length, 0);
    if (total >= 10) return false;
  }
  return true;
}

function refApply(state, mv) {
  const s = structuredClone(state);
  if (mv.type === 'deal') {
    if (!refCanDeal(s)) return null;
    const batch = s.stock.pop();
    for (let c = 0; c < batch.length; c++) {
      batch[c].faceUp = true;
      s.columns[c].push(batch[c]);
    }
  } else {
    if (!refCanDrop(s, mv.from, mv.startIdx, mv.to)) return null;
    const moved = s.columns[mv.from].splice(mv.startIdx);
    if (s.columns[mv.from].length > 0 && !s.columns[mv.from][s.columns[mv.from].length - 1].faceUp) {
      s.columns[mv.from][s.columns[mv.from].length - 1].faceUp = true;
    }
    s.columns[mv.to].push(...moved);
  }
  s.moves++;
  if (s.rules.scoring === 'standard') s.score -= 1;

  for (let c = 0; c < 10; c++) {
    const col = s.columns[c];
    while (col.length >= 13) {
      const start = col.length - 13;
      const su = refSuit(col[start].cardId);
      let ok = col[start].faceUp && refFace(col[start].cardId) === 12;
      for (let i = 1; ok && i < 13; i++) {
        ok = col[start + i].faceUp && refSuit(col[start + i].cardId) === su && refFace(col[start + i].cardId) === 12 - i;
      }
      if (!ok) break;
      const cards = col.splice(start, 13);
      if (col.length > 0 && !col[col.length - 1].faceUp) col[col.length - 1].faceUp = true;
      s.completed.push({ suit: su, cards });
      if (s.rules.scoring === 'standard') s.score += 100;
    }
  }
  if (s.completed.length === 8) s.won = true;
  if (Object.is(s.score, -0)) s.score = 0;
  return s;
}

// 1. Verify initial layout counts (left 4 x 6, right 6 x 5 = 54 tableau, 5 x 10 = 50 stock)
for (const suits of [1, 2, 4]) {
  const st = Core.dealGame(42, { suits, allowEmptyDeal: false, scoring: 'standard' });
  assert.deepEqual(st.columns.map(c => c.length), [6, 6, 6, 6, 5, 5, 5, 5, 5, 5]);
  for (const col of st.columns) {
    assert.equal(col[col.length - 1].faceUp, true);
    for (let i = 0; i < col.length - 1; i++) assert.equal(col[i].faceUp, false);
  }
  assert.equal(st.stock.length, 5);
  assert.ok(st.stock.every(b => b.length === 10));
  assert.equal(st.score, 500);
  // Suit multiset check
  const counts = [0, 0, 0, 0];
  for (const col of st.columns) for (const x of col) counts[refSuit(x.cardId)]++;
  for (const b of st.stock) for (const x of b) counts[refSuit(x.cardId)]++;
  if (suits === 1) assert.deepEqual(counts, [0, 0, 0, 104]);
  if (suits === 2) assert.deepEqual(counts, [0, 0, 52, 52]);
  if (suits === 4) assert.deepEqual(counts, [26, 26, 26, 26]);
}

// 2. Empty-column deal rule: >=10 blocked in standard, allowed in relaxed, <10 allowed even in standard!
{
  // Build state with exactly 10 tableau cards and 1 empty col -> BLOCKED in standard
  const base = Core.loadPuzzle('pz07-final-deal-timing');
  assert.equal(Core.totalTableauCards(base), 16);
  assert.equal(Core.canDeal(base).ok, false);
  assert.equal(Core.canDeal(base).reason, 'emptyCol');
  const relaxed = Core.cloneState(base);
  relaxed.rules.allowEmptyDeal = true;
  assert.equal(Core.canDeal(relaxed).ok, true);

  // Synthetic <10 tableau cards with empty col -> ALLOWED even in standard!
  const underTen = Core.cloneState(base);
  underTen.columns[0] = underTen.columns[0].slice(0, 1);
  for (let c = 1; c < 9; c++) underTen.columns[c] = underTen.columns[c].slice(0, 1);
  underTen.columns[9] = [];
  assert.equal(Core.totalTableauCards(underTen), 9);
  assert.equal(Core.canDeal(underTen).ok, true);
  assert.equal(refCanDeal(underTen), true);
}

// 3. Differential fuzz: 60 games x 250 steps across 1/2/4 suits & both deal/scoring modes
let checkedStates = 0;
let checkedMoves = 0;
let seedRng = 1234567;
const nextRand = () => { seedRng = (Math.imul(seedRng, 1664525) + 1013904223) >>> 0; return seedRng; };

for (let g = 0; g < 60; g++) {
  const rules = {
    suits: [1, 2, 4][g % 3],
    allowEmptyDeal: (g & 1) === 1,
    scoring: (g & 2) === 2 ? 'moves' : 'standard'
  };
  let cur = Core.dealGame(g * 97 + 13, rules);
  for (let step = 0; step < 250 && !cur.won; step++) {
    checkedStates++;
    assert.equal(Core.canDeal(cur).ok, refCanDeal(cur));

    // Spot-check random illegal/legal moves against reference
    for (let k = 0; k < 5; k++) {
      const from = nextRand() % 10;
      const to = nextRand() % 10;
      const colLen = cur.columns[from].length;
      const startIdx = colLen ? nextRand() % colLen : 0;
      assert.equal(Core.canDropOn(cur, from, startIdx, to), refCanDrop(cur, from, startIdx, to));
    }

    const mvs = Core.listLegalMoves(cur);
    if (mvs.length === 0) break;
    const mv = mvs[nextRand() % mvs.length];
    const refNext = refApply(cur, mv);
    const prodRes = Core.applyMove(cur, mv);
    assert.equal(prodRes.ok, true);
    assert.ok(refNext !== null);
    assert.equal(prodRes.state.moves, refNext.moves);
    assert.equal(prodRes.state.score, refNext.score);
    assert.equal(Object.is(prodRes.state.score, -0), false);
    assert.equal(prodRes.state.won, refNext.won);
    assert.equal(prodRes.state.completed.length, refNext.completed.length);
    assert.equal(prodRes.state.stock.length, refNext.stock.length);
    for (let c = 0; c < 10; c++) {
      assert.deepEqual(
        prodRes.state.columns[c].map(x => [x.uid, x.cardId, x.faceUp]),
        refNext.columns[c].map(x => [x.uid, x.cardId, x.faceUp])
      );
    }
    cur = prodRes.state;
    checkedMoves++;
  }
}

// 4. Verify terminal lock on won puzzle
const p1 = Core.loadPuzzle('pz01-first-flush');
const w1 = Core.applyMove(p1, Core.parseMove('1:0>0'));
assert.equal(w1.ok, true);
assert.equal(w1.state.won, true);
assert.equal(w1.state.completed.length, 8);
assert.equal(Core.listLegalMoves(w1.state).length, 0);
assert.equal(Core.canDeal(w1.state).ok, false);
assert.equal(Core.applyMove(w1.state, { type: 'deal' }).ok, false);

console.log(`PASS differential: 60 games (1/2/4 suits), ${checkedStates} states, ${checkedMoves} moves, deal/scoring/won-lock 100% matched reference`);
