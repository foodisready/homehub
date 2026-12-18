/**
 * "Did you mean…?": what HomeHub does with a model's reading of a command it didn't know.
 *
 * The rules act on names the home already has. Anything else goes to a model, and a model can be
 * wrong (the command test set: even qwen2.5:7b switched the wrong device, or the right one the wrong
 * way, in about one answer in five). So a model never switches anything itself. It proposes, and the
 * person confirms:
 *
 *   "tắt hết đèn phòng khách"  →  "Tắt Living room statue, Living room lamps và Woman statue?"
 *   "có"                        →  switched, and "hết đèn phòng khách" saved as their nickname,
 *
 * so the next time the same words are said, the rules act on them at once, with no model and no
 * question. A household teaches HomeHub its own words by using it, rather than anyone writing rules.
 *
 * Whether on or off, open or close, comes from the rules' own reading of the verb when they have one
 * (they're exact about "tắt", "熄" and "turn of"), and from the model only when they don't. A garage
 * door is only ever closed, and cameras are never paused this way, as everywhere else in Chat.
 */
import { say } from '../messages/say';
import { offerAnswer, offerToOpen } from './offers';
import { getDb } from '../db';
import type { PowerDevice } from '../devices/power';
import { doorReply, isCamera, isGarageDoor, isThermostat, isVacuum, parseDoorCommand, parsePowerCommand, runGroupCommand } from './commands';
import { findDeviceByName, findDeviceGroup, normalize } from './find-device';
import { getCachedState } from '../kasa/device.cache';
import { fold, inLanguage, parseNativeCommand } from './native-commands';
import { resolve as resolveMiss, saveDeviceNickname, suggestPhrase, TeachError } from './teach';
import type { ActionTaken } from './nlp.service';
import type { Understanding } from './understand';

export type Lang = 'en' | 'yue' | 'zh' | 'vi';

export interface Proposal {
  deviceIds: number[];
  aliases:   string[];
  /** The same devices, named as people say them in `lang` (their nicknames), for saying back. */
  names?:    string[];
  /** On, or for a garage door, false: close. */
  state:     boolean;
  minutes:   number | null;
  door:      boolean;
  lang:      Lang;
  /** The words to save as the devices' nickname once confirmed: what the rules will look up next time. */
  phrase:    string | null;
  /** The command as given: once confirmed, it's no longer a miss to teach. */
  text:      string;
  /** Set the thermostats to this, rather than switch them (Claude's set_thermostat, thermostat-command.ts). */
  temperature?: { value: number; unit: 'F' | 'C'; side: 'heat' | 'cool' | null };
  /** Run this scene, which arms the alarm, rather than switch devices: picked out of other talk, so asked first. */
  scene?: { id: number; name: string };
  /** Save this meal, said in Chat or to a speaker (body/said-meal.ts), rather than switch devices: `ask` is the question. */
  meal?: { personId: number; day: string; questionId: string; foods: string[]; veg: number; ask: string; name: string };
}

/** "Should I run Good night? It arms the alarm.": a scene that arms the alarm, heard among other words. */
export function sceneProposal(scene: { id: number; name: string }, lang: Lang, text: string): Proposal {
  return { deviceIds: [], aliases: [scene.name], state: true, minutes: null, door: false, lang, phrase: null, text, scene };
}

export type Reading =
  | { kind: 'ask'; proposal: Proposal }
  /** Something HomeHub won't do from Chat or voice, whatever was meant. */
  | { kind: 'refuse'; why: 'door-open' | 'camera-pause'; lang: Lang; doors?: { id: number; alias: string }[] };

// ── What the rules can read, even of a name they don't know ─────

interface RuleReading { name: string; state: boolean; lang: Lang }

/** The verb and the name as the rules read them: "turn of uffice lighs" → off, "uffice lighs". */
export function readCommand(text: string): RuleReading | null {
  const native = parseNativeCommand(text);
  if (native) return { name: native.name, state: native.state, lang: native.lang };
  const english = parseDoorCommand(text) ?? parsePowerCommand(text);
  return english ? { name: english.name, state: english.state, lang: 'en' } : null;
}

// Words that name every light, or none in particular: never one device's nickname.
const GENERIC = new Set([
  'light', 'lights', 'lamp', 'lamps', 'all', 'everything', 'it', 'them', 'all lights', 'all the lights', 'the lights',
  'den', 'het den', 'tat ca', 'tat ca den', 'tat ca cac den', 'cac den', 'nhung den', 'het',
  '燈', '全部', '全部燈', '所有燈', '啲燈', '個燈', '燈仔',
].map((w) => fold(w)));

