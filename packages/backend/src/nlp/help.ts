/**
 * "How do I…?" in Chat: questions about using HomeHub, answered from the user guide and this home's own
 * setup, in the language they were asked in, with buttons to the screens that do it.
 *
 * Only a question about one of HomeHub's features (a topic below), or "what can HomeHub do?", is taken:
 * anything else goes on through Chat as before. Commands and questions about the house ("what's on?",
 * "how warm is it upstairs?") are answered by the rules before this, and a question never switches
 * anything.
 *
 * With Claude, Claude answers from the guide's sections for the topic and offers to set it up when one
 * of its tools can (nlp.service.ts); without it, or if Claude can't be reached, HomeHub answers from the
 * summaries here, and where Claude could have done more, the answer says so once a day (hint).
 */
import { getDb } from '../db';
import { logger } from '../logger';
import { audience, listCheckins } from '../family/checkin';
import { listReminders } from '../family/reminders';
import { getVoiceSettings } from '../system/voice-bridge';
import type { Lang } from './confirm';
import { questionLang } from './native-questions';
import { GUIDE_SECTIONS } from './guide-sections';
import { sharedDevices, sharingOn } from '../matter/bridge/shared';
import { byLang, joinAnd, say } from '../messages/say';
import type { MessageId, ParamsOf } from '../messages/catalog';

type Words = Record<Lang, string>;

/** A button under the answer: a page, and on it, what to open (Settings → a section, Home → the map). */
export interface HelpLink { label: string; path: string; query?: Record<string, string> }

/** What a help answer adds to the text: buttons, questions to tap next, and whether to mention Claude. */
export interface HelpExtras {
  links: HelpLink[];
  suggestions: string[];
  /** Claude could have set this up from Chat: an admin is shown how to turn it on, a member to ask one. */
  hint?: 'admin' | 'member';
}

export interface HelpAsked {
  lang: Lang;
  /** The topics asked about, best first; empty for "what can HomeHub do?". */
  topics: Topic[];
  general: boolean;
}

export interface HelpContext { who: string; admin: boolean }

interface Link { label: Words; path: string; query?: Record<string, string>; admin?: boolean }

interface Topic {
  id: string;
  /** The user guide's sections it's answered from, by heading. */
  guide: string[];
  /** Words that name it, in each language (matched lowercase). */
  words: Record<Lang, RegExp>;
  /** The answer without Claude. */
  say: Words;
  /** The question, as a button to tap. */
  q: Words;
  links: Link[];
  /** What Claude can set up from Chat for it, as an example of what to say. */
  setup?: Words;
  /** Changing it is for admins: a member is told to ask one. */
  admin?: boolean;
  /** This home's own setup for it, in a sentence. Null when there's nothing to say. */
  personal?: (ctx: HelpContext, lang: Lang) => string | null;
}

// ── Saying things ───────────────────────────────────────────────

/** A help message that takes no values. */
type HelpId = { [K in MessageId]: K extends `help.${string}` ? ([ParamsOf<K>] extends [never] ? K : never) : never }[MessageId];

/** A help message in all four languages, from the catalog (messages/catalog/help.ts). */
// Read when used, so the household's wording from Settings applies.
const T = (id: HelpId): Words => byLang(id);

const count = (sql: string, ...args: unknown[]): number => {
  try { return (getDb().prepare(sql).get(...args) as { n: number }).n; } catch { return 0; }
};

/** The signed-in person's id, from who answers: "user:3" in Chat, "siri:3" through Siri. */
export function userIdOf(who: string): number | null {
  const m = /^(?:user|siri):(\d+)$/.exec(who);
  return m ? Number(m[1]) : null;
}

function adminName(): string | null {
  try {
    const r = getDb().prepare("SELECT name FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").get() as { name: string } | undefined;
    return r?.name ?? null;
  } catch { return null; }
}

function names(list: string[], lang: Lang, max = 3): string {
  const shown = list.slice(0, max);
  const more = list.length - shown.length;
  const sep = lang === 'en' || lang === 'vi' ? ', ' : '、';
  return shown.join(sep) + (more > 0 ? say('help.names.more', lang, { n: more }) : '');
}

/** "2 phones (Jeff, Mum) and 1 email address", or null when nobody would be told. */
function toldWords(lang: Lang): string | null {
  const a = audience();
  const parts: string[] = [];
  const people = a.people.length ? names(a.people, lang, 4) : '';
  if (a.phones) parts.push(say(a.phones === 1 ? 'help.told.phone_one' : 'help.told.phones', lang, { n: a.phones, people }));
  if (a.emails) parts.push(say(a.emails === 1 ? 'help.told.email_one' : 'help.told.emails', lang, { n: a.emails }));
  return parts.length ? joinAnd(parts, lang) : null;
}

/** Whether this person's own phone gets HomeHub's alerts. Null when it isn't known who's asking. */
function ownPhoneOn(ctx: HelpContext): boolean | null {
  const id = userIdOf(ctx.who);
  return id === null ? null : count('SELECT COUNT(*) n FROM push_subscriptions WHERE user_id = ?', id) > 0;
}

// ── Buttons ─────────────────────────────────────────────────────

