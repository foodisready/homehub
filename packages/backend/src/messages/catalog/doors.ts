/** Garage doors and cameras: opening, closing, and what voice may not do. */
import type { Entry } from './entry';

export const doors = {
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
