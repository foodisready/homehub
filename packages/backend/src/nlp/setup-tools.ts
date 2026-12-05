/**
 * Setting things up from Chat: spoken reminders, daily check-ins, and who gets told.
 *
 *   "remind Mum to take her medicine at 9 every morning and check she did"
 *     → "Should I add this reminder? At 9 AM every day the speakers will say "Time to take your
 *        medicine", then ask if it's done. If nobody says yes, the family is told."
 *   "yes" → saved, as if added on the Family page.
 *
 * The model fills in the tool's arguments; HomeHub checks them exactly as the Family page does,
 * reads them back in the person's language, and saves only on a yes. A model can misread "9" as
 * 9 PM, or Mum's check-in as everyone's, so nothing is saved on its word alone.
 *
 * Reminders are anyone's to add, as on the Family page; check-ins are an admin's. These tools are
 * offered to Claude only: the small local model mixes up tools as the list grows (the command test
 * set), and light switching matters more.
 */
import { getDb } from '../db';
import { deleteReminder, listReminders, readReminder, ReminderError, saveReminder, type Reminder } from '../family/reminders';
import { audience, CheckinError, dayKey, deleteCheckin, listCheckins, saveCheckin, type Checkin } from '../family/checkin';
import { excludedReason, setWatts } from '../energy/usage';
import { cronProblem } from '../routes/cron-check';
import { notifyScheduler } from '../routes/schedules';
import { describeTiming, readCron, timingPhrase } from '../routes/schedule-words';
import { assistantMaySwitch, type PowerDevice } from '../devices/power';
import { findDeviceByName } from './find-device';
import type { Lang } from './confirm';
import { joinAnd, say } from '../messages/say';
import { LANGS } from '../language/lang';

// ── What's waiting for a yes, per person ────────────────────────

export interface Plan {
  lang: Lang;
  /** The question asked: what a yes will do. */
  question: string;
  /** Does it, and says what was done. */
  run: () => string;
}

const PLAN_MS = 2 * 60_000;
const plans = new Map<string, { plan: Plan; until: number }>();

export function setPlan(who: string, plan: Plan, now = Date.now()): void { plans.set(who, { plan, until: now + PLAN_MS }); }

/** The plan `who` was last asked about, if still waiting. Taken: a second answer finds nothing. */
export function takePlan(who: string, now = Date.now()): Plan | null {
  const w = plans.get(who);
  plans.delete(who);
  return w && w.until > now ? w.plan : null;
}

export const PLAN_DECLINED = Object.fromEntries(LANGS.map((l) => [l, say('setup.declined', l)])) as Record<Lang, string>;

// ── The tools ───────────────────────────────────────────────────

const LANG_ARG = { type: 'string', enum: ['en', 'yue', 'zh', 'vi'], description: 'The language the user wrote in: en, yue (Cantonese), zh (Mandarin) or vi' };
const DAYS_ARG = {
  type: 'array', items: { type: 'integer' },
  description: 'Weekdays, 0 = Sunday to 6 = Saturday. Leave out for every day. Weekdays: [1,2,3,4,5]',
};