const SETTINGS = (section: string, label: Words, admin = false): Link => ({ label, path: '/settings', query: { section }, admin });
const OPEN_SCHEDULES: Link = { label: T('help.link.open_schedules'), path: '/schedules' };
const OPEN_FAMILY: Link = { label: T('help.link.open_family'), path: '/family' };
const OPEN_HOME: Link = { label: T('help.link.open_home'), path: '/dashboard' };
const NOTIFICATIONS = SETTINGS('notifications', T('help.link.notifications'));
const DEVICES = SETTINGS('devices', T('help.link.devices'));
const AI = SETTINGS('ai', T('help.link.ai'), true);

// ── Topics ──────────────────────────────────────────────────────

export const TOPICS: Topic[] = [
  {
    id: 'sos',
    guide: ['Call for help (SOS)', 'Make the alert hard to miss'],
    words: {
      en: /\bsos\b|call(ing)? for help|\bemergenc(y|ies)\b|\bpanic button\b|\bfall(s|en)? (down|over)?\b.*\b(alert|tell|notify)|\bhelp button\b/,
      yue: /sos|求救|求助|緊急|救命|跌親|叫人幫/,
      zh: /sos|求救|求助|紧急|救命|摔倒|叫人帮/,
      vi: /\bsos\b|cấp cứu|khẩn cấp|kêu cứu|cứu tôi|gọi giúp|té ngã|ngã/,
    },
    say: T('help.sos.say'),
    q: T('help.sos.q'),
    links: [OPEN_FAMILY, { label: T('help.link.sos_page'), path: '/family/sos' }, NOTIFICATIONS],
    personal: (ctx, lang) => {
      const told = toldWords(lang);
      const own = ownPhoneOn(ctx);
      const head = told
        ? say('help.sos.personal.told', lang, { told })
        : say('help.personal.nobody_told', lang);
      return own === false && told ? `${head} ${say('help.personal.own_phone_off', lang)}` : head;
    },
  },
  {
    id: 'notifications',
    guide: ['Make the alert hard to miss', 'Call for help (SOS)'],
    words: {
      en: /\bnotif(y|ied|ies|ication|ications)\b|\balerts?\b|\bpush\b|\bloved ones?\b|\bwho (gets|is) told\b|\btext me\b/,
      yue: /通知|提示|收到消息|家人知|話俾.{0,6}知/,
      zh: /通知|提醒我手机|推送|家人知道|告诉.{0,6}家人/,
      vi: /thông báo|cảnh báo|báo cho|người thân|ai (được|sẽ được) báo/,
    },
    say: T('help.notifications.say'),
    q: T('help.notifications.q'),
    links: [NOTIFICATIONS, OPEN_FAMILY],
    personal: (ctx, lang) => {
      const told = toldWords(lang);
      const own = ownPhoneOn(ctx);
      const head = told
        ? say('help.notifications.personal.told', lang, { told })
        : say('help.personal.nobody_told', lang);
      return own === false && told ? `${head} ${say('help.personal.own_phone_off', lang)}` : own === true
        ? `${head} ${say('help.notifications.personal.yours', lang)}`
        : head;
    },
  },
  {
    id: 'checkin',
    guide: ['Daily check-in', 'Ask at home first', 'Make the alert hard to miss'],
    words: {
      en: /\bcheck[- ]?ins?\b|\blives? alone\b|\bno activity\b|\bmake sure (she|he|they|mum|mom|dad)\b.*\b(ok|okay|up|fine)\b/,
      yue: /每日報平安|報平安|每日檢查|一個人住|冇動靜/,
      zh: /每日报平安|报平安|每日检查|一个人住|没动静/,
      vi: /báo bình an hằng ngày|báo bình an|kiểm tra hằng ngày|sống một mình|không có hoạt động/,
    },
    say: T('help.checkin.say'),
    q: T('help.checkin.q'),
    links: [OPEN_FAMILY],
    setup: T('help.checkin.setup'),
    admin: true,
    personal: (_ctx, lang) => {
      let list: string[] = [];
      try { list = listCheckins().map((c) => c.name); } catch { /* none */ }
      if (!list.length) return null;
      return say('help.checkin.personal.list', lang, { names: names(list, lang) });
    },
  },
  {
    id: 'reminders',
    guide: ['Set things up from Chat'],
    words: {
      en: /\bremind(er|ers)?\b|\bmedicine\b|\bpills?\b|\btablets?\b.*\b(take|remember)\b/,
      yue: /語音提醒|提醒|食藥|記得/,
      zh: /语音提醒|提醒|吃药|记得/,
      vi: /nhắc|uống thuốc/,
    },
    say: T('help.reminders.say'),
    q: T('help.reminders.q'),
    links: [OPEN_FAMILY],
    setup: T('help.reminders.setup'),
    personal: (_ctx, lang) => {
      let n = 0;
      try { n = listReminders().length; } catch { /* none */ }
      if (!n) return null;
      return say(n === 1 ? 'help.reminders.personal.count_one' : 'help.reminders.personal.count', lang, { n });
    },
  },
  {
    id: 'map',
    guide: ['Set up the map', 'Rooms'],
    words: {
      en: /\bmaps?\b|\bfloor ?plans?\b|\b(add|another|new|extra|second|2nd|upstairs|downstairs) floors?\b.*\b(map|picture)\b|\b(add|another|new) (a )?floor\b/,
      yue: /地圖|平面圖|樓層圖|(加|多)(一)?層/,
      zh: /地图|平面图|楼层图|(加|多)(一)?层/,
      vi: /bản đồ|sơ đồ|thêm tầng/,
    },
    say: T('help.map.say'),
    q: T('help.map.q'),
    links: [{ label: T('help.link.open_map'), path: '/dashboard', query: { view: 'map' } }],
    admin: true,
    personal: (_ctx, lang) => {
      let floors: string[] = [];
      try { floors = (getDb().prepare('SELECT name FROM floor_maps ORDER BY position, id').all() as { name: string }[]).map((f) => f.name); } catch { /* none */ }
      if (!floors.length) return say('help.map.personal.none', lang);
      return say(floors.length === 1 ? 'help.map.personal.floors_one' : 'help.map.personal.floors', lang, { n: floors.length, names: names(floors, lang, 5) });
    },
  },
  {
    id: 'schedules',
    guide: ['Schedules'],
    words: {
      en: /\bschedul(e|es|ed|ing)\b|\bautomatic(ally)?\b|\bevery (day|night|morning|evening|weekday)\b|\bat (sunset|sunrise|dusk|dawn)\b|\b(timer|on a timer)\b/,
      yue: /時間表|定時|排程|日落|日出|每日|每朝|每晚|自動/,
      zh: /时间表|定时|日程|日落|日出|每天|每晚|自动/,
      vi: /lịch|hẹn giờ|tự động|hoàng hôn|bình minh|mỗi ngày|mỗi tối/,
    },
    say: T('help.schedules.say'),
    q: T('help.schedules.q'),
    links: [OPEN_SCHEDULES],
    setup: T('help.schedules.setup'),
    admin: true,
    personal: (_ctx, lang) => {
      const n = count('SELECT COUNT(*) n FROM schedules');
      return n ? say(n === 1 ? 'help.schedules.personal.count_one' : 'help.schedules.personal.count', lang, { n }) : null;
    },
  },
  {
    id: 'scenes',
    guide: ['Scenes'],
    words: {
      en: /\bscenes?\b|\bgoodnight\b|\bmovie (mode|night|time)\b/,
      yue: /場景|情景/,
      zh: /场景|情景/,
      vi: /ngữ cảnh|cảnh\b|kịch bản/,
    },
    say: T('help.scenes.say'),
    q: T('help.scenes.q'),
    links: [{ label: T('help.link.open_scenes'), path: '/scenes' }],
    admin: true,
    personal: (_ctx, lang) => {
      let list: string[] = [];
      try { list = (getDb().prepare('SELECT name FROM scenes ORDER BY name').all() as { name: string }[]).map((s) => s.name); } catch { /* none */ }
      if (!list.length) return null;
      return say('help.scenes.personal.list', lang, { names: names(list, lang, 4) });
    },
  },
  {
    id: 'away',
    guide: ['Away mode'],
    words: {
      en: /\baway mode\b|\bvacation\b|\bholiday\b|\bout of town\b|\bgoing away\b|\bwhile (we'?re|i'?m) away\b|\btravel(l?ing)?\b/,
      yue: /離家模式|出門模式|去旅行|放假|唔喺屋企|出咗門/,
      zh: /离家模式|外出模式|去旅行|度假|不在家/,
      vi: /chế độ vắng nhà|đi vắng|đi du lịch|vắng nhà|đi xa/,
    },
    say: T('help.away.say'),
    q: T('help.away.q'),
    links: [OPEN_HOME],
  },
  {
    id: 'motion',
    guide: ['Motion lights', 'Only when it\'s dark'],
    words: {
      en: /\bmotion (lights?|sensors?|rules?)\b|\bwhen (someone|somebody|i) (walks?|comes?) in\b|\bshelly motion\b/,
      yue: /感應燈|人體感應|郁動感應|有人行過/,
      zh: /感应灯|人体感应|移动感应|有人经过/,
      vi: /cảm biến chuyển động|đèn cảm ứng/,
    },
    say: T('help.motion.say'),
    q: T('help.motion.q'),
    links: [{ label: T('help.link.open_sensors'), path: '/sensors' }],
    admin: true,
  },
  {
    id: 'siri',
    guide: ['Siri on iPhone and iPad'],
    words: {
      en: /\bsiri\b|\biphone\b|\bipad\b|\bshortcuts? app\b/,
      yue: /siri|iphone|ipad|蘋果手機/,
      zh: /siri|iphone|ipad|苹果手机/,
      vi: /siri|iphone|ipad/,
    },
    say: T('help.siri.say'),
    q: T('help.siri.q'),
    links: [SETTINGS('siri', T('help.link.siri'))],
    personal: (ctx, lang) => {
      const id = userIdOf(ctx.who);
      if (id === null) return null;
      const n = count('SELECT COUNT(*) n FROM voice_keys WHERE user_id = ?', id);
      return n ? say(n === 1 ? 'help.siri.personal.keys_one' : 'help.siri.personal.keys', lang, { n }) : null;
    },
  },
  {
    id: 'linked',
    guide: ['Alexa, Google & Apple Home'],
    words: {
      en: /\bgoogle( home| assistant| nest)?\b|\balexa\b|\becho\b|\bapple home\b|\bhome ?kit\b|\bhome app\b|\bapple tv\b|\bhome ?pod\b|\bmatter bridge\b/,
      yue: /谷歌|亞馬遜|蘋果家居|家居app/,
      zh: /谷歌|亚马逊|苹果家庭|家庭app/,
      vi: /google home|alexa|apple home|nhà của apple/,
    },
    say: T('help.linked.say'),
    q: T('help.linked.q'),
    links: [SETTINGS('assistants', T('help.link.assistants'), true)],
    admin: true,
    personal: (_ctx, lang) => {
      if (!sharingOn()) return say('help.linked.personal.off', lang);
      const n = sharedDevices().length;
      return say(n === 1 ? 'help.linked.personal.on_one' : 'help.linked.personal.on', lang, { n });
    },
  },
  {
    id: 'intercom',
    guide: ['Intercom'],
    words: {
      en: /\bintercom\b|\bpage (?:someone|a room|the|my|everyone)\b|\bpaging\b|\bannounce(?:ment)?s?\b|\bbroadcast\b/,
      yue: /廣播|對講|通知(?:屋企人|大家)|叫人/,
      zh: /广播|对讲|通知(?:家里人|家人|大家)/,
      vi: /thông báo cho|liên lạc nội bộ|gọi cả nhà|báo cho người nhà|nhắn người nhà/,
    },
    say: T('help.intercom.say'),
    q: T('help.intercom.q'),
    links: [],
  },
  {
    id: 'voice',
    guide: ['Voice control'],
    words: {
      en: /\bvoice (control|commands?|assistant)\b|\bwake ?words?\b|\bspeakers?\b.*\b(talk|listen|hear)\b|\bava\b|\bvoice pe\b|\btalk to (homehub|it)\b/,
      yue: /語音|喚醒詞|老友|對住喇叭|聲控/,
      zh: /语音|唤醒词|对着音箱|声控/,
      vi: /giọng nói|từ đánh thức|điều khiển bằng giọng|nói với loa/,
    },
    say: T('help.voice.say'),
    q: T('help.voice.q'),
    links: [SETTINGS('voice', T('help.link.voice'), true)],
    admin: true,
    personal: (_ctx, lang) => {
      try {
        const v = getVoiceSettings();
        if (!v.enabled) return say('help.voice.personal.off', lang);
      } catch { /* not known */ }
      return null;
    },
  },
  {
    id: 'nicknames',
    guide: ['Names and groups', 'Teach HomeHub what you meant'],
    words: {
      en: /\bnick ?names?\b|\brename\b|\bcall (it|the \w+) \w+|\b(other|different) names?\b|\bteach homehub\b|\bdoesn'?t understand\b/,
      yue: /別名|改名|叫法|教HomeHub|唔明/,
      zh: /别名|改名|叫法|教HomeHub|听不懂/,
      vi: /biệt danh|đổi tên|tên gọi|dạy homehub|không hiểu/,
    },
    say: T('help.nicknames.say'),
    q: T('help.nicknames.q'),
    links: [DEVICES, SETTINGS('teach', T('help.link.teach'), true)],
    admin: true,
  },
  {
    id: 'devices',
    guide: ['Add a device', 'Devices HomeHub supports'],
    words: {
      en: /\b(add|connect|set up|setup|install) (?:(?:a|an|my|new|another|the) )*(device|plug|light|lamp|switch|bulb|camera|speaker|thermostat|tv|vacuum|roomba|sonos|kasa|shelly|tuya|matter)s?\b|\bwhat devices\b.*\b(work|support)|\bdiscover\b/,
      yue: /加(部|個|一個)?(新)?(裝置|插蘇|燈|鏡頭|喇叭|恆溫器)|支援(咩|邊啲)裝置/,
      zh: /(添加|加)(一个)?(新)?(设备|插座|灯|摄像头|音箱|恒温器)|支持(什么|哪些)设备/,
      vi: /thêm (thiết bị|ổ cắm|đèn|camera|loa)|hỗ trợ thiết bị nào/,
    },
    say: T('help.devices.say'),
    q: T('help.devices.q'),
    links: [DEVICES],
    admin: true,
  },
  {
    id: 'cameras',
    guide: ['Cameras', 'Watch, pause and resume'],
    words: {
      en: /\bcameras?\b|\bdoorbell\b|\bsnapshots?\b|\bwyze\b|\bring\b|\breolink\b/,
      yue: /鏡頭|攝影機|門鐘|閉路電視/,
      zh: /摄像头|监控|门铃/,
      vi: /camera|chuông cửa/,
    },
    say: T('help.cameras.say'),
    q: T('help.cameras.q'),
    links: [{ label: T('help.link.open_cameras'), path: '/cameras' }],
  },
  {
    id: 'energy',
    guide: ['Energy'],
    words: {
      en: /\benergy\b|\belectricity\b|\bpower (use|usage|bill)\b|\bkwh\b|\bwatts?\b|\bbill\b/,
      yue: /電費|用電|耗電|能源|火數/,
      zh: /电费|用电|耗电|能源/,
      vi: /tiền điện|điện năng|năng lượng|tiêu thụ điện/,
    },
    say: T('help.energy.say'),
    q: T('help.energy.q'),
    links: [{ label: T('help.link.open_energy'), path: '/energy' }],
    setup: T('help.energy.setup'),
  },
  {
    id: 'thermostat',
    guide: ['Thermostats', 'Temperature schedule'],
    words: {
      en: /\bthermostats?\b|\bheating\b|\bcooling\b|\bnest\b|\b(heat|ac|a\/c|air con)\b.*\b(schedule|set|work)/,
      yue: /恆溫器/,
      zh: /恒温器/,
      vi: /máy điều nhiệt/,
    },
    say: T('help.thermostat.say'),
    q: T('help.thermostat.q'),
    links: [OPEN_HOME, OPEN_SCHEDULES],
  },
  {
    id: 'music',
    guide: ['Play music by voice and in Chat', 'Connect Spotify', 'Sonos speakers'],
    words: {
      en: /\bspotify\b|\bsonos\b|\bmusic\b|\bplaylists?\b|\bsongs?\b|\balbums?\b/,
      yue: /音樂|歌|播歌|spotify|sonos/,
      zh: /音乐|歌|放歌|spotify|sonos/,
      vi: /nhạc|bài hát|spotify|sonos/,
    },
    say: T('help.music.say'),
    q: T('help.music.q'),
    links: [{ label: T('help.link.open_music'), path: '/music' }, SETTINGS('spotify', T('help.link.spotify'))],
  },
  {
    id: 'people',
    guide: ['Household members'],
    words: {
      en: /\b(add|invite) (?:(?:a|my|another|new|the) )*(someone|somebody|person|people|users?|family|member|members|wife|husband|kids?|mum|mom|dad)\b|\binvite\b|\baccounts? for\b/,
      yue: /加(人|家人|用戶)|(家人|用戶|人)加入|邀請|開戶口/,
      zh: /加(人|家人|用户)|(家人|用户|人)加入|邀请|开账号/,
      vi: /thêm (người|thành viên|tài khoản)|mời/,
    },
    say: T('help.people.say'),
    q: T('help.people.q'),
    links: [SETTINGS('users', T('help.link.people'), true)],
    admin: true,
  },
  {
    id: 'wall',
    guide: ['Wall display'],
    words: {
      en: /\bwall (display|tablet|screen|mode)\b|\bkitchen tablet\b|\btablet on the wall\b/,
      yue: /牆上平板|掛牆|牆上顯示/,
      zh: /墙上平板|挂墙|墙上显示/,
      vi: /màn hình treo tường|máy tính bảng treo tường/,
    },
    say: T('help.wall.say'),
    q: T('help.wall.q'),
    links: [{ label: T('help.link.open_wall'), path: '/wall' }],
  },
  {
    id: 'lock',
    guide: ['Lock HomeHub on a phone'],
    words: {
      en: /\bpin\b|\block (homehub|the app|it)\b|\bpasscode\b/,
      yue: /密碼鎖|鎖住HomeHub|pin碼|PIN/i,
      zh: /密码锁|锁住HomeHub|pin码/i,
      vi: /mã pin|khóa homehub|khóa ứng dụng/,
    },
    say: T('help.lock.say'),
    q: T('help.lock.q'),
    links: [SETTINGS('lock', T('help.link.lock'))],
  },
  {
    id: 'backups',
    guide: ['Backups', 'Email backups'],
    words: {
      en: /\bback ?ups?\b|\brestore\b|\bmove (to|homehub)\b/,
      yue: /備份|還原/,
      zh: /备份|还原|恢复数据/,
      vi: /sao lưu|khôi phục/,
    },
    say: T('help.backups.say'),
    q: T('help.backups.q'),
    links: [SETTINGS('backups', T('help.link.backups'), true)],
    admin: true,
  },
  {
    id: 'activity',
    guide: ['Activity'],
    words: {
      en: /\bactivity\b|\bhistory\b|\b(who|what) (turned|switched)\b|\blog\b/,
      yue: /記錄|紀錄|邊個(開|熄|閂)/,
      zh: /记录|谁(开|关)(的|了)/,
      vi: /nhật ký|lịch sử|ai đã bật|ai đã tắt/,
    },
    say: T('help.activity.say'),
    q: T('help.activity.q'),
    links: [{ label: T('help.link.open_activity'), path: '/activity' }],
  },
  {
    id: 'protected',
    guide: ['Protected devices'],
    words: {
      en: /\bprotect(ed)?\b|\bstop (chat|voice|ai) (from )?(switching|turning)\b/,
      yue: /保護.{0,4}裝置|受保護|唔俾.{0,6}開關/,
      zh: /保护.{0,4}设备|受保护|不让.{0,6}开关/,
      vi: /bảo vệ thiết bị|thiết bị được bảo vệ/,
    },
    say: T('help.protected.say'),
    q: T('help.protected.q'),
    links: [DEVICES],
    admin: true,
  },
  {
    id: 'ai',
    guide: ['AI for Chat and voice', 'Set things up from Chat'],
    words: {
      en: /\bclaude\b|\bai\b|\banthropic\b|\bapi key\b|\bollama\b|\bsmarter\b/,
      yue: /claude|人工智能|ai|智能啲/i,
      zh: /claude|人工智能|ai|更智能/i,
      vi: /claude|trí tuệ nhân tạo|\bai\b/,
    },
    say: T('help.ai.say'),
    q: T('help.ai.q'),
    links: [AI],
    admin: true,
  },
  {
    id: 'remote',
    guide: ['Remote access'],
    words: {
      en: /\bremote(ly)?\b|\baway from home\b|\boutside (the|my) (house|home)\b|\btailscale\b|\bfrom (work|anywhere)\b/,
      yue: /出面用|喺出面|遙距|遠程|tailscale/,
      zh: /在外面用|远程|tailscale/,
      vi: /từ xa|ở ngoài|ra ngoài|khi đi vắng dùng|tailscale/,
    },
    say: T('help.remote.say'),
    q: T('help.remote.q'),
    links: [],
  },
];

