/**
 * "Show me music commands", "what can I say?", "list all commands", 有咩音樂指令？, 有什么指令,
 * "cho tôi xem các lệnh": what can be said, grouped (lights, music, intercom…), in the language asked,
 * with this home's own names so each one works as it stands. Groups for what the home doesn't have are
 * left out. A few of the examples come back as buttons that send them.
 *
 * Every example here is run through Chat in command-list.test.ts, so one HomeHub doesn't understand
 * fails the tests.
 */
import { getDb } from '../db';
import { isProtectedDevice } from '../devices/power';
import { fold, hasChinese } from './native-commands';
import { isCamera, isGarageDoor } from './commands';
import { notALight } from './find-device';
import { userIdOf } from './help';
import { claudeInUse } from './ai-choice';
import { spokenName } from '../family/page';
import { connectedVoiceSpeakers, getVoiceSettings } from '../system/voice-bridge';
import type { Lang } from './confirm';
import { placeNames } from './nickname-suggest';
import { roomsOf } from '../roomba/rooms';

export type GroupId = 'lights' | 'scenes' | 'music' | 'intercom' | 'questions' | 'garage' | 'cameras' | 'vacuum' | 'family';

export interface CommandsAsked { lang: Lang; groups: GroupId[] | 'sample' | 'all' }

type Words = Record<Lang, string>;

// ── Reading the question ────────────────────────────────────────

/** Words that name each group, in any of the four languages (matched on lowercase). */
const GROUP_WORDS: [GroupId, RegExp][] = [
  ['music', /\bmusic\b|\bsongs?\b|\bspotify\b|\bsonos\b|\bplaylists?\b|音樂|音乐|歌|nhạc|bài hát/],
  ['intercom', /\bintercom\b|\bpag(?:e|ing)\b|\bannounce(?:ments?)?\b|對講|对讲|廣播|广播|liên lạc|thông báo|nhắn/],
  ['lights', /\blights?\b|\blamps?\b|\bplugs?\b|\bswitch(?:es)?\b|燈|灯|插蘇|插座|đèn|ổ cắm/],
  ['scenes', /\bscenes?\b|場景|场景|ngữ cảnh/],
  ['questions', /\bquestions?\b|\bstatus\b|問題|问题|câu hỏi/],
  ['garage', /\bgarage\b|車房|车库|gara/],
  ['cameras', /\bcam(?:era)?s?\b|鏡頭|镜头|摄像头|camera/],
  ['vacuum', /\bvacuum\b|\broomba\b|吸塵|扫地|hút bụi/],
  ['family', /\breminders?\b|\bcheck-?ins?\b|提醒|報平安|报平安|nhắc|báo bình an/],
];

const ASK = {
  // "show me music commands", "list all commands", "what commands are there", "what can I say?",
  // "useful commands", "commands for the intercom"
  en: /\bcommands?\b.*(?:\?|$)|\bwhat can i (?:say|tell (?:you|homehub))\b|\bwhat (?:should|could) i say\b|\bthings (?:i can|to) say\b/,
  zh: /指令|命令|可以講(?:啲)?(?:咩|乜)|講(?:啲)?咩好|可以说(?:些)?什么|说什么好/,
  vi: /\b(?:các |những )?(?:câu )?lệnh\b|tôi có thể nói (?:những )?(?:gì|câu gì)|nói gì (?:được|với homehub)/,
};
/** "Command" words that are a command, not a question about them. */
const NOT_ASKING = /\b(?:command (?:center|centre|strip)|run (?:the )?command)\b/;

