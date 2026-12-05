/**
 * The kinds of device HomeHub knows, and how each behaves, in one table (docs/MESSAGE_CATALOG_PLAN.md,
 * "Device kinds: behaviour as configuration"). A new kind of device, or a change to what voice may do with
 * one, is an edit here, not a check added in a dozen places.
 *
 * For each kind:
 *   match      how a device is recognised: its driver, or a `kind` in its driver config (thermostats come
 *              from more than one driver).
 *   protected  always protected from plain switching by Chat, voice and AI assistants, marked or not.
 *   voice      what Chat, voice and Siri may do with on and off when it's protected:
 *                allow   do it;
 *                tap     never from words; in the app's Chat, offer a button to tap (nlp/offers.ts);
 *                refuse  never (a scene allowed to may still, see nlp/commands.ts).
 *   tag        the word the green tag under a Chat answer uses for it (closed, paused, sent home…).
 *   timers     the times offered on its tile, in minutes: while on ("Turn off after", "Close after",
 *              "Send home after") and while off ("Keep off for"). None for a thermostat, which has its
 *              schedule and Away mode instead.
 *
 * Safety rules that don't depend on the kind stay in code (devices/power.ts): a device named like a water
 * valve, or linked to a water shutoff, is always protected, and a device marked protected by hand is never
 * switched by words. This table can make a kind stricter, never looser than those.
 */

export type KindId = 'door' | 'camera' | 'speaker' | 'vacuum' | 'thermostat' | 'tv' | 'switch';
export type VoicePolicy = 'allow' | 'tap' | 'refuse';

export interface Kind {
  readonly id: KindId;
  readonly match: { readonly drivers?: readonly string[]; readonly configKind?: string };
  readonly protected?: boolean;
  readonly voice?: { readonly on: VoicePolicy; readonly off: VoicePolicy };
  readonly tag?: 'door' | 'camera' | 'speaker' | 'vacuum';
  readonly timers?: { readonly on: readonly number[]; readonly off: readonly number[] };
}

/** Lights, plugs and most things: an hour or more while on; kept off for a short while too (motion lights). */
const TIMERS = { on: [60, 120, 240], off: [15, 30, 60, 120, 240] } as const;

/** In the order they're tried: the first that matches is the device's kind. A thermostat before its driver's. */
export const KINDS: readonly Kind[] = [
  { id: 'thermostat', match: { configKind: 'thermostat' }, timers: { on: [], off: [] } },
  // Garage door openers. Closing is safe; opening one by mistake leaves the house open.
  { id: 'door', match: { drivers: ['meross'] }, protected: true, voice: { on: 'tap', off: 'allow' }, tag: 'door', timers: { on: [15, 30, 60], off: [] } },
  // Cameras. Resuming is safe; pausing one by words could let anyone near a speaker turn them off.
  { id: 'camera', match: { drivers: ['wyze'] }, protected: true, voice: { on: 'allow', off: 'refuse' }, tag: 'camera', timers: TIMERS },
  { id: 'speaker', match: { drivers: ['sonos'] }, tag: 'speaker', timers: TIMERS },
  // Sends it home part way through: a job runs an hour or two at most.
  { id: 'vacuum', match: { drivers: ['roomba'] }, tag: 'vacuum', timers: { on: [30, 60, 120], off: [] } },
  { id: 'tv', match: { drivers: ['lgtv'] }, timers: TIMERS },
  // Everything else: lights, plugs and switches.
  { id: 'switch', match: {}, timers: TIMERS },
];

type DeviceLike = { driver_type?: string | null; driver_config?: string | null };

function configKind(config: string | null | undefined): string | null {
  if (!config) return null;
  try { const k = JSON.parse(config)?.kind; return typeof k === 'string' ? k : null; } catch { return null; }
}

/** The device's kind, from the table. */
export function kindOf(device: DeviceLike): Kind {
  const ck = configKind(device.driver_config);
  return KINDS.find((k) =>
    (k.match.configKind !== undefined && k.match.configKind === ck)
    || (k.match.drivers !== undefined && !!device.driver_type && k.match.drivers.includes(device.driver_type))
    || (k.match.configKind === undefined && k.match.drivers === undefined))!;
}

export const isKind = (device: DeviceLike, id: KindId): boolean => kindOf(device).id === id;

/** The times its tile offers, on and off, in minutes. */
export const timersOf = (device: DeviceLike): { on: readonly number[]; off: readonly number[] } => kindOf(device).timers ?? TIMERS;

/** What Chat, voice and Siri may do with a protected device of this kind; `refuse` for kinds with no policy. */
export function voicePolicy(device: DeviceLike, on: boolean): VoicePolicy {
  const v = kindOf(device).voice;
  return v ? (on ? v.on : v.off) : 'refuse';
}
