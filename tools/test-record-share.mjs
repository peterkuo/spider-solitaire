// Gate 5: Share Links, Variants Sync, Daily Seed, SPIDER-RECORD v1, Tamper Rejection & QR SVG
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Core = require('../spider-core.js');
const { QrEncode } = require('../qr.js');

// 1. All 12 variant combinations roundtrip via encodeRules / decodeRules
let comboCount = 0;
for (const suits of [1, 2, 4]) {
  for (const allowEmptyDeal of [false, true]) {
    for (const scoring of ['standard', 'moves']) {
      const r = { suits, allowEmptyDeal, scoring };
      const code = Core.encodeRules(r);
      assert.deepEqual(Core.decodeRules(code), r);
      comboCount++;
    }
  }
}
assert.equal(comboCount, 12);

// 2. Invalid rule code falls back safely to DEFAULT_RULES
assert.deepEqual(Core.decodeRules('garbage'), Core.DEFAULT_RULES);
assert.deepEqual(Core.decodeRules('s3.e0.m1'), Core.DEFAULT_RULES);

// 3. SPIDER-RECORD v1 roundtrip across deals, daily, and all 10 puzzles
for (const pz of Core.PUZZLES) {
  const st = Core.loadPuzzle(pz.id);
  for (const tok of pz.solution) {
    assert.equal(Core.applyMoveInPlace(st, Core.parseMove(tok)).ok, true);
  }
  const text = Core.exportRecord(st, pz.solution);
  assert.match(text, /^SPIDER-RECORD v1/);
  const parsed = Core.parseRecord(text);
  assert.equal(parsed.ok, true, `${pz.id} parse failed: ${parsed.error}`);
  assert.equal(parsed.state.won, true);
  assert.equal(parsed.state.moves, st.moves);
  assert.equal(parsed.state.score, st.score);
  assert.equal(parsed.puzzleId, pz.id);

  // Verify QR SVG encodes puzzle share link cleanly
  const shareUrl = `https://peterkuo.github.io/spider-solitaire/#puzzle=${pz.id}&r=${Core.encodeRules(st.rules)}`;
  const svg = QrEncode(shareUrl, 'M').toSvg({ size: 184, margin: 2 });
  assert.match(svg, /^<svg\b[\s\S]*<\/svg>$/);
  assert.ok(svg.includes('<path'), `${pz.id} QR missing <path>`);
}

// 4. Daily seed determinism & uniqueness across 365 days
const seenDaily = new Set();
for (let m = 1; m <= 12; m++) {
  for (let d = 1; d <= 28; d++) {
    const dk = `2026${String(m).padStart(2, '0')}${String(d).padStart(2, '0')}`;
    const s1 = Core.dailySeedFor(dk);
    const s2 = Core.dailySeedFor(dk);
    assert.equal(s1, s2);
    assert.ok(s1 >= 1 && s1 <= 999999);
    seenDaily.add(s1);
  }
}
assert.ok(seenDaily.size > 330, 'Daily seeds must distribute widely across the year');

// 5. Daily & Deal record roundtrip with stock deal token 'D'
{
  const dk = '20261225';
  const rules = { suits: 2, allowEmptyDeal: true, scoring: 'moves' };
  const st = Core.dealGame(Core.dailySeedFor(dk), rules, { dailyKey: dk });
  const mv0 = Core.listLegalMoves(st)[0];
  const tokens = [Core.formatMove(mv0), 'D'];
  for (const tok of tokens) assert.equal(Core.applyMoveInPlace(st, Core.parseMove(tok)).ok, true);
  const rec = Core.exportRecord(st, tokens);
  const parsed = Core.parseRecord(rec);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.dailyKey, dk);
  assert.deepEqual(parsed.rules, rules);
  assert.equal(parsed.state.moves, 2);
  assert.equal(parsed.state.stock.length, 4);
}

// 6. Tamper & malformed record rejection
assert.equal(Core.parseRecord('NOT-A-RECORD\nSource: deal #1').ok, false);
assert.equal(Core.parseRecord('SPIDER-RECORD v1\nSource: puzzle bogus-id').ok, false);
assert.equal(Core.parseRecord('SPIDER-RECORD v1\nSource: deal #1\nRules: s9.e0.m1').ok, false);
assert.equal(Core.parseRecord('SPIDER-RECORD v1\nSource: deal #1\nLog: 0:99>1').ok, false);
assert.equal(Core.parseRecord('SPIDER-RECORD v1\nSource: deal #1\nLog: badtoken').ok, false);
assert.equal(Core.parseRecord('SPIDER-RECORD v1\nSource: puzzle pz01-first-flush\nLog: 0:0>1').ok, false);

console.log(`PASS record-share: 12 rule combos, 10 puzzle records + QR <svg>, 336 daily seeds (${seenDaily.size} unique), daily/deal/stock roundtrip, 6 tamper rejections`);
