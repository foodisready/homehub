/** Setting things up from Chat, and the list of what can be said (nlp/setup-tools.ts, nlp/command-list.ts). */
import type { Entry } from './entry';

export const setupArea = {
  // ── Setting things up from Chat: read back before saving, then what was done ──
  'setup.declined': { en: 'OK, I didn’t set anything up.', yue: '好，我冇設定任何嘢。', zh: '好的，我什么都没设置。', vi: 'Được, tôi chưa cài đặt gì.', note: 'A no to a read-back' },
  'setup.deleted': { en: 'Deleted.', yue: '已經刪咗。', zh: '已删除。', vi: 'Đã xoá.' },
  'setup.already_gone': {
    en: 'It was already gone.', yue: '已經冇咗喇。', zh: '已经没有了。', vi: 'Nó đã bị xoá rồi.',
    note: 'Deleting a check-in someone else deleted first: said in English only today',
  },

  // Days and dates, as a reminder or check-in reads them back. Clock times: timeWords in nlp/setup-tools.ts.
  'setup.days.every': { en: 'every day', yue: '每日', zh: '每天', vi: 'mỗi ngày' },
  'setup.days.weekdays': { en: 'on weekdays', yue: '星期一至五', zh: '周一到周五', vi: 'các ngày trong tuần' },
  'setup.days.weekends': { en: 'at weekends', yue: '週末', zh: '周末', vi: 'cuối tuần' },
  'setup.days.on': { en: 'on {days:and}', yue: '{days:and}', zh: '{days:and}', vi: 'vào {days:and}', params: ['days'], note: 'Some days of the week: "on Monday and Thursday"' },
  'setup.day.sunday': { en: 'Sunday', yue: '星期日', zh: '星期日', vi: 'Chủ nhật' },
  'setup.day.monday': { en: 'Monday', yue: '星期一', zh: '星期一', vi: 'thứ Hai' },
  'setup.day.tuesday': { en: 'Tuesday', yue: '星期二', zh: '星期二', vi: 'thứ Ba' },
  'setup.day.wednesday': { en: 'Wednesday', yue: '星期三', zh: '星期三', vi: 'thứ Tư' },
  'setup.day.thursday': { en: 'Thursday', yue: '星期四', zh: '星期四', vi: 'thứ Năm' },
  'setup.day.friday': { en: 'Friday', yue: '星期五', zh: '星期五', vi: 'thứ Sáu' },
  'setup.day.saturday': { en: 'Saturday', yue: '星期六', zh: '星期六', vi: 'thứ Bảy' },
  'setup.date.today': { en: 'today', yue: '今日', zh: '今天', vi: 'hôm nay' },
  'setup.date.tomorrow': { en: 'tomorrow', yue: '聽日', zh: '明天', vi: 'ngày mai' },
  'setup.date.on': {
    en: 'on {date}', yue: '{m}月{d}日{weekday}', zh: '{m}月{d}日{weekday}', vi: 'vào {weekday}, ngày {d}/{m}', params: ['date', 'weekday', 'd', 'm'],
    note: 'A one-time reminder\'s day. {date}: "Tuesday, Nov 24", as English writes it; {weekday}: the day\'s name; {d}, {m}: day and month',
  },
  'setup.when': {
    en: '{times:and} {days}', yue: '{days}{times:and}', zh: '{days}{times:and}', vi: '{times:and} {days}', params: ['times', 'days'],
    note: '"9 AM and 9 PM every day"; in Chinese the day comes first, with no space: 每日上午9點',
  },

  // Reminders.
  'setup.reminder.line': { en: '{when}: “{text}”', yue: '{when}：“{text}”', zh: '{when}：“{text}”', vi: '{when}: “{text}”', params: ['when', 'text'] },
  'setup.reminder.add_one': {
    en: 'Should I add this reminder? At {when} the speakers will say “{text}”{ask?, then ask if it’s done. If nobody says yes, the family is told}.',
    yue: '要唔要加呢個提醒？{when}，喇叭會講「{text}」{ask?，再問做咗未。冇人答係嘅話，就會通知家人}。',
    zh: '要添加这个提醒吗？{when}，音箱会说“{text}”{ask?，然后问做了没有。没人回答是的话，就会通知家人}。',
    vi: 'Có phải bạn muốn thêm lời nhắc này không? Lúc {when}, loa sẽ nói “{text}”{ask?, rồi hỏi đã làm chưa. Nếu không ai trả lời có, gia đình sẽ được báo}.',
    params: ['when', 'text', 'ask'],
  },
  'setup.reminder.add': {
    en: 'Should I add these reminders? At {when} the speakers will say “{text}”{ask?, then ask if it’s done. If nobody says yes, the family is told}.',
    yue: '要唔要加呢啲提醒？{when}，喇叭會講「{text}」{ask?，再問做咗未。冇人答係嘅話，就會通知家人}。',
    zh: '要添加这些提醒吗？{when}，音箱会说“{text}”{ask?，然后问做了没有。没人回答是的话，就会通知家人}。',
    vi: 'Có phải bạn muốn thêm các lời nhắc này không? Lúc {when}, loa sẽ nói “{text}”{ask?, rồi hỏi đã làm chưa. Nếu không ai trả lời có, gia đình sẽ được báo}.',
    params: ['when', 'text', 'ask'], note: 'The same text said at several times of day',
  },
  'setup.reminder.added_one': {
    en: 'Done. The reminder is on the Family page, where you can change {repeats?or pause }it.', yue: '搞掂。提醒喺「家人」頁，可以喺嗰度改{repeats?或者暫停}。',
    zh: '好了。提醒在“家人”页面，可以在那里修改{repeats?或暂停}。', vi: 'Xong. Lời nhắc ở trang Gia đình, nơi bạn có thể sửa{repeats? hoặc tạm dừng}.', params: ['repeats'],
    note: '{repeats}: it repeats, so it can be paused (a one-time reminder can\'t)',
  },
  'setup.reminder.added': {
    en: 'Done. {n} reminders are on the Family page, where you can change {repeats?or pause }them.', yue: '搞掂。{n}個提醒喺「家人」頁，可以喺嗰度改{repeats?或者暫停}。',
    zh: '好了。{n}个提醒在“家人”页面，可以在那里修改{repeats?或暂停}。', vi: 'Xong. {n} lời nhắc ở trang Gia đình, nơi bạn có thể sửa{repeats? hoặc tạm dừng}.', params: ['n', 'repeats'],
  },
  'setup.reminder.delete_one': {
    en: 'Should I delete this reminder? {lines}', yue: '要唔要刪除呢個提醒？{lines}', zh: '要删除这个提醒吗？{lines}', vi: 'Có phải bạn muốn xoá lời nhắc này không? {lines}', params: ['lines'],
  },
  'setup.reminder.delete': {
    en: 'Should I delete these {n} reminders? {lines}', yue: '要唔要刪除呢{n}個提醒？{lines}', zh: '要删除这{n}个提醒吗？{lines}', vi: 'Có phải bạn muốn xoá {n} lời nhắc này không? {lines}', params: ['n', 'lines'],
  },
  'setup.reminder.deleted_one': { en: 'Deleted it.', yue: '已經刪咗。', zh: '已删除。', vi: 'Đã xoá.' },
  'setup.reminder.deleted': { en: 'Deleted {n} reminders.', yue: '已經刪咗{n}個提醒。', zh: '已删除{n}个提醒。', vi: 'Đã xoá {n} lời nhắc.', params: ['n'] },

  // Who gets told: "the HomeHub app on 3 phones (Anna and Jeff) and 2 email addresses".
  'setup.audience.phones_one': {
    en: 'the HomeHub app on {n} phone{people? ({people:and})}', yue: '{n}部手機嘅HomeHub', zh: '{n}部手机上的HomeHub', vi: 'ứng dụng HomeHub trên {n} điện thoại', params: ['n', 'people'],
  },
  'setup.audience.phones': {
    en: 'the HomeHub app on {n} phones{people? ({people:and})}', yue: '{n}部手機嘅HomeHub', zh: '{n}部手机上的HomeHub', vi: 'ứng dụng HomeHub trên {n} điện thoại', params: ['n', 'people'],
  },
  'setup.audience.emails_one': { en: '{n} email address', yue: '{n}個電郵地址', zh: '{n}个邮箱', vi: '{n} địa chỉ email', params: ['n'] },
  'setup.audience.emails': { en: '{n} email addresses', yue: '{n}個電郵地址', zh: '{n}个邮箱', vi: '{n} địa chỉ email', params: ['n'] },
  'setup.audience.family': { en: 'the family', yue: '家人', zh: '家人', vi: 'gia đình', note: 'Who is told, when no phone or email is set up yet' },
  'setup.nobody': {
    en: 'Nobody would be told yet: turn on notifications in the HomeHub app on each phone that should hear, in Settings → Notifications.',
    yue: '而家未有人會收到通知：喺每部要收嘅手機，打開HomeHub「設定 → 通知」。',
    zh: '现在还没有人会收到通知：在每部要收的手机上，打开HomeHub“设置 → 通知”。',
    vi: 'Hiện chưa ai nhận được thông báo: hãy bật thông báo trong ứng dụng HomeHub trên mỗi điện thoại, ở Cài đặt → Thông báo.',
  },

  // Daily check-ins.
  'setup.checkin.span': { en: 'between {from} and {by} {days}', yue: '{days}{from}至{by}', zh: '{days}{from}到{by}', vi: 'từ {from} đến {by} {days}', params: ['from', 'by', 'days'] },
  'setup.checkin.add': {
    en: 'Should I set up a check-in for {name}? If there’s no sign of activity at home {span} (a light or plug switched, motion, the app, voice or water), {ask_first?I’ll ask at home first, then }tell {who}.',
    yue: '要唔要幫{name}設定每日報平安？如果{span}屋企冇任何動靜，{ask_first?我會先喺屋企問一聲，再}通知{who}。',
    zh: '要为{name}设置每日报平安吗？如果{span}家里没有任何动静，{ask_first?我会先在家里问一声，再}通知{who}。',
    vi: 'Có phải bạn muốn cài kiểm tra hằng ngày cho {name} không? Nếu không có hoạt động nào trong nhà {span}, {ask_first?tôi sẽ hỏi trong nhà trước, rồi }báo cho {who}.',
    params: ['name', 'span', 'ask_first', 'who'],
  },
  'setup.checkin.added': {
    en: 'Done. It’s on the Family page, where you can choose which devices count, pause it, or send a test alert.',
    yue: '搞掂。喺「家人」頁可以揀邊啲裝置計、暫停，或者試發通知。',
    zh: '好了。在“家人”页面可以选择哪些设备算数、暂停，或者发送测试通知。',
    vi: 'Xong. Có thể xem ở trang Gia đình, để chọn thiết bị, tạm dừng hoặc gửi thông báo thử.',
  },
  'setup.checkin.delete': {
    en: 'Should I delete the check-in for {name} (by {by})? The family won’t be told if there’s no activity.', yue: '要唔要刪除{name}嘅每日報平安？',
    zh: '要删除{name}的每日报平安吗？', vi: 'Có phải bạn muốn xoá kiểm tra hằng ngày cho {name} không?', params: ['name', 'by'],
  },

  // A device's watts, for the Energy page.
  'setup.watts.ask': {
    en: 'Should I set {device} to {watts} W? The Energy page will estimate its use from that.', yue: '要唔要將{device}設定為{watts}瓦？能源頁會用呢個數估算。',
    zh: '要把{device}设为{watts}瓦吗？能源页会用这个数估算。', vi: 'Có phải bạn muốn đặt {device} là {watts} W không? Trang Năng lượng sẽ ước tính từ con số này.', params: ['device', 'watts'],
  },
  'setup.watts.done': {
    en: 'Done. {device} is counted at {watts} W.', yue: '搞掂。{device}而家按{watts}瓦計。', zh: '好了。{device}现在按{watts}瓦计算。', vi: 'Xong. {device} được tính là {watts} W.', params: ['device', 'watts'],
  },

  // Changing a schedule. {device}: the device or scene it runs; {label}: the schedule's name.
  'setup.schedule.pause': {
    en: 'Should I pause {device}’s “{label}” schedule?', yue: '要唔要暫停{device}嘅「{label}」時間表？', zh: '要暂停{device}的“{label}”时间表吗？',
    vi: 'Có phải bạn muốn tạm dừng lịch “{label}” của {device} không?', params: ['device', 'label'],
  },
  'setup.schedule.resume': {
    en: 'Should I resume {device}’s “{label}” schedule?', yue: '要唔要恢復{device}嘅「{label}」時間表？', zh: '要恢复{device}的“{label}”时间表吗？',
    vi: 'Có phải bạn muốn tiếp tục lịch “{label}” của {device} không?', params: ['device', 'label'],
  },
  'setup.schedule.move': {
    en: 'Should I change {device}’s “{label}” schedule to {action} {when}{paused?, paused}?',
    yue: '要唔要將{device}嘅「{label}」時間表改做{when}{action}{paused?，暫停住}？',
    zh: '要把{device}的“{label}”时间表改成{when}{action}{paused?，并暂停}吗？',
    vi: 'Có phải bạn muốn đổi lịch “{label}” của {device} thành {action} {when}{paused?, tạm dừng} không?', params: ['device', 'label', 'action', 'when', 'paused'],
    note: '{action}: one of setup.schedule.action_*; {when}: the new time (setup.when, or setup.sun.* with setup.sun.before/after)',
  },
  'setup.schedule.action_run': { en: 'run it', yue: '運行', zh: '运行', vi: 'chạy' },
  'setup.schedule.action_open': { en: 'open it', yue: '打開', zh: '打开', vi: 'mở' },
  'setup.schedule.action_close': { en: 'close it', yue: '閂', zh: '关闭', vi: 'đóng' },
  'setup.schedule.action_on': { en: 'turn it on', yue: '開', zh: '打开', vi: 'bật' },
  'setup.schedule.action_off': { en: 'turn it off', yue: '閂', zh: '关掉', vi: 'tắt' },
  // A schedule's sun time, for a move read back in another language (English uses the Schedules page's words).
  'setup.sun.sunrise': { en: 'sunrise', yue: '日出', zh: '日出', vi: 'mặt trời mọc' },
  'setup.sun.sunset': { en: 'sunset', yue: '日落', zh: '日落', vi: 'mặt trời lặn' },
  'setup.sun.dawn': { en: 'dawn', yue: '天光', zh: '黎明', vi: 'rạng sáng' },
  'setup.sun.dusk': { en: 'dusk', yue: '黃昏', zh: '黄昏', vi: 'chạng vạng' },
  'setup.sun.golden_hour': { en: 'golden hour', yue: '黃金時段', zh: '黄金时段', vi: 'giờ vàng' },
  'setup.sun.solar_noon': { en: 'solar noon', yue: '正午', zh: '正午', vi: 'giữa trưa' },
  'setup.sun.at': { en: 'at {sun} {days}', yue: '{days}{sun}', zh: '{days}{sun}', vi: 'lúc {sun} {days}', params: ['sun', 'days'] },
  'setup.sun.before': { en: '{minutes:duration} before {sun} {days}', yue: '{days}{sun}前{minutes:duration}', zh: '{days}{sun}前{minutes:duration}', vi: '{minutes:duration} trước khi {sun} {days}', params: ['minutes', 'sun', 'days'] },
  'setup.sun.after': { en: '{minutes:duration} after {sun} {days}', yue: '{days}{sun}後{minutes:duration}', zh: '{days}{sun}后{minutes:duration}', vi: '{minutes:duration} sau khi {sun} {days}', params: ['minutes', 'sun', 'days'] },
  'setup.schedule.done': { en: 'Done. It’s changed on the Schedules page too.', yue: '搞掂。時間表頁都改咗。', zh: '好了。时间表页面也改了。', vi: 'Xong. Trang Lịch cũng đã cập nhật.' },

  // ── "What can I say?": the command list (nlp/command-list.ts). The examples themselves stay there. ──
  'commands.title.lights': { en: 'Lights & plugs', yue: '燈同插蘇', zh: '灯和插座', vi: 'Đèn và ổ cắm' },
  'commands.title.scenes': { en: 'Scenes', yue: '場景', zh: '场景', vi: 'Ngữ cảnh' },
  'commands.title.music': { en: 'Music', yue: '音樂', zh: '音乐', vi: 'Nhạc' },
  'commands.title.intercom': { en: 'Intercom', yue: '對講', zh: '对讲', vi: 'Nhắn trong nhà' },
  'commands.title.questions': { en: 'Ask about the home', yue: '問屋企嘅情況', zh: '问家里的情况', vi: 'Hỏi về nhà' },
  'commands.title.garage': { en: 'Garage door', yue: '車房門', zh: '车库门', vi: 'Cửa gara' },
  'commands.title.cameras': { en: 'Cameras', yue: '鏡頭', zh: '摄像头', vi: 'Camera' },
  'commands.title.vacuum': { en: 'Robot vacuum', yue: '吸塵機', zh: '扫地机器人', vi: 'Robot hút bụi' },
  'commands.title.family': { en: 'Reminders & check-ins', yue: '提醒同報平安', zh: '提醒和报平安', vi: 'Lời nhắc và báo bình an' },
  'commands.intro.sample': { en: 'Some things to try:', yue: '可以試吓講：', zh: '可以试试说：', vi: 'Bạn có thể thử nói:' },
  'commands.intro.all': { en: 'What you can say:', yue: '你可以講：', zh: '你可以说：', vi: 'Những gì bạn có thể nói:' },
  'commands.intro.some': { en: 'You can say:', yue: '你可以講：', zh: '你可以说：', vi: 'Bạn có thể nói:', note: 'Before the groups asked for' },
  'commands.more': {
    en: 'Say “show me all commands” for the rest, or “show me music commands” for one kind.',
    yue: '想睇晒，講「所有指令」；淨係一類，例如「音樂指令」。',
    zh: '想看全部，说“所有指令”；只看一类，比如“音乐指令”。',
    vi: 'Nói “tất cả các lệnh” để xem hết, hoặc “các lệnh nhạc” cho một loại.',
  },
  'commands.none': { en: 'There’s nothing in this home for that yet.', yue: '呢個屋企暫時未有呢類嘢。', zh: '这个家里暂时还没有这类设备。', vi: 'Nhà này chưa có thứ đó.' },
} as const satisfies Record<string, Entry>;
