/**
 * A device that got a new address from the router is followed there. Brenden's right bedside lamp stopped
 * answering at 192.168.86.45 on 2026-12-05 and answered at .34 for five days, working in the Kasa app,
 * while HomeHub kept asking its old address (2026-12-10). HomeHub notes each device's hardware address as
 * it answers (net_mac), and the computer's address table says where that hardware answers now (after a sweep
 * of the network, when it isn't in the table yet); a Tuya plug, whose hardware address may not have been noted,
 * is also found by its own id, which it announces on the network. When the device really answers there, its
 * address is updated, keeping its schedules, scenes and nicknames. An address saved with a port
 * ("192.168.86.201:80") keeps its port.
 *
 * Cameras follow theirs through the camera bridge (cameras/watch.ts); wave sensors (wave/wave.ts) and motion
 * sensors (sensors/motion.ts) theirs; voice speakers are found by name (voice-bridge speakers.py).
 */
import { getDb } from '../db';
import { getDriver } from '../drivers/registry';
import { findHardware } from '../cameras/picture-status';
import { logger } from '../logger';

export interface Moving { id: number; alias: string; ip: string; driverType: string; config?: Record<string, unknown> }

/** Where to look and how to ask, given apart in tests. */
export interface MoveReach {
  /** Where this hardware address answers now; null when it isn't on the network. */
  addressOf: (mac: string) => string | null | Promise<string | null>;
  /** Where a Tuya plug with this id announces itself; null when it isn't heard. */
  tuyaAt?: (deviceId: string, d: Moving) => Promise<string | null>;
  /** Whether the device answers at that address, asked as it's usually asked. */
  answers: (d: Moving, ip: string) => Promise<boolean>;
}

const TUYA_LISTEN_S = 8;

const REAL: MoveReach = {
  addressOf: async (mac) => { try { return await findHardware(mac); } catch { return null; } },
  tuyaAt: async (deviceId, d) => {
    try {
      // tuyapi listens for the plug's own announcement (every few seconds), which carries its id and address.
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const TuyAPI = require('tuyapi');
      const c = d.config ?? {};
      const t = new TuyAPI({ id: deviceId, key: String(c['localKey'] ?? c['key'] ?? '0'.repeat(16)), version: String(c['version'] ?? '3.3') });
      await t.find({ timeout: TUYA_LISTEN_S });
      return typeof t.device?.ip === 'string' ? t.device.ip : null;
    } catch { return null; }
  },
  answers: async (d, ip) => {
    try { await getDriver(d.driverType).getPower(ip, d.config); return true; } catch { return false; }
  },
};

/** How often one device not answering is looked for elsewhere. */
export const LOOK_EVERY_MS = 10 * 60_000;
const lookedAt = new Map<number, number>();

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/** "192.168.86.201:80" → its address and port. */
export function hostAndPort(saved: string): { host: string; port: string | null } {
  const m = /^(.+):(\d{1,5})$/.exec(saved);
  return m && IPV4.test(m[1]) ? { host: m[1], port: m[2] } : { host: saved, port: null };
}

/**
 * Looks for a device not answering at its address, and moves it to where it answers now. Returns the new
 * address, or null: not found elsewhere, not answering there, looked lately, or another device has it.
 */
export async function followMove(d: Moving, reach: MoveReach = REAL, now = Date.now()): Promise<string | null> {
  const { host, port } = hostAndPort(d.ip);
  // Cameras have their own way; Matter and cloud devices have no address of this kind.
  if (d.driverType === 'wyze' || !IPV4.test(host)) return null;
  if (now - (lookedAt.get(d.id) ?? -Infinity) < LOOK_EVERY_MS) return null;
  lookedAt.set(d.id, now);

  const db = getDb();
  const row = db.prepare('SELECT mac, net_mac FROM devices WHERE id = ?').get(d.id) as { mac: string | null; net_mac: string | null } | undefined;
  const mac = row?.net_mac ?? row?.mac;
  let found = mac ? await reach.addressOf(mac) : null;
  const tuyaId = d.driverType === 'tuya' && typeof d.config?.['deviceId'] === 'string' ? d.config['deviceId'] as string : null;
  if ((!found || found === host) && tuyaId && reach.tuyaAt) found = await reach.tuyaAt(tuyaId, d);
  if (!found || found === host || !IPV4.test(found)) return null;
  const at = port ? `${found}:${port}` : found;

  // Another device is saved at that address: it moved too, or it's stale. Discover sorts that out with a person.
  const taken = db.prepare('SELECT alias FROM devices WHERE (ip = ? OR ip = ? OR ip LIKE ?) AND id != ?').get(at, found, `${found}:%`, d.id) as { alias: string } | undefined;
  if (taken) {
    logger.warn({ id: d.id, from: d.ip, to: at, holder: taken.alias }, `${d.alias} answers at a new address that ${taken.alias} is saved at; not moved`);
    return null;
  }
  // Its own hardware is at that address; it must also answer there as itself, so nothing else is switched.
  if (!(await reach.answers(d, at))) return null;

  const moved = db.prepare('UPDATE devices SET ip = ? WHERE id = ? AND ip = ? AND NOT EXISTS (SELECT 1 FROM devices WHERE ip = ?)')
    .run(at, d.id, d.ip, at).changes > 0;
  if (!moved) return null;
  logger.info({ id: d.id, from: d.ip, to: at }, `${d.alias} got a new address from the router; HomeHub follows it there`);
  return at;
}

/** For tests: forget when each device was last looked for. */
export function forgetLooks(): void { lookedAt.clear(); }
