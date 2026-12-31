/**
 * HomeHub Shopping's Ask, "how do I…?" (2026-12-27): short answers about using HomeHub Shopping, found by words in
 * any of its five languages (folded as chat-read.ts does, so tone marks and accents don't matter), with a button to
 * the part they're about. HomeHub's own Chat answers from docs/USER_GUIDE.md; this is HomeHub Shopping's alone, and
 * smaller. The first topic whose words are in the question answers it, so the narrower ones come first.
 */
import { t } from '../shared/ui-lang';
import { fold } from './chat-read';

/** What a button under an answer does (tryout-chat.component.ts). */
export type ChatAction = 'add' | 'tab:list' | 'tab:spending' | 'tab:kitchen' | 'tab:recipes' | 'save' | 'open' | 'backups' | 'tags' | 'tour' | 'sample' | 'feedback' | 'share' | 'setup' | 'dining';
/** A button under an answer; `names` for Add: the things to put on the list. */
export interface ChatButton { label: string; do: ChatAction; names?: string[] }
export interface Reply { text: string; actions?: ChatButton[]; chips?: string[] }

interface Topic { id: string; words: RegExp; reply: () => Reply }

const TOPICS: Topic[] = [
  { id: 'free', words: /\bfree\b|\bsubscri|\bdonat|\b(?:cost|pay|price)\b.*\b(?:app|this|homehub)\b|\b(?:app|homehub)\b.*\b(?:cost|pay|price)\b|免費|免费|收費|收费|要錢|要钱|捐款|\bmien phi\b|\btra tien\b|\bgratis\b|\bsuscrip|\bdonar\b|\bdonacion/,
    reply: () => ({ text: t('HomeHub Shopping is free, with nothing to sign up for. It’s open source; a donation helps keep it going, but buys nothing extra.') }) },
  { id: 'feedback', words: /\bfeedback\b|\bbug\b|\bcontact\b|\bemail\b|\bsuggest(?:ion)?\b|\bcomplain|意見|意见|建議|建议|聯絡|联系|投訴|投诉|\bgop y\b|\blien he\b|\bbao loi\b|\bcomentario|\bsugerencia|\bcontacto\b|\bqueja/,
    reply: () => ({ text: t('Tell us what’s wrong, missing or confusing: Email it opens your email app with the address filled in. Your list isn’t sent, only what you write.'), actions: [{ label: t('✉️ Email it'), do: 'feedback' }] }) },
  { id: 'this', words: /\bgithub\b|\bhomehub shopping\b|\bthis (?:page|app|site|website)\b|\bwhat(?:'s| is) this\b|呢個(?:係|網|app|頁)|這是什麼|这是什么|這個網頁|这个网页|homehub 買嘢|homehub 购物|\btrang (?:web )?nay\b|\bung dung nay\b|\bhomehub mua sam\b|\besta (?:pagina|app|aplicacion)\b|\bque es esto\b/,
    reply: () => ({ text: t('This is HomeHub Shopping: HomeHub’s shopping list and Shop mode, free on your phone, with no HomeHub needed. Your list, prices and trips stay on this phone. It’s on GitHub because HomeHub is open source; nothing you keep here goes there.'), actions: [{ label: t('▶ Show me around'), do: 'tour' }] }) },
  { id: 'shops', words: /\b(?:several|multiple|two|2|three|more than one|different|many|other|another|next)\s+(?:shops?|stores?|supermarkets?)\b|\breceipts?\b.*\blater\b|\blater\b.*\breceipts?\b|\bset (?:the |this |my )?cart aside\b|幾間|几家|多間|多家|兩間|两家|另一間|另一家|下一間|下一家|遲啲.*收據|迟点.*收据|之後.*收據|之后.*收据|\b(?:nhieu|hai|vai)\s+(?:cua hang|sieu thi|cho)\b|\bcua hang khac\b|\bhoa don\b.*\bsau\b|\b(?:varias|dos|otra|otras|distintas)\s+tiendas?\b|\brecibos?\b.*\b(?:despues|mas tarde|luego)\b/,
    reply: () => ({ text: t('At each shop, tap Done shopping, then Read this receipt later, and choose the shop: its cart waits, and the next shop starts with an empty cart. At home, each shop is on the list under Waiting for a receipt: tap its Done shopping and take a photo of that receipt, or type its total.'), actions: [{ label: t('Open the list'), do: 'tab:list' }] }) },
  { id: 'dining', words: /\beat(?:ing)? out\b|\brestaurants?\b|\bdining\b|\btake ?out\b|\bmeals? out\b|出街食|出去食|外出食|外出吃|出去吃|外面吃|外面食|下館子|下馆子|餐廳|餐厅|飲茶|饮茶|\ban (?:ngoai|tiem|hang)\b|\bnha hang\b|\bquan an\b|\bcomer fuera\b|\brestaurantes?\b|\bcomidas? fuera\b/,
    reply: () => ({ text: t('To keep track of eating out, tap 🍽 Add a meal out and take a photo of the bill, or type its total. Any time after, on Spending, tap Add a trip and choose 🍽 Dining out. Meals out are added up on their own line under the month’s total, apart from groceries; nothing goes on the list, the prices or the Kitchen tab. Then ask me “How much on eating out this month?”'), actions: [{ label: t('🍽 Add a meal out'), do: 'dining' }] }) },
  { id: 'receipt', words: /\breceipts?\b|收據|收据|單據|单据|小票|\bhoa don\b|\bbien lai\b|\brecibos?\b|\bticket\b/,
    reply: () => ({ text: t('After paying, tap Done shopping, then Read the receipt, and take a photo of it. Your phone reads the shop, the day, what you bought, the tax and the total. Check them, then save. Or just type the total: it tells you if it doesn’t match your cart.') }) },
  { id: 'tag', words: /\bprice ?tags?\b|\btags?\b|\bscan|\bcamera\b|\bshelf\b|📷|價錢牌|价签|價簽|標籤|标签|貨架|货架|影相|拍照|掃描|扫描|\bnhan gia\b|\bchup\b|\bquet\b|\bmay anh\b|\betiquetas?\b|\bescane|\bcamara\b|\bfoto\b/,
    reply: () => ({ text: t('In the store, tap Start shopping, then a thing’s price (📷) to scan its shelf tag: the price goes in for you. Something not on the list? Tap 📷 beside Add, or “Not on the list? Scan its price tag” in Shop mode. Hold the phone close, so the tag fills the photo.'), actions: [{ label: t('🏷 Practice on sample tags'), do: 'tags' }] }) },
  { id: 'budget', words: /\bbudget|預算|预算|\bngan sach\b|\bpresupuesto/,
    reply: () => ({ text: t('In Shop mode, tap ＋ Set a budget under the title and type an amount. It shows what’s left as things go in the cart, and turns orange if the rest of the list may go over.') }) },
  { id: 'home', words: /\bhome ?screen\b|\binstall\b|\bicon\b|\blike an app\b|\bdownload\b|主畫面|主屏幕|主屏|桌面|安裝|安装|下載|下载|\bman hinh chinh\b|\bcai dat\b|\btai ve\b|\bbieu tuong\b|\bpantalla de inicio\b|\binstalar\b|\bdescargar\b|\bicono\b/,
    reply: () => ({ text: t('On an iPhone, in Safari: tap Share ⬆︎, then Add to Home Screen. On Android, in Chrome: tap ⋮, then Add to Home screen. It then opens like an app, works with no signal, and an iPhone keeps what’s in it.') }) },
  { id: 'backups', words: /\bbackups?\b|\bback ?ups?\b|\brestore|\bbring (?:it |them )?back\b|\bby mistake\b|\baccident|備份|备份|還原|恢复|撳錯|按错|\bsao luu\b|\bkhoi phuc\b|\bcopias? de seguridad\b|\brestaurar\b|\brecuperar\b/,
    reply: () => ({ text: t('Once a week, and before Open a saved copy or Start over replaces what’s here, a backup is made on this phone. The last 3 are kept: ⋯ More → Backups brings one back. They go if the browser’s data is cleared, so Save a copy now and then too.'), actions: [{ label: t('Backups'), do: 'backups' }, { label: t('Save a copy'), do: 'save' }] }) },
  { id: 'keep', words: /\bsave\b|\bbackup\b|\bback up\b|\bcopy\b|\blost\b|\blose\b|\bdisappear|\bgone\b|\berase|\bnew phone\b|\banother phone\b|\btransfer\b|\bkeep .*safe\b|\bwhere (?:did|has|is) (?:my|the) list\b|\blist (?:is |has )?gone\b|儲存|保存|備份|备份|唔見|不见|冇咗|没了|消失|新手機|新手机|換手機|换手机|\bluu\b|\bsao luu\b|\bbi mat\b|\bmat het\b|\bdien thoai moi\b|\bchuyen sang\b|\bguard|\bcopia\b|\brespaldo\b|\bperd|\bdesaparec|\b(?:telefono|celular) nuevo\b|\bnuevo (?:telefono|celular)\b/,
    reply: () => ({ text: t('Everything is kept in this browser only. Now and then, ⋯ More → Save a copy saves a file you can keep in Files, Google Drive or an email. On a new phone, or if your list is gone, ⋯ More → Open a saved copy brings it all back. On an iPhone, put it on the Home Screen, so Safari doesn’t erase it after 7 days unopened.'), actions: [{ label: t('Save a copy'), do: 'save' }] }) },
  { id: 'amazon', words: /\bamazon\b|\btemu\b|\bonline orders?\b|網購|网购|\bmua (?:online|tren mang)\b|\bpedidos?\b/,
    reply: () => ({ text: t('On Spending, 📦 Import Amazon orders reads the order history file Amazon lets you download, on your phone. Food and drink count as groceries, the rest as online orders.'), actions: [{ label: t('Open Spending'), do: 'tab:spending' }] }) },
  { id: 'trip', words: /\badd (?:a |another )?trip\b|\btype (?:in )?a (?:trip|receipt)\b|\bforgot to (?:save|add)\b|加一次買嘢|添加一次购物|\bthem lan di cho\b|\bagregar una compra\b/,
    reply: () => ({ text: t('On Spending, Add a trip saves one you didn’t shop with the list: type the shop, the day and the total, or Read the receipt from a photo.'), actions: [{ label: t('Open Spending'), do: 'tab:spending' }] }) },
  { id: 'delete', words: /\bdelete\b|\bremove\b|\bwrong\b|\bedit\b|\bfix\b|\bmistake in\b|刪|删|改|錯|错|\bxoa\b|\bsua\b|\bsai\b|\bborr|\belimin|\bedit|\bcorrij|\bcorreg|\bquit/,
    reply: () => ({ text: t('To take something off the list, tap ✕ on its row. To delete a trip, open it on Spending, tap Delete, then Delete this trip. To fix a trip, delete it and add it again with Add a trip.'), actions: [{ label: t('Open Spending'), do: 'tab:spending' }] }) },
  { id: 'low', words: /\brunning low\b|\brun(?:ning)? out\b|\bremind|\bsuggest|就快用完|快用完|用晒|提醒|\bsap het\b|\bnhac\b|\bse (?:me |nos )?acab|\bquedando\b|\brecord/,
    reply: () => ({ text: t('After a few trips, Running low? under the list suggests what you buy at a steady pace and are about due for. ＋ adds it, Not yet waits a while, Don’t suggest stops it for good.') }) },
  { id: 'kitchen', words: /\bkitchen\b|\bfreezer\b|\bfridge\b|\bthrown out\b|\bwaste|廚房|厨房|雪櫃|冰箱|急凍|冷冻|浪費|浪费|\bbep\b|\btu lanh\b|\btu dong\b|\bcocina\b|\bcongelador\b|\brefri|\bdesperdic/,
    reply: () => ({ text: t('The Kitchen tab lists the fresh food from your trips in the last two weeks. Tap Used, Freezer or Thrown out as it goes. What’s left counts as at home in Recipes, and what’s thrown out is added up on Spending.'), actions: [{ label: t('Open the Kitchen tab'), do: 'tab:kitchen' }] }) },
  { id: 'recipes', words: /\brecipes?\b|\bcook|\bdinner\b|\bdishes\b|\bmeal ideas?\b|食譜|食谱|煮|晚餐|晚飯|晚饭|\bcong thuc\b|\bnau\b|\bmon an\b|\brecetas?\b|\bcocin|\bcena\b/,
    reply: () => ({ text: t('The Recipes tab has 88 dishes. Search by a name or an ingredient, open one to see what you already have, tap Add to the list for the rest, and ▶ Start cooking for the steps with timers.'), actions: [{ label: t('Open Recipes'), do: 'tab:recipes' }] }) },
  { id: 'share', words: /\bshare\b|\bsend\b|\bfamily\b|\bhusband\b|\bwife\b|\bpartner\b|\bkids\b|\bfriends?\b|分享|傳俾|传给|發俾|发给|屋企人|家人|老公|老婆|\bchia se\b|\bgui\b|\bgia dinh\b|\bcompart|\benvi[ao]|\benviar\b|\bfamilia\b|\besposo\b|\besposa\b/,
    reply: () => ({ text: t('Under the list, 📤 Send list sends it as a link, by text, WhatsApp or email: opening it offers to add its things. Each phone keeps its own list; with HomeHub at home, the whole family shares one. To pass HomeHub Shopping on, show a friend its QR code.'), actions: [{ label: t('Show the QR code'), do: 'share' }] }) },
  { id: 'lang', words: /\blanguages?\b|\bcantonese\b|\bmandarin\b|\bchinese\b|\bvietnamese\b|\bspanish\b|\benglish\b|語言|语言|廣東話|广东话|普通話|普通话|中文|英文|\bngon ngu\b|\btieng (?:viet|anh|trung)\b|\bidioma\b|\bespanol\b|\bingles\b/,
    reply: () => ({ text: t('Tap 🌐 at the top to choose English, 廣東話, 普通话, Tiếng Việt or Español. What you type stays as you typed it.') }) },
  { id: 'private', words: /\bprivate\b|\bprivacy\b|\bdata\b|\bsecure\b|\bsafe\b|\bcloud\b|\baccount\b|\bsign (?:up|in)\b|\blog ?in\b|\bsent anywhere\b|私隱|隐私|資料|数据|安全|帳戶|账户|登入|登录|註冊|注册|\brieng tu\b|\bdu lieu\b|\ban toan\b|\btai khoan\b|\bdang nhap\b|\bprivacidad\b|\bdatos\b|\bseguro\b|\bcuenta\b/,
    reply: () => ({ text: t('Nothing you keep here is sent anywhere: no account, no cloud. It stays in this browser on this phone, and I answer from it right here. That’s also why Save a copy matters.') }) },
  { id: 'offline', words: /\boffline\b|\bno (?:signal|internet|wifi|data|connection)\b|\bwi-?fi\b|冇網|冇信號|没网|没有信号|離線|离线|\bkhong co (?:mang|song|wifi)\b|\bsin (?:senal|internet|datos|conexion)\b/,
    reply: () => ({ text: t('It works with no signal: everything is on your phone. Only the first price-tag scan and the first receipt read fetch their readers, once.') }) },
  { id: 'good', words: /\bgood price\b|\blast time\b|\bprice (?:book|memory|history)\b|抵唔抵|好價|划算|好价|上次幾錢|\bgia tot\b|\bgia lan truoc\b|\bbuen precio\b|\bla ultima vez\b/,
    reply: () => ({ text: t('Each price you save is remembered. In Shop mode, a thing shows what it cost last time, and once you’ve bought it three times, whether a price is good, usual or high, and which shop is usually cheapest. You can ask me too, like “Is $3.99 a good price for eggs?”') }) },
  { id: 'till', words: /\bdone shopping\b|\bcheck ?out\b|\btill\b|\bcashier\b|\bovercharg|\bdoesn'?t match\b|\btotal\b|收銀|收银|埋單|买单|結帳|结账|計錯|算错|\bthanh toan\b|\bquay tinh tien\b|\btinh sai\b|\bcaja\b|\bcobr|\bpagar\b/,
    reply: () => ({ text: t('At the till, tap Done shopping and type the receipt’s total, or read the receipt. It’s compared with your cart and says if it’s more or less, so you can ask before you leave. The trip is saved, with its prices for next time.') }) },
  { id: 'shop', words: /\bshop mode\b|\bstart shopping\b|\bin the (?:store|shop)\b|\baisles?\b|\bcart\b|購物模式|购物模式|開始買|开始购物|開始購物|通道|\bche do mua\b|\bbat dau mua\b|\bloi di\b|\bgio hang\b|\bmodo tienda\b|\bempezar a comprar\b|\bpasillos?\b|\bcarrito\b/,
    reply: () => ({ text: t('Tap Start shopping: your list is sorted aisle by aisle. Tap a thing as it goes in your cart, and tap its price to type it or scan the tag. The total shows as you go, and ＋ Set a budget shows what’s left.'), actions: [{ label: t('▶ Show me around'), do: 'tour' }] }) },
  { id: 'sample', words: /\bsample\b|\bexample\b|\bdemo\b|\btry it\b|示範|示范|示例|\bmau\b|\bthu\b|\bejemplo\b|\bprueba\b|\bprobar\b/,
    reply: () => ({ text: t('⋯ More → Try with a sample list puts in a week’s groceries and earlier trips to play with. ⋯ More → Start over clears it.'), actions: [{ label: t('Try with a sample list'), do: 'sample' }] }) },
  { id: 'homehub', words: /\bhomehub\b|\bset ?up\b|\bthe box\b|\bat home\b|裝|\bcai homehub\b|\bque es\b/,
    reply: () => ({ text: t('HomeHub is a small box at home that runs this same Shopping page for the whole family: one shared list, Chat and voice, Claude reading receipts, and a Kitchen tab that knows how long food keeps. It’s free and open source.'), actions: [{ label: t('How to set up HomeHub'), do: 'setup' }] }) },
  { id: 'add', words: /\badd\b|\btype\b|\bvoice\b|\bspeak\b|\bdictat|\bmicrophone\b|\bmic\b|加|輸入|输入|講|语音|語音|\bthem\b|\bnhap\b|\bnoi\b|\bgiong noi\b|\bagreg|\banad|\bescrib|\bvoz\b|\bdictar\b|\bmicrofono\b/,
    reply: () => ({ text: t('Type in the box at the top of the list and tap Add. Several at once work too: milk, eggs, bread. To talk instead, tap the microphone on your phone’s keyboard. Often bought, under the list, adds a thing in one tap.'), actions: [{ label: t('Open the list'), do: 'tab:list' }] }) },
];

/** The "how do I…?" answer for the question, or null when none is about it. */
export function helpFor(text: string): Reply | null {
  const f = fold(text);
  if (!f) return null;
  return TOPICS.find((x) => x.words.test(f))?.reply() ?? null;
}

/** For chat.spec.ts: which topic answers. */
export function helpTopic(text: string): string | null {
  const f = fold(text);
  return TOPICS.find((x) => x.words.test(f))?.id ?? null;
}