const DURATION = /分鐘|分钟|鐘頭|钟头|小時|小时|個鐘|个钟|\b(?:\d+\s*)?(?:minutes?|mins?|hours?|hrs?|seconds?)\b|(?:^|\s)(?:phút|giờ|tiếng)(?=$|\s)/i;

/** A phrase worth remembering: specific, and long enough not to turn up inside other commands. */
export function learnable(phrase: string | null | undefined): string | null {
  if (!phrase) return null;
  const trimmed = phrase.trim().replace(/\s+/g, ' ').replace(/^(?:the|my)\s+/i, '');
  const key = fold(trimmed);
  if (!key || trimmed.length > 60 || GENERIC.has(key)) return null;
  // More than a name: "office light. turn off office light".
  if (/[.!?;。！？；]/.test(trimmed) || /\b(?:turn|switch|and|then)\b/.test(key)) return null;
  // A length of time: "廚房間三十分鐘二十幾" was saved as the kitchen lights' nickname (2026-11-28).
  if (DURATION.test(trimmed)) return null;
  // Two things named back to back, misheard: "泊車女人燈幻人燈" for 客廳男人燈女人燈 was saved as the woman statue's
  // nickname (2026-12-14). A name has one 燈, 門 or 掣; two are two names.
  if ((trimmed.match(/[燈灯門门掣]/g) ?? []).length >= 2) return null;
  const chinese = (key.match(/[㐀-鿿]/g) ?? []).length;
  const latin = (key.match(/[a-z0-9]/g) ?? []).length;
  return chinese >= 2 || latin >= 3 ? trimmed : null;
}

/** The phrase to save: the name the rules read, else the part of the message that names something. */
function phraseOf(text: string, rule: RuleReading | null): string | null {
  if (rule) return learnable(rule.name);
  const suggested = suggestPhrase(text);
  return suggested.kind === 'device' ? learnable(suggested.phrase) : null;
}

// ── A model's reading, made into a question ─────────────────────

type Row = PowerDevice & { id: number; alias: string; driver_type?: string | null; nicknames?: string | null };

const HAN = /\p{Script=Han}/u;

/**
 * A device's name in the language it's being asked about: "Bật đèn của nhà vua?", not "Bật King's
 * lamp?". Of its nicknames in that language, the one most like what was said; its own name when it
 * has none. Vietnamese names are told by their accented letters, Chinese ones by their characters.
 */
export function nameIn(row: { alias: string; nicknames?: string | null }, lang: Lang, said: string, others: Set<string> = new Set()): string {
  if (lang === 'en') return row.alias;
  let list: unknown = [];
  try { list = JSON.parse(row.nicknames ?? '[]'); } catch { /* none */ }
  if (!Array.isArray(list)) return row.alias;
  const inLang = list.filter((n): n is string => typeof n === 'string' && !!n.trim()
    && (lang === 'vi' ? !HAN.test(n) && /[^\x00-\x7f]/.test(n) : HAN.test(n)));
  // Not a nickname other devices share, when they aren't being asked about: "係咪要開客廳燈？" for the
  // oil painting lamps alone read as the whole living room (2026-11-29). Shared ones only if that's all.
  const own = inLang.filter((n) => !others.has(fold(n)));
  const fits = own.length ? own : inLang;
  if (!fits.length) return row.alias;
  const heard = fold(said);
  const words = new Set(heard.split(' '));
  const score = (n: string) => {
    const f = fold(n);
    return lang === 'vi'
      ? f.split(' ').filter((w) => w && words.has(w)).length
      : [...new Set(f)].filter((ch) => HAN.test(ch) && heard.includes(ch)).length;
  };
  return fits.reduce((best, n) => (score(n) > score(best) ? n : best), fits[0]);
}

/** The nicknames of every device not in `rows`, folded: names that would also mean something else. */
function othersNames(rows: { id: number }[]): Set<string> {
  const ids = rows.map((r) => r.id);
  const rest = getDb().prepare(`SELECT nicknames FROM devices WHERE id NOT IN (${ids.map(() => '?').join(',')})`)
    .all(...ids) as { nicknames: string | null }[];
  return new Set(rest.flatMap((r) => readNicknames(r.nicknames)).map((n) => fold(n)));
}

/**
 * What to ask, given what the model read. Null when the model didn't name any device to switch
 * (a question, a scene, or unclear): the caller answers that as it does today.
 */
