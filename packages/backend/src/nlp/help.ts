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

const L = (en: string, yue: string, zh: string, vi: string): Words => ({ en, yue, zh, vi });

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
  const rest = more > 0 ? { en: ` and ${more} more`, vi: ` và ${more} cái khác`, yue: `同另外${more}個`, zh: `和另外${more}个` }[lang] : '';
  return shown.join(sep) + rest;
}

/** "the HomeHub app on 2 phones (Jeff and Mum) and 1 email address", or null when nobody would be told. */
function toldWords(lang: Lang): string | null {
  const a = audience();
  const parts: string[] = [];
  if (lang === 'en') {
    if (a.phones) parts.push(`${a.phones} ${a.phones === 1 ? 'phone' : 'phones'}${a.people.length ? ` (${names(a.people, 'en', 4)})` : ''}`);
    if (a.emails) parts.push(`${a.emails} email ${a.emails === 1 ? 'address' : 'addresses'}`);
    return parts.length ? parts.join(' and ') : null;
  }
  if (a.phones) parts.push({ vi: `${a.phones} điện thoại`, yue: `${a.phones}部手機`, zh: `${a.phones}部手机` }[lang]);
  if (a.emails) parts.push({ vi: `${a.emails} địa chỉ email`, yue: `${a.emails}個電郵地址`, zh: `${a.emails}个邮箱` }[lang]);
  return parts.length ? parts.join(lang === 'vi' ? ' và ' : lang === 'yue' ? '同' : '和') : null;
}

/** Whether this person's own phone gets HomeHub's alerts. Null when it isn't known who's asking. */
function ownPhoneOn(ctx: HelpContext): boolean | null {
  const id = userIdOf(ctx.who);
  return id === null ? null : count('SELECT COUNT(*) n FROM push_subscriptions WHERE user_id = ?', id) > 0;
}

const OWN_PHONE_OFF = L(
  'Your own phone isn’t getting HomeHub notifications yet: turn them on in Settings → Notifications on it.',
  '你自己部手機仲未收到HomeHub通知：喺部手機打開「設定 → 通知」。',
  '你自己的手机还没收到HomeHub通知：在手机上打开“设置 → 通知”。',
  'Điện thoại của bạn chưa nhận thông báo HomeHub: hãy bật trong Cài đặt → Thông báo trên điện thoại đó.',
);

const NOBODY_TOLD = L(
  'Right now nobody would be told: each person turns on notifications in Settings → Notifications on their own phone.',
  '而家未有人會收到通知：每個人喺自己部手機打開「設定 → 通知」。',
  '现在还没有人会收到通知：每个人在自己的手机上打开“设置 → 通知”。',
  'Hiện chưa ai nhận được thông báo: mỗi người bật thông báo trong Cài đặt → Thông báo trên điện thoại của mình.',
);

// ── Buttons ─────────────────────────────────────────────────────

