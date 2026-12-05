/** What devices are doing, and temperatures indoors (nlp/state-question.ts, nlp/status.ts, nlp/indoor.ts). */
import type { Entry } from './entry';

export const statesArea = {
  // "Is the garage closed?", 車房門閂咗未？, 厨房灯开了吗？, "Đèn bếp bật chưa?" (nlp/state-question.ts).
  // `many`: more than one device, for English "is" or "are".
  'state.open': { en: '{names} {many:are} open.', yue: '{names}開咗。', zh: '{names}开着。', vi: '{names:cap} đang mở.', params: ['names', 'many'], note: 'A garage door that is open' },
  'state.closed': { en: '{names} {many:are} closed.', yue: '{names}閂咗。', zh: '{names}关着。', vi: '{names:cap} đã đóng.', params: ['names', 'many'] },
  'state.on': { en: '{names} {many:are} on.', yue: '{names}開咗。', zh: '{names}开着。', vi: '{names:cap} đang bật.', params: ['names', 'many'] },
  'state.off': { en: '{names} {many:are} off.', yue: '{names}熄咗。', zh: '{names}关着。', vi: '{names:cap} đang tắt.', params: ['names', 'many'] },
  'state.all.open': { en: 'All of {names} are open.', yue: '{names}全部開咗。', zh: '{names}都开着。', vi: 'Tất cả {names} đang mở.', params: ['names'], note: 'Every device a group name means, all the same' },
  'state.all.closed': { en: 'All of {names} are closed.', yue: '{names}全部閂咗。', zh: '{names}都关着。', vi: 'Tất cả {names} đã đóng.', params: ['names'] },
  'state.all.on': { en: 'All of {names} are on.', yue: '{names}全部開咗。', zh: '{names}都开着。', vi: 'Tất cả {names} đang bật.', params: ['names'] },
  'state.all.off': { en: 'All of {names} are off.', yue: '{names}全部熄咗。', zh: '{names}都关着。', vi: 'Tất cả {names} đang tắt.', params: ['names'] },
  'state.offline.door_one': {
    en: '{names} isn\'t answering, so I can\'t tell whether it\'s open or closed.', yue: '連唔到{names}，唔知佢開定閂。',
    zh: '连不上{names}，不知道开着还是关着。', vi: 'Không kết nối được {names}, nên tôi không biết đang mở hay đóng.', params: ['names'],
  },
  'state.offline.door': {
    en: '{names} aren\'t answering, so I can\'t tell whether they\'re open or closed.', yue: '連唔到{names}，唔知佢哋開定閂。',
    zh: '连不上{names}，不知道开着还是关着。', vi: 'Không kết nối được {names}, nên tôi không biết đang mở hay đóng.', params: ['names'],
  },
  'state.offline.device_one': {
    en: '{names} isn\'t answering, so I can\'t tell whether it\'s on or off.', yue: '連唔到{names}，唔知佢開定熄。',
    zh: '连不上{names}，不知道开着还是关着。', vi: 'Không kết nối được {names}, nên tôi không biết đang bật hay tắt.', params: ['names'],
  },
  'state.offline.device': {
    en: '{names} aren\'t answering, so I can\'t tell whether they\'re on or off.', yue: '連唔到{names}，唔知佢哋開定熄。',
    zh: '连不上{names}，不知道开着还是关着。', vi: 'Không kết nối được {names}, nên tôi không biết đang bật hay tắt.', params: ['names'],
  },

  // "What's on?", "is the kitchen light on?" (nlp/status.ts, English today).
  'onoff.list.on': { en: 'On now: {names:and}.', yue: '而家開咗：{names:and}。', zh: '现在开着：{names:and}。', vi: 'Đang bật: {names:and}.', params: ['names'] },
  'onoff.list.off': { en: 'Off now: {names:and}.', yue: '而家熄咗：{names:and}。', zh: '现在关着：{names:and}。', vi: 'Đang tắt: {names:and}.', params: ['names'] },
  'onoff.none.devices_on': { en: 'No devices are on right now.', yue: '而家冇裝置開咗。', zh: '现在没有设备开着。', vi: 'Bây giờ không có thiết bị nào đang bật.' },
  'onoff.none.devices_off': { en: 'No devices are off right now.', yue: '而家冇裝置熄咗。', zh: '现在没有设备关着。', vi: 'Bây giờ không có thiết bị nào đang tắt.' },
  'onoff.none.lights_on': { en: 'No lights are on right now.', yue: '而家冇燈開咗。', zh: '现在没有灯开着。', vi: 'Bây giờ không có đèn nào đang bật.' },
  'onoff.none.lights_off': { en: 'No lights are off right now.', yue: '而家冇燈熄咗。', zh: '现在没有灯关着。', vi: 'Bây giờ không có đèn nào đang tắt.' },
  'onoff.offline': {
    en: 'Offline, so not known: {names:and}.', yue: '離線，唔知狀態：{names:and}。', zh: '离线，不知道状态：{names:and}。', vi: 'Mất kết nối, không biết trạng thái: {names:and}.',
    params: ['names'], note: 'After the list of what is on or off',
  },
  'onoff.one.on': { en: '{name} is on.', yue: '{name}開咗。', zh: '{name}开着。', vi: '{name} đang bật.', params: ['name'] },
  'onoff.one.off': { en: '{name} is off.', yue: '{name}熄咗。', zh: '{name}关着。', vi: '{name} đang tắt.', params: ['name'] },
  'onoff.one.offline': {
    en: '{name} is offline, so its state isn\'t known.', yue: '{name}離線，唔知佢開定熄。', zh: '{name}离线，不知道开着还是关着。', vi: '{name} mất kết nối, không biết đang bật hay tắt.',
    params: ['name'],
  },
  'onoff.group.on': { en: 'On: {names:and}.', yue: '開咗：{names:and}。', zh: '开着：{names:and}。', vi: 'Đang bật: {names:and}.', params: ['names'], note: 'The devices a group name means, by state' },
  'onoff.group.off': { en: 'Off: {names:and}.', yue: '熄咗：{names:and}。', zh: '关着：{names:and}。', vi: 'Đang tắt: {names:and}.', params: ['names'] },
  'onoff.group.offline': { en: 'Offline: {names:and}.', yue: '離線：{names:and}。', zh: '离线：{names:and}。', vi: 'Mất kết nối: {names:and}.', params: ['names'] },

  // "What's the temperature in the kitchen?", 主人房幾度？ (nlp/indoor.ts). `t`, `h`, `c`: degrees, already written.
  'indoor.now.in': {
    en: 'It’s {t} in the {place}{offline? (its last reading: the thermostat is offline)}.', yue: '{place}而家{t}{offline?（恆溫器離線，呢個係最後讀數）}。',
    zh: '{place}现在{t}{offline?（温控器离线，这是最后的读数）}。', vi: '{place:cap} bây giờ {t}{offline? (máy điều nhiệt mất kết nối, đây là lần đo cuối)}.',
    params: ['place', 't', 'offline'], note: 'One thermostat\'s reading: "It’s 70°F in the kitchen."',
  },
  'indoor.now.on': {
    en: 'It’s {t} on the {place}{offline? (its last reading: the thermostat is offline)}.', yue: '{place}而家{t}{offline?（恆溫器離線，呢個係最後讀數）}。',
    zh: '{place}现在{t}{offline?（温控器离线，这是最后的读数）}。', vi: '{place:cap} bây giờ {t}{offline? (máy điều nhiệt mất kết nối, đây là lần đo cuối)}.',
    params: ['place', 't', 'offline'], note: 'A floor: "It’s 69°F on the 2nd floor."',
  },
  'indoor.now.bare': {
    en: 'It’s {t} {place}{offline? (its last reading: the thermostat is offline)}.', yue: '{place}而家{t}{offline?（恆溫器離線，呢個係最後讀數）}。',
    zh: '{place}现在{t}{offline?（温控器离线，这是最后的读数）}。', vi: '{place:cap} bây giờ {t}{offline? (máy điều nhiệt mất kết nối, đây là lần đo cuối)}.',
    params: ['place', 't', 'offline'], note: 'Upstairs or downstairs: "It’s 69°F upstairs."',
  },
  'indoor.set.heat': { en: 'The heat is set to {h}.', yue: '暖氣設定咗{h}。', zh: '暖气设定在{h}。', vi: 'Máy sưởi đặt ở {h}.', params: ['h'] },
  'indoor.set.cool': { en: 'The air conditioning is set to {c}.', yue: '冷氣設定咗{c}。', zh: '冷气设定在{c}。', vi: 'Máy lạnh đặt ở {c}.', params: ['c'] },
  'indoor.set.auto': { en: 'It’s set to keep it between {h} and {c}.', yue: '設定咗保持喺{h}至{c}之間。', zh: '设定保持在{h}到{c}之间。', vi: 'Đặt giữ trong khoảng {h} đến {c}.', params: ['h', 'c'] },
  'indoor.set.off': { en: 'The thermostat is off.', yue: '恆溫器關咗。', zh: '温控器关着。', vi: 'Máy điều nhiệt đang tắt.' },
  'indoor.unknown': {
    en: 'The {place} thermostat isn’t reporting a temperature right now.', yue: '{place}嘅恆溫器而家冇報溫度。', zh: '{place}的温控器现在没有报告温度。',
    vi: 'Máy điều nhiệt ở {place} bây giờ không báo nhiệt độ.', params: ['place'],
  },
  'indoor.none': {
    en: 'The thermostats aren’t reporting temperatures right now.', yue: '恆溫器而家冇報溫度。', zh: '温控器现在没有报告温度。', vi: 'Các máy điều nhiệt bây giờ không báo nhiệt độ.',
  },
  'indoor.item': { en: '{place} {t}', yue: '{place}{t}', zh: '{place}{t}', vi: '{place} {t}', params: ['place', 't'], note: 'One place in the list of several: "kitchen 70°F"' },
  'indoor.item.first': { en: '{place:cap} {t}', yue: '{place}{t}', zh: '{place}{t}', vi: '{place} {t}', params: ['place', 't'], note: 'The first, starting an English sentence' },
  'indoor.all': {
    en: 'Inside now: {parts:and}.', yue: '屋企而家：{parts}。', zh: '家里现在：{parts}。', vi: 'Trong nhà bây giờ: {parts:comma}.',
    params: ['parts'], note: 'Cantonese and Mandarin get the places already joined with ，',
  },
} as const satisfies Record<string, Entry>;
