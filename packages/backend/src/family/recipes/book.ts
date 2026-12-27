/**
 * The built-in recipe book's plain data, with nothing from the database: each dish's names in four languages and
 * the main things it needs (any one of the alternatives in a group), where it's from, and the word lists that
 * matching uses. dinner.ts and recipes/index.ts use it on HomeHub; HomeHub Shopping (the try-out on GitHub Pages)
 * imports it too, with the cards (batch-*.ts), so its Recipes tab is the same book (frontend demo/demo-recipes.ts).
 */

export interface Recipe { id: string; en: string; yue: string; zh: string; vi: string; needs: string[][] }

const R = (id: string, en: string, yue: string, zh: string, vi: string, ...needs: string[]): Recipe =>
  ({ id, en, yue, zh, vi, needs: needs.map((n) => n.split('|')) });

const FISH = 'fish|fish fillet|tilapia|sea bass|cod|grouper|swai|basa|pompano|snapper|catfish|flounder';
const CHICKEN = 'chicken|chicken thigh|chicken leg|chicken drumstick|chicken breast|whole chicken|chicken wing';
const PORK = 'pork|pork shoulder|pork loin|pork belly|pork chop';
const BEEF = 'beef|flank steak|beef sirloin|steak|beef shank|beef brisket|stew beef';
const RICE_NOODLE = 'rice noodle|rice stick|pho noodle|flat rice noodle|rice vermicelli|vermicelli';

