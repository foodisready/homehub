/**
 * Questions about the robot vacuum, by voice and in Chat, in English, Cantonese, Mandarin and Vietnamese:
 *
 *   rooms:  "what rooms does the vacuum know?", 吸塵機識邊啲房？, 扫地机认识哪些房间？,
 *           "Robot hút bụi biết những phòng nào?": the rooms it has learnt and been given names
 *           (roomba/rooms.ts), so "vacuum the kitchen" can be said with the right names.
 *   status: "what's the vacuum doing?", "is the vacuum done?", "vacuum battery?", 掃地機做緊咩？,
 *           扫地机在哪里？, "Robot hút bụi đang làm gì?": what the dashboard's row says (cleaning which
 *           rooms, going home, charging, stuck), its battery and a full bin.
 *
 * Only read: nothing is started or sent home. Commands ("vacuum the kitchen", "send the vacuum home")
 * aren't questions and are left to vacuum-rooms.ts and the power commands.
 */
import { say } from '../messages/say';
import { chineseLang } from '../language/lang';
import { getDb } from '../db';
import type { Lang } from './confirm';
import type { ActionTaken } from './nlp.service';
import { fold, hasChinese } from './native-commands';
import { questionLang } from './native-questions';
import { placeNames } from './nickname-suggest';
import { roomsOf } from '../roomba/rooms';
import { vacuumViewOf, type VacuumView } from '../roomba/service';

export type VacuumAsked = 'rooms' | 'status';

// ── Which question, in which language ───────────────────────────