export function propose(text: string, u: Understanding | null): Reading | null {
  if (!u || !['on', 'off', 'open', 'close'].includes(u.action) || !u.devices.length) return null;
  const rule = readCommand(text);
  const lang: Lang = rule?.lang ?? u.lang;
  const state = rule ? rule.state : u.action === 'on' || u.action === 'open';

  const rows = getDb().prepare(`SELECT * FROM devices WHERE alias IN (${u.devices.map(() => '?').join(',')})`)
    .all(...u.devices) as Row[];
  if (!rows.length) return null;
  const doors = rows.filter(isGarageDoor);
  // A garage door together with lights isn't one thing to ask about.
  if (doors.length && doors.length !== rows.length) return null;
  if (doors.length && state) return { kind: 'refuse', why: 'door-open', lang, doors: doors.map((d) => ({ id: d.id, alias: d.alias })) };
  if (!state && rows.some(isCamera)) return { kind: 'refuse', why: 'camera-pause', lang };

  return {
    kind: 'ask',
    proposal: {
      deviceIds: rows.map((r) => r.id).sort((a, b) => a - b),
      aliases:   rows.map((r) => r.alias),
      names:     rows.map((r) => nameIn(r, lang, text, othersNames(rows))),
      state,
      minutes:   state && !doors.length ? u.minutes : null,
      door:      doors.length > 0,
      lang,
      phrase:    phraseOf(text, rule),
      text,
    },
  };
}

/**
 * A device's name heard alone, with the verb lost ("卓希床頭燈": 開 swallowed by the wake word), as a
 * yes-or-no question: the change it most likely needs, from whether it's on now. All off: on; any on:
 * off. "係咪要開卓希床頭燈？" can be answered 係, where "你想開定熄…？" couldn't (2026-11-28).
 * Null when the name isn't exactly one device or one shared name, or for what isn't simply switched
 * (a camera, a garage door, a thermostat, the vacuum), or when its state isn't known: then the speaker
 * asks "on or off?" as before.
 */
export function onOrOffProposal(name: string, lang: Lang): Proposal | null {
  const group = findDeviceGroup(name) as unknown as Row[];
  const one = group.length ? null : findDeviceByName(name);
  const rows: Row[] = group.length ? group : one && 'device' in one ? [one.device as unknown as Row] : [];
  if (!rows.length || rows.some((r) => isCamera(r) || isGarageDoor(r) || isThermostat(r) || isVacuum(r))) return null;
  const states = rows.map((r) => getCachedState(r.id));
  if (states.some((c) => !c?.online)) return null;
  const state = !states.some((c) => c!.state);
  return {
    deviceIds: rows.map((r) => r.id).sort((a, b) => a - b),
    aliases:   rows.map((r) => r.alias),
    names:     lang === 'en' ? rows.map((r) => r.alias) : [name],
    state,
    minutes:   null,
    door:      false,
    lang,
    phrase:    null,
    text:      name,
  };
}

// ── Saying it ───────────────────────────────────────────────────

function listNames(all: string[], lang: Lang): string {
  // Two lamps sharing a nickname: "đèn phòng của chủ", not "đèn phòng của chủ và đèn phòng của chủ".
  const names = [...new Set(all)];
  if (names.length < 2) return names.join('');
  const and = { en: ' and ', vi: ' và ', yue: '同', zh: '和' }[lang];
  const sep = lang === 'en' || lang === 'vi' ? ', ' : '、';
  return names.slice(0, -1).join(sep) + and + names[names.length - 1];
}

/** "Should I turn off My office lamp?", in the language the command was given in. */
export function askText(p: Proposal): string {
  if (p.meal) return p.meal.ask;
  const names = listNames(p.names ?? p.aliases, p.lang);
  if (p.scene) return say('confirm.ask.scene_arms', p.lang, { names });
  // In words, as a speaker would say it: "69°F" is read "69 F".
  if (p.temperature) return say(p.temperature.unit === 'F' ? 'confirm.ask.temperature_f' : 'confirm.ask.temperature_c', p.lang, { names, n: p.temperature.value });
  // Said aloud, "Bật đèn bếp?" and "Turn on Porch light?" sound like HomeHub doing it, not asking: the voice
  // doesn't rise at the end. So they ask in words, as 係咪 and 吗 already do.
  const id = p.door ? 'confirm.ask.close' : p.state ? 'confirm.ask.on' : 'confirm.ask.off';
  return say(id, p.lang, { names, minutes: p.minutes ?? null });
}

