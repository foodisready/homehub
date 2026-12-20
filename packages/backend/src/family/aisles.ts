/**
 * Which part of the store a list item is in, for Shop mode on the Shopping page (2026-12-19): the product's own
 * category when a receipt has taught it (family/products.ts), otherwise a guess from the words in its name, in any
 * of the four languages. Anything not guessed is 'other', shown last.
 */
import { findProduct, type Unit } from './products';
import { priceSummary } from './prices';
import type { Category } from './shopping';

/** The order a store is usually walked: fresh food first, the middle aisles, then the rest. */
export const AISLE_ORDER: readonly Category[] = ['produce', 'bakery', 'meat', 'dairy', 'frozen', 'pantry', 'snacks', 'household', 'personal', 'other'];

// Words, as a whole word (English, Vietnamese) or anywhere in the name (Chinese). The first kind that matches wins,
// so "beef bone broth" is pantry, not meat, "frozen dumplings" frozen, 雞蛋 eggs and bánh mì bread.
const WORDS: [Category, RegExp][] = ([
  ['frozen', String.raw`frozen|ice cream|popsicles?|đông lạnh|kem`, '冰淇淋|雪糕|急凍|速冻|冷凍'],
  ['bakery', String.raw`bread|bagels?|buns?|rolls?|croissants?|baguettes?|tortillas?|muffins?|cakes?|pastr(?:y|ies)|bánh mì`, '麵包|面包|包$'],
  ['pantry', String.raw`broth|stock|oil|vinegar|sauce|soy|fish sauce|salt|sugar|flour|rice|noodles?|pasta|spaghetti|ramen|vermicelli|beans?|lentils?|cereal|oats?|oatmeal|coffee|tea|honey|jam|peanut butter|spices?|pepper|cinnamon|cumin|curry|canned|cans?|tuna|ketchup|mayo(?:nnaise)?|mustard|starch|cornstarch|baking|yeast|nuts?|almonds?|walnuts?|dầu|nước mắm|gạo|bún|phở khô|mì|đường|muối|tiêu|cà phê|trà|nước tương|xì dầu`, '油(?!果)|醋|豉油|酱油|醬油|鹽|盐|糖|米|麵|面|粉|咖啡|茶|蜜|罐頭|罐头'],
  ['produce', String.raw`apples?|bananas?|oranges?|lemons?|limes?|grapes?|berr(?:y|ies)|strawberr(?:y|ies)|blueberr(?:y|ies)|mangos?|mangoes|pears?|peach(?:es)?|plums?|melons?|watermelon|pineapples?|avocados?|tomato(?:es)?|potato(?:es)?|onions?|garlic|ginger|scallions?|green onions?|spring onions?|leeks?|shallots?|cilantro|coriander|parsley|basil|mint|herbs?|lettuce|spinach|kale|cabbage|bok choy|choy|broccoli|cauliflower|carrots?|celery|cucumbers?|peppers?|chil(?:i|ies|li|lies)|mushrooms?|eggplants?|zucchini|squash|pumpkin|corn|beets?|radish(?:es)?|daikon|sprouts?|bean sprouts|yams?|taro|sweet potato(?:es)?|lemongrass|rau|rau răm|ngò|hành|tỏi|gừng|chanh|ớt|cà chua|dưa|giá|chuối|táo|cam|xoài|nấm|bắp cải|cải|khoai|sả`, '菜|蔥|葱|蒜|薑|姜|芫荽|香菜|番茄|蕃茄|薯|瓜|果|橙|蕉|檸檬|柠檬|菇|椒|芽'],
  ['dairy', String.raw`milk|eggs?|cheese|butter|yogh?urt|cream|sour cream|half and half|tofu|sữa|trứng|phô mai|đậu hũ|đậu phụ`, '奶|蛋|芝士|起司|乳酪|牛油|豆腐'],
  ['meat', String.raw`beef|pork|chicken|turkey|lamb|duck|veal|bacon|ham|sausages?|steak|ribs?|bones?|brisket|shank|flank|ground meat|mince|fish|salmon|cod|tilapia|shrimp|prawns?|crab|lobster|squid|clams?|mussels?|oysters?|scallops?|seafood|thịt|bò|heo|lợn|gà|vịt|cá|tôm|cua|mực|xương|sườn`, '肉|牛|豬|猪|雞|鸡|鴨|鸭|魚|鱼|蝦|虾|蟹|骨|排'],
  ['snacks', String.raw`chips|crackers|cookies|biscuits|candy|chocolate|snacks?|soda|juice|water|sparkling|beer|wine|drinks?|kẹo|bánh quy|nước ngọt|bia`, '零食|餅乾|饼干|糖果|朱古力|巧克力|汽水|果汁|啤酒|酒|水$'],
  ['household', String.raw`paper towels?|toilet paper|tissues?|napkins?|paper plates?|plates|cups|foil|plastic wrap|cling wrap|trash bags?|garbage bags?|bags|detergent|soap|dish(?:washing)? soap|dishwasher|bleach|cleaner|sponges?|batteries|light ?bulbs?|candles?|giấy|xà phòng|nước rửa chén`, '紙巾|纸巾|洗潔精|洗洁精|洗衣|垃圾袋|電池|电池|碟'],
  ['personal', String.raw`shampoo|conditioner|toothpaste|toothbrush(?:es)?|deodorant|lotion|razors?|floss|vitamins?|medicine|band-?aids?|diapers?|wipes|dầu gội|kem đánh răng`, '洗頭水|洗发水|牙膏|牙刷|維他命|维生素|藥|药|尿片'],
] as const).map(([c, words, cjk]): [Category, RegExp] => [c, new RegExp(`(?<!\\p{L})(?:${words})(?!\\p{L})${cjk ? `|${cjk}` : ''}`, 'iu')]);

/** A guess from the name alone; null when nothing matched. */
export function guessAisle(name: string): Category | null {
  for (const [c, re] of WORDS) if (re.test(name)) return c;
  return null;
}

/**
 * What it cost last time, as Shop mode says it: `cents` for a pound ('lb', weighed), for one ('each', bought several),
 * or for the receipt's line ('line': one, or a pack or bunch, as it rang up); `lineCents` the whole line, for what's
 * left to spend.
 */
export interface LastPrice {
  cents: number; per: 'lb' | 'each' | 'line'; lineCents: number; store: string | null; day: string;
  /** How the receipt weighed or counted it ('oz', 'kg'…), so the cart starts in the same unit; null when it didn't. */
  unit: Unit | null;
}

/** Each list item's aisle and what it last cost, for Shop mode. */
export function shopInfo(name: string): { aisle: Category; lastCents: number | null; last: LastPrice | null } {
  const p = findProduct(name);
  const s = p ? priceSummary(p.id) : null;
  const l = s?.last;
  const per = !l ? null : s!.basis === 'lb' ? 'lb' : l.unit === 'each' && l.quantity && Number.isInteger(l.quantity) && l.quantity > 1 ? 'each' : 'line';
  return {
    aisle: p?.category ?? guessAisle(name) ?? 'other',
    lastCents: l ? l.priceCents : null,
    last: l && per ? { cents: l.value, per, lineCents: l.priceCents, store: l.store, day: l.day, unit: l.unit } : null,
  };
}
