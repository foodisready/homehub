import type { Words } from '../shared/ui-lang';

/** Can still return (features/shopping/returns-card.component.ts, returns-logic.ts), in HomeHub Shopping. */
export const RETURN_WORDS: Words = {
  'Returns': { yue: '退貨', zh: '退货', vi: 'Trả hàng', es: 'Devoluciones' },
  'How long does {store} give for returns?': { yue: '{store}俾幾耐時間退貨？', zh: '{store}给多长时间退货？', vi: '{store} cho trả hàng trong bao lâu?', es: '¿Cuánto tiempo da {store} para devoluciones?' },
  'Asked once for each shop, so HomeHub Shopping can say what can still go back. It’s on the receipt or the shop’s website.': {
    yue: '每間鋪只問一次，等HomeHub Shopping話你知仲有咩可以退。收據或者間鋪嘅網站上面有寫。',
    zh: '每家店只问一次，这样HomeHub Shopping就能告诉你还有什么可以退。收据或店铺网站上有写。',
    vi: 'Mỗi cửa hàng chỉ hỏi một lần, để HomeHub Shopping cho biết món nào còn trả được. Có ghi trên hóa đơn hoặc trang web của cửa hàng.',
    es: 'Se pregunta una vez por tienda, para que HomeHub Shopping diga qué se puede devolver todavía. Viene en el recibo o en la web de la tienda.',
  },
  '{n} days': { yue: '{n}日', zh: '{n}天', vi: '{n} ngày', es: '{n} días' },
  'Don’t track': { yue: '唔使記', zh: '不用记', vi: 'Không theo dõi', es: 'No llevar la cuenta' },
  'Can still return': { yue: '仲可以退', zh: '还可以退', vi: 'Vẫn còn trả được', es: 'Todavía se puede devolver' },
  'Returned': { yue: '退咗', zh: '已退', vi: 'Đã trả', es: 'Devuelto' },
  'Keeping it': { yue: '留住佢', zh: '留着', vi: 'Giữ lại', es: 'Me lo quedo' },
  'Add to calendar': { yue: '加入日曆', zh: '加到日历', vi: 'Thêm vào lịch', es: 'Agregar al calendario' },
  '{name} returned: {price} off the trip.': { yue: '{name}退咗：嗰次買嘢減{price}。', zh: '{name}已退：这次购物减去{price}。', vi: 'Đã trả {name}: trừ {price} khỏi lần mua.', es: '{name} devuelto: {price} menos en la compra.' },
  'Keeping {name}.': { yue: '留住{name}。', zh: '留着{name}。', vi: 'Giữ lại {name}.', es: 'Te quedas con {name}.' },
  'Return times for each shop': { yue: '每間鋪嘅退貨期', zh: '每家店的退货期', vi: 'Thời hạn trả hàng của từng cửa hàng', es: 'Plazos de devolución de cada tienda' },
  'today is the last day': { yue: '今日係最後一日', zh: '今天是最后一天', vi: 'hôm nay là ngày cuối', es: 'hoy es el último día' },
  'until tomorrow': { yue: '去到聽日', zh: '到明天', vi: 'đến ngày mai', es: 'hasta mañana' },
  'until {day}': { yue: '去到{day}', zh: '到{day}', vi: 'đến {day}', es: 'hasta el {day}' },
  'tomorrow': { yue: '聽日', zh: '明天', vi: 'ngày mai', es: 'mañana' },
  'Return by {when}: {name}, {store} {price}': { yue: '{when}之前要退：{name}，{store} {price}', zh: '{when}之前要退：{name}，{store} {price}', vi: 'Trả trước hết {when}: {name}, {store} {price}', es: 'Devolver a más tardar {when}: {name}, {store} {price}' },
  'and 1 more': { yue: '仲有1樣', zh: '还有1样', vi: 'và 1 món nữa', es: 'y 1 más' },
  'and {n} more': { yue: '仲有{n}樣', zh: '还有{n}样', vi: 'và {n} món nữa', es: 'y {n} más' },
  'Last day to return {name} ({store})': { yue: '退{name}嘅最後一日（{store}）', zh: '退{name}的最后一天（{store}）', vi: 'Ngày cuối trả {name} ({store})', es: 'Último día para devolver {name} ({store})' },
};