const SETTINGS = (section: string, label: Words, admin = false): Link => ({ label, path: '/settings', query: { section }, admin });
const OPEN_SCHEDULES: Link = { label: L('Open Schedules', '打開時間表', '打开时间表', 'Mở Lịch'), path: '/schedules' };
const OPEN_FAMILY: Link = { label: L('Open Family', '打開家人', '打开家人', 'Mở Gia đình'), path: '/family' };
const OPEN_HOME: Link = { label: L('Open Home', '打開主頁', '打开主页', 'Mở Trang chủ'), path: '/dashboard' };
const NOTIFICATIONS = SETTINGS('notifications', L('Notifications on this phone', '呢部手機嘅通知', '这部手机的通知', 'Thông báo trên điện thoại này'));
const DEVICES = SETTINGS('devices', L('Settings → Devices', '設定 → 裝置', '设置 → 设备', 'Cài đặt → Thiết bị'));
const AI = SETTINGS('ai', L('Settings → AI', '設定 → AI', '设置 → AI', 'Cài đặt → AI'), true);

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
    say: L(
      'Someone at home can call for help by saying “help me”, 救命 or “cứu tôi với” to a speaker, by holding the Call for help button on Family for 2 seconds, or with a button by the bed. Everyone with HomeHub notifications on gets an urgent alert at once, and the alert email addresses get an email, again every 5 minutes until someone taps “I’m on it”; then the speaker says who’s coming. HomeHub doesn’t call 911.',
      '屋企有人需要幫手，可以對住喇叭講「救命」、「help me」或者「cứu tôi với」，或者喺「家人」頁㩒住「求救」掣兩秒，或者用床邊嘅按鈕。所有開咗HomeHub通知嘅手機即刻收到緊急通知，警報電郵地址都會收到電郵，每5分鐘再通知一次，直到有人㩒「我嚟緊」；之後喇叭會講邊個嚟緊。HomeHub唔會打999或911。',
      '家里有人需要帮助时，可以对音箱说“救命”、“help me”或“cứu tôi với”，或在“家人”页按住“求救”按钮2秒，或用床边的按钮。所有开了HomeHub通知的手机会立刻收到紧急通知，报警邮箱也会收到邮件，每5分钟再通知一次，直到有人点“我来了”；然后音箱会说谁在路上。HomeHub不会拨打急救电话。',
      'Người ở nhà có thể kêu cứu bằng cách nói “cứu tôi với”, “help me” hoặc 救命 với loa, giữ nút Kêu cứu trên trang Gia đình 2 giây, hoặc bấm nút cạnh giường. Mọi điện thoại bật thông báo HomeHub nhận cảnh báo khẩn ngay, các địa chỉ email cảnh báo nhận email, và lặp lại mỗi 5 phút đến khi có người bấm “Tôi đang đến”; rồi loa sẽ nói ai đang đến. HomeHub không gọi 911.',
    ),
    q: L('How does SOS work?', 'SOS點樣用？', 'SOS怎么用？', 'SOS hoạt động thế nào?'),
    links: [OPEN_FAMILY, { label: L('The SOS button page', '求救掣專頁', '求救按钮专页', 'Trang nút SOS'), path: '/family/sos' }, NOTIFICATIONS],
    personal: (ctx, lang) => {
      const told = toldWords(lang);
      const own = ownPhoneOn(ctx);
      const head = told
        ? { en: `In this home a call for help reaches ${told}.`, yue: `喺呢個屋企，求救會通知${told}。`, zh: `在这个家里，求救会通知${told}。`, vi: `Trong nhà này, lời kêu cứu sẽ đến ${told}.` }[lang]
        : NOBODY_TOLD[lang];
      return own === false && told ? `${head} ${OWN_PHONE_OFF[lang]}` : head;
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
    say: L(
      'Alerts (a call for help, a missed check-in, a water leak) go to every phone with HomeHub notifications on, and to the email addresses an admin sets for alerts. Each person turns notifications on in Settings → Notifications on their own phone; to make them ring through Do Not Disturb, allow HomeHub in the phone’s settings.',
      '警報（求救、冇報平安、漏水）會發去所有開咗HomeHub通知嘅手機，同埋管理員設定嘅警報電郵。每個人喺自己部手機打開「設定 → 通知」；想喺「請勿打擾」都響，就喺手機設定入面容許HomeHub。',
      '警报（求救、没报平安、漏水）会发到所有开了HomeHub通知的手机，以及管理员设置的报警邮箱。每个人在自己的手机上打开“设置 → 通知”；想在“勿扰模式”下也响，就在手机设置里允许HomeHub。',
      'Cảnh báo (kêu cứu, lỡ báo bình an, rò nước) gửi đến mọi điện thoại bật thông báo HomeHub, và các địa chỉ email cảnh báo do quản trị viên đặt. Mỗi người bật thông báo trong Cài đặt → Thông báo trên điện thoại của mình; để chuông kêu cả khi Không làm phiền, hãy cho phép HomeHub trong cài đặt điện thoại.',
    ),
    q: L('Who gets told in an emergency?', '有事會通知邊個？', '出事会通知谁？', 'Ai được báo khi khẩn cấp?'),
    links: [NOTIFICATIONS, OPEN_FAMILY],
    personal: (ctx, lang) => {
      const told = toldWords(lang);
      const own = ownPhoneOn(ctx);
      const head = told
        ? { en: `Right now alerts reach ${told}.`, yue: `而家警報會通知${told}。`, zh: `现在警报会通知${told}。`, vi: `Hiện cảnh báo đến ${told}.` }[lang]
        : NOBODY_TOLD[lang];
      return own === false && told ? `${head} ${OWN_PHONE_OFF[lang]}` : own === true
        ? `${head} ${{ en: 'Your phone is one of them.', yue: '你部手機都喺入面。', zh: '你的手机也在其中。', vi: 'Điện thoại của bạn cũng nằm trong đó.' }[lang]}`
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
    say: L(
      'A daily check-in is for someone who lives alone: open Family, then Daily check-in, and enter who it’s for, when to start looking and when to check by. If nothing at home shows they’re up by then (a light switched, motion, the app, voice, water), the family is told. Tick Ask at home first and the speakers ask them before anyone is told.',
      '每日報平安係俾一個人住嘅家人用：打開「家人」→「每日報平安」，填邊個、幾點開始睇同幾點之前要有動靜。如果到時屋企冇任何動靜（開關燈、有人郁、用App、講嘢、用水），就會通知家人。剔「先喺屋企問」，喇叭會先問佢，先至通知其他人。',
      '每日报平安是给独居的家人用的：打开“家人”→“每日报平安”，填写是谁、几点开始看、几点前要有动静。如果到时家里没有任何动静（开关灯、有人走动、用App、说话、用水），就会通知家人。勾选“先在家里问”，音箱会先问一声，再通知其他人。',
      'Báo bình an hằng ngày dành cho người sống một mình: mở Gia đình → Báo bình an hằng ngày, nhập người đó, giờ bắt đầu theo dõi và giờ phải có hoạt động. Nếu đến giờ đó trong nhà không có dấu hiệu nào (bật đèn, chuyển động, ứng dụng, giọng nói, nước), gia đình sẽ được báo. Chọn Hỏi ở nhà trước để loa hỏi người đó trước.',
    ),
    q: L('How does the daily check-in work?', '每日報平安點用？', '每日报平安怎么用？', 'Báo bình an hằng ngày hoạt động thế nào?'),
    links: [OPEN_FAMILY],
    setup: L('Tell us if there’s no activity at Mum’s by 10 AM', '如果阿媽朝早10點前冇動靜就通知我哋', '如果妈妈早上10点前没动静就通知我们', 'Báo cho chúng tôi nếu đến 10 giờ sáng nhà mẹ không có hoạt động'),
    admin: true,
    personal: (_ctx, lang) => {
      let list: string[] = [];
      try { list = listCheckins().map((c) => c.name); } catch { /* none */ }
      if (!list.length) return null;
      return { en: `This home has a check-in for ${names(list, 'en')}.`, yue: `呢個屋企已經有${names(list, 'yue')}嘅報平安。`, zh: `这个家已经有${names(list, 'zh')}的报平安。`, vi: `Nhà này đã có báo bình an cho ${names(list, 'vi')}.` }[lang];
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
    say: L(
      'Spoken reminders are on the Family page, under Spoken reminders: the speakers say what you choose at a time and on the days you pick, such as “Time to take your medicine”, and can ask if it’s done and tell the family if nobody says yes.',
      '講出嚟嘅提醒喺「家人」頁嘅「語音提醒」：喇叭會喺你揀嘅時間同日子講你想講嘅嘢，例如「夠鐘食藥喇」，仲可以問做咗未，冇人答「係」就通知家人。',
      '语音提醒在“家人”页的“语音提醒”：音箱会在你选的时间和日子说你想说的话，比如“该吃药了”，还可以问做了没有，没人回答“是”就通知家人。',
      'Lời nhắc bằng giọng nói nằm trên trang Gia đình, mục Lời nhắc: loa sẽ nói điều bạn chọn vào giờ và ngày bạn chọn, ví dụ “Đến giờ uống thuốc rồi”, có thể hỏi đã làm chưa và báo gia đình nếu không ai trả lời có.',
    ),
    q: L('How do spoken reminders work?', '語音提醒點用？', '语音提醒怎么用？', 'Lời nhắc bằng giọng nói hoạt động thế nào?'),
    links: [OPEN_FAMILY],
    setup: L('Remind Mum to take her medicine at 9 every morning', '每朝9點提醒阿媽食藥', '每天早上9点提醒妈妈吃药', 'Nhắc mẹ uống thuốc lúc 9 giờ mỗi sáng'),
    personal: (_ctx, lang) => {
      let n = 0;
      try { n = listReminders().length; } catch { /* none */ }
      if (!n) return null;
      return { en: `This home has ${n} spoken ${n === 1 ? 'reminder' : 'reminders'}.`, yue: `呢個屋企有${n}個語音提醒。`, zh: `这个家有${n}个语音提醒。`, vi: `Nhà này có ${n} lời nhắc.` }[lang];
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
    say: L(
      'On Home, choose Map. An admin adds a picture of each floor: a floor plan, a photo of a sketch, or a robot vacuum’s map (crop the phone’s status bar and buttons out first). For another floor, select Edit map, then + Floor. Pick each room from the list and tap where it is, name the floor, such as Upstairs, and select Done. With two floors or more, buttons above the map switch between them.',
      '喺主頁揀「地圖」。管理員為每層加一張圖：平面圖、手畫草圖嘅相，或者吸塵機器人App嘅地圖（先裁走手機頂部同底部）。要加另一層，揀「編輯地圖」再揀「+ 樓層」。喺清單揀每個房，㩒佢喺圖上嘅位置，幫樓層改名（例如「樓上」），再揀「完成」。有兩層或以上，地圖上面會有掣切換。',
      '在主页选“地图”。管理员为每层加一张图：平面图、手绘草图的照片，或扫地机器人App的地图（先裁掉手机顶部和底部）。要加另一层，选“编辑地图”再选“+ 楼层”。在列表里选每个房间，点它在图上的位置，给楼层起名（比如“楼上”），再选“完成”。有两层或以上，地图上方会有按钮切换。',
      'Trên Trang chủ, chọn Bản đồ. Quản trị viên thêm ảnh cho mỗi tầng: sơ đồ nhà, ảnh bản vẽ tay, hoặc bản đồ của robot hút bụi (cắt bỏ thanh trạng thái và nút của điện thoại trước). Để thêm tầng khác, chọn Sửa bản đồ rồi + Tầng. Chọn từng phòng trong danh sách và chạm vào vị trí của nó, đặt tên tầng (ví dụ Tầng trên), rồi chọn Xong. Khi có từ hai tầng, các nút phía trên bản đồ để chuyển tầng.',
    ),
    q: L('How do I add a second floor to the map?', '地圖點樣加第二層？', '地图怎么加第二层？', 'Làm sao thêm tầng hai vào bản đồ?'),
    links: [{ label: L('Open the map', '打開地圖', '打开地图', 'Mở bản đồ'), path: '/dashboard', query: { view: 'map' } }],
    admin: true,
    personal: (_ctx, lang) => {
      let floors: string[] = [];
      try { floors = (getDb().prepare('SELECT name FROM floor_maps ORDER BY position, id').all() as { name: string }[]).map((f) => f.name); } catch { /* none */ }
      if (!floors.length) return { en: 'This home has no map yet.', yue: '呢個屋企仲未有地圖。', zh: '这个家还没有地图。', vi: 'Nhà này chưa có bản đồ.' }[lang];
      return { en: `The map has ${floors.length === 1 ? 'one floor' : `${floors.length} floors`}: ${names(floors, 'en', 5)}.`, yue: `地圖有${floors.length}層：${names(floors, 'yue', 5)}。`, zh: `地图有${floors.length}层：${names(floors, 'zh', 5)}。`, vi: `Bản đồ có ${floors.length} tầng: ${names(floors, 'vi', 5)}.` }[lang];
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
    say: L(
      'Open Schedules to add a time for a device: on chosen days at a time, at sunrise or sunset (such as 15 minutes before sunset), or a while after it turns on. Coming up, at the top, shows what runs next, and each schedule’s switch pauses it. For a timer just once, say “turn on the porch light for 30 minutes”.',
      '打開「時間表」幫裝置加時間：揀日子同時間、日出或日落（例如日落前15分鐘），或者開咗之後一段時間。最頂嘅「即將」會顯示下一個，每個時間表都有掣可以暫停。只係一次嘅計時，講「開門口燈30分鐘」就得。',
      '打开“时间表”给设备加时间：选日子和时间、日出或日落（比如日落前15分钟），或开了之后一段时间。顶部“即将”显示下一个，每个时间表都有开关可以暂停。只要一次的定时，说“开门口灯30分钟”就行。',
      'Mở Lịch để thêm giờ cho thiết bị: vào các ngày và giờ chọn sẵn, lúc bình minh hoặc hoàng hôn (ví dụ 15 phút trước hoàng hôn), hoặc một lúc sau khi bật. Mục Sắp tới ở trên cùng cho biết việc tiếp theo, và công tắc của mỗi lịch để tạm dừng. Hẹn giờ một lần thì nói “bật đèn hiên 30 phút”.',
    ),
    q: L('What can I do with schedules?', '時間表可以做咩？', '时间表能做什么？', 'Lịch có thể làm gì?'),
    links: [OPEN_SCHEDULES],
    setup: L('Turn the porch light on at sunset every day', '每日日落開門口燈', '每天日落开门口灯', 'Bật đèn hiên lúc hoàng hôn mỗi ngày'),
    admin: true,
    personal: (_ctx, lang) => {
      const n = count('SELECT COUNT(*) n FROM schedules');
      return n ? { en: `This home has ${n} ${n === 1 ? 'schedule' : 'schedules'}.`, yue: `呢個屋企有${n}個時間表。`, zh: `这个家有${n}个时间表。`, vi: `Nhà này có ${n} lịch.` }[lang] : null;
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
    say: L(
      'A scene sets several devices at once, each its own way: “Goodnight” can turn off the living room and turn on the porch light. Open Scenes, create one, choose On, Off or Skip for each device, and save it. Run it there, on the wall display, or by saying “run Goodnight” in Chat or to a speaker.',
      '場景一次過設定幾樣裝置，每樣可以唔同：「晚安」可以熄客廳、開門口燈。打開「場景」，新增一個，每樣裝置揀開、熄或者略過，再儲存。喺嗰度、牆上平板，或者喺Chat或對喇叭講「執行晚安」都得。',
      '场景一次设定几样设备，每样可以不同：“晚安”可以关客厅、开门口灯。打开“场景”，新建一个，每样设备选开、关或跳过，再保存。在那里、墙上平板，或在Chat或对音箱说“执行晚安”都可以。',
      'Ngữ cảnh đặt nhiều thiết bị cùng lúc, mỗi cái một kiểu: “Chúc ngủ ngon” có thể tắt phòng khách và bật đèn hiên. Mở Ngữ cảnh, tạo mới, chọn Bật, Tắt hoặc Bỏ qua cho từng thiết bị rồi lưu. Chạy ở đó, trên màn hình treo tường, hoặc nói “chạy Chúc ngủ ngon” trong Chat hay với loa.',
    ),
    q: L('How do scenes work?', '場景點用？', '场景怎么用？', 'Ngữ cảnh hoạt động thế nào?'),
    links: [{ label: L('Open Scenes', '打開場景', '打开场景', 'Mở Ngữ cảnh'), path: '/scenes' }],
    admin: true,
    personal: (_ctx, lang) => {
      let list: string[] = [];
      try { list = (getDb().prepare('SELECT name FROM scenes ORDER BY name').all() as { name: string }[]).map((s) => s.name); } catch { /* none */ }
      if (!list.length) return null;
      return { en: `This home’s scenes: ${names(list, 'en', 4)}.`, yue: `呢個屋企嘅場景：${names(list, 'yue', 4)}。`, zh: `这个家的场景：${names(list, 'zh', 4)}。`, vi: `Các ngữ cảnh của nhà này: ${names(list, 'vi', 4)}.` }[lang];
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
    say: L(
      'For when everyone’s out for a day or more: on Home, select ✈ Away mode…, choose when you’re back, and Start Away mode. Thermostats go to away temperatures, water use is watched as a possible leak, paused cameras resume, check-ins wait, and chosen lamps go on and off in the evening so the house looks lived in: an admin taps each lamp to choose it, and it turns blue. An hour before you’re back, thermostats go back to normal; the rest stays on until you’re home: disarm the alarm, tap I’m back, or say “I’m home”. It can also arm the alarm as it starts.',
      '全家出門一日或以上嘅時候用：喺主頁揀「✈ 離家模式…」，揀幾時返，再「開始離家模式」。恆溫器會轉去離家溫度，用水會當係可能漏水嚟監察，暫停咗嘅鏡頭會恢復，報平安會暫停，揀咗嘅燈夜晚會開開熄熄，似有人喺屋企（管理員㩒每盞燈揀，揀咗會變藍色）。返屋企前一個鐘恆溫器會返回正常，其他嘢會繼續到你返到屋企：解除警報、㩒「我返咗嚟」，或者講「我返嚟喇」。開始嗰陣仲可以順便開警報。',
      '全家外出一天或以上时用：在主页选“✈ 离家模式…”，选什么时候回来，再“开始离家模式”。恒温器会调到离家温度，用水会当作可能漏水来监测，暂停的摄像头会恢复，报平安会暂停，选好的灯晚上会开开关关，像有人在家（管理员点每盏灯来选，选中的会变蓝）。回家前一小时恒温器会恢复正常，其他的会继续到你到家：解除警报、点“我回来了”，或者说“我回来了”。开始时还可以顺便开启警报。',
      'Khi cả nhà đi vắng từ một ngày trở lên: trên Trang chủ, chọn ✈ Chế độ vắng nhà…, chọn ngày về rồi Bắt đầu. Máy điều nhiệt chuyển sang nhiệt độ vắng nhà, nước dùng được theo dõi như rò rỉ, camera tạm dừng sẽ chạy lại, báo bình an tạm chờ, và đèn đã chọn bật tắt buổi tối như có người ở nhà (quản trị viên chạm vào từng đèn để chọn, đèn được chọn chuyển màu xanh). Một giờ trước khi bạn về, máy điều nhiệt trở lại bình thường; phần còn lại tiếp tục cho đến khi bạn về nhà: tắt báo động, bấm Tôi đã về, hoặc nói “Tôi về rồi”. Khi bắt đầu, nó cũng có thể bật báo động.',
    ),
    q: L('What does Away mode do?', '離家模式做啲咩？', '离家模式做什么？', 'Chế độ vắng nhà làm gì?'),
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
    say: L(
      'Motion lights turn a light on when someone arrives and off once the room has been empty for a while. They need a first-generation Shelly Motion: open Sensors, select + Add motion light under Motion lights, choose the light and the minutes, then connect the sensor. You can have it work only when it’s dark.',
      '感應燈有人嚟就開，房冇人一段時間就熄。要用第一代Shelly Motion：打開「感應器」，喺「感應燈」揀「+ 加感應燈」，揀燈同分鐘，再連接感應器。可以設定淨係天黑先開。',
      '感应灯有人来就开，房间没人一段时间就关。需要第一代Shelly Motion：打开“传感器”，在“感应灯”选“+ 添加感应灯”，选灯和分钟，再连接传感器。可以设置只在天黑时开。',
      'Đèn cảm ứng bật khi có người đến và tắt khi phòng trống một lúc. Cần Shelly Motion đời đầu: mở Cảm biến, chọn + Thêm đèn cảm ứng dưới mục Đèn cảm ứng, chọn đèn và số phút, rồi kết nối cảm biến. Có thể đặt chỉ bật khi trời tối.',
    ),
    q: L('How do motion lights work?', '感應燈點設定？', '感应灯怎么设置？', 'Đèn cảm ứng cài thế nào?'),
    links: [{ label: L('Open Sensors', '打開感應器', '打开传感器', 'Mở Cảm biến'), path: '/sensors' }],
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
    say: L(
      'An iPhone or iPad uses HomeHub through Siri: open Settings → Siri on that device (at HomeHub’s https:// address), make a Siri key, and follow the steps to add a Shortcut. Then say “Hey Siri, HomeHub” and your command, and Siri says HomeHub’s answer. Each device gets its own key. Since iOS and iPadOS 27.2, start a Cantonese, Mandarin or Vietnamese shortcut by tapping it, such as from the Home Screen: started by “Hey Siri”, it hears English.',
      'iPhone或者iPad用Siri控制HomeHub：喺嗰部機打開「設定 → Siri」（用HomeHub嘅https://地址），整一條Siri鎖匙，跟住步驟加捷徑。之後講「Hey Siri，屋企」再講指令，Siri會講HomeHub嘅回覆。每部機有自己嘅鎖匙。由iOS同iPadOS 27.2開始，廣東話、普通話同越南話嘅捷徑要㩒嚟開（例如喺主畫面）：用「Hey Siri」開嘅話，佢會當英文聽。',
      'iPhone或iPad通过Siri控制HomeHub：在那部设备上打开“设置 → Siri”（用HomeHub的https://地址），生成一个Siri密钥，按步骤添加快捷指令。然后说“嘿Siri，我家”再说指令，Siri会说出HomeHub的回复。每部设备有自己的密钥。从iOS和iPadOS 27.2开始，粤语、普通话和越南语的快捷指令要点按启动（比如从主屏幕）：用“嘿Siri”启动的话，它会按英语来听。',
      'iPhone hoặc iPad dùng HomeHub qua Siri: mở Cài đặt → Siri trên thiết bị đó (ở địa chỉ https:// của HomeHub), tạo khóa Siri và làm theo các bước để thêm Phím tắt. Rồi nói “Hey Siri, Nhà tôi” và lệnh của bạn, Siri sẽ đọc câu trả lời. Mỗi thiết bị có khóa riêng. Từ iOS và iPadOS 27.2, hãy chạm để mở phím tắt tiếng Quảng Đông, tiếng Phổ thông hoặc tiếng Việt, chẳng hạn từ Màn hình chính: mở bằng “Hey Siri” thì nó nghe thành tiếng Anh.',
    ),
    q: L('How do I use HomeHub with Siri?', '點樣用Siri控制HomeHub？', '怎么用Siri控制HomeHub？', 'Dùng HomeHub với Siri thế nào?'),
    links: [SETTINGS('siri', L('Set up Siri', '設定Siri', '设置Siri', 'Cài Siri'))],
    personal: (ctx, lang) => {
      const id = userIdOf(ctx.who);
      if (id === null) return null;
      const n = count('SELECT COUNT(*) n FROM voice_keys WHERE user_id = ?', id);
      return n ? { en: `You have ${n} Siri ${n === 1 ? 'key' : 'keys'}.`, yue: `你有${n}條Siri鎖匙。`, zh: `你有${n}个Siri密钥。`, vi: `Bạn có ${n} khóa Siri.` }[lang] : null;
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
    say: L(
      'HomeHub can share lights and plugs with Apple Home, Google Home and Alexa, so “Hey Google, turn on the porch light for 10 minutes” works too. An admin turns it on in Settings → Alexa, Google & Apple Home, ticks the devices, and scans the code shown there in each app. Apple Home needs an Apple TV or HomePod as the home hub; Google Home needs a free test project at console.home.google.com first; Alexa needs an Echo that supports Matter. Each device has one name there: type a shorter one under Name in other apps.',
      'HomeHub可以將燈同插座分享俾Apple Home、Google Home同Alexa，咁「Hey Google, turn on the porch light for 10 minutes」都得。管理員喺「設定 → Alexa, Google & Apple Home」開啟，剔選裝置，再喺每個app掃嗰度嘅二維碼。Apple Home要有Apple TV或者HomePod做家居中樞；Google Home要先喺console.home.google.com開一個免費測試項目；Alexa要支援Matter嘅Echo。每個裝置喺嗰邊得一個名：可以喺「Name in other apps」打個短啲嘅。',
      'HomeHub可以把灯和插座共享给Apple Home、Google Home和Alexa，这样“Hey Google, turn on the porch light for 10 minutes”也能用。管理员在“设置 → Alexa, Google & Apple Home”开启，勾选设备，再在每个app里扫那里的二维码。Apple Home需要Apple TV或HomePod作为家居中枢；Google Home要先在console.home.google.com建一个免费测试项目；Alexa需要支持Matter的Echo。每个设备在那边只有一个名字：可以在“Name in other apps”里填个短一点的。',
      'HomeHub có thể chia sẻ đèn và ổ cắm với Apple Home, Google Home và Alexa, nên “Hey Google, turn on the porch light for 10 minutes” cũng dùng được. Quản trị viên bật trong Cài đặt → Alexa, Google & Apple Home, chọn thiết bị và quét mã ở đó bằng từng ứng dụng. Apple Home cần Apple TV hoặc HomePod làm trung tâm nhà; Google Home cần tạo trước một dự án thử nghiệm miễn phí tại console.home.google.com; Alexa cần Echo hỗ trợ Matter. Mỗi thiết bị chỉ có một tên ở đó: gõ tên ngắn hơn dưới Name in other apps.',
    ),
    q: L('How do I use HomeHub with Alexa or Google Home?', '點樣喺Alexa或者Google Home用HomeHub？', '怎么在Alexa或Google Home里用HomeHub？', 'Dùng HomeHub với Alexa hoặc Google Home thế nào?'),
    links: [SETTINGS('assistants', L('Settings → Alexa, Google & Apple Home', '設定 → Alexa, Google & Apple Home', '设置 → Alexa, Google & Apple Home', 'Cài đặt → Alexa, Google & Apple Home'), true)],
    admin: true,
    personal: (_ctx, lang) => {
      if (!sharingOn()) return { en: 'Sharing is off in this home.', yue: '呢個屋企而家未開分享。', zh: '这个家现在还没开共享。', vi: 'Nhà này chưa bật chia sẻ.' }[lang];
      const n = sharedDevices().length;
      return { en: `Sharing is on, with ${n} ${n === 1 ? 'device' : 'devices'} shared.`, yue: `分享已經開咗，分享緊${n}個裝置。`, zh: `共享已开启，共享了${n}个设备。`, vi: `Đã bật chia sẻ, với ${n} thiết bị được chia sẻ.` }[lang];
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
    say: L(
      'HomeHub works as an intercom: say or type “tell the kitchen dinner is ready”, “tell Ethan to come downstairs” or “announce we leave in 5 minutes”. It’s said on the voice speakers and the Sonos speakers (which then go back to their music), and a family member also gets it on their phone. They can answer with “reply I’m coming”.',
      'HomeHub可以做對講機：講或者打「同廚房講食飯喇」、「叫Ethan落嚟食飯」、「廣播五分鐘後出發」。語音喇叭同Sonos喇叭會講出嚟（講完Sonos會繼續播返之前嘅歌），家人部手機亦會收到。佢可以用「覆佢話就嚟」回覆。',
      'HomeHub可以当对讲机：说或打“跟厨房说吃饭了”、“跟Ethan说下来吃饭”、“广播五分钟后出发”。语音音箱和Sonos音箱会播出来（播完Sonos会继续放之前的歌），家人的手机也会收到。对方可以用“回复马上来”回复。',
      'HomeHub dùng được như hệ thống liên lạc nội bộ: nói hoặc gõ “thông báo cho phòng khách ăn cơm”, “nói với Ethan xuống ăn cơm” hoặc “thông báo 5 phút nữa đi”. Lời nhắn được nói trên loa giọng nói và loa Sonos (rồi Sonos phát tiếp nhạc cũ), và người nhà còn nhận trên điện thoại. Họ có thể trả lời bằng “trả lời con xuống ngay”.',
    ),
    q: L('How do I page someone at home?', '點樣通知屋企人？', '怎么通知家里人？', 'Báo cho người nhà thế nào?'),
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
    say: L(
      'Say a command to a voice speaker, such as the Ava app on an Android tablet or a Home Assistant Voice PE, and HomeHub does it and answers, with no cloud. It understands English, Cantonese, Mandarin and Vietnamese, chosen in Settings → Voice control, where an admin also sees each speaker.',
      '對住語音喇叭（例如Android平板嘅Ava App或者Voice PE）講指令，HomeHub就會做同回覆，唔使雲端。識英文、廣東話、普通話同越南話，喺「設定 → 語音控制」揀，管理員喺度仲可以睇到每個喇叭。',
      '对语音音箱（比如Android平板上的Ava App或Voice PE）说指令，HomeHub就会执行并回复，不用云端。支持英语、粤语、普通话和越南语，在“设置 → 语音控制”选择，管理员在那里还能看到每个音箱。',
      'Nói lệnh với loa giọng nói, như ứng dụng Ava trên máy tính bảng Android hoặc Voice PE, HomeHub sẽ làm và trả lời, không cần đám mây. Hiểu tiếng Anh, tiếng Quảng Đông, tiếng Phổ thông và tiếng Việt, chọn trong Cài đặt → Điều khiển giọng nói, nơi quản trị viên xem từng loa.',
    ),
    q: L('How does voice control work?', '語音控制點用？', '语音控制怎么用？', 'Điều khiển giọng nói hoạt động thế nào?'),
    links: [SETTINGS('voice', L('Settings → Voice control', '設定 → 語音控制', '设置 → 语音控制', 'Cài đặt → Giọng nói'), true)],
    admin: true,
    personal: (_ctx, lang) => {
      try {
        const v = getVoiceSettings();
        if (!v.enabled) return { en: 'Voice control is off in this home.', yue: '呢個屋企嘅語音控制而家熄咗。', zh: '这个家的语音控制现在关着。', vi: 'Điều khiển giọng nói đang tắt ở nhà này.' }[lang];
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
    say: L(
      'Give a device other names in Settings → Devices → Edit: type a nickname and press Add. Names in Cantonese, Mandarin and Vietnamese are suggested for you. Give several devices the same nickname to switch them together. When Chat or voice didn’t understand something, an admin can teach it the words in Settings → Teach HomeHub.',
      '喺「設定 → 裝置 → 編輯」幫裝置加別名：打個別名再㩒「加」。會自動建議廣東話、普通話同越南話名。幾樣裝置用同一個別名，就可以一齊開關。Chat或者語音唔明嘅說話，管理員可以喺「設定 → 教HomeHub」教佢。',
      '在“设置 → 设备 → 编辑”给设备加别名：输入别名再点“添加”。会自动建议粤语、普通话和越南语名字。几样设备用同一个别名，就能一起开关。Chat或语音听不懂的话，管理员可以在“设置 → 教HomeHub”教它。',
      'Đặt tên khác cho thiết bị trong Cài đặt → Thiết bị → Sửa: gõ biệt danh rồi bấm Thêm. Tên tiếng Quảng Đông, Phổ thông và tiếng Việt được gợi ý sẵn. Đặt cùng một biệt danh cho nhiều thiết bị để bật tắt cùng lúc. Khi Chat hoặc giọng nói không hiểu, quản trị viên có thể dạy trong Cài đặt → Dạy HomeHub.',
    ),
    q: L('How do I give a device a nickname?', '點樣幫裝置改別名？', '怎么给设备加别名？', 'Đặt biệt danh cho thiết bị thế nào?'),
    links: [DEVICES, SETTINGS('teach', L('Teach HomeHub', '教HomeHub', '教HomeHub', 'Dạy HomeHub'), true)],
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
    say: L(
      'Set the device up in its own app first, so it’s on your Wi-Fi. Then an admin opens Settings → Devices and selects Discover on network, and adds it from the list. HomeHub works with Kasa, Shelly, Tuya and Matter plugs and lights, Meross garage doors, Roombas, LG TVs, Sonos speakers, thermostats and cameras.',
      '先用裝置自己嘅App設定好，連上屋企Wi-Fi。之後管理員打開「設定 → 裝置」，揀「喺網絡搜尋」，喺清單加入。HomeHub支援Kasa、Shelly、Tuya同Matter插蘇同燈、Meross車房門、Roomba、LG電視、Sonos喇叭、恆溫器同鏡頭。',
      '先用设备自己的App设置好，连上家里Wi-Fi。然后管理员打开“设置 → 设备”，选“在网络上搜索”，从列表添加。HomeHub支持Kasa、Shelly、Tuya和Matter插座与灯、Meross车库门、Roomba、LG电视、Sonos音箱、恒温器和摄像头。',
      'Cài thiết bị trong ứng dụng riêng của nó trước để vào Wi-Fi. Sau đó quản trị viên mở Cài đặt → Thiết bị, chọn Tìm trên mạng và thêm từ danh sách. HomeHub hỗ trợ ổ cắm và đèn Kasa, Shelly, Tuya, Matter, cửa gara Meross, Roomba, TV LG, loa Sonos, máy điều nhiệt và camera.',
    ),
    q: L('How do I add a new device?', '點樣加新裝置？', '怎么添加新设备？', 'Thêm thiết bị mới thế nào?'),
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
    say: L(
      'The Cameras page shows each camera live, whether it’s watching or paused, and snapshots, including ones saved when a camera sees motion. Pause cameras while you’re home and resume them when you go out; HomeHub works with Wyze, Ring and most IP cameras.',
      '「鏡頭」頁可以睇每個鏡頭嘅直播、係咪暫停緊，同埋相片，包括有郁動時自動影嘅。喺屋企時可以暫停鏡頭，出門再恢復；HomeHub支援Wyze、Ring同大部分IP鏡頭。',
      '“摄像头”页可以看每个摄像头的直播、是否暂停，以及照片，包括检测到移动时自动拍的。在家时可以暂停摄像头，出门再恢复；HomeHub支持Wyze、Ring和大部分IP摄像头。',
      'Trang Camera cho xem trực tiếp từng camera, đang theo dõi hay tạm dừng, và ảnh chụp, kể cả ảnh tự lưu khi có chuyển động. Tạm dừng camera khi ở nhà và bật lại khi ra ngoài; HomeHub hỗ trợ Wyze, Ring và hầu hết camera IP.',
    ),
    q: L('What can I do with the cameras?', '鏡頭可以做咩？', '摄像头能做什么？', 'Camera làm được gì?'),
    links: [{ label: L('Open Cameras', '打開鏡頭', '打开摄像头', 'Mở Camera'), path: '/cameras' }],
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
    say: L(
      'The Energy page shows where your electricity goes each month: each device and room, the cost once prices are set, and how it compares with last month. Most figures are estimates from how long each device was on and what it draws; plugs that measure their own power are measured instead.',
      '「能源」頁顯示每個月啲電用咗喺邊：每樣裝置同每個房、設定電價之後嘅費用，同上個月比較。大部分係按開咗幾耐同耗電估計；識量度自己用電嘅插蘇就用實際數字。',
      '“能源”页显示每个月电用在哪里：每样设备和每个房间、设置电价后的费用，以及和上个月的比较。大部分是按开了多久和功率估算的；能测量自身用电的插座则用实测数据。',
      'Trang Năng lượng cho biết điện dùng vào đâu mỗi tháng: từng thiết bị và phòng, chi phí khi đã đặt giá điện, và so với tháng trước. Phần lớn là ước tính theo thời gian bật và công suất; ổ cắm tự đo điện thì dùng số đo thật.',
    ),
    q: L('How does the Energy page work?', '能源頁點睇？', '能源页怎么看？', 'Trang Năng lượng xem thế nào?'),
    links: [{ label: L('Open Energy', '打開能源', '打开能源', 'Mở Năng lượng'), path: '/energy' }],
    setup: L('The kitchen lights are 6 bulbs of 9 watts', '廚房燈係6個9瓦嘅燈膽', '厨房灯是6个9瓦的灯泡', 'Đèn bếp là 6 bóng 9 watt'),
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
    say: L(
      'Each thermostat has a card on Home with the room’s temperature: tap it to choose Heat, Cool, Auto or Off and set the temperature. You can also say it, in Chat or to a voice speaker: “set the kitchen to 69” or “make it warmer upstairs”, never beyond its allowed range. Its temperature schedule is on Schedules, under Temperatures. Turning it off asks first, and asks for your PIN if you have one.',
      '每個恆溫器喺主頁都有張卡顯示室溫：㩒入去揀暖、冷、自動或者關，再設溫度。亦可以喺 Chat 或者對住語音喇叭講：「廚房調到69度」、「主人房暖啲」，唔會超出容許範圍。溫度時間表喺「時間表」嘅「溫度」。關恆溫器會先問，有PIN就要輸入PIN。',
      '每个恒温器在主页都有卡片显示室温：点进去选制热、制冷、自动或关闭，再设温度。也可以在聊天里或对语音音箱说：“把厨房温度调到21度”、“卧室冷一点”，不会超出允许范围。温度时间表在“时间表”的“温度”。关闭恒温器会先确认，有PIN就要输入PIN。',
      'Mỗi máy điều nhiệt có thẻ trên Trang chủ với nhiệt độ phòng: chạm để chọn Sưởi, Làm mát, Tự động hoặc Tắt và đặt nhiệt độ. Bạn cũng có thể nói trong Chat hoặc với loa: “chỉnh nhiệt độ bếp 69 độ”, “tăng nhiệt độ phòng ngủ”, không vượt quá khoảng cho phép. Lịch nhiệt độ nằm ở Lịch, mục Nhiệt độ. Tắt máy sẽ hỏi trước, và hỏi mã PIN nếu bạn có.',
    ),
    q: L('How do I set the thermostat’s schedule?', '恆溫器點樣設時間表？', '恒温器怎么设时间表？', 'Máy điều nhiệt đặt lịch thế nào?'),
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
    say: L(
      'With Sonos speakers, the Music page plays and pauses, sets the volume, and with Spotify connected, searches Spotify and plays your playlists, albums and liked songs on the speakers. You can also just say it, in Chat, to Siri or to a voice speaker: “play Good Riddance by Green Day in the kitchen”, “play the album Dookie”, “next song”, “louder”, “volume 30”, “pause the music”. HomeHub looks in your Sonos Favorites first, then Spotify. An admin connects Spotify once in Settings → Spotify, which shows the steps.',
      '有Sonos喇叭，「音樂」頁可以播放、暫停、調音量；連接咗Spotify，仲可以搜尋Spotify，喺喇叭播你嘅播放清單、專輯同喜愛嘅歌。你亦可以直接講，喺Chat、對Siri或者對語音喇叭：「喺廚房播陳奕迅嘅歌」、「播首十年」、「下一首」、「大聲啲」、「音量調到三十」、「暫停音樂」。HomeHub會先搵Sonos最愛，再搵Spotify。管理員喺「設定 → Spotify」連接一次就得，嗰度有步驟。',
      '有Sonos音箱，“音乐”页可以播放、暂停、调音量；连接Spotify后，还能搜索Spotify，在音箱上播放你的歌单、专辑和喜欢的歌。你也可以直接说，在Chat里、对Siri或对语音音箱：“在厨房播放周杰伦的歌”、“播放专辑范特西”、“下一首”、“大声点”、“音量调到三十”、“暂停音乐”。HomeHub先找Sonos收藏，再找Spotify。管理员在“设置 → Spotify”连接一次就行，那里有步骤。',
      'Với loa Sonos, trang Nhạc phát, tạm dừng, chỉnh âm lượng, và khi đã kết nối Spotify thì tìm trên Spotify, phát danh sách, album và bài đã thích trên loa. Bạn cũng có thể nói thẳng, trong Chat, với Siri hoặc với loa giọng nói: “phát bài Diễm Xưa ở phòng khách”, “phát nhạc Trịnh Công Sơn”, “bài tiếp theo”, “to lên”, “âm lượng 30”, “tạm dừng nhạc”. HomeHub tìm trong Sonos Favorites trước, rồi Spotify. Quản trị viên kết nối Spotify một lần trong Cài đặt → Spotify, có hướng dẫn ở đó.',
    ),
    q: L('How do I play Spotify on the speakers?', '點樣喺喇叭播Spotify？', '怎么在音箱上放Spotify？', 'Phát Spotify trên loa thế nào?'),
    links: [{ label: L('Open Music', '打開音樂', '打开音乐', 'Mở Nhạc'), path: '/music' }, SETTINGS('spotify', L('Settings → Spotify', '設定 → Spotify', '设置 → Spotify', 'Cài đặt → Spotify'))],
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
    say: L(
      'An admin opens Settings → People and selects Show an invite code. Each person scans the QR code with their phone’s camera, chooses their own name and password, and is signed in. Invited people get family logins: they can switch devices, set timers and use Chat, but not change settings.',
      '管理員打開「設定 → 用戶」，揀「顯示邀請碼」。每個人用手機相機掃QR碼，揀自己嘅名同密碼就登入咗。被邀請嘅係家人帳戶：可以開關裝置、計時同用Chat，但唔可以改設定。',
      '管理员打开“设置 → 用户”，选“显示邀请码”。每个人用手机相机扫二维码，选自己的名字和密码就登录了。被邀请的是家人账号：可以开关设备、定时和用Chat，但不能改设置。',
      'Quản trị viên mở Cài đặt → Người dùng và chọn Hiện mã mời. Mỗi người quét mã QR bằng camera điện thoại, chọn tên và mật khẩu riêng là đăng nhập. Người được mời có tài khoản gia đình: bật tắt thiết bị, hẹn giờ và dùng Chat, nhưng không đổi cài đặt.',
    ),
    q: L('How do I add someone to HomeHub?', '點樣加家人入HomeHub？', '怎么把家人加入HomeHub？', 'Thêm người vào HomeHub thế nào?'),
    links: [SETTINGS('users', L('Settings → People', '設定 → 用戶', '设置 → 用户', 'Cài đặt → Người dùng'), true)],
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
    say: L(
      'A tablet that’s always on can be HomeHub’s screen: on it, open More → Wall display. It shows a large clock, the weather, what’s coming up, your scenes as big buttons, and your rooms, and dims at night.',
      '一部長開嘅平板可以做HomeHub嘅屏幕：喺平板打開「更多 → 牆上顯示」。會顯示大時鐘、天氣、即將發生嘅嘢、場景大掣同房間，夜晚會調暗。',
      '一台常亮的平板可以当HomeHub的屏幕：在平板上打开“更多 → 墙上显示”。会显示大时钟、天气、接下来的事、场景大按钮和房间，晚上会变暗。',
      'Một máy tính bảng luôn bật có thể làm màn hình HomeHub: trên đó mở Thêm → Màn hình treo tường. Nó hiện đồng hồ lớn, thời tiết, việc sắp tới, ngữ cảnh dạng nút lớn và các phòng, và tối lại vào ban đêm.',
    ),
    q: L('How do I set up a wall display?', '點樣整牆上平板？', '怎么设置墙上平板？', 'Cài màn hình treo tường thế nào?'),
    links: [{ label: L('Open the wall display', '打開牆上顯示', '打开墙上显示', 'Mở màn hình treo tường'), path: '/wall' }],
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
    say: L(
      'Open Settings → Lock HomeHub, choose a PIN of 4 to 8 digits, tick Lock HomeHub on this device, and choose when it asks: right away, or after some minutes away. Each phone has its own setting. If the PIN is forgotten, Forgot the PIN? on the lock screen signs out.',
      '打開「設定 → 鎖住HomeHub」，揀一個4至8位嘅PIN，剔「喺呢部機鎖住HomeHub」，再揀幾時問：即刻，或者離開幾分鐘之後。每部手機各自設定。唔記得PIN，喺鎖屏㩒「唔記得PIN？」會登出。',
      '打开“设置 → 锁住HomeHub”，选一个4到8位的PIN，勾选“在这台设备上锁住HomeHub”，再选何时询问：马上，或离开几分钟后。每部手机各自设置。忘了PIN，在锁屏点“忘记PIN？”会退出登录。',
      'Mở Cài đặt → Khóa HomeHub, chọn mã PIN 4 đến 8 số, đánh dấu Khóa HomeHub trên thiết bị này và chọn khi nào hỏi: ngay lập tức hoặc sau vài phút rời đi. Mỗi điện thoại có cài đặt riêng. Quên PIN thì bấm Quên PIN? trên màn hình khóa để đăng xuất.',
    ),
    q: L('How do I lock HomeHub with a PIN?', '點樣用PIN鎖住HomeHub？', '怎么用PIN锁住HomeHub？', 'Khóa HomeHub bằng PIN thế nào?'),
    links: [SETTINGS('lock', L('Settings → Lock HomeHub', '設定 → 鎖住HomeHub', '设置 → 锁住HomeHub', 'Cài đặt → Khóa HomeHub'))],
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
    say: L(
      'HomeHub backs itself up every night. An admin can also select Back up now in Settings → Backups, download a backup, restore one, or have backups emailed so a copy is kept off the HomeHub computer.',
      'HomeHub每晚自動備份。管理員亦可以喺「設定 → 備份」揀「即刻備份」、下載、還原，或者設定電郵備份，喺HomeHub部機以外留一份。',
      'HomeHub每晚自动备份。管理员也可以在“设置 → 备份”选“立即备份”、下载、还原，或设置邮件备份，在HomeHub电脑以外留一份。',
      'HomeHub tự sao lưu mỗi đêm. Quản trị viên cũng có thể chọn Sao lưu ngay trong Cài đặt → Sao lưu, tải về, khôi phục, hoặc gửi bản sao lưu qua email để giữ một bản ngoài máy HomeHub.',
    ),
    q: L('How do backups work?', '備份點運作？', '备份怎么运作？', 'Sao lưu hoạt động thế nào?'),
    links: [SETTINGS('backups', L('Settings → Backups', '設定 → 備份', '设置 → 备份', 'Cài đặt → Sao lưu'), true)],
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
    say: L(
      'Activity (under More on a phone) lists every device change, newest first: what changed, when, and what caused it, such as a person, a schedule, a scene, Chat or voice, or a wall switch. Filter by device or cause at the top.',
      '「活動」（手機喺「更多」入面）列出每次裝置改變，最新嘅喺最頂：改咗咩、幾時、點解，例如邊個、時間表、場景、Chat、語音或者牆掣。最頂可以按裝置或原因篩選。',
      '“活动”（手机在“更多”里）列出每次设备变化，最新的在最上面：变了什么、什么时候、什么原因，比如某人、时间表、场景、Chat、语音或墙上开关。顶部可以按设备或原因筛选。',
      'Hoạt động (trong Thêm trên điện thoại) liệt kê mọi thay đổi thiết bị, mới nhất ở trên: thay đổi gì, khi nào, do đâu, như một người, lịch, ngữ cảnh, Chat, giọng nói hay công tắc tường. Lọc theo thiết bị hoặc nguyên nhân ở trên cùng.',
    ),
    q: L('How do I see what turned a light on?', '點睇邊個開咗盞燈？', '怎么看是谁开了灯？', 'Xem ai đã bật đèn thế nào?'),
    links: [{ label: L('Open Activity', '打開活動', '打开活动', 'Mở Hoạt động'), path: '/activity' }],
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
    say: L(
      'A protected device can’t be switched by Chat, voice or AI assistants, and the dashboard asks before switching it. In Settings → Devices, select Edit and tick Don’t let Chat or AI assistants switch this device. Garage doors and water valves are always protected.',
      '受保護嘅裝置唔可以用Chat、語音或者AI助手開關，喺主頁開關都會先問。喺「設定 → 裝置」揀「編輯」，剔「唔好俾Chat或AI助手開關呢樣裝置」。車房門同水閥一定受保護。',
      '受保护的设备不能用Chat、语音或AI助手开关，在主页开关也会先确认。在“设置 → 设备”选“编辑”，勾选“不让Chat或AI助手开关这个设备”。车库门和水阀始终受保护。',
      'Thiết bị được bảo vệ không thể bật tắt bằng Chat, giọng nói hay trợ lý AI, và trang chủ sẽ hỏi trước. Trong Cài đặt → Thiết bị, chọn Sửa và đánh dấu Không cho Chat hoặc trợ lý AI bật tắt thiết bị này. Cửa gara và van nước luôn được bảo vệ.',
    ),
    q: L('How do I protect a device?', '點樣保護一樣裝置？', '怎么保护一个设备？', 'Bảo vệ thiết bị thế nào?'),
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
    say: L(
      'When HomeHub’s own rules don’t understand a message, an AI model works it out. The free one runs on HomeHub itself; Claude Haiku, with your own Anthropic key, understands much more, answers in a second or two, and can set up schedules, reminders and check-ins from Chat. A busy household spends a few cents a month. An admin chooses in Settings → AI for Chat and voice.',
      'HomeHub自己嘅規則唔明嘅時候，會用AI模型理解。免費嗰個喺HomeHub部機度行；用你自己Anthropic鎖匙嘅Claude Haiku明得多好多、一兩秒就答，仲可以喺Chat幫你設定時間表、提醒同報平安。一般家庭每月幾仙美金。管理員喺「設定 → Chat同語音嘅AI」揀。',
      'HomeHub自己的规则听不懂时，会用AI模型理解。免费的那个在HomeHub电脑上运行；用你自己Anthropic密钥的Claude Haiku懂得多得多、一两秒就答，还能在Chat里帮你设置时间表、提醒和报平安。一般家庭每月几美分。管理员在“设置 → Chat和语音的AI”选择。',
      'Khi quy tắc của HomeHub không hiểu, một mô hình AI sẽ hiểu thay. Mô hình miễn phí chạy ngay trên HomeHub; Claude Haiku, với khóa Anthropic của bạn, hiểu tốt hơn nhiều, trả lời trong một hai giây và có thể cài lịch, lời nhắc và báo bình an từ Chat. Một gia đình bận rộn tốn vài xu mỗi tháng. Quản trị viên chọn trong Cài đặt → AI cho Chat và giọng nói.',
    ),
    q: L('What does Claude add to Chat?', 'Claude可以幫Chat做咩？', 'Claude能为Chat做什么？', 'Claude thêm gì cho Chat?'),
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
    say: L(
      'To use HomeHub away from home, install Tailscale on the phone, sign in with the same account as HomeHub, and open HomeHub’s Tailscale address, which starts with https://. Don’t forward ports on your router.',
      '想喺出面用HomeHub，喺手機裝Tailscale，用同HomeHub一樣嘅帳戶登入，再打開HomeHub嘅Tailscale地址（https://開頭）。唔好喺路由器開port。',
      '想在外面用HomeHub，在手机上装Tailscale，用和HomeHub相同的账号登录，再打开HomeHub的Tailscale地址（https://开头）。不要在路由器上做端口转发。',
      'Để dùng HomeHub khi ra ngoài, cài Tailscale trên điện thoại, đăng nhập cùng tài khoản với HomeHub, rồi mở địa chỉ Tailscale của HomeHub (bắt đầu bằng https://). Đừng mở cổng trên router.',
    ),
    q: L('How do I use HomeHub away from home?', '點樣喺出面用HomeHub？', '怎么在外面用HomeHub？', 'Dùng HomeHub khi ra ngoài thế nào?'),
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

const ADMIN_ONLY = (name: string | null): Words => ({
  en: `Only an admin can change this${name ? `: ask ${name}` : ''}.`,
  yue: `淨係管理員先可以改${name ? `，問吓${name}` : ''}。`,
  zh: `只有管理员可以修改${name ? `，可以问${name}` : ''}。`,
  vi: `Chỉ quản trị viên mới đổi được${name ? `: hãy hỏi ${name}` : ''}.`,
});

const TRY_SAYING: Words = { en: 'I can set it up for you here: try “%s”.', yue: '我可以喺度幫你設定：試吓講「%s」。', zh: '我可以在这里帮你设置：试试说“%s”。', vi: 'Tôi có thể cài giúp bạn ở đây: thử nói “%s”.' };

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
  if (tp.setup && claude && (ctx.admin || !tp.admin)) parts.push(TRY_SAYING[lang].replace('%s', tp.setup[lang]));
  if (tp.admin && !ctx.admin) parts.push(ADMIN_ONLY(adminName())[lang]);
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

function tour(ctx: HelpContext, lang: Lang, claude: boolean): { response: string; help: HelpExtras } {
  const c = homeCounts(ctx);
  const has: string[] = [];
  const add = (n: number, w: Words) => { if (n > 0) has.push(w[lang].replace('%d', String(n))); };
  add(c.lights, L('%d lights and plugs', '%d個燈同插蘇', '%d个灯和插座', '%d đèn và ổ cắm'));
  add(c.thermostats, L(c.thermostats === 1 ? 'a thermostat' : '%d thermostats', '%d個恆溫器', '%d个恒温器', '%d máy điều nhiệt'));
  add(c.cameras, L(c.cameras === 1 ? 'a camera' : '%d cameras', '%d個鏡頭', '%d个摄像头', '%d camera'));
  add(c.speakers, L(c.speakers === 1 ? 'a Sonos speaker' : '%d Sonos speakers', '%d個Sonos喇叭', '%d个Sonos音箱', '%d loa Sonos'));
  add(c.vacuums, L('a robot vacuum', '吸塵機器人', '扫地机器人', 'robot hút bụi'));
  add(c.garage, L(c.garage === 1 ? 'a garage door' : '%d garage doors', '%d道車房門', '%d个车库门', '%d cửa gara'));
  const sep = lang === 'en' || lang === 'vi' ? ', ' : '、';
  const first = has.length
    ? { en: `In this home, HomeHub runs ${has.join(sep)}.`, yue: `喺呢個屋企，HomeHub管住${has.join(sep)}。`, zh: `在这个家里，HomeHub管理${has.join(sep)}。`, vi: `Ở nhà này, HomeHub điều khiển ${has.join(sep)}.` }[lang]
    : { en: 'HomeHub runs your lights, plugs, thermostats, cameras and speakers.', yue: 'HomeHub可以管你嘅燈、插蘇、恆溫器、鏡頭同喇叭。', zh: 'HomeHub可以管理你的灯、插座、恒温器、摄像头和音箱。', vi: 'HomeHub điều khiển đèn, ổ cắm, máy điều nhiệt, camera và loa của bạn.' }[lang];
  const can = L(
    'Switch them from the app, Chat, a voice speaker or Siri; set schedules and scenes; see energy use; and keep the family safe with SOS, daily check-ins, spoken reminders and Away mode.',
    '你可以用App、Chat、語音喇叭或者Siri開關；設定時間表同場景；睇用電；仲有求救、每日報平安、語音提醒同離家模式，照顧屋企人。',
    '你可以用App、Chat、语音音箱或Siri开关；设置时间表和场景；查看用电；还有求救、每日报平安、语音提醒和离家模式，照顾家人。',
    'Bật tắt bằng ứng dụng, Chat, loa giọng nói hoặc Siri; đặt lịch và ngữ cảnh; xem điện năng; và giữ an toàn cho gia đình với SOS, báo bình an, lời nhắc bằng giọng nói và chế độ vắng nhà.',
  )[lang];
  // Not tried yet: offered first, as questions to tap.
  const untried: string[] = [];
  if (!c.schedules) untried.push('schedules');
  if (!c.scenes) untried.push('scenes');
  if (!c.checkins) untried.push('checkin');
  if (!c.floors) untried.push('map');
  if (!c.siri) untried.push('siri');
  const askMe = L('Ask me how any of it works.', '想知點用，問我就得。', '想知道怎么用，问我就行。', 'Hỏi tôi cách dùng bất cứ điều gì.')[lang];
  const parts = [first, can];
  if (claude) parts.push(L('I can also set up schedules, reminders and check-ins for you, right here.', '我仲可以喺度幫你設定時間表、提醒同報平安。', '我还能在这里帮你设置时间表、提醒和报平安。', 'Tôi cũng có thể cài lịch, lời nhắc và báo bình an cho bạn ngay tại đây.')[lang]);
  parts.push(askMe);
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