/** The recipe book. Each group is one thing the dish needs; any of its alternatives will do. */
export const RECIPES: Recipe[] = [
  // Cantonese and Mandarin home cooking.
  R('tomato-egg', 'Tomato and egg stir-fry', '番茄炒蛋', '番茄炒蛋', 'Trứng xào cà chua', 'tomato', 'egg'),
  R('mapo-tofu', 'Mapo tofu', '麻婆豆腐', '麻婆豆腐', 'Đậu phụ Tứ Xuyên', 'tofu', 'ground pork|ground beef|pork'),
  R('steamed-fish', 'Steamed fish with ginger and green onion', '薑蔥蒸魚', '姜葱蒸鱼', 'Cá hấp gừng hành', FISH, 'ginger|green onion'),
  R('steamed-egg', 'Steamed egg custard', '蒸水蛋', '蒸水蛋', 'Trứng hấp', 'egg'),
  R('garlic-greens', 'Garlic stir-fried greens', '蒜蓉炒菜', '蒜蓉炒青菜', 'Rau xào tỏi', 'bok choy|baby bok choy|choy sum|gai lan|chinese broccoli|napa cabbage|yu choy|pea shoot|spinach'),
  R('ginger-chicken', 'Ginger and green onion chicken', '薑蔥雞', '姜葱鸡', 'Gà hấp gừng hành', CHICKEN, 'ginger', 'green onion'),
  R('beef-broccoli', 'Beef and broccoli', '西蘭花炒牛肉', '西兰花炒牛肉', 'Bò xào bông cải xanh', BEEF, 'broccoli|chinese broccoli|gai lan'),
  R('sweet-sour-pork', 'Sweet and sour pork', '咕嚕肉', '咕咾肉', 'Thịt heo chua ngọt', PORK, 'bell pepper|pineapple|onion'),
  R('steamed-pork', 'Steamed minced pork', '蒸肉餅', '蒸肉饼', 'Thịt băm hấp', 'ground pork'),
  R('egg-fried-rice', 'Egg fried rice', '蛋炒飯', '蛋炒饭', 'Cơm chiên trứng', 'egg', 'green onion|pea|carrot|corn'),
  R('beef-chow-fun', 'Beef chow fun', '乾炒牛河', '干炒牛河', 'Phở xào bò', RICE_NOODLE, BEEF, 'bean sprout|green onion'),
  R('chow-mein', 'Soy sauce chow mein', '豉油皇炒麵', '豉油皇炒面', 'Mì xào xì dầu', 'egg noodle|chow mein noodle|lo mein noodle|wonton noodle', 'bean sprout|green onion|onion'),
  R('fish-eggplant', 'Fish-fragrant eggplant', '魚香茄子', '鱼香茄子', 'Cà tím xào kiểu Tứ Xuyên', 'eggplant', 'ground pork|pork'),
  R('braised-tofu', 'Braised tofu with mushrooms', '紅燒豆腐', '红烧豆腐', 'Đậu phụ kho nấm', 'tofu', 'mushroom|shiitake|green onion'),
  R('watercress-soup', 'Watercress and pork soup', '西洋菜湯', '西洋菜汤', 'Canh cải xoong', 'watercress', 'pork rib|pork bone|pork'),
  R('winter-melon-soup', 'Winter melon soup', '冬瓜湯', '冬瓜汤', 'Canh bí đao', 'winter melon', 'pork rib|ground pork|shrimp'),
  R('black-bean-ribs', 'Steamed ribs with black bean', '豉汁蒸排骨', '豉汁蒸排骨', 'Sườn hấp tàu xì', 'pork rib|spare rib'),
  R('kung-pao', 'Kung pao chicken', '宮保雞丁', '宫保鸡丁', 'Gà Kung Pao', CHICKEN, 'peanut|bell pepper|green onion|celery'),
  R('cucumber-salad', 'Smashed cucumber salad', '拍青瓜', '拍黄瓜', 'Dưa leo trộn', 'cucumber'),
  R('shrimp-egg', 'Shrimp with silky egg', '滑蛋蝦仁', '滑蛋虾仁', 'Tôm xào trứng', 'shrimp', 'egg'),
  R('soy-chicken', 'Soy sauce chicken', '豉油雞', '豉油鸡', 'Gà xì dầu', CHICKEN),
  R('potato-shreds', 'Hot and sour potato shreds', '酸辣土豆絲', '酸辣土豆丝', 'Khoai tây xào chua cay', 'potato'),
  R('pork-congee', 'Pork congee', '瘦肉粥', '瘦肉粥', 'Cháo thịt bằm', 'ground pork|pork|pork loin', 'green onion|ginger|century egg'),
  R('taro-pork', 'Taro with braised pork belly', '芋頭扣肉', '芋头扣肉', 'Thịt kho khoai môn', 'taro', 'pork belly|pork'),
  R('bitter-melon-egg', 'Bitter melon with egg', '涼瓜炒蛋', '苦瓜炒蛋', 'Khổ qua xào trứng', 'bitter melon', 'egg'),
  R('chives-egg', 'Chives with egg', '韭菜炒蛋', '韭菜炒蛋', 'Hẹ xào trứng', 'chives|garlic chives|chinese chives', 'egg'),
  R('mung-bean-soup', 'Sweet mung bean soup', '綠豆沙', '绿豆汤', 'Chè đậu xanh', 'mung bean'),
  R('papaya-fish-soup', 'Papaya and fish soup', '木瓜魚湯', '木瓜鱼汤', 'Canh đu đủ cá', 'papaya', FISH),
  R('tomato-beef', 'Tomato beef', '番茄牛肉', '番茄牛肉', 'Bò xào cà chua', 'tomato', BEEF),
  R('cabbage-pork', 'Napa cabbage with pork', '白菜炒肉片', '白菜炒肉片', 'Cải thảo xào thịt', 'napa cabbage|cabbage', 'pork|ground pork|pork loin'),
  R('char-siu', 'Char siu barbecue pork', '叉燒', '叉烧', 'Xá xíu', 'pork shoulder|pork butt|pork belly|pork'),
  R('salt-pepper-shrimp', 'Salt and pepper shrimp', '椒鹽蝦', '椒盐虾', 'Tôm rang muối', 'shrimp'),
  R('lo-bak-go', 'Turnip cake', '蘿蔔糕', '萝卜糕', 'Bánh củ cải', 'daikon|white radish|radish', 'rice flour'),
  R('hot-sour-soup', 'Hot and sour soup', '酸辣湯', '酸辣汤', 'Súp chua cay', 'tofu', 'mushroom|shiitake|wood ear mushroom|egg'),
  R('pork-dumplings', 'Pork and cabbage dumplings', '豬肉白菜餃子', '猪肉白菜饺子', 'Sủi cảo thịt heo cải thảo', 'ground pork', 'napa cabbage|cabbage', 'dumpling wrapper'),
  R('wonton-soup', 'Wonton soup', '雲吞湯', '馄饨汤', 'Súp hoành thánh', 'ground pork|shrimp', 'wonton wrapper'),
  R('red-braised-pork', 'Red-braised pork belly', '紅燒肉', '红烧肉', 'Thịt kho tàu kiểu Hoa', 'pork belly'),
  R('cola-wings', 'Cola chicken wings', '可樂雞翼', '可乐鸡翅', 'Cánh gà sốt cola', 'chicken wing'),
  R('black-bean-clams', 'Clams with black bean sauce', '豉椒炒蜆', '豉椒炒蛤蜊', 'Nghêu xào tàu xì', 'clam', 'bell pepper|onion|green onion'),
  R('lotus-root-soup', 'Lotus root and pork soup', '蓮藕豬骨湯', '莲藕排骨汤', 'Canh củ sen hầm sườn', 'lotus root', 'pork rib|pork bone|pork'),
  R('claypot-rice', 'Chicken and sausage claypot rice', '臘腸雞煲仔飯', '腊肠鸡煲仔饭', 'Cơm niêu gà lạp xưởng', CHICKEN, 'chinese sausage|lap cheong|shiitake'),
  R('dry-fried-beans', 'Dry-fried green beans', '乾煸四季豆', '干煸四季豆', 'Đậu que xào khô', 'green bean', 'ground pork|pork'),
  R('scallion-pancake', 'Scallion pancakes', '蔥油餅', '葱油饼', 'Bánh hành chiên', 'green onion', 'flour'),
  // Vietnamese home cooking.
  R('pho-bo', 'Beef pho', '越南牛肉河', '越南牛肉粉', 'Phở bò', RICE_NOODLE, BEEF, 'onion|ginger|thai basil|bean sprout|lime'),
  R('canh-chua', 'Sour fish soup', '越南酸魚湯', '越南酸鱼汤', 'Canh chua cá', FISH, 'tomato|pineapple|tamarind|bean sprout'),
  R('thit-kho', 'Caramelized pork and eggs', '越式滷豬肉蛋', '越式卤肉蛋', 'Thịt kho trứng', 'pork belly|pork', 'egg'),
  R('ca-kho', 'Caramelized fish in a clay pot', '越式瓦煲焗魚', '越式砂锅焖鱼', 'Cá kho tộ', FISH, 'green onion|chili pepper'),
  R('bun-thit-nuong', 'Grilled pork vermicelli', '越式燒豬肉檬', '越式烤肉米粉', 'Bún thịt nướng', RICE_NOODLE, PORK, 'lettuce|cucumber|mint|bean sprout'),
  R('goi-cuon', 'Fresh spring rolls', '越南米紙卷', '越南春卷', 'Gỏi cuốn', 'rice paper', 'shrimp|pork', 'lettuce|mint|rice vermicelli|vermicelli'),
  R('ga-xao-sa-ot', 'Lemongrass chili chicken', '香茅辣椒雞', '香茅辣椒鸡', 'Gà xào sả ớt', CHICKEN, 'lemongrass', 'chili pepper|onion'),
  R('bo-luc-lac', 'Shaking beef', '越式牛柳粒', '越式摇摆牛肉', 'Bò lúc lắc', BEEF, 'onion|bell pepper|watercress|tomato'),
  R('bun-bo-hue', 'Spicy beef noodle soup', '順化牛肉檬', '顺化牛肉米粉', 'Bún bò Huế', RICE_NOODLE, BEEF, 'lemongrass'),
  R('rau-muong', 'Water spinach with garlic', '蒜蓉炒通菜', '蒜蓉炒空心菜', 'Rau muống xào tỏi', 'water spinach|morning glory'),
  R('tofu-tomato', 'Tofu in tomato sauce', '番茄煮豆腐', '番茄烧豆腐', 'Đậu hũ sốt cà chua', 'tofu', 'tomato'),
  R('papaya-salad', 'Green papaya salad', '青木瓜沙律', '青木瓜沙拉', 'Gỏi đu đủ', 'papaya|green papaya', 'carrot|thai basil|lime|shrimp'),
  R('cha-trung', 'Steamed egg and pork meatloaf', '越式蒸蛋肉餅', '越式蒸肉蛋饼', 'Chả trứng hấp', 'ground pork', 'egg'),
  R('banh-xeo', 'Sizzling crepes', '越式煎餅', '越南煎饼', 'Bánh xèo', 'shrimp|pork|pork belly', 'bean sprout', 'green onion|lettuce|mint'),
  R('taro-soup', 'Taro soup', '芋頭湯', '芋头汤', 'Canh khoai môn', 'taro', 'ground pork|pork rib|shrimp'),
  R('ca-ri-ga', 'Vietnamese chicken curry', '越式咖喱雞', '越式咖喱鸡', 'Cà ri gà', CHICKEN, 'potato|sweet potato|carrot', 'coconut milk|lemongrass'),
  R('canh-ca-chua', 'Tomato egg soup', '番茄蛋花湯', '番茄蛋花汤', 'Canh cà chua trứng', 'tomato', 'egg', 'green onion|cilantro'),
  R('bun-cha', 'Grilled pork patties with noodles', '越式烤豬肉餅檬', '越式烤肉饼米粉', 'Bún chả', RICE_NOODLE, 'ground pork|pork belly|pork', 'lettuce|mint|cucumber'),
  R('com-tam', 'Broken rice with grilled pork chop', '越式豬扒碎米飯', '越式猪排碎米饭', 'Cơm tấm sườn nướng', 'pork chop|pork loin', 'egg|cucumber|tomato'),
  R('chao-ga', 'Vietnamese chicken rice porridge', '越式雞粥', '越式鸡粥', 'Cháo gà', CHICKEN, 'ginger|green onion'),
  R('bo-kho', 'Vietnamese beef stew', '越式炆牛腩', '越式炖牛肉', 'Bò kho', 'beef brisket|beef shank|stew beef|beef', 'carrot|lemongrass'),
  R('banh-mi', 'Bánh mì sandwich', '越式法包', '越南法棍三明治', 'Bánh mì thịt', 'baguette|bread', 'pork|ground pork|chicken|pork belly', 'cucumber|carrot|daikon|cilantro'),
  R('ga-kho-gung', 'Ginger braised chicken', '越式薑燜雞', '越式姜焖鸡', 'Gà kho gừng', CHICKEN, 'ginger'),
  R('muc-xao', 'Stir-fried squid with vegetables', '越式炒魷魚', '越式炒鱿鱼', 'Mực xào thập cẩm', 'squid', 'bell pepper|onion|celery|pineapple|tomato'),
  R('suon-ram', 'Caramelized pork ribs', '越式焦糖排骨', '越式焦糖排骨', 'Sườn ram mặn', 'pork rib|spare rib'),
  // American family cooking.
  R('chili', 'Chili', '美式辣肉醬', '美式辣肉酱', 'Món chili', 'ground beef|beef', 'kidney bean|black bean|pinto bean|chili bean', 'tomato|onion|bell pepper'),
  R('spaghetti', 'Spaghetti with meat sauce', '肉醬意粉', '肉酱意面', 'Mì Ý sốt thịt bằm', 'pasta|spaghetti', 'ground beef|ground pork|italian sausage', 'tomato|tomato sauce|onion'),
  R('tacos', 'Tacos', '墨西哥夾餅', '墨西哥卷饼', 'Bánh taco', 'tortilla|taco shell', 'ground beef|beef|chicken|chicken thigh|chicken breast', 'lettuce|tomato|cheese'),
  R('roast-chicken', 'Roast chicken and vegetables', '焗雞配蔬菜', '烤鸡配蔬菜', 'Gà nướng rau củ', CHICKEN, 'potato|carrot|onion'),
  R('omelette', 'Omelette', '奄列', '煎蛋卷', 'Trứng ốp-lết', 'egg', 'cheese|mushroom|bell pepper|spinach|onion|tomato'),
  R('baked-salmon', 'Baked salmon', '焗三文魚', '烤三文鱼', 'Cá hồi nướng', 'salmon', 'lemon|asparagus|broccoli|potato'),
  R('grilled-cheese', 'Grilled cheese and tomato soup', '芝士三文治配番茄湯', '芝士三明治配番茄汤', 'Bánh mì kẹp phô mai và súp cà chua', 'bread', 'cheese', 'tomato'),
  R('mac-cheese', 'Mac and cheese', '芝士通粉', '芝士通心粉', 'Nui phô mai', 'pasta|macaroni', 'cheese', 'milk'),
  R('burgers', 'Burgers', '漢堡包', '汉堡', 'Bánh hamburger', 'ground beef', 'bun|bread', 'lettuce|tomato|onion|cheese'),
  R('chicken-salad', 'Chicken salad', '雞肉沙律', '鸡肉沙拉', 'Salad gà', CHICKEN, 'lettuce|spinach|cucumber|tomato'),
  R('pancakes', 'Pancakes', '班戟', '松饼', 'Bánh kếp', 'egg', 'milk', 'flour|pancake mix'),
  R('beef-stew', 'Beef stew with potatoes', '薯仔炆牛腩', '土豆炖牛肉', 'Bò hầm khoai tây', BEEF, 'potato', 'carrot|onion|celery'),
  R('pork-chops', 'Pan-fried pork chops', '煎豬扒', '煎猪排', 'Sườn heo chiên', 'pork chop|pork loin', 'potato|apple|broccoli'),
  R('shrimp-fried-rice', 'Shrimp fried rice', '蝦仁炒飯', '虾仁炒饭', 'Cơm chiên tôm', 'shrimp', 'egg|pea|carrot|green onion'),
  R('meatloaf', 'Meatloaf', '美式焗肉卷', '美式烤肉卷', 'Thịt xay nướng kiểu Mỹ', 'ground beef|ground pork', 'egg', 'onion|bread'),
  R('chicken-noodle-soup', 'Chicken noodle soup', '雞湯麵', '鸡汤面', 'Súp gà nui', CHICKEN, 'egg noodle|pasta', 'carrot|celery|onion'),
  R('sheet-pan-sausage', 'Sheet-pan sausage and vegetables', '焗香腸雜菜', '烤香肠蔬菜', 'Xúc xích nướng rau củ', 'italian sausage|sausage|kielbasa', 'potato|bell pepper|broccoli|onion'),
  R('shrimp-scampi', 'Shrimp scampi pasta', '蒜蓉牛油蝦意粉', '蒜香黄油虾意面', 'Mì Ý tôm bơ tỏi', 'shrimp', 'pasta|spaghetti|linguine'),
  R('quesadillas', 'Chicken quesadillas', '雞肉芝士薄餅', '鸡肉奶酪饼', 'Bánh quesadilla gà', 'tortilla', 'cheese', 'chicken|chicken breast|chicken thigh|bell pepper|onion'),
  R('french-toast', 'French toast', '西多士', '法式吐司', 'Bánh mì nướng kiểu Pháp', 'bread', 'egg', 'milk'),
];

