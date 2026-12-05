import { applyPower, assistantMaySwitch, isProtectedDevice, setSceneTimer, type PowerDevice } from '../devices/power';
import { getHomeSettings } from '../home/home-settings';
import { offerToOpen } from './offers';
import { reply } from './replies';
import { findDeviceByName, findDeviceGroup, findScene, normalize, type NamedScene } from './find-device';
import { getDb } from '../db';
import type { ActionTaken } from './nlp.service';
import { currentActivity, withActivity } from '../activity/activity';
import { sendPushToAll } from '../push/push.service';
import { logger } from '../logger';
import { configWithPlay, playChoiceOf, sceneVolumeOf } from '../drivers/SonosDriver';
import { armForScene, sceneAlarmOf } from '../alarmcom/scene-alarm';
import { personalSceneFor } from './personal-scenes';

export interface PowerCommand {
  name:     string;
  state:    boolean;
  minutes?: number;
}

const MAX_MINUTES = 24 * 60;

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30,
  forty: 40, 'forty five': 45, fifty: 50, sixty: 60, ninety: 90,
};

const NUMBER = `\\d+(?:\\.\\d+)?|forty five|${Object.keys(NUMBER_WORDS).join('|')}`;

const DURATION = new RegExp(
  `^(${NUMBER})(\\s+and\\s+a\\s+half)?\\s*(hours?|hrs?|h|minutes?|mins?|m)` +
  `(?:\\s+and\\s+a\\s+half|\\s+and\\s+(${NUMBER})\\s*(?:minutes?|mins?|m))?$`
);

const toNumber = (text: string) => NUMBER_WORDS[text] ?? Number(text);

export function parseDuration(text: string): number | null {
  if (/^half\s+(an\s+)?hour$/.test(text)) return 30;

  const match = text.match(DURATION);
  if (!match) return null;

  const [whole, amount, leadingHalf, unit, extraMinutes] = match;
  const half = leadingHalf || whole.endsWith('half') ? 0.5 : 0;
  const minutesPerUnit = unit.startsWith('h') ? 60 : 1;
  return (toNumber(amount) + half) * minutesPerUnit + (extraMinutes ? toNumber(extraMinutes) : 0);
}

/** How a question starts: "is the porch light on" isn't a command to turn it on. */
const QUESTION = /^(?:is|are|was|were|what|which|who|why|how|when|where|do|does|did|can|could|will|would|should|has|have|any)\b/;

export function cleanUp(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[.!?,。！？，]+$/, '')
    .replace(/^(?:(?:hey\s+)?homehub[,\s]+)?(?:please\s+|(?:can|could|would|will)\s+you\s+(?:please\s+)?)?/, '')
    .replace(/\s+please$/, '')
    .trim();
}

/**
 * Read a simple on or off command. Anything else returns null and goes to the
 * chat model, so this only accepts wording whose meaning is certain.
 */
export function parsePowerCommand(text: string): PowerCommand | null {
  const match = cleanUp(text).match(
    /^(.+?)(?:,?\s+(?:and\s+)?(?:(?:leave|keep)\s+(?:it|them)\s+on\s+)?for\s+(.+))?$/
  );
  if (!match) return null;
  const [, command, duration] = match;

  let minutes: number | undefined;
  if (duration !== undefined) {
    const parsed = parseDuration(duration);
    if (!parsed || parsed > MAX_MINUTES) return null;
    minutes = parsed;
  }

  // "Turn back on the cameras", "turn the cameras back on".
  // "Turn of" is a common slip for "turn off": it can't mean anything else here.
  const stateFirst = command.match(/^(?:turn|switch)\s+(?:back\s+)?(on|off?)\s+(.+)$/);
  const stateLast  = command.match(/^(turn|switch|keep|leave)\s+(.+?)(?:\s+back)?\s+(on|off?)$/);
  // "Porch light on for 10 minutes", "kitchen lights off": the name, then on or off, as people
  // type it. Not a question: "is the porch light on" asks, it doesn't switch.
  const bare = !stateFirst && !stateLast && !QUESTION.test(command) && !/^(?:turn|switch|keep|leave|set|put)\b/.test(command)
    ? command.match(/^(.+?)\s+(on|off)$/) : null;

  let name: string;
  let state: boolean;
  if (stateFirst) {
    state = stateFirst[1] === 'on';
    name  = stateFirst[2];
  } else if (bare) {
    state = bare[2] === 'on';
    name  = bare[1];
  } else if (stateLast) {
    state = stateLast[3] === 'on';
    name  = stateLast[2];
    const holds = stateLast[1] === 'keep' || stateLast[1] === 'leave';
    if (holds && !minutes) return null;
  } else {
    return null;
  }

  // "Turn off the kitchen lights for 30 minutes": off now, and kept off that long, so motion and schedules
  // don't turn them back on (devices/power.ts, applyPower).
  return minutes ? { name, state, minutes } : { name, state };
}

