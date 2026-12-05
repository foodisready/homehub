/**
 * Everything HomeHub says, once, in English, Cantonese, Mandarin and Vietnamese (docs/MESSAGE_CATALOG_PLAN.md).
 * Templates and their placeholders: messages/say.ts. Each entry lists the values it takes (`params`); the
 * tests check every language uses only those, and that every entry has all four languages.
 *
 * `moment`: the English comes from the reply chosen in Settings → Replies (nlp/replies.ts).
 * `safety`: about the house's safety (garage doors, cameras, the alarm): never to be reworded in Settings.
 *
 * Grouped by area. To add a message: add an entry here, then use it with say('area.thing', lang, {…}).
 */

interface Entry {
  readonly en: string;
  readonly yue: string;
  readonly zh: string;
  readonly vi: string;
  readonly params?: readonly string[];
  readonly moment?: 'on' | 'off' | 'timer' | 'scene';
  readonly safety?: boolean;
  /** What it's for, when the id doesn't say. */
  readonly note?: string;
}

const power = {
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

const doors = {
  'door.opening': {
    en: 'Opening {devices:and}.', yue: '開緊{devices:list}。', zh: '正在开{devices:list}。', vi: 'Đang mở {devices:list}.',
    params: ['devices'],
  },
  'door.closing': {
    en: 'Closing {devices:and}.', yue: '閂緊{devices:list}。', zh: '正在关{devices:list}。', vi: 'Đang đóng {devices:list}.',
    params: ['devices'],
  },
  'door.open.refused': {
    en: "For safety, I won't open a garage door from here. Use its tile on the dashboard.",
    yue: '為咗安全，我唔會喺度開車房門。請用主頁上面個掣。',
    zh: '为了安全，我不会在这里打开车库门。请用主页上的按钮。',
    vi: 'Vì an toàn, tôi không mở cửa ga-ra từ đây. Hãy dùng nút của nó trên trang chủ.',
    safety: true, note: 'Voice and Siri, where there is nothing to tap',
  },
  'door.open.tap': {
    en: "For safety, I won't open a garage door from words alone. Tap the button below to open it, or use its tile on the dashboard.",
    yue: '為咗安全，我唔會淨係聽講就開車房門。㩒下面個掣就開到，或者用主頁上面個掣。',
    zh: '为了安全，我不会只凭一句话就打开车库门。点下面的按钮就能打开，或者用主页上的按钮。',
    vi: 'Vì an toàn, tôi không mở cửa ga-ra chỉ từ lời nói. Bấm nút bên dưới để mở, hoặc dùng nút của nó trên trang chủ.',
    safety: true, note: 'In the app\'s Chat, with an Open button under it (nlp/offers.ts)',
  },
  'door.button.open': {
    en: 'Open {device}', yue: '開{device}', zh: '打开{device}', vi: 'Mở {device}',
    params: ['device'], note: 'The button under a refusal to open a garage door from words',
  },
  'door.confirm.open': {
    en: 'Open {device}?', yue: '開{device}？', zh: '打开{device}？', vi: 'Mở {device}?',
    params: ['device'], safety: true, note: 'Asked once more when the button is tapped',
  },
  'door.status.opening': {
    en: 'Opening {device}…', yue: '開緊{device}…', zh: '正在打开{device}…', vi: 'Đang mở {device}…',
    params: ['device'],
  },
  'door.status.open': {
    en: '✓ {device} is open ({at}).', yue: '✓ {device}開咗（{at}）。', zh: '✓ {device}已经打开（{at}）。', vi: '✓ {device} đã mở ({at}).',
    params: ['device', 'at'], note: '{at}: the time it opened, filled in by the app',
  },
  'door.status.not_open': {
    en: "{device} didn't open. Check it, or use its tile on the dashboard.", yue: '{device}冇開到。請檢查下，或者用主頁上面個掣。',
    zh: '{device}没有打开。请检查一下，或者用主页上的按钮。', vi: '{device} không mở được. Hãy kiểm tra, hoặc dùng nút của nó trên trang chủ.',
    params: ['device'], safety: true,
  },
  'door.status.unknown': {
    en: "Sent. Check {device}'s tile to see that it opened.", yue: '已經叫咗佢開，喺主頁睇下{device}開咗未。',
    zh: '已经发送，请在主页看看{device}有没有打开。', vi: 'Đã gửi lệnh. Xem nút của {device} trên trang chủ để biết đã mở chưa.',
    params: ['device'],
  },
  'door.status.unreached': {
    en: "Couldn't reach {device}. Try its tile on the dashboard.", yue: '連唔到{device}。請用主頁上面個掣。',
    zh: '连不上{device}。请用主页上的按钮。', vi: 'Không kết nối được {device}. Hãy dùng nút của nó trên trang chủ.',
    params: ['device'],
  },
  'camera.pause.refused': {
    en: "For safety, I can't pause cameras that way.",
    yue: '為咗安全，我唔可以咁樣暫停鏡頭。',
    zh: '为了安全，我不能这样暂停摄像头。',
    vi: 'Vì an toàn, tôi không thể tạm dừng camera theo cách này.',
    safety: true,
  },
} as const satisfies Record<string, Entry>;

const confirm = {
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

/** Every message, by id. */
export const CATALOG = { ...power, ...doors, ...confirm } as const;

export type MessageId = keyof typeof CATALOG;

/** The values a message takes, by name; never for one that takes none. */
export type ParamsOf<Id extends MessageId> = (typeof CATALOG)[Id] extends { params: readonly (infer P)[] } ? P & string : never;

/** All entries, for tests and the export to the voice bridge and the app. */
export const ENTRIES: Readonly<Record<string, Entry>> = CATALOG;
