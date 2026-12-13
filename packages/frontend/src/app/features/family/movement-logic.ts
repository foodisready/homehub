/**
 * Tai chi and seated stretches on the Family page (movement.component.ts): the routines as the backend gives them
 * (GET /api/family/movement, from family/movement/routines.ts), the player's steps and its own words, in English,
 * Cantonese, Mandarin and Vietnamese.
 */
import type { RecipeLang } from '../shopping/recipe-logic';

export type Lang = RecipeLang;
export interface Words { en: string; yue: string; zh: string; vi: string }
export interface MoveInfo { id: string; name: Words; cue: Words; seconds: number; pose: string; balance?: true; rest?: true }
export interface Routine {
  id: string; name: Words; about: Words; seated: boolean; moves: MoveInfo[]; start: Words; end: Words; minutes: number;
  /** Gentle (anyone) or a workout (younger family). */
  kind: 'gentle' | 'workout';
  rest?: { seconds: number; words: Words };
}
export type VoiceLang = 'en' | 'yue' | 'zh' | 'vi';
/** A tai chi time (backend family/movement/times.ts): a speaker asks at `at`, and leads the routine on a yes. */
export interface MovementTime {
  id: number; name: string | null; at: string; days: number[]; routine: string; speaker: string; lang: VoiceLang; enabled: boolean;
  today: { askedAt: string; answer: 'yes' | 'no' | null; started: boolean; note: 'late' | 'away' | 'voice' | 'busy' | 'speaker' | null } | null;
}
export interface MovementData {
  routines: Routine[]; speakers: string[]; now: { routine: string; step: number; startedAt: number; speaker: string | null } | null;
  times?: MovementTime[]; languages?: VoiceLang[];
}

/** One screen of the player: the start, each move (and a workout's rests), the end. */
export interface Step { kind: 'start' | 'move' | 'rest' | 'end'; text: Words; seconds: number; move?: MoveInfo; n?: number }

/** How long the start and end are shown before going on by themselves. */
export const START_SECONDS = 10;

export function stepsOf(r: Routine): Step[] {
  return [
    { kind: 'start', text: r.start, seconds: START_SECONDS },
    ...r.moves.flatMap((m, i): Step[] => [
      { kind: 'move', text: m.cue, seconds: m.seconds, move: m, n: i + 1 },
      ...(m.rest && r.rest ? [{ kind: 'rest' as const, text: r.rest.words, seconds: r.rest.seconds }] : []),
    ]),
    { kind: 'end', text: r.end, seconds: 0 },
  ];
}

/** The still pose for the start, end and rest screens. */
export function poseOf(r: Routine, s: Step): string {
  if (s.move) return s.move.pose;
  if (r.kind === 'workout') return 'workout-rest';
  return r.seated ? 'seated-breathing' : s.kind === 'start' ? 'commencing' : 'closing';
}

/** The routines a page shows: on the wall display, only the gentle ones. */
export function shownRoutines(routines: Routine[], wall: boolean): Routine[] {
  return wall ? routines.filter((r) => r.kind !== 'workout') : routines;
}

