/**
 * Wave sensors found on the home network, for "Found on your network · Add" on the Sensors page. Each
 * HomeHub wave sensor runs ESPHome, which answers multicast DNS questions for `_esphomelib._tcp` with its
 * name (homehub-wave, or homehub-wave-1a2b3c with its hardware address's last six digits), its address and,
 * in its TXT record, its hardware address. Nothing to set up, and nothing leaves the home.
 *
 * Only asked while an admin has the Sensors page open (GET /api/wave/found), not all the time. Any device on
 * the network can answer a multicast question, so only addresses on the home network itself are kept, as
 * for Google speakers (cast/speakers.ts), and only so many.
 */
import { logger } from '../logger';
import { inNetworks, localNetworks, type LocalNetwork } from '../cameras/picture-status';
import { waveSensors } from './wave';

export interface FoundWave {
  /** Its ESPHome name, like homehub-wave-2c2d64. */
  name:    string;
  /** Its IPv4 address on the home network, saved as the sensor's address when it's added. */
  address: string;
  /** Its hardware address, 12 hex digits in capitals (as wave_sensors.net_mac), or null. */
  mac:     string | null;
}

type Record = { name: string; type: string; data: any };

const SERVICE = '_esphomelib._tcp.local';
/** A HomeHub wave sensor's name: homehub-wave, then perhaps a suffix (ESPHome's name_add_mac_suffix adds six hex digits). */
const WAVE_NAME = /^homehub-wave(?:-[a-z0-9-]{1,40})?$/i;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
/** Most kept: a device answering for dozens isn't a home's sensors. */
const MOST = 20;
/** Not heard from in this long: switched off or gone. */
const GONE_AFTER_MS = 10 * 60_000;
/** Asked again at most this often, however often the page looks. */
const ASK_EVERY_MS = 20_000;
/** How long the first look waits for answers. */
const FIRST_WAIT_MS = 1_500;

/** The wave sensors in one multicast DNS answer. */
export function wavesFrom(records: Record[]): FoundWave[] {
  const out: FoundWave[] = [];
  for (const r of records) {
    if (r.type !== 'SRV' || !String(r.name).toLowerCase().endsWith(`.${SERVICE}`)) continue;
    const name = String(r.name).slice(0, -(SERVICE.length + 1));
    if (!WAVE_NAME.test(name)) continue;
    const a = records.find((x) => x.type === 'A' && String(x.name).toLowerCase() === String(r.data?.target ?? '').toLowerCase());
    if (!a || !IPV4.test(String(a.data))) continue;
    const txt = records.find((x) => x.type === 'TXT' && x.name === r.name);
    const pairs = txt ? (Array.isArray(txt.data) ? txt.data : [txt.data]).map((b: Buffer | string) => String(b)) : [];
    const macText = pairs.find((p: string) => p.toLowerCase().startsWith('mac='))?.slice(4).replace(/[^0-9a-f]/gi, '').toUpperCase() ?? '';
    out.push({ name: name.toLowerCase(), address: String(a.data), mac: /^[0-9A-F]{12}$/.test(macText) ? macText : null });
  }
  return out;
}

const heard = new Map<string, FoundWave & { seen: number }>();

/** Remembers what was heard (for tests, too): on the home network only, and at most MOST. */
export function noteWaves(list: FoundWave[], nets: LocalNetwork[] = localNetworks(), now = Date.now()): void {
  for (const [k, w] of heard) if (now - w.seen >= GONE_AFTER_MS) heard.delete(k);
  for (const w of list) {
    if (inNetworks(w.address, nets) !== true) continue;
    if (!heard.has(w.name) && heard.size >= MOST) continue;
    heard.set(w.name, { ...w, seen: now });
  }
}

/** The sensors heard lately that aren't added yet (by address, name or hardware address), by name. */
export function foundWaves(now = Date.now()): FoundWave[] {
  const added = waveSensors();
  const hosts = new Set(added.map((s) => s.host.replace(/:\d+$/, '').toLowerCase()));
  const macs = new Set(added.map((s) => s.net_mac).filter((m): m is string => !!m));
  return [...heard.values()]
    .filter((w) => now - w.seen < GONE_AFTER_MS)
    .filter((w) => !hosts.has(w.address) && !hosts.has(w.name) && !hosts.has(`${w.name}.local`) && !(w.mac && macs.has(w.mac)))
    .map(({ seen: _seen, ...w }) => w)
    .sort((a, b) => a.name.localeCompare(b.name));
}

let mdns: { query: (q: unknown) => void } | null = null;
let askedAt = -Infinity;

/** Asks the network (at most every ASK_EVERY_MS) and returns what's been heard; the first time, waits a moment for answers. */
export async function lookForWaves(): Promise<FoundWave[]> {
  const first = !mdns;
  if (!mdns) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const m = require('multicast-dns')();
      m.on('response', (res: { answers: Record[]; additionals: Record[] }) => {
        try { noteWaves(wavesFrom([...res.answers, ...res.additionals])); } catch { /* not one of ours */ }
      });
      m.on('error', (err: Error) => logger.debug({ err: err.message }, 'Looking for wave sensors'));
      mdns = m;
    } catch (err) {
      logger.debug({ err }, 'Could not look for wave sensors');
      return foundWaves();
    }
  }
  if (Date.now() - askedAt >= ASK_EVERY_MS) {
    askedAt = Date.now();
    try { mdns!.query({ questions: [{ name: SERVICE, type: 'PTR' }] }); } catch { /* next time */ }
    if (first) await new Promise((r) => setTimeout(r, FIRST_WAIT_MS));
  }
  return foundWaves();
}

/** For tests. */
export function forgetWavesForTests(): void { heard.clear(); }
