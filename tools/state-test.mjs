// 1,000-game headless state-machine & invariant stress test for spider-solitaire.
// Exercises shared-invariants.mjs (idempotent reqId, stale seq drop, controllerEpoch switch,
// pure JSON serialization roundtrip, AI visibility isolation, 104-card & suit-count conservation,
// Undo/Forward delta symmetry, SPIDER-RECORD v1 roundtrip, non-integer guards, heap stability).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { Invariants, runStressTest } from '../../webapp-kit/tools/shared-invariants.mjs';

const require = createRequire(import.meta.url);
const Core = require('../spider-core.js');
const AI = require('../spider-ai.js');

// Deterministic PRNG for reproducible move selection.
function hashInt(n) {
  let h = (n ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function expectedSuitCounts(suits) {
  if (suits === 4) return [26, 26, 26, 26];
  if (suits === 2) return [0, 0, 52, 52];
  return [0, 0, 0, 104];
}

function totalCards(coreState) {
  let sum = 0;
  for (const col of coreState.columns) sum += col.length;
  for (const batch of coreState.stock) sum += batch.length;
  for (const set of coreState.completed) sum += set.cards.length;
  return sum;
}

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

// Per-game transient trackers cleared inside adapter.cleanup() (zero cross-game retention).
let currentGameUndo = null;
let currentGameInitial = null;
let currentGameTokens = null;
let currentGamePuzzlePlan = null;
let currentGameIndex = 0;
let currentGameCheckedEnd = false;
let currentGameCheckedAI = false;

// Sanity-check boundary fixes before the 1,000-game run.
{
  const s = Core.dealGame(1, { suits: 1, allowEmptyDeal: false, scoring: 'standard' });
  assert.equal(Core.isMovableRun(s.columns[0], NaN), false);
  assert.equal(Core.isMovableRun(s.columns[0], null), false);
  assert.equal(Core.isMovableRun(s.columns[0], 0.5), false);
  assert.equal(Core.canDropOn(s, 0, NaN, 1), false);
  assert.equal(Core.canDropOn(s, null, 0, 1), false);
  assert.equal(Core.canDropOn(s, 0, 0.5, 1), false);
  assert.equal(Core.canDropOn(s, 0, 5, false), false);
  assert.equal(Core.applyMoveInPlace(s, null).reason, 'unknownMove');

  // Verify puzzle moves-only record resets score to 0 cleanly.
  const pz = Core.loadPuzzle('pz01-first-flush');
  pz.rules.scoring = 'moves';
  pz.score = 0;
  const rec = Core.exportRecord(pz, []);
  const parsed = Core.parseRecord(rec);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.state.rules.scoring, 'moves');
  assert.equal(parsed.state.score, 0);
  assert.equal(Object.is(parsed.state.score, -0), false);

  // Verify visibleStateOf respects stockCount when stock array is emptied (KNOWN_BUGS #14).
  const stripped = { ...s, stock: [], stockCount: 3 };
  assert.equal(AI.visibleStateOf(stripped).dealsLeft, 3);
}

const adapter = {
  createGame(seed) {
    const idx = currentGameIndex++;
    const isPuzzle = (idx % 10) === 0;
    let core;
    if (isPuzzle) {
      const pz = Core.PUZZLES[(idx / 10) % Core.PUZZLES.length];
      core = Core.loadPuzzle(pz.id);
      if ((idx / 10) % 2 === 1) {
        core.rules.scoring = 'moves';
        core.score = 0;
      }
      currentGamePuzzlePlan = pz.solution.slice();
    } else {
      const rules = {
        suits: [1, 2, 4][idx % 3],
        allowEmptyDeal: (idx % 2) === 0,
        scoring: (idx % 5) === 0 ? 'moves' : 'standard'
      };
      core = Core.dealGame(seed, rules);
      currentGamePuzzlePlan = null;
    }

    currentGameInitial = Core.cloneState(core);
    currentGameUndo = [];
    currentGameTokens = [];
    currentGameCheckedEnd = false;
    currentGameCheckedAI = false;

    return {
      core,
      phase: core.won ? 'ended' : 'playing',
      seq: 0,
      controllerEpoch: 0,
      seenReqIds: [],
      isRoundActive: !core.won,
      maxMoves: isPuzzle ? 40 : 80
    };
  },

  getTotalResources(state) {
    return totalCards(state.core);
  },

  isGameOver(state) {
    if (state.core.won) return true;
    if (state.core.moves >= state.maxMoves) return true;
    if (Core.listLegalMoves(state.core).length === 0 && !Core.canDeal(state.core).ok) return true;
    return false;
  },

  getCurrentActor() {
    return 0;
  },

  generateRandomAction(state, _actorId, rngSeed) {
    if (currentGamePuzzlePlan && state.core.moves < currentGamePuzzlePlan.length) {
      const mv = Core.parseMove(currentGamePuzzlePlan[state.core.moves]);
      if (mv) return { move: mv };
    }
    const moves = Core.listLegalMoves(state.core);
    if (moves.length === 0) return { move: { type: 'noop' } };
    const r = hashInt(rngSeed);
    // Mix smart moves, stock deals, and random legal moves for broad coverage.
    if ((r % 5) === 0 && Core.canDeal(state.core).ok) {
      return { move: { type: 'deal' } };
    }
    if ((r % 3) === 0) {
      for (let c = 0; c < Core.NUM_COLS; c++) {
        const col = state.core.columns[c];
        const minIdx = Core.movableStartIndex(col);
        if (minIdx >= 0 && minIdx < col.length) {
          const smart = Core.getSmartMove(state.core, c, minIdx);
          if (smart) return { move: smart };
        }
      }
    }
    return { move: moves[r % moves.length] };
  },

  applyAction(state, action) {
    // Idempotency, stale seq, and controllerEpoch checks run BEFORE terminal checks (KNOWN_BUGS #15).
    if (action && action.reqId && state.seenReqIds.includes(action.reqId)) {
      return state;
    }
    if (action && typeof action.seq === 'number' && action.seq < state.seq) {
      return state;
    }
    if (action && typeof action.controllerEpoch === 'number' && action.controllerEpoch < state.controllerEpoch) {
      return state;
    }
    if (state.core.won || !action || !action.move || action.move.type === 'noop') {
      return state;
    }

    const res = Core.applyMove(state.core, action.move);
    if (!res.ok) return state;

    if (currentGameUndo) currentGameUndo.push(res.delta);
    if (currentGameTokens) currentGameTokens.push(Core.formatMove(action.move));

    const seen = state.seenReqIds.length >= 64 ? state.seenReqIds.slice(-63) : state.seenReqIds.slice();
    if (action.reqId) seen.push(action.reqId);

    const nextState = {
      ...state,
      core: res.state,
      phase: res.state.won ? 'ended' : 'playing',
      seq: state.seq + 1,
      seenReqIds: seen,
      isRoundActive: !res.state.won
    };
    if (adapter.isGameOver(nextState)) {
      nextState.isRoundActive = false;
    }
    return nextState;
  },

  simulateReconnectTakeover(state) {
    return { ...state, controllerEpoch: state.controllerEpoch + 1 };
  },

  serialize(state) {
    return JSON.stringify(state);
  },

  deserialize(raw) {
    return JSON.parse(raw);
  },

  sanitizeStateForPlayer(state) {
    // Real information isolation filter used by SpiderAI.
    return AI.visibleStateOf(state.core);
  },

  deriveUIState(state) {
    // Pure read-only UI derivation (must never mutate core state).
    return {
      scoreText: state.core.rules.scoring === 'moves' ? '—' : String(state.core.score),
      moves: state.core.moves,
      sets: `${state.core.completed.length}/8`,
      dealsLeft: state.core.stock.length,
      canDeal: Core.canDeal(state.core).ok,
      colLengths: state.core.columns.map(c => c.length)
    };
  },

  checkCustomInvariants(state) {
    const core = state.core;
    assert.equal(core.columns.length, Core.NUM_COLS, 'Must always have 10 columns');
    for (const batch of core.stock) {
      assert.equal(batch.length, Core.NUM_COLS, 'Each stock batch must hold 10 cards');
    }
    const cons = Core.validateConservation(core);
    assert.equal(cons.ok, true, cons.error);
    assert.equal(Number.isInteger(core.score), true, 'Score must be integer');
    assert.equal(Object.is(core.score, -0), false, 'Score must never be -0');
    assert.equal(Number.isInteger(core.moves) && core.moves >= 0, true, 'Moves must be non-negative int');
    if (core.rules.scoring === 'moves') {
      assert.equal(core.score, 0, 'Moves-only mode score must stay 0');
    }

    // Verify suit counts match declared variant.
    const counts = [0, 0, 0, 0];
    for (const col of core.columns) for (const c of col) counts[Core.suitOf(c.cardId)]++;
    for (const b of core.stock) for (const c of b) counts[Core.suitOf(c.cardId)]++;
    for (const set of core.completed) for (const c of set.cards) counts[Core.suitOf(c.cardId)]++;
    assert.deepEqual(counts, expectedSuitCounts(core.rules.suits), 'Suit distribution mismatch');

    // Deep check AI visibleStateOf strips uid, seed, stock, and face-down cardId.
    if (core.moves % 5 === 0) {
      const vis = AI.visibleStateOf(core);
      assert.equal('seed' in vis, false);
      assert.equal('stock' in vis, false);
      assert.equal('puzzleId' in vis, false);
      assert.equal('dailyKey' in vis, false);
      for (const col of vis.columns) {
        for (const c of col) {
          assert.equal('uid' in c, false, 'visibleStateOf leaked card uid');
          if (!c.faceUp) assert.equal(c.cardId, -1, 'visibleStateOf leaked face-down cardId');
        }
      }
    }

    // Spot-check AI Lv.6 legality & zero hidden-card leakage every 50 games (at move 1).
    if (!currentGameCheckedAI && (currentGameIndex - 1) % 50 === 0 && core.moves === 1 && !core.won) {
      currentGameCheckedAI = true;
      const alt = Core.cloneState(core);
      let k = 0;
      for (const col of alt.columns) for (const c of col) if (!c.faceUp) c.cardId = (k++ * 7 + 3) % 52;
      for (const b of alt.stock) for (const c of b) c.cardId = (k++ * 11 + 5) % 52;
      const rA = AI.chooseMove(core, 6, new Set());
      const rB = AI.chooseMove(alt, 6, new Set());
      assert.deepEqual(rA.move, rB.move, 'AI Lv.6 leaked hidden card');
      assert.equal(rA.evalScore, rB.evalScore, 'AI Lv.6 evalScore leaked hidden card');
      if (rA.move && rA.move.type === 'move') {
        assert.equal(Core.canDropOn(core, rA.move.from, rA.move.startIdx, rA.move.to), true, 'AI move illegal');
      } else if (rA.move && rA.move.type === 'deal') {
        assert.equal(Core.canDeal(core).ok, true, 'AI deal illegal');
      }
    }

    // End-of-game checks (run once per game).
    if (!currentGameCheckedEnd && adapter.isGameOver(state)) {
      currentGameCheckedEnd = true;
      if (currentGamePuzzlePlan) {
        assert.equal(core.won, true, `Puzzle ${core.puzzleId} failed to finish won`);
        assert.equal(core.completed.length, 8);
      }
      // Verify Undo/Forward symmetry + SPIDER-RECORD v1 roundtrip every 10th game.
      const gIdx = currentGameIndex - 1;
      if (gIdx % 10 === 0 && currentGameUndo && currentGameInitial) {
        const endSig = snapshotSig(core);
        const clone = Core.cloneState(core);
        for (let i = currentGameUndo.length - 1; i >= 0; i--) {
          assert.equal(Core.undoDeltaInPlace(clone, currentGameUndo[i]), true);
        }
        assert.equal(snapshotSig(clone), snapshotSig(currentGameInitial), 'Undo failed to restore initial state');
        for (const tok of currentGameTokens) {
          assert.equal(Core.applyMoveInPlace(clone, Core.parseMove(tok)).ok, true);
        }
        assert.equal(snapshotSig(clone), endSig, 'Forward replay mismatch');

        const rec = Core.exportRecord(core, currentGameTokens);
        const parsed = Core.parseRecord(rec);
        assert.equal(parsed.ok, true, `Record parse failed: ${parsed.error}`);
        assert.equal(parsed.state.moves, core.moves);
        assert.equal(parsed.state.score, core.score);
        assert.equal(parsed.state.won, core.won);
      }
    }
  },

  cleanup() {
    currentGameUndo = null;
    currentGameInitial = null;
    currentGameTokens = null;
    currentGamePuzzlePlan = null;
    currentGameCheckedEnd = false;
    currentGameCheckedAI = false;
    if (globalThis.gc && currentGameIndex % 100 === 0) globalThis.gc();
  }
};

runStressTest(adapter, {
  games: 1000,
  maxActionsPerGame: 120,
  baseSeed: 2026,
  allowedStates: ['playing', 'ended'],
  allowNegativeChips: true,
  maxHeapGrowthMB: 50,
  label: 'spider-solitaire'
});
