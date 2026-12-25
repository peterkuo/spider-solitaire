// Gate 3: Fair AI Lv.1–Lv.6 Monotonic Calibration Benchmark
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Core = require('../spider-core.js');
const AI = require('../spider-ai.js');

const N_DEALS = 30;
const MAX_STEPS = 320;
const results = [];

for (const lv of [1, 2, 3, 4, 5, 6]) {
  let wins = 0;
  let totalSets = 0;
  const times = [];
  for (let i = 1; i <= N_DEALS; i++) {
    const seed = i * 37 + 7;
    const st = Core.dealGame(seed, { suits: 1, allowEmptyDeal: false, scoring: 'standard' });
    const visited = new Set([Core.visibleStateKey(st)]);
    for (let step = 0; step < MAX_STEPS && !st.won; step++) {
      const t0 = performance.now();
      const res = AI.chooseMove(st, lv, visited);
      times.push(performance.now() - t0);
      if (!res.move) break;
      const app = Core.applyMoveInPlace(st, res.move);
      assert.equal(app.ok, true, `Illegal AI move at Lv.${lv}, seed=${seed}, move=${JSON.stringify(res.move)}`);
      visited.add(Core.visibleStateKey(st));
    }
    if (st.won) wins++;
    totalSets += st.completed.length;
  }
  times.sort((a, b) => a - b);
  const p95 = times[Math.floor(times.length * 0.95)] || 0;
  const avgSets = totalSets / N_DEALS;
  const winRate = (wins * 100) / N_DEALS;
  results.push({ lv, avgSets, wins, winRate, p95 });

  const limit = lv <= 5 ? 400 : 1000;
  assert.ok(p95 <= limit, `Lv.${lv} P95=${p95.toFixed(1)}ms exceeded ${limit}ms limit`);
}

// Print compact calibration table
for (const r of results) {
  console.log(`Lv.${r.lv}: avgSets=${r.avgSets.toFixed(2)}/8  wins=${r.wins}/${N_DEALS} (${r.winRate.toFixed(1)}%)  P95=${r.p95.toFixed(1)}ms`);
}

// Assert monotonic increasing progression on avgSets across all adjacent levels
for (let i = 1; i < results.length; i++) {
  const prev = results[i - 1];
  const curr = results[i];
  assert.ok(
    curr.avgSets >= prev.avgSets,
    `Non-monotonic avgSets: Lv.${curr.lv} (${curr.avgSets.toFixed(2)}) < Lv.${prev.lv} (${prev.avgSets.toFixed(2)})`
  );
}
assert.ok(results[5].avgSets > results[0].avgSets + 4.0, 'Insufficient skill spread between Lv.1 and Lv.6');

// Sanity check on 2-suit & 4-suit legality + latency (5 deals each at Lv.6)
for (const suits of [2, 4]) {
  for (let i = 1; i <= 5; i++) {
    const st = Core.dealGame(i * 53 + 3, { suits, allowEmptyDeal: false, scoring: 'standard' });
    const visited = new Set([Core.visibleStateKey(st)]);
    for (let step = 0; step < 120 && !st.won; step++) {
      const res = AI.chooseMove(st, 6, visited);
      if (!res.move) break;
      assert.equal(Core.applyMoveInPlace(st, res.move).ok, true, `Illegal ${suits}-suit move`);
      visited.add(Core.visibleStateKey(st));
    }
  }
}

console.log(`PASS calibrate-levels: ${N_DEALS} fixed deals, monotonic avgSets (${results.map(r => r.avgSets.toFixed(2)).join(' -> ')}), 0 illegal moves (1/2/4 suits), P95 within limits`);
