/**
 * The home's Google speakers (Google Home, Nest Mini, Nest Audio, Nest Hub), found on the home network as
 * Google Cast devices, for pages and announcements (family/page.ts). TVs, Chromecasts and speaker groups are
 * left out: a TV may be being watched, and a group would say it twice. Each can be left out of pages too, in
 * Settings → Voice control (`cast_page_skip`).
 *
 * Found by asking the network (multicast DNS, `_googlecast._tcp`) every few minutes on the active HomeHub;
 * nothing to set up, and nothing leaves the home.
 */
import { getDb } from '../db';
import { logger } from '../logger';
import { inNetworks, localNetworks, type LocalNetwork } from '../cameras/picture-status';

export interface CastSpeaker { id: string; name: string; model: string; host: string; port: number }

/** Asked this often: an older Google Home can miss a question (2026-12-12, Master Bedroom missed two after a restart). */
const ASK_EVERY_MS = 60_000;
/** The speakers found, kept so they're known straight after a restart, before they've answered again. */
const KNOWN_KEY = 'cast_known';
/** Not heard from in this long: switched off or gone. */
const GONE_AFTER_MS = 30 * 60_000;
const SKIP_KEY = 'cast_page_skip';

const found = new Map<string, CastSpeaker & { seen: number }>();
let started = false;

/** A speaker to say pages on, by its model: not a TV, a Chromecast dongle or a group. */
export function isSpeaker(model: string): boolean {
  if (/group|chromecast|tv|shield|vizio|sony|tcl|hisense|android/i.test(model)) return false;
  return /google home|nest|home mini|home max|speaker|audio|hub/i.test(model);
}

type Record = { name: string; type: string; data: any };

/** The Cast devices in one multicast DNS answer: name, model, address and port. */
export function castFrom(records: Record[], now = Date.now()): (CastSpeaker & { seen: number })[] {
  const out: (CastSpeaker & { seen: number })[] = [];
  for (const r of records) {
    if (r.type !== 'TXT' || !String(r.name).includes('_googlecast._tcp')) continue;
    const txt = Object.fromEntries((Array.isArray(r.data) ? r.data : [r.data]).map((b: Buffer | string) => String(b))
      .map((s: string) => [s.slice(0, s.indexOf('=')), s.slice(s.indexOf('=') + 1)]));
    const srv = records.find((x) => x.type === 'SRV' && x.name === r.name);
    const a = srv && records.find((x) => x.type === 'A' && x.name === srv.data?.target);
    if (!txt['id'] || !txt['fn'] || !a || !srv) continue;
    out.push({ id: txt['id'], name: txt['fn'], model: txt['md'] ?? '', host: String(a.data), port: Number(srv.data.port) || 8009, seen: now });
  }
  return out;
}

/** Most Google speakers remembered: a device answering for hundreds isn't a home's speakers. */
const MOST = 40;
const NEW_PER_ANSWER = 10;

/**
 * Remembers what was heard (for tests, too): only a speaker on the home network itself, on Cast's port, as any
 * device on the network can answer a multicast question (the security review of 2026-12-12).
 */
export function noteCast(list: (CastSpeaker & { seen: number })[], nets: LocalNetwork[] = localNetworks(), now = Date.now()): void {
  // Speakers gone a while don't hold places; one answer adds at most a few new ones.
  for (const [id, s] of found) if (now - s.seen >= GONE_AFTER_MS) found.delete(id);
  let added = 0;
  for (const s of list) {
    if (s.port !== 8009 || !/^\d{1,3}(\.\d{1,3}){3}$/.test(s.host) || inNetworks(s.host, nets) !== true) continue;
    if (!found.has(s.id) && (found.size >= MOST || added >= NEW_PER_ANSWER)) continue;
    if (!found.has(s.id)) added++;
    const was = found.get(s.id);
    found.set(s.id, s);
    if (!was || was.host !== s.host || was.name !== s.name) changed = true;
  }
  if (changed) saveKnown();
}

let changed = false;

/** Keeps the speakers found (not when they were seen), to know them after a restart. */
function saveKnown(): void {
  changed = false;
  try {
    const list = [...found.values()].map(({ id, name, model, host, port }) => ({ id, name, model, host, port }));
    getDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(KNOWN_KEY, JSON.stringify(list));
  } catch { /* next time */ }
}

/** The speakers kept from before, as if just heard, checked again as anything heard is. */
export function loadKnown(nets: LocalNetwork[] = localNetworks(), now = Date.now()): void {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(KNOWN_KEY) as { value: string } | undefined;
  let list: unknown = [];
  try { list = row ? JSON.parse(row.value) : []; } catch { return; }
  if (!Array.isArray(list)) return;
  noteCast(list.filter((s): s is CastSpeaker => !!s && typeof s.id === 'string' && typeof s.name === 'string' && typeof s.host === 'string')
    .map((s) => ({ id: s.id, name: s.name, model: String(s.model ?? ''), host: s.host, port: Number(s.port) || 8009, seen: now })), nets, now);
}

export function forgetCastForTests(): void { found.clear(); }

/** Starts listening for Google speakers. Once. */
export function startCastDiscovery(): void {
  if (started) return;
  started = true;
  try { loadKnown(); } catch { /* none kept */ }
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const mdns = require('multicast-dns')();
  mdns.on('response', (res: { answers: Record[]; additionals: Record[] }) => {
    try { noteCast(castFrom([...res.answers, ...res.additionals])); } catch { /* not one of ours */ }
  });
  mdns.on('error', (err: Error) => logger.debug({ err: err.message }, 'Looking for Google speakers'));
  const ask = () => { try { mdns.query({ questions: [{ name: '_googlecast._tcp.local', type: 'PTR' }] }); } catch { /* next time */ } };
  ask();
  setTimeout(ask, 3_000).unref?.();
  setInterval(ask, ASK_EVERY_MS).unref?.();
}

/** Ids of Google speakers left out of pages. */
export function skippedCast(): Set<string> {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(SKIP_KEY) as { value: string } | undefined;
  try { const v = row ? JSON.parse(row.value) : []; return new Set(Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []); } catch { return new Set(); }
}

export function setCastSkipped(id: string, skip: boolean): void {
  const s = skippedCast();
  if (skip) s.add(id); else s.delete(id);
  getDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(SKIP_KEY, JSON.stringify([...s]));
}

/** Every Google speaker heard lately, by name, with whether pages use it. */
export function castSpeakers(now = Date.now()): (CastSpeaker & { usedForPages: boolean })[] {
  const skip = skippedCast();
  return [...found.values()].filter((s) => now - s.seen < GONE_AFTER_MS && isSpeaker(s.model))
    .map(({ seen: _seen, ...s }) => ({ ...s, usedForPages: !skip.has(s.id) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The Google speakers pages go to: all of them, or those whose name has the room in it ("Office Display"). */
export function castForPage(room?: string): CastSpeaker[] {
  const all = castSpeakers().filter((s) => s.usedForPages);
  if (room === undefined) return all;
  const words = (t: string) => t.toLowerCase().replace(/[’']/g, "'").replace(/\b(?:the|room|speaker|display|mini|google|nest|home)\b/g, ' ').replace(/[^\p{L}\p{N}' ]/gu, ' ').split(/\s+/).filter(Boolean);
  const want = words(room);
  if (!want.length) return [];
  return all.filter((s) => { const have = words(s.name); return want.every((w) => have.includes(w)); });
}