/** What's asked, if this asks what can be said; null for anything else. */
export function commandsQuestion(text: string): CommandsAsked | null {
  const t = text.trim().toLowerCase();
  if (!t || t.length > 160 || NOT_ASKING.test(t)) return null;
  const chinese = hasChinese(t);
  const vi = !chinese && /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỷỹỵ]/.test(t);
  if (!(chinese ? ASK.zh : vi ? ASK.vi : ASK.en).test(t)) return null;
  const lang: Lang = chinese ? chineseLang(t) : vi ? 'vi' : 'en';
  const groups = GROUP_WORDS.filter(([, re]) => re.test(t)).map(([g]) => g);
  if (groups.length) return { lang, groups };
  return { lang, groups: /\ball\b|\bevery\b|\bfull\b|所有|全部|晒|tất cả|hết/.test(t) ? 'all' : 'sample' };
}

function chineseLang(t: string): Lang {
  return /[嘅啲喺咗咩乜唔冇]|講/.test(t) ? 'yue' : /[么们这说吗个]|什么/.test(t) ? 'zh' : 'yue';
}

// ── This home's names ───────────────────────────────────────────

interface Device { id: number; alias: string; room: string | null; driver_type?: string; driver_config: string | null; nicknames: string | null; is_protected: number }

/** Characters only simplified Chinese writes this way: 灯 for 燈, 门 for 門… */
const SIMPLIFIED = /[灯门关开这们么个说过车厅厨间头书楼画顶边库卧]/;