/** Things that end like another but aren't it: green onion isn't onion, sweet potato isn't potato. */
export const DISTINCT_WORDS: readonly string[] = ['green onion', 'spring onion', 'sweet potato', 'bitter melon', 'winter melon', 'coconut milk', 'peanut butter',
  'chili sauce', 'oyster sauce', 'soy milk', 'fish sauce', 'fish ball', 'egg noodle', 'rice paper', 'rice cake', 'mung bean', 'green bean',
  'bean sprout', 'soy bean', 'red bean', 'jelly bean', 'rice noodle', 'glass noodle', 'chinese sausage', 'lotus root', 'rice flour'];

/**
 * Bought now and then and kept for months (sauces, dried things): not counted as needed when HomeHub hasn't seen
 * them bought lately, as the kitchen only knows what keeps for 60 days after a trip. In the pantry, unless seen.
 */
export const KEEP_WORDS: readonly string[] = ['oyster sauce', 'hoisin sauce', 'peanut butter', 'chili flakes', 'chili oil', 'ketchup', 'sichuan peppercorn',
  'dried tangerine peel', 'candied date', 'red date', 'dried scallop', 'dried shrimp', 'kelp', 'glass noodle', 'wood ear mushroom',
  'rice flour', 'coconut milk', 'tamarind', 'peanut', 'curry powder'];

