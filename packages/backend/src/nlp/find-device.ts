import { getDb } from '../db';
import { isProtectedDevice, type PowerDevice } from '../devices/power';

export interface NamedDevice {
  id:    number;
  alias: string;
  [column: string]: unknown;
}

export type DeviceMatch =
  | { device: NamedDevice }
  | { error: string; candidates?: string[] };

import { fold, normalize } from './fold';
export { normalize };

const singular = (name: string) => name.split(/\s+/).map((word) => word.replace(/s$/, '')).join(' ');

/** People say "light" and "lamp" interchangeably, so "office light" can mean "office lamp". */
const lampAsLight = (name: string) => singular(name).replace(/\blamp\b/g, 'light');

const containsWords = (alias: string, wanted: string) =>
  ` ${singular(alias)} `.includes(` ${singular(wanted)} `);

function namesOf(device: NamedDevice): string[] {
  let nicknames: unknown = [];
  try {
    nicknames = JSON.parse(String(device.nicknames ?? '[]'));
  } catch { /* a bad value shouldn't stop the alias from matching */ }
  const extra = Array.isArray(nicknames) ? nicknames.map(String) : [];
  return [device.alias, ...extra];
}

const deviceNames = (device: NamedDevice) => namesOf(device).map(normalize);

/** Each device's names, as typed: its alias, then its nicknames. */
export function listDeviceNameGroups(): string[][] {
  const devices = getDb().prepare('SELECT * FROM devices').all() as NamedDevice[];
  return devices.map(namesOf);
}

/** Every name and nickname, as typed. Speech recognition uses these as hints. */
export function listDeviceNames(): string[] {
  const devices = getDb().prepare('SELECT * FROM devices').all() as NamedDevice[];
  const rooms = devices.map((d) => d.room).filter((room): room is string => typeof room === 'string');
  return [...new Set([...devices.flatMap(namesOf), ...rooms])];
}

export interface NamedScene {
  id:   number;
  name: string;
}

// Speech recognition may hear "Goodnight" as "good night". Any letters count, so a scene can have a
// Cantonese, Mandarin or Vietnamese name too: 廚房早晨 and 厨房早晨, "Chúc ngủ ngon" and "chuc ngu ngon", match.
const sceneKey = (name: string) => fold(name).replace(/[^\p{L}\p{N}]/gu, '');

const parseNames = (value: unknown): string[] => {
  try {
    const list = JSON.parse(String(value ?? '[]'));
    return Array.isArray(list) ? list.map(String) : [];
  } catch {
    return [];
  }
};

/** Scene names and the extra names taught for them. */
export function listSceneNames(): string[] {
  const scenes = getDb().prepare('SELECT name, nicknames FROM scenes').all() as { name: string; nicknames: string | null }[];
  return scenes.flatMap((scene) => [scene.name, ...parseNames(scene.nicknames)]);
}

/** Finds a scene by its whole name or a taught name. A scene can switch many devices, so nothing partial counts. */
export function findScene(name: string): NamedScene | null {
  const wanted = sceneKey(name);
  if (!wanted) return null;
  const scenes = getDb().prepare('SELECT id, name, nicknames FROM scenes').all() as (NamedScene & { nicknames: string | null })[];
  const found = scenes.find((scene) => sceneKey(scene.name) === wanted)
    ?? scenes.find((scene) => parseNames(scene.nicknames).some((n) => sceneKey(n) === wanted));
  return found ? { id: found.id, name: found.name } : null;
}

/**
 * Devices in a room, or sharing a nickname such as "living room lights".
 * Sharing one is deliberate, so unlike an unclear partial name it means
 * all of them. A name that's also a device's real name is never a group.
 */
