// Checks the practice price tags (src/tryout/public/tags.html) read right with the phone's own reader, before a
// release: each tag is opened on its own, as a visitor does, and the whole screen is read with Tesseract set as on
// the phone (TAG_READER_PARAMS, tagFromBlocks), on a laptop and a tablet, from further off, and tilted and a little
// blurred. On the laptop and tablet every tag must give its data-expect (name as it starts|price|unit); in the
// others its price and unit. KEEP=/some/dir keeps the screenshots.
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

// The page as a phone would see it with one tag open: on a laptop, on a tablet, from further off with the screen's
// surround in view, and tilted and a little blurred.
const LOOKS = [
  { name: 'laptop', width: 1280, height: 800, scale: 1, css: '', all: true },
  { name: 'tablet', width: 820, height: 1180, scale: 1, css: '', all: true },
  { name: 'further off', width: 1280, height: 800, scale: 1, css: 'html,body{background:#55554f} main{visibility:hidden} #viewer{transform:scale(0.6)}' },
  { name: 'tilted', width: 1280, height: 800, scale: 1, css: 'html,body{background:#6b6b64} main{visibility:hidden} #viewer{transform:rotate(-3deg) scale(0.9);filter:blur(0.7px) contrast(0.85)}' },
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
    await send('Emulation.setDeviceMetricsOverride', { width: look.width, height: look.height, deviceScaleFactor: look.scale, mobile: false });
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/homehub/shopping/tags.html` });
    await sleep(1200);
    if (look.css) await evaluate(`document.head.append(Object.assign(document.createElement('style'), { textContent: ${JSON.stringify(look.css)} }))`);
    const expects = JSON.parse(await evaluate(`JSON.stringify([...document.querySelectorAll('.tags .tag')].map((el) => el.dataset.expect))`));
    let good = 0;
    for (const [k, expect] of expects.entries()) {
      await evaluate(`document.querySelectorAll('.picks button')[${k}].click()`);
      await sleep(250);
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      if (process.env.KEEP) fs.writeFileSync(path.join(process.env.KEEP, `${look.name.replace(/ /g, '-')}-${k + 1}.png`), Buffer.from(shot.data, 'base64'));
      await evaluate(`document.querySelector('#viewer .close').click()`);
      const { data } = await worker.recognize(Buffer.from(shot.data, 'base64'), {}, { blocks: true });
      const got = tagFromBlocks(data.blocks ?? []);
      const [name, price, unit] = expect.split('|');
      const priceOk = got?.priceCents === Math.round(Number(price) * 100) && got?.unit === unit;
      const nameOk = (got?.name ?? '').toLowerCase().startsWith(name.toLowerCase());
      const ok = priceOk && (nameOk || !look.all);
      if (ok) good++; else failed++;
      if (!ok || !nameOk) console.log(`  ${ok ? 'name only' : 'WRONG'} ${look.name}: ${name} ${price}/${unit} → ${got ? `${got.name ?? '(no name)'} ${(got.priceCents / 100).toFixed(2)}/${got.unit}` : 'nothing'}`);
    }
    console.log(`${look.name}: ${good} of ${expects.length} read right${look.all ? '' : ' (price and unit)'}`);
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
