import { answerAppNamesQuestion } from './app-names';
import { runBodyQuestion } from '../body/question';
import { runDrank } from '../body/drank';
import { runSaidMeal } from '../body/said-meal';
import { currentActivity } from '../activity/activity';
import { runFollowUp } from './undo';
import { runLyricsQuestion } from './lyrics-question';
import { say } from '../messages/say';
import { detectLang } from '../language/lang';
import { asksWhichSpeaker, endsWithOffer, offerAnswer, offerChoices, offerToOpen } from './offers';
import { runMusicCommand, runMusicRoomAnswer, runMusicTool, speakerIn, speakerRows } from './music';
import { doubtfulWeather } from './doubt';
import { fromWhatWasSaid } from './grounded';

/**
 * Why the AI may not page or play this: the message, or what to play, isn't from what was said (it made
 * one up for "Call Chi Hong", 2026-12-02). Null when it is. A page always needs a message said.
 */
function notSaid(name: string, args: Record<string, unknown>, said: string): string | null {
  if (name === 'page') {
    const message = typeof args.message === 'string' ? args.message : '';
    return fromWhatWasSaid(message, said) ? null
      : 'Nothing was said: page only with a message the user said, in their words. If they gave none, ask what to say; never make one up.';
  }
  const what = typeof args.what === 'string' ? args.what.trim() : '';
  return !what || fromWhatWasSaid(what, said) ? null
    : 'Nothing was played: play only what the user named, in their words. If it isn\'t clear what they asked for, ask them.';
}
import { runHomeAgainCommand } from './home-again';
import { runBatteryQuestion } from './battery-question';
import { runVacuumQuestion } from './vacuum-question';
import { runThermostatCommand, setThermostatByTool, thermostatToolQuestion } from './thermostat-command';
import { writtenDegrees } from './spoken';
import { langOf, runPageCommand, runPageTool } from '../family/page';
import { runMovementCommand } from '../family/movement/session';
import { itemsNotSaid, runShoppingCommand, shoppingToolStep, SHOPPING_TOOL, SHOPPING_WORDS, type ShoppingToolTurn } from '../family/shopping';
import SunCalc from 'suncalc';
import { solarLocation } from '../home/home-settings';
import { getDb } from '../db';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { getCachedState } from '../kasa/device.cache';
import { answerStatusQuestion } from './status';
import { answerStateQuestion } from './state-question';
import { answerAsked, answerMissed, FOLLOW_UP_MS } from './question-reader';
import { describeWeather, getWeather, WeatherError } from '../home/weather';
import { getDriver } from '../drivers/registry';
import { applyPower, assistantMaySwitch, isProtectedDevice, type PowerDevice } from '../devices/power';
import { logger } from '../logger';
import { findDeviceByName, findDeviceGroup, listDeviceNames, notALight } from './find-device';
import { isCamera, isGarageDoor, kindTag, runGroupCommand, runPowerCommand, type ThermostatAsk } from './commands';
import { answerIndoorQuestion } from './indoor';
import { runStateTool, STATE_TOOL_NAMES, STATE_TOOLS } from './state-tools';
import { runVacuumCommand, cleanRoomsByName } from './vacuum-rooms';
import { durationAtEnd, runNativeCommand } from './native-commands';
import { recordCommand } from './command-log';
import { looksLikeToolCall, toolArguments, toolCallInText } from './tool-args';
import { asksForLater, primeRewrite, rewriteMessage } from './rewrite';
import { answerKind, askText, confirm, declined, isPending, propose, refusalReply, refusedText, setPending, takePending, type Lang, type Proposal } from './confirm';
import { understandPrompt, understandWithClaude, understandWithOllama, type HomeNames, type UnderstandResult } from './understand';
import { CLAUDE_LABEL, claudeErrorText, claudeInUse, recordClaudeFailure, recordClaudeUse } from './ai-choice';
import { chatWithClaude, ClaudeChatError } from './claude-chat';
import { warmupDone, warmupStarted, warmupStep } from './warmup';
import { cronProblem } from '../routes/cron-check';
import { PLAN_DECLINED, runSetupTool, setPlan, SETUP_TOOL_NAMES, SETUP_TOOLS, takePlan } from './setup-tools';
import { HISTORY_TOOL, runHistoryTool } from './history-tool';
import { BODY_TOOL, runBodyTool } from '../body/tool';
import { commandsAnswer, commandsQuestion } from './command-list';
import { answerHelp, claudeHint, helpExtras, helpInstructions, helpQuestion, plainAnswer, type HelpAsked, type HelpExtras } from './help';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ActionTaken {
  tool: string;
  args: Record<string, unknown>;
  result: unknown;
}

// ── Ollama wire types ──────────────────────────────────────────

interface OllamaMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_calls?: Array<{ function: { name: string; arguments: Record<string, unknown> } }>;
  name?: string;
}

interface OllamaTool {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: {
      type: 'object';
      properties: Record<string, { type: string; description: string; enum?: string[] }>;
      required?: string[];
    };
  };
}