const NOT_SWITCHED = new Set(['sonos', 'lgtv', 'roomba', 'honeywell', 'wyze', 'meross']);
const ipNamed = (alias: string) => /^\d{1,3}(?:\.\d{1,3}){3}$/.test(alias.trim());
const nicks = (d: Device): string[] => { try { const a = JSON.parse(d.nicknames ?? '[]'); return Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string') : []; } catch { return []; } };

export interface Home {
  light: Device | null;
  /** A name for the light in each language: a nickname written in it when there's one. */
  lightName: Record<Lang, string>;
  scene: string | null;
  speakerRoom: string | null;
  person: string | null;
  garage: Device | null;
  garageName: Record<Lang, string>;
  camera: Device | null;
  vacuum: string | null;
  /** A room the robot vacuum knows, in each language: its English name where HomeHub has no words for it. */
  vacuumRoom: Record<Lang, string> | null;
  thermostats: boolean;
  intercom: boolean;
}

/** A named room of the robot, one HomeHub has words for in the other languages if it can. */
function vacuumRoomOf(id: number | undefined): Record<Lang, string> | null {
  if (id === undefined) return null;
  let names: string[] = [];
  try { names = roomsOf(id).filter((r) => r.name).map((r) => r.name!); } catch { /* none */ }
  const known = names.find((n) => { const p = placeNames(n); return p.yue && p.zh && p.vi.length; }) ?? names[0];
  if (!known) return null;
  const p = placeNames(known);
  return { en: known.toLowerCase(), yue: p.yue ?? known, zh: p.zh ?? known, vi: p.vi[p.vi.length - 1] ?? known };
}

function home(who: string): Home {
  const db = getDb();
  const devices = (db.prepare('SELECT id, alias, room, driver_type, driver_config, nicknames, is_protected FROM devices ORDER BY id').all() as (Omit<Device, 'driver_type'> & { driver_type: string | null })[])
    .map((d) => ({ ...d, driver_type: d.driver_type ?? undefined }));
  const lights = devices.filter((d) => !NOT_SWITCHED.has(d.driver_type ?? '') && !isCamera(d) && !isGarageDoor(d) && !isProtectedDevice(d)
    && !notALight({ alias: d.alias, driver_type: d.driver_type, driver_config: d.driver_config }) && !ipNamed(d.alias) && !/thermostat|valve/i.test(d.alias));
  // A light with names in Chinese and Vietnamese too, then one with a room, then a short name.
  const named = (d: Device) => Number(nicks(d).some((n) => hasChinese(n))) + Number(nicks(d).some((n) => /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỷỹỵ]/i.test(n)));
  const light = [...lights].sort((a, b) => named(b) - named(a) || Number(!a.room) - Number(!b.room) || a.alias.length - b.alias.length)[0] ?? null;
  const own = (lang: Lang, d: Device | null = light): string => {
    if (!d) return '';
    const n = nicks(d);
    const chinese = n.filter((x) => hasChinese(x));
    const simplified = (x: string) => SIMPLIFIED.test(x);
    const pick = lang === 'vi' ? n.find((x) => /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỷỹỵ]/i.test(x))
      : lang === 'yue' ? chinese.find((x) => !simplified(x)) ?? chinese[0]
      : lang === 'zh' ? chinese.find(simplified) ?? chinese[0] : undefined;
    return pick ?? d.alias;
  };
  const speakers = devices.filter((d) => d.driver_type === 'sonos' && !isProtectedDevice(d));
  const voice = getVoiceSettings().enabled ? connectedVoiceSpeakers() : [];
  const me = userIdOf(who);
  const people = (db.prepare('SELECT id, name FROM users ORDER BY id').all() as { id: number; name: string }[])
    .filter((u) => u.id !== me)
    // A name signed in with reads better than one made from an email ("Brendenlu").
    .sort((a, b) => Number(a.name.includes('@')) - Number(b.name.includes('@')))
    .map((u) => spokenName(u.name))
    // An account named after a room or a device (a kitchen tablet's "kitchen", an "Ipad") isn't someone to page.
    .filter((n) => /^[A-Z][a-z]{2,}$/.test(n) && !devices.some((d) => fold(d.room ?? '') === fold(n) || fold(d.alias) === fold(n)) && !/^(?:admin|ipad|iphone|tablet|kiosk|guest)$/i.test(n));
  // Garage doors and cameras count as protected from plain switching, yet Chat closes and pauses them;
  // only one marked protected by hand is left out.
  const garage = devices.find((d) => isGarageDoor(d) && d.is_protected !== 1) ?? null;
  const scene = (db.prepare('SELECT name FROM scenes ORDER BY id').all() as { name: string }[]).map((s) => s.name).find((n) => n.length <= 30) ?? null;
  const count = (sql: string): number => { try { return (db.prepare(sql).get() as { n: number }).n; } catch { return 0; } };
  return {
    light, lightName: { en: own('en'), yue: own('yue'), zh: own('zh'), vi: own('vi') },
    scene,
    speakerRoom: speakers.find((s) => s.room)?.room ?? null,
    person: people[0] ?? null,
    garage,
    garageName: { en: own('en', garage), yue: own('yue', garage), zh: own('zh', garage), vi: own('vi', garage) },
    camera: devices.find((d) => isCamera(d) && d.is_protected !== 1) ?? null,
    vacuum: devices.find((d) => d.driver_type === 'roomba' && !isProtectedDevice(d))?.alias ?? null,
    vacuumRoom: vacuumRoomOf(devices.find((d) => d.driver_type === 'roomba' && !isProtectedDevice(d))?.id),
    thermostats: count('SELECT COUNT(*) n FROM thermostats') > 0,
    intercom: speakers.length > 0 || voice.length > 0,
  };
}

/** For tests. */
export const homeForTests = (who: string): Home => home(who);

// ── The groups ──────────────────────────────────────────────────

const TITLE: Record<GroupId, Words> = {
  lights: { en: 'Lights & plugs', yue: '燈同插蘇', zh: '灯和插座', vi: 'Đèn và ổ cắm' },
  scenes: { en: 'Scenes', yue: '場景', zh: '场景', vi: 'Ngữ cảnh' },
  music: { en: 'Music', yue: '音樂', zh: '音乐', vi: 'Nhạc' },
  intercom: { en: 'Intercom', yue: '對講', zh: '对讲', vi: 'Nhắn trong nhà' },
  questions: { en: 'Ask about the home', yue: '問屋企嘅情況', zh: '问家里的情况', vi: 'Hỏi về nhà' },
  garage: { en: 'Garage door', yue: '車房門', zh: '车库门', vi: 'Cửa gara' },
  cameras: { en: 'Cameras', yue: '鏡頭', zh: '摄像头', vi: 'Camera' },
  vacuum: { en: 'Robot vacuum', yue: '吸塵機', zh: '扫地机器人', vi: 'Robot hút bụi' },
  family: { en: 'Reminders & check-ins', yue: '提醒同報平安', zh: '提醒和报平安', vi: 'Lời nhắc và báo bình an' },
};

