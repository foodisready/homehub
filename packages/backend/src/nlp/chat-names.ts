/**
 * The names Chat suggests while someone types ("turn on kit…" → Kitchen lights): each device with its
 * nicknames, room and whether it's on, what Chat may do with it, and the scenes. The app matches them
 * itself, on the phone, so nothing is sent while typing.
 *
 * mayOn and mayOff follow what Chat and voice are allowed to do (assistantMaySwitch): a protected device
 * isn't offered at all, and a garage door only to close.
 */
import { getDb } from '../db';
import { getCachedState } from '../kasa/device.cache';
import { assistantMaySwitch, isProtectedDevice } from '../devices/power';
import { isCamera, isGarageDoor } from './commands';
import { notALight } from './find-device';

export interface ChatName {
  name: string;
  nicknames: string[];
  room: string | null;
  /** On now; null when it isn't known (offline, or never read). */
  on: boolean | null;
  mayOn: boolean;
  mayOff: boolean;
  /** A light, for "<room> lights"; a garage door is said "open" and "close". */
  kind: 'light' | 'door' | 'other';
}

export interface ChatNames { devices: ChatName[]; scenes: { name: string; nicknames: string[] }[]; rooms: string[] }

const list = (v: string | null): string[] => {
  try { const a = JSON.parse(v ?? '[]'); return Array.isArray(a) ? a.map(String).filter(Boolean) : []; } catch { return []; }
};

export function chatNames(): ChatNames {
  const db = getDb();
  const rows = db.prepare('SELECT id, alias, nicknames, room, driver_type, driver_config, is_protected FROM devices ORDER BY alias').all() as
    { id: number; alias: string; nicknames: string | null; room: string | null; driver_type: string | null; driver_config: string | null; is_protected: number }[];
  const devices: ChatName[] = [];
  for (const d of rows) {
    const dev = { ...d, driver_type: d.driver_type ?? undefined };
    const mayOn = assistantMaySwitch(dev, true);
    const mayOff = assistantMaySwitch(dev, false);
    if (!mayOn && !mayOff) continue;
    const cached = isCamera(d) ? undefined : getCachedState(d.id);
    devices.push({
      name: d.alias,
      nicknames: list(d.nicknames),
      room: d.room?.trim() || null,
      on: cached?.online ? cached.state : null,
      mayOn, mayOff,
      kind: isGarageDoor(d) ? 'door' : !isCamera(d) && !isProtectedDevice(dev) && !notALight(d) ? 'light' : 'other',
    });
  }
  const scenes = (db.prepare('SELECT name, nicknames FROM scenes ORDER BY name').all() as { name: string; nicknames: string | null }[])
    .map((s) => ({ name: s.name, nicknames: list(s.nicknames) }));
  const rooms = [...new Set(devices.map((d) => d.room).filter((r): r is string => !!r))].sort((a, b) => a.localeCompare(b));
  return { devices, scenes, rooms };
}
