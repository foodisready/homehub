/** Switching devices on and off, timers, and "off for a while". */
import type { Entry } from './entry';

export const power = {
  'power.on': {
    en: 'Turned on {device}.', yue: '開咗{device}。', zh: '已打开{device}。', vi: 'Đã {verb} {device}.',
    params: ['device', 'verb'], moment: 'on',
    note: '{verb}: the Vietnamese verb as said (bật, mở), or bật',
  },
  'power.off': {
    en: 'Turned off {device}.', yue: '熄咗{device}。', zh: '已关掉{device}。', vi: 'Đã {verb} {device}.',
    params: ['device', 'verb'], moment: 'off',
  },
  'power.timer': {
    en: 'Turned on {device} for {minutes:duration}.', yue: '開咗{device}，{minutes:duration}之後熄。',
    zh: '已打开{device}，{minutes:duration}后关掉。', vi: 'Đã {verb} {device} trong {minutes:duration}.',
    params: ['device', 'minutes', 'verb'], moment: 'timer',
  },
  'power.kept_off': {
    en: "Turned off {device} for {minutes:duration}. Motion and schedules won't turn {several:them} on before {minutes:until}.",
    yue: '熄咗{device}，{minutes:duration}內感應器同時間表都唔會再開。',
    zh: '已关掉{device}，{minutes:duration}内感应器和时间表都不会再打开。',
    vi: 'Đã {verb} {device}. Trong {minutes:duration} tới, cảm biến và lịch sẽ không bật lại.',
    params: ['device', 'minutes', 'several', 'verb'],
    note: 'Off now, and kept off: motion lights and schedules leave it alone that long',
  },
  'power.turned': {
    en: 'Turned {state} {devices:and}{minutes? for {minutes:duration}}.', yue: '{state}咗{devices:list}。', zh: '已{state}{devices:list}。', vi: 'Đã {state} {devices:list}.',
    params: ['state', 'devices', 'minutes'],
    note: 'Part of a mixed answer, when some were switched and others weren\'t. {state}: on or off in the language',
  },
  'power.unreached': {
    en: "I couldn't reach {devices:and}.", yue: '連唔到{devices:list}。', zh: '连不上{devices:list}。', vi: 'Không kết nối được {devices:list}.',
    params: ['devices'],
  },
  'power.which': {
    en: 'Which one do you mean: {names:comma}?', yue: '你指邊個：{names:comma}？', zh: '你是指哪一个：{names:comma}？', vi: 'Ý bạn là cái nào: {names:comma}?',
    params: ['names'],
  },
  'power.which.aloud': {
    en: 'Several devices are called {name}: give one of them another name.', yue: '有幾個都叫{name}，請改個名。',
    zh: '有几个设备都叫{name}，请改个名字。', vi: 'Có nhiều thiết bị cùng tên {name}, vui lòng đổi tên.', params: ['name'],
    note: 'Said by a voice speaker, which can\'t read out a list of English names',
  },
  'power.protected': {
    en: "{device} is protected, so Chat won't switch it. Use its tile on the dashboard.",
    yue: '{device}受保護，我唔會喺度開關佢。請用主頁上面個掣。',
    zh: '{device}受保护，我不会在这里开关它。请用主页上的按钮。',
    vi: '{device} được bảo vệ, nên tôi không bật tắt nó từ đây. Hãy dùng nút của nó trên trang chủ.',
    params: ['device'], safety: true,
  },
  'power.left_alone': {
    en: '{devices:and} {devices:are} protected, so I left {devices:them} alone.',
    yue: '{devices:list}受保護，我冇郁佢哋。', zh: '{devices:list}受保护，我没有动它们。', vi: '{devices:list} được bảo vệ, tôi không thay đổi.',
    params: ['devices'], safety: true,
  },
  'power.resumed': {
    en: 'Resumed {devices:and}.', yue: '恢復咗{devices:list}。', zh: '已恢复{devices:list}。', vi: 'Đã bật lại {devices:list}.',
    params: ['devices'], note: 'Cameras turned back on',
  },
  'power.vacuum_start': {
    en: 'Starting {devices:and}.', yue: '開始咗{devices:list}。', zh: '已开始{devices:list}。', vi: 'Đã bắt đầu {devices:list}.',
    params: ['devices'],
  },
  'power.vacuum_home': {
    en: 'Sending {devices:and} home.', yue: '叫咗{devices:list}返去。', zh: '已让{devices:list}回去。', vi: 'Đã cho {devices:list} về.',
    params: ['devices'],
  },
} as const satisfies Record<string, Entry>;