const ORDER: GroupId[] = ['lights', 'scenes', 'music', 'intercom', 'questions', 'garage', 'cameras', 'vacuum', 'family'];

/**
 * Each group's examples in a language, this home's names in them; empty when the home has nothing for
 * it. The first ones are the sampler's.
 */
export function examples(g: GroupId, lang: Lang, h: Home): string[] {
  const L = (en: string[], yue: string[], zh: string[], vi: string[]): string[] => ({ en, yue, zh, vi }[lang]);
  switch (g) {
    case 'lights': {
      if (!h.light) return [];
      const n = h.lightName[lang];
      return L(
        [`turn on the ${n}`, `turn off the ${n}`, `turn on the ${n} for 30 minutes`],
        [`開${n}`, `閂${n}`, `開${n}半個鐘`],
        [`打开${n}`, `关掉${n}`, `打开${n}半小时`],
        [`bật ${n}`, `tắt ${n}`, `bật ${n} 30 phút`],
      );
    }
    case 'scenes':
      return h.scene ? L([h.scene, `run the ${h.scene} scene`], [h.scene], [h.scene], [h.scene]) : [];
    case 'music': {
      if (!h.speakerRoom) return [];
      const room = h.speakerRoom.toLowerCase();
      return L(
        [`play some Jacky Cheung in the ${room}`, 'play the album Dookie', 'next song', 'louder', 'volume 30', 'pause the music', 'play it again'],
        ['播陳奕迅嘅歌', '下一首', '大聲啲', '音量調到三十', '暫停音樂', '從頭播'],
        ['播放周杰伦的歌', '下一首', '大声点', '暂停音乐', '从头播放'],
        ['phát nhạc Trịnh Công Sơn', 'bài tiếp theo', 'to lên', 'âm lượng 30', 'tạm dừng nhạc'],
      );
    }
    case 'intercom': {
      if (!h.intercom) return [];
      const room = h.speakerRoom?.toLowerCase();
      const p = h.person;
      return L(
        [...(room ? [`tell the ${room} dinner is ready`] : []), ...(p ? [`tell ${p} to come downstairs`] : []), 'announce we leave in 5 minutes', 'reply I’m coming'],
        ['廣播食飯喇', ...(p ? [`叫${p}落嚟食飯`] : []), '覆佢話就嚟'],
        ['广播吃饭了', ...(p ? [`跟${p}说下来吃饭`] : []), '回复马上来'],
        ['thông báo ăn cơm', ...(p ? [`nói với ${p} xuống ăn cơm`] : []), 'trả lời con xuống ngay'],
      );
    }
    case 'questions':
      return L(
        ['what’s on?', 'what lights are on?', ...(h.garage ? ['is the garage door open?'] : [])],
        // Asked in Chinese or Vietnamese, only one thing at a time ("is it closed?") is answered by HomeHub itself.
        h.garage ? ['車房門閂咗未？'] : [],
        h.garage ? ['车库门关了吗？'] : [],
        h.garage ? ['cửa gara đóng chưa?'] : [],
      );
    case 'garage':
      return h.garage ? L([`close the ${h.garageName.en}`], [`閂${h.garageName.yue}`], [`关${h.garageName.zh}`], [`đóng ${h.garageName.vi}`]) : [];
    case 'cameras':
      return h.camera ? L(['pause the cameras', 'resume the cameras'], [], [], []) : [];
    case 'vacuum':
      // On is cleaning, off is home to its dock.
      if (!h.vacuum) return [];
      // Then a room it knows, and questions, which are safe to tap.
      return L(
        ['vacuum the whole house', `turn off the ${h.vacuum}`, ...(h.vacuumRoom ? [`vacuum the ${h.vacuumRoom.en}`] : []), 'what rooms does the vacuum know?', 'what’s the vacuum doing?'],
        ['掃成間屋', ...(h.vacuumRoom ? [`掃${h.vacuumRoom.yue}`] : []), '吸塵機識邊啲房？', '掃地機做緊咩？'],
        ['打扫全屋', ...(h.vacuumRoom ? [`打扫${h.vacuumRoom.zh}`] : []), '扫地机认识哪些房间？', '扫地机在做什么？'],
        ['hút bụi cả nhà', ...(h.vacuumRoom ? [`hút bụi ${h.vacuumRoom.vi}`] : []), 'robot hút bụi biết những phòng nào?', 'robot hút bụi đang làm gì?'],
      );
    case 'family':
      // Set up by Claude in Chat (setup-tools.ts).
      return claudeInUse() ? L(['remind me to take my pills at 9 PM'], ['今晚九點提我食藥'], ['今晚九点提醒我吃药'], ['nhắc tôi uống thuốc lúc 9 giờ tối']) : [];
  }
}