/** Wikibooks Cookbook pages for the same dish (checked 2026-12-11). */
export const WIKIBOOKS: Readonly<Record<string, string>> = {
  'tomato-egg': 'Cookbook:Stir-fried tomato and scrambled eggs',
  'mapo-tofu': 'Cookbook:Mapo Tofu',
  'sweet-sour-pork': 'Cookbook:Sweet and Sour Chinese Pork',
  'egg-fried-rice': 'Cookbook:Fried Rice',
  'shrimp-fried-rice': 'Cookbook:Fried Rice',
  'chow-mein': 'Cookbook:Chow Mein',
  'kung-pao': 'Cookbook:Kung Pao Chicken',
  'pork-congee': 'Cookbook:Chinese Rice Porridge (Congee)',
  'soy-chicken': 'Cookbook:Soy Sauce Chicken',
  'pho-bo': 'Cookbook:Phở Bò (Vietnamese Beef Noodle Soup)',
  'goi-cuon': 'Cookbook:Summer Rolls',
  'bun-bo-hue': 'Cookbook:Vietnamese Rice Noodle and Beef Soup (Bún bò Huế)',
  chili: 'Cookbook:Chili con Carne',
  tacos: 'Cookbook:Tacos',
  omelette: 'Cookbook:French Omelette',
  'beef-stew': 'Cookbook:Beef Stew I',
  'pork-chops': 'Cookbook:Pan-Seared Pork Chops',
  'grilled-cheese': 'Cookbook:Grilled Cheese Sandwich',
  'mac-cheese': 'Cookbook:Macaroni and Cheese',
  'roast-chicken': 'Cookbook:Roast Chicken',
};

