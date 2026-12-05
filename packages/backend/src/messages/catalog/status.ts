/** What's open and what's low: the doors and windows, garage doors, and batteries (nlp/openings-question.ts, nlp/battery-question.ts). */
import type { Entry } from './entry';

export const status = {
  // Batteries.
  'battery.kind.alarm_sensor': { en: 'alarm sensor', yue: '警報感應器', zh: '警报感应器', vi: 'cảm biến báo động' },
  'battery.kind.ring_camera': { en: 'Ring camera', yue: 'Ring 鏡頭', zh: 'Ring 摄像头', vi: 'camera Ring' },
  'battery.item': {
    en: '{name} ({kind}{level?, {level}%})', yue: '{name}（{kind}{level?，{level}%}）', zh: '{name}（{kind}{level?，{level}%}）', vi: '{name} ({kind}{level?, {level}%})',
    params: ['name', 'kind', 'level'],
  },
  'battery.none': { en: 'No batteries are low.', yue: '冇電池就嚟冇電。', zh: '没有电池快没电。', vi: 'Không có pin nào sắp hết.' },
  'battery.list_one': { en: 'One battery is low: {items:and}.', yue: '電池就嚟冇電：{items:list}。', zh: '电池快没电：{items:list}。', vi: 'Sắp hết pin: {items:list}.', params: ['items'] },
  'battery.list': { en: '{n} batteries are low: {items:and}.', yue: '電池就嚟冇電：{items:list}。', zh: '电池快没电：{items:list}。', vi: 'Sắp hết pin: {items:list}.', params: ['n', 'items'] },
  'battery.count.sensors': { en: '{n} alarm sensors', yue: '{n}個警報感應器', zh: '{n}个警报感应器', vi: '{n} cảm biến báo động', params: ['n'] },
  'battery.count.cameras': { en: '{n} Ring cameras', yue: '{n}個 Ring 鏡頭', zh: '{n}个 Ring 摄像头', vi: '{n} camera Ring', params: ['n'] },
  'battery.aloud': {
    en: '{parts:and} low. See which on HomeHub\'s Health page.', yue: '{parts:and}電池就嚟冇電。喺 HomeHub 嘅「健康」頁睇係邊個。',
    zh: '{parts:and}电池快没电了。在 HomeHub 的“健康”页面查看是哪个。', vi: '{parts:and} sắp hết pin. Xem là cái nào ở trang Sức khỏe của HomeHub.',
    params: ['parts'], note: 'Said by a Cantonese, Mandarin or Vietnamese voice, which can\'t say the sensors\' English names',
  },

  // Doors, windows and garage doors.
  'openings.open': { en: 'Open: {list:and}.', yue: '開咗：{list:and}。', zh: '开着：{list:and}。', vi: 'Đang mở: {list:and}.', params: ['list'] },
  'openings.rest_closed': { en: 'Everything else is closed.', yue: '其他全部閂晒。', zh: '其他都关好了。', vi: 'Còn lại đã đóng hết.' },
  'openings.all_closed': { en: 'Everything\'s closed: {what:and}.', yue: '全部閂晒：{what:and}。', zh: '都关好了：{what:and}。', vi: 'Đã đóng hết: {what:and}.', params: ['what'] },
  'openings.unknown_one': {
    en: '{who} isn’t answering, so I can’t tell.', yue: '{who}冇回應，唔知閂咗未。', zh: '{who}没有回应，不知道关了没有。', vi: '{who} không phản hồi, không biết đã đóng chưa.', params: ['who'],
  },
  'openings.unknown': {
    en: '{who} aren’t answering, so I can’t tell.', yue: '{who}冇回應，唔知閂咗未。', zh: '{who}没有回应，不知道关了没有。', vi: '{who} không phản hồi, không biết đã đóng chưa.', params: ['who'],
  },
  'openings.unwatched_one': {
    en: '{what} doesn’t report open or closed, so I can’t tell about it.', yue: '有{what}唔會報開定閂，唔知閂咗未。',
    zh: '有{what}不回报开关状态，不知道关了没有。', vi: '{what} không báo trạng thái đóng mở, không biết đã đóng chưa.', params: ['what'],
  },
  'openings.unwatched': {
    en: '{what} don’t report open or closed, so I can’t tell about them.', yue: '有{what}唔會報開定閂，唔知閂咗未。',
    zh: '有{what}不回报开关状态，不知道关了没有。', vi: '{what} không báo trạng thái đóng mở, không biết đã đóng chưa.', params: ['what'],
  },
  'openings.alarm_stale': {
    en: 'The alarm isn’t answering, so the doors and windows may be out of date.', yue: '警報系統冇回應，門窗可能唔係最新。',
    zh: '警报系统没有回应，门窗可能不是最新的。', vi: 'Hệ thống báo động không phản hồi, cửa có thể chưa cập nhật.',
  },
  'openings.named': { en: '{name}{t? ({t})}', yue: '{name}{t?（{t}）}', zh: '{name}{t?（{t}）}', vi: '{name}{t? ({t})}', params: ['name', 't'], note: 'An open thing and for how long: "Garage Left (25 min)"' },
  'openings.since.minutes': { en: '{m} min', yue: '{m}分鐘', zh: '{m}分钟', vi: '{m} phút', params: ['m'] },
  'openings.since.hours': { en: '{h} hr{half? 30 min}', yue: '{h}個鐘', zh: '{h}小时', vi: '{h} tiếng', params: ['h', 'half'] },
  'openings.count.doors': { en: '{n} doors', yue: '{n}個門', zh: '{n}个门', vi: '{n} cửa ra vào', params: ['n'], note: 'Counted by a voice that can\'t say their English names' },
  'openings.count.windows': { en: '{n} windows', yue: '{n}個窗', zh: '{n}个窗', vi: '{n} cửa sổ', params: ['n'] },
  'openings.count.any': { en: '{n} doors and windows', yue: '{n}個門窗', zh: '{n}个门窗', vi: '{n} cửa', params: ['n'] },
  'openings.garages.one': { en: 'the garage door', yue: '車房門', zh: '车库门', vi: '{n} cửa ga-ra', params: ['n'] },
  'openings.garages.two': { en: 'both garage doors', yue: '兩道車房門', zh: '两扇车库门', vi: '{n} cửa ga-ra', params: ['n'] },
  'openings.garages.many': { en: 'all {n} garage doors', yue: '{n}道車房門', zh: '{n}扇车库门', vi: '{n} cửa ga-ra', params: ['n'] },
  'openings.doors.one': { en: 'the door', yue: '{n}個門', zh: '{n}个门', vi: '{n} cửa ra vào', params: ['n'] },
  'openings.doors.many': { en: 'all {n} doors', yue: '{n}個門', zh: '{n}个门', vi: '{n} cửa ra vào', params: ['n'] },
  'openings.windows.one': { en: 'the window', yue: '{n}個窗', zh: '{n}个窗', vi: '{n} cửa sổ', params: ['n'] },
  'openings.windows.many': { en: 'all {n} windows', yue: '{n}個窗', zh: '{n}个窗', vi: '{n} cửa sổ', params: ['n'] },
  'openings.mixed.one': { en: 'the doors and windows', yue: '{n}個門窗', zh: '{n}个门窗', vi: '{n} cửa ra vào và cửa sổ', params: ['n'] },
  'openings.mixed.many': { en: 'all {n} doors and windows', yue: '{n}個門窗', zh: '{n}个门窗', vi: '{n} cửa ra vào và cửa sổ', params: ['n'] },
} as const satisfies Record<string, Entry>;
