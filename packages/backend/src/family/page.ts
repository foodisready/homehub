/**
 * The intercom: paging a room, a family member or everyone from Chat, Siri or a voice speaker, in English,
 * Cantonese, Mandarin and Vietnamese, and replying.
 *
 *   "announce dinner is ready", "tell the kitchen dinner is ready", "tell Ethan to come downstairs",
 *   廣播食飯喇, 同廚房講食飯喇, 叫Ethan落嚟食飯, 广播吃饭了, 跟Ethan说下来吃饭, "thông báo ăn cơm",
 *   "nói với Ethan xuống ăn cơm"; and "reply I'm coming", 覆佢話就嚟, 回复马上来, "trả lời con xuống ngay".
 *
 * The words are said on the voice speakers (as reminders are: family/reminders.ts) and on the Sonos
 * speakers, which then go back to what they were playing (sonos/clip.ts). A page to a family member also
 * goes to their phone, since HomeHub doesn't know which room they're in, and is said everywhere.
 */
import { castForPage, type CastSpeaker } from '../cast/speakers';
import { pageSpeakerPrefs, pageVerdict } from './page-speakers';
import { castBusy, sayOnCast } from '../cast/castv2';
import { say } from '../messages/say';
import { chineseLang } from '../language/lang';
import { getDb } from '../db';
import { nicknamesOf } from '../auth/auth.service';
import { logger } from '../logger';
import { announce } from './reminders';
import { connectedVoiceSpeakers, getVoiceSettings, type VoiceLanguage } from '../system/voice-bridge';
import { sendPushToUsers } from '../push/push.service';
import { playClip, speechFor } from '../sonos/clip';
import { fold, hasChinese } from '../nlp/native-commands';
import { speakerForRoom, speakerIn, speakerRows, type Speaker } from '../nlp/music';
import { nameIn as roomIn } from '../nlp/indoor';
import { userIdOf } from '../nlp/help';
import { asHeard } from '../nlp/heard';
import type { Lang } from '../nlp/confirm';
import type { ActionTaken } from '../nlp/nlp.service';

/** Everyone; with `name`, someone without a HomeHub account, called by name on every speaker. */
export type PageTarget = { kind: 'everyone'; name?: string } | { kind: 'room'; said: string } | { kind: 'person'; id: number; name: string };
export type PageAsk = { op: 'page'; to: PageTarget; message: string; lang: Lang } | { op: 'reply'; message: string; lang: Lang };
export interface PageAnswer { response: string; actions: ActionTaken[]; lang: Lang }

/** A reply is to the last page, while it's this fresh. */
export const REPLY_WITHIN_MS = 15 * 60_000;

// ── Who and where ───────────────────────────────────────────────

const EVERYONE = /^(?:everyone|everybody|everywhere|the whole (?:house|home|family)|the (?:house|family)|all (?:the )?rooms|大家|所有人|全屋(?:人)?|成間屋|全家(?:人)?|每個人|每个人|ca nha|moi nguoi|khap nha|tat ca moi nguoi|tat ca)(?=$|[\s,:，：、]|[^\x00-\x7f])/;

const clean = (s: string) => fold(s).replace(/\s+/g, ' ').trim();

/**
 * How a person is said and heard: their account name, or for an email the part before the @ without the
 * digits at the end ("brendenlu9@…" → "Brendenlu"). Never the whole email.
 */
export function spokenName(name: string): string {
  const local = name.includes('@') ? name.split('@')[0] : name;
  const n = local.replace(/[\d._-]+$/, '') || local;
  return /^[a-z]/.test(n) ? n[0].toUpperCase() + n.slice(1) : n;
}

/**
 * The people who can be paged, with the names that call them. An account named after a room (a kitchen
 * tablet's "kitchen") is a room, not a person.
 */
function people(): { id: number; name: string; calls: string[]; nicknames: string[] }[] {
  const rows = getDb().prepare('SELECT id, name, nicknames FROM users').all() as { id: number; name: string; nicknames: string | null }[];
  return rows
    .filter((r) => !(speakerForRoom(r.name, undefined, true) || voiceSpeakersIn(r.name).length))
    .map((r) => {
      const local = r.name.includes('@') ? r.name.split('@')[0] : r.name;
      // What the family calls them too (Settings → Household members): 卓羲, Grandma.
      // Never one that's a room or speaker now (rooms added after the nickname): a room's page stays the room's.
      const nicknames = nicknamesOf(r.nicknames).map(clean).filter((c) => c.length >= 2 && !isRoomName(c));
      const calls = [...new Set([r.name, local, local.replace(/[\d._-]+$/, '')].map(clean).filter((c) => c.length >= 2).concat(nicknames))];
      return { id: r.id, name: spokenName(r.name), calls, nicknames };
    });
}

