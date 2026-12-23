/**
 * Reading a receipt on the phone itself (2026-12-22), with no Claude: PaddleOCR's PP-OCRv6 tiny models (Apache-2.0,
 * converted for ONNX by RapidOCR) run by onnxruntime-web (MIT) in the browser. Nothing leaves the phone. Tested on
 * the family's own receipts: about 95% of item prices and every total from a photo in good light, where Tesseract
 * got about 60%; on a mid-range phone a receipt takes about 7 to 12 seconds.
 *
 * Two steps, as RapidOCR does them: finding each line of text (detection: a map of where text is, made into one
 * rectangle per line, at the line's own angle), then reading each line (recognition, 48 pixels high, decoded letter by
 * letter). receipt-text.ts makes the lines into the shop, items and total.
 *
 * Its files (about 9 MB compressed) are served with the app under ocr/ (angular.json: the models from
 * packages/frontend/ocr-models, the runtime from onnxruntime-web) and fetched the first time a receipt is read here,
 * then kept by the service worker, so it works with no signal after that.
 */
import type { OcrLine } from './receipt-text';

type Ort = typeof import('onnxruntime-web/wasm');
type Session = Awaited<ReturnType<Ort['InferenceSession']['create']>>;
interface Engine { ort: Ort; det: Session; rec: Session; keys: string[] }

const MODELS = 'ocr/ppocr-v6-tiny/';
const RUNTIME = 'ocr/ort-1.31.1/';

let engine: Promise<Engine> | null = null;

/** Fetches a file, telling how much has come (0–1) when the size is known. */
async function fetchBytes(url: string, got: (bytes: number) => void): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`${url}: ${res.status}`);
  const parts: Uint8Array[] = [];
  let n = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); n += value.length; got(value.length);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** The reader, loaded once per visit. progress: 0–1 while its files come the first time. */
function load(progress: (p: number) => void): Promise<Engine> {
  if (!engine) {
    engine = (async () => {
      const base = new URL('./', document.baseURI).href;
      const ort = await import('onnxruntime-web/wasm');
      ort.env.wasm.wasmPaths = { wasm: `${base}${RUNTIME}ort-wasm-simd-threaded.wasm` };
      // One thread: GitHub Pages can't send the headers that several need.
      ort.env.wasm.numThreads = 1;
      // Sizes as served (compressed), only to show how far it's got.
      const total = 3.7e6 + 1.6e6 + 4.1e6;
      let got = 0;
      const step = (b: number) => { got += b; progress(Math.min(0.99, got / total)); };
      const [det, rec, keys] = await Promise.all([
        fetchBytes(`${base}${MODELS}det.onnx`, step), fetchBytes(`${base}${MODELS}rec.onnx`, step),
        fetch(`${base}${MODELS}keys.txt`).then((r) => { if (!r.ok) throw new Error('keys'); return r.text(); }),
      ]);
      const opts = { executionProviders: ['wasm'] };
      const e: Engine = {
        ort, det: await ort.InferenceSession.create(det, opts), rec: await ort.InferenceSession.create(rec, opts),
        // The model's letters, with "blank" first and a space last, as PaddleOCR decodes them.
        keys: ['', ...keys.replace(/\n$/, '').split('\n'), ' '],
      };
      progress(1);
      return e;
    })();
    engine.catch(() => { engine = null; });
  }
  return engine;
}

const READY_KEY = 'homehub.receipt-ocr.ready';

/** Gets the reader onto this phone ahead of time, with a signal and no data saver, so a receipt can be read in a store without one. */
export function warmReceiptReader(): void {
  try { if (localStorage.getItem(READY_KEY) === 'v6t-1.31.1') return; } catch { return; }
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (!navigator.onLine || conn?.saveData) return;
  load(() => undefined).then(() => { try { localStorage.setItem(READY_KEY, 'v6t-1.31.1'); } catch { /* next time */ } }, () => undefined);
}

/** True once the reader's files have been fetched on this phone (it then works with no signal). */
export function receiptReaderKept(): boolean {
  try { return localStorage.getItem(READY_KEY) === 'v6t-1.31.1'; } catch { return false; }
}

const yieldNow = () => new Promise<void>((r) => setTimeout(r, 0));

