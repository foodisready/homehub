/**
 * "Is everything closed?", "is anything open?", 啲門窗閂晒未？, 门窗都关了吗？, "Cửa đã đóng hết chưa?":
 * the garage doors and the alarm's doors and windows (home/openings.ts), in the language asked. Answered
 * with the rest of the device questions (state-question.ts), which offers to close a garage door found open.
 */
import { joinAnd, say } from '../messages/say';
import { chineseLang } from '../language/lang';
import type { Lang } from './confirm';
import { cleanUp } from './commands';
import { fold, hasChinese } from './native-commands';
import type { Opening, OpeningsView } from '../home/openings';

// ── Which question ──────────────────────────────────────────────

const EN = [
  // "Is everything closed?", "are all the doors and windows shut?", "is the house closed up?"
  /^(?:is|are)\s+(?:everything|it\s+all|all\s+(?:of\s+)?(?:the\s+)?(?:doors?|windows?|doors?\s+and\s+windows?)|the\s+(?:house|home|doors?\s+and\s+windows?))\s+(?:closed|shut|locked\s+up|closed\s+up|shut\s+up|secure|secured)(?:\s+up)?(?:\s+now|\s+right\s+now|\s+for\s+the\s+night)?$/,
  // "Is anything open?", "is anything left open?", "are any doors or windows open?", "is there anything open?"
  /^(?:is|are)\s+(?:there\s+)?(?:anything|any\s+(?:doors?|windows?|doors?\s+or\s+windows?))\s+(?:still\s+|left\s+)?open(?:\s+now|\s+right\s+now)?$/,
  // "Did I leave anything open?", "did we leave any doors open?"
  /^(?:did|have)\s+(?:i|we|you|someone|anyone)\s+(?:leave|left)\s+(?:anything|any\s+(?:doors?|windows?))\s+open$/,
  // "What's open?", "what's left open?", "what doors are open?"
  /^what(?:'s|\s+is|\s+doors?\s+(?:are|is)|\s+(?:doors?\s+(?:and|or)\s+)?windows?\s+(?:are|is))\s+(?:still\s+|left\s+)?open(?:\s+now|\s+right\s+now)?$/,
];

// Doors, windows, the garage, "everything" (全部), or closing (閂), which only doors do.
const ZH_ALL = /^(?:啲|所有|全部|成間屋嘅?|屋企嘅?|家里的?|家裡的?)?(?:門窗|门窗|門同窗|门和窗|門口|大門|大门|門|门|窗|嘢|东西|東西)?(?:全部|都|晒|曬)?(?:閂|关|關|锁|鎖)(?:晒|曬|好|咗|了|上|掉)?(?:晒|曬|好)?(?:未|嗎|吗|冇|没有|沒有|未呀|了吗|了沒|了没|好了吗)$/;
const ZH_ANY = /^(?:有冇|有没有|有沒有)(?:嘢|乜嘢|門窗|门窗|門|门|窗|啲門窗|东西|東西)(?:開咗|開住|開著|開着|开着|未閂|未關|未关|冇閂|没关|沒關)/;
// A door, a window or the garage must be named: 有冇嘢開咗 and 全部閂晒未 ask about lights and plugs too (review, 2026-12-02).
const ZH_DOOR_WORDS = /門|门|窗|車房|车房|車庫|车库/;

const VI = [
  /^(?:(?:tat ca|het|nha da)\s+)?(?:cac\s+)?(?:cua|cua so|cua ra vao|cua nha|cua va cua so)(?:\s+(?:va|voi)\s+cua so)?\s+(?:da\s+)?dong\s+(?:het|tat ca|lai het)(?:\s+(?:roi|chua|roi chua))?$/,
  /^(?:co\s+)?(?:cua|cua so|cai gi|gi)\s+nao\s+(?:dang\s+|con\s+)?mo\s+khong$/,
  /^nha\s+da\s+dong\s+cua\s+het\s+chua$/,
];

/** The language "is everything closed?" was asked in, or null when it isn't that. */
export function readOpeningsQuestion(text: string, heard: Lang | null = null): Lang | null {
  const raw = text.trim();
  if (!raw || raw.length > 60) return null;
  if (hasChinese(raw)) {
    const t = raw.replace(/[\s.!?,;:。！？，、～~]+/g, '').replace(/[呀啊啦喇呢吖喎嘛先]+$/, '');
    if (!(ZH_ALL.test(t) || ZH_ANY.test(t)) || !ZH_DOOR_WORDS.test(t)) return null;
    // 啲燈閂晒未 is the lights (status.ts's), not the doors.
    if (/燈|灯|電|电|冷氣|冷气|暖氣|暖气|風扇|风扇/.test(t)) return null;
    return chineseLang(t, heard);
  }
  const v = fold(raw).toLowerCase().replace(/[.!?,]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (VI.some((re) => re.test(v)) && /[àáảãạăâđèéêìíòóôơùúưỳ]/i.test(raw)) return 'vi';
  const e = cleanUp(raw).replace(/[’]/g, "'");
  return EN.some((re) => re.test(e)) ? 'en' : null;
}

// ── Saying it ───────────────────────────────────────────────────

/** How long, short: "25 min", "2 hr"; 25分鐘; 25 phút. */
function howLong(since: string | null, now: number, lang: Lang): string {
  if (!since) return '';
  const m = Math.max(1, Math.round((now - Date.parse(since)) / 60_000));
  const h = Math.floor(m / 60);
  return h ? say('openings.since.hours', lang, { h, half: m % 60 >= 30 }) : say('openings.since.minutes', lang, { m });
}

/** "both garage doors", 兩道車房門, "2 cửa ga-ra". */
function garages(n: number, lang: Lang): string {
  return say(n === 1 ? 'openings.garages.one' : n === 2 ? 'openings.garages.two' : 'openings.garages.many', lang, { n });
}

/** "all 9 doors and windows", 9個門窗; or just doors, or windows. */
function others(items: Opening[], lang: Lang): string {
  const n = items.length;
  const doors = items.every((i) => i.kind === 'door'), windows = items.every((i) => i.kind === 'window');
  const what = doors ? 'doors' : windows ? 'windows' : 'mixed';
  return say(`openings.${what}.${n === 1 ? 'one' : 'many'}`, lang, { n });
}

/** An open thing, named: "Garage Left (25 min)". Aloud in another language, the alarm's English names are counted instead. */
function named(o: Opening, now: number, lang: Lang, garageName: (o: Opening) => string): string {
  const name = o.kind === 'garage' ? garageName(o) : o.name;
  return say('openings.named', lang, { name, t: howLong(o.openSince, now, lang) });
}

export interface OpeningsSaid { response: string; open: Opening[] }

/**
 * The answer, or null when HomeHub knows of nothing that opens. `aloud`: said by a speaker in Cantonese,
 * Mandarin or Vietnamese, whose voice can't read the alarm's English names: those are counted. `garageName`:
 * a garage door as said in `lang` (its nickname).
 */
export function sayOpenings(v: OpeningsView, lang: Lang, now: number, aloud: boolean, garageName: (o: Opening) => string = (o) => o.name): OpeningsSaid | null {
  if (!v.items.length) return null;
  const open = v.items.filter((i) => i.state === 'open');
  const closed = v.items.filter((i) => i.state === 'closed');
  const unknown = v.items.filter((i) => i.state === 'unknown');
  const unwatched = v.items.filter((i) => i.state === 'unwatched');
  const zh = lang === 'yue' || lang === 'zh';
  const parts: string[] = [];

  if (open.length) {
    const sayNames = !aloud || lang === 'en';
    const list = sayNames ? open.map((o) => named(o, now, lang, garageName))
      : [...open.filter((o) => o.kind === 'garage').map((o) => named(o, now, lang, garageName)),
        ...(() => {
          const doors = open.filter((o) => o.kind === 'door').length, wins = open.filter((o) => o.kind === 'window').length;
          return [doors ? say('openings.count.doors', lang, { n: doors }) : '', wins ? say('openings.count.windows', lang, { n: wins }) : ''].filter(Boolean);
        })()];
    parts.push(say('openings.open', lang, { list }));
    if (closed.length) parts.push(say('openings.rest_closed', lang));
  } else if (closed.length) {
    const g = closed.filter((i) => i.kind === 'garage'), d = closed.filter((i) => i.kind !== 'garage');
    const what = [g.length ? garages(g.length, lang) : '', d.length ? others(d, lang) : ''].filter(Boolean);
    parts.push(say('openings.all_closed', lang, { what }));
  }
  if (unknown.length) {
    const names = aloud && lang !== 'en' ? unknown.filter((o) => o.kind === 'garage').map(garageName) : unknown.map((o) => o.kind === 'garage' ? garageName(o) : o.name);
    const who = names.length ? joinAnd(names, lang) : say('openings.count.any', lang, { n: unknown.length });
    parts.push(say(unknown.length === 1 ? 'openings.unknown_one' : 'openings.unknown', lang, { who }));
  }
  if (unwatched.length) {
    const w = others(unwatched, lang).replace(/^all /, '').replace(/^the /, '1 ');
    parts.push(say(unwatched.length === 1 ? 'openings.unwatched_one' : 'openings.unwatched', lang, { what: w }));
  }
  if (v.alarm && (v.alarm.connection === 'error' || v.alarm.connection === 'expired')) {
    parts.push(say('openings.alarm_stale', lang));
  }
  return { response: parts.join(zh ? '' : ' '), open };
}
