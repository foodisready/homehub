/** The intercom: pages to rooms and people, replies, and what's said on the speakers (family/page.ts). */
import type { Entry } from './entry';

export const intercom = {
  'page.spoken': {
    en: '{to?{to}, }{from?{from} says: }{msg}', yue: '{to?{to}，}{from?{from}話：}{msg}',
    zh: '{to?{to}，}{from?{from}说：}{msg}', vi: '{to?{to}, }{from?{from} nhắn: }{msg}',
    params: ['to', 'from', 'msg'], note: 'What the speakers say: "Ethan, Jeff says: dinner is ready"',
  },
  'page.paging': {
    en: 'Paging {where:and}: “{msg}”', yue: '通知緊{where:list}：「{msg}」', zh: '正在通知{where:list}：“{msg}”', vi: 'Đang báo {where:and}: “{msg}”',
    params: ['where', 'msg'],
  },
  'page.phone': { en: '{name}’s phone', yue: '{name}部手機', zh: '{name}的手机', vi: 'điện thoại của {name}', params: ['name'] },
  'page.voice_speaker': {
    en: '{name}', yue: '語音喇叭', zh: '语音音箱', vi: 'loa giọng nói', params: ['name'],
    note: 'A voice speaker still called by its factory name (HomeHub Voice 0adaaf): its own name in English',
  },
  'page.everyone': { en: 'everyone', yue: '大家', zh: '大家', vi: 'cả nhà' },
  'page.someone': { en: 'someone at home', yue: '屋企人', zh: '家里人', vi: 'người ở nhà' },
  'page.nowhere': {
    en: 'There’s nowhere to say it: no voice speaker is connected and no Sonos speaker can be used.',
    yue: '冇地方講到：冇語音喇叭連接，亦冇 Sonos 喇叭用得。', zh: '没有地方可以播：没有连接语音音箱，也没有可用的 Sonos 音箱。',
    vi: 'Không có chỗ nào để nói: không có loa giọng nói nào kết nối và không dùng được loa Sonos nào.',
  },
  'page.no_room': {
    en: 'There’s no speaker in “{room}” to page.', yue: '「{room}」冇喇叭可以通知。', zh: '“{room}”没有音箱可以通知。', vi: 'Không có loa nào ở “{room}” để báo.',
    params: ['room'],
  },
  'page.no_reply': {
    en: 'There’s no page in the last 15 minutes to reply to.', yue: '過去15分鐘冇通知可以覆。', zh: '过去15分钟没有可以回复的通知。',
    vi: 'Không có lời nhắn nào trong 15 phút qua để trả lời.',
  },
  'page.replied': { en: 'Sent your reply to {to}.', yue: '已經覆咗{to}。', zh: '已回复{to}。', vi: 'Đã gửi trả lời cho {to}.', params: ['to'] },
  'page.reply_from': { en: 'Reply from {from}', yue: '{from}嘅回覆', zh: '{from}的回复', vi: 'Trả lời từ {from}', params: ['from'], note: 'A phone notification\'s title' },
  'page.message_from': { en: 'Message from {from}', yue: '{from}嘅訊息', zh: '{from}的消息', vi: 'Tin nhắn từ {from}', params: ['from'], note: 'A phone notification\'s title' },
  'page.quiet': {
    en: ' Not said on {names}: its quiet hours.',
    yue: ' {names}而家係安靜時間，冇講。',
    zh: ' {names}现在是安静时段，没有播。',
    vi: ' Không nói trên {names}: đang trong giờ yên tĩnh.',
    params: ['names'], note: 'Added after the answer, so it starts with a space; quiet hours are set per speaker in Settings',
  },
  'page.google_busy': {
    en: ' Left out, as it’s playing something: {names}.',
    yue: ' {names}播緊嘢，所以冇講。',
    zh: ' {names}正在播放，所以没有播。',
    vi: ' {names} đang phát nội dung khác nên không nói.',
    params: ['names'], note: 'Added after the answer, so it starts with a space; a Google speaker isn’t interrupted',
  },
  'page.no_phone': {
    en: ' {name} hasn’t turned on HomeHub notifications, so nothing went to their phone: they can in Settings → Notifications on it.',
    yue: ' {name}未開 HomeHub 通知，所以冇傳去佢部手機：喺佢手機嘅「設定 → 通知」開。',
    zh: ' {name}还没开 HomeHub 通知，所以没有发到他们的手机：可以在手机的“设置 → 通知”里打开。',
    vi: ' {name} chưa bật thông báo HomeHub nên không gửi tới điện thoại: bật trong Cài đặt → Thông báo trên điện thoại đó.',
    params: ['name'], note: 'Added after the answer, so it starts with a space',
  },
} as const satisfies Record<string, Entry>;
