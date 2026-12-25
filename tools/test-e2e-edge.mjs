// Gate 6: Real Headless Microsoft Edge CDP Dual-Viewport E2E Verification
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, join } from 'node:path';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAllowedPreviewFile } from './preview.mjs';

const EDGE_PATHS = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
];
const BROWSER = EDGE_PATHS.find(p => existsSync(p));
if (!BROWSER) throw new Error('No Chromium/Edge binary found for E2E.');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml'
};

function startStaticServer(rootDir) {
  const server = createServer(async (req, res) => {
    const p = new URL(req.url, 'http://127.0.0.1').pathname;
    const file = p === '/' ? 'index.html' : p.slice(1);
    if (isAllowedPreviewFile(file)) {
      try {
        const data = await readFile(join(rootDir, file));
        res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(data);
        return;
      } catch { /* fallthrough */ }
    }
    res.writeHead(404).end();
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, url: `http://127.0.0.1:${server.address().port}/` })));
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
    this.ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('Eval error: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result?.value;
  }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

const wait = ms => new Promise(r => setTimeout(r, ms));
const rootDir = resolve('.');
const { server, url } = await startStaticServer(rootDir);
const userData = mkdtempSync(join(tmpdir(), 'spider-edge-'));
const debugPort = 9422 + Math.floor(Math.random() * 400);
const proc = spawn(BROWSER, [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  `--remote-debugging-port=${debugPort}`,
  `--user-data-dir=${userData}`,
  'about:blank'
], { stdio: 'ignore' });

async function getJSON(u) {
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(u); if (r.ok) return r.json(); } catch { /* retry */ }
    await wait(150);
  }
  throw new Error('CDP endpoint timeout: ' + u);
}

async function openTab(targetUrl) {
  const res = await fetch(`http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent(targetUrl)}`, { method: 'PUT' });
  const info = await res.json();
  const c = new CDPClient(info.webSocketDebuggerUrl);
  await c.ready;
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  await c.send('Network.enable');
  return { client: c, id: info.id };
}