/** Pixels as the models take them: blue, green, red planes, each from -1 to 1. */
function planes(data: Uint8ClampedArray, w: number, h: number, padW = w, out = new Float32Array(3 * h * padW), at = 0): Float32Array {
  const plane = h * padW;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, o = at + y * padW + x;
    out[o] = data[i + 2] / 127.5 - 1; out[o + plane] = data[i + 1] / 127.5 - 1; out[o + 2 * plane] = data[i] / 127.5 - 1;
  }
  return out;
}

interface Rect { cx: number; cy: number; w: number; h: number; angle: number; score: number }

/** The smallest rectangle, at any angle, around these points (rotating calipers over their hull). */
function minRect(pts: [number, number][]): { cx: number; cy: number; w: number; h: number; angle: number } {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: [number, number][] = [], up: [number, number][] = [];
  for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  const hull = [...lo.slice(0, -1), ...up.slice(0, -1)];
  let best = { area: Infinity, cx: 0, cy: 0, w: 0, h: 0, angle: 0 };
  for (let i = 0; i < hull.length; i++) {
    const [x0, y0] = hull[i], [x1, y1] = hull[(i + 1) % hull.length];
    const a = Math.atan2(y1 - y0, x1 - x0), c = Math.cos(a), s = Math.sin(a);
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const [x, y] of hull) { const u = x * c + y * s, v = -x * s + y * c; if (u < minU) minU = u; if (u > maxU) maxU = u; if (v < minV) minV = v; if (v > maxV) maxV = v; }
    const area = (maxU - minU) * (maxV - minV);
    if (area < best.area) {
      const mu = (minU + maxU) / 2, mv = (minV + maxV) / 2;
      best = { area, cx: mu * c - mv * s, cy: mu * s + mv * c, w: maxU - minU, h: maxV - minV, angle: a };
    }
  }
  // A line of text: the long side across, at an angle between -45° and 45°.
  let { w, h, angle } = best;
  if (h > w) { [w, h] = [h, w]; angle += Math.PI / 2; }
  while (angle > Math.PI / 2) angle -= Math.PI;
  while (angle <= -Math.PI / 2) angle += Math.PI;
  if (hull.length < 3) { w = Math.max(w, 1); h = Math.max(h, 1); }
  return { cx: best.cx, cy: best.cy, w, h, angle };
}

