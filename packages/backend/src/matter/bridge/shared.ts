import { getDb } from '../../db';
import { isProtectedDevice } from '../../devices/power';
import { isActiveServer } from '../../system/role';

/**
 * Which devices HomeHub may share with Apple Home, Google Home and Alexa, and what each shows as there.
 * Only plain on/off lights and plugs: anything with a safeguard in HomeHub (a garage door, a camera, a
 * water valve, a device marked protected) is never shared, since another assistant would bypass it.
 */

export type ShareKind = 'light' | 'plug';

/** Why a device can't be shared. */
export type ShareBlock = 'garage' | 'camera' | 'protected' | 'matter' | 'unsupported';

/** Drivers whose devices are plain on/off switches. */
const SWITCH_DRIVERS = new Set(['kasa', 'shelly', 'tuya']);

export interface ShareableRow {
  id: number;
  alias: string;
  driver_type: string;
  is_protected: number;
  nicknames: string | null;
  matter_share: number;
  matter_kind: string | null;
  matter_name: string | null;
}

export function shareBlock(d: Pick<ShareableRow, 'id' | 'alias' | 'driver_type' | 'is_protected'>): ShareBlock | null {
  if (d.driver_type === 'meross') return 'garage';
  if (d.driver_type === 'wyze') return 'camera';
  // A Matter device is usually in Google Home or Apple Home already; sharing it again shows it twice.
  if (d.driver_type === 'matter') return 'matter';
  if (!SWITCH_DRIVERS.has(d.driver_type)) return 'unsupported';
  if (isProtectedDevice(d)) return 'protected';
  return null;
}

const LIGHT_WORDS = /\b(?:lights?|lamps?|bulbs?|chandelier|sconces?|led|strip|pendant|lantern)\b|燈|灯|đèn/i;

/** What a device shows as when nobody has chosen: a light if any of its names says so, otherwise a plug. */
export function guessKind(alias: string, nicknames: string[] = []): ShareKind {
  return [alias, ...nicknames].some((n) => LIGHT_WORDS.test(n)) ? 'light' : 'plug';
}

const nicknamesOf = (raw: string | null): string[] => {
  try { const v = raw ? JSON.parse(raw) : []; return Array.isArray(v) ? v.filter((n) => typeof n === 'string') : []; } catch { return []; }
};

export const kindOf = (d: Pick<ShareableRow, 'alias' | 'nicknames' | 'matter_kind'>): ShareKind =>
  d.matter_kind === 'light' || d.matter_kind === 'plug' ? d.matter_kind : guessKind(d.alias, nicknamesOf(d.nicknames));

const COLUMNS = 'id, alias, driver_type, is_protected, nicknames, matter_share, matter_kind, matter_name';

/** Every device, for the Settings page. */
export function allForSharing(): ShareableRow[] {
  return getDb().prepare(`SELECT ${COLUMNS} FROM devices ORDER BY alias COLLATE NOCASE`).all() as ShareableRow[];
}

/** Devices ticked for sharing that still may be. A device that became protected after it was ticked drops out. */
export function sharedDevices(): (ShareableRow & { kind: ShareKind })[] {
  return (getDb().prepare(`SELECT ${COLUMNS} FROM devices WHERE matter_share = 1`).all() as ShareableRow[])
    .filter((d) => shareBlock(d) === null)
    .map((d) => ({ ...d, kind: kindOf(d) }));
}

/** Ticks (or unticks) every device that may be shared. Blocked ones are left alone. Returns how many changed. */
export function setAllShared(on: boolean): number {
  const ids = allForSharing().filter((d) => shareBlock(d) === null && (d.matter_share === 1) !== on).map((d) => d.id);
  const set = getDb().prepare('UPDATE devices SET matter_share = ? WHERE id = ?');
  getDb().transaction(() => { for (const id of ids) set.run(on ? 1 : 0, id); })();
  return ids.length;
}

/** A device still named by its address, e.g. "192.168.86.208": it would show as that number in the other app. */
export const unnamed = (alias: string): boolean => /^\d{1,3}(?:\.\d{1,3}){3}$/.test(alias.trim());

/** The name the other apps get: the one chosen for them, or the device's own. */
export const appLabelOf = (d: Pick<ShareableRow, 'alias' | 'matter_name'>): string => labelFor(d.matter_name?.trim() || d.alias);

/** A name chosen for the other apps, as saved: trimmed, at most 32 bytes (Matter's limit), or null for the device's own. */
export function cleanAppName(raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (typeof raw !== 'string') throw new Error('name must be text');
  const name = raw.replace(/\s+/g, ' ').trim();
  if (!name) return null;
  if (Buffer.byteLength(name) > 32) throw new Error('A name for the other apps can be at most 32 characters (fewer for 廣東話 or tiếng Việt).');
  return name;
}

/** The name shown in the other app. Matter allows 32 bytes. */
export function labelFor(alias: string): string {
  const bytes = Buffer.from(alias, 'utf8');
  if (bytes.length <= 32) return alias;
  let cut = 32;
  while (cut > 0 && (bytes[cut] & 0xc0) === 0x80) cut--;   // don't split a character
  return bytes.subarray(0, cut).toString('utf8');
}

/** The app a Matter vendor ID belongs to, for Activity and the Settings page. */
export function appName(vendorId: number | undefined, label?: string): string {
  switch (vendorId) {
    case 0x1349: return 'Apple Home';
    // Apple adds this second pairing itself, so its devices can share the accessory again. Leave it.
    case 0x1384: return 'Apple Home (iCloud Keychain)';
    case 0x6006: return 'Google Home';
    case 0x1217: return 'Alexa';
    case 0x110a: return 'SmartThings';
    default: return label?.trim() || 'another app';
  }
}

/**
 * Whether sharing is turned on, read without loading matter.js. bridge.ts owns the setting. Never on a
 * backup HomeHub: two bridges answering for the same home would confuse the apps.
 */
export function sharingOn(): boolean {
  if (!isActiveServer()) return false;
  const row = getDb().prepare("SELECT value FROM settings WHERE key = 'matter_bridge'").get() as { value: string } | undefined;
  try { return !!(row && JSON.parse(row.value).enabled); } catch { return false; }
}