/**
 * "Pause the cameras", "resume the front door camera", "unpause the cams".
 * Only cameras pause, so a name that isn't one is left for the model.
 */
export function parseCameraCommand(text: string): PowerCommand | null {
  const match = cleanUp(text).match(/^(pause|resume|unpause|un-pause)\s+(.+?)(?:\s+again)?$/);
  if (!match) return null;
  return { name: match[2], state: match[1] !== 'pause' };
}

/**
 * "Open the garage door", "close the garage", "shut the garage door". Only garage
 * door openers open and close (on is open), so a name that isn't one is left for the model.
 */
export function parseDoorCommand(text: string): PowerCommand | null {
  const match = cleanUp(text).match(/^(open|close|shut)\s+(?:up\s+|down\s+)?(.+?)$/);
  if (!match) return null;
  return { name: match[2], state: match[1] === 'open' };
}

/** A thermostat: Matter or Honeywell, driver_config.kind 'thermostat'. */
export const isThermostat = (device: { driver_config?: string | null }) => {
  try { return !!device.driver_config && JSON.parse(device.driver_config)?.kind === 'thermostat'; } catch { return false; }
};

/**
 * Turning a thermostat off stops all heating and cooling, so Chat and voice ask first ("Should I turn
 * off 2nd Floor Thermostat?"), and a name that also covers lights turns those off and leaves the
 * thermostat on. The caller asks the question and keeps it for the yes (confirm.ts).
 */
export interface ThermostatAsk { deviceIds: number[]; aliases: string[] }
export type CommandResult = { response: string; actions: ActionTaken[]; ask?: ThermostatAsk };

const askOff = (devices: PowerDevice[]): CommandResult => ({
  response: `Should I turn off ${joinNames(devices.map((d) => d.alias))}?`,
  actions: [],
  ask: { deviceIds: devices.map((d) => d.id).sort((a, b) => a - b), aliases: devices.map((d) => d.alias) },
});

/** A garage door opener: the only Meross devices HomeHub supports. */
export const isGarageDoor = (device: { driver_type?: string | null }) => device.driver_type === 'meross';

/** "Closing Garage Left." A door takes a while to move, and its sensor says so only once it's down. */
export function doorReply(result: { response: string; actions: ActionTaken[] }, state: boolean) {
  const moved = result.actions.filter((a) => (a.result as { success?: boolean } | undefined)?.success).map((a) => String(a.args.alias));
  if (!moved.length || moved.length !== result.actions.length) return result;
  return { ...result, response: `${state ? 'Opening' : 'Closing'} ${joinNames(moved)}.` };
}

/**
 * "The cameras", "all cameras", "every camera", "my cams": every camera,
 * unless a device or room has that very name.
 */