/** Words that come after "tell" or "ask" but aren't someone to page. */
const NOT_A_NAME = /^(?:me|us|you|him|her|them|it|this|that|alexa|siri|google|homehub|sonos|spotify|chat|hey|the|a|an|my|your|our|his|their|someone|somebody|anyone|people|what|how|why|when|where|who|which|whether|if)$/i;

/** Who or where `rest` starts with, and what's said after it. Null when it starts with no one known. */
export function targetAtStart(rest: string): { to: PageTarget; after: string } | null {
  const raw = rest.trim().replace(/\s+/g, ' ').replace(/^(?:the|in the|to the|on the)\s+/i, '');
  const f = clean(raw);
  // Folding keeps one letter for one (accents and 繁/简 only), so a folded length cuts the original.
  const cut = (n: number): string => (clean(raw.slice(0, n)) === f.slice(0, n) ? raw.slice(n) : raw.slice(Math.min(n, raw.length)));
  const ev = EVERYONE.exec(f);
  if (ev) return { to: { kind: 'everyone' }, after: cut(ev[0].length) };
  const ps = people();
  const ends = (n: string) => f.startsWith(n) && (f.length === n.length || /[\s,:，：、]|[^\x00-\x7f]/.test(f[n.length]));
  let best: { id: number; name: string; n: string } | null = null;
  for (const p of ps) for (const n of p.calls) if (ends(n) && (!best || n.length > best.n.length)) best = { id: p.id, name: p.name, n };
  const nick = best ? !!ps.find((p) => p.id === best!.id)?.nicknames.includes(best.n) : false;
  const room = roomAtStart(raw);
  // An account's own name wins over a room, as before; a nickname never does (a room's page stays the room's). A
  // longer room that starts with the name is the room: "Ethan's room" (a speaker's name), not Ethan.
  // Only when what follows the name is a room word: a speaker calling itself "Ethan to come down" isn't a room.
  const longerRoom = !!room && best !== null && clean(room.said).startsWith(best.n)
    && /^(?:'?s\s*)?(?:room|bedroom|bed room|office|study|bathroom|nursery)$/.test(clean(room.said).slice(best.n.length).trim());
  if (best && !nick && !longerRoom) return { to: { kind: 'person', id: best.id, name: best.name }, after: cut(best.n.length) };
  if (room) return { to: { kind: 'room', said: room.said }, after: room.after };
  // Called by a nickname (卓羲): said back that way, not by the account's name.
  if (best) return { to: { kind: 'person', id: best.id, name: raw.slice(0, best.n.length) }, after: cut(best.n.length) };
  // Not a room: the first word of a longer account name, said as people say it: "Brenden" for "brendenlu9@…". Only
  // when it's just one person's.
  const first = /^[a-z]{4,}(?=$|[\s,:])/.exec(f)?.[0];
  if (first && !NOT_A_NAME.test(first)) {
    const whose = ps.filter((p) => p.calls.some((c) => c.startsWith(first)));
    if (whose.length === 1) {
      const said = raw.slice(0, first.length);
      return { to: { kind: 'person', id: whose[0].id, name: said[0].toUpperCase() + said.slice(1) }, after: cut(first.length) };
    }
  }
  return null;
}

/** Whether a household member is called this: their name, the start of an email one, or a nickname. */
function personNamed(said: string): boolean {
  const c = clean(said);
  const rows = getDb().prepare('SELECT name, nicknames FROM users').all() as { name: string; nicknames: string | null }[];
  return rows.some((r) => [r.name, r.name.includes('@') ? r.name.split('@')[0] : r.name, ...nicknamesOf(r.nicknames)].some((n) => clean(n) === c));
}

/** A room at the start: the longest start that names a Sonos speaker or a voice speaker ("kitchen", 廚房, "phòng khách"). */
function roomAtStart(raw: string): { said: string; after: string } | null {
  const words = raw.split(/\s+/);
  const latin = !hasChinese(raw);
  const tries: string[] = latin
    ? Array.from({ length: Math.min(4, words.length) }, (_, i) => words.slice(0, Math.min(4, words.length) - i).join(' '))
    : Array.from({ length: Math.min(6, raw.length) }, (_, i) => raw.slice(0, Math.min(6, raw.length) - i)).filter((s) => s.length >= 2);
  for (const t of tries) {
    const said = t.replace(/[:：,，、]+$/, '').replace(/(?:度|嗰度|那里|那裡)$/, '');
    if (speakerForRoom(said, undefined, true) || voiceSpeakersIn(said).length) return { said, after: raw.slice(t.length) };
    // A Google speaker named for a room counts too ("tell Ethan's room…", "tell the office…", cast/speakers.ts), but
    // never over a household member: a device named "Ethan" doesn't take Ethan's pages (security review, 2026-12-12).
    if (castForPage(said).length && !personNamed(said)) return { said, after: raw.slice(t.length) };
  }
  return null;
}

/** A room or speaker's name, or one that starts with one ("kitchen dinner"): never a person's nickname. */
const isRoomName = (n: string) => !!(speakerForRoom(n, undefined, true) || voiceSpeakersIn(n).length || roomAtStart(n));

/**
 * Why a person can't be called this (Settings → People), or null. Compared as the intercom compares
 * names (folded): not a room or speaker (its pages would go to that person's phone), not everyone, not a
 * word like "me" or 佢, at least 2 letters, and not another person's name or nickname.
 */
export function nicknameProblem(nickname: string, userId: number): string | null {
  const c = clean(nickname);
  if (c.length < 2) return `“${nickname}” is too short: 2 letters at least.`;
  if (EVERYONE.test(c) || NOT_A_NAME.test(c) || (hasChinese(nickname) && NOT_A_CHINESE_NAME.test(nickname.trim()))) return `“${nickname}” can’t be a person’s nickname: the intercom uses it for something else.`;
  if (isRoomName(c)) return `“${nickname}” is a room or speaker, so it can’t be a person’s nickname.`;
  const other = people().find((p) => p.id !== userId && p.calls.includes(c));
  return other ? `“${nickname}” is already ${other.name}’s.` : null;
}

function voiceSpeakersIn(room: string): string[] {
  const w = clean(room);
  if (w.length < 3) return [];
  return connectedVoiceSpeakers().filter((n) => clean(n).includes(w));
}

/** The message after the target: without "that", "to", a colon, or 講/说/là. */
function messageOf(after: string, ask = false): string {
  let m = after.trim().replace(/^[:：,，、]\s*/, '')
    .replace(/^(?:講|讲|說|说|話|话|聽|听)(?:俾佢知|給他聽|给他听|佢知)?[:：,，]?\s*/, '')
    // 話俾大家知食飯喇, 话给Ethan知道: the 知 (道) of "let … know".
    .replace(/^(?:知道|知)[:：,，]?\s*/, '')
    .replace(/^(?:that|saying|là|rằng)\s+/i, '').trim();
  if (/^to\s+/i.test(m)) m = `${ask ? 'please ' : ''}${m.replace(/^to\s+/i, '')}`;
  return m.replace(/[\s。.!！]+$/, '').trim();
}

// ── Reading what was said ───────────────────────────────────────

export function langOf(t: string): Lang {
  if (hasChinese(t)) {
    return chineseLang(t);
  }
  return /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỷỹỵ]/i.test(t) ? 'vi' : 'en';
}

