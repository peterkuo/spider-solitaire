// Gate 2: Property-Based Invariants (104-card conservation, Undo/Forward symmetry, AI Visibility Isolation)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Core = require('../spider-core.js');
const AI = require('../spider-ai.js');

function snapshotSig(s) {
  return JSON.stringify({
    cols: s.columns.map(c => c.map(x => [x.uid, x.cardId, x.faceUp])),
    stock: s.stock.map(b => b.map(x => [x.uid, x.cardId, x.faceUp])),
    comp: s.completed.map(set => [set.suit, set.cards.map(x => [x.uid, x.cardId, x.faceUp])]),
    moves: s.moves,
    score: s.score,
    won: s.won
  });
}

// 1. All 10 curated puzzles: conserved 104 cards + exact solution wins + undo back to start!
for (const pz of Core.PUZZLES) {
  const st = Core.loadPuzzle(pz.id);
  assert.equal(Core.validateConservation(st).ok, true, `${pz.id} initial conservation`);
  const initSig = snapshotSig(st);
  const deltas = [];
  for (let i = 0; i < pz.solution.length; i++) {
    const mv = Core.parseMove(pz.solution[i]);
    assert.ok(mv, `${pz.id} bad token ${pz.solution[i]}`);
    const r = Core.applyMoveInPlace(st, mv);
    assert.equal(r.ok, true, `${pz.id} move ${i} failed: ${r.reason}`);
    deltas.push(r.delta);
    assert.equal(Core.validateConservation(st).ok, true, `${pz.id} conservation at step ${i}`);
    if (i < pz.solution.length - 1) assert.equal(st.won, false, `${pz.id} won prematurely at step ${i}`);
  }
  assert.equal(st.won, true, `${pz.id} must end won`);
  assert.equal(st.completed.length, 8);
  const endSig = snapshotSig(st);

  // Full Undo back to exact initial snapshot (uid + faceUp + score + stock + completed!)
  for (let i = deltas.length - 1; i >= 0; i--) {
    assert.equal(Core.undoDeltaInPlace(st, deltas[i]), true);
    assert.equal(Core.validateConservation(st).ok, true);
  }
  assert.equal(snapshotSig(st), initSig, `${pz.id} undo mismatch`);

  // Full Forward replay back to exact winning snapshot
  for (let i = 0; i < pz.solution.length; i++) {
    const r = Core.applyMoveInPlace(st, Core.parseMove(pz.solution[i]));
    assert.equal(r.ok, true);
  }
  assert.equal(snapshotSig(st), endSig, `${pz.id} forward mismatch`);
}

// 2. 200 random games: 104-card conservation + exact undo/forward roundtrip
let rng = 987654321;
const rnd = () => { rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0; return rng; };

for (let g = 0; g < 200; g++) {
  const rules = { suits: [1, 2, 4][g % 3], allowEmptyDeal: (g % 2) === 0, scoring: (g % 3) === 0 ? 'moves' : 'standard' };
  const st = Core.dealGame(g * 43 + 11, rules);
  assert.equal(Core.validateConservation(st).ok, true);
  const initSig = snapshotSig(st);
  const deltas = [];
  const moves = [];
  for (let step = 0; step < 60 && !st.won; step++) {
    const mvs = Core.listLegalMoves(st);
    if (!mvs.length) break;
    const mv = mvs[rnd() % mvs.length];
    const r = Core.applyMoveInPlace(st, mv);
    assert.equal(r.ok, true);
    assert.equal(Core.validateConservation(st).ok, true);
    deltas.push(r.delta);
    moves.push(mv);
  }
  const midSig = snapshotSig(st);
  for (let i = deltas.length - 1; i >= 0; i--) {
    Core.undoDeltaInPlace(st, deltas[i]);
    assert.equal(Core.validateConservation(st).ok, true);
  }
  assert.equal(snapshotSig(st), initSig, `Game ${g} undo did not restore initial state`);
  for (const mv of moves) {
    assert.equal(Core.applyMoveInPlace(st, mv).ok, true);
  }
  assert.equal(snapshotSig(st), midSig, `Game ${g} forward did not restore mid state`);
}

// 3. STRICT AI Visibility Isolation Test (Anti-Cheat Proof!)
// Mutate EVERY face-down card identity AND EVERY stock card identity -> AI choice & score MUST BE 100% IDENTICAL!
for (let seed = 1; seed <= 15; seed++) {
  const rules = { suits: [1, 2, 4][seed % 3], allowEmptyDeal: false, scoring: 'standard' };
  const stA = Core.dealGame(seed * 91 + 5, rules);
  const stB = Core.cloneState(stA);

  // Scramble every face-down card and every stock card in stB
  let flipVal = 0;
  for (const col of stB.columns) {
    for (const c of col) {
      if (!c.faceUp) c.cardId = (flipVal++ * 7 + 3) % 52;
    }
  }
  for (const batch of stB.stock) {
    for (const c of batch) {
      c.cardId = (flipVal++ * 11 + 17) % 52;
    }
  }

  for (const lv of [1, 2, 3, 4, 5, 6]) {
    const resA = AI.chooseMove(stA, lv, new Set());
    const resB = AI.chooseMove(stB, lv, new Set());
    assert.deepEqual(resA.move, resB.move, `AI Lv${lv} seed ${seed} leaked hidden card!`);
    assert.equal(resA.evalScore, resB.evalScore, `AI Lv${lv} seed ${seed} evalScore leaked hidden card!`);
    assert.equal(resA.status, resB.status);
  }
}

// 4. Reject same-suit vs mixed-suit multi-card drag violations
{
  const twoSuit = Core.dealGame(7, { suits: 2, allowEmptyDeal: false, scoring: 'standard' });
  const testState = Core.cloneState(twoSuit);
  testState.columns[0] = [
    { uid: 0, cardId: Core.parseCard('H10'), faceUp: true },
    { uid: 1, cardId: Core.parseCard('S9'), faceUp: true }
  ];
  testState.columns[1] = [{ uid: 2, cardId: Core.parseCard('SJ'), faceUp: true }];
  assert.equal(Core.isMovableRun(testState.columns[0], 0), false, 'Mixed suit run must NOT be movable together');
  assert.equal(Core.canDropOn(testState, 0, 0, 1), false, 'Cannot drag mixed suit H10-S9');
  assert.equal(Core.isMovableRun(testState.columns[0], 1), true, 'Single top card S9 is movable');
}

// 5. Verify no -0 anywhere in standard/moves scoring
{
  const s = Core.dealGame(1, { suits: 1, allowEmptyDeal: false, scoring: 'moves' });
  assert.equal(Object.is(s.score, -0), false);
  const mv = Core.listLegalMoves(s)[0];
  const r = Core.applyMove(s, mv);
  assert.equal(Object.is(r.state.score, -0), false);
}

console.log('PASS properties: 10/10 puzzles solved & conserved, 200 random games 104-card conservation + Undo/Forward exact, AI L1-L6 zero hidden-card leakage (15 deals x 6 levels), mixed-run drag blocked, zero -0');