export const SETUP_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'create_reminder',
      description: 'Add a spoken reminder: the home’s speakers say it out loud at the times given, such as "Time to take your medicine" at 09:00, '
        + 'or "Time to drink some water" every 2 hours from 9 to 5 (times 09:00, 11:00, 13:00, 15:00, 17:00). The user is asked to confirm before it is saved. '
        + 'If they didn’t say when, ask them first. Not for switching devices: use create_schedule for that.',
      parameters: {
        type: 'object',
        properties: {
          text:  { type: 'string', description: 'What the speakers say, written as it should be said, in the language it should be said in, e.g. "Time to take your medicine" or "食藥喇"' },
          times: { type: 'array', items: { type: 'string' }, description: 'Times of day, 24-hour HH:MM, at most 12, e.g. ["09:00"] or ["09:00","21:00"]' },
          days:  DAYS_ARG,
          ask:   { type: 'boolean', description: 'True to ask afterwards if it was done ("did you take it?"), and tell the family if nobody says yes. For medicine, usually true.' },
          date:  { type: 'string', description: 'For a one-time reminder, the day, YYYY-MM-DD (today’s date for "in 20 minutes" or "at 3 today"). Leave out for one that repeats every day or on days.' },
          lang:  LANG_ARG,
        },
        required: ['text', 'times', 'lang'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_reminders',
      description: 'List the spoken reminders, with their ids, times and days',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_reminder',
      description: 'Delete spoken reminders by id (from list_reminders). The user is asked to confirm first.',
      parameters: {
        type: 'object',
        properties: { ids: { type: 'array', items: { type: 'integer' } }, lang: LANG_ARG },
        required: ['ids', 'lang'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_checkin',
      description: 'Set up a daily check-in: if there is no sign of anyone at home (a light or plug switched, motion, the app, voice, water) '
        + 'between "from" and "by", HomeHub tells the family. E.g. "tell us if there’s no activity at Mum’s by 10 AM". Admins only. The user is asked to confirm first.',
      parameters: {
        type: 'object',
        properties: {
          name:      { type: 'string', description: 'Who or what it watches over, as the family says it, e.g. "Mum" or "Grandpa"' },
          by:        { type: 'string', description: 'The time by which there should be a sign of activity, 24-hour HH:MM, e.g. "10:00"' },
          from:      { type: 'string', description: 'When it starts looking, 24-hour HH:MM. Leave out for 05:00.' },
          days:      DAYS_ARG,
          ask_first: { type: 'boolean', description: 'True to ask out loud at home first ("are you OK?") before telling the family' },
          lang:      LANG_ARG,
        },
        required: ['name', 'by', 'lang'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_checkins',
      description: 'List the daily check-ins, with their ids and what they watch for',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_checkin',
      description: 'Delete a daily check-in by id (from list_checkins). Admins only. The user is asked to confirm first.',
      parameters: {
        type: 'object',
        properties: { id: { type: 'integer' }, lang: LANG_ARG },
        required: ['id', 'lang'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'set_device_watts',
      description: 'Set how many watts a device draws when on, for the Energy page’s estimates, e.g. "the kitchen lights are 4 bulbs of 9 W" is 36. '
        + 'Admins only. The user is asked to confirm first.',
      parameters: {
        type: 'object',
        properties: {
          device: { type: 'string', description: 'The device’s name' },
          watts:  { type: 'number', description: 'Watts when on, 0 to 5000, added up for several bulbs' },
          lang:   LANG_ARG,
        },
        required: ['device', 'watts', 'lang'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_schedule',
      description: 'Change a device schedule by id (from list_schedules): pause or resume it, or move it to a new time. '
        + 'Give only what changes. Admins only. The user is asked to confirm first.',
      parameters: {
        type: 'object',
        properties: {
          schedule_id:          { type: 'integer' },
          enabled:              { type: 'boolean', description: 'false pauses it, true resumes it' },
          cron_expression:      { type: 'string', description: 'A new fixed time, as a cron expression, e.g. "0 22 * * *" for 10 PM daily' },
          solar_event:          { type: 'string', enum: ['sunrise', 'sunset', 'dawn', 'dusk', 'goldenHour', 'solarNoon'], description: 'A new sun time' },
          solar_offset_minutes: { type: 'integer', description: 'Minutes from the sun event, e.g. -30 for 30 minutes before' },
          lang:                 LANG_ARG,
        },
        required: ['schedule_id', 'lang'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'who_gets_alerts',
      description: 'Who HomeHub tells when a check-in sees no activity, a reminder goes unanswered, or someone asks for help: the phones with HomeHub’s notifications on, and email',
      parameters: { type: 'object', properties: {} },
    },
  },
] as const;

export const SETUP_TOOL_NAMES = new Set<string>(SETUP_TOOLS.map((t) => t.function.name));

// ── Saying times and days ───────────────────────────────────────

const asLang = (v: unknown): Lang => (v === 'yue' || v === 'zh' || v === 'vi' ? v : 'en');

/** "9 AM", "9:30 PM"; 上午9點; 9 giờ sáng. */
export function timeWords(hhmm: string, lang: Lang): string {
  const [h, m] = hhmm.split(':').map(Number);
  const mm = m ? `:${String(m).padStart(2, '0')}` : '';
  const h12 = h % 12 || 12;
  if (lang === 'en') return h === 0 && !m ? 'midnight' : h === 12 && !m ? 'noon' : `${h12}${mm} ${h < 12 ? 'AM' : 'PM'}`;
  if (lang === 'vi') return `${h12}${m ? ` giờ ${m}` : ' giờ'} ${h < 11 ? 'sáng' : h < 13 ? 'trưa' : h < 18 ? 'chiều' : 'tối'}`;
  const part = h < 6 ? '凌晨' : h < 12 ? '上午' : h < 13 ? '中午' : h < 18 ? '下午' : '晚上';
  const point = lang === 'yue' ? '點' : '点';
  return `${part}${h12}${point}${m ? `${m}分` : ''}`;
}

const DAY_IDS = ['setup.day.sunday', 'setup.day.monday', 'setup.day.tuesday', 'setup.day.wednesday', 'setup.day.thursday', 'setup.day.friday', 'setup.day.saturday'] as const;
const dayName = (d: number, lang: Lang): string => say(DAY_IDS[d], lang);

/** "every day", "on weekdays", "on Monday and Thursday". */
export function dayWords(days: number[], lang: Lang): string {
  const key = [...days].sort().join('');
  if (key === '0123456') return say('setup.days.every', lang);
  if (key === '12345') return say('setup.days.weekdays', lang);
  if (key === '06') return say('setup.days.weekends', lang);
  return say('setup.days.on', lang, { days: [...days].sort().map((d) => dayName(d, lang)) });
}

// ── Running a tool ──────────────────────────────────────────────

export interface SetupContext { who: string; admin: boolean }

/** A tool's answer for the model, and, when HomeHub is asking, the question to put to the person. */
export interface SetupResult { result: unknown; ask?: Plan }

const ADMIN_ONLY = { error: 'Only an admin can set up check-ins. Tell the user to ask an admin, or to use the Family page if they are one.' };

const asking = (plan: Plan): SetupResult => ({
  result: { asking: true, note: 'HomeHub is asking the user to confirm. Nothing is saved until they say yes.' }, ask: plan,
});

/** A one-time reminder's day: "today", "tomorrow", "on Tuesday, Nov 24". */
export function dateWords(day: string, lang: Lang, now = new Date()): string {
  if (day === dayKey(now)) return say('setup.date.today', lang);
  if (day === dayKey(new Date(now.getTime() + 86_400_000))) return say('setup.date.tomorrow', lang);
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d, 12));
  return say('setup.date.on', lang, {
    date: lang === 'en' ? date.toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'short', day: 'numeric' }) : '',
    weekday: dayName(date.getUTCDay(), lang), d, m,
  });
}

/** "9 AM and 9 PM every day", "3 PM today"; in Chinese the day comes first, with no spaces: 每日上午9點. */
function whenWords(times: string[], days: number[], lang: Lang, onDay: string | null = null): string {
  return say('setup.when', lang, { times: times.map((x) => timeWords(x, lang)), days: onDay ? dateWords(onDay, lang) : dayWords(days, lang) });
}

const SUN_IDS = { sunrise: 'setup.sun.sunrise', sunset: 'setup.sun.sunset', dawn: 'setup.sun.dawn', dusk: 'setup.sun.dusk', goldenHour: 'setup.sun.golden_hour', solarNoon: 'setup.sun.solar_noon' } as const;

/** A schedule's time in the language: 每日上午7點, 日落後30分鐘; null when it's an unusual cron (the page's English then). */
function scheduleWhen(t: { trigger_type: string; cron_expression: string | null; solar_event: string | null; solar_offset_minutes: number }, lang: Lang): string | null {
  if (t.trigger_type === 'cron') {
    const c = readCron(t.cron_expression ?? '');
    return c ? whenWords(c.times, c.days, lang) : null;
  }
  const id = SUN_IDS[(t.solar_event ?? '') as keyof typeof SUN_IDS];
  if (t.trigger_type !== 'solar' || !id) return null;
  const sun = say(id, lang), days = dayWords([0, 1, 2, 3, 4, 5, 6], lang), off = t.solar_offset_minutes;
  if (!off) return say('setup.sun.at', lang, { sun, days });
  return say(off < 0 ? 'setup.sun.before' : 'setup.sun.after', lang, { minutes: Math.abs(off), sun, days });
}

const reminderLine = (r: Pick<Reminder, 'text' | 'at' | 'days' | 'onDay'>, lang: Lang) =>
  say('setup.reminder.line', lang, { when: whenWords([r.at], r.days, lang, r.onDay), text: r.text });

function createReminder(args: Record<string, unknown>): SetupResult {
  const lang = asLang(args['lang']);
  const raw = Array.isArray(args['times']) ? args['times'] : typeof args['times'] === 'string' ? [args['times']] : [];
  // "9:00" is read as "09:00".
  const times = [...new Set(raw.map((t) => String(t).trim().replace(/^(\d):/, '0$1:')))].sort();
  if (!times.length) return { result: { error: 'Say when: times is required, 24-hour HH:MM. Ask the user when if they didn’t say.' } };
  if (times.length > 12) return { result: { error: 'At most 12 times a day. Ask the user to space them out.' } };
  const onDay = typeof args['date'] === 'string' && args['date'].trim() ? args['date'].trim() : null;
  const input = {
    text: args['text'], at: times[0], ask: args['ask'] === true, onDay,
    ...(args['days'] !== undefined && !onDay ? { days: args['days'] } : {}),
  };
  let checked: ReturnType<typeof readReminder>;
  try {
    checked = readReminder(input);
    for (const at of times.slice(1)) readReminder({ ...input, at });
  } catch (err) {
    if (err instanceof ReminderError) return { result: { error: err.message } };
    throw err;
  }
  const when = whenWords(times, checked.days, lang, onDay);
  return asking({
    lang, question: say(times.length > 1 ? 'setup.reminder.add' : 'setup.reminder.add_one', lang, { when, text: checked.text, ask: checked.ask }),
    run: () => {
      const saved = times.map((at) => saveReminder({ ...input, at }));
      return saved.length > 1
        ? say('setup.reminder.added', lang, { n: saved.length, repeats: !onDay })
        : say('setup.reminder.added_one', lang, { repeats: !onDay });
    },
  });
}

function deleteReminders(args: Record<string, unknown>): SetupResult {
  const lang = asLang(args['lang']);
  const ids = (Array.isArray(args['ids']) ? args['ids'] : [args['ids']]).map(Number).filter(Number.isInteger);
  const all = listReminders();
  const found = all.filter((r) => ids.includes(r.id));
  if (!found.length) return { result: { error: 'No reminder has that id. Use list_reminders.' } };
  const lines = found.map((r) => reminderLine(r, lang)).join('; ');
  return asking({
    lang, question: found.length > 1 ? say('setup.reminder.delete', lang, { n: found.length, lines }) : say('setup.reminder.delete_one', lang, { lines }),
    run: () => {
      const n = found.filter((r) => deleteReminder(r.id)).length;
      return n === 1 ? say('setup.reminder.deleted_one', lang) : say('setup.reminder.deleted', lang, { n });
    },
  });
}

/** "the HomeHub app on 3 phones (Anna and Jeff) and 2 email addresses", or null when nobody would be told. */
function audienceWords(lang: Lang): string | null {
  const a = audience();
  if (!a.phones && !a.emails) return null;
  const parts: string[] = [];
  if (a.phones) parts.push(say(a.phones === 1 ? 'setup.audience.phones_one' : 'setup.audience.phones', lang, { n: a.phones, people: a.people }));
  if (a.emails) parts.push(say(a.emails === 1 ? 'setup.audience.emails_one' : 'setup.audience.emails', lang, { n: a.emails }));
  return joinAnd(parts, lang);
}

function createCheckin(args: Record<string, unknown>, ctx: SetupContext): SetupResult {
  if (!ctx.admin) return { result: ADMIN_ONLY };
  const lang = asLang(args['lang']);
  const hhmm = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/^(\d):/, '0$1:') : v);
  const input: Record<string, unknown> = {
    name: args['name'], by: hhmm(args['by']), ...(args['from'] !== undefined ? { from: hhmm(args['from']) } : {}),
    ...(args['days'] !== undefined ? { days: args['days'] } : {}), askFirst: args['ask_first'] === true,
  };
  // Checked the way saving checks it, without saving: in a transaction that's rolled back.
  let preview: Checkin;
  const db = getDb();
  try {
    db.exec('SAVEPOINT checkin_preview');
    try { preview = saveCheckin(input); } finally { db.exec('ROLLBACK TO checkin_preview'); db.exec('RELEASE checkin_preview'); }
  } catch (err) {
    if (err instanceof CheckinError) return { result: { error: err.message } };
    throw err;
  }
  const who = audienceWords(lang);
  const [f, b] = [timeWords(preview.from, lang), timeWords(preview.by, lang)];
  const days = dayWords(preview.days, lang);
  const span = say('setup.checkin.span', lang, { from: f, by: b, days });
  const q = say('setup.checkin.add', lang, { name: preview.name, span, ask_first: preview.askFirst, who: who ?? say('setup.audience.family', lang) });
  return asking({
    lang, question: `${q}${who ? '' : ` ${say('setup.nobody', lang)}`}`,
    run: () => {
      saveCheckin(input);
      return say('setup.checkin.added', lang);
    },
  });
}

function removeCheckin(args: Record<string, unknown>, ctx: SetupContext): SetupResult {
  if (!ctx.admin) return { result: ADMIN_ONLY };
  const lang = asLang(args['lang']);
  const c = listCheckins().find((x) => x.id === Number(args['id']));
  if (!c) return { result: { error: 'No check-in has that id. Use list_checkins.' } };
  return asking({
    lang, question: say('setup.checkin.delete', lang, { name: c.name, by: timeWords(c.by, 'en') }),
    // Already gone: said in English whatever the language, as it always has been.
    run: () => (deleteCheckin(c.id) ? say('setup.deleted', lang) : say('setup.already_gone', lang)),
  });
}

const ADMIN_ONLY_DEVICES = { error: 'Only an admin can change this, as in Settings. Tell the user to ask an admin. Nothing was changed.' };

function deviceWatts(args: Record<string, unknown>, ctx: SetupContext): SetupResult {
  if (!ctx.admin) return { result: ADMIN_ONLY_DEVICES };
  const lang = asLang(args['lang']);
  const match = findDeviceByName(String(args['device'] ?? ''));
  if ('error' in match) return { result: { error: match.error } };
  const d = match.device as { id: number; alias: string; driver_type: string; driver_config: string | null };
  const excluded = excludedReason(d);
  if (excluded) return { result: { error: `${d.alias} is a ${excluded}: its energy isn’t estimated from watts, so there’s nothing to set.` } };
  const watts = Number(args['watts']);
  if (!Number.isFinite(watts) || watts < 0 || watts > 5000) return { result: { error: 'watts must be a number from 0 to 5000' } };
  const w = Math.round(watts * 10) / 10;
  return asking({
    lang, question: say('setup.watts.ask', lang, { device: d.alias, watts: w }),
    run: () => {
      setWatts(d.id, w);
      return say('setup.watts.done', lang, { device: d.alias, watts: w });
    },
  });
}

const SOLAR = ['sunrise', 'sunset', 'dawn', 'dusk', 'goldenHour', 'solarNoon'];

interface ScheduleRow {
  id: number; device_id: number; label: string; trigger_type: string; cron_expression: string | null; solar_event: string | null;
  solar_offset_minutes: number; state: number; enabled: number; alias: string; driver_type: string; is_protected: number;
  /** Set when it runs a scene; alias is then the scene's name. */
  scene_id: number | null;
}

function updateSchedule(args: Record<string, unknown>, ctx: SetupContext): SetupResult {
  if (!ctx.admin) return { result: { error: 'Only an admin can change schedules, as on the Schedules page. Tell the user to ask an admin. Nothing was changed.' } };
  const lang = asLang(args['lang']);
  const db = getDb();
  const row = db.prepare(`SELECT s.*, COALESCE(d.alias, sc.name) AS alias, d.driver_type, d.is_protected FROM schedules s
    LEFT JOIN devices d ON d.id = s.device_id LEFT JOIN scenes sc ON sc.id = s.scene_id WHERE s.id = ?`)
    .get(Number(args['schedule_id'])) as ScheduleRow | undefined;
  if (!row) return { result: { error: 'No schedule has that id. Use list_schedules.' } };
  if (row.trigger_type === 'auto_off') return { result: { error: 'That one turns a device off after it comes on: change it on the Schedules page.' } };

  const next = { enabled: row.enabled === 1, trigger_type: row.trigger_type, cron: row.cron_expression, solar: row.solar_event, offset: row.solar_offset_minutes };
  if (typeof args['enabled'] === 'boolean') next.enabled = args['enabled'];
  const cron = typeof args['cron_expression'] === 'string' && args['cron_expression'].trim() ? args['cron_expression'].trim() : null;
  const solar = typeof args['solar_event'] === 'string' && args['solar_event'] ? args['solar_event'] : null;
  if (cron && solar) return { result: { error: 'Give a fixed time or a sun time, not both' } };
  if (cron) {
    const problem = cronProblem(cron);
    if (problem) return { result: { error: `${problem} Nothing was changed.` } };
    Object.assign(next, { trigger_type: 'cron', cron, solar: null, offset: 0 });
  }
  if (solar) {
    if (!SOLAR.includes(solar)) return { result: { error: `solar_event must be one of ${SOLAR.join(', ')}` } };
    Object.assign(next, { trigger_type: 'solar', cron: null, solar });
  }
  if (args['solar_offset_minutes'] !== undefined) {
    const off = Number(args['solar_offset_minutes']);
    if (!Number.isInteger(off) || Math.abs(off) > 720) return { result: { error: 'solar_offset_minutes must be whole minutes, up to 720 either way' } };
    if (next.trigger_type !== 'solar') return { result: { error: 'An offset only goes with a sun time' } };
    next.offset = off;
  }
  const moved = next.trigger_type !== row.trigger_type || next.cron !== row.cron_expression || next.solar !== row.solar_event || next.offset !== row.solar_offset_minutes;
  if (!moved && next.enabled === (row.enabled === 1)) return { result: { error: 'Nothing to change: it already is like that.' } };
  // Resuming or moving one that opens a garage door is still opening it: the page's to do, not Chat's.
  if (!row.scene_id && (moved || next.enabled) && !assistantMaySwitch(row as unknown as PowerDevice, row.state === 1) && row.state === 1) {
    return { result: { error: `For safety, Chat doesn’t resume or move a schedule that opens ${row.alias}. An admin can on the Schedules page.` } };
  }

  const door = row.driver_type === 'meross';
  const nextTiming = { trigger_type: next.trigger_type, cron_expression: next.cron, solar_event: next.solar, solar_offset_minutes: next.offset };
  const timeText = timingPhrase(nextTiming);
  // A schedule named by its time ("Every day at midnight") is renamed with it.
  const label = moved && row.label === describeTiming(row) ? describeTiming(nextTiming) : row.label;
  const what = !moved ? (next.enabled ? 'resume' : 'pause') : 'move';
  const action = row.scene_id ? 'setup.schedule.action_run' : door ? (row.state === 1 ? 'setup.schedule.action_open' : 'setup.schedule.action_close')
    : row.state === 1 ? 'setup.schedule.action_on' : 'setup.schedule.action_off';
  const named = { device: row.alias, label: row.label };
  // English says the new time as the Schedules page does; another language from its own words.
  const question = what === 'move' ? say('setup.schedule.move', lang, { ...named, action: say(action, lang), when: lang === 'en' ? timeText : scheduleWhen(nextTiming, lang) ?? timeText, paused: !next.enabled })
    : say(what === 'pause' ? 'setup.schedule.pause' : 'setup.schedule.resume', lang, named);
  return asking({
    lang, question,
    run: () => {
      db.prepare('UPDATE schedules SET enabled = ?, trigger_type = ?, cron_expression = ?, solar_event = ?, solar_offset_minutes = ?, label = ? WHERE id = ?')
        .run(next.enabled ? 1 : 0, next.trigger_type, next.cron, next.solar, next.offset, label, row.id);
      notifyScheduler();
      return say('setup.schedule.done', lang);
    },
  });
}

/** Runs one of SETUP_TOOLS. */
export function runSetupTool(name: string, args: Record<string, unknown>, ctx: SetupContext): SetupResult {
  switch (name) {
    case 'create_reminder': return createReminder(args);
    case 'delete_reminder': return deleteReminders(args);
    case 'list_reminders':
      return { result: listReminders().map((r) => ({ id: r.id, text: r.text, at: r.at, once: r.onDay, when: reminderLine(r, 'en'), enabled: r.enabled, asksIfDone: r.ask })) };
    case 'create_checkin': return createCheckin(args, ctx);
    case 'set_device_watts': return deviceWatts(args, ctx);
    case 'update_schedule': return updateSchedule(args, ctx);
    case 'delete_checkin': return removeCheckin(args, ctx);
    case 'list_checkins':
      return {
        result: listCheckins().map((c) => ({
          id: c.id, name: c.name, from: c.from, by: c.by, days: dayWords(c.days, 'en'), enabled: c.enabled, asksAtHomeFirst: c.askFirst, pausedUntil: c.pausedUntil,
        })),
      };
    case 'who_gets_alerts': {
      const a = audience();
      return {
        result: {
          phones: a.phones, people: a.people, emailAddresses: a.emails, summary: audienceWords('en') ?? say('setup.nobody', 'en'),
          howToChange: 'Each person turns on notifications in the HomeHub app on their own phone, in Settings → Notifications. Email addresses are set by an admin in Settings → Integrations → Email alerts.',
        },
      };
    }
    default: return { result: { error: `Unknown tool ${name}` } };
  }
}
