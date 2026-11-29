/**
 * Suggestions while typing in Chat: "turn on kit…" → Kitchen lights, Kitchen ceiling lights. Matched here,
 * on the phone, against the names from GET /api/nlp/names, so nothing is sent while typing.
 *
 * A name fills in the box (so "for 30 minutes" can still be added); a whole command, such as "Turn off
 * Office light" or a length of time after a name, is sent when tapped. Only what Chat may do is offered:
 * a protected device not at all, a garage door only to close.
 *
 * No Angular here, so it can be tested on its own.
 */

export interface ChatName {
  name: string;
  nicknames: string[];
  room: string | null;
  on: boolean | null;
  mayOn: boolean;
  mayOff: boolean;
  kind: 'light' | 'door' | 'other';
}

export interface ChatNames { devices: ChatName[]; scenes: { name: string; nicknames: string[] }[]; rooms: string[] }

export interface Chip {
  label: string;
  /** What the box says after tapping it. */
  text: string;
  /** Sent straight away: it's a whole command. */
  send: boolean;
}

type Lang = 'en' | 'zh' | 'vi';
type Action = 'on' | 'off' | 'run';

interface Verb { lang: Lang; action: Action; typed: string; door?: boolean }

const MAX = 4;
const CJK = /[㐀-鿿]/;
const VI_LETTERS = /[ăâđêôơưàáạảãầấậẩẫằắặẳẵèẹẻẽềếệểễìíịỉĩòóọỏõồốộổỗờớợởỡùúụủũừứựửữỳýỵỷỹ]/i;
const SIMPLIFIED = /[开关灯厅门厨书边头楼区细写办闭灭闩个后车库阳卧风电视机热气饭园帘间儿钟]/;

/** Lowercase, without accents or apostrophes, single spaces: "Brenden’s  Room" → "brendens room". */
export function plain(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase().replace(/['’`]/g, '').replace(/\s+/g, ' ').trim();
}

const VERBS: { re: RegExp; lang: Lang; action: Action; door?: boolean; fix?: string }[] = [
  { re: /^(?:please\s+)?(?:turn|switch)\s+on\s+(?:the\s+)?/i, lang: 'en', action: 'on' },
  { re: /^(?:please\s+)?(?:turn|switch)\s+off\s+(?:the\s+)?/i, lang: 'en', action: 'off' },
  // Slips ("turn of", "trun on"): the chip says it right.
  { re: /^(?:please\s+)?(?:turn|trun|tun|tirn|swich|switch)\s+(?:of|offf)\s+(?:the\s+)?/i, lang: 'en', action: 'off', fix: 'turn off ' },
  { re: /^(?:please\s+)?(?:trun|tun|tirn|swich)\s+on\s+(?:the\s+)?/i, lang: 'en', action: 'on', fix: 'turn on ' },
  { re: /^(?:please\s+)?open\s+(?:the\s+)?/i, lang: 'en', action: 'on', door: true },
  { re: /^(?:please\s+)?(?:close|shut)\s+(?:the\s+)?/i, lang: 'en', action: 'off', door: true },
  { re: /^(?:please\s+)?(?:run|start|activate)\s+(?:the\s+)?(?:scene\s+)?/i, lang: 'en', action: 'run' },
  { re: /^(?:唔該|唔该|請|请|幫我|帮我)?\s*(?:打開|打开|開|开|着)\s*/, lang: 'zh', action: 'on' },
  { re: /^(?:唔該|唔该|請|请|幫我|帮我)?\s*(?:關掉|关掉|關閉|关闭|熄|關|关|閂|闩)\s*/, lang: 'zh', action: 'off' },
  { re: /^(?:làm ơn\s+)?(?:bật|mở)\s+/i, lang: 'vi', action: 'on' },
  { re: /^(?:làm ơn\s+)?(?:tắt|đóng)\s+/i, lang: 'vi', action: 'off' },
];

function verbOf(text: string): { verb: Verb; rest: string } | null {
  for (const v of VERBS) {
    const m = v.re.exec(text);
    if (m) {
      const typed = v.fix ? (/^[A-Z]/.test(m[0]) ? v.fix[0].toUpperCase() + v.fix.slice(1) : v.fix) : m[0];
      return { verb: { lang: v.lang, action: v.action, typed, ...(v.door ? { door: true } : {}) }, rest: text.slice(m[0].length) };
    }
  }
  return null;
}

/** The two strings differ by at most this many letters (insert, delete or change). */
function within(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, row[j]);
    }
    if (best > max) return false;
    prev = row;
  }
  return prev[b.length] <= max;
}

