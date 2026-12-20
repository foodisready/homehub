/** The shopping list, by voice and in Chat (family/shopping.ts). */
import type { Entry } from './entry';

export const shopping = {
  'shopping.added': {
    en: 'Added {items:and} to the shopping list.', yue: '已經將{items:list}加咗落購物清單。',
    zh: '已把{items:list}加到购物清单。', vi: 'Đã thêm {items:and} vào danh sách mua sắm.',
    params: ['items'],
  },
  'shopping.already': {
    en: '{items:cap} {items:are} already on the shopping list.', yue: '{items:list}已經喺購物清單度。',
    zh: '{items:list}已经在购物清单上了。', vi: '{items:cap} đã có trong danh sách mua sắm.',
    params: ['items'],
  },
  'shopping.added_already': {
    en: 'Added {added:and} to the shopping list. {already:cap} {already:are} on it already.',
    yue: '已經將{added:list}加咗落購物清單。{already:list}本身已經有。',
    zh: '已把{added:list}加到购物清单。{already:list}本来就有。',
    vi: 'Đã thêm {added:and} vào danh sách mua sắm. {already:cap} đã có sẵn.',
    params: ['added', 'already'],
  },
  'shopping.list': {
    en: 'On the shopping list: {items:and}.', yue: '購物清單有：{items:list}。',
    zh: '购物清单上有：{items:list}。', vi: 'Danh sách mua sắm có: {items:and}.',
    params: ['items'],
  },
  'shopping.list_more': {
    en: 'On the shopping list: {items:list}, and {more} more.', yue: '購物清單有：{items:list}，仲有{more}樣。',
    zh: '购物清单上有：{items:list}，还有{more}样。', vi: 'Danh sách mua sắm có: {items:list}, và {more} món nữa.',
    params: ['items', 'more'], note: 'A long list, read out: the first 12, then how many more',
  },
  'shopping.list_title': {
    en: 'On the shopping list ({n}):', yue: '購物清單有{n}樣：', zh: '购物清单上有{n}样：', vi: 'Danh sách mua sắm có {n} món:',
    params: ['n'], note: 'Above the list shown in Chat as bullets, every item',
  },
  'shopping.empty': {
    en: 'The shopping list is empty.', yue: '購物清單冇嘢。', zh: '购物清单是空的。', vi: 'Danh sách mua sắm đang trống.',
  },
  'shopping.removed': {
    en: 'Took {items:and} off the shopping list.', yue: '已經將{items:list}由購物清單剔走。',
    zh: '已把{items:list}从购物清单删除。', vi: 'Đã xóa {items:and} khỏi danh sách mua sắm.',
    params: ['items'],
  },
  'shopping.not_on': {
    en: '{items:cap} {items:are} not on the shopping list.', yue: '購物清單冇{items:list}。',
    zh: '购物清单上没有{items:list}。', vi: 'Danh sách mua sắm không có {items:and}.',
    params: ['items'],
  },
  // Tonight's dinner (family/dinner.ts): "what's for dinner?", 今晚食咩好？
  'shopping.dinner': {
    en: 'For dinner, how about {dish}? It uses the {items:and}.', yue: '今晚不如煮{dish}？用到{items:list}。',
    zh: '今晚不如做{dish}？用得上{items:list}。', vi: 'Tối nay nấu {dish} nhé? Dùng {items:and}.',
    params: ['dish', 'items'],
  },
  'shopping.dinner_favourite': {
    en: 'For dinner, how about {dish}, a family favourite? It uses the {items:and}.', yue: '今晚不如煮{dish}？屋企人鍾意食。用到{items:list}。',
    zh: '今晚不如做{dish}？家里人爱吃。用得上{items:list}。', vi: 'Tối nay nấu {dish} nhé, món cả nhà thích? Dùng {items:and}.',
    params: ['dish', 'items'],
  },
  'shopping.dinner_needs': {
    en: 'You’d need {items:and}.', yue: '要買埋{items:list}。', zh: '还要买{items:list}。', vi: 'Cần mua thêm {items:and}.',
    params: ['items'],
  },
  'shopping.dinner_or': { en: 'Or {dish}.', yue: '或者{dish}。', zh: '或者{dish}。', vi: 'Hoặc {dish}.', params: ['dish'] },
  'shopping.dinner_none': {
    en: 'I don’t have a dinner idea from what you’ve bought lately.', yue: '我暫時諗唔到用屋企有嘅嘢煮咩。',
    zh: '我暂时想不出用家里有的东西做什么。', vi: 'Tôi chưa nghĩ ra món gì từ những thứ mua gần đây.',
  },
  // "Already got it?" (family/restock.ts boughtRecently): after adding something bought very recently.
  'shopping.bought_recently': {
    en: 'You bought {item} {when} at {store}.', yue: '{item}{when}喺{store}買咗喇。', zh: '{item}{when}在{store}买过了。', vi: '{item:cap} đã mua {when} ở {store}.',
    params: ['item', 'when', 'store'], note: 'when: shopping.when.*',
  },
  'shopping.bought_recently_nostore': {
    en: 'You bought {item} {when}.', yue: '{item}{when}買咗喇。', zh: '{item}{when}买过了。', vi: '{item:cap} đã mua {when}.',
    params: ['item', 'when'],
  },
  // Use soon (family/use-soon.ts): "what should we use up?", and the afternoon reminder when it's on.
  'shopping.use_soon': {
    en: 'Use soon: {items:and}.', yue: '要快啲食：{items:list}。', zh: '要尽快吃：{items:list}。', vi: 'Nên dùng sớm: {items:and}.',
    params: ['items'], note: 'items: shopping.use.*',
  },
  'shopping.use_none': {
    en: 'Nothing needs using up soon.', yue: '暫時冇嘢要快啲食。', zh: '暂时没有需要尽快吃的。', vi: 'Chưa có gì cần dùng sớm.',
  },
  'shopping.use.today': { en: '{item} today', yue: '{item}今日', zh: '{item}今天', vi: '{item} hôm nay', params: ['item'] },
  'shopping.use.tomorrow': { en: '{item} by tomorrow', yue: '{item}聽日之前', zh: '{item}明天之前', vi: '{item} trước ngày mai', params: ['item'] },
  'shopping.use.days': { en: '{item} within {days} days', yue: '{item}{days}日之內', zh: '{item}{days}天之内', vi: '{item} trong {days} ngày', params: ['item', 'days'] },
  'shopping.use.late': {
    en: '{item}, which may be past its best', yue: '{item}（可能已經唔新鮮）', zh: '{item}（可能已经不新鲜）', vi: '{item} (có thể đã không còn tươi)',
    params: ['item'],
  },
  // The freezer (family/freezer.ts): "what's in the freezer?", "I put the pork belly in the freezer", "I took the chicken out".
  'shopping.freezer': {
    en: 'In the freezer: {items:and}.', yue: '冰格有：{items:list}。', zh: '冷冻室里有：{items:list}。', vi: 'Trong tủ đông có: {items:and}.',
    params: ['items'], note: 'items: a name, or shopping.freezer.count',
  },
  'shopping.freezer.count': { en: '{item} ({n})', yue: '{item}（{n}份）', zh: '{item}（{n}份）', vi: '{item} ({n} phần)', params: ['item', 'n'] },
  'shopping.freezer_none': {
    en: 'Nothing is marked as in the freezer.', yue: '冰格暫時冇記低任何嘢。', zh: '冷冻室里暂时没有记录。', vi: 'Chưa ghi món nào trong tủ đông.',
  },
  'shopping.froze': {
    en: 'Noted: {items:and} {items:are} in the freezer.', yue: '記低咗：{items:list}喺冰格。', zh: '记下了：{items:list}在冷冻室里。',
    vi: 'Đã ghi: {items:and} đang ở trong tủ đông.', params: ['items'],
  },
  'shopping.froze_unknown': {
    en: 'I don’t see {item} bought in the last month.', yue: '最近一個月冇見買過{item}。', zh: '最近一个月没看到买过{item}。',
    vi: 'Không thấy mua {item} trong tháng qua.', params: ['item'],
  },
  'shopping.thawed': {
    en: '{items:cap} {items:are} out of the freezer: use {items:them} within {days} days.', yue: '{items:list}已經攞出冰格，{days}日之內食咗佢。',
    zh: '{items:list}已经从冷冻室拿出来了，{days}天之内吃掉。', vi: '{items:cap} đã lấy ra khỏi tủ đông: dùng trong {days} ngày.',
    params: ['items', 'days'],
  },
  'shopping.thawed_unknown': {
    en: '{item:cap} isn’t marked as in the freezer.', yue: '{item}冇記低喺冰格。', zh: '{item}没有记录在冷冻室里。',
    vi: '{item:cap} không được ghi là trong tủ đông.', params: ['item'],
  },
  'shopping.dinner_thaw': {
    en: 'Take the {items:and} out of the freezer first.', yue: '記得先將{items:list}攞出冰格解凍。', zh: '记得先把{items:list}从冷冻室拿出来解冻。',
    vi: 'Nhớ lấy {items:and} ra khỏi tủ đông để rã đông trước.', params: ['items'],
  },
  // Running low (family/restock.ts): after the list is read, and "add the usual".
  'shopping.running_low': {
    en: 'Running low, maybe: {items:and}.', yue: '可能就快用晒：{items:list}。', zh: '可能快用完了：{items:list}。', vi: 'Có thể sắp hết: {items:and}.',
    params: ['items'],
  },
  'shopping.nothing_low': {
    en: 'Nothing looks like it’s running low yet.', yue: '暫時冇嘢似就快用晒。', zh: '暂时没有快用完的东西。', vi: 'Chưa có gì có vẻ sắp hết.',
  },
  // Price memory (family/prices.ts): "how much was milk last time?", 上次牛奶幾錢？
  'shopping.price_last': {
    en: '{item:cap} was {price} at {store}, {when}.', yue: '{item}上次{when}喺{store}買，{price}。',
    zh: '{item}上次{when}在{store}买的，{price}。', vi: '{item:cap} lần trước mua ở {store} {when}, giá {price}.',
    params: ['item', 'price', 'store', 'when'], note: 'when: shopping.when.*',
  },
  'shopping.price_last_nostore': {
    en: '{item:cap} was {price}, {when}.', yue: '{item}上次{when}買，{price}。',
    zh: '{item}上次{when}买的，{price}。', vi: '{item:cap} lần trước mua {when}, giá {price}.',
    params: ['item', 'price', 'when'],
  },
  'shopping.price_usual': {
    en: 'It’s usually {low} to {high}.', yue: '平時{low}至{high}。', zh: '一般{low}到{high}。', vi: 'Thường từ {low} đến {high}.',
    params: ['low', 'high'],
  },
  'shopping.price_usual_one': {
    en: 'It’s usually {price}.', yue: '平時都係{price}。', zh: '一般都是{price}。', vi: 'Thường là {price}.',
    params: ['price'],
  },
  'shopping.price_cheapest': {
    en: '{item:cap} has been cheapest at {store}, usually {price}.', yue: '{item}喺{store}最平，平時{price}。',
    zh: '{item}在{store}最便宜，一般{price}。', vi: '{item:cap} rẻ nhất ở {store}, thường {price}.',
    params: ['item', 'store', 'price'],
  },
  'shopping.price_other': {
    en: 'At {store}, usually {price}.', yue: '{store}平時{price}。', zh: '{store}一般{price}。', vi: 'Ở {store} thường {price}.',
    params: ['store', 'price'], note: 'After shopping.price_cheapest: the next cheapest shop',
  },
  'shopping.price_one_store': {
    en: '{item:cap} has only been bought at {store}, usually {price}.', yue: '{item}淨係喺{store}買過，平時{price}。',
    zh: '{item}只在{store}买过，一般{price}。', vi: '{item:cap} chỉ mới mua ở {store}, thường {price}.',
    params: ['item', 'store', 'price'],
  },
  'shopping.price_none': {
    en: 'I don’t have a price for {item} yet. It’ll be there after a receipt that has it.',
    yue: '我仲未有{item}嘅價錢。讀咗有佢嘅收據之後就會有。',
    zh: '我还没有{item}的价格。读过有它的收据之后就会有。',
    vi: 'Tôi chưa có giá {item}. Sau khi đọc hóa đơn có món này thì sẽ có.',
    params: ['item'],
  },
  'shopping.price_none_many': {
    en: 'I don’t have a price for {items:and} yet. They’ll be there after a receipt that has them.',
    yue: '我仲未有{items:list}嘅價錢。讀咗有佢哋嘅收據之後就會有。',
    zh: '我还没有{items:list}的价格。读过有它们的收据之后就会有。',
    vi: 'Tôi chưa có giá {items:and}. Sau khi đọc hóa đơn có các món này thì sẽ có.',
    params: ['items'], note: 'Several things asked about at once, none with a price yet.',
  },
  'shopping.money': {
    en: '${amount}', yue: '{amount}蚊', zh: '{amount}美元', vi: '{amount} đô',
    params: ['amount'], note: 'A price in US dollars, such as 3.49',
  },
  'shopping.per_pound': {
    en: '{price} a pound', yue: '每磅{price}', zh: '每磅{price}', vi: '{price} một pound',
    params: ['price'], note: 'Something sold by weight',
  },
  'shopping.when.today': { en: 'today', yue: '今日', zh: '今天', vi: 'hôm nay' },
  'shopping.when.yesterday': { en: 'yesterday', yue: '尋日', zh: '昨天', vi: 'hôm qua' },
  'shopping.when.weekday': {
    en: 'on {weekday}', yue: '{weekday}', zh: '{weekday}', vi: 'vào {weekday}',
    params: ['weekday'], note: 'In the last week: setup.day.*',
  },
  'shopping.taught': {
    en: 'Got it: when you say “{said}”, I’ll know you mean {item}.',
    yue: '知道喇：{said}即係{item}，之後我會記得。',
    zh: '好的：{said}就是{item}，以后我会记住。',
    vi: 'Đã nhớ: {said} là {item}. Từ giờ tôi sẽ hiểu tên này.',
    params: ['said', 'item'],
  },
  'shopping.taught_already': {
    en: 'I already know “{said}” means {item}.',
    yue: '我已經知{said}即係{item}。',
    zh: '我已经知道{said}就是{item}。',
    vi: 'Tôi đã biết {said} là {item}.',
    params: ['said', 'item'],
  },
  'shopping.taught_both': {
    en: '“{said}” and {item} are both things you’ve bought. To make them one, open one on the Shopping page and choose Same as another item.',
    yue: '{said}同{item}都係你買過嘅嘢。想當佢哋係同一樣，喺購物頁打開其中一樣，揀「Same as another item」。',
    zh: '{said}和{item}都是你买过的东西。想把它们当成同一样，在购物页打开其中一样，选“Same as another item”。',
    vi: '{said} và {item} đều là món bạn đã mua. Muốn gộp lại, hãy mở một món trên trang Mua sắm và chọn Same as another item.',
    params: ['said', 'item'],
  },
  // A price answer about several things, shown as a table in Chat (family/prices.ts priceTable); said as sentences.
  'shopping.table.item': { en: 'Item', yue: '貨品', zh: '商品', vi: 'Món' },
  'shopping.table.price': { en: 'Price', yue: '價錢', zh: '价格', vi: 'Giá' },
  'shopping.table.store': { en: 'Where', yue: '喺邊度買', zh: '在哪买', vi: 'Mua ở' },
  'shopping.table.when': { en: 'When', yue: '幾時', zh: '什么时候', vi: 'Khi nào' },
  'shopping.table.usual': { en: 'Usually', yue: '平時', zh: '一般', vi: 'Thường' },
  'shopping.table.range': { en: '{low} to {high}', yue: '{low}至{high}', zh: '{low}到{high}', vi: '{low} đến {high}', params: ['low', 'high'] },
  'shopping.table.date': {
    en: '{monthName} {day}', yue: '{month}月{day}號', zh: '{month}月{day}日', vi: '{day}/{month}',
    params: ['monthName', 'month', 'day'], note: 'A day in a table cell: no "on"',
  },
  'shopping.when.date': {
    en: 'on {monthName} {day}', yue: '{month}月{day}號', zh: '{month}月{day}日', vi: 'ngày {day} tháng {month}',
    params: ['monthName', 'month', 'day'],
  },
} as const satisfies Record<string, Entry>;