const EN_VACUUM = /\b(?:vacuum|roomba|robot)\b/;
// Asked, not told: "what rooms…", "is the vacuum…", "the vacuum's battery?".
const EN_ASKS = /^(?:(?:hey|ok|okay|so|and)\s+)?(?:what|whats|what's|which|where|wheres|where's|is|isn't|are|has|have|hasn't|how|hows|how's|does|do|did|can|could|list|show|tell|name)\b/;
const EN_ROOMS = /\brooms?\b|\bareas?\b/;
// What it's doing now, rather than what it knows: "which rooms is it cleaning?".
const EN_NOW = /\b(?:is|are)\s+(?:it|the\s+(?:vacuum|roomba|robot)(?:\s+vacuum)?|my\s+(?:vacuum|roomba|robot))\s+(?:cleaning|doing|vacuuming|on)\b|\b(?:now|right now|currently|this job|at the moment)\b/;
const EN_STATUS = /\b(?:doing|status|where|done|finished|finish|charging|charged|docked|stuck|busy|working|running|cleaning|vacuuming|battery|bin|full|home|back|up to|progress|how'?s|how is|going)\b/;
// "The vacuum's battery?", "vacuum status": a question without a question word.
const EN_SHORT = /^(?:the\s+|my\s+)?(?:vacuum|roomba|robot(?:\s+vacuum)?)(?:'?s)?\s+(?:status|battery|bin)\s*\?*$/;

const ZH_VACUUM = /掃地機|扫地机|吸塵機|吸尘机|吸塵器|吸尘器|機械人|机器人|roomba|robot/i;
const ZH_ROOMS = /房|區域|区域/;
const ZH_ROOMS_ASK = /邊|哪|咩|什麼|什么|甚麼|幾多|幾間|几间|多少|識|認識|认识|知道|學|学|記得|记得|有冇|有沒有|有没有/;
const ZH_NOW = /而家|宜家|依家|現在|现在|正在|緊|着|在掃|在扫|在打扫/;
const ZH_STATUS = /做緊|做咩|做乜|做什么|做甚麼|在做|喺邊|在哪|哪里|哪裡|邊度|去咗邊|掃完|扫完|搞掂|好未|完未|完成|充緊電|充電|充电|幾多電|多少电|電量|电量|電池|电池|塵盒|尘盒|集塵|集尘|滿|满|狀態|状态|點樣|怎么样|怎樣|怎样|掃緊|扫着|在掃|在扫|卡住|返咗|返到|回去了|回来了|回家了/;
const ZH_ASK = /[？?]|嗎|吗|咩|乜|未|邊|哪|幾|几|多少|點|怎|[呀啊呢]$/;

const VI_VACUUM = /\b(?:robot|may hut bui|roomba)\b/;
const VI_ROOMS = /\bphong\b/;
const VI_ROOMS_ASK = /\b(?:nao|gi|biet|nhung|bao nhieu|liet ke|danh sach)\b/;
const VI_NOW = /\bdang\b/;
const VI_STATUS = /\b(?:lam gi|o dau|xong|pin|trang thai|thung|day|dang hut|ket|ve chua|sac|the nao|sao roi)\b/;
const VI_ASK = /\b(?:chua|khong|gi|dau|nao|bao nhieu|sao|the nao)\b|\?/;

/** The question about the robot vacuum and its language, or null when the message isn't one. */
export function readVacuumQuestion(text: string, heardAs?: string | null): { lang: Lang; asked: VacuumAsked } | null {
  const t = text.trim();
  if (!t || t.length > 100) return null;

  if (hasChinese(t)) {
    if (!ZH_VACUUM.test(t)) return null;
    const lang: Lang = chineseLang(t, heardAs);
    if (ZH_ROOMS.test(t) && ZH_ROOMS_ASK.test(t) && !ZH_NOW.test(t)) return { lang, asked: 'rooms' };
    if (ZH_STATUS.test(t) && ZH_ASK.test(t)) return { lang, asked: 'status' };
    if (ZH_ROOMS.test(t) && ZH_NOW.test(t) && ZH_ASK.test(t)) return { lang, asked: 'status' };
    return null;
  }

  const v = fold(t).toLowerCase().replace(/[.!?,;:]+/g, (p) => (p.includes('?') ? ' ? ' : ' ')).replace(/\s+/g, ' ').trim();
  if (questionLang(t) === 'vi' || /\b(?:may hut bui|robot hut bui)\b/.test(v)) {
    if (!VI_VACUUM.test(v)) return null;
    if (VI_ROOMS.test(v) && VI_ROOMS_ASK.test(v) && !VI_NOW.test(v)) return { lang: 'vi', asked: 'rooms' };
    if ((VI_STATUS.test(v) || (VI_NOW.test(v) && VI_ROOMS.test(v))) && VI_ASK.test(v)) return { lang: 'vi', asked: 'status' };
    return null;
  }

  const e = t.toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ');
  if (!EN_VACUUM.test(e)) return null;
  if (EN_SHORT.test(e)) return { lang: 'en', asked: 'status' };
  if (!EN_ASKS.test(e)) return null;
  if (EN_ROOMS.test(e) && !EN_NOW.test(e)) return /\bhow (?:do|can|to|should)\b/.test(e) ? null : { lang: 'en', asked: 'rooms' };
  if (/\bhow (?:do|can|to|should|does)\b/.test(e)) return null;   // "how do I…?": the guide's (help.ts)
  return EN_STATUS.test(e) || EN_ROOMS.test(e) ? { lang: 'en', asked: 'status' } : null;
}

// ── The answer ──────────────────────────────────────────────────

interface Robot { id: number; alias: string; driver_config: string | null }


/** A room's name in the answer's language: its English name when HomeHub doesn't know the words. */
function nameIn(name: string, lang: Lang): string | null {
  if (lang === 'en') return name;
  const p = placeNames(name);
  return (lang === 'vi' ? p.vi[p.vi.length - 1] : lang === 'zh' ? p.zh : p.yue) ?? null;
}

function join(names: string[], lang: Lang): string {
  if (names.length < 2) return names.join('');
  if (lang === 'yue' || lang === 'zh') return `${names.slice(0, -1).join('、')}${lang === 'yue' ? '同' : '和'}${names[names.length - 1]}`;
  return `${names.slice(0, -1).join(', ')} ${lang === 'vi' ? 'và' : 'and'} ${names[names.length - 1]}`;
}

/**
 * Names in the answer's language. `aloud`, for a voice in Cantonese, Mandarin or Vietnamese: a name
 * with no words in that language is left out and counted, since that voice can't say English.
 */
function sayNames(names: string[], lang: Lang, aloud: boolean): string {
  const shown = names.map((n) => nameIn(n, lang) ?? (aloud ? null : n));
  const said = shown.filter((n): n is string => !!n);
  const left = shown.length - said.length;
  if (!left) return join(said, lang);
  const more = say('vacuum.rooms.more', lang, { n: left });
  return join([...said, more], lang);
}

/** "Vacuum knows 11 rooms: …", for each robot. */
export function roomsAnswer(robot: { alias: string; named: string[]; waiting: number }, lang: Lang, aloud = false): string {
  const { alias, named, waiting } = robot;
  const n = named.length;
  if (!n) return say('vacuum.rooms.none', lang, { robot: alias });
  const list = sayNames(named, lang, aloud);
  const head = say(n === 1 ? 'vacuum.rooms.known_one' : 'vacuum.rooms.known', lang, { robot: alias, n, list });
  const pending = waiting ? say(waiting === 1 ? 'vacuum.rooms.waiting_one' : 'vacuum.rooms.waiting', lang, { n: waiting }) : '';
  const example = lang === 'en' ? named[0].toLowerCase() : nameIn(named[0], lang) ?? named[0];
  const tip = aloud ? '' : say('vacuum.rooms.tip', lang, { room: example });
  return head + pending + tip;
}

/** What the robot is doing, in a sentence, as its row on the dashboard says it. */
export function statusAnswer(robot: { alias: string; view: VacuumView | null }, lang: Lang, aloud = false): string {
  const { alias, view: v } = robot;
  const who = say('vacuum.name', lang, { robot: alias });
  if (!v) return say('vacuum.not_connected', lang, { robot: alias });
  const rooms = v.jobOpen && v.job ? (v.job.whole ? say('vacuum.whole_house', lang)
    : v.job.rooms.length ? sayNames(v.job.rooms.map((r) => r ?? '?').filter((r) => r !== '?'), lang, aloud) : '') : '';
  // "the Kitchen" in English, for rooms; the whole house as it is.
  const job = rooms && lang === 'en' && v.job && !v.job.whole ? `the ${rooms}` : rooms;
  const charging = v.battery !== null && v.battery < 100;
  const doing: string = (() => {
    switch (v.activity) {
      case 'cleaning': return job ? say('vacuum.state.cleaning_job', lang, { who, job }) : say('vacuum.state.cleaning', lang, { who });
      case 'paused': return say(v.onDock ? 'vacuum.state.paused_home' : 'vacuum.state.paused', lang, { who, job });
      case 'stuck': return say('vacuum.state.stuck', lang, { who, why: v.error ?? 'it needs help' });
      case 'recharging': return say('vacuum.state.recharging', lang, { who, job });
      case 'returning': return say('vacuum.state.returning', lang, { who });
      case 'emptying': return say(v.onDock ? 'vacuum.state.emptying_home' : 'vacuum.state.emptying_away', lang, { who });
      case 'docked': return say(charging ? 'vacuum.state.charging' : 'vacuum.state.docked', lang, { who });
      case 'idle': return say('vacuum.state.idle', lang, { who });
    }
  })();
  const parts = [doing];
  if (v.battery !== null) parts.push(say('vacuum.battery', lang, { n: v.battery }));
  if (v.binFull) parts.push(say('vacuum.bin_full', lang));
  else if (v.stoppedAfterEmptying) parts.push(say('vacuum.stopped_after_emptying', lang));
  if (v.error && v.activity !== 'stuck' && v.error !== 'Bin full' && lang === 'en') parts.push(say('vacuum.reports', lang, { error: v.error }));
  return parts.join(lang === 'en' || lang === 'vi' ? ' ' : '');
}

const robots = () => getDb().prepare("SELECT id, alias, driver_config FROM devices WHERE driver_type = 'roomba' ORDER BY id").all() as Robot[];

/** The question, answered; null when the message isn't one, or there's no robot vacuum. `who` as in Chat ("user:3", "voice"). */
export async function runVacuumQuestion(text: string, who: string, heardAs?: string | null): Promise<{ response: string; actions: ActionTaken[]; lang: Lang } | null> {
  const read = readVacuumQuestion(text, heardAs);
  if (!read) return null;
  const list = robots();
  if (!list.length) return null;
  const { lang, asked } = read;
  const aloud = who === 'voice';
  if (asked === 'rooms') {
    const each = list.map((r) => {
      const rooms = roomsOf(r.id);
      const named = rooms.filter((x) => x.name).map((x) => x.name!);
      return { alias: r.alias, named, waiting: rooms.length - named.length };
    });
    return {
      response: each.map((r) => roomsAnswer(r, lang, aloud)).join(lang === 'en' || lang === 'vi' ? '\n' : ''),
      actions: [{ tool: 'vacuum_rooms', args: {}, result: { robots: each } }],
      lang,
    };
  }
  const each = list.map((r) => ({ alias: r.alias, view: vacuumViewOf(r.id, r.driver_config) }));
  return {
    response: each.map((r) => statusAnswer(r, lang, aloud)).join(lang === 'en' || lang === 'vi' ? '\n' : ''),
    actions: [{ tool: 'vacuum_status', args: {}, result: { robots: each.map((r) => ({ alias: r.alias, activity: r.view?.activity ?? null, battery: r.view?.battery ?? null, binFull: r.view?.binFull ?? null, job: r.view?.job ?? null })) } }],
    lang,
  };
}