/** How well what's typed matches a name: 0 for not at all. Allows a slip or two ("ffice" → Office). */
export function score(label: string, typed: string): number {
  const l = plain(label), q = plain(typed);
  if (!q) return 1;
  if (CJK.test(q)) return l.startsWith(q) ? 100 : l.includes(q) ? 60 : 0;
  if (l.startsWith(q)) return 100;
  const words = l.split(' ');
  const qw = q.split(' ');
  if (qw.every((w) => words.some((x) => x.startsWith(w)))) return 80;
  if (l.includes(q)) return 60;
  if (q.length >= 3) {
    const slips = q.length >= 7 ? 2 : 1;
    // The beginning of the name, as long as what's typed; or each word typed against a word of the name.
    if (within(l.slice(0, q.length), q, slips)) return 40;
    if (qw.every((w) => w.length < 4 ? words.some((x) => x.startsWith(w)) : words.some((x) => within(x.slice(0, w.length), w, w.length >= 6 ? 2 : 1)))) return 35;
  }
  return 0;
}

/** The names a device goes by in this language: Chinese ones for Chinese, the rest otherwise. */
function labels(names: string[], lang: Lang): string[] {
  const fit = names.filter((n) => (lang === 'zh' ? CJK.test(n) : !CJK.test(n)));
  return fit.length ? fit : lang === 'zh' ? [] : names.slice(0, 1);
}

/** The best way a device's names match, its own name first when it matches at all. */
function bestLabel(name: string, nicknames: string[], typed: string, lang: Lang): { label: string; score: number } | null {
  const all = labels([name, ...nicknames], lang);
  let best: { label: string; score: number } | null = null;
  for (const l of all) {
    const raw = score(l, typed);
    if (!raw) continue;
    const s = raw + (l === name ? 5 : 0);
    if (!best || s > best.score) best = { label: l, score: s };
  }
  return best;
}

const join = (verb: Verb, label: string) => `${verb.typed}${verb.lang === 'zh' || verb.typed.endsWith(' ') ? '' : ' '}${label}`;

/** "for 30 minutes" after a name, in the language the command was typed in. */
function lengths(verb: Verb, text: string): string[] {
  if (verb.lang === 'zh') return SIMPLIFIED.test(text) ? ['30分钟', '1小时'] : ['30分鐘', '1個鐘'];
  if (verb.lang === 'vi') return [' 30 phút', ' 1 tiếng'];
  return [' for 30 minutes', ' for 1 hour'];
}

const EN_VERB: Record<Action, (door: boolean) => string> = {
  on: (door) => (door ? 'Open' : 'Turn on'),
  off: (door) => (door ? 'Close' : 'Turn off'),
  run: () => 'Run',
};

/**
 * The chips for what's typed so far. recent: commands this person used lately, newest first, offered
 * when the box is empty.
 */
export function suggest(text: string, names: ChatNames | null, recent: string[] = []): Chip[] {
  const raw = text.replace(/^\s+/, '');
  if (!raw) return recent.slice(0, 3).map((r) => ({ label: r, text: r, send: true }));
  if (!names) return [];
  const found = verbOf(raw);
  return found ? afterVerb(found.verb, found.rest, raw, names) : noVerb(raw, names);
}