export function findDeviceGroup(name: string): NamedDevice[] {
  const wanted = normalize(name);
  if (!wanted) return [];

  const devices = getDb().prepare('SELECT * FROM devices').all() as NamedDevice[];
  if (devices.some((d) => normalize(d.alias) === wanted)) return [];

  const room = devices.filter((d) => typeof d.room === 'string' && normalize(d.room) === wanted);
  if (room.length) return room;

  // 熄廚房: a room said in Chinese, for a room named in English, as "turn off the kitchen".
  const said = ZH_ROOMS.find(([re]) => re.test(name.trim()))?.[1];
  if (said) {
    // Not its cameras: 開客廳 means the lights, and a camera paused for privacy stays paused.
    const inRoom = devices.filter((d) => typeof d.room === 'string' && roomKeys(d.room).some((k) => said.includes(k))
      && d.driver_type !== 'wyze' && d.driver_type !== 'ring');
    if (inRoom.length) return inRoom;
  }

  const group = devices.filter((d) =>
    namesOf(d).slice(1).some((nickname) => singular(normalize(nickname)) === singular(wanted)));
  if (group.length > 1) return group;

  const sides = sideBySide(wanted, devices);
  if (sides.length) return sides;

  return roomLights(wanted, name, devices);
}

/**
 * Rooms said in Chinese, for rooms named in English. Not the garage: 車房 alone isn't taken as every
 * device there (its door). Cameras are left out (above).
 */
const ZH_ROOMS: [RegExp, string[]][] = [
  [/^(?:廚房|厨房)$/, ['kitchen']],
  [/^(?:客廳|客厅|大廳|大厅)$/, ['living room', 'living', 'family room']],
  [/^(?:主人房|主卧|主臥|主卧室|主臥室)$/, ['master bedroom', 'master room', 'master']],
  [/^(?:書房|书房)$/, ['office', 'study']],
  [/^(?:飯廳|饭厅|餐廳|餐厅)$/, ['dining room', 'dining']],
  [/^(?:地庫|地库|地下室)$/, ['basement']],
];

/** Words that tell two of a pair apart: "Brenden's left bedside lamp" and "… right …". */
const SIDE = new Set(['left', 'right', 'upper', 'lower', 'front', 'back', 'top', 'bottom', 'inner', 'outer', 'north', 'south', 'east', 'west']);

/**
 * "Brenden's bedside lamp(s)": the name of a pair without the word that tells them apart, meaning both
 * (from Chat, 2026-12-02). Only when two or more fit, each differing by that one word.
 */
function sideBySide(wanted: string, devices: NamedDevice[]): NamedDevice[] {
  const w = singular(wanted);
  if (w.split(' ').length < 2) return [];
  const fits = devices.filter((d) => namesOf(d).some((n) => {
    const a = singular(normalize(n)).split(' ');
    return a.some((word, i) => SIDE.has(word) && [...a.slice(0, i), ...a.slice(i + 1)].join(' ') === w);
  }));
  return fits.length >= 2 ? fits : [];
}

/**
 * A room's name, and the name without "room": "Brenden's room" is also "Brenden's". A bedroom is
 * also a room, as people say it: "Master bedroom" is the "master room" (主人房) and the "master".
 */
const roomKeys = (room: string) => {
  const key = normalize(room);
  return [key, key.replace(/\s+room$/, ''), key.replace(/\s+bedroom$/, ' room'), key.replace(/\s+bedroom$/, '')].filter(Boolean);
};

/** Names that say a device isn't a light, so "<room> lights" leaves it alone. */
export const NOT_A_LIGHT = /\b(?:fans?|heaters?|tvs?|television|valves?|doors?|garage|pumps?|cameras?|cams?|speakers?|thermostats?|chargers?|ac|air|humidifiers?|dehumidifiers?|purifiers?|kettles?|coffee|printers?|routers?|plugs?|vacuums?|roombas?)\b/i;

const thermostatKind = (config: string | null | undefined) => {
  try { return !!config && JSON.parse(config)?.kind === 'thermostat'; } catch { return false; }
};

/**
 * Whatever its name, a robot vacuum, a TV, a speaker or a thermostat is never one of a room's
 * lights: "turn on the kitchen light" turned on Kitchen Thermostat too (Voice PE, 2026-11-27).
 */