/** What someone is asked to do, right after their name: 叫卓羲「落嚟」食飯. */
const ASKED_TO = /^(?:落嚟|落来|落樓|落楼|下嚟|下来|下樓|下楼|上嚟|上来|上樓|上楼|過嚟|过来|返嚟|回来|返屋企|回家|出嚟|出来|入嚟|进来|快啲|快D|快d|快点|快點|食飯|食饭|吃饭|吃飯|起身|起床|沖涼|冲凉|洗澡|瞓覺|瞓觉|睡觉|睡覺|做功課|做功课|收拾|執|执|熄燈|关灯|關燈|準備|准备|聽電話|听电话|接電話|接电话)/;
/** Saying, after the name: 同卓羲「講」…. */
const SAY_WORD = /^(?:講|讲|說|说|話|话)/;
/** Not a name before those words: 叫「車」去, 叫「人」落嚟, 叫「佢」…. */
const NOT_A_CHINESE_NAME = /^(?:車|车|的士|外賣|外卖|人|佢|他|她|我|你|醒|做|咩|乜|啲|D|架車|架车|部車|部车)/;

/** A name without an account (2 to 4 characters, or a word in letters) and what comes after it, when `next` follows it. */
function nameBefore(rest: string, next: RegExp): { name: string; after: string } | null {
  const r = rest.trim();
  const latin = /^([A-Za-z][A-Za-z'’]{1,15})\s*/.exec(r);
  if (latin) return !NOT_A_NAME.test(latin[1]) && next.test(r.slice(latin[0].length)) ? { name: latin[1][0].toUpperCase() + latin[1].slice(1), after: r.slice(latin[0].length) } : null;
  for (let n = 2; n <= 4 && n < r.length; n++) {
    const name = r.slice(0, n);
    if (!/^[㐀-鿿]+$/.test(name) || NOT_A_CHINESE_NAME.test(name)) return null;
    if (next.test(r.slice(n))) return { name, after: r.slice(n) };
  }
  return null;
}

/** Calling everyone to eat, said on its own: a page to everyone with those words. */
const MEAL_CALL = {
  en: /^(?:(?:it'?s|it’s|it\s+is)\s+)?(?:dinner|lunch|breakfast|supper)(?:\s*time|\s+is\s+ready|['’]s\s+ready|\s+ready)(?:[,\s]+(?:everyone|everybody|guys|all|y'?all))?$/i,
  zh: /^(?:大家|全家|各位)?(?:落嚟|落来|下嚟|下来|出嚟|出来|過嚟|过来|快啲|快点|快點)?(?:食飯|食饭|開飯|开饭|吃饭|吃飯)(?:喇|啦|了|囉|咯|嘞|呀|啊|喔)+$/,
  vi: /^(?:(?:cả\s+nhà|mọi\s+người)\s+)?(?:(?:xuống|ra|vào|đi|về)\s+)?ăn\s+cơm(?:\s+(?:thôi|nào|đi|nha|nhé|ạ))+$|^(?:cơm|bữa\s+tối|bữa\s+trưa)\s+(?:chín|xong|sẵn\s+sàng)\s+rồi$/iu,
};

/** A page or a reply, if that's what this is. */
export function readPage(text: string): PageAsk | null {
  const t = text.trim();
  if (!t || t.length > 300) return null;
  const lang = langOf(t);
  const page = (to: PageTarget, message: string): PageAsk | null => (message ? { op: 'page', to, message, lang } : null);

  if (lang === 'en') {
    const s = t.replace(/^(?:(?:hey|ok|okay)\s+)?(?:homehub[,\s]+)?(?:please\s+|can you\s+|could you\s+)?/i, '')
      // "Tell Google to page Brenden…", "ask Alexa to tell…": said out of habit; HomeHub does the paging (2026-12-03).
      .replace(/^(?:tell|ask)\s+(?:google|alexa|siri|homehub|hey google)\s+to\s+(?=(?:page|tell|ask|call|announce|broadcast|let)\s)/i, '')
      // "Hey Google, broadcast…": Google's own way of saying it, typed in Chat out of habit (2026-12-12). Said out loud it
      // wakes the Google speakers, not HomeHub's, which wake on their own words ("Hey Jarvis, broadcast…").
      .replace(/^(?:google|alexa|siri)[,\s]+(?=(?:page|tell|ask|announce|broadcast|let|send|make)\s)/i, '')
      // "Send a broadcast that…", "make an announcement:": the same as "broadcast…".
      .replace(/^(?:send|make|do)\s+(?:a|an)\s+(?:broadcast|announcement)\b[:,]?\s*/i, 'broadcast ');
    // "Dinner time", "dinner's ready", "it's lunch time": everyone called, as "broadcast dinner time" (2026-12-12).
    if (MEAL_CALL.en.test(s.replace(/[\s.!]+$/, ''))) return page({ kind: 'everyone' }, messageOf(s));
    let m = /^(?:reply|answer|respond)(?:\s+to\s+(?:them|him|her))?\s*[:,]?\s+(?:with\s+|that\s+)?(.+)$/i.exec(s);
    if (m) return { op: 'reply', message: messageOf(m[1]), lang };
    m = /^(?:announce|broadcast)(?:\s+(?:a\s+|the\s+)?(?:message|announcement))?\s*[:,]?\s+(.+)$/i.exec(s);
    if (m) {
      const to = /^(?:to|in|on)\s+/i.test(m[1]) ? targetAtStart(m[1].replace(/^(?:to|in|on)\s+/i, '')) : null;
      return to ? page(to.to, messageOf(to.after)) : page({ kind: 'everyone' }, messageOf(m[1]));
    }
    m = /^let\s+(.+?)\s+know\s+(?:that\s+)?(.+)$/i.exec(s);
    if (m) { const to = targetAtStart(m[1]); return to && !to.after.trim() ? page(to.to, messageOf(m[2])) : null; }
    m = /^(page|tell|ask|call)\s+(.+)$/i.exec(s);
    if (m) {
      if (/^(?:me|us|you)\b/i.test(m[2])) return null;
      const to = targetAtStart(m[2]);
      // "Tell Grandma to come down": no account, but plainly someone to call, by name, on every speaker.
      const named = /^([A-Za-z][a-z'’]+)\s+to\s+(\S.*)$/.exec(m[2]);
      if (!to && named && /^(?:tell|ask)$/i.test(m[1]) && !NOT_A_NAME.test(named[1])) {
        const name = named[1][0].toUpperCase() + named[1].slice(1);
        return page({ kind: 'everyone', name }, messageOf(`to ${named[2]}`, m[1].toLowerCase() === 'ask'));
      }
      // "Call" only for a person: "call the kitchen" could mean anything.
      if (!to || (m[1].toLowerCase() === 'call' && to.to.kind !== 'person')) return null;
      return page(to.to, messageOf(to.after, m[1].toLowerCase() === 'ask'));
    }
    return null;
  }

  if (lang === 'yue' || lang === 'zh') {
    const s = t.replace(/^(?:唔該|唔该|請|请|幫我|帮我|麻煩你?|麻烦你?)/, '').replace(/[。！!]+$/, '');
    let m = /^(?:覆|回覆|回复|答|回)(?:返|佢|他|她|吓|一下)?(?:話|话|说|說)?[:：，,\s]*(.+)$/.exec(s);
    if (m && m[1].length >= 2) return { op: 'reply', message: messageOf(m[1]), lang };
    // 食飯喇, 開飯啦, 大家落嚟食飯喇, 吃饭了: everyone called (2026-12-12). Not 食飯未 or 吃饭了吗: those are asking.
    if (MEAL_CALL.zh.test(s)) return page({ kind: 'everyone' }, messageOf(s));
    m = /^(?:廣播|广播)[:：，,\s]*(.+)$/.exec(s);
    if (m) {
      // 廣播去廚房食飯喇, 广播给Ethan…: one room or one person; otherwise everyone hears all of it.
      const one = /^(?:去|到|俾|畀|給|给|向)(.+)$/.exec(m[1]);
      const to = one ? targetAtStart(one[1]) : null;
      return to && to.after.trim() ? page(to.to, messageOf(to.after)) : page({ kind: 'everyone' }, messageOf(m[1]));
    }
    // 喺廚房廣播食飯喇, 在客厅广播…: broadcast in one room.
    m = /^(?:喺|在)(.+?)(?:廣播|广播)[:：，,\s]*(.+)$/.exec(s);
    if (m) {
      const to = targetAtStart(m[1]);
      if (to && to.to.kind === 'room' && !to.after.trim()) return page(to.to, messageOf(m[2]));
    }
    m = /^(?:同|跟|對|对|和|話俾|话给|告訴|告诉|通知)(.+)$/.exec(s);
    if (m) {
      const to = targetAtStart(m[1]);
      if (to) return page(to.to, messageOf(to.after));
      // 同卓羲講落嚟食飯: someone without an account, called by name on every speaker.
      const named = nameBefore(m[1], SAY_WORD);
      return named ? page({ kind: 'everyone', name: named.name }, messageOf(named.after)) : null;
    }
    // 叫Ethan落嚟食飯, 叫大家落嚟食飯: a person or everyone, since 叫 is also "is called" (叫咩名).
    m = /^叫(.+)$/.exec(s);
    if (m) {
      const to = targetAtStart(m[1]);
      if (to?.to.kind === 'person' || to?.to.kind === 'everyone') return page(to.to, messageOf(to.after));
      // 叫卓羲落嚟食飯: no account by that name, so called by name on every speaker, as "tell Grandma to…".
      // Only with a word for coming, going or doing after the name, so 叫車去機場 and 叫外賣 aren't pages.
      const named = to ? null : nameBefore(m[1], ASKED_TO);
      return named ? page({ kind: 'everyone', name: named.name }, messageOf(named.after)) : null;
    }
    return null;
  }

  // Vietnamese
  const s = t.replace(/^(?:làm ơn|hãy)\s+/i, '').replace(/[.!]+$/, '');
  let m = /^(?:trả lời|nhắn lại)\s*[:,]?\s+(?:là\s+)?(.+)$/i.exec(s);
  if (m) return { op: 'reply', message: messageOf(m[1]), lang };
  // "Ăn cơm thôi", "cả nhà xuống ăn cơm nào", "cơm chín rồi": everyone called (2026-12-12). Not "ăn cơm chưa": asking.
  if (MEAL_CALL.vi.test(s)) return page({ kind: 'everyone' }, messageOf(s));
  m = /^(?:thông báo|báo|phát thanh|phát loa|loan báo)\s+(?:cho\s+)?(.+)$/i.exec(s);
  if (m) { const to = targetAtStart(m[1]); return to ? page(to.to, messageOf(to.after)) : page({ kind: 'everyone' }, messageOf(m[1])); }
  m = /^(?:nói với|nhắn|gọi)\s+(.+)$/i.exec(s);
  if (m) { const to = targetAtStart(m[1]); return to ? page(to.to, messageOf(to.after)) : null; }
  return null;
}

// ── Saying it ───────────────────────────────────────────────────

/** What the speakers say for a page, from the message catalog (messages/catalog/intercom.ts). */
const SAYS = Object.fromEntries((['en', 'yue', 'zh', 'vi'] as const).map((lang) => [lang,
  (from: string | null, msg: string, to?: string) => say('page.spoken', lang, { to: to ?? null, from, msg })])) as
  Record<Lang, (from: string | null, msg: string, to?: string) => string>;

/** What the intercom says, from the message catalog. */
const SAY = {
  paging: (lang: Lang, where: string[], msg: string) => say('page.paging', lang, { where, msg }),
  phone: (lang: Lang, name: string) => say('page.phone', lang, { name }),
  nowhere: (lang: Lang) => say('page.nowhere', lang),
  noRoom: (lang: Lang, room: string) => say('page.no_room', lang, { room }),
  noReply: (lang: Lang) => say('page.no_reply', lang),
  replied: (lang: Lang, to: string) => say('page.replied', lang, { to }),
  replyFrom: (lang: Lang, from: string) => say('page.reply_from', lang, { from }),
  messageFrom: (lang: Lang, from: string) => say('page.message_from', lang, { from }),
  noPhone: (lang: Lang, name: string) => say('page.no_phone', lang, { name }),
  someone: (lang: Lang) => say('page.someone', lang),
};

/** The last page, for a reply: who sent it, and to whom. */
let lastPage: { fromUserId: number | null; fromVoice: boolean; fromName: string | null; to: string; lang: Lang; at: number } | null = null;
/** For tests. */
export function forgetPagesForTests(): void { lastPage = null; }

function nameOf(who: string): { id: number | null; name: string | null } {
  const id = userIdOf(who);
  if (id === null) return { id: null, name: null };
  const row = getDb().prepare('SELECT name FROM users WHERE id = ?').get(id) as { name: string } | undefined;
  return { id, name: row ? spokenName(row.name) : null };
}

/**
 * How a person is named in a page said in Cantonese or Mandarin: their Chinese nickname (Settings → People), the
 * first one, when the name is in English letters. The Cantonese voice can't say English names and leaves them out
 * (2026-12-12: "Ethan，Jeff話：…" came out as "，話：…"). A name already in Chinese, or no Chinese nickname, stays.
 */
function nameIn(lang: Lang, id: number | null, name: string | null): string | null {
  if (!name || id === null || (lang !== 'yue' && lang !== 'zh') || hasChinese(name)) return name;
  const row = getDb().prepare('SELECT nicknames FROM users WHERE id = ?').get(id) as { nicknames: string | null } | undefined;
  return nicknamesOf(row?.nicknames).map((n) => n.trim()).find((n) => hasChinese(n) && n.length <= 12) ?? name;
}

const hasPhone = (userId: number): boolean => !!getDb().prepare('SELECT 1 FROM push_subscriptions WHERE user_id = ? LIMIT 1').get(userId);

const configOf = (s: Speaker): Record<string, unknown> | undefined => { try { return s.driver_config ? JSON.parse(s.driver_config) : undefined; } catch { return undefined; } };

/** Says the words on these Sonos speakers, each then back to what it was playing. In the background. */
function sayOnSonos(speakers: Speaker[], text: string, lang: Lang): void {
  for (const s of speakers) {
    speechFor(text, lang, s.ip)
      .then(({ url, seconds }) => playClip(s.ip, configOf(s), url, seconds, text))
      .then(() => logger.info({ speaker: s.alias }, 'Page said on Sonos'))
      .catch((err) => logger.warn({ speaker: s.alias, reason: (err as Error).message }, 'Page not said on Sonos'));
  }
}

/**
 * A voice speaker as the message's language calls it: the room in its name (Kitchen speaker: 廚房); a
 * factory name, ending in its hardware code (HomeHub Voice 0adaaf), as 語音喇叭; else the name it was given.
 */
export function voiceIn(lang: Lang, name: string): string {
  if (lang === 'en') return name;
  const room = roomIn(lang, { id: 0, alias: name, room: null });
  if (/[^\x00-\x7f]/.test(room)) return room;
  return /\s[0-9a-f]{6}$/i.test(name) ? say('page.voice_speaker', lang, { name }) : name;
}

/** Says the words on these Google speakers, each then back to idle (cast/castv2.ts). In the background. */
function sayOnGoogle(speakers: CastSpeaker[], text: string, lang: Lang): void {
  for (const s of speakers) {
    speechFor(text, lang, s.host)
      .then(({ url, seconds }) => sayOnCast(s.host, s.port, url, seconds, 'HomeHub'))
      .then((r) => logger.info({ speaker: s.name, result: r }, r === 'said' ? 'Page said on a Google speaker' : 'Page not said on a Google speaker playing something'))
      .catch((err) => logger.warn({ speaker: s.name, reason: (err as Error).message }, 'Page not said on a Google speaker'));
  }
}

/**
 * The Google speakers to page, and those playing something, left alone (Cast can't put their music back). One
 * that didn't answer the quick check is still tried: it checks again before it speaks.
 */
async function googleFor(list: CastSpeaker[]): Promise<{ say: CastSpeaker[]; busy: CastSpeaker[] }> {
  const busy = await Promise.all(list.map((s) => castBusy(s.host, s.port)));
  return { say: list.filter((_, i) => busy[i] !== true), busy: list.filter((_, i) => busy[i] === true) };
}

/**
 * The speakers a page is said on, as chosen in Settings → Voice control → Speakers for pages (page-speakers.ts):
 * those turned off left out, and those in their quiet hours too, named so the answer can say so.
 */
function chosen(sonos: Speaker[], voice: string[] | null, cast: CastSpeaker[], now = new Date()):
  { sonos: Speaker[]; voice: string[] | null; cast: CastSpeaker[]; quiet: string[] } {
  const prefs = pageSpeakerPrefs();
  const quiet: string[] = [];
  const keep = <T>(list: T[], key: (x: T) => string, name: (x: T) => string): T[] => list.filter((x) => {
    const v = pageVerdict(key(x), now, prefs);
    if (v === 'quiet') quiet.push(name(x));
    return v === 'yes';
  });
  const allVoice = voice ?? connectedVoiceSpeakers();
  const keptVoice = keep(allVoice, (n) => `voice:${n}`, (n) => n);
  return {
    sonos: keep(sonos, (s) => `sonos:${s.id}`, (s) => s.alias),
    // Every voice speaker, none left out: null, so one that connects while it waits says it too.
    voice: voice === null && keptVoice.length === allVoice.length ? null : keptVoice,
    cast: keep(cast, (c) => `cast:${c.id}`, (c) => c.name),
    quiet,
  };
}

function deliver(text: string, lang: Lang, sonos: Speaker[], voice: string[] | null, google: CastSpeaker[] = []): string[] {
  const where: string[] = [];
  const voiceNames = voice ?? connectedVoiceSpeakers();
  if (voiceNames.length && getVoiceSettings().enabled) {
    announce(text, lang as VoiceLanguage, null, Date.now(), null, undefined, voice ?? undefined);
    where.push(...voiceNames.map((name) => voiceIn(lang, name)));
  }
  // Each named as the message's language calls it: its room (廚房, 主人房), else a nickname in it (nlp/music.ts).
  if (sonos.length) { sayOnSonos(sonos, text, lang); where.push(...sonos.map((s) => speakerIn(lang, s))); }
  if (google.length) { sayOnGoogle(google, text, lang); where.push(...google.map((s) => s.name)); }
  return [...new Set(where)];
}

/**
 * Says the words on one speaker by its key, as Settings → Voice control → Speakers for pages names them:
 * `sonos:<device id>` or `cast:<Cast id>` (a voice speaker's are said through the bridge, by its own caller).
 * In the background; false when there's no such speaker now.
 */
export function sayOnSpeakerKey(key: string, text: string, lang: Lang): boolean {
  if (key.startsWith('sonos:')) {
    const s = speakerRows().find((x) => `sonos:${x.id}` === key);
    if (!s) return false;
    sayOnSonos([s], text, lang);
    return true;
  }
  if (key.startsWith('cast:')) {
    const c = castForPage().find((x) => `cast:${x.id}` === key);
    if (!c) return false;
    sayOnGoogle([c], text, lang);
    return true;
  }
  return false;
}

/** A page or a reply, done; null when the message isn't one. `who` as in Chat ("user:3", "siri:3", "voice"). */
/** heard: the language the voice speaker heard, which decides between Cantonese and Mandarin (heard.ts). */
export async function runPageCommand(text: string, who: string, heard?: Lang | null): Promise<PageAnswer | null> {
  const ask = readPage(text);
  return ask ? runPageAsk({ ...ask, lang: asHeard(ask.lang, heard) }, who) : null;
}

/**
 * The AI's page tool: who or where, and what to say, however it was said (叫卓羲… before the rules knew
 * names without an account). `to`: a person, a room, or "everyone"; a name HomeHub doesn't know is
 * called on every speaker, as "tell Grandma to…" is.
 */
export async function runPageTool(args: Record<string, unknown>, who: string, lang: Lang): Promise<PageAnswer | { error: string }> {
  const message = typeof args.message === 'string' ? args.message.trim().slice(0, 200) : '';
  if (!message) return { error: 'message is required: what to say' };
  const said = typeof args.to === 'string' ? args.to.trim().slice(0, 60) : '';
  let to: PageTarget;
  if (!said || EVERYONE.test(clean(said))) to = { kind: 'everyone' };
  else {
    const found = targetAtStart(said);
    to = found && !found.after.trim() ? found.to : { kind: 'everyone', name: /^[a-z]/.test(said) ? said[0].toUpperCase() + said.slice(1) : said };
  }
  return runPageAsk({ op: 'page', to, message, lang }, who);
}

async function runPageAsk(ask: PageAsk, who: string): Promise<PageAnswer> {
  const { lang } = ask;
  const me = nameOf(who);
  const action = (args: Record<string, unknown>, result: Record<string, unknown>): ActionTaken => ({ tool: 'page', args, result });

  if (ask.op === 'reply') {
    if (!lastPage || Date.now() - lastPage.at > REPLY_WITHIN_MS) return { response: SAY.noReply(lang), actions: [], lang };
    // Only a signed-in replier is named: from a voice speaker, whoever answered isn't known, so it isn't
    // put in the paged person's mouth.
    const from = me.name ?? SAY.someone(lang);
    const spoken = SAYS[lang](nameIn(lang, me.id, me.name) ?? SAY.someone(lang), ask.message);
    if (lastPage.fromUserId !== null && lastPage.fromUserId !== me.id) {
      sendPushToUsers([lastPage.fromUserId], SAY.replyFrom(lang, from), ask.message, { url: '/chat' });
    }
    // Paged from a voice speaker: the answer is said back on the speakers.
    if (lastPage.fromVoice) { const c = chosen([], null, []); deliver(spoken, lang, [], c.voice); }
    const to = lastPage.fromName ?? SAY.someone(lang);
    logger.info({ from, to, by: who }, 'Page reply');
    return { response: SAY.replied(lang, to), actions: [action({ reply: ask.message }, { success: true, to })], lang };
  }

  let sonos: Speaker[] = [];
  let voice: string[] | null = null;
  let cast: CastSpeaker[] = [];
  let label: string;
  let spoken: string;
  const push: number[] = [];
  // Who it's from, as the speakers say it: in Chinese when the page is (nameIn).
  const fromSaid = nameIn(lang, me.id, me.name);
  if (ask.to.kind === 'room') {
    const s = speakerForRoom(ask.to.said, undefined, true);
    sonos = s ? [s] : [];
    voice = voiceSpeakersIn(ask.to.said);
    cast = castForPage(ask.to.said);
    if (!sonos.length && !voice.length && !cast.length) return { response: SAY.noRoom(lang, ask.to.said), actions: [], lang };
    label = s?.alias ?? voice[0] ?? cast[0].name;
    spoken = SAYS[lang](fromSaid, ask.message);
  } else {
    // Everyone, or a person: where they are isn't known, so every speaker says it, Google ones too.
    sonos = speakerRows();
    cast = castForPage();
    if (ask.to.kind === 'person') {
      label = ask.to.name;
      spoken = SAYS[lang](fromSaid, ask.message, nameIn(lang, ask.to.id, ask.to.name) ?? ask.to.name);
      if (ask.to.id !== me.id) push.push(ask.to.id);
    } else if (ask.to.name) {
      label = ask.to.name;
      spoken = SAYS[lang](fromSaid, ask.message, ask.to.name);
    } else {
      label = say('page.everyone', lang);
      spoken = SAYS[lang](fromSaid, ask.message);
    }
  }
  // Only the speakers chosen for pages, and not those in their quiet hours (Settings → Voice control).
  const pick = chosen(sonos, voice, cast);
  const google = pick.cast.length ? await googleFor(pick.cast) : { say: [], busy: [] };
  const where = deliver(spoken, lang, pick.sonos, pick.voice, google.say);
  // Their phone only when it can be told: one with HomeHub notifications on.
  let note = '';
  if (push.length && ask.to.kind === 'person') {
    if (hasPhone(push[0])) {
      sendPushToUsers(push, SAY.messageFrom(lang, me.name ?? SAY.someone(lang)), ask.message, { url: '/chat' });
      where.push(SAY.phone(lang, ask.to.name));
    } else note = SAY.noPhone(lang, ask.to.name);
  }
  if (pick.quiet.length) note += say('page.quiet', lang, { names: pick.quiet.join(lang === 'en' ? ', ' : '、') });
  // A Google speaker playing music is left alone, and said so: 「Brenden's Speaker」 is playing something.
  if (google.busy.length) note += say('page.google_busy', lang, { names: google.busy.map((g) => g.name).join(lang === 'en' ? ', ' : '、') });
  if (!where.length) return { response: SAY.nowhere(lang) + note, actions: [action({ to: label }, { error: 'nowhere to say it' })], lang };
  lastPage = { fromUserId: me.id, fromVoice: who === 'voice', fromName: me.name, to: label, lang, at: Date.now() };
  logger.info({ to: label, where, by: who }, 'Page');
  return { response: SAY.paging(lang, where, ask.message) + note, actions: [action({ to: label }, { success: true, alias: label })], lang };
}
