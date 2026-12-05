/** Time, date and weather answers, and what to wear (nlp/native-questions.ts, nlp/questions.ts). */
import type { Entry } from './entry';

export const weatherArea = {
  // ── The time ──────────────────────────────────────────────────
  'time.now': { en: "It's {time}.", yue: '而家係{time}。', zh: '现在是{time}。', vi: 'Bây giờ là {time}.', params: ['time'], note: 'The clock as the home writes it: "3:05 PM"' },
  'time.clock.on_the_hour': {
    en: "It's {hour} o'clock {period}.", yue: '而家係{period}{hour}點正。', zh: '现在是{period}{hour}点整。', vi: 'Bây giờ là {hour} giờ {period}.',
    params: ['hour', 'period'], note: 'The clock said in words, on the hour; hour is 1 to 12, period a time.period entry',
  },
  'time.clock.half': {
    en: "It's half past {hour} {period}.", yue: '而家係{period}{hour}點半。', zh: '现在是{period}{hour}点半。', vi: 'Bây giờ là {hour} giờ {minute} phút {period}.',
    params: ['hour', 'minute', 'period'], note: 'Half past the hour (minute is 30)',
  },
  'time.clock.minutes': {
    en: "It's {hour}:{mm} {period}.", yue: '而家係{period}{hour}點{mm}分。', zh: '现在是{period}{hour}点{mm}分。', vi: 'Bây giờ là {hour} giờ {minute} phút {period}.',
    params: ['hour', 'minute', 'mm', 'period'], note: 'Any other minute; mm is the minute with two digits ("05")',
  },
  // The part of the day, as each language puts it beside the clock. Where one starts and ends is in code.
  'time.period.early': { en: 'in the early morning', yue: '凌晨', zh: '凌晨', vi: 'rạng sáng' },
  'time.period.morning': { en: 'in the morning', yue: '朝早', zh: '早上', vi: 'sáng' },
  'time.period.noon': { en: 'at noon', yue: '中午', zh: '中午', vi: 'trưa' },
  'time.period.afternoon': { en: 'in the afternoon', yue: '下晝', zh: '下午', vi: 'chiều' },
  'time.period.evening': { en: 'in the evening', yue: '夜晚', zh: '晚上', vi: 'tối' },
  'time.period.night': { en: 'at night', yue: '深夜', zh: '深夜', vi: 'đêm' },

  // ── The date ──────────────────────────────────────────────────
  'date.now': { en: "It's {date}.", yue: '今日係{date}。', zh: '今天是{date}。', vi: 'Hôm nay là {date}.', params: ['date'], note: 'The date as the home writes it: "Saturday, December 5"' },
  'date.today': {
    en: 'Today is {weekday}, {month}/{day}.', yue: '今日係{month}月{day}號，{weekday}。', zh: '今天是{month}月{day}号，{weekday}。',
    vi: 'Hôm nay là {weekday}, ngày {day} tháng {month}.', params: ['weekday', 'month', 'day'], note: 'month and day are numbers; weekday a date.weekday entry',
  },
  'date.weekday.sun': { en: 'Sunday', yue: '星期日', zh: '星期日', vi: 'Chủ nhật' },
  'date.weekday.mon': { en: 'Monday', yue: '星期一', zh: '星期一', vi: 'thứ hai' },
  'date.weekday.tue': { en: 'Tuesday', yue: '星期二', zh: '星期二', vi: 'thứ ba' },
  'date.weekday.wed': { en: 'Wednesday', yue: '星期三', zh: '星期三', vi: 'thứ tư' },
  'date.weekday.thu': { en: 'Thursday', yue: '星期四', zh: '星期四', vi: 'thứ năm' },
  'date.weekday.fri': { en: 'Friday', yue: '星期五', zh: '星期五', vi: 'thứ sáu' },
  'date.weekday.sat': { en: 'Saturday', yue: '星期六', zh: '星期六', vi: 'thứ bảy' },
  'date.day.today': { en: 'today', yue: '今日', zh: '今天', vi: 'hôm nay', note: 'The day a forecast is for, inside a sentence' },
  'date.day.tomorrow': { en: 'tomorrow', yue: '聽日', zh: '明天', vi: 'ngày mai', note: 'The day a forecast is for, inside a sentence' },

  // ── The weather ───────────────────────────────────────────────
  // Conditions, from Open-Meteo's code (home/weather.ts describeWeather). The English is that description.
  'weather.cond.clear': { en: 'clear', yue: '天晴', zh: '晴天', vi: 'trời quang' },
  'weather.cond.mostly_clear': { en: 'mostly clear', yue: '大致天晴', zh: '大致晴朗', vi: 'trời khá quang' },
  'weather.cond.partly_cloudy': { en: 'partly cloudy', yue: '間中有雲', zh: '局部多云', vi: 'có mây rải rác' },
  'weather.cond.cloudy': { en: 'cloudy', yue: '多雲', zh: '多云', vi: 'nhiều mây' },
  'weather.cond.foggy': { en: 'foggy', yue: '有霧', zh: '有雾', vi: 'có sương mù' },
  'weather.cond.drizzly': { en: 'drizzly', yue: '有毛毛雨', zh: '有毛毛雨', vi: 'có mưa phùn' },
  'weather.cond.light_rain': { en: 'light rain', yue: '有微雨', zh: '有小雨', vi: 'có mưa nhẹ' },
  'weather.cond.rain': { en: 'rain', yue: '有雨', zh: '有雨', vi: 'có mưa' },
  'weather.cond.heavy_rain': { en: 'heavy rain', yue: '有大雨', zh: '有大雨', vi: 'mưa to' },
  'weather.cond.freezing_rain': { en: 'freezing rain', yue: '有凍雨', zh: '有冻雨', vi: 'mưa băng' },
  'weather.cond.light_snow': { en: 'light snow', yue: '有小雪', zh: '有小雪', vi: 'có tuyết nhẹ' },
  'weather.cond.snow': { en: 'snow', yue: '落雪', zh: '下雪', vi: 'có tuyết' },
  'weather.cond.thunderstorms': { en: 'thunderstorms', yue: '有雷暴', zh: '有雷暴', vi: 'có giông' },
  'weather.cond.mixed': { en: 'mixed', yue: '天氣多變', zh: '天气多变', vi: 'thời tiết thay đổi' },

  // "What's the weather?": temperatures come written ("35°F"); rain is the chance, given only from 30%.
  'weather.today': {
    en: "Right now it's {now}{feels?, feeling like {feels},} and {cond}. Today's high is {high} and the low is {low}.{rain? There's a {rain}% chance of rain.}",
    yue: '而家{now}，{cond}。今日最高{high}，最低{low}。{rain?落雨機會{rain}%。}',
    zh: '现在{now}，{cond}。今天最高{high}，最低{low}。{rain?下雨概率{rain}%。}',
    vi: 'Bây giờ trời {now}, {cond}. Hôm nay cao nhất {high}, thấp nhất {low}.{rain? Khả năng mưa {rain}%.}',
    params: ['now', 'feels', 'cond', 'high', 'low', 'rain'], note: 'feels: said in English only, when it differs from the temperature by 5 or more',
  },
  'weather.tomorrow': {
    en: "Tomorrow: {cond}, with a high of {high} and a low of {low}.{rain? There's a {rain}% chance of rain.}",
    yue: '聽日{cond}，最高{high}，最低{low}。{rain?落雨機會{rain}%。}',
    zh: '明天{cond}，最高{high}，最低{low}。{rain?下雨概率{rain}%。}',
    vi: 'Ngày mai {cond}, cao nhất {high}, thấp nhất {low}.{rain? Khả năng mưa {rain}%.}',
    params: ['cond', 'high', 'low', 'rain'],
  },

  // "Will it rain?": by the chance, 60% and up, 30% and up, under 10% (no number), else unlikely.
  'weather.raining_now': { en: "Yes, it's raining now.", yue: '係，而家落緊雨。', zh: '是的，现在正在下雨。', vi: 'Có, trời đang mưa.' },
  'weather.snowing_now': { en: "Yes, it's snowing now.", yue: '係，而家落緊雪。', zh: '是的，现在正在下雪。', vi: 'Có, trời đang có tuyết.' },
  'weather.rain.likely': { en: 'Yes, rain is likely {when}: a {n}% chance.', yue: '會，{when}好大機會落雨，機會{n}%。', zh: '会，{when}很可能下雨，概率{n}%。', vi: 'Có, {when} nhiều khả năng mưa, {n}%.', params: ['when', 'n'] },
  'weather.rain.maybe': { en: "Maybe: there's a {n}% chance of rain {when}.", yue: '可能會，{when}落雨機會{n}%。', zh: '可能会，{when}下雨的概率是{n}%。', vi: 'Có thể, {when} khả năng mưa {n}%.', params: ['when', 'n'] },
  'weather.rain.none': { en: "Rain isn't expected {when}.", yue: '{when}應該唔會落雨。', zh: '{when}应该不会下雨。', vi: '{when:cap} chắc không mưa.', params: ['when'] },
  'weather.rain.unlikely': { en: "Rain isn't likely {when}: a {n}% chance.", yue: '{when}唔多會落雨，機會{n}%。', zh: '{when}不太会下雨，概率{n}%。', vi: '{when:cap} ít khả năng mưa, {n}%.', params: ['when', 'n'] },
  'weather.snow.likely': { en: 'Yes, snow is likely {when}: a {n}% chance.', yue: '會，{when}好大機會落雪，機會{n}%。', zh: '会，{when}很可能下雪，概率{n}%。', vi: 'Có, {when} nhiều khả năng có tuyết, {n}%.', params: ['when', 'n'] },
  'weather.snow.maybe': { en: "Maybe: there's a {n}% chance of snow {when}.", yue: '可能會，{when}落雪機會{n}%。', zh: '可能会，{when}下雪的概率是{n}%。', vi: 'Có thể, {when} khả năng có tuyết {n}%.', params: ['when', 'n'] },
  'weather.snow.none': { en: "Snow isn't expected {when}.", yue: '{when}應該唔會落雪。', zh: '{when}应该不会下雪。', vi: '{when:cap} chắc không có tuyết.', params: ['when'] },
  'weather.snow.unlikely': { en: "Snow isn't likely {when}: a {n}% chance.", yue: '{when}唔多會落雪，機會{n}%。', zh: '{when}不太会下雪，概率{n}%。', vi: '{when:cap} ít khả năng có tuyết, {n}%.', params: ['when', 'n'] },

  'weather.not_located': {
    en: "HomeHub doesn't know where your home is yet. Set it in Settings → Home.", yue: 'HomeHub未知你屋企喺邊，請喺設定 → Home度揀位置。',
    zh: 'HomeHub还不知道你家在哪里，请在设置 → Home里选择位置。', vi: 'HomeHub chưa biết nhà bạn ở đâu. Hãy đặt vị trí trong Cài đặt → Home.',
  },
  'weather.unreachable': { en: "I can't get the weather right now.", yue: '而家攞唔到天氣資料。', zh: '现在获取不到天气信息。', vi: 'Hiện không lấy được thông tin thời tiết.' },

  // ── What to wear ──────────────────────────────────────────────
  // The answer: what the day is like, the clothes, then layers, an umbrella and boots when needed.
  'wear.answer': { en: '{head} {advice}{more}', yue: '{head}{advice}{more}', zh: '{head}{advice}{more}', vi: '{head} {advice}{more}', params: ['head', 'advice', 'more'] },
  'wear.head.today': {
    en: 'It feels like {feels} now, with a high of {high} today.', yue: '而家體感{feels}，今日最高{high}。', zh: '现在体感{feels}，今天最高{high}。',
    vi: 'Bây giờ cảm giác như {feels}, hôm nay cao nhất {high}.', params: ['feels', 'high'],
  },
  'wear.head.tomorrow': {
    en: 'Tomorrow: a low of {low} and a high of {high}.', yue: '聽日最低{low}，最高{high}。', zh: '明天最低{low}，最高{high}。',
    vi: 'Ngày mai thấp nhất {low}, cao nhất {high}.', params: ['low', 'high'],
  },
  // The clothes for how warm it feels (nlp/questions.ts warmthFor).
  'wear.heavy': { en: 'Wear a heavy winter coat, a hat, gloves and a scarf.', yue: '著厚羽絨，戴帽、手套同頸巾。', zh: '穿厚羽绒服，戴帽子、手套和围巾。', vi: 'Mặc áo khoác dày, đội mũ, đeo găng tay và quàng khăn.' },
  'wear.warm': { en: 'Wear a warm coat, a hat and gloves.', yue: '著厚褸，戴帽同手套。', zh: '穿厚外套，戴帽子和手套。', vi: 'Mặc áo khoác ấm, đội mũ và đeo găng tay.' },
  'wear.jacket': { en: 'Wear a jacket.', yue: '著件外套。', zh: '穿件外套。', vi: 'Mặc áo khoác.' },
  'wear.light': { en: 'A sweater or a light jacket is enough.', yue: '著件冷衫或者薄外套就夠。', zh: '穿件毛衣或薄外套就够了。', vi: 'Áo len hoặc áo khoác mỏng là đủ.' },
  'wear.tshirt': { en: 'A T-shirt is fine.', yue: '著短袖衫就得。', zh: '穿短袖就可以。', vi: 'Mặc áo thun là được.' },
  'wear.hot': { en: 'Wear light, loose clothes and drink plenty of water.', yue: '著輕便啲，記得飲多啲水。', zh: '穿轻薄宽松的衣服，记得多喝水。', vi: 'Mặc đồ nhẹ, thoáng và nhớ uống nhiều nước.' },
  'wear.layers.later': {
    en: ' It warms up to {to} later, so dress in layers.', yue: '之後會升到{to}，最好著多幾層，熱就除。', zh: '之后会升到{to}，最好多穿几层，热了可以脱。',
    vi: ' Sau đó lên tới {to}, nên mặc nhiều lớp.', params: ['to'], note: 'Today, when it climbs enough later on',
  },
  'wear.layers.afternoon': {
    en: ' It warms up to {to} in the afternoon, so dress in layers.', yue: '下晝會升到{to}，最好著多幾層，熱就除。', zh: '下午会升到{to}，最好多穿几层，热了可以脱。',
    vi: ' Buổi chiều lên tới {to}, nên mặc nhiều lớp.', params: ['to'], note: 'Tomorrow, when it climbs enough by the afternoon',
  },
  'wear.umbrella.raining': { en: " Take an umbrella: it's raining now.", yue: '記得帶遮，而家落緊雨。', zh: '记得带伞，现在正在下雨。', vi: ' Nhớ mang ô, trời đang mưa.' },
  'wear.umbrella.chance': { en: " Take an umbrella: there's a {n}% chance of rain.", yue: '記得帶遮，落雨機會{n}%。', zh: '记得带伞，下雨概率{n}%。', vi: ' Nhớ mang ô, khả năng mưa {n}%.', params: ['n'] },
  'wear.boots': { en: ' Wear boots: snow is expected.', yue: '會落雪，著靴啦。', zh: '会下雪，穿靴子吧。', vi: ' Có tuyết, nên đi ủng.' },
} as const satisfies Record<string, Entry>;
