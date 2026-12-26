/**
 * Which part of the store a list item is in, guessed from the words in its name in any of the four languages, and
 * Spanish for HomeHub Shopping (2026-12-19; Spanish 2026-12-26). On its own, with nothing else imported, so the browser demo of the Shopping page
 * (packages/frontend/src/demo) uses the same words.
 */
export type AisleCategory = 'produce' | 'bakery' | 'meat' | 'dairy' | 'frozen' | 'pantry' | 'snacks' | 'household' | 'personal' | 'other';

// Words, as a whole word (English, Vietnamese, Spanish) or anywhere in the name (Chinese). The first kind that matches wins,
// so "beef bone broth" is pantry, not meat, "frozen dumplings" frozen, 雞蛋 eggs and bánh mì bread; pepper is the spice,
// but bell pepper and peppers are vegetables.
const WORDS: [AisleCategory, RegExp][] = ([
  ['frozen', String.raw`frozen|ice cream|popsicles?|đông lạnh|kem|congelad[oa]s?|helados?|paletas?`, '冰淇淋|雪糕|急凍|速冻|冷凍'],
  ['bakery', String.raw`bread|bagels?|buns?|rolls?|croissants?|baguettes?|tortillas?|muffins?|cakes?|pastr(?:y|ies)|bánh mì|pan dulce|pan blanco|pan integral|pan de caja|bolillos?|teleras?`, '麵包|面包|包$'],
  ['pantry', String.raw`broth|stock|oil|vinegar|sauce|soy|fish sauce|salt|sugar|flour|rice|noodles?|pasta|spaghetti|ramen|vermicelli|beans?|lentils?|cereal|oats?|oatmeal|coffee|tea|honey|jam|peanut butter|spices?|(?<!bell\s)pepper(?!s)|cinnamon|cumin|curry|canned|cans?|tuna|ketchup|mayo(?:nnaise)?|mustard|starch|cornstarch|baking|yeast|nuts?|almonds?|walnuts?|dầu|nước mắm|gạo|bún|phở khô|mì|đường|muối|tiêu|cà phê|trà|nước tương|xì dầu|aceite|vinagre|salsas?|azúcar|harina|arroz|fideos|frijoles|lentejas|avena|café|té|miel|mayonesa|mostaza|pimienta|comino|canela|caldo|consomé|atún|enlatad[oa]s?|nueces|almendras|cacahuates?|maní`, '油(?!果)|醋|豉油|酱油|醬油|鹽|盐|糖|米|麵|面|粉|咖啡|茶|蜜|罐頭|罐头'],
  ['produce', String.raw`apples?|bananas?|oranges?|lemons?|limes?|grapes?|berr(?:y|ies)|strawberr(?:y|ies)|blueberr(?:y|ies)|mangos?|mangoes|pears?|peach(?:es)?|plums?|melons?|watermelon|pineapples?|avocados?|tomato(?:es)?|potato(?:es)?|onions?|garlic|ginger|scallions?|green onions?|spring onions?|leeks?|shallots?|cilantro|coriander|parsley|basil|mint|herbs?|lettuce|spinach|kale|cabbage|bok choy|choy|broccoli|cauliflower|carrots?|celery|cucumbers?|peppers?|chil(?:i|ies|li|lies)|mushrooms?|eggplants?|zucchini|squash|pumpkin|corn|beets?|radish(?:es)?|daikon|sprouts?|bean sprouts|yams?|taro|sweet potato(?:es)?|lemongrass|lemon grass|lychees?|longans?|yuc?ca|cassava|kabocha|papayas?|star ?fruits?|chives|pomelos?|pumelos?|coconuts?|pomegranates?|tangerines?|mandarins?|clementines?|grapefruits?|kiwis?|persimmons?|guavas?|jackfruit|durians?|okra|edamame|pandan|chayotes?|fennel|asparagus|turnips?|jicama|lotus root|plantains?|dragon ?fruit|passion ?fruit|nectarines?|apricots?|cherr(?:y|ies)|figs?|rau|rau răm|ngò|hành|tỏi|gừng|chanh|ớt|cà chua|dưa|giá|chuối|táo|cam|xoài|nấm|bắp cải|cải|khoai|sả|manzanas?|plátanos?|bananos?|naranjas?|limones?|limón|uvas?|fresas?|moras?|arándanos?|mangos?|peras?|duraznos?|melón|melones|sandías?|piñas?|aguacates?|tomates?|jitomates?|papas|cebollas?|ajos?|jengibre|cebollín|cilantro|perejil|lechugas?|espinacas?|repollo|brócoli|coliflor|zanahorias?|apio|pepinos?|chiles?|pimientos?|champiñones|hongos|berenjenas?|calabacitas?|calabazas?|elotes?|maíz|rábanos?|camotes?|yucas?|papayas?|cocos?|guayabas?|nopales|tomatillos?|jícamas?`, '菜|蔥|葱|蒜|薑|姜|芫荽|香菜|番茄|蕃茄|薯|瓜|果|橙|蕉|檸檬|柠檬|菇|椒|芽'],
  ['dairy', String.raw`milk|eggs?|cheese|butter|yogh?urt|cream|sour cream|half and half|tofu|sữa|trứng|phô mai|đậu hũ|đậu phụ|leche|huevos?|queso|quesos|mantequilla|crema|yogur|requesón`, '奶|蛋|芝士|起司|乳酪|牛油|豆腐'],
  ['meat', String.raw`beef|pork|chicken|turkey|lamb|duck|veal|bacon|ham|sausages?|steak|ribs?|bones?|brisket|shank|flank|ground meat|mince|fish|salmon|cod|tilapia|shrimp|prawns?|crab|lobster|squid|clams?|mussels?|oysters?|scallops?|seafood|thịt|bò|heo|lợn|gà|vịt|cá|tôm|cua|mực|xương|sườn|pollo|carnes?|cerdo|puerco|pavo|jamón|tocino|chorizo|salchichas?|bistec|costillas?|pescados?|camarón|camarones|cangrejos?|mariscos|pulpo|calamares|tilapia`, '肉|牛|豬|猪|雞|鸡|鴨|鸭|魚|鱼|蝦|虾|蟹|骨|排|腸|肠|叉燒|叉烧'],
  ['snacks', String.raw`chips|crackers|cookies|biscuits|candy|chocolate|snacks?|soda|juice|water|sparkling|beer|wine|drinks?|kẹo|bánh quy|nước ngọt|bia|galletas?|papitas|dulces|refrescos?|jugos?|agua|cervezas?|vinos?|botanas?`, '零食|餅乾|饼干|糖果|朱古力|巧克力|汽水|果汁|啤酒|酒|水$'],
  ['household', String.raw`paper towels?|toilet paper|tissues?|napkins?|paper plates?|plates|cups|foil|plastic wrap|cling wrap|trash bags?|garbage bags?|bags|detergent|soap|dish(?:washing)? soap|dishwasher|bleach|cleaner|sponges?|batteries|light ?bulbs?|candles?|giấy|xà phòng|nước rửa chén|papel higiénico|toallas de papel|servilletas|detergente|jabón|cloro|bolsas de basura|esponjas?|pilas|focos?`, '紙巾|纸巾|洗潔精|洗洁精|洗衣|垃圾袋|電池|电池|碟'],
  ['personal', String.raw`shampoo|conditioner|toothpaste|toothbrush(?:es)?|deodorant|lotion|razors?|floss|vitamins?|medicine|band-?aids?|diapers?|wipes|dầu gội|kem đánh răng|champú|acondicionador|pasta de dientes|cepillos? de dientes|desodorante|pañales|toallitas|vitaminas|medicinas?`, '洗頭水|洗发水|牙膏|牙刷|維他命|维生素|藥|药|尿片'],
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
  const zh = splitChinese(text);
  if (zh) return zh;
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

/**
 * Grocery names in Chinese, for splitting a list typed or dictated with nothing between them (2026-12-21):
 * 臘腸豉油麻油冬菇 is 臘腸 · 豉油 · 麻油 · 冬菇. Traditional and simplified, Cantonese and Mandarin words; the longest
 * one that fits wins, so 麻油 isn't 麻 and 油, and 牛肉麵 stays one.
 */
const ZH_NAMES = `
臘腸 腊肠 臘肉 腊肉 香腸 香肠 叉燒 叉烧 燒肉 烧肉 燒鵝 烧鹅 燒鴨 烧鸭 火腿 煙肉 烟肉 培根 午餐肉 魚蛋 鱼蛋 魚丸 鱼丸 牛丸 牛肉丸 貢丸 贡丸 魚片 鱼片 魚柳 鱼柳
豬肉 猪肉 豬扒 猪扒 豬骨 猪骨 排骨 豬腩 猪腩 五花肉 腩肉 免治豬肉 絞肉 绞肉 肉碎 豬手 猪手 豬肝 猪肝 牛肉 牛腩 牛腱 牛展 牛骨 牛扒 牛排 牛筋 牛柏葉 羊肉 羊排
雞 鸡 雞肉 鸡肉 雞翼 鸡翼 雞翅 鸡翅 雞髀 鸡腿 雞腿 雞胸 鸡胸 雞胸肉 鸡胸肉 雞蛋 鸡蛋 雞腳 鸡脚 鴨 鸭 鴨腿 鸭腿 鴨蛋 鸭蛋 鹹蛋 咸蛋 皮蛋 蛋 鵪鶉蛋 鹌鹑蛋
魚 鱼 三文魚 三文鱼 鮭魚 鲑鱼 鯇魚 鲩鱼 鱸魚 鲈鱼 石斑 龍脷 龙利 鯪魚 鲮鱼 鯪魚肉 吞拿魚 金槍魚 金枪鱼 魷魚 鱿鱼 墨魚 墨鱼 蝦 虾 蝦仁 虾仁 大蝦 大虾 蝦米 虾米 蟹 蜆 蚬 青口 帶子 带子 蠔 蚝 生蠔 生蚝 海參 海参 鮑魚 鲍鱼 瑤柱 瑶柱 乾貝 干贝 海帶 海带 紫菜
豉油 生抽 老抽 醬油 酱油 蠔油 蚝油 麻油 香油 芝麻油 花生油 粟米油 玉米油 橄欖油 橄榄油 菜油 食油 油 醋 白醋 黑醋 陳醋 陈醋 米醋 糖 白糖 砂糖 黃糖 黄糖 冰糖 片糖 鹽 盐 胡椒 胡椒粉 五香粉 八角 桂皮 花椒 辣椒油 辣椒醬 辣椒酱 豆瓣醬 豆瓣酱 海鮮醬 海鲜酱 甜麵醬 甜面酱 沙茶醬 沙茶酱 魚露 鱼露 腐乳 南乳 豆豉 麵豉 面豉 味噌 番茄醬 番茄酱 茄汁 沙律醬 沙拉酱 蛋黃醬 花生醬 花生酱 果醬 果酱 蜜糖 蜂蜜 雞粉 鸡粉 雞精 鸡精 味精 生粉 粟粉 玉米淀粉 澱粉 淀粉 麵粉 面粉 粘米粉 糯米粉 發粉 发粉 酵母 料酒 紹興酒 绍兴酒 米酒
米 白米 糙米 糯米 泰國香米 泰国香米 香米 麵條 面条 麵包 面包 意粉 意大利麵 意大利面 通粉 米粉 河粉 瀨粉 濑粉 米線 米线 粉絲 粉丝 烏冬 乌冬 拉麵 拉面 公仔麵 公仔面 即食麵 即食面 方便麵 方便面 伊麵 伊面 油麵 油面 蛋麵 蛋面 全蛋麵 雲吞 云吞 餃子 饺子 水餃 水饺 雲吞皮 云吞皮 餃子皮 饺子皮 春卷皮 燕麥 燕麦 麥皮 麦片 麥片 早餐穀物 粥 腐竹 豆腐 布包豆腐 滑豆腐 硬豆腐 豆腐泡 豆卜 枝竹 豆漿 豆浆 豆奶
牛奶 鮮奶 鲜奶 奶 淡奶 煉奶 炼奶 奶粉 乳酪 酸奶 優格 优格 芝士 奶酪 起司 牛油 黃油 黄油 忌廉 奶油
菜 菜心 白菜 小白菜 大白菜 黃芽白 黄芽白 紹菜 绍菜 芥蘭 芥兰 芥菜 生菜 唐生菜 西生菜 菠菜 通菜 空心菜 豆苗 西蘭花 西兰花 椰菜 椰菜花 椰菜苗 菜花 椰菜仔 番茄 蕃茄 西紅柿 西红柿 茄子 青瓜 黃瓜 黄瓜 苦瓜 冬瓜 節瓜 节瓜 絲瓜 丝瓜 南瓜 翠玉瓜 西葫蘆 西葫芦 青椒 紅椒 红椒 甜椒 燈籠椒 灯笼椒 辣椒 指天椒 洋蔥 洋葱 蔥 葱 青蔥 青葱 大蔥 大葱 蒜 蒜頭 蒜头 大蒜 薑 姜 生薑 生姜 芫荽 香菜 芹菜 西芹 韭菜 韭黃 韭黄 蒜心 蒜苗 荷蘭豆 荷兰豆 蜜糖豆 四季豆 豆角 青豆 粟米 玉米 甘筍 甘笋 紅蘿蔔 红萝卜 胡蘿蔔 胡萝卜 白蘿蔔 白萝卜 蘿蔔 萝卜 薯仔 土豆 馬鈴薯 马铃薯 番薯 紅薯 红薯 地瓜 芋頭 芋头 淮山 山藥 山药 蓮藕 莲藕 竹筍 竹笋 馬蹄 马蹄 芽菜 豆芽 銀芽 银芽 冬菇 香菇 草菇 金菇 金針菇 金针菇 蘑菇 秀珍菇 杏鮑菇 杏鲍菇 雲耳 云耳 木耳 雪耳 銀耳 银耳 黑木耳 沙律菜 莧菜 苋菜 油麥菜 油麦菜 西洋菜 唐芹 九層塔 九层塔 薄荷 檸檬草 柠檬草 香茅
蘋果 苹果 香蕉 橙 橘子 柑 桔 檸檬 柠檬 青檸 青柠 西瓜 蜜瓜 哈密瓜 木瓜 芒果 菠蘿 菠萝 鳳梨 凤梨 葡萄 提子 士多啤梨 草莓 藍莓 蓝莓 車厘子 车厘子 櫻桃 樱桃 奇異果 奇异果 獼猴桃 猕猴桃 梨 雪梨 桃 李 布冧 龍眼 龙眼 荔枝 火龍果 火龙果 榴槤 榴莲 牛油果 椰子 柚子 沙田柚 柿 紅棗 红枣 杞子 枸杞 蓮子 莲子 百合 花生 杏仁 核桃 合桃 腰果 芝麻 栗子 瓜子 綠豆 绿豆 紅豆 红豆 黃豆 黄豆 黑豆 眉豆 薏米 芡實 芡实
咖啡 茶 茶葉 茶叶 奶茶 汽水 可樂 可乐 果汁 橙汁 蘋果汁 苹果汁 礦泉水 矿泉水 蒸餾水 蒸馏水 水 啤酒 紅酒 红酒 白酒 餅乾 饼干 薯片 朱古力 巧克力 糖果 雪糕 冰淇淋 麵包 蛋糕 蛋撻 蛋挞 菠蘿包 菠萝包 多士 吐司
紙巾 纸巾 廁紙 厕纸 卷紙 卷纸 廚房紙 厨房纸 洗潔精 洗洁精 洗衣粉 洗衣液 柔順劑 柔顺剂 漂白水 垃圾袋 保鮮紙 保鲜膜 錫紙 锡纸 牙膏 牙刷 洗頭水 洗发水 護髮素 护发素 沐浴露 番梘 肥皂 梘 洗手液 電池 电池 尿片 濕紙巾 湿纸巾`.trim().split(/\s+/);
const ZH_SET = new Set(ZH_NAMES);
const ZH_LONGEST = Math.max(...ZH_NAMES.map((n) => [...n].length));
/** A word that stays with the thing before it: 牛肉 + 丸, 雞 + 翼, 豬 + 骨. */
const ZH_HEAD = /^[丸片碎醬酱汁粉條条翼髀扒骨湯汤葉叶仔乾干塊块絲丝]$/u;

/**
 * A Chinese list with nothing between the things (臘腸豉油麻油冬菇): split by the grocery names above, the longest
 * first; 麵 alone isn't one, so 牛肉麵 stays a dish. A character it doesn't know joins the name after it (有機 + 雞蛋), or at the end the one before; 丸, 翼, 骨…
 * stay with the one before. Null unless it's all Chinese and makes two or more.
 */
export function splitChinese(text: string): string[] | null {
  const chars = [...text.trim()];
  if (chars.length < 3 || !chars.every((c) => /\p{Script=Han}/u.test(c))) return null;
  const pieces: string[] = [];
  let pending = '';
  for (let i = 0; i < chars.length;) {
    let hit = '';
    for (let n = Math.min(ZH_LONGEST, chars.length - i); n >= 1; n--) {
      const w = chars.slice(i, i + n).join('');
      if (ZH_SET.has(w)) { hit = w; break; }
    }
    if (!hit && !pending && pieces.length && ZH_HEAD.test(chars[i])) { pieces[pieces.length - 1] += chars[i]; i++; continue; }
    if (!hit) { pending += chars[i]; i++; continue; }
    pieces.push(pending + hit);
    pending = '';
    i += [...hit].length;
  }
  if (pending) { if (!pieces.length) return null; pieces[pieces.length - 1] += pending; }
  return pieces.length >= 2 ? pieces : null;
}
