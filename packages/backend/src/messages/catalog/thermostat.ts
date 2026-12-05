/** Thermostats set by Chat and voice: what was set, and why it couldn't be (nlp/thermostat-command.ts). */
import type { Entry } from './entry';

export const thermostat = {
  'thermo.heat': { en: '{place:cap} is set to heat to {t}.', yue: '{place}暖氣調咗去{t}。', zh: '{place}暖气已调到{t}。', vi: 'Đã chỉnh sưởi {place} đến {t}.', params: ['place', 't'] },
  'thermo.cool': { en: '{place:cap} is set to cool to {t}.', yue: '{place}冷氣調咗去{t}。', zh: '{place}冷气已调到{t}。', vi: 'Đã chỉnh làm mát {place} đến {t}.', params: ['place', 't'] },
  'thermo.auto': {
    en: '{place:cap} is set to keep it between {h} and {c}.', yue: '{place}調咗保持喺{h}至{c}之間。', zh: '{place}已调到保持在{h}到{c}之间。', vi: 'Đã chỉnh {place} giữ trong khoảng {h} đến {c}.',
    params: ['place', 'h', 'c'],
  },
  // Sent, but the thermostat hasn't said yet: Honeywell's cloud can take half a minute.
  'thermo.heat_soon': { en: '{place:cap} is being set to heat to {t}.', yue: '{place}暖氣調緊去{t}。', zh: '{place}暖气正在调到{t}。', vi: 'Đang chỉnh sưởi {place} đến {t}.', params: ['place', 't'] },
  'thermo.cool_soon': { en: '{place:cap} is being set to cool to {t}.', yue: '{place}冷氣調緊去{t}。', zh: '{place}冷气正在调到{t}。', vi: 'Đang chỉnh làm mát {place} đến {t}.', params: ['place', 't'] },
  'thermo.auto_soon': {
    en: '{place:cap} is being set to keep it between {h} and {c}.', yue: '{place}調緊保持喺{h}至{c}之間。', zh: '{place}正在调到保持在{h}到{c}之间。', vi: 'Đang chỉnh {place} giữ trong khoảng {h} đến {c}.',
    params: ['place', 'h', 'c'],
  },
  'thermo.slow': {
    en: ' The thermostat is slow to answer, so it can take a minute.', yue: '恆溫器回應慢，可能要等一陣。', zh: '温控器反应慢，可能要等一会儿。', vi: ' Máy điều nhiệt phản hồi chậm, có thể mất một phút.',
    note: 'Added after the answer: English and Vietnamese start with a space',
  },
  'thermo.turned_on': {
    en: ' It was off, so I turned it on.', yue: '佢頭先熄咗，所以開返佢。', zh: '它之前关着，所以已经打开。', vi: ' Nó đang tắt nên tôi đã bật lên.',
    note: 'Added after the answer: English and Vietnamese start with a space',
  },
  'thermo.at_edge': {
    en: '{place:cap} is already at {t}, as far as Chat and voice can set it. Change that in Settings → Devices, or use its card.',
    yue: '{place}已經係{t}，Chat 同語音最多只可以調到咁。可以喺「設定 → 裝置」改，或者用佢張卡。',
    zh: '{place}已经是{t}，聊天和语音最多只能调到这里。可以在“设置 → 设备”里改，或用它的卡片。',
    vi: '{place:cap} đã ở {t}, mức xa nhất Chat và giọng nói được chỉnh. Đổi trong Cài đặt → Thiết bị, hoặc dùng thẻ của nó.',
    params: ['place', 't'],
  },
  'thermo.outside': {
    en: 'Chat and voice can set {place} between {lo} and {hi}. Change that range in Settings → Devices, or use its card.',
    yue: 'Chat 同語音只可以將{place}調到{lo}至{hi}之間。可以喺「設定 → 裝置」改範圍，或者用佢張卡。',
    zh: '聊天和语音只能把{place}调到{lo}到{hi}之间。可以在“设置 → 设备”里改范围，或用它的卡片。',
    vi: 'Chat và giọng nói chỉ chỉnh được {place} trong khoảng {lo} đến {hi}. Đổi khoảng này trong Cài đặt → Thiết bị, hoặc dùng thẻ của nó.',
    params: ['place', 'lo', 'hi'],
  },
  'thermo.offline': { en: '{place:cap} isn’t connected right now.', yue: '{place}嘅恆溫器而家未連線。', zh: '{place}的温控器现在没有连接。', vi: 'Máy điều nhiệt {place} hiện không kết nối.', params: ['place'] },
  'thermo.cant': { en: '{place:cap} can’t be set from here: use its card.', yue: '{place}唔可以喺度調，請用佢張卡。', zh: '{place}不能在这里调，请用它的卡片。', vi: 'Không chỉnh được {place} từ đây: hãy dùng thẻ của nó.', params: ['place'] },
  'thermo.protected': {
    en: '{name} is protected, so it can only be changed from its card.', yue: '{name} 受保護，淨係可以喺佢張卡度改。', zh: '{name} 受保护，只能在它的卡片上更改。', vi: '{name} được bảo vệ, chỉ đổi được trên thẻ của nó.',
    params: ['name'],
  },
  'thermo.none': { en: 'There’s no thermostat in HomeHub.', yue: 'HomeHub 冇恆溫器。', zh: 'HomeHub 里没有温控器。', vi: 'HomeHub không có máy điều nhiệt nào.' },
  'thermo.nowhere': {
    en: 'There’s no thermostat for “{what}”. Thermostats: {names:comma}.', yue: '「{what}」冇恆溫器。恆溫器有：{names:list}。',
    zh: '“{what}”没有温控器。温控器有：{names:list}。', vi: 'Không có máy điều nhiệt cho “{what}”. Máy điều nhiệt: {names:list}.',
    params: ['what', 'names'],
  },
  'thermo.which': {
    en: 'Which thermostat? Say it with the room, such as “set the kitchen to 69”: {names:comma}.', yue: '邊個恆溫器？講埋房間，例如「廚房調到69度」：{names:list}。',
    zh: '哪个温控器？说上房间，比如“厨房调到21度”：{names:list}。', vi: 'Máy điều nhiệt nào? Nói kèm phòng, ví dụ “chỉnh nhiệt độ bếp 69 độ”: {names:list}.',
    params: ['names'],
  },
  'thermo.which.aloud': {
    en: 'Which thermostat? Say it with the room, such as “set the kitchen to 69”.', yue: '邊個恆溫器？講埋房間，例如「廚房調到69度」。',
    zh: '哪个温控器？说上房间，比如“厨房调到21度”。', vi: 'Máy điều nhiệt nào? Nói kèm phòng, ví dụ “chỉnh nhiệt độ bếp 69 độ”.',
  },
  'thermo.failed': { en: 'Couldn’t set {place}: {why}', yue: '調唔到{place}：{why}', zh: '调不了{place}：{why}', vi: 'Không chỉnh được {place}: {why}', params: ['place', 'why'] },
} as const satisfies Record<string, Entry>;