export function findCameras(name: string): PowerDevice[] {
  const wanted = normalize(name);
  const match = wanted.match(/^(?:(all|every)\s+(?:of\s+)?(?:the\s+|my\s+)?)?(?:the\s+|my\s+)?(cameras|cams|camera|cam)$/);
  if (!match) return [];
  const plural = match[2].endsWith('s');
  if (!plural && !match[1]) return [];   // "the camera" may mean one of several: findDeviceByName decides
  const devices = getDb().prepare('SELECT * FROM devices').all() as (PowerDevice & { room?: string | null; driver_type?: string })[];
  if (devices.some((d) => normalize(d.alias) === wanted || (typeof d.room === 'string' && normalize(d.room) === wanted))) return [];
  return devices.filter(isCamera);
}

/** "10:45 AM", in the home's time zone: when something kept off can come back on. */
export function clockIn(minutes: number, now = new Date()): string {
  const at = new Date(now.getTime() + minutes * 60_000);
  try {
    return at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: getHomeSettings().timezone });
  } catch {
    return at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }
}

/** "Turned off Kitchen lights for 30 minutes. Motion and schedules won't turn them on before 10:45 AM." */
export function keptOff(device: string, minutes: number, several: boolean): string {
  return `Turned off ${device} for ${formatDuration(minutes)}. Motion and schedules won't turn ${several ? 'them' : 'it'} on before ${clockIn(minutes)}.`;
}

export function formatDuration(minutes: number): string {
  const unit = (count: number, name: string) => `${count} ${name}${count === 1 ? '' : 's'}`;
  const hours = Math.floor(minutes / 60);
  const rest  = minutes - hours * 60;
  if (!hours) return unit(rest, 'minute');
  return rest ? `${unit(hours, 'hour')} ${unit(rest, 'minute')}` : unit(hours, 'hour');
}

