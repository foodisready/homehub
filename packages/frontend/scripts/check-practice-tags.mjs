// Checks the practice price tags (src/tryout/public/tags.html) read right with the phone's own reader, before a
// release: each tag is photographed in headless Chrome, clean and as a phone might (tilted, a little blurred, on a
// darker shelf), and read with Tesseract set as on the phone (TAG_READER_PARAMS, tagFromBlocks). Clean, every tag
// must give its data-expect (name as it starts|price|unit); in the photo-like shots its price and unit.
//
//   npm run build:tryout && node scripts/check-practice-tags.mjs
//
// Needs Google Chrome (or CHROME=/path/to/chrome). Nothing is sent anywhere; the reader's English data comes from
// node_modules.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const FE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.join(FE, 'dist/tryout/browser');
const require = createRequire(path.join(FE, 'package.json'));
const Tesseract = require('tesseract.js');
const { TAG_READER_PARAMS, tagFromBlocks } = await import(path.join(FE, 'src/app/features/shopping/price-tag-text.ts'));

if (!fs.existsSync(path.join(ROOT, 'tags.html'))) { console.error('Build HomeHub Shopping first: npm run build:tryout'); process.exit(2); }
const CHROME = process.env.CHROME ?? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => fs.existsSync(p));
if (!CHROME) { console.error('No Chrome found: set CHROME=/path/to/chrome'); process.exit(2); }

const LOOKS = [
  { name: 'clean', scale: 3, css: '', all: true },
  { name: 'tilted', scale: 2, css: '.tag{transform:rotate(-2deg);filter:blur(0.5px) contrast(0.9)} body{background:#8a8a80 !important}' },
  { name: 'blurry', scale: 2, css: '.tag{transform:rotate(-3deg) skewX(2deg);filter:blur(0.8px) contrast(0.8) brightness(0.92)} body{background:#7a7a72 !important}' },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'practice-tags-'));
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/homehub\/shopping\/?/, '');
  const f = path.join(ROOT, rel);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.svg') ? 'image/svg+xml' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const port = server.address().port;
const debugPort = 9400 + Math.floor(Math.random() * 500);
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${path.join(tmp, 'chrome')}`, 'about:blank'], { stdio: 'ignore' });

let failed = 0;
try {
  let target;
  for (let i = 0; i < 75 && !target; i++) { await sleep(200); try { target = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find((x) => x.type === 'page'); } catch { /* starting */ } }
  if (!target) throw new Error('Chrome didn’t start');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0; const waiting = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } });
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const evaluate = async (js) => (await send('Runtime.evaluate', { expression: js, returnByValue: true }))?.result?.value;
  await send('Page.enable');

  const worker = await Tesseract.createWorker('eng', 1, { langPath: path.join(FE, 'node_modules/@tesseract.js-data/eng/4.0.0_best_int'), cachePath: tmp });
  await worker.setParameters(TAG_READER_PARAMS);
  for (const look of LOOKS) {
    await send('Emulation.setDeviceMetricsOverride', { width: 900, height: 1400, deviceScaleFactor: look.scale, mobile: false });
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/homehub/shopping/tags.html` });
    await sleep(1200);
    if (look.css) await evaluate(`document.head.append(Object.assign(document.createElement('style'), { textContent: ${JSON.stringify(look.css)} }))`);
    await sleep(200);
    const tags = JSON.parse(await evaluate(`JSON.stringify([...document.querySelectorAll('.tag')].map((el) => { const r = el.getBoundingClientRect(); return { x: r.x - 12, y: r.y + scrollY - 12, w: r.width + 24, h: r.height + 24, expect: el.dataset.expect } }))`));
    let good = 0;
    for (const t of tags) {
      const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: t.x, y: t.y, width: t.w, height: t.h, scale: 1 } });
      const { data } = await worker.recognize(Buffer.from(shot.data, 'base64'), {}, { blocks: true });
      const got = tagFromBlocks(data.blocks ?? []);
      const [name, price, unit] = t.expect.split('|');
      const priceOk = got?.priceCents === Math.round(Number(price) * 100) && got?.unit === unit;
      const nameOk = (got?.name ?? '').toLowerCase().startsWith(name.toLowerCase());
      const ok = priceOk && (nameOk || !look.all);
      if (ok) good++; else failed++;
      if (!ok || !nameOk) console.log(`  ${ok ? 'name only' : 'WRONG'} ${look.name}: ${name} ${price}/${unit} → ${got ? `${got.name ?? '(no name)'} ${(got.priceCents / 100).toFixed(2)}/${got.unit}` : 'nothing'}`);
    }
    console.log(`${look.name}: ${good} of ${tags.length} read right${look.all ? '' : ' (price and unit)'}`);
  }
  await worker.terminate();
  ws.close();
} finally {
  chrome.kill();
  server.close();
  await sleep(300);
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