/** Why it won't, for voice and Siri: nothing to tap there. */
export const refusedText = (r: Extract<Reading, { kind: 'refuse' }>) => say(r.why === 'door-open' ? 'door.open.refused' : 'camera.pause.refused', r.lang);

/** The refusal for Chat: opening a garage door the AI read offers its button in the app (offers.ts). */
export function refusalReply(r: Extract<Reading, { kind: 'refuse' }>): string {
  return r.why === 'door-open' && r.doors?.length && offerToOpen(r.doors) ? say('door.open.tap', r.lang) : refusedText(r);
}

// ── The answer ──────────────────────────────────────────────────

// 'phay': voice typing hears "phải" as "phẩy" (comma), which is never an answer on its own.
const YES = new Set(['yes', 'y', 'yeah', 'yep', 'yup', 'ok', 'okay', 'sure', 'do it', 'yes please', 'please', 'correct', 'right', 'thats right',
  'co', 'u', 'uh', 'vang', 'da', 'dung', 'dung roi', 'phai', 'phay', 'duoc', 'co a', 'vang a', 'da vang', 'dong y',
  '係', '系', '係呀', '系呀', '係啊', '好', '好呀', '好啊', '啱', '啱呀', '冇錯', '得', '得呀', '是', '是的', '对', '對', '对的', '嗯', '可以', '好的', '没错', '沒錯']
  .map((w) => fold(w)));
const NO = new Set(['no', 'n', 'nope', 'cancel', 'dont', 'stop', 'wrong', 'never mind', 'no thanks', 'not that',
  'khong', 'sai', 'dung lam', 'thoi', 'khong phai', 'khong a', 'huy',
  '唔係', '唔系', '唔好', '唔使', '唔要', '唔啱', '錯', '错', '不', '不是', '不要', '不用', '别', '別', '取消']
  .map((w) => fold(w)));

/** An answer said twice or more, once: "yes yes", "phai phai", 係係, 唔係唔係 (2026-12-06). */
export function sayOnce(key: string): string {
  const words = key.split(' ');
  for (let size = 1; size <= words.length / 2; size++) {
    if (words.length % size === 0 && words.every((w, i) => w === words[i % size])) return words.slice(0, size).join(' ');
  }
  // Characters, with no spaces between them: 係係, 好好好, 唔係唔係.
  return words.length === 1 ? key.replace(/^(.+?)\1+$/u, '$1') : key;
}