/** Where the lines of text are: the detection map made into rectangles (DB post-processing, as RapidOCR does it). */
function linesIn(map: Float32Array, W: number, H: number): Rect[] {
  const on = new Uint8Array(W * H);
  // Above 0.3 is text; each pixel also marks the ones right and below (a 2×2 dilation).
  for (let i = 0; i < W * H; i++) if (map[i] > 0.3) {
    on[i] = 1;
    const x = i % W;
    if (x + 1 < W) on[i + 1] = 1;
    if (i + W < W * H) { on[i + W] = 1; if (x + 1 < W) on[i + W + 1] = 1; }
  }
  const seen = new Uint8Array(W * H), stack = new Int32Array(W * H), out: Rect[] = [];
  for (let s = 0; s < W * H; s++) {
    if (!on[s] || seen[s]) continue;
    // The pixels joined to this one; for the hull, only each row's leftmost and rightmost.
    const left = new Map<number, number>(), right = new Map<number, number>();
    let top = 0, n = 0, sum = 0;
    stack[top++] = s; seen[s] = 1;
    while (top) {
      const p = stack[--top], x = p % W, y = (p - x) / W;
      n++; sum += map[p];
      const l = left.get(y); if (l === undefined || x < l) left.set(y, x);
      const r = right.get(y); if (r === undefined || x > r) right.set(y, x);
      if (x > 0 && on[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack[top++] = p - 1; }
      if (x + 1 < W && on[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack[top++] = p + 1; }
      if (p >= W && on[p - W] && !seen[p - W]) { seen[p - W] = 1; stack[top++] = p - W; }
      if (p + W < W * H && on[p + W] && !seen[p + W]) { seen[p + W] = 1; stack[top++] = p + W; }
    }
    if (n < 10 || sum / n < 0.5) continue;
    const pts: [number, number][] = [];
    for (const [y, x] of left) { pts.push([x, y], [x, y + 1]); const r = right.get(y)!; pts.push([r + 1, y], [r + 1, y + 1]); }
    const m = minRect(pts);
    if (Math.min(m.w, m.h) < 3) continue;
    // Grown by the margin the model leaves (unclip, ratio 1.6).
    const d = (m.w * m.h * 1.6) / (2 * (m.w + m.h));
    out.push({ ...m, w: m.w + 2 * d, h: m.h + 2 * d, score: sum / n });
  }
  return out;
}

/** The text lines in one photo of a receipt. progress: what it's doing, for the screen. */
export async function readReceiptPhoto(photo: Blob, progress: (p: { stage: 'loading' | 'finding' | 'reading'; done: number; of: number }) => void): Promise<OcrLine[]> {
  const e = await load((p) => progress({ stage: 'loading', done: Math.round(p * 100), of: 100 }));
  progress({ stage: 'finding', done: 0, of: 1 });
  await yieldNow();
  const img = await createImageBitmap(photo, { imageOrientation: 'from-image' });
  try {
    // Detection: at most 2000 pixels on the long side, multiples of 32.
    const r = Math.min(1, 2000 / Math.max(img.width, img.height));
    const W = Math.max(32, Math.round((img.width * r) / 32) * 32), H = Math.max(32, Math.round((img.height * r) / 32) * 32);
    const c = new OffscreenCanvas(W, H), g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, 0, 0, W, H);
    const input = new e.ort.Tensor('float32', planes(g.getImageData(0, 0, W, H).data, W, H), [1, 3, H, W]);
    const map = (await e.det.run({ [e.det.inputNames[0]]: input }))[e.det.outputNames[0]].data as Float32Array;
    const sx = img.width / W, sy = img.height / H;
    const rects = linesIn(map, W, H).map((q) => ({ ...q, cx: q.cx * sx, cy: q.cy * sy, w: q.w * sx, h: q.h * sy }));
    await yieldNow();

    // Recognition: each line cut out level, 48 pixels high, in batches of 6 of about the same shape.
    const order = rects.map((_, i) => i).sort((a, b) => rects[a].w / rects[a].h - rects[b].w / rects[b].h);
    const out: (OcrLine | null)[] = new Array(rects.length).fill(null);
    for (let k = 0; k < order.length; k += 6) {
      progress({ stage: 'reading', done: k, of: order.length });
      const batch = order.slice(k, k + 6);
      const maxR = Math.max(320 / 48, ...batch.map((i) => rects[i].w / rects[i].h));
      const PW = Math.min(3200, Math.ceil(48 * maxR));
      const buf = new Float32Array(batch.length * 3 * 48 * PW);
      batch.forEach((i, bi) => {
        const q = rects[i], w = Math.max(1, Math.min(PW, Math.ceil((48 * q.w) / q.h)));
        const cc = new OffscreenCanvas(w, 48), cg = cc.getContext('2d', { willReadFrequently: true })!;
        cg.setTransform(1, 0, 0, 1, 0, 0);
        cg.translate(w / 2, 24);
        cg.scale(w / q.w, 48 / q.h);
        cg.rotate(-q.angle);
        cg.translate(-q.cx, -q.cy);
        cg.drawImage(img, 0, 0);
        planes(cg.getImageData(0, 0, w, 48).data, w, 48, PW, buf, bi * 3 * 48 * PW);
      });
      const o = (await e.rec.run({ [e.rec.inputNames[0]]: new e.ort.Tensor('float32', buf, [batch.length, 3, 48, PW]) }))[e.rec.outputNames[0]];
      const [, T, C] = o.dims as number[], d = o.data as Float32Array;
      batch.forEach((i, bi) => {
        let text = '', prev = -1, conf = 0, n = 0;
        for (let t = 0; t < T; t++) {
          const base = (bi * T + t) * C;
          let best = 0, bv = -Infinity;
          for (let ci = 0; ci < C; ci++) if (d[base + ci] > bv) { bv = d[base + ci]; best = ci; }
          if (best !== 0 && best !== prev) { text += e.keys[best] ?? ''; conf += bv; n++; }
          prev = best;
        }
        const q = rects[i], ex = (Math.abs(Math.cos(q.angle)) * q.w + Math.abs(Math.sin(q.angle)) * q.h) / 2, ey = (Math.abs(Math.sin(q.angle)) * q.w + Math.abs(Math.cos(q.angle)) * q.h) / 2;
        if (text.trim() && n && conf / n > 0.5) out[i] = { text, score: conf / n, box: [q.cx - ex, q.cy - ey, q.cx + ex, q.cy + ey], angle: q.angle, center: [q.cx, q.cy], width: q.w, height: q.h };
      });
      await yieldNow();
    }
    progress({ stage: 'reading', done: order.length, of: order.length });
    return out.filter((l): l is OcrLine => !!l);
  } finally {
    img.close();
  }
}
