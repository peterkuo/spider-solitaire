/*
 * Fair Human-Ceiling Spider Solitaire Hint & Autoplay Engine (Lv.1–Lv.6).
 * STRICT VISIBILITY ISOLATION: never reads face-down card identities or undealt stock cards!
 * Evaluates same-suit cohesion, empty columns, hidden-card exposures, non-descending inversions,
 * empty-column parking/rejoin sequences, smart deal-timing, and transposition-deduped beam search.
 * MIT License (c) 2026 TaiOne.
 */
(function (root) {
  'use strict';

  const Core = typeof module !== 'undefined' && module.exports
    ? require('./spider-core.js')
    : root.SpiderCore;

  const { NUM_COLS, suitOf, faceOf } = Core;

  // Strip ALL hidden information before any AI reasoning.
  function visibleStateOf(state) {
    const columns = state.columns.map(col => col.map(c =>
      c.faceUp ? { cardId: c.cardId, faceUp: true } : { cardId: -1, faceUp: false }
    ));
    return {
      rules: { ...state.rules },
      columns,
      dealsLeft: state.stockCount ?? (state.stock ? state.stock.length : 0),
      completedCount: state.completed ? state.completed.length : 0,
      moves: state.moves || 0,
      won: Boolean(state.won)
    };
  }

  function cloneVis(v) {
    return {
      rules: v.rules,
      columns: v.columns.map(col => col.map(c => ({ cardId: c.cardId, faceUp: c.faceUp }))),
      dealsLeft: v.dealsLeft,
      completedCount: v.completedCount,
      moves: v.moves,
      won: v.won
    };
  }

  // Symmetry-reduced visible key (sorting columns eliminates empty-column permutation waste!)
  function visSymKey(v) {
    const parts = new Array(NUM_COLS);
    for (let c = 0; c < NUM_COLS; c++) {
      const col = v.columns[c];
      let down = 0;
      let up = '';
      for (let i = 0; i < col.length; i++) {
        if (!col[i].faceUp) down++;
        else up += String.fromCharCode(48 + col[i].cardId);
      }
      parts[c] = down + ':' + up;
    }
    parts.sort();
    return v.completedCount + '|' + v.dealsLeft + '|' + parts.join(',');
  }

  function visExactKey(v) {
    const parts = new Array(NUM_COLS);
    for (let c = 0; c < NUM_COLS; c++) {
      const col = v.columns[c];
      let down = 0;
      let up = '';
      for (let i = 0; i < col.length; i++) {
        if (!col[i].faceUp) down++;
        else up += String.fromCharCode(48 + col[i].cardId);
      }
      parts[c] = down + ':' + up;
    }
    return v.completedCount + '|' + v.dealsLeft + '|' + parts.join(',');
  }

  function visMovableStart(col) {
    if (!col.length) return -1;
    let i = col.length - 1;
    if (!col[i].faceUp) return col.length;
    const s = suitOf(col[i].cardId);
    while (i > 0) {
      const prev = col[i - 1];
      const curr = col[i];
      if (!prev.faceUp) break;
      if (suitOf(prev.cardId) !== s) break;
      if (faceOf(prev.cardId) !== faceOf(curr.cardId) + 1) break;
      i--;
    }
    return i;
  }

  function visTotalTableau(v) {
    let sum = 0;
    for (let c = 0; c < NUM_COLS; c++) sum += v.columns[c].length;
    return sum;
  }

  function visDownCount(v) {
    let down = 0;
    for (let c = 0; c < NUM_COLS; c++) {
      const col = v.columns[c];
      for (let i = 0; i < col.length; i++) if (!col[i].faceUp) down++;
    }
    return down;
  }

  function visEmptyCount(v) {
    let e = 0;
    for (let c = 0; c < NUM_COLS; c++) if (v.columns[c].length === 0) e++;
    return e;
  }

  function visCanDeal(v) {
    if (v.won || v.dealsLeft <= 0) return false;
    if (!v.rules.allowEmptyDeal && visEmptyCount(v) > 0 && visTotalTableau(v) >= NUM_COLS) return false;
    return true;
  }

  function listVisMoves(v, allowSplits) {
    if (v.won) return [];
    const moves = [];
    for (let from = 0; from < NUM_COLS; from++) {
      const origin = v.columns[from];
      if (!origin.length) continue;
      const minIdx = visMovableStart(origin);
      if (minIdx >= origin.length) continue;

      const startLow = allowSplits === false ? minIdx : minIdx;
      for (let startIdx = startLow; startIdx < origin.length; startIdx++) {
        if (allowSplits === false && startIdx > minIdx) break;
        const bottom = origin[startIdx];
        const bSuit = suitOf(bottom.cardId);
        const bFace = faceOf(bottom.cardId);
        const isSplit = startIdx > minIdx;
        let sawEmpty = false;

        // Check whether moving onto a different-suit equal parent is pure pointlessness
        const hasParentAbove = startIdx > 0 && origin[startIdx - 1].faceUp &&
          faceOf(origin[startIdx - 1].cardId) === bFace + 1;
        const sameSuitAbove = hasParentAbove && suitOf(origin[startIdx - 1].cardId) === bSuit;

        for (let to = 0; to < NUM_COLS; to++) {
          if (to === from) continue;
          const target = v.columns[to];
          if (target.length === 0) {
            if (sawEmpty || startIdx === 0) continue;
            // Don't bother splitting a same-suit run just to drop part into empty col unless doing lookahead
            if (isSplit && allowSplits === false) continue;
            moves.push({ type: 'move', from, startIdx, to });
            sawEmpty = true;
          } else {
            const top = target[target.length - 1];
            if (!top.faceUp) continue;
            if (faceOf(top.cardId) !== bFace + 1) continue;
            const sameTarget = suitOf(top.cardId) === bSuit;
            // Avoid strictly lateral pointless transfer (off-suit parent -> off-suit parent with no exposure)
            if (isSplit && !sameTarget) continue;
            // Avoid breaking a same-suit link onto an off-suit card at low lookahead
            if (sameSuitAbove && !sameTarget && allowSplits === false) continue;
            moves.push({ type: 'move', from, startIdx, to });
          }
        }
      }
    }
    return moves;
  }

  function applyVisMove(v, mv) {
    const next = cloneVis(v);
    const origin = next.columns[mv.from];
    const moving = origin.splice(mv.startIdx);
    let revealedUnknown = false;
    // STRICT: keep newly exposed face-down card completely unknown (cardId: -1)!
    if (origin.length > 0 && !origin[origin.length - 1].faceUp) {
      revealedUnknown = true;
    }
    const dest = next.columns[mv.to];
    dest.push(...moving);
    next.moves += 1;

    let completedNow = 0;
    while (dest.length >= 13) {
      const start = dest.length - 13;
      if (!dest[start].faceUp || faceOf(dest[start].cardId) !== 12) break;
      const s = suitOf(dest[start].cardId);
      let ok = true;
      for (let i = 1; i < 13; i++) {
        if (!dest[start + i].faceUp || suitOf(dest[start + i].cardId) !== s || faceOf(dest[start + i].cardId) !== 12 - i) {
          ok = false;
          break;
        }
      }
      if (!ok) break;
      dest.splice(start, 13);
      next.completedCount += 1;
      completedNow += 1;
      if (dest.length > 0 && !dest[dest.length - 1].faceUp) {
        revealedUnknown = true;
      }
    }
    if (next.completedCount >= 8) next.won = true;
    return { state: next, revealedUnknown, completedNow };
  }

  // Deep Spider positional heuristic (fair: zero hidden card knowledge)
  function evaluateVisible(v, revealedCount) {
    if (v.won) return 1e8 - v.moves;

    let score = v.completedCount * 80000 + (revealedCount || 0) * 650;
    let emptyCols = 0;
    let downCards = 0;
    let sameSuitLinks = 0;
    let mixedBreaks = 0;
    let nonDescBreaks = 0;
    let runScore = 0;
    let cleanCols = 0;
    let buriedHighBlock = 0;
    let unrevealedTops = 0;

    for (let c = 0; c < NUM_COLS; c++) {
      const col = v.columns[c];
      const len = col.length;
      if (len === 0) {
        emptyCols++;
        continue;
      }

      let curSameRun = 0;
      let colDown = 0;
      let colBreaks = 0;

      for (let i = 0; i < len; i++) {
        const card = col[i];
        if (!card.faceUp) {
          colDown++;
          downCards++;
          if (i === len - 1) unrevealedTops++;
          continue;
        }
        const cf = faceOf(card.cardId);
        const cs = suitOf(card.cardId);

        if (i === 0) {
          curSameRun = 1;
          if (cf === 12) score += 70; // King rooted cleanly on empty col
          else score += (12 - cf) * -4; // Prefer high cards at root
          continue;
        }
        const prev = col[i - 1];
        if (!prev.faceUp) {
          curSameRun = 1;
          continue;
        }
        const pf = faceOf(prev.cardId);
        const ps = suitOf(prev.cardId);

        if (pf === cf + 1 && ps === cs) {
          sameSuitLinks++;
          curSameRun++;
          runScore += curSameRun * 14;
        } else {
          curSameRun = 1;
          colBreaks++;
          if (pf === cf + 1) {
            mixedBreaks++;
          } else {
            nonDescBreaks++;
            // Huge penalty for burying a lower card under a higher card with a gap
            if (cf > pf) buriedHighBlock += (cf - pf) * 8 + 30;
            else buriedHighBlock += (pf - cf) * 4;
          }
        }
      }

      // Fewer face-down cards = closer to empty column!
      if (colDown === 0) {
        if (colBreaks === 0) cleanCols++;
        if (len <= 3) score += (4 - len) * 28;
      } else {
        // Prioritize peeling thinner columns with fewest face-up blockers
        const upCount = len - colDown;
        score -= colDown * 2;
        if (upCount === 1) score += 16;
      }
    }

    // Empty columns are Spider's #1 strategic resource!
    const emptyBonus = emptyCols === 0 ? 0
      : emptyCols === 1 ? 520
      : emptyCols === 2 ? 980
      : emptyCols === 3 ? 1360
      : 1360 + (emptyCols - 3) * 300;

    score += emptyBonus;
    score += unrevealedTops * 450;
    score -= downCards * 260;
    score += sameSuitLinks * 120;
    score += runScore;
    score += cleanCols * 36;
    score -= mixedBreaks * 68;
    score -= nonDescBreaks * 155;
    score -= buriedHighBlock;

    return score;
  }

  function seededPick(seed, list) {
    if (!list.length) return null;
    const h = Math.imul((seed ^ 0x9e3779b9) >>> 0, 2654435761) >>> 0;
    return list[h % list.length];
  }

  function chooseFillEmptyMove(v, scored) {
    // When stock deal is blocked by an empty column, fill it using the move that loses the LEAST value
    // (prefer moving a whole non-run single card or highest rootless card rather than breaking a long run).
    const fillers = scored.filter(s =>
      s.move.type === 'move' && v.columns[s.move.to].length === 0
    );
    if (fillers.length === 0) return scored[0] || null;
    fillers.sort((a, b) => {
      const lenA = v.columns[a.move.from].length - a.move.startIdx;
      const lenB = v.columns[b.move.from].length - b.move.startIdx;
      const revDiff = (b.revealed ? 1 : 0) - (a.revealed ? 1 : 0);
      if (revDiff !== 0) return revDiff;
      const scoreDiff = b.rawScore - a.rawScore;
      if (Math.abs(scoreDiff) > 40) return scoreDiff;
      return lenA - lenB;
    });
    return fillers[0];
  }

  function chooseMove(state, levelInput, visitedKeys, opts) {
    const level = Math.max(1, Math.min(6, Math.round(Number(levelInput) || 6)));
    const v = visibleStateOf(state);
    if (v.won) return { move: null, evalScore: 1e8, status: 'won', topMoves: [], nodes: 0 };

    const visited = visitedKeys instanceof Set ? visitedKeys : new Set();
    const dealAllowed = visCanDeal(v);
    const allowSplits = level >= 4;
    const rawMoves = listVisMoves(v, allowSplits);

    if (rawMoves.length === 0 && !dealAllowed) {
      return { move: null, evalScore: evaluateVisible(v, 0), status: 'deadlock', topMoves: [], nodes: 0 };
    }

    const baseEval = evaluateVisible(v, 0);
    const rngSeed = (opts?.rngSeed != null ? opts.rngSeed : (state.moves * 131 + (state.seed || 1))) >>> 0;
    let nodes = 0;

    // 1-ply scoring for every legal move
    const scored = [];
    for (const mv of rawMoves) {
      const res = applyVisMove(v, mv);
      nodes++;
      const sKey = visSymKey(res.state);
      const eKey = visExactKey(res.state);
      const isLoop = visited.has(eKey);
      const rawScore = evaluateVisible(res.state, res.revealedUnknown ? 1 : 0);
      const effScore = isLoop ? rawScore - 50000 : rawScore;
      scored.push({
        move: mv,
        state: res.state,
        symKey: sKey,
        exactKey: eKey,
        rawScore,
        score: effScore,
        gain: rawScore - baseEval,
        revealed: res.revealedUnknown,
        completedNow: res.completedNow,
        isLoop
      });
    }
    scored.sort((a, b) => b.score - a.score);

    const needFillToDeal = !dealAllowed && v.dealsLeft > 0 && !v.rules.allowEmptyDeal &&
      visEmptyCount(v) > 0 && visTotalTableau(v) >= NUM_COLS;

    function buildResult(bestItem, list, statusHint) {
      const top = list.slice(0, 3).map(it => ({
        move: it.move,
        score: Math.round(it.score),
        tag: it.move.type === 'deal' ? 'deal'
          : it.completedNow > 0 ? 'complete'
          : it.revealed ? 'flip'
          : it.gain > 0 ? 'best' : 'alt'
      }));
      return {
        move: bestItem ? bestItem.move : null,
        evalScore: bestItem ? Math.round(bestItem.score) : Math.round(baseEval),
        status: statusHint || (bestItem ? 'ok' : 'deadlock'),
        topMoves: top,
        nodes
      };
    }

    const winNow = scored.find(s => s.state.won);
    if (winNow) return buildResult(winNow, scored, 'won');

    // ---------------- Lv.1: Novice ----------------
    // Picks arbitrary legal moves and frequently deals before clearing available merges.
    if (level === 1) {
      const nonLoop = scored.filter(s => !s.isLoop);
      if (dealAllowed && (nonLoop.length === 0 || (rngSeed % 4 === 0))) {
        const d = { move: { type: 'deal' }, score: baseEval, gain: 0 };
        return buildResult(d, [d, ...nonLoop], 'ok');
      }
      const pool = nonLoop.length ? nonLoop : scored;
      const pick = seededPick(rngSeed, pool) || (dealAllowed ? { move: { type: 'deal' }, score: baseEval, gain: 0 } : null);
      return buildResult(pick, pick ? [pick, ...pool.filter(p => p !== pick).slice(0, 2)] : [], pick ? 'ok' : 'deadlock');
    }

    // ---------------- Lv.2: Casual ----------------
    // Sees suit completions; otherwise mixes 1-ply top choices with suboptimal choices and deals slightly early.
    if (level === 2) {
      const nonLoop = scored.filter(s => !s.isLoop);
      if (nonLoop.length && nonLoop[0].completedNow > 0) {
        return buildResult(nonLoop[0], nonLoop, 'ok');
      }
      const pickRandomly = (rngSeed % 10) < 6; // 60% noisy choice
      if (dealAllowed && (nonLoop.length === 0 || (pickRandomly && nonLoop[0].gain < 360))) {
        const d = { move: { type: 'deal' }, score: baseEval + 5, gain: 5 };
        return buildResult(d, [d, ...nonLoop], 'ok');
      }
      if (nonLoop.length) {
        const pick = pickRandomly
          ? seededPick(rngSeed + 17, nonLoop.slice(0, Math.min(10, nonLoop.length)))
          : nonLoop[0];
        if (pick) return buildResult(pick, [pick, ...nonLoop.filter(p => p !== pick)], 'ok');
      }
      if (needFillToDeal && scored.length) {
        const f = chooseFillEmptyMove(v, nonLoop.length ? nonLoop : scored);
        if (f) return buildResult(f, [f, ...nonLoop], 'ok');
      }
      if (dealAllowed) return buildResult({ move: { type: 'deal' }, score: baseEval, gain: 0 }, [{ move: { type: 'deal' }, score: baseEval, gain: 0 }], 'ok');
      return buildResult(null, [], 'deadlock');
    }

    // ---------------- Lv.3: Club ----------------
    // Deterministic 1-ply heuristic (no lookahead, no splitting runs, avoids bad loops).
    if (level === 3) {
      const nonLoop = scored.filter(s => !s.isLoop);
      const improving = nonLoop.filter(s => s.completedNow > 0 || s.revealed || s.gain > 0);
      if (improving.length) {
        return buildResult(improving[0], improving.concat(nonLoop.filter(s => !improving.includes(s))), 'ok');
      }
      if (dealAllowed) {
        const d = { move: { type: 'deal' }, score: baseEval + 5, gain: 5 };
        return buildResult(d, [d, ...nonLoop], 'ok');
      }
      if (needFillToDeal && nonLoop.length) {
        const f = chooseFillEmptyMove(v, nonLoop);
        if (f) return buildResult(f, [f, ...nonLoop], 'ok');
      }
      // Without stock, only take neutral/mildly-negative non-loop moves to keep looking for outs
      const mild = nonLoop.filter(s => s.gain >= -180);
      if (mild.length) return buildResult(mild[0], mild, 'ok');
      return buildResult(null, nonLoop.slice(0, 3), v.dealsLeft === 0 ? 'deadlock' : 'stuck');
    }

    // ---------------- Lv.4–Lv.6: Multi-Ply Symmetry-Reduced Beam Search ----------------
    const cfg = level === 4
      ? { depth: 3, width: 14, branch: 8, maxNodes: 260 }
      : level === 5
        ? { depth: 5, width: 26, branch: 12, maxNodes: 900 }
        : { depth: 8, width: 42, branch: 15, maxNodes: 2200 };

    // Endgame boost for Lv.6: when all cards are face-up and stock is empty, expand deeper!
    const allOpenNoStock = v.dealsLeft === 0 && visDownCount(v) === 0;
    const effDepth = (level === 6 && allOpenNoStock) ? 14 : cfg.depth;
    const effMaxNodes = (level === 6 && allOpenNoStock) ? 4500 : cfg.maxNodes;

    // Preserve un-visited moves first, deduplicate symmetric starting outcomes only within internal nodes
    const rootCandidates = scored.filter(s => !s.isLoop).slice(0, cfg.branch);
    const seen = new Set([visSymKey(v)]);
    const bestByRoot = new Map();
    let beam = [];

    for (let i = 0; i < rootCandidates.length; i++) {
      const rc = rootCandidates[i];
      bestByRoot.set(i, {
        item: rc,
        bestScore: rc.rawScore,
        maxReveal: rc.revealed ? 1 : 0,
        maxComp: rc.completedNow,
        won: rc.state.won,
        dist: 1
      });
      seen.add(rc.symKey);
      if (!rc.revealed && !rc.state.won) {
        beam.push({
          rootIdx: i,
          state: rc.state,
          revSoFar: 0,
          compSoFar: rc.completedNow,
          evalScore: rc.rawScore
        });
      }
    }

    let wonFound = false;
    for (let d = 2; d <= effDepth && beam.length > 0 && nodes < effMaxNodes && !wonFound; d++) {
      const nextBeam = [];
      for (const node of beam) {
        if (nodes >= effMaxNodes) break;
        const mvs = listVisMoves(node.state, true);
        const children = [];
        for (const mv of mvs) {
          const res = applyVisMove(node.state, mv);
          nodes++;
          if (nodes >= effMaxNodes) break;
          const sk = visSymKey(res.state);
          if (seen.has(sk)) continue;
          const ek = visExactKey(res.state);
          if (visited.has(ek)) continue;
          const totRev = node.revSoFar + (res.revealedUnknown ? 1 : 0);
          const totComp = node.compSoFar + res.completedNow;
          const sc = res.state.won
            ? 1e8 - res.state.moves
            : evaluateVisible(res.state, totRev) - d * 12;
          children.push({ state: res.state, symKey: sk, score: sc, revealed: res.revealedUnknown, totRev, totComp, won: res.state.won });
          if (res.state.won) { wonFound = true; break; }
        }
        children.sort((a, b) => b.score - a.score);
        const keep = Math.min(children.length, level === 6 ? 10 : 7);
        for (let ci = 0; ci < keep; ci++) {
          const ch = children[ci];
          seen.add(ch.symKey);
          const entry = bestByRoot.get(node.rootIdx);
          if (ch.won || ch.score > entry.bestScore) {
            entry.bestScore = ch.won ? Math.max(entry.bestScore, 1e8 - ch.state.moves) : ch.score;
            entry.maxReveal = Math.max(entry.maxReveal, ch.totRev);
            entry.maxComp = Math.max(entry.maxComp, ch.totComp);
            entry.won = entry.won || ch.won;
            entry.dist = d;
          }
          if (!ch.revealed && !ch.won) {
            nextBeam.push({
              rootIdx: node.rootIdx,
              state: ch.state,
              revSoFar: ch.totRev,
              compSoFar: ch.totComp,
              evalScore: ch.score
            });
          }
        }
      }
      nextBeam.sort((a, b) => b.evalScore - a.evalScore);
      beam = nextBeam.slice(0, cfg.width);
    }

    const ranked = [...bestByRoot.values()]
      .sort((a, b) => {
        if (a.won !== b.won) return a.won ? -1 : 1;
        return b.bestScore - a.bestScore;
      })
      .map(e => ({
        move: e.item.move,
        score: e.bestScore,
        rawScore: e.item.rawScore,
        gain: e.bestScore - baseEval,
        revealed: e.maxReveal > 0,
        completedNow: e.maxComp,
        won: e.won
      }));

    const best = ranked[0];
    const hasRealProgress = best && (best.won || best.completedNow > 0 || best.revealed || best.gain >= 85);

    // Count net link progress (avoids endless empty-col shuffling when all cards are face-up!)
    function sameSuitLinkCount(vs) {
      let links = 0;
      for (let c = 0; c < NUM_COLS; c++) {
        const col = vs.columns[c];
        for (let i = 1; i < col.length; i++) {
          if (col[i - 1].faceUp && col[i].faceUp &&
              suitOf(col[i - 1].cardId) === suitOf(col[i].cardId) &&
              faceOf(col[i - 1].cardId) === faceOf(col[i].cardId) + 1) links++;
        }
      }
      return links;
    }

    const baseLinks = sameSuitLinkCount(v);
    const moveConsolidates = best && best.move.type === 'move' && (() => {
      const tmp = applyVisMove(v, best.move);
      return tmp.completedNow > 0 || tmp.revealedUnknown || sameSuitLinkCount(tmp.state) > baseLinks;
    })();

    // Prefer genuine wins, completions, flips, or strong consolidation plans
    if (best && (best.won || best.completedNow > 0 || best.revealed || (hasRealProgress && (v.dealsLeft === 0 || best.gain >= 110 || moveConsolidates)))) {
      return buildResult(best, ranked, best.won ? 'won' : 'ok');
    }

    // If stock deal is available and no clearly productive multi-ply sequence exists, deal immediately!
    if (dealAllowed) {
      const d = { move: { type: 'deal' }, score: baseEval + 10, gain: 10, revealed: false, completedNow: 0 };
      return buildResult(d, [d, ...ranked], 'ok');
    }

    // Empty column blocks dealing — fill it cleanly instead of oscillating between empty columns!
    if (needFillToDeal && scored.length) {
      const nonLoop = scored.filter(s => !s.isLoop);
      const fillPool = nonLoop.length ? nonLoop : scored;
      // Avoid picking a move that leaves empty count the same (e.g. moving a single card from 1-card col to empty col)
      const reducingFillers = fillPool.filter(s =>
        s.move.type === 'move' &&
        v.columns[s.move.to].length === 0 &&
        s.move.startIdx > 0
      );
      const f = chooseFillEmptyMove(v, reducingFillers.length ? reducingFillers : fillPool);
      if (f) return buildResult(f, [f, ...ranked.filter(r => r.move !== f.move)], 'ok');
    }

    // No stock left: Lv.4–Lv.6 probe low-cost rearrangements to hunt for a breakthrough
    if (best && v.dealsLeft === 0) {
      const tol = level === 4 ? -120 : level === 5 ? -320 : -700;
      if (best.gain >= tol) {
        return buildResult(best, ranked, 'ok');
      }
    }

    return buildResult(null, ranked.slice(0, 3), v.dealsLeft === 0 ? 'deadlock' : 'stuck');
  }

  function analyzePosition(state, levelInput, visitedKeys) {
    const t0 = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
    const res = chooseMove(state, levelInput || 6, visitedKeys);
    const t1 = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
    const v = visibleStateOf(state);
    const downLeft = visDownCount(v);
    const emptyCols = visEmptyCount(v);
    let sameLinks = 0;
    let mixedBreaks = 0;
    for (const col of v.columns) {
      for (let i = 1; i < col.length; i++) {
        if (!col[i - 1].faceUp || !col[i].faceUp) continue;
        if (faceOf(col[i - 1].cardId) === faceOf(col[i].cardId) + 1) {
          if (suitOf(col[i - 1].cardId) === suitOf(col[i].cardId)) sameLinks++;
          else mixedBreaks++;
        }
      }
    }
    return {
      ...res,
      ms: Math.round(t1 - t0),
      metrics: {
        completed: v.completedCount,
        dealsLeft: v.dealsLeft,
        downLeft,
        emptyCols,
        sameLinks,
        mixedBreaks
      }
    };
  }

  const api = {
    visibleStateOf,
    evaluateVisible,
    chooseMove,
    analyzePosition
  };

  root.SpiderAI = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
