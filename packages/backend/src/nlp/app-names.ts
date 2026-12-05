/**
 * "What are the names in Google Home?", "What does Alexa call the kitchen counter lights?",
 * Google Home 入面啲燈叫咩名？, Alexa 把厨房灯叫什么？, "Trong Google Home các đèn tên gì?": the names
 * the devices shared with Apple Home, Google Home and Alexa have there, from Settings → Alexa, Google &
 * Apple Home (a "Name in other apps", or the device's own). Answered in the language asked; only read.
 *
 * Matter gives each device one name, so the other apps never see HomeHub's nicknames: this is how to
 * find out what to say to them.
 */
import { VIETNAMESE_ONLY } from '../language/lang';
import { getDb } from '../db';
import { appLabelOf, sharedDevices, sharingOn } from '../matter/bridge/shared';
import { findDeviceByName } from './find-device';
import { fold, hasChinese, MANDARIN } from './native-commands';
import type { Lang } from './confirm';

export interface AppNamesAnswer { response: string; lang: Lang }

const APP = /google|alexa|apple\s*home|home\s*app|\bsiri\b|other\s+apps?|谷歌|蘋果|苹果|亞馬遜|亚马逊/i;
const EN_NAME = /\b(?:names?|named|call|calls|called)\b/i;
const EN_ASKS = /^(?:(?:hey|ok|okay|so|please)\s+)?(?:what|which|list|show|tell|give)\b/i;   // not "how do I…": that's the guide's
const SHORT_NAMES = /\bshort\s+names?\b/i;
const ZH_NAME = /名|叫/;
const VI_NAME = /\b(?:tên|gọi)\b/i;
const VI_LETTERS = VIETNAMESE_ONLY;
const YUE_WORDS = /[咩乜嘅啲喺咗冇係唔]|點叫|点叫|叫做/;
// "What does Alexa call the kitchen counter lights?", "what's the porch light called in Google Home?"
const EN_ONE = [
  /what\s+(?:does|do|would|will)\s+(?:google(?:\s+home)?|alexa|apple\s+home|the\s+home\s+app|siri|the\s+other\s+apps?)\s+call\s+(?:the\s+|my\s+|our\s+)?(.+?)[?.!]*$/i,
  /what(?:'s|\s+is|\s+are)\s+(?:the\s+|my\s+|our\s+)?(.+?)\s+called\s+(?:in|on|by)\s+/i,
];

function languageOf(text: string): Lang | null {
  if (hasChinese(text)) return YUE_WORDS.test(text) ? 'yue' : MANDARIN.test(text) || /什么|啥|名字/.test(text) ? 'zh' : 'yue';
  if (VI_LETTERS.test(text) && VI_NAME.test(text)) return 'vi';
  return null;
}

/** Whether `text` asks for the names in the other apps, and in which language. */
function asked(text: string): Lang | null {
  const t = text.trim();
  if (!t) return null;
  const lang = languageOf(t);
  if (lang === 'yue' || lang === 'zh') return APP.test(t) && ZH_NAME.test(t) ? lang : null;
  if (lang === 'vi') return APP.test(t) ? 'vi' : null;
  if (SHORT_NAMES.test(t)) return 'en';
  return APP.test(t) && EN_NAME.test(t) && EN_ASKS.test(t) ? 'en' : null;
}

type Row = { id: number; alias: string; nicknames: string | null };

/** The one device the question names, if it names one: an English "call the …", or a name in it. */
function deviceAsked(text: string): Row | null {
  for (const re of EN_ONE) {
    const m = re.exec(text.trim());
    if (m) {
      const found = findDeviceByName(m[1].trim());
      if ('device' in found) return found.device as Row;
    }
  }
  // Any of a device's names said in the question, the longest first: 廚房枱面燈 before 廚房燈.
  const all = getDb().prepare('SELECT id, alias, nicknames FROM devices').all() as Row[];
  const said = fold(text).replace(/\s+/g, ' ');
  let best: { row: Row; len: number } | null = null;
  for (const row of all) {
    let nick: unknown = [];
    try { nick = JSON.parse(row.nicknames ?? '[]'); } catch { /* none */ }
    for (const n of [row.alias, ...(Array.isArray(nick) ? nick : [])]) {
      if (typeof n !== 'string') continue;
      const name = fold(n).replace(/\s+/g, ' ').trim();
      // A name of a few letters ("tv") could be any word: only longer names, or Chinese ones.
      if ((name.length >= 5 || hasChinese(name)) && said.includes(name) && (!best || name.length > best.len)) best = { row, len: name.length };
    }
  }
  return best?.row ?? null;
}

const SAY = {
  en: {
    off: 'Sharing with Google Home, Alexa and Apple Home is off. Turn it on in Settings → Alexa, Google & Apple Home.',
    none: 'No devices are shared with Google Home, Alexa and Apple Home yet. Tick them in Settings → Alexa, Google & Apple Home.',
    list: 'Google Home, Alexa and Apple Home know your devices as:',
    one: (d: string, n: string) => `Google Home, Alexa and Apple Home call ${d} “${n}”.`,
    same: (d: string) => `Google Home, Alexa and Apple Home call ${d} by its own name.`,
    notShared: (d: string) => `${d} isn’t shared with Google Home, Alexa and Apple Home.`,
    row: (d: string, n: string) => (d === n ? `- ${d}` : `- ${d}: ${n}`),
    tail: 'Change them in Settings → Alexa, Google & Apple Home. An app may keep a name it got before, or one you gave it there.',
  },
  yue: {
    off: '未開同 Google Home、Alexa 同 Apple Home 分享。去「設定 → Alexa, Google & Apple Home」開。',
    none: '仲未有裝置同 Google Home、Alexa 同 Apple Home 分享。去「設定 → Alexa, Google & Apple Home」剔選。',
    list: 'Google Home、Alexa 同 Apple Home 用呢啲名：',
    one: (d: string, n: string) => `Google Home、Alexa 同 Apple Home 叫 ${d} 做「${n}」。`,
    same: (d: string) => `Google Home、Alexa 同 Apple Home 用 ${d} 本身嘅名。`,
    notShared: (d: string) => `${d} 冇同 Google Home、Alexa 同 Apple Home 分享。`,
    row: (d: string, n: string) => (d === n ? `- ${d}` : `- ${d}：${n}`),
    tail: '喺「設定 → Alexa, Google & Apple Home」改名。',
  },
  zh: {
    off: '还没有开启与 Google Home、Alexa 和 Apple Home 共享。在“设置 → Alexa, Google & Apple Home”中开启。',
    none: '还没有设备与 Google Home、Alexa 和 Apple Home 共享。在“设置 → Alexa, Google & Apple Home”中勾选。',
    list: 'Google Home、Alexa 和 Apple Home 用这些名字：',
    one: (d: string, n: string) => `Google Home、Alexa 和 Apple Home 把 ${d} 叫作“${n}”。`,
    same: (d: string) => `Google Home、Alexa 和 Apple Home 用 ${d} 本来的名字。`,
    notShared: (d: string) => `${d} 没有与 Google Home、Alexa 和 Apple Home 共享。`,
    row: (d: string, n: string) => (d === n ? `- ${d}` : `- ${d}：${n}`),
    tail: '在“设置 → Alexa, Google & Apple Home”中修改。',
  },
  vi: {
    off: 'Chưa bật chia sẻ với Google Home, Alexa và Apple Home. Bật trong Cài đặt → Alexa, Google & Apple Home.',
    none: 'Chưa có thiết bị nào được chia sẻ với Google Home, Alexa và Apple Home. Chọn trong Cài đặt → Alexa, Google & Apple Home.',
    list: 'Trong Google Home, Alexa và Apple Home, các thiết bị có tên:',
    one: (d: string, n: string) => `Google Home, Alexa và Apple Home gọi ${d} là “${n}”.`,
    same: (d: string) => `Google Home, Alexa và Apple Home gọi ${d} bằng tên của nó.`,
    notShared: (d: string) => `${d} không được chia sẻ với Google Home, Alexa và Apple Home.`,
    row: (d: string, n: string) => (d === n ? `- ${d}` : `- ${d}: ${n}`),
    tail: 'Đổi tên trong Cài đặt → Alexa, Google & Apple Home.',
  },
} satisfies Record<Lang, unknown>;

export function answerAppNamesQuestion(text: string): AppNamesAnswer | null {
  const lang = asked(text);
  if (!lang) return null;
  const say = SAY[lang];
  if (!sharingOn()) return { response: say.off, lang };
  const shared = sharedDevices();
  const one = deviceAsked(text);
  if (one) {
    const d = shared.find((s) => s.id === one.id);
    if (!d) return { response: say.notShared(one.alias), lang };
    const name = appLabelOf(d);
    return { response: name === d.alias ? say.same(d.alias) : say.one(d.alias, name), lang };
  }
  if (!shared.length) return { response: say.none, lang };
  const rows = [...shared].sort((a, b) => a.alias.localeCompare(b.alias, undefined, { sensitivity: 'base' }))
    .map((d) => say.row(d.alias, appLabelOf(d)));
  return { response: [say.list, ...rows, '', say.tail].join('\n'), lang };
}