/** Where a dish is from, for the Recipes page's groups (dinner.ts lists them in this order). */
/** Where a dish is from; a family recipe may be from anywhere ('other'). */
export type Cuisine = 'chinese' | 'vietnamese' | 'american' | 'other';
const VIETNAMESE = new Set(['pho-bo', 'canh-chua', 'thit-kho', 'ca-kho', 'bun-thit-nuong', 'goi-cuon', 'ga-xao-sa-ot', 'bo-luc-lac', 'bun-bo-hue',
  'rau-muong', 'tofu-tomato', 'papaya-salad', 'cha-trung', 'banh-xeo', 'taro-soup', 'ca-ri-ga', 'canh-ca-chua',
  'bun-cha', 'com-tam', 'chao-ga', 'bo-kho', 'banh-mi', 'ga-kho-gung', 'muc-xao', 'suon-ram']);
const AMERICAN = new Set(['chili', 'spaghetti', 'tacos', 'roast-chicken', 'omelette', 'baked-salmon', 'grilled-cheese', 'mac-cheese', 'burgers',
  'chicken-salad', 'pancakes', 'beef-stew', 'pork-chops', 'meatloaf', 'chicken-noodle-soup', 'sheet-pan-sausage', 'shrimp-scampi', 'quesadillas', 'french-toast']);
export const cuisineOf = (id: string): Cuisine => (VIETNAMESE.has(id) ? 'vietnamese' : AMERICAN.has(id) ? 'american' : 'chinese');
