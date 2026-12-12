/**
 * Music in Chat, through Siri and to a voice speaker, in English, Cantonese, Mandarin and Vietnamese:
 * "play Good Riddance by Green Day in the kitchen", 喺廚房播陳奕迅嘅歌, 播放周杰伦的专辑, "phát bài Diễm Xưa",
 * and "next song", "louder", "volume 30", "pause the music", 下一首, 大聲啲, "bài tiếp theo".
 *
 * What to play is looked for in this order: the household's Sonos Favorites and Sonos playlists, then the
 * asker's own Spotify playlists and saved albums, then a Spotify search (with the asker's Spotify, or
 * else anyone's in the household who connected it: a search only reads). It plays through Sonos with the
 * Spotify account Sonos already has, as the Music page does, and says what it chose.
 *
 * Only these words are taken: "turn on the kitchen Sonos" stays a device command (power.ts), which
 * carries on with what the speaker last played.
 */
import { joinAnd, say } from '../messages/say';
import { chineseLang, hasVietnamese, packOf } from '../language/lang';
import { getDb } from '../db';
import { logger } from '../logger';
import { fold, hasChinese } from './native-commands';
import { asHeard } from './heard';
import { userIdOf } from './help';
import { nameIn, type Lang } from './confirm';
import { nameIn as roomIn } from './indoor';
import type { ActionTaken } from './nlp.service';
import { leaderFor, playChoice } from '../drivers/SonosDriver';
import { SonosError, pause, play, queueEnd, setVolume, skip, soap, stepGroupVolume, stepVolume } from '../sonos/protocol';
import { libraryOf, parseSpotifyLink, type Playable } from '../sonos/music';
import { setPlayOn, soundSystem } from '../sonos/system';
import { playSpotifyOn } from '../sonos/play';
import { noteRecent } from '../sonos/recent';
import { clientId, connection, library, search, SpotifyError, type SpotifyItem } from '../spotify/spotify';
import { connectControl, connectDevices, connectNowPlaying, connectPlay, type ConnectDevice, type ConnectItem } from '../spotify/connect';
import { noteState } from '../kasa/device.cache';
import { emitDeviceState } from '../socket';
import { isProtectedDevice } from '../devices/power';
import { offerChoices } from './offers';

export type MusicKind = 'track' | 'album' | 'playlist' | 'artist';
type Control = 'resume' | 'pause' | 'next' | 'previous' | 'louder' | 'quieter' | 'restart';
export type MusicAsk =
  | { op: 'play'; what: string; kind?: MusicKind; by?: string; room?: string; lang: Lang }
  | { op: Control; room?: string; lang: Lang }
  | { op: 'volume'; level: number; room?: string; lang: Lang };

export interface MusicAnswer {
  response: string; actions: ActionTaken[]; lang: Lang;
  /** It asked which speaker: the room said next plays it (runMusicRoomAnswer). A voice speaker listens for it. */
  listen?: true;
}

/** One press of "louder" or "quieter": a bigger step than the remote's, as it's said once. */
export const SAID_STEP = 8;

// ── Reading what was said ───────────────────────────────────────

const END = /[\s.!?。！？,，]+$/;

const CN_DIGIT: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 兩: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

/** 30, 三十, 三十五, 一百: a volume as said in Chinese. Null for anything else. */
export function chineseNumber(s: string): number | null {
  if (/^\d{1,3}$/.test(s)) return Number(s);
  if (s === '一百' || s === '百') return 100;
  const m = /^([一二兩两三四五六七八九])?十([一二三四五六七八九])?$/.exec(s);
  if (m) return (m[1] ? CN_DIGIT[m[1]] : 1) * 10 + (m[2] ? CN_DIGIT[m[2]] : 0);
  return s.length === 1 && s in CN_DIGIT ? CN_DIGIT[s] : null;
}

const EN_CONTROLS: [RegExp, Control][] = [
  [/^(?:restart|replay|start (?:it )?over|restart (?:the |this )?(?:song|track)|replay (?:the |this )?(?:song|track)|start (?:the |this )?(?:song|track) (?:over|again)|play (?:it|this|that|this song|that song|the song) (?:again|from the (?:beginning|start|top))|(?:go )?back to the (?:beginning|start) of (?:the |this )?(?:song|track))$/, 'restart'],
  // "Next one", "skip it", "go to the next song" (2026-12-11: only "next song" and "skip" were read).
  [/^(?:skip|next|next (?:song|track|one)|next one|skip (?:it|this|that)|skip (?:this |that |the )?(?:song|track|one)|(?:play|skip to|go to|move to|jump to|on to) the next(?: (?:song|track|one))?|next (?:song|track|one)? ?please|play (?:the )?next(?: (?:song|track|one))?)$/, 'next'],
  // "Go back to the previous song", "rewind to the last song", "play the song before": not a song called that.
  [/^(?:previous|previous (?:song|track|one)|last song|(?:go )?back (?:a|one) (?:song|track)|go back one|(?:play )?the (?:previous|last) (?:song|track|one)(?: again)?|play (?:the )?previous(?: (?:song|track|one))?|play the (?:song|track|one) before(?: this(?: one)?)?|(?:go|skip|jump|rewind|move)(?: back)? to the (?:previous|last) (?:song|track|one)|rewind back to the (?:previous|last) (?:song|track|one)|go back to the (?:song|track|one) before|back to the (?:previous|last) (?:song|track|one))$/, 'previous'],
  [/^(?:louder|a (?:bit|little) louder|make it louder|volume up|turn (?:it|the music|the volume|the sound) up|turn up (?:the )?(?:music|volume|sound))$/, 'louder'],
  [/^(?:quieter|softer|a (?:bit|little) (?:quieter|softer)|make it (?:quieter|softer)|volume down|turn (?:it|the music|the volume|the sound) down|turn down (?:the )?(?:music|volume|sound))$/, 'quieter'],
  [/^(?:pause|pause (?:the |this )?(?:music|song)|stop (?:the |this )?(?:music|song)|turn off the music)$/, 'pause'],
  [/^(?:resume|unpause|resume (?:the )?music|continue (?:the )?music|play (?:the |some )?music|play|turn on the music|keep playing)$/, 'resume'],
];

const ZH_CONTROLS: [RegExp, Control][] = [
  [/^(?:重新播(?:放)?|重播|由頭(?:再)?播|從頭(?:再)?播(?:放)?|从头(?:再)?播(?:放)?|再播(?:一次|一遍|多次)|播多(?:一)?次)(?:呢首|這首|这首|首)?(?:歌)?$/, 'restart'],
  // 轉歌, 換歌, 切歌, 跳去下一首, 聽下一首 too (2026-12-11).
  [/^(?:下一首|下首|播下一首|播放下一首|(?:聽|听|放)下一首|跳(?:去|到)?下一首|跳(?:過|过)(?:呢首|這首|这首)?(?:歌)?|(?:換|换|轉|转)(?:下)?一首|(?:換|换|轉|转|切)歌)(?:歌)?$/, 'next'],
  // 播返上一首, 翻上一首, 再聽上一首: back a song, not a song called 上一首.
  [/^(?:上一首|上首|(?:播|放|聽|听)(?:放)?(?:返|番|回)?上一首|播放上一首|(?:返|翻|番|回到?|返轉頭|返转头)(?:去)?(?:聽|听|播)?上一首|再(?:聽|听|播)(?:返|番|一次)?上一首)(?:歌)?$/, 'previous'],
  [/^(?:大聲|大声|較大聲|校大聲|調大聲|调大声|(?:聲|声)音?大|音量大|调大(?:音量|声音)?|調大(?:音量|聲音)?)(?:一)?(?:啲|點|点|些)?$/, 'louder'],
  [/^(?:細聲|细声|小聲|小声|較細聲|校細聲|調細聲|调小声|(?:聲|声)音?(?:細|细|小)|音量(?:細|细|小)|调小(?:音量|声音)?|調小(?:音量|聲音)?)(?:一)?(?:啲|點|点|些)?$/, 'quieter'],
  [/^(?:暫停|暂停)(?:播放)?(?:音樂|音乐|啲歌|首歌|歌)?$|^(?:停|停止|熄|關|关)(?:咗|掉)?(?:啲|嘅)?(?:音樂|音乐|歌)$/, 'pause'],
  // 開音樂, as 熄音樂 pauses it (missed by voice, 2026-12-01).
  [/^(?:繼續|继续)(?:播|播放)?(?:音樂|音乐|歌)?$|^播(?:返)?(?:啲)?(?:音樂|音乐|歌)$|^(?:開|开|打開|打开)(?:返|番)?(?:啲)?(?:音樂|音乐)$/, 'resume'],
];