/** Yes, no, or neither (then the message is a new command), for a reply to "Did you mean…?". */
export function answerKind(text: string): 'yes' | 'no' | null {
  const key = fold(text)
    .replace(/[.!?,;:。！？，、~～'’]/g, ' ')
    .replace(/(?:啦|喇|呀|啊|吖|囉|咧|吧|了|嘅)+$/, '')
    .replace(/\s+(?:nhe|nha|a|di)$/, '')
    .trim().replace(/\s+/g, ' ');
  if (YES.has(key)) return 'yes';
  if (NO.has(key)) return 'no';
  const once = sayOnce(key);
  return YES.has(once) ? 'yes' : NO.has(once) ? 'no' : null;
}

// "And" between two things: 同, 同埋, 和, 跟, 及, "and", "và", "&".
const JOINED = /同|和|跟|及|\band\b|\bvà\b|&/i;

/**
 * Whether the words name a device and then go on to something else ("客廳男人燈同為客車女人等":
 * the man statue's lamp and the woman's, misheard), so they're a command, not a new name. On
 * 2026-11-28 that phrase was saved as the man statue's nickname, and came up in every question about it.
 */
export function joinsNames(phrase: string): boolean {
  if (!JOINED.test(phrase)) return false;
  const words = normalize(phrase);
  const rows = getDb().prepare('SELECT alias, nicknames FROM devices').all() as { alias: string; nicknames: string | null }[];
  return rows.some((r) => [r.alias, ...readNicknames(r.nicknames)].some((n) => {
    const name = normalize(n);
    return name.length >= 2 && name.length < words.length && words.includes(name);
  }));
}

function readNicknames(raw: string | null): string[] {
  try {
    const v = JSON.parse(raw ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export interface Confirmed { response: string; actions: ActionTaken[]; learned: string | null }

/**
 * The person said yes: switch, then save the words as the devices' nickname, if they're worth
 * keeping and HomeHub would then read them as exactly these devices.
 */
/** spoken: said by a speaker, where "Next time I'll know …" is left unsaid (still learned): it kept the speaker talking. */
export async function confirm(p: Proposal, spoken = false): Promise<Confirmed> {
  if (p.meal) {
    const { logMeal } = await import('../body/wellbeing');
    const saved = logMeal(p.meal.personId, p.meal.day, p.meal.questionId, p.meal.foods, p.meal.veg);
    return { response: saved ? say('wellbeing.meal.saved', p.lang, { meal: p.meal.name }) : say('wellbeing.meal.no_goal', p.lang), actions: [], learned: null };
  }
  if (p.scene) {
    const { runConfirmedScene } = await import('./commands');
    const ran = await runConfirmedScene(p.scene.id);
    if (!ran) return { response: { en: `${p.scene.name} isn't there any more.`, yue: `搵唔到${p.scene.name}。`, zh: `找不到${p.scene.name}。`, vi: `Không tìm thấy ${p.scene.name}.` }[p.lang], actions: [], learned: null };
    resolveMiss(p.text);
    // HomeHub's reply is in English; in another language, what was done, briefly.
    const response = p.lang === 'en' ? ran.response
      : { yue: `已經行咗${p.scene.name}。`, zh: `已经运行${p.scene.name}。`, vi: `Đã chạy ${p.scene.name}.` }[p.lang];
    return { response, actions: ran.actions, learned: null };
  }
  if (p.temperature) {
    const { setThermostats } = await import('./thermostat-command');
    const { writtenDegrees } = await import('./spoken');
    const set = await setThermostats(p.deviceIds, { kind: 'set', ...p.temperature }, p.lang, 'chat');
    if (set.ok) resolveMiss(p.text);
    return { response: writtenDegrees(set.response, p.lang), actions: set.actions, learned: null };
  }
  const rows = getDb().prepare(`SELECT * FROM devices WHERE id IN (${p.deviceIds.map(() => '?').join(',')})`)
    .all(...p.deviceIds) as Row[];
  const name = p.aliases.join(', ');
  const switched = await runGroupCommand(rows, { name, state: p.state, ...(p.minutes ? { minutes: p.minutes } : {}) });
  // "Closing Garage Left.": a door takes a while, so not "turned off".
  const done = p.door ? doorReply(switched, false) : switched;
  const ok = done.actions.some((a) => (a.result as { success?: boolean } | undefined)?.success);

  let learned: string | null = null;
  if (ok && p.phrase && rows.length === p.deviceIds.length && !joinsNames(p.phrase)) {
    try {
      if (saveDeviceNickname(p.phrase, p.deviceIds).added) learned = p.phrase;
    } catch (err) {
      if (!(err instanceof TeachError)) throw err;
    }
  }

  // Dealt with: Settings → Teach HomeHub no longer lists it.
  if (ok) resolveMiss(p.text);

  const said = p.lang === 'en'
    ? done
    : inLanguage(done, { lang: p.lang, state: p.state, name: listNames(p.names ?? p.aliases, p.lang), verb: p.door ? 'đóng' : undefined,
      // 開咗廚房燈，三十分鐘後熄: the timer said, as the rules say it.
      ...(p.state && p.minutes ? { minutes: p.minutes } : {}) });
  const response = learned && !spoken ? `${said.response} ${say('confirm.remembered', p.lang, { phrase: learned })}` : said.response;
  return { response, actions: done.actions, learned };
}

export const declined = (p: Proposal) => say('confirm.nothing_done', p.lang);

/** Whether two proposals mean the same thing: for tests and the command test set. */
export const sameProposal = (p: Proposal, aliases: string[], state: boolean) =>
  p.state === state && [...p.aliases].map(normalize).sort().join('|') === [...aliases].map(normalize).sort().join('|');

// ── The question waiting for an answer, per person ─────────────

/** How long a question waits: a yes much later is more likely meant for something else. */
export const PENDING_MS = 2 * 60_000;
const waiting = new Map<string, { proposal: Proposal; until: number }>();

export function setPending(who: string, proposal: Proposal, now = Date.now()): void {
  waiting.set(who, { proposal, until: now + PENDING_MS });
  // In the app's Chat, Yes and No buttons under the question (offers.ts); nothing for voice or Siri.
  offerAnswer(proposal.lang);
}

/** Whether `who` has a question waiting for a yes or no, without taking it. */
export function isPending(who: string, now = Date.now()): boolean {
  const w = waiting.get(who);
  return !!w && w.until > now;
}

/** The question `who` was last asked, if it's still waiting. Taken: a second answer finds nothing. */
export function takePending(who: string, now = Date.now()): Proposal | null {
  const w = waiting.get(who);
  waiting.delete(who);
  return w && w.until > now ? w.proposal : null;
}