export const notALight = (d: { alias: string; driver_type?: string | null; driver_config?: string | null }) =>
  NOT_A_LIGHT.test(d.alias) || d.driver_type === 'roomba' || d.driver_type === 'lgtv' || d.driver_type === 'sonos'
  || thermostatKind(d.driver_config);

/**
 * "Brenden's lights", "kitchen lamps": the lights in a room, meaning every
 * device there that isn't protected and isn't named as something else, such
 * as a fan. Speech recognition often hears "light" for "lights", so the
 * singular counts too, unless the name already fits one device ("my office
 * light").
 */
function roomLights(wanted: string, spoken: string, devices: NamedDevice[]): NamedDevice[] {
  const match = wanted.match(/^(.+?)\s+(?:lights?|lamps?)$/);
  if (!match) return [];
  const place = match[1];
  const inRoom = devices.filter((d) => typeof d.room === 'string' && roomKeys(d.room).includes(place));
  if (!inRoom.length) return [];
  if ('device' in findDeviceByName(spoken)) return [];
  return inRoom.filter((d) => !notALight(d as NamedDevice & { driver_type?: string; driver_config?: string | null })
    && !isProtectedDevice(d as unknown as PowerDevice));
}

const AND_WORDS = new Set(['and', 'plus', 'also', 'và', 'với', 'cùng', '&']);
/** Words around a name that don't change what's meant. */
const FILLER_WORDS = new Set(['the', 'a', 'my', 'please', 'now', 'pls', 'thanks', 'thank', 'you', 'đi', 'nhé', 'nha', 'ạ', 'giùm', 'giúp', 'cho', 'tôi', 'mình', 'em', 'anh', 'chị', 'luôn']);
/** Words that say when, whether or how long: never left out of a command. */
const MEANING_WORDS = new Set([
  'every', 'each', 'daily', 'at', 'in', 'on', 'for', 'until', 'till', 'after', 'before', 'when', 'whenever', 'if', 'unless',
  'tomorrow', 'tonight', 'today', 'morning', 'afternoon', 'evening', 'night', 'sunset', 'sunrise', 'dusk', 'dawn',
  'minute', 'minutes', 'hour', 'hours', 'second', 'seconds', 'am', 'pm', 'o\'clock', 'schedule', 'timer',
  'not', "don't", 'dont', 'never', 'no', 'stop', 'is', 'are', 'was', 'were', 'what', 'why', 'how', 'which',
  'đừng', 'không', 'chưa', 'mai', 'tối', 'sáng', 'chiều', 'đêm', 'phút', 'giờ', 'tiếng', 'lúc', 'khi', 'nếu', 'sau', 'trước',
  'hàng', 'mỗi', 'hẹn', 'đến', 'tới', 'có',
  // Another on or off word: "turn off, turn on …" said both.
  'turn', 'switch', 'off', 'bật', 'tắt', 'mở', 'đóng',
]);

/**
 * The home's name inside a longer one: "đèn bếp sầu riêng" (a word misheard after it, 2026-12-06) or
 * "the kitchen lights please now" → "đèn bếp" and "kitchen lights". Only whole names count (a device's
 * alias or nickname, a shared nickname, a room), never part of one, and only when every name in it means
 * the same devices: "kitchen lights in the bedroom" names two things, so it's null. Null too when the
 * whole name is already one.
 */