const VI_CONTROLS: [RegExp, Control][] = [
  [/^(?:phat lai(?: bai nay)?(?: tu dau)?|nghe lai(?: bai nay)?(?: tu dau)?|phat tu dau)$/, 'restart'],
  // "Bài kế tiếp", "qua bài", "nghe bài tiếp" too (2026-12-11).
  [/^(?:bai (?:tiep|ke)(?: theo| tiep)?|bai sau|(?:chuyen|qua|sang|doi) bai(?: (?:khac|tiep|ke|sau))?|bo qua bai(?: nay)?|(?:nghe|phat|mo|cho) bai (?:tiep|ke|sau)(?: theo| tiep)?)$/, 'next'],
  // "Lùi bài", "bài lúc nãy", "phát bài trước": back a song, not a song called that.
  [/^(?:bai (?:truoc|luc nay|hoi nay|vua roi)|lui (?:lai )?bai(?: truoc)?|(?:quay|tro|phat|nghe|mo) lai bai (?:truoc|luc nay|hoi nay|vua roi)|(?:nghe|phat|mo|cho) bai (?:truoc|luc nay|hoi nay|vua roi)|quay ve bai truoc)$/, 'previous'],
  [/^(?:to len|to hon|tang am luong|van to(?: len)?|mo to(?: len)?)$/, 'louder'],
  [/^(?:nho lai|nho hon|giam am luong|van nho(?: lai)?)$/, 'quieter'],
  [/^(?:tam dung(?: nhac)?|dung nhac|tat nhac)$/, 'pause'],
  [/^(?:tiep tuc(?: phat)?(?: nhac)?|phat tiep|mo nhac|bat nhac|phat nhac)$/, 'resume'],
];

/** "play the album Dookie", "Dookie album", "songs by Green Day", "Good Riddance by Green Day". */
function englishWhat(raw: string): { what: string; kind?: MusicKind; by?: string } | null {
  let w = raw.trim().replace(/^(?:me\s+)?/, '');
  // "Can you play a playlist?", "an album by voice": asking what HomeHub can do, not naming one.
  if (/^(?:a|an|any|one|my)\s+(?:songs?|tracks?|albums?|playlists?|artists?|music)(?:\s+(?:by voice|in chat|through chat|with (?:siri|chat|my voice)))?[\s?]*$/i.test(w)) return null;
  let m: RegExpExecArray | null;
  // "a playlist called Chill", "the song named Yellow"
  if ((m = /^(?:a|an|the|my)\s+(song|track|album|playlist)\s+(?:called|named)\s+(.+)$/i.exec(w))) {
    const kind = (m[1].toLowerCase() === 'song' ? 'track' : m[1].toLowerCase()) as MusicKind;
    return kind === 'playlist' ? { what: m[2], kind } : withBy(m[2], kind);
  }
  if ((m = /^(?:some\s+)?(?:songs|music|tracks)\s+(?:by|from)\s+(.+)$/.exec(w)) || (m = /^some\s+(.+)$/.exec(w))) return { what: m[1], kind: 'artist' };
  if ((m = /^(?:the\s+)?album\s+(.+)$/.exec(w)) || (m = /^(?:the\s+)?(.+?)\s+album$/.exec(w))) { w = m[1]; return withBy(w, 'album'); }
  if ((m = /^(?:the\s+|my\s+)?playlist\s+(.+)$/.exec(w)) || (m = /^(?:the\s+|my\s+)?(.+?)\s+playlist$/.exec(w))) return { what: m[1], kind: 'playlist' };
  if ((m = /^(?:the\s+)?(?:song|track)\s+(.+)$/.exec(w))) return withBy(m[1], 'track');
  return withBy(w);
}

/** Nothing named: "a", "something", "it". */
const NAMES_NOTHING = /^(?:a|an|any|one|some|something|anything|it|that|this)$/;

function withBy(w: string, kind?: MusicKind): { what: string; kind?: MusicKind; by?: string } {
  const m = /^(.+?)\s+by\s+(.+)$/.exec(w);
  return m ? { what: m[1], by: m[2], ...(kind ? { kind } : {}) } : { what: w, ...(kind ? { kind } : {}) };
}

/** 陳奕迅嘅歌, 首十年, 陳奕迅嘅十年, 周杰伦的专辑范特西, 歌單 Chill. */
function chineseWhat(raw: string): { what: string; kind?: MusicKind; by?: string } | null {
  let w = raw.replace(/^(?:吓|下|一下|首|一首|隻|只|張|张|一張|一张|啲|些|點|点)/, '').trim();
  let kind: MusicKind | undefined;
  if (/專輯|专辑|大碟|唱片|album/i.test(w)) { kind = 'album'; w = w.replace(/(?:嘅|的)?(?:專輯|专辑|大碟|唱片|album)/i, ' '); }
  else if (/歌單|歌单|播放清單|播放清单|播放列表|playlist/i.test(w)) { kind = 'playlist'; w = w.replace(/(?:嘅|的)?(?:歌單|歌单|播放清單|播放清单|播放列表|playlist)/i, ' '); }
  w = w.replace(/\s+/g, ' ').trim();
  let m: RegExpExecArray | null;
  if (!kind && (m = /^(.+?)(?:嘅|的)(?:歌|音樂|音乐|嘢)$/.exec(w))) return { what: m[1].trim(), kind: 'artist' };
  // An artist is two characters or more: 真的愛你 is one title, not 愛你 by 真 (2026-12-03).
  if ((m = /^(.{2,}?)(?:唱)?(?:嘅|的)(.+)$/.exec(w))) return { what: m[2].trim(), by: m[1].trim(), ...(kind ? { kind } : {}) };
  if (!w || /^(?:歌|音樂|音乐)$/.test(w)) return null;
  return { what: w, ...(kind ? { kind } : { kind: /^(?:首|一首)/.test(raw) ? 'track' : undefined }) };
}

/** "bài Diễm Xưa", "nhạc Trịnh Công Sơn", "album Dookie", "playlist Chill", "Diễm Xưa của Khánh Ly". */
function vietnameseWhat(raw: string): { what: string; kind?: MusicKind; by?: string } {
  let m: RegExpExecArray | null;
  let w = raw.trim();
  let kind: MusicKind | undefined;
  if ((m = /^(?:bài hát|bài)\s+(.+)$/i.exec(w))) { kind = 'track'; w = m[1]; }
  else if ((m = /^album\s+(.+)$/i.exec(w))) { kind = 'album'; w = m[1]; }
  else if ((m = /^(?:playlist|danh sách phát)\s+(.+)$/i.exec(w))) { kind = 'playlist'; w = m[1]; }
  else if ((m = /^nhạc\s+(?:của\s+)?(.+)$/i.exec(w))) return { what: m[1], kind: 'artist' };
  if ((m = /^(.+?)\s+(?:của|do)\s+(.+?)(?:\s+hát|\s+trình bày)?$/i.exec(w))) return { what: m[1], by: m[2], ...(kind ? { kind } : {}) };
  return { what: w, ...(kind ? { kind } : {}) };
}

