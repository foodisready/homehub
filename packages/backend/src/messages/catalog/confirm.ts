/** "Should I…?" questions, their answers, and the Yes and No buttons. */
import type { Entry } from './entry';

export const confirm = {
  'confirm.ask.on': {
    en: 'Should I turn on {names}{minutes? for {minutes} minutes}?', yue: '係咪要開{names}{minutes?{minutes}分鐘}？',
    zh: '要打开{names}{minutes?{minutes}分钟}吗？', vi: 'Có phải bạn muốn bật {names}{minutes? trong {minutes} phút} không?',
    params: ['names', 'minutes'],
  },
  'confirm.ask.off': {
    en: 'Should I turn off {names}{minutes? for {minutes} minutes}?', yue: '係咪要熄{names}{minutes?{minutes}分鐘}？',
    zh: '要关掉{names}{minutes?{minutes}分钟}吗？', vi: 'Có phải bạn muốn tắt {names}{minutes? trong {minutes} phút} không?',
    params: ['names', 'minutes'],
  },
  'confirm.ask.close': {
    en: 'Should I close {names}{minutes? for {minutes} minutes}?', yue: '係咪要閂{names}{minutes?{minutes}分鐘}？',
    zh: '要关上{names}{minutes?{minutes}分钟}吗？', vi: 'Có phải bạn muốn đóng {names}{minutes? trong {minutes} phút} không?',
    params: ['names', 'minutes'],
  },
  'confirm.ask.scene_arms': {
    en: 'Should I run {names}? It arms the alarm.', yue: '係咪要行{names}？會開埋警報。',
    zh: '要运行{names}吗？会同时打开警报。', vi: 'Có phải bạn muốn chạy {names} không? Nó sẽ bật báo động.',
    params: ['names'], safety: true,
  },
  'confirm.ask.temperature_f': {
    en: 'Should I set {names} to {n} degrees Fahrenheit?', yue: '係咪要將{names}調到華氏{n}度？',
    zh: '要把{names}调到华氏{n}度吗？', vi: 'Có phải bạn muốn chỉnh {names} đến {n} độ F không?',
    params: ['names', 'n'],
  },
  'confirm.ask.temperature_c': {
    en: 'Should I set {names} to {n} degrees Celsius?', yue: '係咪要將{names}調到攝氏{n}度？',
    zh: '要把{names}调到摄氏{n}度吗？', vi: 'Có phải bạn muốn chỉnh {names} đến {n} độ C không?',
    params: ['names', 'n'],
  },
  'confirm.nothing_done': {
    en: 'OK, I left everything as it was.', yue: '好，我乜都冇改。', zh: '好的，我什么都没改。', vi: 'Được, tôi không thay đổi gì.',
  },
  'confirm.remembered': {
    en: 'Next time I\'ll know "{phrase}".', yue: '下次我會記得「{phrase}」。', zh: '下次我会记得“{phrase}”。', vi: 'Lần sau tôi sẽ hiểu "{phrase}".',
    params: ['phrase'],
  },
  'answer.yes': { en: 'Yes', yue: '係', zh: '是', vi: 'Có', note: 'The Yes button under "Should I…?"' },
  'answer.no': { en: 'No', yue: '唔係', zh: '不是', vi: 'Không', note: 'The No button under "Should I…?"' },
} as const satisfies Record<string, Entry>;