function afterVerb(verb: Verb, rest: string, raw: string, names: ChatNames): Chip[] {
  const typed = rest.trim();
  if (verb.action === 'run') {
    return names.scenes
      .map((s) => ({ s, m: bestLabel(s.name, s.nicknames, typed, 'en') }))
      .filter((x) => x.m).sort((a, b) => b.m!.score - a.m!.score).slice(0, MAX)
      .map((x) => ({ label: x.m!.label, text: join(verb, x.m!.label), send: true }));
  }
  const on = verb.action === 'on';
  // A whole name typed: offer how long, as a whole command.
  const exact = names.devices.find((d) => [d.name, ...d.nicknames].some((n) => plain(n) === plain(typed)));
  const roomLights = verb.lang === 'en' && names.rooms.some((r) => plain(`${r} lights`) === plain(typed));
  if ((exact && exact.mayOn && exact.kind !== 'door' || roomLights) && on) {
    return lengths(verb, raw).map((l) => ({ label: l.trim(), text: `${raw.replace(/\s+$/, '')}${l}`, send: true }));
  }
  if (exact || roomLights) return [];
  const devices = names.devices
    // "Open" and "close" are for doors; nothing is offered that Chat wouldn't do.
    .filter((d) => (on ? d.mayOn : d.mayOff) && (!verb.door || d.kind === 'door'))
    .map((d) => ({ d, m: bestLabel(d.name, d.nicknames, typed, verb.lang) }))
    .filter((x) => x.m && (typed || stateRank(x.d, on) === 0))
    // Best match, lights before cameras and thermostats, what can be changed (off ones for "turn on"), then by name.
    .sort((a, b) => b.m!.score - a.m!.score || kindRank(a.d) - kindRank(b.d) || stateRank(a.d, on) - stateRank(b.d, on) || a.d.name.localeCompare(b.d.name));
  // "<room> lights" switches a room's lights, in English: offered with the devices.
  const rooms = verb.lang === 'en' && !verb.door
    ? names.rooms.filter((r) => names.devices.some((d) => d.room === r && d.kind === 'light'))
      .map((r) => ({ label: `${r} lights`, score: score(`${r} lights`, typed) })).filter((r) => typed && r.score >= 35)
    : [];
  const ranked = [...rooms.map((r) => ({ label: r.label, score: r.score + 6 })), ...devices.map((x) => ({ label: x.m!.label, score: x.m!.score - 3 * kindRank(x.d) }))]
    .sort((a, b) => b.score - a.score);
  const chips: Chip[] = [];
  for (const r of ranked) {
    if (chips.length >= MAX) break;
    // Two devices with the same nickname are switched together: one chip.
    if (chips.some((c) => plain(c.label) === plain(r.label))) continue;
    chips.push({ label: r.label, text: join(verb, r.label), send: false });
  }
  return chips;
}

/** Lights first, then other things, a garage door last (it's said "open" and "close"). */
const kindRank = (d: ChatName) => (d.kind === 'light' ? 0 : d.kind === 'other' ? 1 : 2);

/** Off for "turn on" first, on for "turn off", unknown last. */
const stateRank = (d: ChatName, on: boolean) => (d.on === null ? 1 : d.on === on ? 2 : 0);

/** No verb yet ("kitch"): whole commands for what matches, the likely change first. */
function noVerb(raw: string, names: ChatNames): Chip[] {
  const typed = raw.trim();
  if (plain(typed).length < 2) return [];
  const lang: Lang = CJK.test(typed) ? 'zh' : VI_LETTERS.test(typed) ? 'vi' : 'en';
  // Words that start a command but aren't one yet ("turn", "switch o") aren't names.
  if (lang === 'en' && /^(t|tu|tur|turn|turn o|s|sw|swi|swit|switc|switch|switch o|r|ru|run|o|op|ope|open|c|cl|clo|clos|close|p|pl|ple|plea|pleas|please)$/i.test(typed)) return [];
  const chips: Chip[] = [];
  const say = (action: 'on' | 'off', door: boolean, label: string): string =>
    lang === 'zh' ? `${action === 'on' ? (SIMPLIFIED.test(typed) ? '开' : '開') : '熄'}${label}`
      : lang === 'vi' ? `${action === 'on' ? (door ? 'mở' : 'bật') : door ? 'đóng' : 'tắt'} ${label}`
        : `${EN_VERB[action](door)} ${label}`;
  const matched = names.devices
    .map((d) => ({ d, m: bestLabel(d.name, d.nicknames, typed, lang) }))
    .filter((x) => x.m && x.m.score >= 35)
    .sort((a, b) => b.m!.score - a.m!.score || kindRank(a.d) - kindRank(b.d) || a.d.name.localeCompare(b.d.name));
  for (const { d, m } of matched) {
    // The likely change: off if it's on, on if it's off; both when it isn't known.
    const actions: ('on' | 'off')[] = d.on === true ? ['off'] : d.on === false ? ['on'] : ['on', 'off'];
    for (const a of actions) {
      if (chips.length >= MAX) break;
      if (a === 'on' ? !d.mayOn : !d.mayOff) continue;
      const t = say(a, d.kind === 'door', m!.label);
      if (chips.some((c) => c.text === t)) continue;
      chips.push({ label: t, text: t, send: true });
    }
    if (chips.length >= MAX) break;
  }
  if (lang === 'en' && chips.length < MAX) {
    for (const s of names.scenes) {
      if (chips.length >= MAX) break;
      if (score(s.name, typed) >= 60) chips.push({ label: `Run ${s.name}`, text: `Run ${s.name}`, send: true });
    }
  }
  return chips;
}
