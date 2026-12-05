/**
 * The green tags under a reply ("Turned on: Kitchen ceiling lights"), in the reply's language: a
 * Vietnamese answer gets "Đã bật: …", a Cantonese one "已開：…". The device keeps its own name, as on
 * the Home screen, so it's clear exactly which one was switched. No Angular, so Node tests it directly.
 */
export type ReplyLang = 'en' | 'yue' | 'zh' | 'vi';

export interface TaggedAction { tool: string; result?: unknown }

// Letters only Vietnamese uses.
const VIETNAMESE = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i;
const CHINESE = /[㐀-鿿]/g;
// Characters only written in simplified Chinese or in Mandarin (as the backend's MANDARIN).
const MANDARIN = /[开关灯厅门帮请这吧么们厨书边头楼区细写办闭灭闩个后车库卧风电视机热气饭园帘间儿把没经]/;

/**
 * The language a reply is in. A name in quotes doesn't count (Next time I'll know "đèn phòng bếp"), nor a
 * few characters in an English sentence (Turned on 廚房燈 for 1 hour).
 */
export function replyLang(text: string): ReplyLang {
  const said = text.replace(/"[^"]*"|“[^”]*”|「[^」]*」/g, ' ');
  const chinese = said.match(CHINESE)?.length ?? 0;
  const latin = said.match(/[a-zà-ỹ]/gi)?.length ?? 0;
  if (chinese && chinese * 4 >= latin) return MANDARIN.test(said) ? 'zh' : 'yue';
  return VIETNAMESE.test(said) ? 'vi' : 'en';
}

type Words = Record<ReplyLang, string>;

const TOOLS: Record<string, Words> = {
  list_devices:       { en: 'Listed devices',      yue: '列出咗裝置',   zh: '列出了设备',   vi: 'Đã liệt kê thiết bị' },
  set_power_state:    { en: 'Toggled device',      yue: '開關咗裝置',   zh: '开关了设备',   vi: 'Đã bật tắt thiết bị' },
  get_energy_metrics: { en: 'Checked energy',      yue: '睇咗用電',     zh: '查看了用电',   vi: 'Đã xem điện năng' },
  create_schedule:    { en: 'Created schedule',    yue: '建立咗時間表', zh: '创建了定时',   vi: 'Đã tạo lịch' },
  list_schedules:     { en: 'Listed schedules',    yue: '列出咗時間表', zh: '列出了定时',   vi: 'Đã liệt kê lịch' },
  delete_schedule:    { en: 'Deleted schedule',    yue: '刪除咗時間表', zh: '删除了定时',   vi: 'Đã xóa lịch' },
  get_sunrise_sunset: { en: 'Checked solar times', yue: '睇咗日出日落', zh: '查看了日出日落', vi: 'Đã xem giờ mặt trời' },
  play_music:         { en: 'Music',               yue: '音樂',         zh: '音乐',         vi: 'Nhạc' },
  page:               { en: 'Paged',               yue: '通知咗',       zh: '已通知',       vi: 'Đã báo' },
};

const ON: Words = { en: 'Turned on', yue: '已開', zh: '已打开', vi: 'Đã bật' };
const OFF: Words = { en: 'Turned off', yue: '已熄', zh: '已关闭', vi: 'Đã tắt' };
/** Said as people say it for each kind (backend kindTag): a garage door is closed (已閂), not switched off (已熄). */
const BY_KIND: Record<string, { on: Words; off: Words }> = {
  door:    { on: { en: 'Opened', yue: '已開', zh: '已打开', vi: 'Đã mở' }, off: { en: 'Closed', yue: '已閂', zh: '已关上', vi: 'Đã đóng' } },
  camera:  { on: { en: 'Resumed', yue: '已恢復', zh: '已恢复', vi: 'Đã bật lại' }, off: { en: 'Paused', yue: '已暫停', zh: '已暂停', vi: 'Đã tạm dừng' } },
  speaker: { on: { en: 'Playing', yue: '播緊', zh: '正在播放', vi: 'Đang phát' }, off: { en: 'Paused', yue: '已暫停', zh: '已暂停', vi: 'Đã tạm dừng' } },
  vacuum:  { on: { en: 'Started', yue: '已開始', zh: '已开始', vi: 'Đã bắt đầu' }, off: { en: 'Sent home', yue: '已叫佢返去', zh: '已让它回去', vi: 'Đã cho về' } },
};
const CREATED: Words = { en: 'Created', yue: '已建立', zh: '已创建', vi: 'Đã tạo' };
const NOT_SWITCHED: Words = { en: 'Couldn’t switch a device', yue: '開關唔到裝置', zh: '没能开关设备', vi: 'Không bật tắt được thiết bị' };
const PLAYING: Words = { en: 'Playing', yue: '播緊', zh: '正在播放', vi: 'Đang phát' };
const DIDNT_WORK: Words = { en: 'Didn’t work', yue: '做唔到', zh: '没成功', vi: 'Không được' };

const sep = (lang: ReplyLang) => (lang === 'yue' || lang === 'zh' ? '：' : ': ');
const quoted = (lang: ReplyLang, s: string) => (lang === 'yue' ? `「${s}」` : lang === 'zh' ? `“${s}”` : `"${s}"`);

export function actionLabel(action: TaggedAction, lang: ReplyLang = 'en'): string {
  const base = TOOLS[action.tool]?.[lang] ?? action.tool;
  const r = action.result as { error?: unknown; alias?: string; shown?: string; state?: string; kind?: string; label?: string; deleted_id?: number; title?: string } | undefined;
  // The tool refused or failed: say so, rather than claim it was done.
  if (r?.error) {
    if (action.tool === 'set_power_state') return NOT_SWITCHED[lang];
    return lang === 'en' ? `Didn’t work: ${base.toLowerCase()}` : `${DIDNT_WORK[lang]}${sep(lang)}${base}`;
  }
  if (action.tool === 'set_power_state' && r?.alias) {
    const words = (r.kind && BY_KIND[r.kind]) || { on: ON, off: OFF };
    // `shown`: its name in the answer's language, from HomeHub (左邊車房門); else its own name.
    return `${(r.state === 'on' ? words.on : words.off)[lang]}${sep(lang)}${r.shown ?? r.alias}`;
  }
  if (action.tool === 'play_music' && r?.title) return `${PLAYING[lang]}${sep(lang)}${r.title}`;
  if (action.tool === 'play_music' && r?.alias) return `${base}${sep(lang)}${r.alias}`;
  if (action.tool === 'page' && r?.alias) return `${base}${sep(lang)}${r.alias}`;
  if (action.tool === 'create_schedule' && r?.label) return `${CREATED[lang]}${sep(lang)}${quoted(lang, r.label)}`;
  if (action.tool === 'delete_schedule' && r?.deleted_id) return `${base} #${r.deleted_id}`;
  return base;
}