/** The home's time zone (Settings → Home sets TZ), else the computer's. */
function homeTz(): string {
  const tz = process.env.TZ || process.env.TIMEZONE;
  try { if (tz) { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return tz; } } catch { /* not a zone */ }
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

// ── Tool definitions ───────────────────────────────────────────

export const TOOLS: OllamaTool[] = [
  {
    type: 'function',
    function: {
      name: 'list_devices',
      description: 'List every device by name, sorted into on, off and offline',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'set_power_state',
      description: 'Turn a smart plug on or off by its name/alias, optionally turning it back off after a set time',
      parameters: {
        type: 'object',
        properties: {
          alias: { type: 'string', description: 'Device alias (name). Use list_devices first if unsure.' },
          state: { type: 'string', enum: ['on', 'off'], description: '"on" to turn on, "off" to turn off' },
          minutes: { type: 'string', description: 'With "on": turn the device off after this many minutes, e.g. "60" for an hour. With "off": keep it off that long, so motion and schedules don\'t turn it back on ("turn off the kitchen lights for 30 minutes")' },
        },
        required: ['alias', 'state'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'set_thermostat',
      description: 'Set a thermostat\'s target temperature, e.g. "set the kitchen to 69", "make the bedroom 21 degrees". Only inside '
        + 'the range allowed for it; it never turns a thermostat off (that is set_power_state, and asks first). A thermostat that is '
        + 'off is turned on in its last mode. Use get_thermostats first to see each one and its unit.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'The thermostat\'s name or its room, e.g. "Kitchen Thermostat" or "upstairs". Leave out only if the home has one.' },
          temperature: { type: 'number', description: 'The target, e.g. 69' },
          unit: { type: 'string', enum: ['F', 'C'], description: 'The unit the user said; leave out for the home\'s own unit' },
          target: { type: 'string', enum: ['heat', 'cool'], description: 'Only in auto mode, when the user said heating or cooling (AC)' },
        },
        required: ['temperature'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'play_music',
      description: 'Play a song, album, artist or playlist on the home\'s speakers, or pause, resume, skip or change the volume. For any way of asking, '
        + 'e.g. "廚房喇叭唱沉默是金許冠傑", "put some Jacky Cheung on in the kitchen", "phát nhạc Trịnh". Keep names as said: never translate a song or artist.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['play', 'pause', 'resume', 'next', 'previous', 'louder', 'quieter', 'volume'], description: 'Default "play"' },
          what: { type: 'string', description: 'With play: the song, album, artist or playlist, as said, e.g. "沉默是金 許冠傑". Leave out to resume.' },
          kind: { type: 'string', enum: ['song', 'album', 'artist', 'playlist'], description: 'What "what" is, when it\'s clear' },
          by: { type: 'string', description: 'The artist, when "what" is a song or album and the artist was said' },
          room: { type: 'string', description: 'The room or speaker, as said, e.g. "廚房", "kitchen", "Google Home". Leave out if none was said.' },
          level: { type: 'number', description: 'With volume: 0 to 100' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'page',
      description: 'Say a message out loud on the home\'s speakers (the intercom), only when the user asks to tell, call or announce something to '
        + 'someone or a room: "叫卓羲落嚟食飯", "tell Grandma dinner is ready", "announce we leave in 5 minutes". A family member with HomeHub also gets it on their phone.',
      parameters: {
        type: 'object',
        properties: {
          to: { type: 'string', description: 'A person\'s name as said (e.g. "卓羲", "Ethan", "Grandma"), a room (e.g. "kitchen"), or "everyone"' },
          message: { type: 'string', description: 'What to say to them, in the user\'s language, e.g. "落嚟食飯", "come down for dinner"' },
        },
        required: ['message'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'clean_rooms',
      description: 'Send the robot vacuum to clean particular rooms, or the whole house. Rooms are the names it was given in HomeHub.',
      parameters: {
        type: 'object',
        properties: {
          rooms: { type: 'string', description: 'Room names separated by commas, e.g. "Kitchen, Living Room", or "whole house"' },
        },
        required: ['rooms'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_energy_metrics',
      description: 'Get current wattage, voltage, and current for a device that supports energy monitoring',
      parameters: {
        type: 'object',
        properties: {
          alias: { type: 'string', description: 'Device alias/name' },
        },
        required: ['alias'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_schedule',
      description: 'Create a schedule to automatically turn a device on or off at a fixed time or solar event',
      parameters: {
        type: 'object',
        properties: {
          alias:                { type: 'string',  description: 'Device alias' },
          label:                { type: 'string',  description: 'Human-readable label, e.g. "Porch on at sunset"' },
          trigger_type:         { type: 'string',  enum: ['cron', 'solar'], description: '"cron" for fixed time, "solar" for sunrise/sunset' },
          state:                { type: 'string',  enum: ['on', 'off'], description: '"on" or "off"' },
          cron_expression:      { type: 'string',  description: 'Cron expression (required for cron), e.g. "0 21 * * *" for 9 PM daily' },
          solar_event:          { type: 'string',  enum: ['sunrise', 'sunset', 'dawn', 'dusk', 'goldenHour', 'solarNoon'], description: 'Solar event (required for solar)' },
          solar_offset_minutes: { type: 'string',  description: 'Minutes offset from solar event, e.g. "-30" for 30 min before' },
        },
        required: ['alias', 'label', 'trigger_type', 'state'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_schedules',
      description: 'List all automation schedules',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_schedule',
      description: 'Delete an automation schedule by its ID',
      parameters: {
        type: 'object',
        properties: {
          schedule_id: { type: 'string', description: 'Schedule ID (use list_schedules to find it)' },
        },
        required: ['schedule_id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_sunrise_sunset',
      description: 'Get sunrise, sunset, and other solar event times for today or a specific date',
      parameters: {
        type: 'object',
        properties: {
          date: { type: 'string', description: 'ISO date string YYYY-MM-DD (optional, defaults to today)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_weather',
      description: "The weather outside the home: now, today's high, low and chance of rain, and tomorrow's",
      parameters: { type: 'object', properties: {} },
    },
  },
  // Read only: rooms' temperatures, a device's or room's state, the water sensors (state-tools.ts).
  ...(STATE_TOOLS as unknown as OllamaTool[]),
];

// ── Tool executor ──────────────────────────────────────────────

/**
 * A tool call's timer. Small models fill in every parameter, so "", "0", 0
 * and null mean no timer, not a timer of nothing. Anything else unreadable
 * stays NaN, which the tool refuses.
 */
export function timerMinutes(value: unknown): number | undefined {
  if (value === undefined || value === null || value === false) return undefined;
  if (typeof value === 'string' && value.trim() === '') return undefined;
  const minutes = Number(value);
  return minutes === 0 ? undefined : minutes;
}

/** Who is asking: schedules, like the Schedules page, are an admin's to add and delete. */
export interface ToolContext { who: string; admin: boolean }
const NOBODY_IN_PARTICULAR: ToolContext = { who: 'chat', admin: false };
const SCHEDULES_ADMIN_ONLY = 'Only an admin can add or delete schedules, as on the Schedules page. Tell the user to ask an admin. Nothing was changed.';
const SOLAR = new Set(['sunrise', 'sunset', 'dawn', 'dusk', 'goldenHour', 'solarNoon']);

async function executeTool(name: string, args: Record<string, unknown>, userMessage = '', ctx: ToolContext = NOBODY_IN_PARTICULAR): Promise<unknown> {
  const db = getDb();

  switch (name) {
    case 'list_devices': {
      const rows = db.prepare('SELECT * FROM devices ORDER BY alias').all() as any[];
      // Just the names, sorted by state: a small model misreads long lists, and on an
      // older computer every word it reads adds time. Energy has its own tool.
      const states = rows.map((d) => ({ alias: d.alias as string, cached: getCachedState(d.id) }));
      return {
        on:      states.filter((d) => d.cached?.online && d.cached.state).map((d) => d.alias),
        off:     states.filter((d) => d.cached?.online && !d.cached.state).map((d) => d.alias),
        offline: states.filter((d) => !d.cached?.online).map((d) => d.alias),
      };
    }

    case 'play_music':
    case 'page': {
      if (asksForLater(userMessage)) {
        return { error: 'The user asked for this at a later time or on a schedule, not now. Nothing was done.' };
      }
      const ungrounded = notSaid(name, args, userMessage);
      if (ungrounded) return { error: ungrounded };
      const r = name === 'page' ? await runPageTool(args, ctx.who, langOf(userMessage)) : await runMusicTool(args, ctx.who, langOf(userMessage));
      return 'error' in r ? r : { success: true, note: r.response };
    }

    case 'clean_rooms': {
      if (asksForLater(userMessage)) {
        return { error: 'The user asked for this at a later time or on a schedule, not now. Use create_schedule, or ask them when. Nothing was started.' };
      }
      return cleanRoomsByName(String(args.rooms ?? ''));
    }

    case 'set_power_state': {
      const alias = String(args.alias ?? '');
      const state = String(args.state ?? '') === 'on';
      // A small model may switch now what was asked for later ("every day at
      // sunset") and then say it's scheduled. Now isn't what was asked.
      if (asksForLater(userMessage)) {
        return { error: 'The user asked for this at a later time or on a schedule, not now. Use create_schedule, or ask them when. Nothing was switched.' };
      }
      const minutes = timerMinutes(args.minutes);
      if (minutes !== undefined && !(minutes > 0)) return { error: 'minutes must be a positive number' };

      // A room or a shared name ("Brenden's room lights") is all of its
      // devices, as when it's typed and the rules switch it.
      const group = findDeviceGroup(alias) as unknown as PowerDevice[];
      if (group.length) {
        const { response, actions } = await runGroupCommand(group, { name: alias, state, ...(minutes ? { minutes } : {}) });
        const switched = actions.filter((a) => (a.result as any)?.success).map((a) => String(a.args.alias));
        return switched.length
          ? { success: true, alias: switched.join(', '), state: state ? 'on' : 'off', ...(minutes ? { minutes } : {}), note: response }
          : { error: response || `Nothing in ${alias} could be switched.` };
      }

      const match = findDeviceByName(alias);
      if ('error' in match) return { error: match.error };
      const device = match.device as unknown as PowerDevice;
      if (!assistantMaySwitch(device, state)) {
        if (state && isGarageDoor(device) && offerToOpen([device])) {
          return { error: `For safety, ${device.alias} isn't opened from words. A button to open it is shown under your answer: tell the user to tap it, or use its tile on the dashboard.` };
        }
        return { error: `${device.alias} is protected. Tell the user to use its tile on the dashboard.` };
      }
      await applyPower(device, state, minutes);
      return { success: true, alias: device.alias, state: state ? 'on' : 'off', ...(minutes ? { minutes } : {}), ...kindTag(device) };
    }

    case 'set_thermostat':
      if (asksForLater(userMessage)) {
        return { error: 'The user asked for this at a later time or on a schedule, not now. A thermostat\'s schedule is on the Schedules page. Nothing was changed.' };
      }
      return setThermostatByTool(args, ctx.who);

    case 'get_energy_metrics': {
      const alias = String(args.alias ?? '');
      const match = findDeviceByName(alias);
      if ('error' in match) return { error: match.error };
      const device = match.device as any;
      if (!device.has_emeter) return { error: `"${alias}" does not support energy monitoring` };
      const driverConfig = device.driver_config ? JSON.parse(device.driver_config) : undefined;
      const metrics = await getDriver(device.driver_type ?? 'kasa').getEnergy(device.ip, driverConfig);
      return { alias: device.alias, ...metrics };
    }

    case 'create_schedule': {
      const alias               = String(args.alias ?? '');
      const label               = String(args.label ?? '');
      const triggerType         = String(args.trigger_type ?? '') as 'cron' | 'solar';
      const state               = String(args.state ?? '') === 'on';
      const cronExpression      = args.cron_expression ? String(args.cron_expression) : null;
      const solarEvent          = args.solar_event ? String(args.solar_event) : null;
      const solarOffsetMinutes  = args.solar_offset_minutes ? parseInt(String(args.solar_offset_minutes), 10) : 0;

      if (!ctx.admin) return { error: SCHEDULES_ADMIN_ONLY };
      if (triggerType !== 'cron' && triggerType !== 'solar') return { error: 'trigger_type must be "cron" or "solar"' };
      const match = findDeviceByName(alias);
      if ('error' in match) return { error: match.error };
      const device = match.device as any;
      // The same rule as switching now: Chat never opens a garage door or pauses a camera, later included.
      if (!assistantMaySwitch(device, state)) {
        return { error: isGarageDoor(device)
          ? `For safety, Chat can't schedule ${device.alias} to open. It can schedule it to close; to open it at a time, an admin can add that on the Schedules page.`
          : `${device.alias} is protected, so Chat can't schedule it ${state ? 'on' : 'off'}. An admin can add that on the Schedules page.` };
      }
      if (triggerType === 'cron' && !cronExpression) return { error: 'cron_expression is required for cron schedules' };
      if (triggerType === 'solar' && !solarEvent)    return { error: 'solar_event is required for solar schedules' };
      if (triggerType === 'solar' && !SOLAR.has(solarEvent!)) return { error: `solar_event must be one of ${[...SOLAR].join(', ')}` };
      // One the scheduler can't read would be saved and never run.
      const problem = triggerType === 'cron' ? cronProblem(cronExpression!) : null;
      if (problem) return { error: `${problem} Nothing was saved.` };
      if (!Number.isFinite(solarOffsetMinutes) || Math.abs(solarOffsetMinutes) > 720) return { error: 'solar_offset_minutes must be a number of minutes, up to 720 either way' };

      const row = db.prepare(`
        INSERT INTO schedules (device_id, label, trigger_type, cron_expression, solar_event, solar_offset_minutes, state, enabled)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1)
      `).run(device.id, label, triggerType, cronExpression, solarEvent, solarOffsetMinutes, state ? 1 : 0);

      // Notify scheduler to reload
      const schedulerUrl = process.env.SCHEDULER_URL;
      if (schedulerUrl) {
        fetch(`${schedulerUrl}/reload`, {
          method: 'POST',
          headers: { 'X-Internal-Key': process.env.INTERNAL_API_KEY ?? '' },
        }).catch(() => {});
      }

      return { success: true, id: Number(row.lastInsertRowid), label, device: device.alias, triggerType, state: state ? 'on' : 'off' };
    }

    case 'list_schedules': {
      const rows = db.prepare(`
        SELECT s.*, d.alias AS device_alias, sc.name AS scene_name
        FROM schedules s
        LEFT JOIN devices d ON d.id = s.device_id
        LEFT JOIN scenes sc ON sc.id = s.scene_id
        ORDER BY s.created_at DESC
      `).all() as any[];
      return rows.map((r) => ({
        id:                 r.id,
        label:              r.label,
        // A schedule runs a scene or switches a device.
        ...(r.scene_id ? { scene: r.scene_name } : { device: r.device_alias }),
        triggerType:        r.trigger_type,
        cronExpression:     r.cron_expression,
        solarEvent:         r.solar_event,
        solarOffsetMinutes: r.solar_offset_minutes,
        state:              r.state === 1 ? 'on' : 'off',
        enabled:            r.enabled === 1,
      }));
    }

    case 'delete_schedule': {
      if (!ctx.admin) return { error: SCHEDULES_ADMIN_ONLY };
      const id = parseInt(String(args.schedule_id ?? ''), 10);
      const result = db.prepare('DELETE FROM schedules WHERE id = ?').run(id);
      if (result.changes === 0) return { error: `Schedule #${id} not found. Use list_schedules to find IDs.` };
      const schedulerUrl = process.env.SCHEDULER_URL;
      if (schedulerUrl) {
        fetch(`${schedulerUrl}/reload`, {
          method: 'POST',
          headers: { 'X-Internal-Key': process.env.INTERNAL_API_KEY ?? '' },
        }).catch(() => {});
      }
      return { success: true, deleted_id: id };
    }

    case 'get_sunrise_sunset': {
      const { lat, lon } = solarLocation();
      const d   = args.date ? new Date(String(args.date)) : new Date();
      const t   = SunCalc.getTimes(d, lat, lon);
      const local = (x: Date) => x.toLocaleTimeString('en-US', { timeZone: homeTz(), hour: 'numeric', minute: '2-digit' });
      return {
        date:       d.toDateString(),
        // In the home's time zone, as a person would say them.
        sunriseLocal: local(t.sunrise),
        sunsetLocal:  local(t.sunset),
        sunrise:    t.sunrise.toISOString(),
        sunset:     t.sunset.toISOString(),
        dawn:       t.dawn.toISOString(),
        dusk:       t.dusk.toISOString(),
        solarNoon:  t.solarNoon.toISOString(),
        goldenHour: t.goldenHour.toISOString(),
      };
    }

    case 'get_weather': {
      try {
        const w = await getWeather();
        return { ...w, now: { ...w.now, conditions: describeWeather(w.now.code) }, temperatureUnit: w.unit === 'F' ? 'Fahrenheit' : 'Celsius' };
      } catch (err: any) {
        return { error: err instanceof WeatherError ? err.message : "The weather isn't available right now." };
      }
    }

    default:
      if (STATE_TOOL_NAMES.has(name)) return runStateTool(name, args);
      return { error: `Unknown tool: ${name}` };
  }
}

/**
 * The tools that only read, for any AI to use, the MCP server included (GET /api/nlp/tools): nothing
 * here switches or changes anything.
 */
export const READ_TOOLS = [
  ...(STATE_TOOLS as unknown as OllamaTool[]),
  ...TOOLS.filter((t) => t.function.name === 'get_weather' || t.function.name === 'get_sunrise_sunset'),
  HISTORY_TOOL as unknown as OllamaTool,
];
const READ_TOOL_NAMES = new Set(READ_TOOLS.map((t) => t.function.name));

/** Runs one of READ_TOOLS; null for any other name. */
export async function runReadTool(name: string, args: Record<string, unknown>): Promise<unknown | null> {
  if (!READ_TOOL_NAMES.has(name)) return null;
  if (name === HISTORY_TOOL.function.name) return runHistoryTool(args);
  return executeTool(name, args);
}

// ── Shared helpers ─────────────────────────────────────────────

const TOOL_NAMES = TOOLS.map((t) => t.function.name);

/**
 * The most a reply may run to. A small model sometimes doesn't stop: on a Pi
 * one wrote for over 5 minutes, and the request failed. A chat reply or a tool
 * call is far shorter than this.
 */
export const MAX_REPLY_TOKENS = 300;

/** A reply saying something was switched: "are now on", "has been turned off", "switched on". */
const SAYS_SWITCHED = /\b(?:(?:is|are|was|were|has been|have been|now)\s+(?:now\s+)?(?:turned\s+|switched\s+)?(?:on|off)|(?:turned|switched)\s+(?:on|off))\b/i;

const switchedAnything = (actions: ActionTaken[]) =>
  actions.some((a) => a.tool === 'set_power_state' && (a.result as any)?.success);

/** What a tool's error says, for a person rather than the model. */
const forPeople = (error: string) =>
  error.split(/(?<=\.)\s+/).filter((s) => !/^(?:Ask|Tell|Use)\b/.test(s)).join(' ').trim();

/**
 * A small model can say "Brenden's room lights are now on" without having
 * switched anything (seen on the Pi with qwen2.5:1.5b). HomeHub never passes
 * that on: a reply that says something was switched must have a switch that
 * worked behind it. A report of what's on, after list_devices, is left alone.
 */
export function honestReply(reply: string, actions: ActionTaken[]): string {
  if (switchedAnything(actions) || !SAYS_SWITCHED.test(reply)) return reply;
  const tried = actions.filter((a) => a.tool === 'set_power_state');
  if (!tried.length && actions.length) return reply;   // e.g. a list of what's on
  return didntSwitch(actions);
}

/** Said when nothing was switched, with the reason a tool gave, if any. */
export function didntSwitch(actions: ActionTaken[]): string {
  const why = actions.filter((a) => a.tool === 'set_power_state')
    .map((a) => forPeople(String((a.result as any)?.error ?? ''))).find(Boolean);
  return why
    ? `I didn't switch anything. ${why}`
    : "I didn't switch anything, as I couldn't work out which device you meant. Try its name as it's shown on the dashboard.";
}

/** Said instead of a reply the model garbled. */
/**
 * The chat model couldn't be reached ("fetch failed", "Ollama error 500"): say so plainly, in the
 * language typed, and what still works, rather than showing the network's own words.
 */
export function chatModelDown(text: string): string {
  // In the language typed: Vietnamese only by its own letters (language/lang.ts).
  return say('chat.model_down', detectLang(text, { strict: true }));
}

/** Read when used, so the household's wording from Settings applies. */
export const notUnderstood = (): string => say('chat.not_understood', 'en');

/**
 * How long Ollama keeps the model in memory after a reply. Loading it takes
 * seconds, so a computer with memory to spare keeps it for a day; a small one,
 * such as a 4 GB Pi, lets it go after 5 minutes. OLLAMA_KEEP_ALIVE overrides.
 * The line is 7 GiB because an "8 GB" computer reports less: a Pi 4 shows 7.6.
 */
export function keepAlive(totalBytes = os.totalmem()): string {
  const set = process.env.OLLAMA_KEEP_ALIVE?.trim();
  if (set) return set;
  return totalBytes >= 7 * 1024 ** 3 ? '24h' : '5m';
}

/**
 * Load the chat models when HomeHub starts, on a computer that keeps them
 * loaded (keepAlive), so the first message after a restart or update doesn't
 * wait a minute for a Pi to load one. Ollama may still be starting, so this
 * tries again for a while. It never blocks or fails startup.
 */
export async function warmModels(
  opts: { fetchImpl?: typeof fetch; tries?: number; waitMs?: number; totalBytes?: number } = {},
): Promise<string[]> {
  const keep = keepAlive(opts.totalBytes);
  if (keep === '5m' || keep === '0') return [];   // it would be unloaded again before anyone asks
  warmupStarted();
  try {
    const loaded = await warmSteps(keep, opts);
    warmupDone(loaded.length > 0);
    return loaded;
  } catch (err) {
    warmupDone(false);
    throw err;
  }
}

async function warmSteps(
  keep: string,
  opts: { fetchImpl?: typeof fetch; tries?: number; waitMs?: number },
): Promise<string[]> {
  const url = process.env.OLLAMA_URL ?? 'http://localhost:11434';
  const main = process.env.OLLAMA_MODEL ?? 'llama3.2:3b';
  const models = [...new Set([main, process.env.OLLAMA_REWRITE_MODEL?.trim() || main])];
  const doFetch = opts.fetchImpl ?? fetch;
  const tries = opts.tries ?? 10;
  const waitMs = opts.waitMs ?? 30_000;

  const loaded: string[] = [];
  for (const model of models) {
    for (let i = 0; i < tries; i++) {
      try {
        // A request with no prompt only loads the model.
        const res = await doFetch(`${url}/api/generate`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, keep_alive: keep }),
        });
        if (res.ok) { loaded.push(model); logger.info({ model }, 'AI model loaded'); break; }
      } catch { /* Ollama isn't up yet */ }
      if (i < tries - 1) await new Promise((r) => setTimeout(r, waitMs));
    }
  }
  // The rewrite's instructions first: a typed command uses them first, and
  // Ollama answers one request at a time, so a command waits behind these.
  const rewriteModel = models[models.length - 1];
  if (loaded.length === 0) return loaded;
  warmupStep(2);
  if (loaded.includes(rewriteModel)) await primeRewrite({ url, model: rewriteModel, keepAlive: keep, fetchImpl: opts.fetchImpl });

  // The form's instructions next: an unknown command reaches it before the chat model. On a Pi 4,
  // reading them takes about 100 s, and every command after that about 13 s.
  warmupStep(3);
  if (loaded.includes(main) && askingOn()) {
    try {
      await doFetch(`${url}/api/chat`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: main, stream: false, keep_alive: keep,
          messages: [{ role: 'system', content: understandPrompt(homeNames()) }, { role: 'user', content: 'hello' }],
          options: { num_predict: 1 },
        }),
        signal: AbortSignal.timeout(5 * 60_000),
      });
    } catch { /* only slower on the first command */ }
  }

  // The chat model's instructions, with and without its tools (the final
  // answer is written without them), read now so they're cached.
  warmupStep(4);
  if (loaded.includes(main)) {
    for (const tools of [TOOLS, undefined]) {
      try {
        await doFetch(`${url}/api/chat`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: main, stream: false, keep_alive: keep, ...(tools ? { tools } : {}),
            messages: [{ role: 'system', content: buildSystemPrompt() }, { role: 'user', content: 'hello' }],
            options: { num_predict: 1 },
          }),
          signal: AbortSignal.timeout(5 * 60_000),
        });
      } catch { /* only slower on the first message */ }
    }
  }
  return loaded;
}

/**
 * The chat model's instructions, with the home's device and room names, read
 * from the database each time, so a model doesn't invent names like
 * "pavilion_porch". They change rarely, so Ollama caches them: on a Pi only the
 * first message after a change pays to read them. The date comes last, so a
 * new day only re-reads that line.
 */
/**
 * The local model doesn't have the setup tools (setup-tools.ts), so it says where to go instead of
 * claiming to have set something up.
 */
const LOCAL_SETUP_NOTE = '\nYou cannot set up spoken reminders or daily check-ins here, or look up what happened earlier. If asked, say reminders and check-ins can be added on the Family page, past changes are on the Activity page, and Chat can do both with Claude turned on in Settings → AI.';

export function buildSystemPrompt(names: string[] = listDeviceNames()): string {
  const list = names.length ? names.map((n) => `- ${n}`).join('\n') : '(none yet)';
  return `You are HomeHub, a helpful smart home assistant. You control smart plugs and switches (TP-Link Kasa, Shelly, and others) and manage automation schedules.

Use the provided tools when the user wants to control devices or manage schedules. Be concise and friendly. After taking actions, briefly summarize what you did.

For the temperature inside or in a room, use get_thermostats; get_weather is only the weather outside. For whether one device or a room's devices are on, open or offline, use get_device_state.

IMPORTANT: When reporting device states, always use the exact data returned by the list_devices tool. Never guess or assume device states. To say which devices are on, report exactly the names in the "on" list of the tool result, and no others.

HomeHub usually pages rooms and people ("tell the kitchen dinner is ready", "announce …", "tell Ethan to come down") and plays music before a message reaches you. When one reaches you anyway, said some other way, do it with play_music or page; never say HomeHub can't play music or page. Earlier replies in this conversation such as "Paging …" or "Playing …" were really done by HomeHub: never say they weren't.

Do NOT output raw JSON or tool call syntax in your responses. Reply in plain words, in the language the user wrote in: Vietnamese to Vietnamese, Cantonese to Cantonese, Mandarin to Mandarin, English to English. Never translate a device name: use it exactly as listed.

Devices, rooms and their other names in this home. For a tool's alias, use one of these names exactly; never make one up:
${list}

Today's date: ${new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}`;
}

/**
 * Run the tool-call loop until Ollama stops requesting tools.
 * Returns the messages array (ready for a final text call) and all actions taken.
 */
export async function resolveTools(
  userMessage: string,
  history: ChatMessage[],
  ctx: ToolContext = NOBODY_IN_PARTICULAR,
): Promise<{ messages: OllamaMessage[]; actions: ActionTaken[] }> {
  const ollamaUrl = process.env.OLLAMA_URL ?? 'http://localhost:11434';
  const model     = process.env.OLLAMA_MODEL ?? 'llama3.2:3b';

  const messages: OllamaMessage[] = [
    { role: 'system', content: buildSystemPrompt() + LOCAL_SETUP_NOTE },
    ...history.slice(-10).map((m) => ({ role: m.role as OllamaMessage['role'], content: m.content })),
    { role: 'user', content: userMessage },
  ];

  const actions: ActionTaken[] = [];
  const MAX_ITERATIONS = 6;

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const res = await fetch(`${ollamaUrl}/api/chat`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      // Temperature 0: the same message gets the same decision (at the default,
      // qwen2.5:1.5b called the tool one time and only claimed to the next).
      body:    JSON.stringify({ model, messages, tools: TOOLS, stream: false, keep_alive: keepAlive(), options: { num_predict: MAX_REPLY_TOKENS, temperature: 0 } }),
    });

    if (!res.ok) throw new Error(`Ollama error ${res.status}: ${await res.text()}`);

    const data         = await res.json() as any;
    const assistantMsg = data.message as OllamaMessage;

    // A call written out as text is made after all; one too broken to read
    // isn't shown, since a person can't do anything with it.
    if (!assistantMsg.tool_calls?.length && assistantMsg.content) {
      const call = toolCallInText(assistantMsg.content, TOOL_NAMES);
      if (call) {
        assistantMsg.tool_calls = [{ function: call }];
        assistantMsg.content = '';
      } else if (looksLikeToolCall(assistantMsg.content, TOOL_NAMES)) {
        assistantMsg.content = notUnderstood();
      }
    }
    messages.push(assistantMsg);

    // No more tool calls — messages are ready for final text response
    if (!assistantMsg.tool_calls?.length) return { messages, actions };

    for (const call of assistantMsg.tool_calls) {
      const toolName = call.function.name;
      const toolArgs = toolArguments(call.function.arguments);
      logger.info({ tool: toolName, args: toolArgs }, 'NLP tool call');

      let result: unknown;
      try { result = await executeTool(toolName, toolArgs, userMessage, ctx); }
      catch (err: any) { result = { error: err.message }; }

      actions.push({ tool: toolName, args: toolArgs, result });
      messages.push({ role: 'tool', content: JSON.stringify(result), name: toolName });
    }
  }

  return { messages, actions };
}

// ── HomeHub's own rules, then a plain rewrite ───────────────────

/** `lang`: the language the answer is in, when HomeHub knows it better than its letters do (Chat's tags, tag-words.ts). */
type Handled = { response: string; actions: ActionTaken[]; help?: HelpExtras; lang?: Lang };

const CHAT_QUESTION = { timeoutMs: 6_000, windowMs: FOLLOW_UP_MS.chat };

const byRules = async (text: string, who: string): Promise<Handled | null> => {
  // "Is the garage closed?", 車房門閂咗未？: before the commands, whose verbs are in it. A garage door
  // found open is offered to be closed, and a yes does it (byAnswer).
  // "What rooms does the vacuum know?", "what's the vacuum doing?", 掃地機做緊咩？: only read, before the
  // vacuum commands, whose verbs are in it.
  const vacuum = await runVacuumQuestion(text, who);
  if (vacuum) return { response: vacuum.response, actions: vacuum.actions };
  const stated = answerStateQuestion(text);
  if (stated) {
    if (stated.offer) setPending(who, stated.offer);
    return { response: stated.response, actions: stated.actions };
  }
  // "Which batteries are low?", 邊啲電池就嚟冇電？: only read.
  const batteries = await runBatteryQuestion(text, who);
  if (batteries) return { response: batteries.response, actions: batteries.actions };
  // "What does Alexa call the kitchen lights?": only read, and before the commands, as "call" isn't one.
  const appNames = answerAppNamesQuestion(text);
  if (appNames) return { response: appNames.response, actions: [] };
  // "Tell the kitchen dinner is ready", 叫Ethan落嚟食飯, "reply I'm coming": the intercom.
  const paged = await runPageCommand(text, who);
  if (paged) return { response: paged.response, actions: paged.actions, lang: paged.lang };
  // "Start tai chi", 開始打太極: in Chat, where to follow it on the screen (a speaker says it step by step).
  const moved = runMovementCommand(text);
  if (moved) return { response: moved.response, actions: [], lang: moved.lang };
  // "How much do I weigh?", 我而家幾重？: the asker's latest weigh-in on the bathroom scale (body/question.ts).
  // With Claude, "how am I doing?" goes to it, to answer from every weigh-in.
  const weighed = runBodyQuestion(text, who, null, !!claudeInUse());
  if (weighed) return { response: weighed.response, actions: weighed.actions, lang: weighed.lang };
  // "I drank a glass of water", 飲咗一杯水: added to the asker's water today (body/drank.ts).
  const drank = runDrank(text, who);
  if (drank) return { response: drank.response, actions: [], lang: drank.lang };
  // "For lunch I had rice with fish", 早餐食咗兩隻蛋同一碗粥: said back and asked first, saved on a yes (body/said-meal.ts).
  const ate = runSaidMeal(text, who);
  if (ate) {
    if (ate.proposal) setPending(who, ate.proposal);
    return { response: ate.response, actions: [], lang: ate.lang };
  }
  // "Add milk and eggs to the shopping list", 加牛奶落購物清單, "what's on the shopping list?": the household's list.
  // With Claude, what the rules aren't sure of goes to it: a price question about a thing they can't name.
  const shopping = runShoppingCommand(text, who, undefined, !!claudeInUse());
  if (shopping) return { response: shopping.response, actions: shopping.actions, lang: shopping.lang };
  // "I'm home", 我返嚟喇: ends Away mode.
  const home = await runHomeAgainCommand(text, who);
  if (home) return { response: home.response, actions: home.actions };
  // "Undo that", 唔係呀，返返轉頭, "for 20 minutes", "and the porch light too": after this person's last command (undo.ts).
  const followed = await runFollowUp(text, currentActivity().undo);
  if (followed) return followed;
  // "Show the lyrics", 睇吓歌詞: the lyrics of what's playing, only read (lyrics-question.ts).
  const lyrics = await runLyricsQuestion(text, who);
  if (lyrics) return lyrics;
  // "Play Good Riddance in the kitchen", 下一首, "volume 30": the Sonos speakers, before the device commands.
  // "Kitchen", answering "Which speaker?": the song asked for plays there.
  const music = await runMusicRoomAnswer(text, who) ?? await runMusicCommand(text, who);
  if (music) return { response: music.response, actions: music.actions };
  // "Set the kitchen to 69", 廚房調到69度, "make it warmer upstairs": a thermostat's temperature, before
  // the power commands ("turn up the heat" isn't "on").
  const temp = await runThermostatCommand(text, who);
  if (temp) return { response: writtenDegrees(temp.response, temp.lang), actions: temp.actions };
  const ruled = await runVacuumCommand(text) ?? await runPowerCommand(text) ?? await runNativeCommand(text);
  if (ruled?.ask) {
    // Turning a thermostat off: asked first, and done on a yes (byAnswer).
    const lang: Lang = 'lang' in ruled && typeof ruled.lang === 'string' ? ruled.lang as Lang : 'en';
    const proposal = thermostatProposal(ruled.ask, lang, text);
    setPending(who, proposal);
    return { response: askText(proposal), actions: [] };
  }
  // "What's the temperature in the kitchen?": the thermostats, before the weather has it.
  const answered = ruled ?? await answerIndoorQuestion(text) ?? answerStatusQuestion(text) ?? await answerAsked(text, { who, ...CHAT_QUESTION });
  // The weather for what names a room with a thermostat and a number is a setting it didn't read: the AI has it.
  if (doubtfulWeather(text, answered)) {
    logger.info({ text }, 'A weather answer looked wrong (a room and a number): left to the AI');
    return null;
  }
  return answered;
};

/** The question for turning thermostats off, as a proposal a yes carries out. */
export function thermostatProposal(ask: ThermostatAsk, lang: Lang, text: string): Proposal {
  return { deviceIds: ask.deviceIds, aliases: ask.aliases, names: ask.aliases, state: false, minutes: null, door: false, lang, phrase: null, text };
}

/** A question the rules missed, read by Claude with the household's key (question-reader.ts). */
const byQuestion = (text: string, who: string): Promise<Handled | null> => answerMissed(text, { who, ...CHAT_QUESTION });

/**
 * After the rules: the command form and, with a key, the question reader, at the same time. A device the
 * form would ask about comes first; then a question; else null and the chat model has it, as before.
 * Recorded as the model's, but not listed in Teach HomeHub when a question was answered.
 */
async function byModelReading(text: string, who: string) {
  const [asked, question] = await Promise.all([byForm(text, who), byQuestion(text, who)]);
  recordCommand(text, 'model', { resolved: !isHandled(asked) && question !== null });
  return { asked, answer: isHandled(asked) ? asked : question };
}

// ── "Did you mean…?" (confirm.ts) ───────────────────────────────

/** CHAT_ASK=off goes back to the chat model for every command the rules don't know. */
const askingOn = () => process.env.CHAT_ASK?.trim().toLowerCase() !== 'off';

/** The home's devices, rooms and scenes, as the form offers them. */
export function homeNames(): HomeNames {
  const db = getDb();
  const devices = db.prepare('SELECT id, alias, nicknames, room, driver_type, is_protected FROM devices').all() as
    (PowerDevice & { id: number; alias: string; nicknames: string | null; room: string | null; driver_type: string | null })[];
  const scenes = db.prepare('SELECT name, nicknames FROM scenes').all() as { name: string; nicknames: string | null }[];
  const list = (v: string | null): string[] => { try { const a = JSON.parse(v ?? '[]'); return Array.isArray(a) ? a.map(String) : []; } catch { return []; } };
  return {
    devices: devices.map((d) => ({
      alias: d.alias, nicknames: list(d.nicknames), room: d.room,
      // As "<room> lights" reads elsewhere: not a camera, a door, a valve or a protected device.
      light: !isCamera(d) && !isGarageDoor(d) && !isProtectedDevice(d) && !notALight(d),
      ...(d.driver_type === 'roomba' ? { vacuum: true } : {}),
      // On or off now, so a misheard verb can be read as the likely change (understandPrompt). Not for a
      // camera or a garage door, and not when it's offline or not yet known.
      ...(() => {
        const c = isCamera(d) || isGarageDoor(d) ? undefined : getCachedState(d.id);
        return c?.online ? { on: c.state } : {};
      })(),
    })),
    scenes: scenes.map((sc) => ({ name: sc.name, nicknames: list(sc.nicknames) })),
  };
}

/** A yes or no to the question this person was just asked. Anything else drops the question. */
/** "Show me music commands", "what can I say?": the grouped list (command-list.ts). */
function byCommandList(text: string, who: string): Handled | null {
  const asked = commandsQuestion(text);
  if (!asked) return null;
  const { response, suggestions } = commandsAnswer(asked, who);
  return { response, actions: [], help: { links: [], suggestions } };
}

async function byAnswer(text: string, who: string): Promise<Handled | null> {
  // Setting something up from Chat (setup-tools.ts): saved only on a yes.
  const plan = takePlan(who);
  if (plan) {
    const kind = answerKind(text);
    if (kind === 'yes') {
      try { return { response: plan.run(), actions: [] }; }
      catch (err) {
        logger.warn({ err }, 'Chat setup not saved');
        return { response: (err as Error).message || 'It couldn’t be saved.', actions: [] };
      }
    }
    if (kind === 'no') return { response: PLAN_DECLINED[plan.lang], actions: [] };
    // Anything else is a new message: the question lapses, as a switch's does.
  }
  const proposal = takePending(who);
  if (!proposal) return null;
  const kind = answerKind(text);
  if (kind === 'yes') {
    const done = await confirm(proposal);
    return { response: done.response, actions: done.actions };
  }
  if (kind === 'no') return { response: declined(proposal), actions: [] };
  return null;
}

/**
 * The model fills in a form, and HomeHub asks before doing what it read. Null when the model
 * didn't name anything to switch, or couldn't be reached: then the chat model has it, as before.
 */
async function byForm(text: string, who: string): Promise<Handled & { lang?: never } | { lang: Lang } | null> {
  if (!askingOn()) return null;
  // "Every day at 11pm" is a schedule, not a switch now: the chat model has the schedule tools.
  if (asksForLater(text)) return null;
  const home = homeNames();
  let read: UnderstandResult | null = null;
  const key = claudeInUse();
  if (key) {
    const r = await understandWithClaude(text, home, { apiKey: key, timeoutMs: 8_000 });
    if (r.inputTokens) recordClaudeUse(r.inputTokens, r.outputTokens ?? 0);
    if (r.error) {
      // Not reached, or the key stopped working: this HomeHub's model answers instead.
      logger.warn({ err: r.error }, 'Claude form not filled; using the local model');
      recordClaudeFailure(r.error === 'refused' ? 'Claude declined to answer one message.' : claudeErrorText(r.status, r.error));
    } else read = r;
  }
  read ??= await understandWithOllama(text, home, {
    url:   process.env.OLLAMA_URL ?? 'http://localhost:11434',
    model: process.env.OLLAMA_MODEL ?? 'llama3.2:3b',
    keepAlive: keepAlive(),
  });
  if (read.error) logger.warn({ err: read.error }, 'NLP form not filled');
  const reading = propose(text, read.understanding);
  logger.info({ ms: read.ms, read: read.understanding, reading: reading?.kind ?? null }, 'NLP form');
  if (!reading) return read.understanding ? { lang: read.understanding.lang } : null;
  if (reading.kind === 'refuse') return { response: refusalReply(reading), actions: [] };
  setPending(who, reading.proposal);
  return { response: askText(reading.proposal), actions: [] };
}

const isHandled = (r: Awaited<ReturnType<typeof byForm>>): r is Handled => !!r && 'response' in r;

// ── Voice: "Did you mean…?" out loud ────────────────────────────

/** What the speaker says back for a voice command the rules missed, in the language it was heard in. */
export interface VoiceAsk {
  say:  string;
  lang: Lang;
  /** Set when HomeHub is asking: the speaker listens for a yes or no and sends it with this id. */
  confirmId?: string;
}

/**
 * A voice command the rules didn't understand, with Claude in use: Claude fills in the form, and the
 * speaker asks "Should I turn on Kitchen light?" before anything is switched, as Chat does. Null when Claude
 * isn't in use, couldn't answer, or read nothing to switch: the speaker says it didn't understand.
 *
 * Only Claude, not this HomeHub's model: on heard speech the small model asked the wrong question
 * too often (the command test set) to be worth a question out loud. wake: the wake word the speaker
 * was woken with, which Claude is told about (see understandPrompt).
 */
export async function askForVoice(text: string, lang: Lang | null, wake = ''): Promise<VoiceAsk | null> {
  if (!askingOn() || asksForLater(text)) return null;
  const key = claudeInUse();
  if (!key) return null;
  // Shorter than Chat's: someone is standing at the speaker waiting.
  const r = await understandWithClaude(text, homeNames(), { apiKey: key, timeoutMs: 6_000, ...(wake ? { wake } : {}) });
  if (r.inputTokens) recordClaudeUse(r.inputTokens, r.outputTokens ?? 0);
  if (r.error) {
    logger.warn({ err: r.error }, 'Claude form not filled for voice');
    recordClaudeFailure(r.error === 'refused' ? 'Claude declined to answer one message.' : claudeErrorText(r.status, r.error));
    return null;
  }
  const reading = propose(text, r.understanding);
  logger.info({ ms: r.ms, read: r.understanding, reading: reading?.kind ?? null }, 'Voice form');
  if (!reading) return null;
  // Said in the voice the speaker heard, whatever language Claude thought it was.
  if (reading.kind === 'refuse') {
    const said = { ...reading, lang: lang ?? reading.lang };
    return { say: refusedText(said), lang: said.lang };
  }
  const proposal = { ...reading.proposal, lang: lang ?? reading.proposal.lang };
  const confirmId = randomUUID();
  setPending(`voice:${confirmId}`, proposal);
  return { say: askText(proposal), lang: proposal.lang, confirmId };
}

/** Words that may ask for music or a page, in each language: only then is Claude asked (voice-tools below). */
const MUSIC_OR_PAGE = /播|唱|槍|枪|歌|聽|听|音樂|音乐|喇叭|音響|音响|下一首|大聲|細聲|叫|話|话|講|讲|通知|廣播|广播|告訴|告诉|\b(?:play|song|music|album|playlist|speaker|sonos|tell|page|announce|ask|louder|quieter|skip|pause)\b|phát|nhạc|bài|loa|nói|gọi|báo|nhắn/i;

/**
 * A voice command the rules didn't read, which may ask for music or a page: Claude, with only the
 * play_music and page tools, as Chat has them. Done at once, as when the rules read it, since neither
 * can open a door or switch a device; and only with what was said (notSaid), so a song or message is
 * never made up. "唱真的愛你beyond喺廚房" heard with its words out of order, say. Null when Claude isn't in
 * use, the words have nothing of music or a page in them, or Claude calls neither tool.
 */
export async function musicOrPageForVoice(text: string, lang: Lang | null, wake = '', opts: { client?: { messages: { create: (body: any) => Promise<any> } } } = {}): Promise<{ say: string; lang: Lang; actions: ActionTaken[]; listen?: true } | null> {
  const music = MUSIC_OR_PAGE.test(text);
  // Shopping too: "冇晒豉油", "we're out of eggs", a price, the list, the fridge or dinner, in words the rules didn't read.
  const shopping = SHOPPING_WORDS.test(text);
  if (!askingOn() || asksForLater(text) || (!music && !shopping)) return null;
  const key = claudeInUse();
  if (!key) return null;
  const said = lang ?? langOf(text);
  const allowed = new Set([...(music ? ['play_music', 'page'] : []), ...(shopping ? [SHOPPING_TOOL.function.name] : [])]);
  let done: { response: string; actions: ActionTaken[]; lang: Lang; listen?: true } | null = null;
  const shop: ShoppingToolTurn = { offered: false, missed: null };
  const execute = async (name: string, args: Record<string, unknown>): Promise<unknown> => {
    if (done) return { error: 'Already done. Stop.' };
    if (!allowed.has(name)) return { error: 'Not available here.' };
    if (name === SHOPPING_TOOL.function.name) {
      const items = Array.isArray(args['items']) ? args['items'].filter((i): i is string => typeof i === 'string') : [];
      const ungroundedItems = (args['action'] === 'add' || args['action'] === 'remove') ? itemsNotSaid(items, text) : null;
      if (ungroundedItems) return { error: ungroundedItems };
      const step = shoppingToolStep(args, 'voice', said, text, shop);
      if ('error' in step) return step;
      if ('reply' in step) return step.reply;
      const s = step.final;
      done = { response: s.response, actions: s.actions, lang: said };
      return { success: true, note: s.response };
    }
    const ungrounded = notSaid(name, args, text);
    if (ungrounded) return { error: ungrounded };
    const r = name === 'page' ? await runPageTool(args, 'voice', said) : await runMusicTool(args, 'voice', said);
    if ('error' in r) return r;
    // "Which speaker?": the speaker listens for the room, as when the rules read it.
    done = { response: r.response, actions: r.actions, lang: said, ...('listen' in r && r.listen ? { listen: true as const } : {}) };
    return { success: true, note: r.response };
  };
  const system = `What follows was said to a voice speaker at home, through speech recognition, and HomeHub's own rules didn't understand it.${music ? ' If it asks to play music or control what\'s playing, call play_music; if it asks to tell, call or announce something to someone at home, call page.' : ''}${shopping ? ' If it\'s about the household\'s shopping (adding what they need or have run out of, taking something off the list, what\'s on it, what something cost, what to use up, or what to cook), call shopping_list.' : ''} Otherwise call nothing and answer NONE. Use only words that were said: never make up a song, a room, a message or an item. Speech recognition often runs words together or puts the room last, and mishears the wake word at the start.${wake ? `\nThe wake word just before it was "${wake}".` : ''}`;
  try {
    const r = await chatWithClaude(text, [], {
      apiKey: key, system, tools: [...TOOLS, SHOPPING_TOOL].filter((t) => allowed.has(t.function.name)),
      execute, stop: () => done !== null, timeoutMs: 6_000, ...(opts.client ? { client: opts.client } : {}),
    });
    recordClaudeUse(r.inputTokens, r.outputTokens);
  } catch (err) {
    const e = err as ClaudeChatError;
    logger.warn({ err: e.message, status: e.status }, 'Claude could not read a voice command for music, a page or shopping');
    if (!done && !shop.missed) return null;
  }
  // Asked about a name HomeHub didn't know, and none of the household's was the same thing: HomeHub's answer.
  if (!done && shop.missed) done = { response: shop.missed.response, actions: shop.missed.actions, lang: said };
  const finished = done as { response: string; actions: ActionTaken[]; lang: Lang; listen?: true } | null;
  if (!finished) return null;
  logger.info({ actions: finished.actions.map((a) => a.tool) }, 'Voice command read by Claude for music, a page or shopping');
  return { say: finished.response, lang: finished.lang, actions: finished.actions, ...(finished.listen ? { listen: true as const } : {}) };
}

/**
 * The yes or no heard after the speaker asked. Null when it isn't asking that any more (answered,
 * or more than two minutes ago). heard: the answer as said. A length of time in it ("係啦，五十分鐘")
 * is how long to leave the devices on: it was often the part of the command the speaker misheard.
 */
export async function answerVoiceAsk(confirmId: string, answer: 'yes' | 'no', heard?: string): Promise<Handled & { lang: Lang } | null> {
  const asked = takePending(`voice:${confirmId}`);
  if (!asked) return null;
  if (answer === 'no') return { response: declined(asked), actions: [], lang: asked.lang };
  const minutes = heard && asked.state && !asked.door && !asked.scene ? durationAtEnd(heard) : null;
  const proposal = minutes ? { ...asked, minutes } : asked;
  const done = await confirm(proposal, true);
  return { response: done.response, actions: done.actions, lang: proposal.lang };
}

/** How Claude should answer, on top of the chat model's instructions. */
function claudeStyle(): string {
  const tz = homeTz();
  const now = new Date().toLocaleString('en-US', { timeZone: tz, weekday: 'long', hour: 'numeric', minute: '2-digit' });
  // The date too, as YYYY-MM-DD, for reminders and looking things up ("in 20 minutes", "last night").
  const today = new Date().toLocaleDateString('en-CA', { timeZone: tz });
  return `

Replies may be read aloud: answer in one or two short sentences of plain text, with no markdown, lists or headings.
The home's time zone is ${tz}, and it's now ${now} there (${today}). Say times in the home's time zone, the way people say them ("5:02 PM").
Switching a device asks the person first: call set_power_state for what they most likely mean, and HomeHub asks them "Should I turn on …?" itself. Setting a thermostat's temperature works the same way, with set_thermostat. Don't offer to switch something in your own words, and never say something was switched.
Earlier answers in this conversation came from HomeHub's own records and tools, even where the tool calls aren't shown: they're right. Never say an earlier answer wasn't checked or verified, nor take it back, unless the person says it's wrong; if asked again, look it up again.
For anything about the person's own weight or body (body fat, muscle, BMI, trends, another unit), use get_body_measurements: HomeHub has their bathroom scale's weigh-ins. Asked how they're doing or progressing, you may use up to five sentences: how weight, body fat and muscle moved over the weeks (weekly averages, not one day), where each stands against its healthy range, and one encouraging, practical note. Be kind and plain; you're not a doctor, and say so only if they ask about health risks.
HomeHub learns names: when someone says yes to its question, it remembers the words they used for next time, and an admin can add nicknames on a device's page. Never say HomeHub can't remember a name.`;
}

/**
 * The rules didn't understand it: a small model says it again plainly
 * ("turn on ffice liights" → "turn on office lights"), and if the rules
 * understand that, they act on it. Null leaves it to the full chat model.
 */
/**
 * With the household's Anthropic key: Claude Haiku answers, with the same tools as the local chat.
 * Null when there's no key or Claude couldn't answer; then this HomeHub's model does, as before.
 */
async function byClaudeChat(text: string, history: ChatMessage[], who: string, lang: Lang | undefined, admin = false, extra = ''): Promise<Handled | null> {
  const key = claudeInUse();
  if (!key) return null;
  // Claude never switches anything itself either: a switch becomes "Did you mean…?", as with the form.
  let asked: Handled | null = null;
  const shop: ShoppingToolTurn = { offered: false, missed: null };
  const ctx: ToolContext = { who, admin };
  const execute = async (name: string, args: Record<string, unknown>): Promise<unknown> => {
    if (name === HISTORY_TOOL.function.name) return runHistoryTool(args);
    // The asker's own weigh-ins, read only (body/tool.ts).
    if (name === BODY_TOOL.function.name) return runBodyTool(args, who);
    if (SETUP_TOOL_NAMES.has(name)) {
      if (asked) return { error: 'HomeHub is already asking the user about one change. Wait for their answer.' };
      const r = runSetupTool(name, args, ctx);
      if (r.ask) {
        takePending(who);   // one question at a time
        setPlan(who, r.ask);
        asked = { response: r.ask.question, actions: [] };
      }
      return r.result;
    }
    if ((name === 'play_music' || name === 'page') && !asksForLater(text)) {
      // Music and the intercom are done at once, as when the rules read them, and HomeHub's own answer is
      // the reply ("Playing 沉默是金 on Kitchen Sonos"), with its action tags.
      if (asked) return { error: 'HomeHub is already answering about one thing. Wait for the user.' };
      const ungrounded = notSaid(name, args, text);
      if (ungrounded) return { error: ungrounded };
      const said = lang ?? langOf(text);
      const r = name === 'page' ? await runPageTool(args, who, said) : await runMusicTool(args, who, said);
      if ('error' in r) return r;
      asked = { response: r.response, actions: r.actions };
      return { success: true, note: r.response };
    }
    if (name === SHOPPING_TOOL.function.name) {
      // The shopping list: done at once, as when the rules read it, and HomeHub's own answer is the reply.
      if (asked) return { error: 'HomeHub is already answering about one thing. Wait for the user.' };
      const step = shoppingToolStep(args, who, lang ?? langOf(text), text, shop);
      if ('error' in step) return step;
      if ('reply' in step) return step.reply;
      const r = step.final;
      asked = { response: r.response, actions: r.actions };
      return { success: true, note: r.response };
    }
    if (name === 'set_thermostat' && !asksForLater(text)) {
      // A temperature too: "Should I set Kitchen Thermostat to 69 degrees?", done on the yes.
      if (asked) return { error: 'HomeHub is already asking the user about one change. Wait for their answer.' };
      const q = await thermostatToolQuestion(args, text, lang ?? 'en');
      if ('error' in q) return q;
      setPending(who, q.proposal);
      asked = { response: askText(q.proposal), actions: [] };
      return { asking: true, note: 'HomeHub is asking the user to confirm. Nothing was changed yet.' };
    }
    if (name !== 'set_power_state' || asksForLater(text)) return executeTool(name, args, text, ctx);
    if (asked) return { error: 'HomeHub is already asking the user about one change. Wait for their answer.' };
    const alias = String(args.alias ?? '');
    const group = findDeviceGroup(alias);
    const one = group.length ? null : findDeviceByName(alias);
    const devices = group.length ? group.map((d) => d.alias) : one && !('error' in one) ? [String(one.device.alias)] : [];
    if (!devices.length) return { error: one && 'error' in one ? one.error : `No device is called ${alias}.` };
    const minutes = timerMinutes(args.minutes) ?? null;
    const reading = propose(text, { action: String(args.state) === 'on' ? 'on' : 'off', devices, scene: null, minutes, lang: lang ?? 'en' });
    if (!reading) return { error: 'Nothing there can be switched.' };
    if (reading.kind === 'refuse') {
      asked = { response: refusalReply(reading), actions: [] };
      return { error: 'HomeHub doesn’t do that from chat or voice.' };
    }
    setPending(who, reading.proposal);
    asked = { response: askText(reading.proposal), actions: [] };
    return { asking: true, note: 'HomeHub is asking the user to confirm. Nothing was switched yet.' };
  };
  try {
    const r = await chatWithClaude(text, history, {
      apiKey: key, system: buildSystemPrompt() + claudeStyle() + extra, tools: [...TOOLS, ...SETUP_TOOLS, HISTORY_TOOL, SHOPPING_TOOL, BODY_TOOL], execute, stop: () => asked !== null,
    });
    recordClaudeUse(r.inputTokens, r.outputTokens);
    if (asked) return asked;
    // Asked about a name HomeHub didn't know, and none of the household's was the same thing: HomeHub's answer.
    if (shop.missed) return { response: shop.missed.response, actions: shop.missed.actions };
    for (const a of r.actions) logger.info({ tool: a.tool, args: a.args }, 'Claude tool call');
    const response = r.response
      ? honestReply(r.response, r.actions)
      : r.actions.some((a) => a.tool === 'set_power_state') ? didntSwitch(r.actions) : notUnderstood();
    // "I can check the receipts again if you'd like.": Yes and No buttons, as for HomeHub's own questions.
    // "Tell me which room": a button for each speaker, named as the answer's language names it.
    if (asksWhichSpeaker(response)) {
      const said = langOf(response);
      offerChoices(speakerRows().map((r) => speakerIn(said, r)));
    } else if (endsWithOffer(response)) offerAnswer(lang ?? langOf(text));
    return { response, actions: r.actions };
  } catch (err) {
    const e = err as ClaudeChatError;
    logger.warn({ err: e.message, status: e.status }, 'Claude chat failed; using the local model');
    recordClaudeFailure(e.message === 'refused' ? 'Claude declined to answer one message.' : claudeErrorText(e.status, e.message));
    return null;
  }
}

/**
 * "How do I…?" (help.ts): with Claude, Claude answers from the guide's sections and can set it up; without
 * it, or if Claude can't be reached, HomeHub answers from its own summaries. Never switches anything.
 * "What can HomeHub do?" is always HomeHub's own: it's about this home, and needs no model.
 */
async function byHelp(asked: HelpAsked, text: string, history: ChatMessage[], ctx: ToolContext): Promise<Handled> {
  const claude = !!claudeInUse();
  if (claude && !asked.general) {
    const r = await byClaudeChat(text, history, ctx.who, asked.lang, ctx.admin, helpInstructions(asked, ctx));
    if (r) return { ...r, response: plainAnswer(r.response), help: helpExtras(asked, ctx) };
  }
  const local = answerHelp(asked, ctx, claude);
  return { response: local.response, actions: [], help: local.help };
}

/** Answered by this HomeHub's model, which Claude would have understood better: say so, once a day. */
function localModelHint(ctx: ToolContext): HelpExtras | null {
  if (claudeInUse() || isPending(ctx.who)) return null;
  const hint = claudeHint(ctx);
  return hint ? { links: [], suggestions: [], hint } : null;
}

async function byRewrite(text: string): Promise<Handled | null> {
  const plain = await rewriteMessage(text, { keepAlive: keepAlive() });
  return plain ? byRules(plain, 'rewrite') : null;
}

// ── Non-streaming entry point ───────────────────────────────────

export async function processMessage(
  userMessage: string,
  history: ChatMessage[],
  who = 'chat',
  role?: string,
): Promise<{ response: string; actions: ActionTaken[]; help?: HelpExtras }> {
  const ctx: ToolContext = { who, admin: role === 'admin' };
  const answered = await byAnswer(userMessage, who);
  if (answered) return answered;

  const listed = byCommandList(userMessage, who);
  if (listed) return listed;

  const handled = await byRules(userMessage, who);
  if (handled) {
    recordCommand(userMessage, 'rules');
    return handled;
  }

  const help = helpQuestion(userMessage);
  if (help) return byHelp(help, userMessage, history, ctx);

  const { asked, answer } = await byModelReading(userMessage, who);
  if (answer) return answer;

  const claude = await byClaudeChat(userMessage, history, who, asked?.lang, ctx.admin);
  if (claude) return claude;

  const rewritten = await byRewrite(userMessage);
  if (rewritten) return rewritten;

  const { messages, actions } = await resolveTools(userMessage, history, ctx);

  // The last message is already a text response (no tool calls) — return it directly
  const last = messages[messages.length - 1];
  if (last.role === 'assistant' && !last.tool_calls?.length && last.content) {
    return { response: honestReply(last.content, actions), actions };
  }

  // Shouldn't reach here normally, but fall back to a final call
  return { response: 'Done — actions completed.', actions };
}

// ── Streaming entry point ───────────────────────────────────────

export type StreamEvent =
  /** Who answers: HomeHub's own rules, or the AI model (named). Sent first. */
  | { type: 'meta'; by: 'rules' | 'model'; model?: string }
  | { type: 'action'; action: ActionTaken }
  /** Under the answer: buttons to screens, questions to tap next, and whether to mention Claude (help.ts). */
  | ({ type: 'help' } & HelpExtras)
  | { type: 'token';  content: string }
  /** `lang`: the answer's language, when HomeHub knows it (for the tags under it). */
  | { type: 'done'; lang?: Lang }
  | { type: 'error';  message: string };

export async function* processMessageStream(
  userMessage: string,
  history: ChatMessage[],
  who = 'chat',
  role?: string,
): AsyncGenerator<StreamEvent> {
  const ctx: ToolContext = { who, admin: role === 'admin' };
  const answered = await byAnswer(userMessage, who);
  if (answered) {
    yield { type: 'meta', by: 'rules' };
    for (const action of answered.actions) yield { type: 'action', action };
    yield { type: 'token', content: answered.response };
    yield { type: 'done' };
    return;
  }

  const listed = byCommandList(userMessage, who);
  if (listed) {
    yield { type: 'meta', by: 'rules' };
    if (listed.help) yield { type: 'help', ...listed.help };
    yield { type: 'token', content: listed.response };
    yield { type: 'done' };
    return;
  }

  const handled = await byRules(userMessage, who);
  if (handled) recordCommand(userMessage, 'rules');
  if (handled) {
    yield { type: 'meta', by: 'rules' };
    for (const action of handled.actions) yield { type: 'action', action };
    yield { type: 'token', content: handled.response };
    yield handled.lang ? { type: 'done', lang: handled.lang } : { type: 'done' };
    return;
  }

  const help = helpQuestion(userMessage);
  if (help) {
    const byClaude = !help.general && !!claudeInUse();
    yield byClaude ? { type: 'meta', by: 'model', model: CLAUDE_LABEL } : { type: 'meta', by: 'rules' };
    const answered = await byHelp(help, userMessage, history, ctx);
    for (const action of answered.actions) yield { type: 'action', action };
    if (answered.help) yield { type: 'help', ...answered.help };
    yield { type: 'token', content: answered.response };
    yield { type: 'done' };
    return;
  }

  const ollamaUrl = process.env.OLLAMA_URL ?? 'http://localhost:11434';
  const model     = process.env.OLLAMA_MODEL ?? 'llama3.2:3b';
  yield { type: 'meta', by: 'model', model: claudeInUse() ? CLAUDE_LABEL : model };

  const { asked, answer } = await byModelReading(userMessage, who);
  if (answer) {
    for (const action of answer.actions) yield { type: 'action', action };
    yield { type: 'token', content: answer.response };
    yield { type: 'done' };
    return;
  }

  const claude = await byClaudeChat(userMessage, history, who, asked?.lang, ctx.admin);
  if (claude) {
    for (const action of claude.actions) yield { type: 'action', action };
    yield { type: 'token', content: claude.response };
    yield { type: 'done' };
    return;
  }

  const rewritten = await byRewrite(userMessage);
  if (rewritten) {
    for (const action of rewritten.actions) yield { type: 'action', action };
    yield { type: 'token', content: rewritten.response };
    yield { type: 'done' };
    return;
  }

  let messages: OllamaMessage[];
  let actions: ActionTaken[];

  try {
    ({ messages, actions } = await resolveTools(userMessage, history, ctx));
  } catch (err: any) {
    logger.warn({ reason: err?.message }, 'Chat model not answering');
    yield { type: 'error', message: chatModelDown(userMessage) };
    return;
  }

  // Emit each action taken
  for (const action of actions) yield { type: 'action', action };

  // Check if last message already has text (resolveTools returned early on final text)
  const last = messages[messages.length - 1];
  if (last.role === 'assistant' && !last.tool_calls?.length && last.content) {
    // Stream it character-by-character to simulate streaming from cache
    // (In practice resolveTools already made the final non-streaming call)
    yield { type: 'token', content: honestReply(last.content, actions) };
    { const tip = localModelHint(ctx); if (tip) yield { type: 'help', ...tip }; }
    yield { type: 'done' };
    return;
  }

  // A switch was tried and none worked: the answer is checked whole before
  // it's shown, so it can't say otherwise. (Streaming can't be taken back.)
  if (actions.some((a) => a.tool === 'set_power_state') && !switchedAnything(actions)) {
    let answer = '';
    try {
      const res = await fetch(`${ollamaUrl}/api/chat`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ model, messages, stream: false, keep_alive: keepAlive(), options: { num_predict: MAX_REPLY_TOKENS } }),
      });
      if (res.ok) answer = ((await res.json()) as any).message?.content ?? '';
    } catch { /* answered below */ }
    yield { type: 'token', content: answer ? honestReply(answer, actions) : didntSwitch(actions) };
    { const tip = localModelHint(ctx); if (tip) yield { type: 'help', ...tip }; }
    yield { type: 'done' };
    return;
  }

  // Stream final response from Ollama
  let streamRes: Response;
  try {
    streamRes = await fetch(`${ollamaUrl}/api/chat`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ model, messages, stream: true, keep_alive: keepAlive(), options: { num_predict: MAX_REPLY_TOKENS } }),
    });
    if (!streamRes.ok) throw new Error(`Ollama error ${streamRes.status}`);
  } catch (err: any) {
    logger.warn({ reason: err?.message }, 'Chat model not answering');
    yield { type: 'error', message: chatModelDown(userMessage) };
    return;
  }

  const reader  = streamRes.body!.getReader();
  const decoder = new TextDecoder();
  let   buf         = '';
  let   accumulated = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });

      const lines = buf.split('\n');
      buf = lines.pop() ?? '';

      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const chunk = JSON.parse(line) as any;
          if (chunk.message?.content) {
            accumulated += chunk.message.content;
            yield { type: 'token', content: chunk.message.content };
          }
          if (chunk.done) {
            // If the entire response looks like a raw tool-call JSON, suppress it
            const trimmed = accumulated.trim();
            if (looksLikeToolCall(trimmed, TOOL_NAMES)) {
              // Model output a tool call as text — emit a fallback message instead
              yield { type: 'error', message: notUnderstood() };
            } else {
              { const tip = localModelHint(ctx); if (tip) yield { type: 'help', ...tip }; }
              yield { type: 'done' };
            }
            return;
          }
        } catch { /* skip malformed chunk */ }
      }
    }
  } finally {
    reader.releaseLock();
  }

  yield { type: 'done' };
}
