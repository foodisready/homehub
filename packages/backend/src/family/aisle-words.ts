/**
 * Which part of the store a list item is in, guessed from the words in its name in any of the four languages
 * (2026-12-19). On its own, with nothing else imported, so the browser demo of the Shopping page
 * (packages/frontend/src/demo) uses the same words.
 */
export type AisleCategory = 'produce' | 'bakery' | 'meat' | 'dairy' | 'frozen' | 'pantry' | 'snacks' | 'household' | 'personal' | 'other';

// Words, as a whole word (English, Vietnamese) or anywhere in the name (Chinese). The first kind that matches wins,
// so "beef bone broth" is pantry, not meat, "frozen dumplings" frozen, 雞蛋 eggs and bánh mì bread; pepper is the spice,
// but bell pepper and peppers are vegetables.
const WORDS: [AisleCategory, RegExp][] = ([
  ['frozen', String.raw`frozen|ice cream|popsicles?|đông lạnh|kem`, '冰淇淋|雪糕|急凍|速冻|冷凍'],
  ['bakery', String.raw`bread|bagels?|buns?|rolls?|croissants?|baguettes?|tortillas?|muffins?|cakes?|pastr(?:y|ies)|bánh mì`, '麵包|面包|包$'],
  ['pantry', String.raw`broth|stock|oil|vinegar|sauce|soy|fish sauce|salt|sugar|flour|rice|noodles?|pasta|spaghetti|ramen|vermicelli|beans?|lentils?|cereal|oats?|oatmeal|coffee|tea|honey|jam|peanut butter|spices?|(?<!bell\s)pepper(?!s)|cinnamon|cumin|curry|canned|cans?|tuna|ketchup|mayo(?:nnaise)?|mustard|starch|cornstarch|baking|yeast|nuts?|almonds?|walnuts?|dầu|nước mắm|gạo|bún|phở khô|mì|đường|muối|tiêu|cà phê|trà|nước tương|xì dầu`, '油(?!果)|醋|豉油|酱油|醬油|鹽|盐|糖|米|麵|面|粉|咖啡|茶|蜜|罐頭|罐头'],
  ['produce', String.raw`apples?|bananas?|oranges?|lemons?|limes?|grapes?|berr(?:y|ies)|strawberr(?:y|ies)|blueberr(?:y|ies)|mangos?|mangoes|pears?|peach(?:es)?|plums?|melons?|watermelon|pineapples?|avocados?|tomato(?:es)?|potato(?:es)?|onions?|garlic|ginger|scallions?|green onions?|spring onions?|leeks?|shallots?|cilantro|coriander|parsley|basil|mint|herbs?|lettuce|spinach|kale|cabbage|bok choy|choy|broccoli|cauliflower|carrots?|celery|cucumbers?|peppers?|chil(?:i|ies|li|lies)|mushrooms?|eggplants?|zucchini|squash|pumpkin|corn|beets?|radish(?:es)?|daikon|sprouts?|bean sprouts|yams?|taro|sweet potato(?:es)?|lemongrass|rau|rau răm|ngò|hành|tỏi|gừng|chanh|ớt|cà chua|dưa|giá|chuối|táo|cam|xoài|nấm|bắp cải|cải|khoai|sả`, '菜|蔥|葱|蒜|薑|姜|芫荽|香菜|番茄|蕃茄|薯|瓜|果|橙|蕉|檸檬|柠檬|菇|椒|芽'],
  ['dairy', String.raw`milk|eggs?|cheese|butter|yogh?urt|cream|sour cream|half and half|tofu|sữa|trứng|phô mai|đậu hũ|đậu phụ`, '奶|蛋|芝士|起司|乳酪|牛油|豆腐'],
  ['meat', String.raw`beef|pork|chicken|turkey|lamb|duck|veal|bacon|ham|sausages?|steak|ribs?|bones?|brisket|shank|flank|ground meat|mince|fish|salmon|cod|tilapia|shrimp|prawns?|crab|lobster|squid|clams?|mussels?|oysters?|scallops?|seafood|thịt|bò|heo|lợn|gà|vịt|cá|tôm|cua|mực|xương|sườn`, '肉|牛|豬|猪|雞|鸡|鴨|鸭|魚|鱼|蝦|虾|蟹|骨|排'],
  ['snacks', String.raw`chips|crackers|cookies|biscuits|candy|chocolate|snacks?|soda|juice|water|sparkling|beer|wine|drinks?|kẹo|bánh quy|nước ngọt|bia`, '零食|餅乾|饼干|糖果|朱古力|巧克力|汽水|果汁|啤酒|酒|水$'],
  ['household', String.raw`paper towels?|toilet paper|tissues?|napkins?|paper plates?|plates|cups|foil|plastic wrap|cling wrap|trash bags?|garbage bags?|bags|detergent|soap|dish(?:washing)? soap|dishwasher|bleach|cleaner|sponges?|batteries|light ?bulbs?|candles?|giấy|xà phòng|nước rửa chén`, '紙巾|纸巾|洗潔精|洗洁精|洗衣|垃圾袋|電池|电池|碟'],
  ['personal', String.raw`shampoo|conditioner|toothpaste|toothbrush(?:es)?|deodorant|lotion|razors?|floss|vitamins?|medicine|band-?aids?|diapers?|wipes|dầu gội|kem đánh răng`, '洗頭水|洗发水|牙膏|牙刷|維他命|维生素|藥|药|尿片'],
] as const).map(([c, words, cjk]): [AisleCategory, RegExp] => [c, new RegExp(`(?<!\\p{L})(?:${words})(?!\\p{L})${cjk ? `|${cjk}` : ''}`, 'iu')]);

