import { getDb } from '../db';
import { getHomeSettings } from '../home/home-settings';
import { householdUnit, lastWeightKg } from './body';

/**
 * Bluetooth relays: small ESPHome boards (Bluetooth proxies) near a Bluetooth device the HomeHub computer
 * can't hear, such as the bathroom scale downstairs. The voice bridge connects to each, with its API key,
 * and reads the scale through it (voice-bridge homehub_voice/scale.py). Whether it's connected is what
 * the bridge last said, kept in memory: a restart shows "waiting" until it checks in again.
 */

export interface RelayRow { id: number; name: string; host: string; api_key: string; created_at: string }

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
    id: r.id, name: r.name, host: r.host, hasKey: !!r.api_key,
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
  for (const it of items) {
    if (!it || typeof it !== 'object') continue;
    const { id, connected, error, scaleSeenAt } = it as Record<string, unknown>;
    if (!Number.isInteger(id) || !relayRow(id as number)) continue;
    const seen = typeof scaleSeenAt === 'string' && !Number.isNaN(Date.parse(scaleSeenAt)) ? new Date(scaleSeenAt).toISOString() : null;
    status.set(id as number, {
      connected: connected === true,
      error: typeof error === 'string' && error ? error.slice(0, 200) : null,
      reportedAt: now,
      scaleSeenAt: seen ?? status.get(id as number)?.scaleSeenAt ?? null,
    });
  }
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
    relays: relayRows().map((r) => ({ id: r.id, name: r.name, host: r.host, key: r.api_key })),
    unit: householdUnit(),
    utcOffsetMinutes: utcOffsetMinutes(),
    lastWeightKg: lastWeightKg(),
  };
}
