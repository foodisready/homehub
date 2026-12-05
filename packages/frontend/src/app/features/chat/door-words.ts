/** What Chat says while a garage door opened from its button opens, in the conversation's language. */
/** When to look whether a garage door opened: after the opener has been read again (25 s), with a margin. */
export const DOOR_CHECK_MS = 28_000;

export type DoorLang = 'en' | 'yue' | 'zh' | 'vi';

/** The conversation's language, from the answer the button is under. */
export function doorLang(text: string): DoorLang {
  if (/[\u4e00-\u9fff]/.test(text)) return /[车门开关们这么没吗]/.test(text) ? 'zh' : 'yue';
  return /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỷỹỵ]/i.test(text) ? 'vi' : 'en';
}

export const DOOR_WORDS: Record<DoorLang, { confirm: (n: string) => string; opening: (n: string) => string; open: (n: string, at: string) => string; notOpen: (n: string) => string; unknown: (n: string) => string; unreached: (n: string) => string }> = {
  en: {
    confirm: (n) => `Open ${n}?`,
    opening: (n) => `Opening ${n}…`,
    open: (n, at) => `✓ ${n} is open (${at}).`,
    notOpen: (n) => `${n} didn't open. Check it, or use its tile on the dashboard.`,
    unknown: (n) => `Sent. Check ${n}'s tile to see that it opened.`,
    unreached: (n) => `Couldn't reach ${n}. Try its tile on the dashboard.`,
  },
  yue: {
    confirm: (n) => `開${n}？`,
    opening: (n) => `開緊${n}…`,
    open: (n, at) => `✓ ${n}開咗（${at}）。`,
    notOpen: (n) => `${n}冇開到。請檢查下，或者用主頁上面個掣。`,
    unknown: (n) => `已經叫咗佢開，喺主頁睇下${n}開咗未。`,
    unreached: (n) => `連唔到${n}。請用主頁上面個掣。`,
  },
  zh: {
    confirm: (n) => `打开${n}？`,
    opening: (n) => `正在打开${n}…`,
    open: (n, at) => `✓ ${n}已经打开（${at}）。`,
    notOpen: (n) => `${n}没有打开。请检查一下，或者用主页上的按钮。`,
    unknown: (n) => `已经发送，请在主页看看${n}有没有打开。`,
    unreached: (n) => `连不上${n}。请用主页上的按钮。`,
  },
  vi: {
    confirm: (n) => `Mở ${n}?`,
    opening: (n) => `Đang mở ${n}…`,
    open: (n, at) => `✓ ${n} đã mở (${at}).`,
    notOpen: (n) => `${n} không mở được. Hãy kiểm tra, hoặc dùng nút của nó trên trang chủ.`,
    unknown: (n) => `Đã gửi lệnh. Xem nút của ${n} trên trang chủ để biết đã mở chưa.`,
    unreached: (n) => `Không kết nối được ${n}. Hãy dùng nút của nó trên trang chủ.`,
  },
};