/**
 * A room's name at the end of what was said, the shortest that is one (廚房 of 唱李克勤總有你鼓勵廚房), so a song's
 * own words aren't taken: a room HomeHub knows by its word (ROOM_WORDS).
 */
function roomAtEnd(said: string): { room: string; rest: string } | null {
  for (let k = 2; k <= 8 && k < said.length; k++) {
    const c = said.slice(-k), w = fold(c).trim();
    if (ROOM_WORDS.some(([re]) => new RegExp(`^(?:${re.source})$`).test(w))) {
      return { room: c, rest: said.slice(0, -k) };
    }
  }
  return null;
}

/**
 * What the message asks of the music, if anything. `room` is as said; it's checked against the speakers
 * later. rooms: false reads "play Live in Berlin" as all one title, for when Berlin isn't a speaker.
 */
export function readMusic(text: string, rooms = true): MusicAsk | null {
  const t = text.trim().replace(END, '');
  if (!t || t.length > 200) return null;

  if (hasChinese(t)) {
    // Cantonese or Mandarin: one rule everywhere (language/lang.ts).
    const lang: Lang = chineseLang(t);
    let s = t.replace(/^(?:唔該|唔该|請|请|幫我|帮我|麻煩你?|麻烦你?)/, '').replace(/(?:吖|啦|呀|吧|唔該|唔该|謝謝|谢谢)$/, '').trim();
    let room: string | undefined;
    let m = !rooms ? null : /^(?:喺|在|去)(.+?)(?:度|那里|那裡|這裡|这里|呢度)?(?=播|放|唱|槍|枪|下一首|上一首|大|細|细|小|暫停|暂停|停|繼續|继续|音量)/.exec(s);
    if (m) { room = m[1]; s = s.slice(m[0].length); }
    m = !rooms ? null : /(.+?)(?:喺|在)([^喺在]+?)(?:度|播|播放|那里|這裡|这里)?$/.exec(s);
    if (!room && m && /^(?:播|放|唱|槍|枪|下一首|上一首|大|細|细|小|暫停|暂停|停|繼續|继续|音量)/.test(m[1])) { room = m[2]; s = m[1]; }
    // What first, then where, with 播 last: 沉默是金喺廚房播 (2026-12-03). Only with 喺 or 在 and 播 at the end,
    // so a song's own words can't be read as a room.
    m = !rooms || room ? null : /^(.+?)(?:喺|在)([^喺在]{1,12}?)(?:度|嗰度|那里|那裡)?(?:播放|播)$/.exec(s);
    if (m && !/^(?:播|放|唱|槍|枪)/.test(m[1])) { room = m[2]; s = `播${m[1]}`; }
    // The room first, with no 喺: 廚房喇叭唱沉默是金, 廚房播歌. Only a speaker word (喇叭, 音響) or a room with
    // a speaker, so a song can't be cut in two.
    m = !rooms || room ? null : /^(.{1,12}?)(?=播放|播|唱(?!片)|槍|枪|放(?:首|一首|張|张|啲|些)|下一首|上一首|暫停|暂停|繼續|继续|音量)/.exec(s);
    if (m && (/(?:喇叭|音響|音响|揚聲器|扬声器|sonos|speaker)$/i.test(m[1].trim()) || speakerForRoom(m[1].trim()))) { room = m[1].trim(); s = s.slice(m[0].length); }
    // The room last, with no 喺, named by its speaker word: 唱李克勤總有你鼓勵廚房喇叭 (2026-12-08). Only with 喇叭 or
    // the like, which no song's title ends in.
    m = !rooms || room ? null : /^((?:播放|播|唱(?!片)|槍|枪|放).+?)(喇叭|音響|音响|揚聲器|扬声器|sonos|speaker)(?:度|嗰度)?$/i.exec(s);
    const before = m ? roomAtEnd(m[1].replace(/(?:喺|在)$/, '')) : null;
    if (m && before) { room = `${before.room}${m[2]}`; s = before.rest.replace(/(?:喺|在)$/, ''); }
    s = s.trim();
    for (const [re, op] of ZH_CONTROLS) if (re.test(s)) return { op, lang, ...(room ? { room } : {}) };
    const vol = /^(?:音量|聲量|声量|(?:聲|声)音)(?:調|调|較|校|設|设|開|开)?(?:到|成|做|去)?(\d{1,3}|[一二兩两三四五六七八九十百〇零]+)(?:度|%)?$/.exec(s);
    if (vol) {
      const level = chineseNumber(vol[1]);
      if (level !== null && level <= 100) return { op: 'volume', level, lang, ...(room ? { room } : {}) };
    }
    // 播 or 播放 anything; 放 only with what's played after it (放水 isn't music). 唱 ("sing") too, as
    // people ask for a song: 唱沉默是金. The voice speaker often hears 唱 as 槍 (cheung3, coeng1), and
    // nothing else HomeHub does starts with 槍, so that's taken as 唱 (2026-12-01). Not 唱片 (a record).
    m = /^(?:播放|播|唱(?!片)|槍|枪)(.+)$/.exec(s) ?? /^放((?:首|一首|張|张|啲|些|吓|下)?.+?(?:嘅|的)?(?:歌|專輯|专辑|歌單|歌单).*|(?:首|一首|張|张).+)$/.exec(s);
    if (!m) return null;
    const what = chineseWhat(m[1]);
    if (!what) return { op: 'resume', lang, ...(room ? { room } : {}) };
    return { op: 'play', ...what, lang, ...(room ? { room } : {}) };
  }

  // Vietnamese by its own letters (language/lang.ts), or a Vietnamese control said whole ("qua bài" has only à,
  // which French and English names have too: "play Beyoncé" stays English).
  const folded = fold(t).replace(/\s+/g, ' ').trim().toLowerCase();
  const vi = hasVietnamese(t, true) || /^(?:phat|bai|nhac)\b/i.test(t) || VI_CONTROLS.some(([re]) => re.test(folded));
  if (vi) {
    let s = t.replace(/^(?:làm ơn|hãy|cho tôi|cho mình)\s+/i, '').replace(/\s+(?:đi|nhé|nha|giùm|giúp tôi)$/i, '');
    let room: string | undefined;
    // The room first: "ở bếp phát nhạc jazz", "trong phòng khách, tạm dừng nhạc" (2026-12-03).
    const lead = !rooms ? null : /^(?:ở|trong|tại|trên)\s+(.+?)\s*,?\s+(?=(?:phát|cho nghe|nghe|mở|bật|tạm dừng|dừng|tắt|tiếp tục|bài|to|nhỏ|giảm|tăng|vặn|âm lượng|quay lại|chuyển|qua|bỏ qua)(?:\s|$))/i.exec(s);
    if (lead) { room = lead[1]; s = s.slice(lead[0].length); }
    const r = !rooms || room ? null : /\s+(?:ở|trong|tại|trên)\s+(.+)$/i.exec(s);
    if (r) { room = r[1]; s = s.slice(0, r.index); }
    const f = fold(s).replace(/\s+/g, ' ').trim();
    for (const [re, op] of VI_CONTROLS) if (re.test(f)) return { op, lang: 'vi', ...(room ? { room } : {}) };
    const vol = /^am luong(?: len| xuong)?\s+(\d{1,3})$/.exec(f);
    if (vol && Number(vol[1]) <= 100) return { op: 'volume', level: Number(vol[1]), lang: 'vi', ...(room ? { room } : {}) };
    // Phát anything; mở or bật only with bài, nhạc, album or playlist after it (bật đèn is a light).
    const m = /^(?:phát|cho nghe|nghe)\s+(.+)$/i.exec(s) ?? /^(?:mở|bật)\s+((?:bài hát|bài|nhạc|album|playlist|danh sách phát)\s+.+)$/i.exec(s);
    if (!m) return null;
    return { op: 'play', ...vietnameseWhat(m[1]), lang: 'vi', ...(room ? { room } : {}) };
  }

  let s = t.toLowerCase()
    .replace(/^(?:(?:hey|ok|okay)\s+)?(?:homehub[,\s]+)?/, '')
    .replace(/^(?:please\s+|can you\s+|could you\s+|would you\s+)/, '')
    .replace(/\s+please$/, '').trim();
  // The room first: "in the kitchen, play jazz", "on the kitchen speaker play jazz", "kitchen sonos: pause",
  // "kitchen play jazz" (2026-12-03). Without in, on, at or through, only a name that's just one speaker's
  // room, so "Hotel California play" or a light command isn't taken. The rest is then read as said, with no
  // room after it: "in the living room play Live in Berlin" plays all of Live in Berlin.
  const lead = !rooms ? null : /^(?:(in|on|at|through)\s+)?(?:the\s+)?(.+?)(?:\s+(?:sonos|speakers?))?\s*[,:]?\s+(?=(?:play|put on|start playing|listen to|pause|stop|resume|unpause|skip|next|previous|restart|replay|louder|quieter|softer|volume|turn (?:it|the music|the volume|the sound) (?:up|down)|turn (?:up|down) the)\b)/.exec(s);
  const leadRoom = lead && !/^(?:play|turn|switch|set|please)\b/.test(lead[2]) && (lead[1] || speakerForRoom(lead[2], undefined, true)) ? lead[2] : null;
  if (lead && leadRoom) s = s.slice(lead[0].length);
  // Not the "on" of "turn on the music": that read "music" as a room, and the command was missed (2026-12-01).
  const r = !rooms || leadRoom ? null : /(?<!^(?:turn|switch))\s+(?:in|on|at|through)\s+(?:the\s+)?(.+?)(?:\s+(?:sonos|speakers?))?$/.exec(s);
  const roomSaid = leadRoom ?? r?.[1];
  const roomless = r ? s.slice(0, r.index) : s;
  for (const [re, op] of EN_CONTROLS) if (re.test(roomless)) return { op, lang: 'en', ...(roomSaid ? { room: roomSaid } : {}) };
  // "Pause Google Home", "resume the echo", "skip the kitchen sonos": only a speaker's name, so "stop the
  // dishwasher" stays a device command.
  const named = !rooms || r ? null : /^(pause|stop|resume|unpause|skip)\s+(?:the\s+)?((?:google|nest|echo|alexa|amazon)\b.*|.+?\s+(?:sonos|speaker|display))$/.exec(s);
  if (named) return { op: named[1] === 'skip' ? 'next' : /^(?:resume|unpause)$/.test(named[1]) ? 'resume' : 'pause', lang: 'en', room: named[2].replace(/\s+(?:sonos|speaker)$/, '') };
  const vol = /^(?:set\s+|turn\s+)?(?:the\s+)?volume\s+(?:to\s+|at\s+)?(\d{1,3})(?:\s*%|\s+percent)?$/.exec(roomless);
  if (vol && Number(vol[1]) <= 100) return { op: 'volume', level: Number(vol[1]), lang: 'en', ...(roomSaid ? { room: roomSaid } : {}) };
  const m = /^(?:play|put on|start playing|listen to)\s+(.+)$/.exec(s);
  if (!m) return null;
  // Keep the original spelling of what's asked for, for the search and the answer.
  const original = text.trim().replace(END, '');
  // After a room said first, the words come at the end ("kitchen play Kitchen Sink" plays Kitchen Sink).
  const at = leadRoom ? original.toLowerCase().lastIndexOf(m[1]) : original.toLowerCase().indexOf(m[1]);
  const asked = at >= 0 ? original.slice(at, at + m[1].length) : m[1];
  if (r) {
    const inRoom = new RegExp(`\\s+(?:in|on|at|through)\\s+(?:the\\s+)?${escapeRe(r[1])}(?:\\s+(?:sonos|speakers?))?$`, 'i');
    const what = englishWhat(asked.replace(inRoom, ''));
    return what && !NAMES_NOTHING.test(what.what.toLowerCase()) ? { op: 'play', ...what, lang: 'en', room: r[1] } : null;
  }
  const what = englishWhat(asked);
  return what && !NAMES_NOTHING.test(what.what.toLowerCase()) ? { op: 'play', ...what, lang: 'en', ...(leadRoom ? { room: leadRoom } : {}) } : null;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ── Which speaker ───────────────────────────────────────────────

export interface Speaker { id: number; alias: string; ip: string; room: string | null; nicknames: string | null; driver_config: string | null; is_protected: number; driver_type: string }

/** Every Sonos speaker, protected ones too (so one asked for by name is refused, not mistaken for another). */
function allSpeakers(): Speaker[] {
  return getDb().prepare("SELECT id, alias, ip, room, nicknames, driver_config, is_protected, driver_type FROM devices WHERE driver_type = 'sonos' ORDER BY alias").all() as Speaker[];
}

/** The speakers Chat and voice may play and pause: a protected one only from its card, as with any device. */
export const speakerRows = (): Speaker[] => allSpeakers().filter((s) => !isProtectedDevice(s));

const configOf = (s: Speaker): Record<string, unknown> | undefined => { try { return s.driver_config ? JSON.parse(s.driver_config) : undefined; } catch { return undefined; } };

// Rooms said in Chinese or Vietnamese, for speakers named in English ("Kitchen & Patio Sonos").
const ROOM_WORDS: [RegExp, string[]][] = [
  [/廚房|厨房|bep/, ['kitchen']],
  [/客廳|客厅|大廳|大厅|phong khach/, ['living', 'family', 'lounge']],
  [/主人房|主卧|主臥|master/, ['master']],
  [/睡房|卧室|臥室|房間|房间|phong ngu/, ['bedroom', 'master']],
  [/浴室|洗手間|洗手间|厠所|厕所|phong tam|nha tam/, ['bath']],
  [/書房|书房|文房|辦公室|办公室|phong lam viec/, ['office', 'study']],
  [/飯廳|饭厅|餐廳|餐厅|phong an/, ['dining']],
  [/後院|后院|花園|花园|露台|patio|san sau|san vuon/, ['patio', 'garden', 'yard', 'deck']],
  [/車房|车库|garage/, ['garage']],
  [/地庫|地下室|basement|tang ham/, ['basement']],
];

/**
 * The speaker a room was said for: by its name, room or nickname. Null when none, or more than one.
 * strict: the words must be only a room, not a room with more after it (a page's "kitchen dinner is ready").
 */
export function speakerForRoom(said: string, rows: Speaker[] = speakerRows(), strict = false): Speaker | null {
  const w = fold(said).replace(/\b(?:the|sonos|speakers?|loa)\b|喇叭|音箱|部|個|个|度/g, ' ').replace(/\s+/g, ' ').trim();
  if (!w) return null;
  const words = ROOM_WORDS.filter(([re]) => (strict ? new RegExp(`^(?:${re.source})$`) : re).test(w)).flatMap(([, en]) => en);
  const hits = rows.filter((r) => {
    let nick: unknown = [];
    try { nick = JSON.parse(r.nicknames ?? '[]'); } catch { /* none */ }
    const names = [r.alias, r.room ?? '', ...(Array.isArray(nick) ? nick.filter((n): n is string => typeof n === 'string') : [])]
      .map((n) => fold(n).replace(/\s+/g, ' ').trim()).filter(Boolean);
    return names.some((n) => n.includes(w) || (!strict && w.length >= 4 && w.includes(n)) || words.some((x) => n.includes(x)));
  });
  return hits.length === 1 ? hits[0] : null;
}

/** The Sonos speaker playing now, if any. */
async function sonosPlaying(rows: Speaker[]): Promise<Speaker | null> {
  if (!rows.length) return null;
  try {
    const playing = (await soundSystem()).groups.find((g) => g.playing);
    return playing ? rows.find((r) => r.id === playing.deviceId) ?? null : null;
  } catch { return null; }
}

/** A room said with a speaker word: 文房喇叭, 书房音箱, "the office speaker", "loa phòng khách". */
const SPEAKER_SAID = /喇叭|音箱|音響|音响|\bspeakers?$|^loa\b/i;

/**
 * A speaker as the language asked names it, for "which speaker?": its room (廚房, 主人房), else its
 * nickname in that language, else its own name. In English, its own name.
 */
export function speakerIn(lang: Lang, r: Speaker): string {
  if (lang === 'en') return r.alias;
  const room = roomIn(lang, { id: r.id, alias: r.alias, room: r.room });
  return /[^\x00-\x7f]/.test(room) ? room : nameIn(r, lang, '');
}

/** A Spotify speaker as the language asked names it: the room in its name (Office Display: 書房), else its name. */
function connectIn(lang: Lang, name: string): string {
  if (lang === 'en') return name;
  const room = roomIn(lang, { id: 0, alias: name, room: null });
  return /[^\x00-\x7f]/.test(room) ? room : name;
}

/** Where music goes with no room said: what's playing, else the only speaker. Null to ask which. */
async function speakerByDefault(): Promise<Speaker | null> {
  const rows = speakerRows();
  if (rows.length === 1) return rows[0];
  try {
    const playing = (await soundSystem()).groups.find((g) => g.playing);
    if (playing) return rows.find((r) => r.id === playing.deviceId) ?? null;
  } catch { /* unreachable: ask */ }
  return null;
}

// ── Spotify's own speakers (Google, Echo) ───────────────────────

/**
 * The Spotify speaker a room or name was said for: "office", "the Office Display", "echo", "alexa",
 * "google", 書房. Null when none fits, or more than one.
 */
export function connectForRoom(said: string, devices: ConnectDevice[]): ConnectDevice | null {
  const w = fold(said).replace(/\b(?:the|my|speakers?|loa)\b|喇叭|音箱|部|個|个|度/g, ' ').replace(/\s+/g, ' ').trim();
  if (!w) return null;
  const words = ROOM_WORDS.filter(([re]) => re.test(w)).flatMap(([, en]) => en);
  // "Google Home", "the Nest Hub Max", "Alexa", "the Echo Dot": the kind of speaker, when there's one of it.
  const brand = /^(?:echo|alexa|amazon)\b/.test(w) ? 'echo' : /^(?:google|nest)\b/.test(w) ? 'google' : null;
  const hits = devices.filter((d) => {
    const n = fold(d.name).replace(/\s+/g, ' ').trim();
    if (brand === 'echo') return /\becho\b/.test(n);
    if (brand === 'google') return d.type.startsWith('Cast');
    return n.includes(w) || words.some((x) => n.includes(x));
  });
  return hits.length === 1 ? hits[0] : null;
}

/** The home's own speakers, as Spotify calls them: an Echo, a Google speaker or display, a TV or a receiver. */
const HOME_SPEAKER = /^(?:Speaker|CastAudio|CastVideo|TV|AVR|STB|AudioDongle)$/;

/**
 * The Spotify speakers that may be used. With someone else's Spotify (the asker has none, or a voice
 * speaker asked), only the home's own speakers: never that person's phone or computer. Never one named
 * like a protected HomeHub device, such as a protected Sonos that Spotify also lists.
 */
function usable(devices: ConnectDevice[], own: boolean): ConnectDevice[] {
  return devices.filter((d) => (own || HOME_SPEAKER.test(d.type)) && !protectedNamed(d.name));
}

type DeviceNames = { alias: string; nicknames: string | null; driver_type: string | null; is_protected: number };

/** Devices' names, folded: each one's name and nicknames ("Kitchen Sonos" also as "Kitchen"). */
function namesOf(rows: DeviceNames[]): string[] {
  return rows.flatMap((r) => {
    let nick: unknown = [];
    try { nick = JSON.parse(r.nicknames ?? '[]'); } catch { /* none */ }
    return [r.alias, r.alias.replace(/\s+sonos$/i, ''), ...(Array.isArray(nick) ? nick.filter((n): n is string => typeof n === 'string') : [])];
  }).map((n) => fold(n).replace(/\s+/g, ' ').trim()).filter((n) => n.length >= 3);
}

function deviceRows(): DeviceNames[] {
  return getDb().prepare('SELECT alias, nicknames, driver_type, is_protected FROM devices').all() as DeviceNames[];
}

/** Every protected device's names (any kind, not only speakers). */
function protectedNames(): string[] {
  return namesOf(deviceRows().filter((r) => isProtectedDevice({ ...r, driver_type: r.driver_type ?? undefined } as never)));
}

/** Either name in the other, loosely, as names are matched elsewhere ("office display" and "Office Display TV"). */
function namedLike(name: string, names: string[]): boolean {
  const w = fold(name).replace(/\b(?:the|my|speakers?|loa)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (w.length < 3) return false;
  return names.some((n) => n.includes(w) || w.includes(n));
}

/** Whether a name, said or Spotify's, could be a protected device. Erring towards refusing. */
function protectedNamed(name: string): boolean {
  return namedLike(name, protectedNames());
}

/**
 * The home's Google and Echo speakers (TVs, receivers) in this person's own Spotify, for the Music page:
 * not their phone or computer, never one named like a protected device, and not a Sonos, which the page
 * plays itself. Whether one is playing, and what, comes with it.
 */
export async function homeSpeakers(userId: number): Promise<{ speakers: ConnectDevice[]; now: { deviceId: string; playing: boolean; item: ConnectItem | null; leftMs?: number } | null }> {
  const [devices, now] = await Promise.all([connectDevices(userId), connectNowPlaying(userId)]);
  // Spotify lists a Sonos by its room's name, exactly: only that, so a "Kitchen Display" stays.
  const sonos = new Set(namesOf(deviceRows().filter((r) => r.driver_type === 'sonos')));
  const speakers = usable(devices, false).filter((d) => !sonos.has(fold(d.name).replace(/\s+/g, ' ').trim())).sort((a, b) => a.name.localeCompare(b.name));
  const here = now && speakers.find((d) => d.id === now.device.id);
  return { speakers, now: here ? { deviceId: here.id, playing: now.playing, item: now.item, ...(now.leftMs !== undefined ? { leftMs: now.leftMs } : {}) } : null };
}

/** The Spotify account and speaker, for a room no Sonos speaker is in. Null when there's none, or no Spotify. */
async function connectFor(room: string, who: string): Promise<{ user: number; device: ConnectDevice } | null> {
  const user = spotifyUser(who);
  if (!user) return null;
  try {
    const device = connectForRoom(room, usable(await connectDevices(user.id), user.own));
    return device ? { user: user.id, device } : null;
  } catch { return null; }
}

/**
 * With no room said and no Sonos playing: what the asker's own Spotify is playing, if it's on one of the
 * home's speakers. Never someone else's Spotify: what they're listening to is theirs.
 */
async function connectPlayingNow(who: string): Promise<{ user: number; device: ConnectDevice } | null> {
  const user = spotifyUser(who);
  if (!user?.own) return null;
  try {
    const now = await connectNowPlaying(user.id);
    if (!now?.playing || !usable([now.device], false).length) return null;
    return { user: user.id, device: now.device };
  } catch { return null; }
}

async function runOnConnect(ask: MusicAsk, on: { user: number; device: ConnectDevice }, who: string): Promise<MusicAnswer> {
  const { lang } = ask;
  const { device } = on;
  try {
    if (ask.op === 'play') {
      const found = await find(ask, null, who);
      if (!found || found === 'no-spotify' || found.from !== 'spotify') return { response: SAY.notFound(lang, ask.what), actions: [action({ what: ask.what }, { error: 'not found' })], lang };
      await connectPlay(on.user, device.id, found.item.uri);
      logger.info({ device: device.name, what: ask.what, chose: found.item.title, by: who }, 'Music started on a Spotify speaker by Chat or voice');
      return { response: SAY.playing(lang, nameOf(found, lang), connectIn(lang, device.name)), actions: [action({ what: ask.what, speaker: device.name }, { success: true, alias: device.name, title: found.item.title })], lang };
    }
    if (ask.op === 'louder' || ask.op === 'quieter') {
      if (device.volume === null) return { response: SAY.failed(lang, 'Spotify can’t change that speaker’s volume.'), actions: [], lang };
      await connectControl(on.user, device.id, 'volume', device.volume + (ask.op === 'louder' ? SAID_STEP : -SAID_STEP));
    } else {
      await connectControl(on.user, device.id, ask.op, ask.op === 'volume' ? ask.level : undefined);
    }
    logger.info({ device: device.name, op: ask.op, by: who }, 'Music control on a Spotify speaker by Chat or voice');
    return {
      response: SAY.done(lang, ask.op, connectIn(lang, device.name), ask.op === 'volume' ? ask.level : undefined),
      actions: [action({ op: ask.op, speaker: device.name }, { success: true, alias: device.name })], lang,
    };
  } catch (err) {
    const why = err instanceof SpotifyError ? err.message : `${device.name} didn’t do that.`;
    logger.warn({ device: device.name, op: ask.op, reason: (err as Error).message }, 'Spotify speaker command failed');
    return { response: SAY.failed(lang, why), actions: [action({ op: ask.op }, { error: why })], lang };
  }
}

// ── What to play ────────────────────────────────────────────────

type Found = { from: 'sonos'; item: Playable } | { from: 'spotify'; item: SpotifyItem };

const clean = (s: string) => fold(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** How well a title fits what was asked: 3 the same, 2 it's in the title, 1 the title is in what was said. */
export function fit(title: string, asked: string): number {
  const a = clean(asked), t = clean(title);
  if (!a || !t) return 0;
  if (t === a) return 3;
  if (t.includes(a) && (a.length >= 3 || hasChinese(a))) return 2;
  if (a.includes(t) && (t.length >= 4 || hasChinese(t))) return 1;
  return 0;
}

const byFits = (note: string | null, by?: string) => !by || fit(note ?? '', by) >= 1 || clean(note ?? '').includes(clean(by));

/** The person whose Spotify searches: the asker, else anyone in the household who connected it. */
function spotifyUser(who: string): { id: number; own: boolean } | null {
  const me = userIdOf(who);
  if (me !== null && connection(me).connected) return { id: me, own: true };
  if (!clientId()) return null;
  const any = getDb().prepare('SELECT user_id FROM spotify_accounts ORDER BY user_id LIMIT 1').get() as { user_id: number } | undefined;
  return any ? { id: any.user_id, own: false } : null;
}

function bestOf(items: SpotifyItem[], ask: { what: string; by?: string }): SpotifyItem | null {
  let best: { item: SpotifyItem; score: number } | null = null;
  for (const item of items) {
    const score = fit(item.title, ask.what) + (ask.by && byFits(item.note, ask.by) ? 1 : 0);
    if (score > (best?.score ?? 0)) best = { item, score };
  }
  return best?.item ?? null;
}

async function find(ask: Extract<MusicAsk, { op: 'play' }>, speaker: Speaker | null, who: string): Promise<Found | null | 'no-spotify'> {
  // 1. Sonos Favorites and playlists, by name (only for a Sonos speaker: a favorite plays only there).
  if (speaker && ask.kind !== 'track') {
    try {
      const lib = await libraryOf(speaker.ip);
      const own = [...lib.favorites, ...lib.playlists]
        .map((item) => ({ item, score: fit(item.title, ask.what) }))
        .filter((x) => x.score >= 2)
        .sort((a, b) => b.score - a.score);
      if (own.length) return { from: 'sonos', item: own[0].item };
    } catch (err) {
      if (err instanceof SonosError && err.code === 'UNREACHABLE') throw err;
    }
  }
  const user = spotifyUser(who);
  if (!user) return 'no-spotify';
  // 2. The asker's own playlists and saved albums.
  if (user.own && (ask.kind === undefined || ask.kind === 'playlist' || ask.kind === 'album')) {
    const lists = ask.kind === 'album' ? ['albums'] as const : ask.kind === 'playlist' ? ['playlists'] as const : ['playlists', 'albums'] as const;
    for (const what of lists) {
      const page = await library(user.id, what, 0).catch(() => null);
      const hit = page?.items.map((item) => ({ item, score: fit(item.title, ask.what) })).filter((x) => x.score >= 2 && byFits(x.item.note, ask.by))
        .sort((a, b) => b.score - a.score)[0];
      if (hit) return { from: 'spotify', item: hit.item };
    }
  }
  // 3. A Spotify search.
  const q = ask.by ? `${ask.what} artist:${ask.by}` : ask.what;
  let r = await search(user.id, q);
  if (ask.by && !r.tracks.length && !r.albums.length && !r.playlists.length) r = await search(user.id, `${ask.what} ${ask.by}`);
  const pick = (): SpotifyItem | null => {
    switch (ask.kind) {
      case 'track': return bestOf(r.tracks, ask) ?? r.tracks[0] ?? null;
      case 'album': return bestOf(r.albums, ask) ?? r.albums[0] ?? null;
      case 'playlist': return bestOf(r.playlists, ask) ?? r.playlists[0] ?? null;
      case 'artist':
        // A playlist named after the artist plays many of their songs; else their best-known album.
        return r.playlists.find((p) => fit(p.title, ask.what) >= 1)
          ?? r.albums.find((a) => byFits(a.note, ask.what)) ?? r.tracks.find((t) => byFits(t.note, ask.what)) ?? r.playlists[0] ?? r.tracks[0] ?? null;
      default: {
        // The closest title of any kind; songs first when it's as close.
        const all = [...r.tracks, ...r.albums, ...r.playlists];
        return bestOf(all, ask) ?? r.tracks[0] ?? r.albums[0] ?? r.playlists[0] ?? null;
      }
    }
  };
  const item = pick();
  return item ? { from: 'spotify', item } : null;
}

// ── Saying it ───────────────────────────────────────────────────

/** How a song, album, playlist or favorite is named, in the language: quoted as it quotes a title, with its artist. */
function nameOf(f: Found, lang: Lang): string {
  if (f.from === 'sonos') return say('music.title.favorite', lang, { title: f.item.title });
  const title = say(f.item.kind === 'album' ? 'music.title.album' : f.item.kind === 'playlist' ? 'music.title.playlist' : 'music.title.track', lang, { title: f.item.title });
  if (f.item.kind === 'playlist') return title;
  // Spotify's artists ("Alan Tam, Hacken Lee"), joined as the language joins a list. In a language written
  // in Chinese characters, only those Spotify names in them: 譚詠麟 is said, "Alan Tam" left out (2026-12-05).
  const listed = (f.item.note?.replace(/^(?:Song|Album|Playlist)(?: · )?/, '') ?? '').split(', ').map((a) => a.trim()).filter(Boolean);
  const artists = packOf(lang).script === 'han' ? listed.filter((a) => hasChinese(a)) : listed;
  return artists.length ? say('music.by', lang, { title, artist: joinAnd(artists, lang) }) : title;
}

/** What music says, from the message catalog (messages/catalog/music.ts). */
const SAY = {
  playing: (lang: Lang, what: string, room: string) => say('music.playing', lang, { what, room }),
  whichAloud: (lang: Lang) => say('music.which.aloud', lang),
  which: (lang: Lang, rooms: string[]) => say('music.which', lang, { rooms }),
  protectedOne: (lang: Lang, name: string) => say('music.protected', lang, { name }),
  noRoom: (lang: Lang, room: string) => say('music.no_room', lang, { room }),
  none: (lang: Lang) => say('music.none', lang),
  notFound: (lang: Lang, what: string) => say('music.not_found', lang, { what }),
  noSpotify: (lang: Lang, what: string) => say('music.no_spotify', lang, { what }),
  failed: (lang: Lang, why: string) => say('music.failed', lang, { why }),
  done: (lang: Lang, op: Control | 'volume', room: string, level?: number) =>
    op === 'volume' ? say('music.done.volume', lang, { room, level: level ?? '' }) : say(`music.done.${op}`, lang, { room }),
  cantRestart: (lang: Lang) => say('music.cant_restart', lang),
  cantSkip: (lang: Lang) => say('music.cant_skip', lang),
  lastSong: (lang: Lang) => say('music.last_song', lang),
  firstSong: (lang: Lang) => say('music.first_song', lang),
  nothing: (lang: Lang) => say('music.nothing', lang),
};

// ── Doing it ────────────────────────────────────────────────────

const action = (args: Record<string, unknown>, result: Record<string, unknown>): ActionTaken => ({ tool: 'play_music', args, result });

function nowPlayingOn(s: Speaker): void {
  noteState(s.id, true);
  emitDeviceState(s.id, s.alias, true, null);
}

/**
 * A room said: the music plays there only. A speaker left grouped with others (by All rooms on the Music
 * page) would otherwise play it in every room of the group: asked for in the master bedroom, it played
 * in the kitchen too (2026-12-02). The others leave the group and stop, as when a room is taken out on
 * the Music page; a protected speaker in the group stays in it. If that fails, it still plays, on the group.
 */
async function onlyIn(speaker: Speaker): Promise<void> {
  try {
    const group = (await soundSystem()).groups.find((g) => g.rooms.some((r) => r.deviceId === speaker.id));
    const others = group?.rooms.filter((r) => r.deviceId !== null && r.deviceId !== speaker.id) ?? [];
    if (!others.length) return;
    // A protected speaker is changed only from its card: it stays in the group, and plays this too.
    const locked = allSpeakers().filter((s) => isProtectedDevice(s) && others.some((r) => r.deviceId === s.id)).map((s) => s.id);
    await setPlayOn(speaker.id, [speaker.id, ...locked]);
  } catch (err) {
    logger.warn({ id: speaker.id, reason: (err as Error).message }, 'Could not take the other rooms out of the group');
  }
}

// After "Which speaker?": what was asked, by whom, so the room said next plays it. 唱沉默是金, "which
// speaker?", "kitchen" did nothing (2026-12-02): the room alone wasn't a command.
const WHICH_MS = 60_000;
const awaitingRoom = new Map<string, { text: string; at: number }>();

/** A room alone ("kitchen", 廚房, 喺廚房, "ở phòng bếp"), as said in answer to "Which speaker?". */
export function roomAlone(text: string): string | null {
  const t = text.trim().replace(/[\s.!?。！？,，、]+$/u, '')
    .replace(/(?:喇|啦|呀|吖|囉|啊|吧|唔該|唔该|please)$/iu, '').trim()
    // "Say" from the question (講廚房, 2026-12-02), and the wake word heard again (老友, as 大佬).
    .replace(/^(?:老友|大佬|講|讲|話|话|say\s+)*(?:喺|在|去|ở|trong|tại|trên|(?:in|on|at)\s+(?:the\s+)?|the\s+)?/iu, '')
    .replace(/(?:度|播|播放|嗰度|那里|那裡)$/u, '').trim();
  return t && t.length <= 30 ? t : null;
}

// Words that make an answer to "Which speaker?" a command of its own instead.
const COMMAND_WORD = /開|开|熄|關|关|閂|闩|調|调|較|校|set|turn|switch|light|lamp|燈|灯|tell|play|播|唱|đèn|bật|tắt/i;

/** Whether the words are only a room's (書房, "office") or a Spotify speaker's kind ("echo", "google home"). */
function onlyARoom(room: string): boolean {
  const w = fold(room).replace(/\b(?:the|my|speakers?|loa)\b|喇叭|音箱/g, ' ').replace(/\s+/g, ' ').trim();
  return ROOM_WORDS.some(([re]) => new RegExp(`^(?:${re.source})$`).test(w))
    || /^(?:echo|alexa|google|nest|office|living room|bedroom|kitchen|den|study)(?: (?:show|dot|home|hub|display|mini|max))*$/.test(w);
}

/**
 * The answer to "Which speaker?", within a minute of it: the song asked for, played in the room said.
 * Null for anything that isn't one of the speakers, which is then taken as usual.
 */
export async function runMusicRoomAnswer(text: string, who: string, heard?: Lang | null): Promise<MusicAnswer | null> {
  const waiting = awaitingRoom.get(who);
  if (!waiting) return null;
  if (Date.now() - waiting.at > WHICH_MS) { awaitingRoom.delete(who); return null; }
  const room = roomAlone(text);
  if (!room || readMusic(text)) return null;
  // A room, alone or with a word or two around it (大佬廚房喇叭, "the kitchen one"); never a command, so
  // "turn on the kitchen light" in that minute is a light, not the Kitchen speaker.
  const loose = !COMMAND_WORD.test(room) && (hasChinese(room) ? room.length <= 8 : room.split(/\s+/).length <= 4);
  const sonos = speakerForRoom(room, allSpeakers(), true) ?? (loose ? speakerForRoom(room, allSpeakers()) : null);
  if (!sonos && !(onlyARoom(room) && await connectFor(room, who))) return null;
  awaitingRoom.delete(who);
  return runMusicCommand(waiting.text, who, room, heard);
}



/**
 * A music command, done; null when the message isn't one. `who` as in Chat ("user:3", "siri:3", "voice").
 * inRoom: the room, said in answer to "Which speaker?".
 */
export async function runMusicCommand(text: string, who: string, inRoom?: string, heard?: Lang | null): Promise<MusicAnswer | null> {
  let ask = readMusic(text);
  if (!ask) return null;
  // Cantonese or Mandarin as the voice speaker heard it (heard.ts).
  ask = { ...ask, lang: asHeard(ask.lang, heard) };
  if (inRoom) ask = { ...ask, room: inRoom };
  return runMusicAsk(ask, who, text);
}

const TOOL_OPS = ['play', 'pause', 'resume', 'next', 'previous', 'louder', 'quieter', 'volume'] as const;
const TOOL_KINDS: Record<string, MusicKind> = { song: 'track', track: 'track', album: 'album', playlist: 'playlist', artist: 'artist' };

/**
 * The AI's play_music tool: what it understood, however it was said ("廚房喇叭唱沉默是金" before the rules
 * read the room first). Done the same way as a command the rules read.
 */
export async function runMusicTool(args: Record<string, unknown>, who: string, lang: Lang): Promise<MusicAnswer | { error: string }> {
  const op = String(args.action ?? 'play') as (typeof TOOL_OPS)[number];
  if (!TOOL_OPS.includes(op)) return { error: `action must be one of ${TOOL_OPS.join(', ')}` };
  const room = typeof args.room === 'string' && args.room.trim() ? args.room.trim().slice(0, 60) : undefined;
  const at = room ? { room } : {};
  let ask: MusicAsk;
  if (op === 'play') {
    const what = typeof args.what === 'string' ? args.what.trim().slice(0, 120) : '';
    if (!what) ask = { op: 'resume', lang, ...at };
    else {
      const kind = TOOL_KINDS[String(args.kind ?? '')];
      const by = typeof args.by === 'string' && args.by.trim() ? args.by.trim().slice(0, 60) : undefined;
      ask = { op: 'play', what, ...(kind ? { kind } : {}), ...(by ? { by } : {}), lang, ...at };
    }
  } else if (op === 'volume') {
    const level = Number(args.level);
    if (!Number.isFinite(level) || level < 0 || level > 100) return { error: 'level must be 0 to 100' };
    ask = { op: 'volume', level: Math.round(level), lang, ...at };
  } else ask = { op, lang, ...at };
  // Said again in words the rules read, for "Which speaker?" answered later.
  const words = ask.op === 'play' ? ({ en: `play ${ask.what}`, yue: `播${ask.what}`, zh: `播放${ask.what}`, vi: `phát ${ask.what}` }[lang])
    : ask.op === 'volume' ? `volume ${ask.level}` : { next: 'next song', previous: 'previous song', louder: 'louder', quieter: 'quieter' }[ask.op as string] ?? ask.op;
  return await runMusicAsk(ask, who, words) ?? { error: 'HomeHub has no speakers to play music on.' };
}

async function runMusicAsk(ask: MusicAsk, who: string, text: string): Promise<MusicAnswer | null> {
  awaitingRoom.delete(who);
  const { lang } = ask;
  const rows = speakerRows();
  let speaker: Speaker | null = null;
  let room = ask.room;
  // A room no Sonos speaker is in may be a Spotify speaker: a Google speaker, an Echo. A protected
  // speaker named is refused here, before Spotify is asked.
  if (room && !speakerForRoom(room)) {
    const locked = speakerForRoom(room, allSpeakers());
    if (locked && isProtectedDevice(locked)) return { response: SAY.protectedOne(lang, locked.alias), actions: [], lang };
    // Any protected device the name could be, by name or nickname: not looked for on Spotify.
    if (protectedNamed(room)) return { response: SAY.noRoom(lang, room), actions: [], lang };
    const on = await connectFor(room, who);
    if (on) return runOnConnect(ask, on, who);
  }
  // "Pause", "next song" with no room and no Sonos playing: the Spotify speaker playing, if any.
  if (!room && ask.op !== 'play' && !(await sonosPlaying(rows))) {
    const on = await connectPlayingNow(who);
    if (on) return runOnConnect(ask, on, who);
  }
  if (!rows.length) {
    // "play X" with no speakers isn't ours to refuse when it may mean something else; the controls are.
    return ask.op === 'play' ? null : { response: SAY.none(lang), actions: [], lang };
  }
  if (room) {
    speaker = speakerForRoom(room);
    // "play Live in Berlin", 播放在希望的田野上: not a room, so part of what to play.
    // "文房喇叭", "the office speaker": a speaker was asked for, so it's no part of the title.
    const whole = !speaker && ask.op === 'play' && !SPEAKER_SAID.test(room) ? readMusic(text, false) : null;
    if (whole) { ask = whole; room = undefined; }
    else if (!speaker) {
      const locked = speakerForRoom(room, allSpeakers());
      if (locked && isProtectedDevice(locked)) return { response: SAY.protectedOne(lang, locked.alias), actions: [], lang };
      return { response: SAY.noRoom(lang, room), actions: [], lang };
    }
  }
  speaker ??= await speakerByDefault();
  if (!speaker) {
    awaitingRoom.set(who, { text, at: Date.now() });
    // Said aloud, the speakers' English names can't be in a Cantonese, Mandarin or Vietnamese voice.
    const names = [...new Set(rows.map((r) => speakerIn(lang, r)))];
    const say = who === 'voice' && lang !== 'en' ? SAY.whichAloud(lang) : SAY.which(lang, names);
    // In the app's Chat, a button for each to tap (offers.ts); the voice speakers and Siri get none.
    offerChoices(names);
    return { response: say, actions: [], lang, listen: true };
  }
  const config = configOf(speaker);

  try {
    if (ask.op === 'play') {
      const found = await find(ask, speaker, who);
      if (found === 'no-spotify') return { response: SAY.noSpotify(lang, ask.what), actions: [], lang };
      if (!found) return { response: SAY.notFound(lang, ask.what), actions: [action({ what: ask.what }, { error: 'not found' })], lang };
      if (room) await onlyIn(speaker);
      if (found.from === 'sonos') {
        await playChoice(speaker.ip, config, { id: found.item.id, title: found.item.title });
      } else {
        const link = parseSpotifyLink(found.item.uri);
        if (!link) return { response: SAY.notFound(lang, ask.what), actions: [], lang };
        await playSpotifyOn(speaker.ip, config, link);
        noteRecent({
          key: `spotify:${link.kind}:${link.id}`, kind: 'spotify', title: found.item.title,
          note: found.item.note ? `Spotify · ${found.item.note.replace(/^(?:Song|Album|Playlist)(?: · )?/, '') || found.item.kind}` : 'Spotify',
          art: found.item.art, payload: { link: found.item.uri },
        });
      }
      nowPlayingOn(speaker);
      const name = nameOf(found, lang);
      logger.info({ id: speaker.id, what: ask.what, chose: found.item.title, from: found.from, by: who }, 'Music started by Chat or voice');
      return { response: SAY.playing(lang, name, speakerIn(lang, speaker)), actions: [action({ what: ask.what, speaker: speaker.alias }, { success: true, alias: speaker.alias, title: found.item.title })], lang };
    }

    const leaderIp = await leaderFor(speaker.ip, config);
    switch (ask.op) {
      case 'resume': await play(leaderIp); nowPlayingOn(speaker); break;
      case 'pause':
        await pause(leaderIp);
        noteState(speaker.id, false);
        emitDeviceState(speaker.id, speaker.alias, false, null);
        break;
      case 'next': case 'previous':
        try { await skip(leaderIp, ask.op === 'next'); }
        catch (err) {
          // Refused: on the queue's last song (2026-12-11, 換歌 then 下一首 on song 11 of 11), or its first, say so.
          if (!(err instanceof SonosError && err.upnpCode === 711)) throw err;
          const end = await queueEnd(leaderIp);
          if (end === 'last' && ask.op === 'next') return { response: SAY.lastSong(lang), actions: [], lang };
          if (end === 'first' && ask.op === 'previous') return { response: SAY.firstSong(lang), actions: [], lang };
          throw err;
        }
        break;
      case 'restart':
        // A radio station or a stream has no start to go back to.
        try { await soap(leaderIp, 'AVTransport', 'Seek', { InstanceID: 0, Unit: 'REL_TIME', Target: '0:00:00' }); }
        catch (err) { if (err instanceof SonosError && err.code !== 'UNREACHABLE') return { response: SAY.cantRestart(lang), actions: [], lang }; throw err; }
        await play(leaderIp);
        nowPlayingOn(speaker);
        break;
      case 'louder': case 'quieter': {
        const by = ask.op === 'louder' ? SAID_STEP : -SAID_STEP;
        // Rooms playing together go up together, as the Music page's All rooms does.
        if (room) await stepVolume(speaker.ip, by); else await stepGroupVolume(leaderIp, by);
        break;
      }
      case 'volume': await setVolume(speaker.ip, ask.level); break;
    }
    logger.info({ id: speaker.id, op: ask.op, by: who }, 'Music control by Chat or voice');
    return {
      response: SAY.done(lang, ask.op, speakerIn(lang, speaker), ask.op === 'volume' ? ask.level : undefined),
      actions: [action({ op: ask.op, speaker: speaker.alias }, { success: true, alias: speaker.alias })], lang,
    };
  } catch (err) {
    if (err instanceof SonosError && err.upnpCode === 711) return { response: SAY.cantSkip(lang), actions: [], lang };
    if (err instanceof SonosError && err.code === 'NOTHING_TO_PLAY') return { response: SAY.nothing(lang), actions: [], lang };
    const why = err instanceof SonosError && err.code === 'UNREACHABLE' ? `Couldn’t reach ${speaker.alias}.`
      : err instanceof SonosError || err instanceof SpotifyError ? err.message : `${speaker.alias} didn’t do that.`;
    logger.warn({ id: speaker.id, op: ask.op, reason: (err as Error).message }, 'Music command failed');
    return { response: SAY.failed(lang, why), actions: [action({ op: ask.op }, { error: why })], lang };
  }
}
