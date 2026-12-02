/**
 * Read-only tools for any AI that answers for HomeHub: how warm each room is, what a device or room
 * is doing now, and the water sensors. The same tools serve the chat model on this HomeHub, Claude
 * Haiku, and the MCP server (through GET/POST /api/nlp/tools), so a question its rules miss still gets
 * a true answer rather than a guess.
 *
 * Read only: nothing here switches or changes anything, so a misread question can't do harm.
 * Temperatures are in the home's unit, rounded, as a person would say them.
 */
import { getDb } from '../db';
import { getCachedState } from '../kasa/device.cache';
import { findDeviceByName, findDeviceGroup, type NamedDevice } from './find-device';
import { isCamera, isGarageDoor, isThermostat, isVacuum } from './commands';
import { temperatureUnit } from '../home/weather';
import type { ThermostatView } from '../thermostat/thermostat';

export const STATE_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'get_thermostats',
      description: 'The temperature inside, room by room, from each thermostat: the temperature now, the mode (heat, cool, auto or off), '
        + 'what it is set to, whether it is heating or cooling right now, and its room. Use for "what\'s the temperature in the kitchen?", '
        + '"is it cold upstairs?" or "how warm is the house?". The weather outside is get_weather.',
      parameters: {
        type: 'object',
        properties: {
          room: { type: 'string', description: 'A room or thermostat name, e.g. "kitchen" or "upstairs". Leave out for every thermostat.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_device_state',
      description: 'What a device, or every device in a room, is doing now: on or off, a garage door open or closed, a camera watching '
        + 'or paused, the robot vacuum cleaning or docked, power in watts where known, a thermostat\'s temperature, and offline '
        + 'devices. Use for "is the porch light on?", "is the garage door open?" or "what\'s on in the kitchen?".',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'A device name, a room, or a shared name, exactly as listed.' },
        },
        required: ['name'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_water_sensors',
      description: 'The water flow sensors: whether water is running now and how fast, any leak alert, and whether each sensor is '
        + 'reporting. Use for "is any water running?" or "is there a leak?".',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_openings',
      description: 'What\'s open: each garage door (open, closed or not answering, and for how long) and the alarm\'s doors and '
        + 'windows, including ones the alarm panel isn\'t watching. Use for "is everything closed?", "is anything open?" or '
        + '"did I leave the back door open?".',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_low_batteries',
      description: 'Devices whose battery is low: the alarm\'s door, window and motion sensors (the ones its panel beeps for), and '
        + 'Ring battery cameras at 20% or less. Use for "which batteries are low?" or "why is the alarm panel beeping?".',
      parameters: { type: 'object', properties: {} },
    },
  },
] as const;

export const STATE_TOOL_NAMES = new Set<string>(STATE_TOOLS.map((t) => t.function.name));

const round = (c: number | null, unit: 'F' | 'C') => (c == null ? null : unit === 'F' ? Math.round(c * 9 / 5 + 32) : Math.round(c * 10) / 10);

/** A thermostat as a model should read it: in the home's unit, no internals. */
function thermostatFacts(v: ThermostatView) {
  const u = v.unit;
  return {
    name: v.alias,
    room: v.room,
    temperature: round(v.temperature, u),
    mode: v.mode,
    ...(v.mode === 'heat' || v.mode === 'auto' ? { heat_to: round(v.heat, u) } : {}),
    ...(v.mode === 'cool' || v.mode === 'auto' ? { cool_to: round(v.cool, u) } : {}),
    running: v.running,
    online: v.online,
    ...(v.online ? {} : { note: 'Offline: these are its last known values.' }),
  };
}

const listThermostats = async () => (await import('../thermostat/thermostat')).listThermostats();

type Row = NamedDevice & { room?: string | null; driver_type?: string | null; driver_config?: string | null };

function deviceFacts(d: Row, thermostats: ThermostatView[]) {
  const c = getCachedState(d.id);
  const base = { name: d.alias, room: d.room ?? null };
  if (isThermostat(d)) {
    const t = thermostats.find((v) => v.id === d.id);
    return t ? { ...base, kind: 'thermostat', ...thermostatFacts(t), name: d.alias } : { ...base, kind: 'thermostat', online: false };
  }
  if (!c || !c.online) return { ...base, state: 'offline' };
  const kind = isGarageDoor(d) ? 'garage door' : isCamera(d) ? 'camera' : isVacuum(d) ? 'robot vacuum' : 'switch';
  const state = isGarageDoor(d) ? (c.state ? 'open' : 'closed')
    : isCamera(d) ? (c.state ? 'watching' : 'paused')
    : isVacuum(d) ? (c.state ? 'cleaning' : 'docked')
    : c.state ? 'on' : 'off';
  return { ...base, kind, state, ...(c.wattage != null ? { watts: Math.round(c.wattage * 10) / 10 } : {}) };
}