const joinNames = (names: string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

const leftAlone = (names: string[]) =>
  names.length > 1 ? `${joinNames(names)} are protected, so I left them alone.` : `${names[0]} is protected, so I left it alone.`;

/** Switches every device sharing a nickname. A protected device is left alone. */
export async function runGroupCommand(
  devices: PowerDevice[],
  { state, minutes }: PowerCommand,
): Promise<{ response: string; actions: ActionTaken[] }> {
  const allowed   = devices.filter((d) => assistantMaySwitch(d, state));
  const protectedNames = devices.filter((d) => !assistantMaySwitch(d, state)).map((d) => d.alias);
  const action = state ? 'on' : 'off';
  // Garage doors among them aren't opened from words: in the app's Chat, a button to tap (offers.ts).
  if (state) offerToOpen(devices.filter((d) => isGarageDoor(d) && !assistantMaySwitch(d, true)));

  const results = await Promise.allSettled(allowed.map((d) => applyPower(d, state, minutes)));
  const actions: ActionTaken[] = results.map((result, i) => {
    const args = { alias: allowed[i].alias, state: action, ...(minutes ? { minutes } : {}) };
    return result.status === 'fulfilled'
      ? { tool: 'set_power_state', args, result: { success: true, ...args, ...kindTag(allowed[i]) } }
      : { tool: 'set_power_state', args, result: { error: String(result.reason?.message ?? result.reason) } };
  });

  const switched = allowed.filter((_, i) => results[i].status === 'fulfilled').map((d) => d.alias);
  const failed   = allowed.filter((_, i) => results[i].status === 'rejected').map((d) => d.alias);
  const duration = minutes ? ` for ${formatDuration(minutes)}` : '';
  // Everything switched: the chosen reply. Anything partial keeps the plain account of what happened.
  if (switched.length && !failed.length && !protectedNames.length) {
    const device = joinNames(switched);
    const plain = allowed.some((d) => isProtectedDevice(d));
    if (state && !minutes && allowed.every(isCamera)) return { response: `Resumed ${device}.`, actions };
    if (!minutes && allowed.every(isVacuum)) return { response: state ? `Starting ${device}.` : `Sending ${device} home.`, actions };
    const response = minutes
      ? (state ? reply('timer', { device, minutes: formatDuration(minutes) }, { plain }) : keptOff(device, minutes, switched.length > 1))
      : reply(state ? 'on' : 'off', { device }, { plain });
    return { response, actions };
  }
  const response = [
    switched.length ? `Turned ${action} ${joinNames(switched)}${duration}.` : '',
    failed.length ? `I couldn't reach ${joinNames(failed)}.` : '',
    protectedNames.length ? leftAlone(protectedNames) : '',
  ].filter(Boolean).join(' ');
  return { response, actions };
}

/** Opens or closes the garage doors a name means; anything else is left for the model. */
async function runDoorCommand(command: PowerCommand): Promise<{ response: string; actions: ActionTaken[] } | null> {
  const group = (findDeviceGroup(command.name) as unknown as PowerDevice[]).filter(isGarageDoor);
  if (group.length) {
    if (command.state && group.every((d) => !assistantMaySwitch(d, true))) {
      return { response: offerToOpen(group) ? DOOR_OPEN_TAP : DOOR_OPEN_REFUSED, actions: [] };
    }
    return doorReply(await runGroupCommand(group, command), command.state);
  }
  const match = findDeviceByName(command.name);
  if ('error' in match) {
    return match.candidates ? { response: `Which one do you mean: ${match.candidates.join(', ')}?`, actions: [] } : null;
  }
  const device = match.device as unknown as PowerDevice;
  if (!isGarageDoor(device)) return null;
  if (command.state && !assistantMaySwitch(device, true)) {
    return { response: offerToOpen([device]) ? DOOR_OPEN_TAP : DOOR_OPEN_REFUSED, actions: [] };
  }
  return doorReply(await runGroupCommand([device], command), command.state);
}

/** Why a garage door wasn't opened: closing is fine by voice or Chat, opening only from the dashboard, or in
 *  the app's Chat with the button it then offers (offers.ts). */
export const DOOR_OPEN_REFUSED = "For safety, I won't open a garage door from here. Use its tile on the dashboard. I can close it.";
/** The same in the app's Chat, where a button to open it is shown under the answer. */
export const DOOR_OPEN_TAP = "For safety, I won't open a garage door from words alone. Tap the button below to open it, or use its tile on the dashboard.";

type SceneAction = PowerDevice & { scene_state: number; scene_play?: string | null; scene_volume?: number | null; scene_off_after?: number | null };

/** A scene's Sonos Play action with its chosen favorite and volume, so the speaker starts that. */
const withScenePlay = (d: SceneAction): PowerDevice => (d.driver_type === 'sonos' && d.scene_state === 1
  ? { ...d, driver_config: configWithPlay(d.driver_config, playChoiceOf(d.scene_play), sceneVolumeOf(d.scene_volume)) } : d);

export const isCamera = (device: { driver_type?: string | null }) => device.driver_type === 'wyze';

/** A robot vacuum: on is out cleaning, off is home on its dock. */
export const isVacuum = (device: { driver_type?: string | null }) => device.driver_type === 'roomba';

/**
 * What kind of thing was switched, for Chat's green tag to say it as people do: a garage door is closed
 * (已閂, not 已熄), a camera or speaker paused, the robot started or sent home. Nothing for lights and plugs.
 */
export function kindTag(device: { driver_type?: string | null }): { kind?: 'door' | 'camera' | 'speaker' | 'vacuum' } {
  if (isGarageDoor(device)) return { kind: 'door' };
  if (isCamera(device)) return { kind: 'camera' };
  if (device.driver_type === 'sonos') return { kind: 'speaker' };
  if (isVacuum(device)) return { kind: 'vacuum' };
  return {};
}

/** Said when voice or Chat is asked to pause a camera. It doesn't mention scenes, so it gives nothing away. */
export const CAMERA_PAUSE_REFUSED = "For safety, I can't pause cameras that way.";

/**
 * Whether a scene run by voice or Chat may switch this device. Cameras can
 * always be resumed; pausing one needs a scene an admin has allowed to, since
 * anyone who says the wake word could otherwise turn the cameras off.
 */
function sceneMaySwitch(device: SceneAction, mayPause: boolean): boolean {
  const on = device.scene_state === 1;
  if (assistantMaySwitch(device, on)) return true;
  return mayPause && !on && isCamera(device) && device.is_protected !== 1;
}

/** Tells everyone's phone that cameras were paused, and by what, so a stranger using the phrase is noticed. */
function notifyCamerasPaused(sceneName: string, cameras: string[]): void {
  if (!cameras.length) return;
  const source = currentActivity().source;
  const by = source === 'voice' ? 'by voice' : source === 'chat' ? 'from Chat' : '';
  const body = `${sceneName}${by ? ` (${by})` : ''} paused ${joinNames(cameras)}.`;
  try {
    sendPushToAll(cameras.length === 1 ? 'Camera paused' : 'Cameras paused', body, { url: '/cameras' });
  } catch (err) {
    logger.warn({ err: (err as Error).message }, 'Could not send the cameras-paused notification');
  }
}

/**
 * Runs a scene for Chat or voice, which must leave protected devices alone. Someone HomeHub knows
 * (their Siri, their Chat login) gets their own version of it, if an admin gave them one.
 *
 * `schedule`: run by a schedule, with nobody there. The same rules as the voice speaker, and also:
 * the alarm is never armed (schedules don't arm it), and a device someone is holding on or off
 * (a manual override) is left alone, as a device's own schedule leaves it.
 */
async function runScene(asked: NamedScene, opts: { schedule?: boolean } = {}): Promise<{ response: string; actions: ActionTaken[] }> {
  const scene = personalSceneFor(currentActivity().userId, asked.id) ?? asked;
  const devices = getDb().prepare(`
    SELECT d.*, sa.state AS scene_state, sa.play AS scene_play, sa.volume AS scene_volume, sa.off_after AS scene_off_after
    FROM scene_actions sa JOIN devices d ON d.id = sa.device_id
    WHERE sa.scene_id = ?
  `).all(scene.id) as SceneAction[];
  const row = getDb().prepare('SELECT voice_may_pause, alarm FROM scenes WHERE id = ?')
    .get(scene.id) as { voice_may_pause: number; alarm: string | null } | undefined;
  const alarm = sceneAlarmOf(row?.alarm);
  if (!devices.length && (!alarm || opts.schedule)) return { response: `${scene.name} has no devices in it.`, actions: [] };

  const mayPause = row?.voice_may_pause === 1;
  // Chat, voice and Siri never count as a tap: the alarm is armed Stay, never Away. A schedule never arms it.
  const arming = opts.schedule
    ? Promise.resolve(alarm ? { armed: false, said: 'The alarm was left as it is: schedules never arm it.' } : null)
    : armForScene(scene.name, alarm, { tapped: false, userName: currentActivity().userName ?? null });
  const held = (d: SceneAction) => !!opts.schedule && isHeld(d.id);
  const allowed = devices.filter((d) => sceneMaySwitch(d, mayPause) && !held(d));
  const protectedNames = devices.filter((d) => !sceneMaySwitch(d, mayPause)).map((d) => d.alias);
  const heldNames = devices.filter((d) => sceneMaySwitch(d, mayPause) && held(d)).map((d) => d.alias);

  const results = await withActivity({ source: 'scene', detail: scene.name }, () =>
    Promise.allSettled(allowed.map(async (d) => {
      await applyPower(withScenePlay(d), d.scene_state === 1);
      // "Turn off after": a timer named after the scene, as a tap on the scene sets.
      if (d.scene_state === 1 && d.scene_off_after && d.scene_off_after >= 1) setSceneTimer(d, d.scene_off_after, scene.name);
    })));
  const actions: ActionTaken[] = results.map((result, i) => {
    const args = { alias: allowed[i].alias, state: allowed[i].scene_state === 1 ? 'on' : 'off' };
    return result.status === 'fulfilled'
      ? { tool: 'set_power_state', args, result: { success: true, ...args, ...kindTag(allowed[i]) } }
      : { tool: 'set_power_state', args, result: { error: String(result.reason?.message ?? result.reason) } };
  });

  const failed = allowed.filter((_, i) => results[i].status === 'rejected').map((d) => d.alias);
  notifyCamerasPaused(scene.name, allowed.filter((d, i) =>
    isCamera(d) && d.scene_state !== 1 && results[i].status === 'fulfilled').map((d) => d.alias));
  const armed = await arming;
  const withAlarm = (text: string) => (armed ? `${text} ${armed.said}` : text);
  if (!devices.length) return { response: armed!.said, actions };
  if (!failed.length && !protectedNames.length && !heldNames.length) return { response: withAlarm(reply('scene', { scene: scene.name })), actions };
  const ran = `Ran part of ${scene.name}.`;
  const response = [
    ran,
    failed.length ? `I couldn't reach ${joinNames(failed)}.` : '',
    protectedNames.length ? leftAlone(protectedNames) : '',
    heldNames.length ? `${joinNames(heldNames)} ${heldNames.length === 1 ? 'is' : 'are'} being held, so I left ${heldNames.length === 1 ? 'it' : 'them'} as is.` : '',
  ].filter(Boolean).join(' ');
  return { response: withAlarm(response), actions };
}

/** A device someone is holding on or off for a while (a manual override), which schedules leave alone. */
function isHeld(deviceId: number): boolean {
  return !!getDb().prepare("SELECT 1 FROM devices WHERE id = ? AND override_until > datetime('now')").get(deviceId);
}

/**
 * Runs a scene for a schedule (POST /internal/scenes/:id/run from the scheduler), with the rules
 * on runScene. Null when the scene is gone.
 */
export async function runScheduledScene(sceneId: number): Promise<{ scene: string; response: string; actions: ActionTaken[] } | null> {
  const scene = getDb().prepare('SELECT id, name FROM scenes WHERE id = ?').get(sceneId) as NamedScene | undefined;
  if (!scene) return null;
  return { scene: scene.name, ...(await runScene(scene, { schedule: true })) };
}

/** Whether running this scene from Chat or voice would arm the alarm (the scene has an alarm setting). */
export function sceneArmsAlarm(sceneId: number): boolean {
  const row = getDb().prepare('SELECT alarm FROM scenes WHERE id = ?').get(sceneId) as { alarm: string | null } | undefined;
  return !!sceneAlarmOf(row?.alarm);
}

/** Runs a scene someone said yes to running ("Should I run Good night?"), as a command would. Null when it's gone. */
export async function runConfirmedScene(sceneId: number): Promise<CommandResult | null> {
  const scene = getDb().prepare('SELECT id, name FROM scenes WHERE id = ?').get(sceneId) as NamedScene | undefined;
  return scene ? runScene(scene) : null;
}

/** Reads "run goodnight", "activate the movie scene" or just "goodnight". Exported so "I'm home" leaves a scene of that name to run. */
export function sceneFromText(text: string): NamedScene | null {
  const match = cleanUp(text).match(
    /^(?:(?:run|start|activate|trigger|set)\s+)?(?:the\s+)?(?:scene\s+)?(.+?)(?:\s+scene)?$/
  );
  return match ? findScene(match[1]) : null;
}

/** Answer a simple command without the chat model. Returns null if the model should handle it. */
export async function runPowerCommand(
  text: string,
): Promise<CommandResult | null> {
  const namedScene = sceneFromText(text);
  if (namedScene) return runScene(namedScene);

  const cameraCommand = parseCameraCommand(text);
  const doorCommand = cameraCommand ? null : parseDoorCommand(text);
  const command = cameraCommand ?? doorCommand ?? parsePowerCommand(text);
  if (!command) return null;
  if (doorCommand) return runDoorCommand(doorCommand);

  const cameras = findCameras(command.name);
  let group = cameras.length ? cameras : findDeviceGroup(command.name) as unknown as PowerDevice[];
  // "Pause the kitchen" pauses the kitchen's cameras, and nothing else.
  if (cameraCommand) group = group.filter(isCamera);
  if (group.length) {
    if (!command.state && group.every(isCamera)) return { response: CAMERA_PAUSE_REFUSED, actions: [] };
    // "Turn on the kitchen for 20 minutes": the timer's end would turn the thermostat off, so it's left as it is.
    if (command.state && command.minutes && group.some(isThermostat) && !group.every(isThermostat)) {
      const left = group.filter(isThermostat);
      const done = await runGroupCommand(group.filter((d) => !isThermostat(d)), command);
      return { ...done, response: `${done.response} I left ${joinNames(left.map((d) => d.alias))} as ${left.length > 1 ? 'they are' : 'it is'}: a thermostat doesn't take a timer.` };
    }
    const thermostats = command.state ? [] : group.filter(isThermostat);
    if (thermostats.length === group.length && thermostats.length) return askOff(thermostats);
    if (thermostats.length) {
      const done = await runGroupCommand(group.filter((d) => !isThermostat(d)), command);
      const names = joinNames(thermostats.map((d) => d.alias));
      return { ...done, response: `${done.response} I left ${names} on: say “turn off ${thermostats[0].alias}” to turn ${thermostats.length > 1 ? 'one' : 'it'} off.` };
    }
    return runGroupCommand(group, command);
  }

  const match = findDeviceByName(command.name);
  if ('error' in match) {
    if (cameraCommand) return null;
    if (!match.candidates) {
      // "Turn on movie time" means the scene if no device has that name.
      const scene = command.state && !command.minutes ? findScene(command.name) : null;
      return scene ? runScene(scene) : null;
    }
    return { response: `Which one do you mean: ${match.candidates.join(', ')}?`, actions: [] };
  }

  const device = match.device as unknown as PowerDevice;
  if (cameraCommand && !isCamera(device)) return null;
  if (!command.state && isCamera(device)) return { response: CAMERA_PAUSE_REFUSED, actions: [] };
  if (!command.state && isThermostat(device)) return askOff([device]);
  if (command.minutes && isThermostat(device)) {
    return { response: `${device.alias} doesn't take a timer: its end would turn it off, stopping the heating and cooling. Say “turn on ${device.alias}” without a time.`, actions: [] };
  }
  if (!assistantMaySwitch(device, command.state)) {
    // "Turn on Garage Left" is opening it: in the app's Chat, a button to tap (offers.ts).
    if (command.state && isGarageDoor(device) && offerToOpen([device])) return { response: DOOR_OPEN_TAP, actions: [] };
    return {
      response: `${device.alias} is protected, so Chat won't switch it. Use its tile on the dashboard.`,
      actions:  [],
    };
  }

  const { state, minutes } = command;
  const args = { alias: device.alias, state: state ? 'on' : 'off', ...(minutes ? { minutes } : {}) };

  try {
    await applyPower(device, state, minutes);
  } catch (err: any) {
    return {
      response: `I couldn't reach ${device.alias}.`,
      actions:  [{ tool: 'set_power_state', args, result: { error: err.message } }],
    };
  }

  const plain = isProtectedDevice(device);
  if (state && !minutes && isCamera(device)) return { response: `Resumed ${device.alias}.`, actions: [{ tool: 'set_power_state', args, result: { success: true, ...args, ...kindTag(device) } }] };
  return {
    response: minutes
      ? (state ? reply('timer', { device: device.alias, minutes: formatDuration(minutes) }, { plain }) : keptOff(device.alias, minutes, false))
      : reply(state ? 'on' : 'off', { device: device.alias }, { plain }),
    actions:  [{ tool: 'set_power_state', args, result: { success: true, ...args, ...kindTag(device) } }],
  };
}
