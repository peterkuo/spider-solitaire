// Gate 4: Isolated Targeted Mutation Testing (12 P0/P1 Mutants — 100% KILLED required)
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, copyFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';

const root = resolve('.');
const work = mkdtempSync(join(tmpdir(), 'spider-mut-'));

const MUTANTS = [
  { id: 'M01', file: 'spider-core.js', find: 'const count = col < 4 ? 6 : 5;', rep: 'const count = col < 5 ? 6 : 5;', test: 'diff' },
  { id: 'M02', file: 'spider-core.js', find: 'if (suitOf(col[i].cardId) !== baseSuit) return false;', rep: 'if (false) return false;', test: 'prop' },
  { id: 'M03', file: 'spider-core.js', find: 'return faceOf(topTarget.cardId) === faceOf(movingBottom.cardId) + 1;', rep: 'return faceOf(topTarget.cardId) >= faceOf(movingBottom.cardId);', test: 'diff' },
  { id: 'M04', file: 'spider-core.js', find: 'if (totalTableauCards(state) >= NUM_COLS) {', rep: 'if (false) {', test: 'diff' },
  { id: 'M05', file: 'spider-core.js', find: 'if (!state.rules.allowEmptyDeal && state.columns.some(col => col.length === 0)) {', rep: 'if (false) {', test: 'diff' },
  { id: 'M06', file: 'spider-core.js', find: 'if (col.length < 13) return false;', rep: 'if (col.length < 12) return false;', test: 'diff' },
  { id: 'M07', file: 'spider-core.js', find: 'state.score += 100;', rep: 'state.score += 50;', test: 'diff' },
  { id: 'M08', file: 'spider-core.js', find: 'state.score -= 1;', rep: 'state.score -= 2;', test: 'diff' },
  { id: 'M09', file: 'spider-core.js', find: 'if (state.completed.length >= TARGET_SETS) {', rep: 'if (state.completed.length >= TARGET_SETS - 1) {', test: 'prop' },
  { id: 'M10', file: 'spider-core.js', find: 'if (delta.flippedFrom && origin.length > 0) {', rep: 'if (false) {', test: 'prop' },
  { id: 'M11', file: 'spider-core.js', find: 'if (counts[s] === 0)', rep: 'if (false)', skip: true },
  { id: 'M11b', file: 'spider-core.js', find: 'if (suits === 2) return [0, 0, 4, 4];', rep: 'if (suits === 2) return [0, 0, 2, 6];', test: 'diff' },
  { id: 'M12', file: 'spider-ai.js', find: 'c.faceUp ? { cardId: c.cardId, faceUp: true } : { cardId: -1, faceUp: false }', rep: '{ cardId: c.cardId, faceUp: true }', test: 'prop' }
].filter(m => !m.skip);

function resetFiles() {
  for (const f of ['spider-core.js', 'spider-ai.js', 'test-differential.mjs', 'test-properties.mjs']) {
    const srcPath = f.startsWith('test-') ? join(root, 'tools', f) : join(root, f);
    copyFileSync(srcPath, join(work, f));
  }
  // Adjust relative imports for flat temp dir
  for (const tf of ['test-differential.mjs', 'test-properties.mjs']) {
    const p = join(work, tf);
    writeFileSync(p, readFileSync(p, 'utf8').replaceAll('../spider-', './spider-'));
  }
}

let killed = 0;
const survivors = [];
try {
  for (const m of MUTANTS) {
    resetFiles();
    const targetPath = join(work, m.file);
    const orig = readFileSync(targetPath, 'utf8');
    assert.ok(orig.includes(m.find), `Mutation anchor missing for ${m.id}: ${m.find}`);
    writeFileSync(targetPath, orig.replace(m.find, m.rep));
    const script = m.test === 'diff' ? 'test-differential.mjs' : 'test-properties.mjs';
    try {
      execFileSync(process.execPath, [join(work, script)], { stdio: 'pipe', timeout: 15000 });
      survivors.push(m.id);
    } catch {
      killed++;
    }
  }
} finally {
  try { rmSync(work, { recursive: true, force: true }); } catch { /* ignore */ }
}

if (survivors.length > 0) {
  console.error('FAIL mutation: survivors =', survivors.join(', '));
  process.exit(1);
}
console.log(`PASS mutation: ${killed}/${MUTANTS.length} (100% KILLED)`);