const UI = {
  title: { en: 'Tai chi and stretches', yue: '太極同伸展', zh: '太极和伸展', vi: 'Thái cực và giãn cơ' },
  gentle: { en: 'Gentle', yue: '溫和', zh: '温和', vi: 'Nhẹ nhàng' },
  workout: { en: 'Workout, for younger family', yue: '運動，畀後生嘅家人', zh: '运动，给年轻的家人', vi: 'Bài tập cho người trẻ' },
  rest: { en: 'Rest', yue: '抖吓', zh: '休息', vi: 'Nghỉ' },
  follow: { en: 'Follow along', yue: '跟住做', zh: '跟着做', vi: 'Tập theo' },
  minutes: { en: '{n} min', yue: '{n}分鐘', zh: '{n}分钟', vi: '{n} phút' },
  moves: { en: '{n} moves', yue: '{n}式', zh: '{n}式', vi: '{n} động tác' },
  seated: { en: 'Seated', yue: '坐住做', zh: '坐着做', vi: 'Ngồi' },
  standing: { en: 'Standing', yue: '企住做', zh: '站着做', vi: 'Đứng' },
  sayOn: { en: 'Have a speaker lead it', yue: '叫喇叭帶住做', zh: '让音箱带着做', vi: 'Để loa hướng dẫn' },
  start: { en: 'Start', yue: '開始', zh: '开始', vi: 'Bắt đầu' },
  stop: { en: 'Stop', yue: '停', zh: '停', vi: 'Dừng' },
  saying: { en: 'Being led on {speaker}', yue: '{speaker}帶緊做', zh: '{speaker}正在带着做', vi: '{speaker} đang hướng dẫn' },
  noSpeaker: { en: 'No voice speaker is connected to lead it.', yue: '冇語音喇叭連接到，帶唔到。', zh: '没有连接语音音箱，无法带着做。', vi: 'Không có loa nào được kết nối để hướng dẫn.' },
  moveOf: { en: 'Move {n} of {of}', yue: '第{n}式，共{of}式', zh: '第{n}式，共{of}式', vi: 'Động tác {n}/{of}' },
  getReady: { en: 'Get ready', yue: '準備', zh: '准备', vi: 'Chuẩn bị' },
  done: { en: 'Done', yue: '完成', zh: '完成', vi: 'Xong' },
  next: { en: 'Next', yue: '下一式', zh: '下一式', vi: 'Tiếp' },
  back: { en: 'Back', yue: '上一式', zh: '上一式', vi: 'Lùi' },
  pause: { en: 'Pause', yue: '暫停', zh: '暂停', vi: 'Tạm dừng' },
  play: { en: 'Go on', yue: '繼續', zh: '继续', vi: 'Tiếp tục' },
  again: { en: 'Start again', yue: '再做一次', zh: '再做一次', vi: 'Tập lại' },
  close: { en: 'Close', yue: '關閉', zh: '关闭', vi: 'Đóng' },
  chair: { en: 'Hold a chair', yue: '扶住張櫈', zh: '扶着椅子', vi: 'Vịn ghế' },
  upNext: { en: 'Up next', yue: '下一式', zh: '下一式', vi: 'Tiếp theo' },
  sound: { en: 'Read aloud', yue: '讀出嚟', zh: '朗读', vi: 'Đọc to' },
  breaths: { en: 'Breathing cues', yue: '呼吸提示', zh: '呼吸提示', vi: 'Nhắc hít thở' },
  breatheIn: { en: 'Breathe in.', yue: '吸氣。', zh: '吸气。', vi: 'Hít vào.' },
  breatheOut: { en: 'Breathe out.', yue: '呼氣。', zh: '呼气。', vi: 'Thở ra.' },
  listen: { en: 'Listen…', yue: '聽住…', zh: '听着…', vi: 'Nghe…' },
  times: { en: 'Tai chi times', yue: '太極時間', zh: '太极时间', vi: 'Giờ tập' },
  timesAbout: {
    en: 'At the time, the speaker asks if they’d like to start. A yes (“yes”, 好, 好的, “có”) and it leads the routine; no answer, it asks once more 10 minutes later, then leaves it. Nobody is told.',
    yue: '到鐘，喇叭會問想唔想開始。答「好」或者「要」，佢就帶住做；冇人答，十分鐘之後再問一次，之後就算。唔會通知其他人。',
    zh: '到时间，音箱会问要不要开始。回答“好”或“要”，它就带着做；没人回答，十分钟后再问一次，然后就算了。不会通知别人。',
    vi: 'Đến giờ, loa sẽ hỏi có muốn bắt đầu không. Trả lời “có” là loa hướng dẫn bài tập; không ai trả lời thì 10 phút sau hỏi lại một lần rồi thôi. Không báo cho ai.',
  },
  noTimes: { en: 'No tai chi times yet.', yue: '未有太極時間。', zh: '还没有太极时间。', vi: 'Chưa có giờ tập nào.' },
  addTime: { en: 'Add a time', yue: '加時間', zh: '添加时间', vi: 'Thêm giờ' },
  save: { en: 'Save', yue: '儲存', zh: '保存', vi: 'Lưu' },
  cancel: { en: 'Cancel', yue: '取消', zh: '取消', vi: 'Hủy' },
  edit: { en: 'Edit', yue: '改', zh: '修改', vi: 'Sửa' },
  remove: { en: 'Delete', yue: '刪除', zh: '删除', vi: 'Xóa' },
  sure: { en: 'Yes, delete it', yue: '係，刪除', zh: '是，删除', vi: 'Có, xóa' },
  turnOn: { en: 'Turn on', yue: '開', zh: '开启', vi: 'Bật' },
  turnOff: { en: 'Turn off', yue: '關', zh: '关闭', vi: 'Tắt' },
  off: { en: 'Off', yue: '已關', zh: '已关闭', vi: 'Đã tắt' },
  who: { en: 'Who it’s for (optional)', yue: '問邊個（可以唔填）', zh: '问谁（可不填）', vi: 'Hỏi ai (không bắt buộc)' },
  whoExample: { en: 'e.g. Grandma', yue: '例如：嫲嫲', zh: '例如：奶奶', vi: 'ví dụ: Bà' },
  at: { en: 'At', yue: '時間', zh: '时间', vi: 'Lúc' },
  routine: { en: 'Routine', yue: '套路', zh: '套路', vi: 'Bài tập' },
  speakerIs: { en: 'Speaker', yue: '喇叭', zh: '音箱', vi: 'Loa' },
  language: { en: 'Language', yue: '語言', zh: '语言', vi: 'Ngôn ngữ' },
  days: { en: 'Days', yue: '日子', zh: '日期', vi: 'Ngày' },
  everyDay: { en: 'Every day', yue: '每日', zh: '每天', vi: 'Mỗi ngày' },
  weekdays: { en: 'Weekdays', yue: '平日', zh: '工作日', vi: 'Ngày thường' },
  weekends: { en: 'Weekends', yue: '週末', zh: '周末', vi: 'Cuối tuần' },
  todayStarted: { en: 'Today: asked at {at}, said yes and did it', yue: '今日：{at}問咗，答好，做咗', zh: '今天：{at}问了，答好，做了', vi: 'Hôm nay: hỏi lúc {at}, đồng ý và đã tập' },
  todayYes: { en: 'Today: asked at {at}, said yes', yue: '今日：{at}問咗，答好', zh: '今天：{at}问了，答好', vi: 'Hôm nay: hỏi lúc {at}, đồng ý' },
  todayNo: { en: 'Today: asked at {at}, not today', yue: '今日：{at}問咗，話今日唔做', zh: '今天：{at}问了，说今天不做', vi: 'Hôm nay: hỏi lúc {at}, hôm nay không tập' },
  todayAsked: { en: 'Today: asked at {at}, no answer yet', yue: '今日：{at}問咗，未有人答', zh: '今天：{at}问了，还没人回答', vi: 'Hôm nay: hỏi lúc {at}, chưa ai trả lời' },
  todayNot: { en: 'Today: not asked ({why})', yue: '今日：冇問（{why}）', zh: '今天：没有问（{why}）', vi: 'Hôm nay: không hỏi ({why})' },
  whyLate: { en: 'HomeHub was off', yue: 'HomeHub冇開', zh: 'HomeHub没开', vi: 'HomeHub đang tắt' },
  whyAway: { en: 'Away mode was on', yue: '開咗離家模式', zh: '开了离家模式', vi: 'đang bật chế độ vắng nhà' },
  whyVoice: { en: 'voice control is off', yue: '語音控制關咗', zh: '语音控制已关闭', vi: 'điều khiển giọng nói đang tắt' },
  whyBusy: { en: 'a routine was already going', yue: '已經做緊另一套', zh: '已经在做另一套', vi: 'đang có bài tập khác' },
  whySpeaker: { en: '{speaker} wasn’t connected', yue: '{speaker}冇連接', zh: '{speaker}没有连接', vi: '{speaker} chưa kết nối' },
  nextTime: { en: 'Next: {when}', yue: '下次：{when}', zh: '下次：{when}', vi: 'Lần tới: {when}' },
  safety: {
    en: 'Move slowly and only as far as is comfortable. Stop if anything hurts or you feel dizzy.',
    yue: '慢慢做，做到舒服就得。有咩痛或者頭暈就停。',
    zh: '慢慢做，做到舒服就好。有任何疼痛或头晕就停下。',
    vi: 'Tập chậm và chỉ trong mức thoải mái. Dừng lại nếu đau hoặc chóng mặt.',
  },
} satisfies Record<string, Words>;

