/**
 * Reading a price tag on the phone itself (2026-12-21): Tesseract.js (Apache-2.0) turns the photo into lines of text,
 * and price-tag-text.ts finds the price in them. Nothing leaves the phone. Its files are served with the app under
 * ocr/ (angular.json: the reader's worker, its core for this phone, and the English data, about 7 MB) and fetched the
 * first time 📷 is used here, then kept (the service worker, and the reader's own store for the English data), so it
 * works with no signal after that.
 */
import { nameFromLines, priceFromLines, type ReadLine, type ReadPrice } from './price-tag-text';

type Worker = { recognize(image: string, opts: object, output: object): Promise<{ data: { blocks: Block[] | null } }> };
interface Block { paragraphs: { lines: { text: string; bbox: { y0: number; y1: number } }[] }[] }

let worker: Promise<Worker> | null = null;

/** The reader, loaded once per visit. progress: 0–1 while its files load the first time. */
function reader(progress: (p: number) => void): Promise<Worker> {
  if (!worker) {
    const base = new URL('ocr/', document.baseURI).href;
    worker = import('tesseract.js').then(async (t) => {
      const create = (t as unknown as { createWorker: (lang: string, oem: number, opts: object) => Promise<Worker> }).createWorker
        ?? (t as unknown as { default: { createWorker: (lang: string, oem: number, opts: object) => Promise<Worker> } }).default.createWorker;
      return create('eng', 1, {
        workerPath: `${base}worker.min.js`, corePath: base, langPath: base, workerBlobURL: false,
        logger: (m: { status: string; progress: number }) => { if (/loading/.test(m.status)) progress(m.progress); },
      });
    });
    worker.catch(() => { worker = null; });
  }
  return worker;
}

const READY_KEY = 'homehub.ocr.ready';

/**
 * Gets the reader onto this phone ahead of time, once, with a signal, so 📷 works in a store without one (where
 * Claude can't be asked). Not with the phone's data saver on.
 */
export function warmReader(): void {
  try { if (localStorage.getItem(READY_KEY) === '7.0.0') return; } catch { return; }
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (!navigator.onLine || conn?.saveData) return;
  reader(() => undefined).then(() => { try { localStorage.setItem(READY_KEY, '7.0.0'); } catch { /* next time */ } }, () => undefined);
}

/** The price in this photo (a data: URL), with the thing's name when the tag gives one, or null when no price could be found. Throws when the reader can't be loaded. */
export async function readPriceOnPhone(image: string, progress: (p: number) => void = () => undefined): Promise<ReadPrice | null> {
  const w = await reader(progress);
  const { data } = await w.recognize(image, {}, { blocks: true });
  const lines: ReadLine[] = [];
  for (const b of data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) lines.push({ text: l.text, height: l.bbox.y1 - l.bbox.y0 });
  const price = priceFromLines(lines);
  return price ? { ...price, name: nameFromLines(lines) } : null;
}
