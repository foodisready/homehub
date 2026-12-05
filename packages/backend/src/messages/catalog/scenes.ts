/** Scenes run by Chat, voice and Siri, thermostats left out of timers, and Chat's own fallbacks (nlp/commands.ts, nlp/nlp.service.ts). */
import type { Entry } from './entry';

export const scenes = {
  'scene.done': {
    en: 'Done: {scene}.', yue: '搞掂，{scene}。', zh: '好的，{scene}。', vi: 'Xong, {scene}.', params: ['scene'], moment: 'scene',
    note: 'A scene run by a voice speaker in another language (English uses Settings → Replies)',
  },
  'scene.empty': { en: '{scene} has no devices in it.', yue: '{scene}入面冇裝置。', zh: '{scene}里没有设备。', vi: '{scene} không có thiết bị nào.', params: ['scene'] },
  'scene.ran_part': { en: 'Ran part of {scene}.', yue: '做咗{scene}嘅一部分。', zh: '已执行{scene}的一部分。', vi: 'Đã chạy một phần {scene}.', params: ['scene'] },
  'scene.held': {
    en: '{devices:and} {devices:are} being held, so I left {devices:them} as is.', yue: '{devices:list}而家保持緊，所以冇郁。',
    zh: '{devices:list}正被保持，所以没有改动。', vi: '{devices:list} đang được giữ nguyên, nên tôi không thay đổi.', params: ['devices'],
  },
  'power.thermostat_no_timer': {
    en: '{device} doesn\'t take a timer: its end would turn it off, stopping the heating and cooling. Say “turn on {device}” without a time.',
    yue: '{device}唔可以用計時：時間一到會熄咗佢，冷暖氣都會停。講「開{device}」，唔使講時間。',
    zh: '{device}不能用定时：时间一到会把它关掉，冷暖气都会停。说“打开{device}”，不用说时间。',
    vi: '{device} không dùng hẹn giờ: hết giờ sẽ tắt nó, ngừng cả sưởi và làm mát. Nói “bật {device}” mà không nói thời gian.',
    params: ['device'],
  },
  'power.thermostats_left_one': {
    en: ' I left {devices:and} as it is: a thermostat doesn\'t take a timer.', yue: '{devices:list}冇郁：恆溫器唔可以用計時。',
    zh: '{devices:list}没有改动：温控器不能用定时。', vi: ' Tôi để nguyên {devices:list}: máy điều nhiệt không dùng hẹn giờ.',
    params: ['devices'], note: 'Added after the answer: English and Vietnamese start with a space',
  },
  'power.thermostats_left': {
    en: ' I left {devices:and} as they are: a thermostat doesn\'t take a timer.', yue: '{devices:list}冇郁：恆溫器唔可以用計時。',
    zh: '{devices:list}没有改动：温控器不能用定时。', vi: ' Tôi để nguyên {devices:list}: máy điều nhiệt không dùng hẹn giờ.',
    params: ['devices'],
  },
  'power.thermostats_on_one': {
    en: ' I left {names} on: say “turn off {first}” to turn it off.', yue: '{names}仲開住：講「熄{first}」就會熄。',
    zh: '{names}还开着：说“关掉{first}”就会关。', vi: ' Tôi để {names} bật: nói “tắt {first}” để tắt.',
    params: ['names', 'first'], note: 'A room turned off, its thermostat left on: turning one off is asked first',
  },
  'power.thermostats_on': {
    en: ' I left {names} on: say “turn off {first}” to turn one off.', yue: '{names}仲開住：講「熄{first}」就會熄。',
    zh: '{names}还开着：说“关掉{first}”就会关。', vi: ' Tôi để {names} bật: nói “tắt {first}” để tắt một cái.',
    params: ['names', 'first'],
  },
  'chat.model_down': {
    en: 'HomeHub’s chat model isn’t answering right now, so I can only do simple commands, such as “turn on the kitchen lights” or “turn on the fan for 30 minutes”. Health has details.',
    yue: 'HomeHub 嘅對話模型而家冇回應，我暫時只可以做簡單指令，例如「開廚房燈」。詳情可以睇 Health。',
    zh: 'HomeHub 的对话模型现在没有响应，我暂时只能执行简单指令，例如“打开厨房灯”。详情请看 Health 页面。',
    vi: 'Mô hình trò chuyện của HomeHub hiện chưa trả lời, nên tôi chỉ làm được các lệnh đơn giản, như “bật đèn bếp”. Xem chi tiết ở trang Health.',
  },
  'chat.not_understood': {
    en: 'Sorry, I didn\'t manage that. Try saying it another way, such as "turn on the office lights".', yue: '唔好意思，我做唔到。試吓用第二個講法，例如「開書房燈」。',
    zh: '抱歉，我没办到。换个说法试试，比如“打开书房灯”。', vi: 'Xin lỗi, tôi chưa làm được. Hãy thử nói cách khác, ví dụ “bật đèn văn phòng”.',
  },
} as const satisfies Record<string, Entry>;