export type UiWord = keyof typeof UI;

export function ui(word: UiWord, lang: Lang, values: Record<string, string | number> = {}): string {
  return UI[word][lang].replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ''));
}

/** "0:45". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Short weekday names, Sunday first, in each language. */
export const WEEKDAY_NAMES: Record<Lang, string[]> = {
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  yue: ['日', '一', '二', '三', '四', '五', '六'],
  zh: ['日', '一', '二', '三', '四', '五', '六'],
  vi: ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'],
};
/** The days, Monday first, as people read a week. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

/** "Every day", "Weekdays", or the days: "Mon, Wed, Fri", 一、三、五. */
export function daysIn(days: number[], lang: Lang): string {
  const s = [...days].sort().join('');
  if (s === '0123456') return ui('everyDay', lang);
  if (s === '12345') return ui('weekdays', lang);
  if (s === '06') return ui('weekends', lang);
  const names = WEEK_ORDER.filter((d) => days.includes(d)).map((d) => WEEKDAY_NAMES[lang][d]);
  return lang === 'yue' || lang === 'zh' ? `星期${names.join('、')}` : names.join(', ');
}

/** How today's went, in a line, or null when it isn't asked today (yet). `clock` turns an ISO time into the home's. */
export function todayLine(t: MovementTime, lang: Lang, clock: (iso: string) => string): string | null {
  const d = t.today;
  if (!d) return null;
  if (d.note) {
    const why = ({ late: 'whyLate', away: 'whyAway', voice: 'whyVoice', busy: 'whyBusy', speaker: 'whySpeaker' } as const)[d.note];
    return ui('todayNot', lang, { why: ui(why, lang, { speaker: t.speaker }) });
  }
  const at = clock(d.askedAt);
  if (d.answer === 'yes') return ui(d.started ? 'todayStarted' : 'todayYes', lang, { at });
  if (d.answer === 'no') return ui('todayNo', lang, { at });
  return ui('todayAsked', lang, { at });
}

/** The next time one of these is asked, from `now`: the time and its day, or null with none turned on. */
export function nextTime(times: MovementTime[], now: Date): { time: MovementTime; at: Date } | null {
  let best: { time: MovementTime; at: Date } | null = null;
  for (const t of times) {
    if (!t.enabled) continue;
    const [h, m] = t.at.split(':').map(Number);
    for (let k = 0; k < 8; k++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + k, h, m);
      if (d <= now || !t.days.includes(d.getDay())) continue;
      if (!best || d < best.at) best = { time: t, at: d };
      break;
    }
  }
  return best;
}