function waterSensors() {
  const db = getDb();
  const sensors = db.prepare("SELECT id, alias, type, last_seen_at, stale_since, snoozed_until, pending_state FROM sensors ORDER BY alias").all() as
    { id: number; alias: string; type: string; last_seen_at: string | null; stale_since: string | null; snoozed_until: string | null; pending_state: string }[];
  if (!sensors.length) return { sensors: [], note: 'This home has no water sensors.' };
  return {
    sensors: sensors.map((s) => {
      // A reading from the last five minutes is "now".
      const last = db.prepare("SELECT rate_m3h FROM flow_readings WHERE sensor_id = ? AND recorded_at >= datetime('now', '-5 minutes') ORDER BY recorded_at DESC LIMIT 1").get(s.id) as { rate_m3h: number } | undefined;
      const event = db.prepare("SELECT alert_level, start_time FROM flow_events WHERE sensor_id = ? AND status = 'active' ORDER BY start_time DESC LIMIT 1").get(s.id) as { alert_level: number; start_time: string } | undefined;
      const lpm = last ? Math.round(last.rate_m3h * 1000 / 60 * 10) / 10 : null;
      return {
        name: s.alias,
        reporting: !s.stale_since && !!s.last_seen_at,
        water_running: !!event || s.pending_state === 'flowing' || (lpm != null && lpm > 0),
        ...(lpm != null ? { litres_per_minute: lpm, gallons_per_minute: Math.round(lpm / 3.785 * 10) / 10 } : {}),
        ...(event ? { running_since_utc: event.start_time, leak_alert: event.alert_level > 0 } : {}),
        ...(s.snoozed_until && s.snoozed_until > new Date().toISOString() ? { alerts_snoozed_until_utc: s.snoozed_until } : {}),
      };
    }),
  };
}

/** Runs one of STATE_TOOLS. Never throws: a problem comes back as { error }, for the model to say. */
export async function runStateTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  try {
    switch (name) {
      case 'get_thermostats': {
        const all = await listThermostats();
        if (!all.length) return { thermostats: [], note: 'This home has no thermostats in HomeHub.' };
        const room = String(args.room ?? '').trim();
        let pick = all;
        if (room) {
          const { readIndoorQuestion } = await import('./indoor');
          // The indoor rule's place words ("upstairs" for 2nd Floor, 主人房), then the device finder.
          const heard = readIndoorQuestion(`temperature in the ${room}`, all) ?? readIndoorQuestion(`${room}幾度`, all);
          const ids = heard?.ids ?? findDeviceGroup(room).map((d) => d.id);
          const one = ids.length ? null : findDeviceByName(room);
          const found = ids.length ? ids : one && 'device' in one ? [one.device.id] : [];
          pick = all.filter((v) => found.includes(v.id));
          if (!pick.length) return { error: `No thermostat is in ${room}. Thermostats: ${all.map((v) => `${v.alias} (${v.room ?? 'no room'})`).join(', ')}.` };
        }
        return { unit: temperatureUnit() === 'F' ? 'Fahrenheit' : 'Celsius', thermostats: pick.map(thermostatFacts) };
      }
      case 'get_device_state': {
        const wanted = String(args.name ?? '').trim();
        if (!wanted) return { error: 'name is required.' };
        const group = findDeviceGroup(wanted) as Row[];
        const one = group.length ? null : findDeviceByName(wanted);
        if (one && 'error' in one) return { error: one.error };
        const devices = group.length ? group : [one!.device as Row];
        const thermostats = devices.some(isThermostat) ? await listThermostats() : [];
        return { unit: temperatureUnit() === 'F' ? 'Fahrenheit' : 'Celsius', devices: devices.map((d) => deviceFacts(d, thermostats)) };
      }
      case 'get_openings': {
        const { openingsView } = await import('../home/openings');
        const v = openingsView();
        if (!v.items.length) return { items: [], note: 'HomeHub has no garage door openers or alarm door and window sensors.' };
        return { now: new Date().toISOString(), items: v.items.map((i) => ({ name: i.name, kind: i.kind, state: i.state === 'unwatched' ? 'not watched by the alarm, so unknown' : i.state, ...(i.openSince ? { openSince: i.openSince } : {}) })) };
      }
      case 'get_low_batteries': {
        const { lowBatteries } = await import('../devices/batteries');
        const low = await lowBatteries();
        return { low: low.map((b) => ({ name: b.name, kind: b.kind === 'ring-camera' ? 'Ring camera' : 'alarm sensor', ...(b.level !== null ? { percent: b.level } : {}) })) };
      }
      case 'get_water_sensors':
        return waterSensors();
      default:
        return { error: `Unknown tool: ${name}` };
    }
  } catch (err) {
    return { error: (err as Error)?.message || 'That could not be read just now.' };
  }
}
