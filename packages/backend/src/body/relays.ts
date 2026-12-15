import { randomBytes } from 'crypto';
import { getDb } from '../db';
import { emitBody } from '../socket';
import { getHomeSettings } from '../home/home-settings';
import { householdUnit, lastWeightKg } from './body';

/**
 * Bluetooth relays: small ESPHome boards (Bluetooth proxies) near a Bluetooth device the HomeHub computer
 * can't hear, such as the bathroom scale downstairs. The voice bridge connects to each, with its API key,
 * and reads the scale through it (voice-bridge homehub_voice/scale.py). Whether it's connected is what
 * the bridge last said, kept in memory: a restart shows "waiting" until it checks in again.
 *
 * Relays running HomeHub's own firmware (firmware/ble-relay) are found on the network by the bridge and set up
 * with a tap: HomeHub makes a random key and the bridge gives it to the relay, which takes one only in the
 * 15 minutes after it powers up, and from then on talks only to this HomeHub. Nobody sees or types the key.
 */

export interface RelayRow { id: number; name: string; host: string; api_key: string; created_at: string; mac: string | null; key_set: number; found_address: string | null }

interface RelayStatus { connected: boolean; error: string | null; reportedAt: string; scaleSeenAt: string | null }
const status = new Map<number, RelayStatus>();

/** An ESPHome API encryption key: 32 bytes, base64. */
export const API_KEY = /^[A-Za-z0-9+/]{43}=$/;

export const relayRows = () => getDb().prepare('SELECT * FROM ble_relays ORDER BY id').all() as RelayRow[];
export const relayRow = (id: number) => getDb().prepare('SELECT * FROM ble_relays WHERE id = ?').get(id) as RelayRow | undefined;

export function relayView(r: RelayRow) {
  const s = status.get(r.id);
  const last = getDb().prepare('SELECT at FROM weigh_ins WHERE relay_id = ? ORDER BY at DESC LIMIT 1').get(r.id) as { at: string } | undefined;
  return {
    id: r.id, name: r.name, host: r.host, hasKey: !!r.api_key, settingUp: !r.key_set, keyByHomeHub: r.mac !== null,
    connected: s ? s.connected : null, error: s?.error ?? null, reportedAt: s?.reportedAt ?? null,
    scaleSeenAt: s?.scaleSeenAt ?? null, lastWeighInAt: last?.at ?? null,
  };
}

/** A relay changed or went: what the bridge said about it no longer holds. */
export const forgetStatus = (id: number) => status.delete(id);

/** From the bridge: how each relay is doing. Unknown ids are ignored. */
export function noteRelayStatus(items: unknown): void {
  if (!Array.isArray(items)) return;
  const now = new Date().toISOString();
  let changed = false;
  for (const it of items) {
    if (!it || typeof it !== 'object') continue;
    const { id, connected, error, scaleSeenAt, keySet } = it as Record<string, unknown>;
    const row = Number.isInteger(id) ? relayRow(id as number) : undefined;
    if (!row) continue;
    if (keySet === true && !row.key_set) {
      getDb().prepare('UPDATE ble_relays SET key_set = 1 WHERE id = ?').run(row.id);
      changed = true;
    }
    const before = status.get(row.id);
    if (!before || before.connected !== (connected === true)) changed = true;
    const seen = typeof scaleSeenAt === 'string' && !Number.isNaN(Date.parse(scaleSeenAt)) ? new Date(scaleSeenAt).toISOString() : null;
    status.set(id as number, {
      connected: connected === true,
      error: typeof error === 'string' && error ? error.slice(0, 200) : null,
      reportedAt: now,
      scaleSeenAt: seen ?? status.get(id as number)?.scaleSeenAt ?? null,
    });
  }
  if (changed) emitBody();
}

// ── Found on the network ──────────────────────────────────────────────────────

/** A relay with HomeHub's firmware the bridge heard announce itself. */
export interface FoundRelay {
  mac: string;
  /** Its name on the network, homehub-ble-relay-2c2f48: reached as <name>.local. */
  device: string;
  address: string | null;
  /** False: it already has a key (set up by another HomeHub, or before a reset). */
  provisionable: boolean | null;
}
/** As shown on Sensors: whether it's the board just installed from this HomeHub's page. */
export interface FoundView extends FoundRelay { installedHere: boolean }
let found: FoundRelay[] = [];
let foundAt = 0;
/** What the bridge found goes stale if it stops saying (stopped, or older than this). */
const FOUND_STALE_MS = 3 * 60_000;

const MAC = /^[0-9a-f]{12}$/;
const DEVICE = /^[a-z0-9][a-z0-9-]{0,62}$/;