/** A guess from the name alone; null when nothing matched. */
export function guessAisle(name: string): AisleCategory | null {
  for (const [c, re] of WORDS) if (re.test(name)) return c;
  return null;
}


/** A word that's the kind of thing the word before it is made into: soy sauce, chicken thighs, beef bone broth. */
const HEAD = /^(?:sauces?|juices?|broth|stock|oils?|paste|powder|soups?|chips|noodles?|flour|vinegar|jam|seeds|bones?|sprouts|leaves|wings|thighs|breasts?|drumsticks|legs|rolls|balls|cakes?|seasoning|mix|bars?|wraps?|fillets?)$/i;

/**
 * Things said one after another with nothing between them, as phone dictation types a list ("lemon onion lime bell
 * pepper tomato"): split after each grocery word, a word it doesn't know joining the thing it comes before ("bell
 * pepper") or, at the end, the one before it ("pork belly"), and a word like "sauce" or "thighs" staying with the one
 * before. "and" also splits. Null unless it makes two or more, and for anything but plain English words.
 */
export function splitRun(text: string): string[] | null {
  const words = text.trim().split(/\s+/).filter(Boolean);
  // Plain English words only: Vietnamese names run several words together (rau răm, ngò gai), and Chinese has no spaces.
  if (words.length < 2 || !words.every((w) => /^[A-Za-z'’&-]+$/.test(w))) return null;
  const pieces: string[][] = [];
  let pending: string[] = [];
  let afterAnd = false;
  for (const w of words) {
    if (/^(?:and|plus|&)$/i.test(w)) {
      if (pending.length) { if (pieces.length) pieces[pieces.length - 1].push(...pending); else pieces.push(pending); pending = []; }
      afterAnd = true;
      continue;
    }
    if (!pending.length && pieces.length && !afterAnd && HEAD.test(w)) { pieces[pieces.length - 1].push(w); continue; }
    afterAnd = false;
    pending.push(w);
    if (guessAisle(pending.join(' '))) { pieces.push(pending); pending = []; }
  }
  if (pending.length) { if (!pieces.length) return null; pieces[pieces.length - 1].push(...pending); }
  return pieces.length >= 2 ? pieces.map((p) => p.join(' ')) : null;
}
