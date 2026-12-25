/**
 * What was bought, from the trips the household saved (family/purchases.ts): "did I get garlic in November?",
 * "how much did we spend at H Mart this month?", "what did we buy at Costco last time?", 雞蛋貴咗未？
 */
import type { Entry } from './entry';

export const purchases = {
  // ── When ──────────────────────────────────────────────────────
  'purchases.period.ever': { en: 'so far', yue: '到而家', zh: '到现在', vi: 'tới giờ' },
  'purchases.period.today': { en: 'today', yue: '今日', zh: '今天', vi: 'hôm nay' },
  'purchases.period.yesterday': { en: 'yesterday', yue: '尋日', zh: '昨天', vi: 'hôm qua' },
  'purchases.period.this_week': { en: 'this week', yue: '今個星期', zh: '这周', vi: 'tuần này' },
  'purchases.period.last_week': { en: 'last week', yue: '上個星期', zh: '上周', vi: 'tuần trước' },
  'purchases.period.this_month': { en: 'this month', yue: '今個月', zh: '这个月', vi: 'tháng này' },
  'purchases.period.last_month': { en: 'last month', yue: '上個月', zh: '上个月', vi: 'tháng trước' },
  'purchases.period.this_year': { en: 'this year', yue: '今年', zh: '今年', vi: 'năm nay' },
  'purchases.period.last_year': { en: 'last year', yue: '舊年', zh: '去年', vi: 'năm ngoái' },
  'purchases.period.month': {
    en: 'in {monthName}', yue: '{month}月', zh: '{month}月', vi: 'tháng {month}',
    params: ['monthName', 'month'], note: 'A month in the last year',
  },
  'purchases.period.month_year': {
    en: 'in {monthName} {year}', yue: '{year}年{month}月', zh: '{year}年{month}月', vi: 'tháng {month} năm {year}',
    params: ['monthName', 'month', 'year'],
  },
  'purchases.period.days': {
    en: 'in the last {n} days', yue: '過去{n}日', zh: '过去{n}天', vi: 'trong {n} ngày qua',
    params: ['n'],
  },
  'purchases.period.range': {
    en: 'from {from} to {to}', yue: '{from}至{to}', zh: '{from}到{to}', vi: 'từ {from} đến {to}',
    params: ['from', 'to'], note: 'from and to: purchases.date',
  },
  'purchases.date': {
    en: '{monthName} {day}', yue: '{month}月{day}號', zh: '{month}月{day}日', vi: 'ngày {day}/{month}',
    params: ['monthName', 'month', 'day'],
  },
  'purchases.times.once': { en: 'once', yue: '一次', zh: '一次', vi: 'một lần' },
  'purchases.times.twice': { en: 'twice', yue: '兩次', zh: '两次', vi: 'hai lần' },
  'purchases.times.many': { en: '{n} times', yue: '{n}次', zh: '{n}次', vi: '{n} lần', params: ['n'] },
  'purchases.trips.one': { en: 'one trip', yue: '一次', zh: '一次', vi: 'một lần' },
  'purchases.trips.many': { en: '{n} trips', yue: '{n}次', zh: '{n}次', vi: '{n} lần', params: ['n'] },
  'purchases.range': {
    en: '{low} to {high}', yue: '{low}至{high}', zh: '{low}到{high}', vi: 'từ {low} đến {high}',
    params: ['low', 'high'],
  },

  // ── One time something was bought ─────────────────────────────
  'purchases.line': {
    en: '{when} at {store} ({price})', yue: '{when}喺{store}（{price}）', zh: '{when}在{store}（{price}）', vi: '{when} ở {store} ({price})',
    params: ['when', 'store', 'price'], note: 'when: shopping.when.*',
  },
  'purchases.line_nostore': {
    en: '{when} ({price})', yue: '{when}（{price}）', zh: '{when}（{price}）', vi: '{when} ({price})',
    params: ['when', 'price'],
  },
  'purchases.line_noprice': {
    en: '{when} at {store}', yue: '{when}喺{store}', zh: '{when}在{store}', vi: '{when} ở {store}',
    params: ['when', 'store'],
  },

  // ── Did we buy it, and when ───────────────────────────────────
  'purchases.bought': {
    en: 'Yes, you bought {item} {lines:and}.', yue: '有，{lines:list}買過{item}。',
    zh: '有，{lines:list}买过{item}。', vi: 'Có, đã mua {item} {lines:and}.',
    params: ['item', 'lines'], note: 'lines: purchases.line*',
  },
  'purchases.bought_many': {
    en: 'Yes, you bought {item} {times} {period}, the last time {last}.', yue: '有，{period}買過{item}{times}，最近一次係{last}。',
    zh: '有，{period}买过{item}{times}，最近一次是{last}。', vi: 'Có, {period} đã mua {item} {times}, lần gần nhất {last}.',
    params: ['item', 'times', 'period', 'last'],
  },
  'purchases.bought_together': {
    en: 'Yes, you bought {items:and} {when} at {store}.', yue: '有，{when}喺{store}買咗{items:list}。',
    zh: '有，{when}在{store}买了{items:list}。', vi: 'Có, {when} đã mua {items:and} ở {store}.',
    params: ['items', 'when', 'store'], note: 'Several things on one trip; items: purchases.item_price',
  },
  'purchases.bought_together_nostore': {
    en: 'Yes, you bought {items:and} {when}.', yue: '有，{when}買咗{items:list}。', zh: '有，{when}买了{items:list}。', vi: 'Có, {when} đã mua {items:and}.',
    params: ['items', 'when'],
  },
  'purchases.also_bought': {
    en: 'And {items:and} {when} at {store}.', yue: '仲有{when}喺{store}買咗{items:list}。', zh: '还有{when}在{store}买了{items:list}。', vi: 'Và {items:and} {when} ở {store}.',
    params: ['items', 'when', 'store'], note: 'After purchases.bought_together: another trip',
  },
  'purchases.also_bought_nostore': {
    en: 'And {items:and} {when}.', yue: '仲有{when}買咗{items:list}。', zh: '还有{when}买了{items:list}。', vi: 'Và {items:and} {when}.',
    params: ['items', 'when'],
  },
  'purchases.not_these': {
    en: 'I don’t see {items} {period}.', yue: '{period}冇見到{items:list}。', zh: '{period}没看到{items:list}。', vi: '{period:cap} không thấy {items:and}.',
    params: ['items', 'period'], note: 'After purchases.bought_together: the things not bought then',
  },
  'purchases.not_bought': {
    en: 'No, {item} isn’t on any of the {trips} shopping trips saved {period}.', yue: '冇，{period}記低咗{trips}次買嘢，都冇{item}。',
    zh: '没有，{period}记录的{trips}次购物里都没有{item}。', vi: 'Không, {period} có {trips} lần đi chợ được lưu, không lần nào có {item}.',
    params: ['item', 'trips', 'period'],
  },
  'purchases.not_bought_one': {
    en: 'No, {item} isn’t on the one shopping trip saved {period}.', yue: '冇，{period}淨係記低咗一次買嘢，冇{item}。',
    zh: '没有，{period}只记录了一次购物，里面没有{item}。', vi: 'Không, {period} chỉ có một lần đi chợ được lưu, không có {item}.',
    params: ['item', 'period'],
  },
  'purchases.untold_one': {
    en: 'One more had only a total, so I can’t tell for it.', yue: '另外一次淨係記咗總數，嗰次就唔知。',
    zh: '另外一次只记了总额，那次就不知道。', vi: 'Còn một lần chỉ ghi tổng tiền nên không biết.',
  },
  'purchases.untold': {
    en: '{n} more had only a total, so I can’t tell for those.', yue: '另外{n}次淨係記咗總數，嗰啲就唔知。',
    zh: '另外{n}次只记了总额，那些就不知道。', vi: 'Còn {n} lần chỉ ghi tổng tiền nên không biết.',
    params: ['n'],
  },
  'purchases.no_trips': {
    en: 'There are no shopping trips saved {period}, so I can’t tell.', yue: '{period}冇記低買嘢，所以唔知。',
    zh: '{period}没有购物记录，所以不知道。', vi: '{period:cap} không có lần đi chợ nào được lưu nên tôi không biết.',
    params: ['period'],
  },
  'purchases.last': {
    en: 'You last bought {item} {line}.', yue: '{item}上次係{line}買。', zh: '{item}上次是{line}买的。', vi: '{item:cap} mua lần cuối {line}.',
    params: ['item', 'line'],
  },
  'purchases.days_ago': {
    en: 'That’s {n} days ago.', yue: '即係{n}日前。', zh: '也就是{n}天前。', vi: 'Tức là {n} ngày trước.',
    params: ['n'],
  },
  'purchases.never': {
    en: 'I don’t see {item} on any shopping trip saved yet.', yue: '記低咗嘅買嘢紀錄入面，我搵唔到{item}。',
    zh: '在记录的购物里，我找不到{item}。', vi: 'Tôi chưa thấy {item} trong lần đi chợ nào được lưu.',
    params: ['item'],
  },
  'purchases.often': {
    en: 'You buy {item} about every {n} days: {times} since {since}.', yue: '{item}大約每{n}日買一次，{since}到而家買咗{times}。',
    zh: '{item}大约每{n}天买一次，{since}以来买了{times}。', vi: '{item:cap} thường mua khoảng {n} ngày một lần, {times} từ {since}.',
    params: ['item', 'n', 'times', 'since'], note: 'since: purchases.date',
  },
  'purchases.often_few': {
    en: 'You’ve only bought {item} {lines:and}: too few times to say how often.', yue: '{item}淨係{lines:list}買過，次數太少，未知幾耐買一次。',
    zh: '{item}只在{lines:list}买过，次数太少，还说不准多久买一次。', vi: '{item:cap} mới mua {lines:and}, ít quá nên chưa biết bao lâu mua một lần.',
    params: ['item', 'lines'],
  },
  'purchases.amount_weight': {
    en: '{amount} pounds of {item} {period}, bought {times}.', yue: '{period}買咗{amount}磅{item}，分{times}買。',
    zh: '{period}买了{amount}磅{item}，分{times}买。', vi: '{period:cap} đã mua {amount} pound {item}, trong {times}.',
    params: ['amount', 'item', 'period', 'times'],
  },

  // ── What it cost ──────────────────────────────────────────────
  'purchases.spent_item': {
    en: '{price} on {item} {period}, bought {times}.', yue: '{period}買{item}使咗{price}，買咗{times}。',
    zh: '{period}买{item}花了{price}，买了{times}。', vi: '{period:cap} đã chi {price} cho {item}, mua {times}.',
    params: ['price', 'item', 'period', 'times'],
  },
  'purchases.spent': {
    en: '{price} on shopping {period}, over {trips}.', yue: '{period}買嘢使咗{price}，去咗{trips}。',
    zh: '{period}购物花了{price}，共{trips}。', vi: '{period:cap} đi chợ hết {price}, {trips}.',
    params: ['price', 'period', 'trips'],
  },
  'purchases.spent_store': {
    en: '{price} at {store} {period}, over {trips}.', yue: '{period}喺{store}使咗{price}，去咗{trips}。',
    zh: '{period}在{store}花了{price}，去了{trips}。', vi: '{period:cap} đã chi {price} ở {store}, {trips}.',
    params: ['price', 'store', 'period', 'trips'],
  },
  'purchases.spent_category': {
    en: '{price} on {category} {period}, from the receipts.', yue: '{period}買{category}使咗{price}（照收據計）。',
    zh: '{period}买{category}花了{price}（按收据算）。', vi: '{period:cap} đã chi {price} cho {category}, theo hóa đơn.',
    params: ['price', 'category', 'period'], note: 'category: purchases.category.*',
  },
  // Eating out: restaurants' bills, kept apart from groceries (2026-12-14). times: purchases.times.*
  'purchases.dining': {
    en: '{price} eating out {period}, {times}.', yue: '{period}出街食飯使咗{price}，{times}。',
    zh: '{period}在外面吃饭花了{price}，{times}。', vi: '{period:cap} ăn ngoài hết {price}, {times}.',
    params: ['price', 'period', 'times'],
  },
  'purchases.dining_one_at': {
    en: 'That was at {store}, {when}.', yue: '係{when}喺{store}食嘅。', zh: '是{when}在{store}吃的。', vi: 'Đó là ở {store}, {when}.',
    params: ['store', 'when'], note: 'One meal out: where and when. when: dayWhen',
  },
  'purchases.dining_at': {
    en: 'At {places:and}.', yue: '去咗{places:list}。', zh: '去了{places:list}。', vi: 'Ở {places:and}.',
    params: ['places'], note: 'Several meals out: each restaurant, purchases.dining_place, the most spent first',
  },
  'purchases.dining_place': {
    en: '{store} ({price})', yue: '{store}（{price}）', zh: '{store}（{price}）', vi: '{store} ({price})',
    params: ['store', 'price'],
  },
  'purchases.dining_place_times': {
    en: '{store} ({times}, {price})', yue: '{store}（{times}，{price}）', zh: '{store}（{times}，{price}）', vi: '{store} ({times}, {price})',
    params: ['store', 'times', 'price'], note: 'times: purchases.times.*',
  },
  'purchases.dining_more': {
    en: 'And {n} more.', yue: '仲有{n}間。', zh: '还有{n}家。', vi: 'Và {n} chỗ khác.', params: ['n'],
  },
  // Meals out at two or more restaurants, as a table in Chat (family/purchases.ts); said as sentences.
  'purchases.table.restaurant': { en: 'Restaurant', yue: '餐廳', zh: '餐厅', vi: 'Nhà hàng' },
  'purchases.table.times': { en: 'Times', yue: '次數', zh: '次数', vi: 'Số lần' },
  'purchases.table.spent': { en: 'Spent', yue: '使咗', zh: '花了', vi: 'Đã chi' },
  'purchases.table.last': { en: 'Last time', yue: '上次', zh: '上次', vi: 'Lần cuối' },
  'purchases.dining_tip': {
    en: 'That includes {price} in tips.', yue: '包括{price}貼士。', zh: '其中小费{price}。', vi: 'Trong đó tiền boa {price}.',
    params: ['price'],
  },
  'purchases.dining_none': {
    en: 'No meals out saved {period}. Scan a restaurant’s receipt on the Shopping page to keep it.',
    yue: '{period}冇記低出街食飯。喺購物頁影低餐廳張收據就會記低。',
    zh: '{period}没有在外面吃饭的记录。在购物页拍下餐厅的收据就会记下。',
    vi: '{period:cap} chưa lưu bữa ăn ngoài nào. Chụp hóa đơn nhà hàng ở trang Mua sắm để lưu.',
    params: ['period'],
  },
  'purchases.dining_also': {
    en: 'Eating out was another {price}.', yue: '出街食飯另外使咗{price}。', zh: '在外面吃饭另外花了{price}。', vi: 'Ăn ngoài thêm {price}.',
    params: ['price'], note: 'After purchases.spent, when meals out were saved in the same period',
  },
  'purchases.online_also': {
    en: 'Online orders were another {price}.', yue: '網上買嘢另外使咗{price}。', zh: '网上购物另外花了{price}。', vi: 'Mua hàng trực tuyến thêm {price}.',
    params: ['price'], note: 'After purchases.spent, when online orders that aren’t groceries (Amazon, Temu) were saved in the same period',
  },
  'purchases.spent_none': {
    en: 'No spending saved {period}.', yue: '{period}冇記低使過錢。', zh: '{period}没有消费记录。', vi: '{period:cap} không có khoản chi nào được lưu.',
    params: ['period'],
  },
  'purchases.spent_store_none': {
    en: 'No trips to {store} saved {period}.', yue: '{period}冇記低去過{store}。', zh: '{period}没有去{store}的记录。', vi: '{period:cap} không có lần nào đi {store} được lưu.',
    params: ['store', 'period'],
  },
  'purchases.tax': {
    en: '{price} in tax {period}, from the receipts.', yue: '{period}收據上嘅稅加埋係{price}。', zh: '{period}收据上的税一共{price}。', vi: '{period:cap} tiền thuế trên hóa đơn là {price}.',
    params: ['price', 'period'],
  },

  // ── A trip ────────────────────────────────────────────────────
  'purchases.trip': {
    en: '{line:cap}: {items:and}.', yue: '{line}：{items:list}。', zh: '{line}：{items:list}。', vi: '{line:cap}: {items:and}.',
    params: ['line', 'items'], note: 'line: purchases.line*, with the trip’s total',
  },
  'purchases.trip_more': {
    en: '{line:cap}: {items:list}, and {more} more.', yue: '{line}：{items:list}，仲有{more}樣。',
    zh: '{line}：{items:list}，还有{more}样。', vi: '{line:cap}: {items:list}, và {more} món nữa.',
    params: ['line', 'items', 'more'],
  },
  'purchases.trip_noitems': {
    en: '{line:cap}. Only the total was saved.', yue: '{line}。淨係記咗總數。', zh: '{line}。只记了总额。', vi: '{line:cap}. Chỉ lưu tổng tiền.',
    params: ['line'],
  },
  'purchases.where': {
    en: 'You’ve bought {item} at {stores:and}.', yue: '{item}喺{stores:list}買過。', zh: '{item}在{stores:list}买过。', vi: '{item:cap} đã mua ở {stores:and}.',
    params: ['item', 'stores'], note: 'stores: purchases.store_times',
  },
  'purchases.store_times': {
    en: '{store} ({times})', yue: '{store}（{times}）', zh: '{store}（{times}）', vi: '{store} ({times})',
    params: ['store', 'times'],
  },
  'purchases.last_visit': {
    en: 'The last trip to {store} was {when}, {price}.', yue: '上次去{store}係{when}，使咗{price}。',
    zh: '上次去{store}是{when}，花了{price}。', vi: 'Lần cuối đi {store} là {when}, hết {price}.',
    params: ['store', 'when', 'price'],
  },
  'purchases.never_store': {
    en: 'I don’t see a trip to {store} yet.', yue: '我搵唔到去{store}嘅紀錄。', zh: '我找不到去{store}的记录。', vi: 'Tôi chưa thấy lần nào đi {store}.',
    params: ['store'],
  },

  // ── The most ──────────────────────────────────────────────────
  'purchases.top_items': {
    en: 'Most spent {period}: {items:and}.', yue: '{period}使得最多：{items:list}。', zh: '{period}花得最多的是：{items:list}。', vi: '{period:cap} chi nhiều nhất: {items:and}.',
    params: ['period', 'items'], note: 'items: purchases.item_price',
  },
  'purchases.item_price': {
    en: '{item} ({price})', yue: '{item}（{price}）', zh: '{item}（{price}）', vi: '{item} ({price})',
    params: ['item', 'price'],
  },
  'purchases.dearest': {
    en: 'The most expensive thing {period} was {item}, {line}.', yue: '{period}最貴係{item}，{line}。',
    zh: '{period}最贵的是{item}，{line}。', vi: '{period:cap} món đắt nhất là {item}, {line}.',
    params: ['period', 'item', 'line'],
  },
  'purchases.top_stores': {
    en: 'Most trips {period}: {stores:and}.', yue: '{period}去得最多：{stores:list}。', zh: '{period}去得最多的是：{stores:list}。', vi: '{period:cap} đi nhiều nhất: {stores:and}.',
    params: ['period', 'stores'], note: 'stores: purchases.store_trips',
  },
  'purchases.store_trips': {
    en: '{store} ({trips}, {price})', yue: '{store}（{trips}，{price}）', zh: '{store}（{trips}，{price}）', vi: '{store} ({trips}, {price})',
    params: ['store', 'trips', 'price'],
  },
  'purchases.biggest': {
    en: 'The biggest shop {period} was {line}.', yue: '{period}使得最多嗰次係{line}。', zh: '{period}花得最多的一次是{line}。', vi: '{period:cap} lần đi chợ tốn nhất là {line}.',
    params: ['period', 'line'],
  },

  // ── Prices over time ──────────────────────────────────────────
  'purchases.trend_up': {
    en: 'The price of {item} has gone up: {last} {when}, against a usual {usual}.', yue: '{item}貴咗：{when}{last}，平時{usual}。',
    zh: '{item}涨价了：{when}{last}，一般{usual}。', vi: '{item:cap} đã lên giá: {when} {last}, thường {usual}.',
    params: ['item', 'last', 'when', 'usual'],
  },
  'purchases.trend_down': {
    en: 'The price of {item} has come down: {last} {when}, against a usual {usual}.', yue: '{item}平咗：{when}{last}，平時{usual}。',
    zh: '{item}便宜了：{when}{last}，一般{usual}。', vi: '{item:cap} đã xuống giá: {when} {last}, thường {usual}.',
    params: ['item', 'last', 'when', 'usual'],
  },
  'purchases.trend_same': {
    en: 'The price of {item} is about the same: {last} {when}, and usually {usual}.', yue: '{item}差唔多：{when}{last}，平時{usual}。',
    zh: '{item}差不多：{when}{last}，一般{usual}。', vi: '{item:cap} vẫn vậy: {when} {last}, thường {usual}.',
    params: ['item', 'last', 'when', 'usual'],
  },
  'purchases.trend_few': {
    en: 'Too few prices for {item} to tell yet: {lines:and}.', yue: '{item}嘅價錢仲未夠多，未睇得出：{lines:list}。',
    zh: '{item}的价格还不够多，看不出来：{lines:list}。', vi: 'Chưa đủ giá của {item} để biết: {lines:and}.',
    params: ['item', 'lines'],
  },
  'purchases.good_low': {
    en: 'Yes, {price} is less than you usually pay for {item} ({usual}).', yue: '係，{price}比平時買{item}平（平時{usual}）。',
    zh: '是的，{price}比平时买{item}便宜（一般{usual}）。', vi: 'Có, {price} rẻ hơn giá {item} thường mua ({usual}).',
    params: ['price', 'item', 'usual'],
  },
  'purchases.good_usual': {
    en: '{price} is about what you usually pay for {item} ({usual}).', yue: '{price}同平時買{item}差唔多（平時{usual}）。',
    zh: '{price}和平时买{item}差不多（一般{usual}）。', vi: '{price} là giá {item} thường mua ({usual}).',
    params: ['price', 'item', 'usual'],
  },
  'purchases.good_high': {
    en: '{price} is more than you usually pay for {item} ({usual}).', yue: '{price}比平時買{item}貴（平時{usual}）。',
    zh: '{price}比平时买{item}贵（一般{usual}）。', vi: '{price} đắt hơn giá {item} thường mua ({usual}).',
    params: ['price', 'item', 'usual'],
  },
  'purchases.good_last': {
    en: 'I only have a little to go on: you paid {last} for {item} {when}.', yue: '我得少少價錢參考：{when}買{item}係{last}。',
    zh: '我只有一点价格可参考：{when}买{item}是{last}。', vi: 'Tôi chỉ có ít giá để so: {when} mua {item} giá {last}.',
    params: ['last', 'item', 'when'],
  },
  'purchases.good_cheapest': {
    en: '{store} has been cheapest, usually {price}.', yue: '{store}最平，平時{price}。', zh: '{store}最便宜，一般{price}。', vi: '{store} rẻ nhất, thường {price}.',
    params: ['store', 'price'],
  },

  // ── Kinds of thing, as said ───────────────────────────────────
  'purchases.category.produce': { en: 'fruit and vegetables', yue: '蔬果', zh: '蔬果', vi: 'rau củ quả' },
  'purchases.category.meat': { en: 'meat and fish', yue: '肉同魚', zh: '肉和鱼', vi: 'thịt cá' },
  'purchases.category.dairy': { en: 'dairy', yue: '奶類', zh: '奶制品', vi: 'đồ sữa' },
  'purchases.category.bakery': { en: 'bread and baking', yue: '麵包糕點', zh: '面包糕点', vi: 'bánh mì, bánh ngọt' },
  'purchases.category.pantry': { en: 'pantry food', yue: '乾貨調味', zh: '干货调料', vi: 'đồ khô, gia vị' },
  'purchases.category.frozen': { en: 'frozen food', yue: '急凍食品', zh: '冷冻食品', vi: 'đồ đông lạnh' },
  'purchases.category.snacks': { en: 'snacks', yue: '零食', zh: '零食', vi: 'đồ ăn vặt' },
  'purchases.category.household': { en: 'household things', yue: '家居用品', zh: '家居用品', vi: 'đồ gia dụng' },
  'purchases.category.personal': { en: 'personal care', yue: '個人護理', zh: '个人护理', vi: 'đồ cá nhân' },
  'purchases.category.other': { en: 'other things', yue: '其他嘢', zh: '其他东西', vi: 'đồ khác' },
} as const satisfies Record<string, Entry>;