try {
  await getJSON(`http://127.0.0.1:${debugPort}/json/version`);
  const errors = [];

  function watchErrors(client, label) {
    client.ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.method === 'Runtime.exceptionThrown') {
        errors.push(`[${label}] exception: ${m.params?.exceptionDetails?.text}`);
      }
      if (m.method === 'Runtime.consoleAPICalled' && m.params?.type === 'error') {
        errors.push(`[${label}] console.error: ${JSON.stringify(m.params.args)}`);
      }
    });
  }

  // ---- 1. Desktop 1280x800 dual-pane ----
  const desk = await openTab(url + '?lang=zh-TW');
  watchErrors(desk.client, 'desktop');
  await desk.client.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await wait(800);

  const dInfo = await desk.client.eval(`({
    lang: document.documentElement.lang,
    version: document.getElementById('version')?.textContent,
    overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    hasSide: getComputedStyle(document.querySelector('.pane-side')).display !== 'none',
    mobileTabsHidden: getComputedStyle(document.querySelector('.mobile-tabs')).display === 'none',
    cardSvgs: document.querySelectorAll('#tableauGrid svg.pcard-svg').length,
    colCount: document.querySelectorAll('#tableauGrid .spider-col').length,
    completedSlots: document.querySelectorAll('#completedRow .c-slot').length,
    stockBadge: document.getElementById('stockBadge')?.textContent,
    score: document.getElementById('hudScore')?.textContent,
    undoText: document.getElementById('undoBtn')?.textContent,
    fwdText: document.getElementById('redoBtn')?.textContent,
    moreAppsHref: document.getElementById('moreAppsLink')?.getAttribute('href')
  })`);
  assert.equal(dInfo.lang, 'zh-TW');
  assert.match(dInfo.version, /^v\d{3,} by TaiOne$/);
  assert.equal(dInfo.overflow, false, 'Desktop horizontal overflow!');
  assert.equal(dInfo.hasSide, true, 'Desktop dual-pane missing!');
  assert.equal(dInfo.mobileTabsHidden, true, 'Mobile tabs must be hidden on desktop!');
  assert.equal(dInfo.cardSvgs, 54, 'Initial Spider tableau must render 54 cards');
  assert.equal(dInfo.colCount, 10, 'Must have 10 tableau columns');
  assert.equal(dInfo.completedSlots, 8, 'Must have 8 completed suit slots');
  assert.equal(dInfo.stockBadge, '×5');
  assert.equal(dInfo.score, '500');
  assert.match(dInfo.undoText, /悔棋/);
  assert.match(dInfo.fwdText, /前進/);
  assert.doesNotMatch(dInfo.fwdText, /重做/);
  assert.equal(dInfo.moreAppsHref, 'https://peterkuo.github.io/webApps/');

  // Stock deal button deals 10 cards (54 -> 64 tableau cards, stock x4, score 499)
  await desk.client.eval(`document.getElementById('stockBtn').click()`);
  await wait(200);
  const afterDeal = await desk.client.eval(`({
    cards: document.querySelectorAll('#tableauGrid svg.pcard-svg').length,
    stock: document.getElementById('stockBadge').textContent,
    score: document.getElementById('hudScore').textContent
  })`);
  assert.equal(afterDeal.cards, 64);
  assert.equal(afterDeal.stock, '×4');
  assert.equal(afterDeal.score, '499');

  // Undo & Forward symmetry across stock deal
  await desk.client.eval(`document.getElementById('undoBtn').click()`);
  await wait(150);
  assert.equal(await desk.client.eval(`document.querySelectorAll('#tableauGrid svg.pcard-svg').length`), 54);
  assert.equal(await desk.client.eval(`document.getElementById('hudScore').textContent`), '500');
  await desk.client.eval(`document.getElementById('redoBtn').click()`);
  await wait(150);
  assert.equal(await desk.client.eval(`document.querySelectorAll('#tableauGrid svg.pcard-svg').length`), 64);

  // Enable Eval ("◎ 評估"), execute 1 step
  await desk.client.eval(`document.getElementById('evalToggleBtn').click()`);
  await wait(350);
  const evalCheck = await desk.client.eval(`({
    btns: document.querySelectorAll('#evalBody .eval-move-item').length,
    hasStep: !!document.querySelector('#evalBody .eval-actions button')
  })`);
  assert.ok(evalCheck.btns >= 1 && evalCheck.hasStep, 'Eval must list recommendations & step button');
  await desk.client.eval(`document.querySelector('#evalBody .eval-actions button').click()`);
  await wait(200);
  assert.equal(await desk.client.eval(`window.SpiderApp.getState().moves`), 2);

  // Share dialog QR <svg> check
  await desk.client.eval(`document.getElementById('shareBtn').click()`);
  await wait(250);
  const qrCheck = await desk.client.eval(`(() => {
    const svg = document.querySelector('#shareQrBox svg');
    if (!svg) return { ok: false };
    const r = svg.getBoundingClientRect();
    return { ok: r.width >= 100 && r.height >= 100 && !!svg.querySelector('path'), w: Math.round(r.width), h: Math.round(r.height) };
  })()`);
  assert.equal(qrCheck.ok, true, 'QR <svg> must render visibly in Share dialog');
  await desk.client.eval(`document.getElementById('shareDialog').close()`);

  // Check pz07 empty-column stock deal block warning banner
  await desk.client.eval(`window.SpiderApp.loadPuzzle('pz07-final-deal-timing')`);
  await wait(200);
  const blockBanner = await desk.client.eval(`({ hidden: document.getElementById('statusBanner').hidden, txt: document.getElementById('statusBanner').textContent })`);
  assert.equal(blockBanner.hidden, false, 'Empty-col stock block banner must appear in pz07');
  assert.match(blockBanner.txt, /空欄/);

  // Solve pz10-grand-spider-finale (4-suit!) -> 8/8 win overlay
  await desk.client.eval(`window.SpiderApp.loadPuzzle('pz10-grand-spider-finale')`);
  await wait(150);
  await desk.client.eval(`(() => {
    const sol = window.SpiderCore.PUZZLES.find(p => p.id === 'pz10-grand-spider-finale').solution;
    for (const tok of sol) window.SpiderApp.playMove(window.SpiderCore.parseMove(tok));
  })()`);
  await wait(250);
  const wonState = await desk.client.eval(`window.SpiderApp.getState()`);
  assert.equal(wonState.won, true, 'pz10 must win');
  assert.equal(wonState.completed.length, 8);
  assert.equal(await desk.client.eval(`!document.getElementById('roundResult').hidden`), true);

  // Record Export -> Paste Import roundtrip via #ioDialog
  await desk.client.eval(`document.getElementById('ioBtn').click()`);
  await wait(150);
  const recTxt = await desk.client.eval(`document.getElementById('ioTextarea').value`);
  assert.match(recTxt, /^SPIDER-RECORD v1/);
  await desk.client.eval(`document.getElementById('ioImportBtn').click()`);
  await wait(200);
  assert.equal(await desk.client.eval(`window.SpiderApp.getState().won`), true);

  // Deep-link hash #daily=20261225&r=s2.e1.m0
  const dl = await openTab(url + '?lang=zh-TW#daily=20261225&r=s2.e1.m0');
  watchErrors(dl.client, 'deeplink');
  await wait(500);
  const dlState = await dl.client.eval(`window.SpiderApp.getState()`);
  assert.equal(dlState.dailyKey, '20261225');
  assert.deepEqual(dlState.rules, { suits: 2, allowEmptyDeal: true, scoring: 'moves' });

  // ---- 2. Mobile 390x844 full-viewport 10 columns + 3 tabs + 0px horizontal overflow ----
  const mob = await openTab(url + '?lang=zh-TW');
  watchErrors(mob.client, 'mobile');
  await mob.client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await wait(700);

  const mInfo = await mob.client.eval(`({
    overflowTable: document.documentElement.scrollWidth - window.innerWidth,
    colCount: document.querySelectorAll('#tableauGrid .spider-col').length,
    colWidths: [...document.querySelectorAll('#tableauGrid .spider-col')].map(el => Math.round(el.getBoundingClientRect().width)),
    tabCount: document.querySelectorAll('.mobile-tabs .tab-btn').length
  })`);
  assert.equal(mInfo.colCount, 10);
  assert.equal(mInfo.tabCount, 3);
  assert.ok(mInfo.overflowTable <= 0, `Mobile table overflow: ${mInfo.overflowTable}px`);
  assert.ok(mInfo.colWidths.every(w => w >= 33), `Mobile 10 cols too narrow: ${mInfo.colWidths.join(',')}`);

  // Switch Record -> Eval -> Table preserving all 54 cards
  await mob.client.eval(`document.getElementById('tabRecord').click()`);
  await wait(150);
  assert.ok((await mob.client.eval(`document.documentElement.scrollWidth - window.innerWidth`)) <= 0, 'Mobile record tab overflow');
  await mob.client.eval(`document.getElementById('tabEval').click()`);
  await wait(150);
  assert.ok((await mob.client.eval(`document.documentElement.scrollWidth - window.innerWidth`)) <= 0, 'Mobile eval tab overflow');
  await mob.client.eval(`document.getElementById('tabTable').click()`);
  await wait(150);
  assert.equal(await mob.client.eval(`document.querySelectorAll('#tableauGrid svg.pcard-svg').length`), 54);

  // Verify standalone offline.html via file://
  const offUrl = 'file:///' + join(rootDir, 'offline.html').replaceAll('\\', '/');
  const off = await openTab(offUrl);
  watchErrors(off.client, 'offline');
  await wait(500);
  assert.equal(await off.client.eval(`document.querySelectorAll('#tableauGrid svg.pcard-svg').length`), 54);
  assert.equal(await off.client.eval(`document.getElementById('moreAppsLink')?.getAttribute('href')`), 'https://peterkuo.github.io/webApps/');

  assert.equal(errors.length, 0, 'Browser errors:\n' + errors.join('\n'));
  console.log(`PASS e2e-edge: desktop(1280x800)=0px, mobile(390x844)=${mInfo.overflowTable}px (10cols=${mInfo.colWidths[0]}px, 3tabs), deal/undo/fwd/eval=OK, pz07-block=OK, pz10-4suit=8/8, qr-svg=${qrCheck.w}x${qrCheck.h}, io/deeplink=OK, offline-file=54cards, errors=0`);
  desk.client.close(); dl.client.close(); mob.client.close(); off.client.close();
} catch (err) {
  console.error('FAIL e2e-edge:', err?.stack || err);
  process.exitCode = 1;
} finally {
  try { proc.kill('SIGKILL'); } catch { /* ignore */ }
  server.close();
  await wait(250);
  try { rmSync(userData, { recursive: true, force: true }); } catch { /* ignore */ }
  process.exit(process.exitCode || 0);
}