// ── Is it a question about using HomeHub? ───────────────────────

/** Asking how something works or is done, in each language. A topic's words must be there too. */
const ASKING: Record<Lang, RegExp> = {
  en: /\bhow (do|can|does|should|would|could|will|to)\b|\bwhat (can|could) (i|we|you|homehub|it)\b|\bwhat (does|do|is|are|'s)\b.*\b(do|for|mean|work|works|add|change)\b|\bwhat('s| is| are) (a |an |the )?(sos|away mode|scenes?|check-?ins?|wall display|motion lights?|protected devices?|siri|claude|activity)\b|\bis (there|it) (a way|possible)\b|\bcan (i|we|homehub|it)\b|\b(can|could) you play (a|an|any) (songs?|albums?|playlists?|artists?|music)( by voice| in chat| with siri)?\W*$|\bwhere (do|can|is|are|should)\b|\bexplain\b|\btell me (about|how)\b|\bhelp (me )?(with|to set|set|understand|use)\b|\bteach me\b|\bshow me how\b|\b(i|we) (want|need|'d like|would like) to (know|learn|understand|set up)\b|\bguide\b|\binstructions?\b|\bwho (gets|is|will be|would be) (told|notified|alerted|called)\b/,
  yue: /點(樣|先|可以|設|整|用|加|改|開始|set|做|睇|知)|如何|可唔可以|可以點|有咩用|係咩|咩(嚟|黎)|識唔識|教(吓)?我|喺邊(度)?|邊度(設定|改|搵|加|睇)|會唔會|點運作|做啲咩|做咩|(通知|話俾|話畀)邊個|邊個(會)?(收到|知)/,
  zh: /怎么|怎樣|怎样|如何|能不能|可不可以|是什么|干什么|做什么|有什么用|教我|在哪|会不会|通知谁|谁(会)?(收到|知道)/,
  vi: /làm sao|làm thế nào|như thế nào|thế nào|cách (nào|để|dùng|cài|làm)|có thể .{0,30}không|là gì|làm (được )?gì|dùng để|hướng dẫn|chỉ (tôi|giúp)|ở đâu|ai (được|sẽ được) báo|báo cho ai|thêm gì/,
};

/** "What can HomeHub do?" in each language. */
const GENERAL: Record<Lang, RegExp> = {
  en: /\bwhat (can|could|else can) (you|homehub|it|this app|this) do\b|\bwhat (is|'s) homehub\b|\bwhat does homehub do\b|\bwhat (are|'s|is) (your|homehub'?s?) (features|abilities|capabilities)\b|\bwhat can i (ask|say|do)( here| with (you|homehub|this))?\b|\bwhat can homehub\b|\bwhat should i (try|ask)\b/,
  yue: /(你|HomeHub|佢|呢個app)?(可以|識|能夠)做(啲|到)?(咩|乜|乜嘢)|有(咩|乜嘢|啲咩)功能|我可以(問|講|叫你做)(咩|乜|啲咩)/i,
  zh: /(你|HomeHub|它)?(能|可以|会)做(些)?(什么|啥)|有(什么|哪些)功能|我可以(问|说)(什么|啥)/i,
  vi: /(bạn|homehub|nó|ứng dụng này) (có thể )?làm (được )?(những )?(gì|việc gì)|có (những )?(tính năng|chức năng) gì|tôi có thể (hỏi|nói|làm) gì/,
};

/** Asked through Siri or Chat in Chinese: the topic words are matched as typed; others lowercase. */
const lower = (text: string) => text.toLowerCase();

/** What's asked about, if this is a question about using HomeHub; null for anything else. */
export function helpQuestion(text: string): HelpAsked | null {
  const t = lower(text.trim());
  if (!t || t.length > 300) return null;
  const lang = questionLang(text) as Lang;
  // Chinese is matched as Cantonese and as Mandarin (a short question often has no word that tells them
  // apart), and anything may have English words in it.
  const langs: Lang[] = lang === 'yue' || lang === 'zh' ? ['yue', 'zh', 'en'] : lang === 'en' ? ['en'] : [lang, 'en'];
  const general = langs.some((l) => GENERAL[l].test(t));
  const asking = general || langs.some((l) => ASKING[l].test(t));
  if (!asking) return null;
  // "What can I do with scheduling?" is about schedules; "what can I do?" alone is the tour.
  // The one named first is what it's about: "how does SOS notify…" is SOS, "who gets told in an emergency" alerts.
  // At the same place, the longer words win: 每日報平安 is the check-in, not 每日 (every day).
  const at = (tp: Topic): { i: number; n: number } => {
    const hits = langs.map((l) => tp.words[l].exec(t)).filter((m): m is RegExpExecArray => !!m);
    if (!hits.length) return { i: -1, n: 0 };
    const first = hits.sort((a, b) => a.index - b.index || b[0].length - a[0].length)[0];
    return { i: first.index, n: first[0].length };
  };
  const topics = TOPICS.map((tp) => ({ tp, ...at(tp) })).filter((x) => x.i >= 0).sort((a, b) => a.i - b.i || b.n - a.n).map((x) => x.tp);
  if (topics.length) return { lang, topics: topics.slice(0, 2), general: false };
  return general ? { lang, topics: [], general: true } : null;
}

// ── Answers ─────────────────────────────────────────────────────

/** Once a day for each person: who was last told about Claude, and on which day. */
const hinted = new Map<string, string>();
const today = () => new Date().toISOString().slice(0, 10);

/** Claude could have done more here: say so, at most once a day for each person. Never through Siri. */
function hintFor(ctx: HelpContext, claude: boolean): HelpExtras['hint'] {
  if (claude || ctx.who.startsWith('siri:')) return undefined;
  if (hinted.get(ctx.who) === today()) return undefined;
  hinted.set(ctx.who, today());
  return ctx.admin ? 'admin' : 'member';
}

/** For tests. */
export function forgetHints(): void { hinted.clear(); }

/** The hint alone, under an answer this HomeHub's own model gave (nlp.service.ts). */
export function claudeHint(ctx: HelpContext): HelpExtras['hint'] { return hintFor(ctx, false); }

function linksFor(topics: Topic[], ctx: HelpContext, lang: Lang): HelpLink[] {
  const out: HelpLink[] = [];
  for (const tp of topics) {
    for (const l of tp.links) {
      if (l.admin && !ctx.admin) continue;
      if (out.some((o) => o.path === l.path && JSON.stringify(o.query ?? {}) === JSON.stringify(l.query ?? {}))) continue;
      out.push({ label: l.label[lang], path: l.path, ...(l.query ? { query: l.query } : {}) });
    }
  }
  return out.slice(0, 3);
}

/** Questions to tap next: other topics, not the ones just answered. */
function nextQuestions(asked: Topic[], lang: Lang, prefer: string[] = []): string[] {
  const ids = new Set(asked.map((t) => t.id));
  const order = [...prefer, 'sos', 'schedules', 'scenes', 'away', 'checkin', 'map', 'siri'];
  const out: string[] = [];
  for (const id of order) {
    const tp = TOPICS.find((t) => t.id === id);
    if (tp && !ids.has(id) && !out.includes(tp.q[lang])) out.push(tp.q[lang]);
    if (out.length === 3) break;
  }
  return out;
}

function personalLine(tp: Topic, ctx: HelpContext, lang: Lang): string | null {
  try { return tp.personal?.(ctx, lang) ?? null; }
  catch (err) { logger.warn({ err, topic: tp.id }, 'Help: this home’s setup not read'); return null; }
}

/**
 * HomeHub's own answer, without Claude: the first topic's summary, this home's setup for it, and what
 * to do next. claude: Claude is in use (it couldn't answer this time), so it's only suggested, not sold.
 */
export function answerHelp(asked: HelpAsked, ctx: HelpContext, claude: boolean): { response: string; help: HelpExtras } {
  const { lang } = asked;
  if (asked.general) return tour(ctx, lang, claude);
  const tp = asked.topics[0];
  const parts = [tp.say[lang]];
  const mine = personalLine(tp, ctx, lang);
  if (mine) parts.push(mine);
  if (tp.setup && claude && (ctx.admin || !tp.admin)) parts.push(say('help.try_saying', lang, { example: tp.setup[lang] }));
  if (tp.admin && !ctx.admin) parts.push(say('help.admin_only', lang, { name: adminName() }));
  const hint = tp.setup ? hintFor(ctx, claude) : undefined;
  return {
    response: parts.join(lang === 'en' || lang === 'vi' ? ' ' : ''),
    help: { links: linksFor(asked.topics, ctx, lang), suggestions: nextQuestions(asked.topics, lang), ...(hint ? { hint } : {}) },
  };
}

// ── "What can HomeHub do?" ──────────────────────────────────────

interface HomeCounts { lights: number; thermostats: number; cameras: number; speakers: number; vacuums: number; garage: number; scenes: number; schedules: number; checkins: number; floors: number; siri: number }

function homeCounts(ctx: HelpContext): HomeCounts {
  const kinds = (() => {
    try { return getDb().prepare('SELECT driver_type FROM devices').all() as { driver_type: string | null }[]; } catch { return []; }
  })();
  const by = (t: string) => kinds.filter((k) => k.driver_type === t).length;
  const uid = userIdOf(ctx.who);
  return {
    lights: kinds.filter((k) => !['wyze', 'meross', 'roomba', 'sonos', 'lgtv', 'honeywell'].includes(k.driver_type ?? '')).length,
    thermostats: count('SELECT COUNT(*) n FROM thermostats'),
    cameras: by('wyze') + count('SELECT COUNT(*) n FROM ip_cameras'),
    speakers: by('sonos'),
    vacuums: by('roomba'),
    garage: by('meross'),
    scenes: count('SELECT COUNT(*) n FROM scenes'),
    schedules: count('SELECT COUNT(*) n FROM schedules'),
    checkins: count('SELECT COUNT(*) n FROM checkins'),
    floors: count('SELECT COUNT(*) n FROM floor_maps'),
    siri: uid === null ? 0 : count('SELECT COUNT(*) n FROM voice_keys WHERE user_id = ?', uid),
  };
}

type TourId = 'help.tour.lights' | `help.tour.${'thermostat' | 'camera' | 'speaker' | 'garage'}_one` | `help.tour.${'thermostats' | 'cameras' | 'speakers' | 'garages'}`;

function tour(ctx: HelpContext, lang: Lang, claude: boolean): { response: string; help: HelpExtras } {
  const c = homeCounts(ctx);
  const has: string[] = [];
  // What this home has: one of each, or how many.
  const add = (n: number, one: TourId, many: TourId = one) => { if (n > 0) has.push(say(n === 1 ? one : many, lang, { n })); };
  add(c.lights, 'help.tour.lights');
  add(c.thermostats, 'help.tour.thermostat_one', 'help.tour.thermostats');
  add(c.cameras, 'help.tour.camera_one', 'help.tour.cameras');
  add(c.speakers, 'help.tour.speaker_one', 'help.tour.speakers');
  if (c.vacuums > 0) has.push(say('help.tour.vacuum', lang));
  add(c.garage, 'help.tour.garage_one', 'help.tour.garages');
  const first = has.length ? say('help.tour.runs', lang, { things: has }) : say('help.tour.runs_any', lang);
  const can = say('help.tour.can', lang);
  // Not tried yet: offered first, as questions to tap.
  const untried: string[] = [];
  if (!c.schedules) untried.push('schedules');
  if (!c.scenes) untried.push('scenes');
  if (!c.checkins) untried.push('checkin');
  if (!c.floors) untried.push('map');
  if (!c.siri) untried.push('siri');
  const parts = [first, can];
  if (claude) parts.push(say('help.tour.claude', lang));
  parts.push(say('help.tour.ask_me', lang));
  const hint = hintFor(ctx, claude);
  return {
    response: parts.join(lang === 'en' || lang === 'vi' ? ' ' : ''),
    help: { links: [], suggestions: nextQuestions([], lang, untried), ...(hint ? { hint } : {}) },
  };
}

// ── For Claude ──────────────────────────────────────────────────

const MAX_GUIDE_CHARS = 9_000;

/** The guide's text for these topics: each heading's own section and the ones under it, up to a limit. */
export function guideText(topics: Topic[]): string {
  const out: string[] = [];
  let used = 0;
  const seen = new Set<string>();
  for (const title of topics.flatMap((t) => t.guide)) {
    const i = GUIDE_SECTIONS.findIndex((s) => s.title === title);
    if (i < 0 || seen.has(title)) continue;
    const level = GUIDE_SECTIONS[i].level;
    for (let j = i; j < GUIDE_SECTIONS.length && (j === i || GUIDE_SECTIONS[j].level > level); j++) {
      const s = GUIDE_SECTIONS[j];
      if (seen.has(s.title)) continue;
      seen.add(s.title);
      const block = `${'#'.repeat(s.level)} ${s.title}\n${s.text}`;
      if (used + block.length > MAX_GUIDE_CHARS) return out.join('\n\n');
      out.push(block);
      used += block.length;
    }
  }
  return out.join('\n\n');
}

/** What Claude is told, on top of Chat's usual instructions, for a question about using HomeHub. */
export function helpInstructions(asked: HelpAsked, ctx: HelpContext): string {
  const facts = asked.topics.map((tp) => personalLine(tp, ctx, 'en')).filter(Boolean);
  const canSetUp = asked.topics.filter((tp) => tp.setup).map((tp) => `${tp.id} (for example "${tp.setup!.en}")`);
  const admin = ctx.admin ? '' : `\nThey aren't an admin: anything only admins can change (adding devices, settings, schedules, scenes, check-ins, the map), they should ask an admin${adminName() ? ` such as ${adminName()}` : ''}.`;
  return `

This message asks how to use HomeHub. Answer only this latest question, without remarks about earlier answers in the conversation, from the user guide below and the facts about this home, in the language they wrote in, in up to four short sentences of plain text. The guide marks screen and button names with ** for bold: never copy the asterisks or any other markdown. Name screens and buttons as the guide does. Never describe a feature the guide doesn't have; if the guide doesn't say, say you're not sure and where to look. Buttons to the right screens are shown under your answer, so don't spell out web addresses.
${canSetUp.length ? `Your tools can set this up for them: ${canSetUp.join('; ')}. If they've given what's needed, call the tool, then say plainly what was done (reminders and check-ins are read back and asked first). If not, end by offering to do it and say what to tell you.` : 'Nothing here can be set up from Chat: tell them where to go instead.'}${admin}
${facts.length ? `\nFacts about this home:\n${facts.map((f) => `- ${f}`).join('\n')}` : ''}

User guide:
${guideText(asked.topics)}`;
}

/** Claude's answer as plain text: the guide's **bold**, headings and backticks taken out, if it copied them. */
export function plainAnswer(text: string): string {
  return text.replace(/\*\*(.+?)\*\*/g, '$1').replace(/__(.+?)__/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/^#{1,6}\s+/gm, '').replace(/\*\*/g, '').trim();
}

/** The buttons and next questions under Claude's answer, as under HomeHub's own. */
export function helpExtras(asked: HelpAsked, ctx: HelpContext): HelpExtras {
  return { links: linksFor(asked.topics, ctx, asked.lang), suggestions: nextQuestions(asked.topics, asked.lang) };
}
