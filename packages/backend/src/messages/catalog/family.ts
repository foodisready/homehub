/** Family safety and home life: SOS, spoken reminders, coming home, and the weather's limits (family/, nlp/). */
import type { Entry } from './entry';

export const family = {
  'sos.on_it': { en: '{by} knows, and help is on the way.', yue: '{by}已經知道，就嚟幫你。', zh: '{by}已经知道了，马上来帮你。', vi: '{by} đã biết rồi, đang đến giúp.', params: ['by'], safety: true },
  'reminder.ask.medicine': { en: 'Have you taken it?', yue: '食咗藥未呀？', zh: '吃药了吗？', vi: 'Đã uống thuốc chưa?', note: 'Asked after a reminder about medicine' },
  'reminder.ask.done': { en: 'Have you done it?', yue: '做咗未呀？', zh: '做了吗？', vi: 'Đã làm chưa?', note: 'Asked after any other reminder' },
  'home.ended': { en: 'Welcome home. Away mode is off.', yue: '歡迎返屋企。離家模式已經關咗。', zh: '欢迎回家。离家模式已关闭。', vi: 'Chào mừng về nhà. Đã tắt chế độ vắng nhà.' },
  'home.still_armed': {
    en: ' The alarm is still armed: disarm it at the keypad.', yue: '警報仲開緊：請喺按鍵板解除。', zh: '警报仍然开启：请在键盘上解除。', vi: ' Báo động vẫn đang bật: hãy tắt ở bàn phím.',
    safety: true, note: 'Added after the welcome: English and Vietnamese start with a space',
  },
  'weather.other_day': { en: 'I only have the forecast for today and tomorrow.', yue: '我只有今日同聽日嘅天氣預報。', zh: '我只有今天和明天的天气预报。', vi: 'Tôi chỉ có dự báo thời tiết hôm nay và ngày mai.' },
  'weather.no_place': { en: 'I couldn\'t find a place called {place}.', yue: '搵唔到「{place}」呢個地方。', zh: '找不到“{place}”这个地方。', vi: 'Không tìm thấy nơi nào tên {place}.', params: ['place'] },
  'movement.move': { en: 'Move {n}: {name}. ', yue: '第{n}式：{name}。', zh: '第{n}式：{name}。', vi: 'Thức {n}: {name}. ', params: ['n', 'name'], note: 'Said before each tai chi move, then what to do' },
  'movement.started': {
    en: 'Starting {name}, about {minutes} minutes. Say "stop tai chi" to stop.', yue: '開始{name}，大約{minutes}分鐘。想停就講「停太極」。',
    zh: '开始{name}，大约{minutes}分钟。想停就说“停止太极”。', vi: 'Bắt đầu {name}, khoảng {minutes} phút. Nói "dừng tập" để dừng.', params: ['name', 'minutes'],
  },
  'movement.breathe_in': { en: 'Breathe in.', yue: '吸氣。', zh: '吸气。', vi: 'Hít vào.', note: 'Said softly in the app, in time with the tai chi figure' },
  'movement.breathe_out': { en: 'Breathe out.', yue: '呼氣。', zh: '呼气。', vi: 'Thở ra.', note: 'Said softly in the app, in time with the tai chi figure' },
  'movement.invite': {
    en: 'Tai chi time{name? for {name}}. Shall we start {routine}?', yue: '{name?{name}，}打太極時間喇。要唔要開始{routine}？',
    zh: '{name?{name}，}打太极的时间到了。要不要开始{routine}？', vi: 'Đến giờ tập thái cực quyền rồi{name?, {name} ơi}. Mình bắt đầu {routine} nhé?',
    params: ['name', 'routine'], note: 'A tai chi time: the speaker asks, and a yes starts the routine there. name: who it\'s for, or empty',
  },
  // The weekly note to the family (family/week.ts): one line each.
  'week.title': { en: 'This week at home{names? with {names:and}}', yue: '今個星期屋企{names?：{names:list}}', zh: '本周家里情况{names?：{names:list}}', vi: 'Tuần này ở nhà{names? với {names:and}}', params: ['names'] },
  'week.mornings': {
    en: '{name} was usually up by {usual} (seen {seen} of {days} mornings).', yue: '{name}通常{usual}前起身（{days}朝見到{seen}朝）。',
    zh: '{name}通常{usual}前起床（{days}个早上里有{seen}个有动静）。', vi: '{name} thường dậy trước {usual} (thấy {seen}/{days} buổi sáng).',
    params: ['name', 'usual', 'seen', 'days'], note: 'Seen: a light switched, a voice command, water used or motion, before the check-in time',
  },
  'week.mornings.new': {
    en: '{name}: up and about on {seen} of {days} mornings.', yue: '{name}：{days}朝有{seen}朝見到起身。', zh: '{name}：{days}个早上里有{seen}个有起床的动静。', vi: '{name}: thấy dậy {seen}/{days} buổi sáng.',
    params: ['name', 'seen', 'days'], note: 'Too few weeks yet for a usual time',
  },
  'week.later': {
    en: '{name} was up later than usual on {n} days ({days:list}). Maybe give them a call.', yue: '{name}有{n}日比平時遲起身（{days:list}），不如打個電話問候吓。',
    zh: '{name}有{n}天比平时起得晚（{days:list}），不妨打个电话问候一下。', vi: '{name} dậy muộn hơn thường lệ {n} ngày ({days:list}). Có lẽ nên gọi hỏi thăm.',
    params: ['name', 'n', 'days'],
  },
  'week.no_sign': {
    en: 'Mornings with no sign of {name} by {by}: {n}.', yue: '有{n}朝{by}前都未見到{name}嘅動靜。', zh: '有{n}个早上到{by}还没有{name}的动静。', vi: 'Số buổi sáng không thấy {name} trước {by}: {n}.',
    params: ['name', 'by', 'n'],
  },
  'week.not_ok': { en: 'Times {name} said they weren’t OK: {n}.', yue: '{name}有{n}次話唔舒服。', zh: '{name}有{n}次说不舒服。', vi: '{name} nói không khỏe {n} lần.', params: ['name', 'n'], safety: true },
  'week.tai_chi': {
    en: '{name?{name}: }{routine} done on {done} of {asked} days.', yue: '{name?{name}：}{routine}，{asked}日做咗{done}日。', zh: '{name?{name}：}{routine}，{asked}天做了{done}天。', vi: '{name?{name}: }{routine}: tập {done}/{asked} ngày.',
    params: ['name', 'routine', 'done', 'asked'], note: 'Tai chi times: invited, and done',
  },
  'week.reminder': {
    en: '“{text}”: answered yes on {yes} of {asked} days.', yue: '「{text}」：{asked}日答咗「有」{yes}日。', zh: '“{text}”：{asked}天里回答“有”{yes}天。', vi: '“{text}”: trả lời có {yes}/{asked} ngày.',
    params: ['text', 'yes', 'asked'], note: 'A spoken reminder that asks back',
  },
  'week.sos': { en: 'Calls for help this week: {n}.', yue: '今個星期有{n}次求救。', zh: '本周有{n}次求救。', vi: '{n} lần gọi cứu giúp trong tuần.', params: ['n'], safety: true },
  'movement.stopped': { en: 'Stopped. Well done.', yue: '停咗喇，做得好。', zh: '停了，做得好。', vi: 'Đã dừng. Làm tốt lắm.' },
  'movement.none': { en: "There's no tai chi going.", yue: '而家冇做緊太極。', zh: '现在没有在做太极。', vi: 'Hiện không có bài tập nào.' },
  'movement.on_screen': {
    en: 'To follow {name} on this screen, open Family → Tai chi. To have it said, ask a voice speaker: "start tai chi".',
    yue: '想喺呢個畫面跟住做{name}，打開「家庭」→「太極」。想有聲帶住做，同語音喇叭講「開始打太極」。',
    zh: '想在这个画面跟着做{name}，打开“家庭”→“太极”。想有语音带着做，对语音音箱说“开始打太极”。',
    vi: 'Để tập {name} trên màn hình này, mở Gia đình → Thái cực. Để có giọng hướng dẫn, nói với loa: "tập thái cực".', params: ['name'],
  },
} as const satisfies Record<string, Entry>;