// ── The answer ──────────────────────────────────────────────────

const INTRO: Record<'sample' | 'all' | 'some', Words> = {
  sample: { en: 'Some things to try:', yue: '可以試吓講：', zh: '可以试试说：', vi: 'Bạn có thể thử nói:' },
  all: { en: 'What you can say:', yue: '你可以講：', zh: '你可以说：', vi: 'Những gì bạn có thể nói:' },
  some: { en: 'You can say:', yue: '你可以講：', zh: '你可以说：', vi: 'Bạn có thể nói:' },
};
const MORE: Words = {
  en: 'Say “show me all commands” for the rest, or “show me music commands” for one kind.',
  yue: '想睇晒，講「所有指令」；淨係一類，例如「音樂指令」。',
  zh: '想看全部，说“所有指令”；只看一类，比如“音乐指令”。',
  vi: 'Nói “tất cả các lệnh” để xem hết, hoặc “các lệnh nhạc” cho một loại.',
};
const NONE: Words = {
  en: 'There’s nothing in this home for that yet.',
  yue: '呢個屋企暫時未有呢類嘢。',
  zh: '这个家里暂时还没有这类设备。',
  vi: 'Nhà này chưa có thứ đó.',
};

/** The grouped list, and examples to tap. */
export function commandsAnswer(asked: CommandsAsked, who: string): { response: string; suggestions: string[] } {
  const { lang } = asked;
  const h = home(who);
  const wanted = Array.isArray(asked.groups) ? asked.groups : ORDER;
  const per = asked.groups === 'sample' ? 2 : Infinity;
  const sections: string[] = [];
  const taps: string[] = [];
  for (const g of ORDER.filter((x) => wanted.includes(x))) {
    const ex = examples(g, lang, h);
    if (!ex.length) continue;
    const shown = ex.slice(0, per);
    sections.push(`${TITLE[g][lang]}\n${shown.map((e) => `• ${e}`).join('\n')}`);
    // To tap: a question, which changes nothing. Never paging the house or opening a door.
    for (const e of shown) if (/[?？]$/.test(e) && taps.length < 3) taps.push(e);
  }
  if (!sections.length) return { response: NONE[lang], suggestions: [] };
  const intro = INTRO[asked.groups === 'sample' ? 'sample' : asked.groups === 'all' ? 'all' : 'some'][lang];
  const parts = [intro, ...sections];
  if (asked.groups === 'sample') parts.push(MORE[lang]);
  return { response: parts.join('\n\n'), suggestions: taps };
}
