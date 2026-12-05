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
} as const satisfies Record<string, Entry>;