/** From the bridge: every HomeHub relay announced on the network now. Replaces the last list. */
export function noteFoundRelays(items: unknown): void {
  if (!Array.isArray(items)) return;
  const before = JSON.stringify(found);
  found = items.flatMap((it) => {
    if (!it || typeof it !== 'object') return [];
    const { mac, device, address, provisionable } = it as Record<string, unknown>;
    const m = typeof mac === 'string' ? mac.toLowerCase().replace(/[^0-9a-f]/g, '') : '';
    const d = typeof device === 'string' ? device.toLowerCase() : '';
    if (!MAC.test(m) || !DEVICE.test(d)) return [];
    return [{ mac: m, device: d, address: typeof address === 'string' && /^[0-9.]{7,15}$/.test(address) ? address : null,
      provisionable: typeof provisionable === 'boolean' ? provisionable : null }];
  }).slice(0, 20);
  // Two announcements claiming one hardware address or one name: at least one is pretending. Neither is offered.
  const count = (key: (f: FoundRelay) => string) => found.reduce((m, f) => m.set(key(f), (m.get(key(f)) ?? 0) + 1), new Map<string, number>());
  const macs = count((f) => f.mac);
  const devices = count((f) => f.device);
  found = found.filter((f) => macs.get(f.mac) === 1 && devices.get(f.device) === 1);
  foundAt = Date.now();
  if (JSON.stringify(found) !== before) emitBody();
}

// Boards installed from the Sensors page lately, by network name: the one to add is the one just installed.
const installed = new Map<string, number>();
const INSTALLED_FOR_MS = 60 * 60_000;
const RELAY_DEVICE = /^homehub-ble-relay-[0-9a-f]{6}$/;

/** The install dialog finished with this board (its name, homehub-ble-relay-2c2f48, from Improv). */
export function noteInstalled(device: unknown): boolean {
  const d = typeof device === 'string' ? device.toLowerCase() : '';
  if (!RELAY_DEVICE.test(d)) return false;
  installed.set(d, Date.now());
  return true;
}
const installedHere = (device: string) => Date.now() - (installed.get(device) ?? 0) < INSTALLED_FOR_MS;

/** Relays found on the network that aren't added yet, for "Found: … Add" on the Sensors page. */
export function foundRelays(): FoundView[] {
  if (Date.now() - foundAt > FOUND_STALE_MS) return [];
  const rows = relayRows();
  return found
    .filter((f) => !rows.some((r) => r.mac === f.mac || r.host.toLowerCase() === `${f.device}.local`))
    // Its name ends with the end of its hardware address; one that doesn't isn't telling the truth.
    .filter((f) => !RELAY_DEVICE.test(f.device) || f.mac.endsWith(f.device.slice(-6)))
    .map((f) => ({ ...f, installedHere: installedHere(f.device) }));
}

export class RelaySetupError extends Error {
  constructor(message: string, readonly code: 'NOT_FOUND' | 'HAS_KEY' | 'NOT_INSTALLED_HERE' | 'VALIDATION_ERROR') { super(message); }
}

/**
 * Adds a relay found on the network, with a new random key for the bridge to give it. One that already has a
 * key can't take another: it's reset first (plugged in and out 5 times). One not installed from this HomeHub's
 * page in the last hour (bought ready, or set up on another computer) is added only when the admin says it's
 * theirs (`mine`): a device on the Wi-Fi pretending to be a relay would otherwise be handed a key.
 */
export function adoptRelay(mac: unknown, name: unknown, mine?: unknown): RelayRow {
  const m = typeof mac === 'string' ? mac.toLowerCase() : '';
  const n = typeof name === 'string' ? name.trim() : '';
  if (!n || n.length > 60) throw new RelaySetupError('A name of up to 60 characters is required', 'VALIDATION_ERROR');
  const f = foundRelays().find((x) => x.mac === m);
  if (!f) throw new RelaySetupError('That relay isn’t on the network now: check it’s plugged in', 'NOT_FOUND');
  if (!f.installedHere && mine !== true) {
    throw new RelaySetupError('This relay wasn’t installed from this page in the last hour. Add it only if it’s yours.', 'NOT_INSTALLED_HERE');
  }
  if (f.provisionable === false) {
    throw new RelaySetupError('This relay was set up before, by another HomeHub or by hand. Reset it: unplug it and plug it back in 5 times, a few seconds apart, then set it up again from this page.', 'HAS_KEY');
  }
  const key = randomBytes(32).toString('base64');
  if (!f.address) throw new RelaySetupError('HomeHub can’t see this relay’s address yet: try again in a minute', 'NOT_FOUND');
  const { lastInsertRowid } = getDb().prepare('INSERT INTO ble_relays (name, host, api_key, mac, key_set, found_address) VALUES (?, ?, ?, ?, 0, ?)')
    .run(n, `${f.device}.local`, key, f.mac, f.address);
  emitBody();
  return relayRow(Number(lastInsertRowid))!;
}

/** The home's offset from UTC now, in minutes (−300 in New York in winter). */
export function utcOffsetMinutes(now = new Date()): number {
  const tz = getHomeSettings().timezone;
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(now).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.round((asUtc - Math.floor(now.getTime() / 1000) * 1000) / 60_000);
}

/** What the bridge needs to read the scale: the relays and their keys, and what to tell the scale. */
export function scaleConfig() {
  return {
    // A key to give goes only to the address the relay was at when the admin added it, and only if what answers
    // there has its hardware address (the bridge checks).
    relays: relayRows().map((r) => ({ id: r.id, name: r.name, host: r.host, key: r.api_key,
      ...(r.key_set ? {} : { setKey: true, mac: r.mac, address: r.found_address }) })),
    /** Seconds until the bridge asks again: soon while a key is waiting to be given. */
    pollSeconds: relayRows().some((r) => !r.key_set) ? 5 : 60,
    unit: householdUnit(),
    utcOffsetMinutes: utcOffsetMinutes(),
    lastWeightKg: lastWeightKg(),
  };
}