export function knownNameWithin(name: string): string | null {
  const words = normalize(name).split(' ').filter(Boolean);
  if (words.length < 2 || words.length > 12) return null;
  // "Kitchen lights and the bedroom": two things asked for, so not just the one it knows.
  if (words.some((w) => AND_WORDS.has(w)) || /[同和及跟]/.test(name)) return null;
  const devices = getDb().prepare('SELECT * FROM devices').all() as NamedDevice[];
  const rooms = new Set(devices.flatMap((d) => (typeof d.room === 'string' ? roomKeys(d.room) : [])));
  // A guess only ever means lights and plugs: a room on its own takes in its thermostat and speaker ("turn on
  // the kitchen like this" turned on Kitchen Thermostat and the Sonos, in the replay of 2026-12-06), and a
  // camera, a garage door, the vacuum or a protected device is never guessed.
  // (Cameras and garage doors are always protected; the vacuum, TVs, speakers and thermostats aren't lights.)
  const safe = (d: NamedDevice) => !notALight(d as Parameters<typeof notALight>[0]) && !isProtectedDevice(d as unknown as PowerDevice);
  const idsOf = (span: string): string | null => {
    if (rooms.has(span) || ZH_ROOMS.some(([re]) => re.test(span))) return null;
    const exact = devices.filter((d) => deviceNames(d).includes(span));
    const found = exact.length ? exact : findDeviceGroup(span);
    if (!found.length || !found.every(safe)) return null;
    return found.map((d) => d.id).sort((a, b) => a - b).join(',');
  };
  if (idsOf(words.join(' '))) return null;
  // Every span that's a name, then only those not inside a longer one.
  const spans: { from: number; to: number; text: string; ids: string }[] = [];
  for (let from = 0; from < words.length; from++) {
    for (let to = from + 1; to <= words.length; to++) {
      if (to - from === words.length) continue;
      const text = words.slice(from, to).join(' ');
      const ids = idsOf(text);
      if (ids) spans.push({ from, to, text, ids });
    }
  }
  const widest = spans.filter((s) => !spans.some((o) => o !== s && o.from <= s.from && o.to >= s.to && o.to - o.from > s.to - s.from));
  if (!widest.length || new Set(widest.map((s) => s.ids)).size > 1) return null;
  const best = widest.reduce((a, b) => (b.to - b.from > a.to - a.from ? b : a));
  // What's left must be words no device's name uses ("sầu riêng", "please now"): "ceiling lights in the
  // kitchen" isn't just "kitchen", the room, which would switch its thermostat and speaker too.
  const vocabulary = new Set(devices.flatMap((d) => [...deviceNames(d), ...(typeof d.room === 'string' ? [normalize(d.room)] : [])])
    .flatMap((n) => n.split(' ')));
  const left = words.filter((_, i) => i < best.from || i >= best.to);
  if (left.some((w) => vocabulary.has(w))) return null;
  // And only a word or two misheard: "every day at sunset", "if it's dark", "đừng" or "lúc 7 giờ" change what's
  // meant (when, whether), so they're left to the readers and the model that know them.
  if (left.some((w) => MEANING_WORDS.has(w) || /\d/.test(w))) return null;
  if (left.filter((w) => !FILLER_WORDS.has(w)).length > 2) return null;
  return best.text;
}

/**
 * Resolve a spoken or typed name to one device. Models and people often drop
 * part of a name ("office lamp" for "My office lamp"), so a partial match of
 * whole words is accepted, but only if it fits exactly one device. This can
 * switch real hardware, including a water valve, so an unclear name is never
 * guessed. Whole words matter: "it" must not match "kitchen lights".
 */
export function findDeviceByName(name: string): DeviceMatch {
  const wanted = normalize(name);
  if (!wanted) return { error: 'No device name was given.' };

  const devices = getDb().prepare('SELECT * FROM devices').all() as NamedDevice[];

  const exact = devices.filter((d) => deviceNames(d).includes(wanted));
  if (exact.length === 1) return { device: exact[0] };

  const partial = exact.length ? exact : devices.filter((d) => deviceNames(d).some((n) => containsWords(n, wanted)));
  if (partial.length === 1) return { device: partial[0] };

  // Only tried when nothing matched, so it can't change a name that already works.
  const loose = partial.length ? partial : devices.filter((d) =>
    deviceNames(d).some((n) => containsWords(lampAsLight(n), lampAsLight(wanted))));
  if (loose.length === 1) return { device: loose[0] };

  if (loose.length > 1) {
    const candidates = loose.map((d) => `"${d.alias}"`);
    return { error: `"${name}" could mean ${candidates.join(', ')}. Ask the user which one they mean.`, candidates };
  }
  return { error: `Device "${name}" not found. Use list_devices to see available devices.` };
}
