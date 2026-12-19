/**
 * Tonight's dinner: a few everyday home dishes that use what's in the kitchen, what needs eating first above all
 * (docs/SHOPPING_SMARTS_PLAN.md). "Tofu and ground pork need using: 麻婆豆腐?"
 *
 * The kitchen is worked out from the trips: fresh food still within its fridge life and not marked used or thrown
 * out, and things that keep, bought in the last two months. Not what's on the list: that's still to buy. Rice,
 * garlic, oil and the usual sauces are taken as always there.
 *
 * The recipe book is built in, 88 dishes from Cantonese, Mandarin, Vietnamese and American family
 * cooking, each with the main things it needs (any one of the alternatives in a group). Nothing is sent anywhere.
 *
 * Dishes the family likes: "We made it" on an idea is kept (`dinner_made`). A dish made twice in half a year is a
 * family favourite: it comes before others, and is suggested with just one thing for it in the kitchen (the rest go
 * on the list in one tap). A dish made in the last few days isn't suggested again yet.
 */
import { getDb } from '../db';
import { say } from '../messages/say';
import { asHeard } from '../nlp/heard';
import type { Lang } from '../nlp/confirm';
import { dayKey } from './checkin';
import { langOf } from './page';
import { getProduct, type Product } from './products';
import { nameIn } from './restock';
import { listItems, sameKey, ShoppingError, type ShoppingAnswer } from './shopping';
import { emitShopping } from '../socket';
import { findProduct } from './products';
import { THAWED_KEEPS } from './use-soon';
import { isOwnKey, ownNeeds, ownRecipes } from './recipes/own';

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

/**
 * The built-in book and the household's own recipes (recipes/own.ts), whose needs are what's bought for them. A
 * family recipe is a favourite from the start.
 */
export function allRecipes(): Recipe[] {
  return [...RECIPES, ...ownRecipes().map((o) => ({ id: o.key, en: o.names.en, yue: o.names.yue, zh: o.names.zh, vi: o.names.vi, needs: ownNeeds(o) }))];
}

/** Things that end like another but aren't it: green onion isn't onion, sweet potato isn't potato. */
const DISTINCT = new Set(['green onion', 'spring onion', 'sweet potato', 'bitter melon', 'winter melon', 'coconut milk', 'peanut butter',
  'chili sauce', 'oyster sauce', 'soy milk', 'fish sauce', 'fish ball', 'egg noodle', 'rice paper', 'rice cake', 'mung bean', 'green bean',
  'bean sprout', 'soy bean', 'red bean', 'jelly bean', 'rice noodle', 'glass noodle', 'chinese sausage', 'lotus root', 'rice flour'].map((n) => sameKey(n)));

/** Whether a product (by its slug) is this ingredient: the same, or a kind of it ("firm tofu", "roma tomato"). */
export function isIngredient(slug: string, want: string): boolean {
  const s = sameKey(slug), w = sameKey(want);
  return s === w || (s.endsWith(` ${w}`) && !DISTINCT.has(s));
}

/** frozen: in the freezer, so it keeps, but needs taking out the day before. */
export interface InKitchen { product: Product; daysLeft: number | null; frozen?: boolean }

const DAY_MS = 86_400_000;
const between = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00`) - Date.parse(`${a}T12:00:00`)) / DAY_MS);

/**
 * What's likely in the kitchen: each product's latest purchase, if it's fresh and still within its fridge life
 * (up to three days past, as Use soon) and not used or thrown out, or keeps and was bought in the last 60 days.
 * Not what's on the list now.
 */
export function kitchen(today = dayKey(new Date())): InKitchen[] {
  const since = dayKey(new Date(Date.parse(`${today}T12:00:00`) - 400 * DAY_MS));
  const rows = getDb().prepare(`SELECT i.product_id AS id, t.day, i.used_at, i.frozen_at, i.thawed_at FROM shopping_trip_items i JOIN shopping_trips t ON t.id = i.trip_id
    WHERE i.product_id IS NOT NULL AND (i.price_cents IS NULL OR i.price_cents > 0) AND t.day >= ? AND t.day <= ? ORDER BY t.day, i.id`)
    .all(since, today) as { id: number; day: string; used_at: string | null; frozen_at: string | null; thawed_at: string | null }[];
  const latest = new Map<number, { day: string; used: boolean }>();
  // In the freezer (family/use-soon.ts): there however long ago it was bought, until it's taken out.
  const frozen = new Set<number>();
  for (const r of rows) {
    if (r.frozen_at && !r.used_at) {
      if (r.thawed_at) latest.set(r.id, { day: dayKey(new Date(Date.parse(`${r.thawed_at}T12:00:00`) - Math.max(0, (getProduct(r.id)?.keepsDays ?? THAWED_KEEPS) - THAWED_KEEPS) * DAY_MS)), used: false });
      else frozen.add(r.id);
      continue;
    }
    latest.set(r.id, { day: r.day, used: r.used_at !== null });
  }
  const listed = new Set(listItems().map((i) => findProduct(i.name)?.id).filter((x): x is number => x !== undefined));
  const out: InKitchen[] = [];
  for (const [id, l] of latest) {
    if (listed.has(id) || l.used) continue;
    const p = getProduct(id);
    if (!p || p.category === 'household' || p.category === 'personal' || p.category === 'other') continue;
    const age = between(l.day, today);
    if (p.keepsDays) {
      const daysLeft = p.keepsDays - age;
      if (daysLeft > -3) out.push({ product: p, daysLeft });
    } else if (age <= 60) {
      out.push({ product: p, daysLeft: null });
    }
  }
  for (const id of frozen) {
    if (listed.has(id) || out.some((k) => k.product.id === id)) continue;
    const p = getProduct(id);
    if (p) out.push({ product: p, daysLeft: null, frozen: true });
  }
  return out;
}

/** Dishes the family likes: how far back "made" counts, how often makes a favourite, and the days before it comes back. */
export const FAVOURITE = { days: 180, often: 2, rest: 3 } as const;

export interface Made { times: number; last: string }

/** Each dish made in the last half year: how many times, and the last day. */
export function madeLately(today = dayKey(new Date())): Map<string, Made> {
  const since = dayKey(new Date(Date.parse(`${today}T12:00:00`) - FAVOURITE.days * DAY_MS));
  const rows = getDb().prepare('SELECT recipe_id AS id, COUNT(*) AS n, MAX(day) AS last FROM dinner_made WHERE day >= ? AND day <= ? GROUP BY recipe_id')
    .all(since, today) as { id: string; n: number; last: string }[];
  return new Map(rows.map((r) => [r.id, { times: r.n, last: r.last }]));
}

/** "We made it": kept once a dish a day. Its id, to undo it. */
export function markMade(recipeId: string, userId: number | null, today = dayKey(new Date())): number {
  if (!allRecipes().some((r) => r.id === recipeId)) throw new ShoppingError('That dish isn’t known.');
  const db = getDb();
  db.prepare('INSERT OR IGNORE INTO dinner_made (recipe_id, day, made_by) VALUES (?, ?, ?)').run(recipeId, today, userId);
  const id = (db.prepare('SELECT id FROM dinner_made WHERE recipe_id = ? AND day = ?').get(recipeId, today) as { id: number }).id;
  emitShopping();
  return id;
}

/** Undo "We made it". */
export function unmarkMade(id: number): void {
  if (!getDb().prepare('DELETE FROM dinner_made WHERE id = ?').run(id).changes) throw new ShoppingError('That isn’t known.');
  emitShopping();
}

/** Today's "We made it"s, by dish: their ids, to undo. */
export function madeToday(today = dayKey(new Date())): Map<string, number> {
  const rows = getDb().prepare('SELECT id, recipe_id FROM dinner_made WHERE day = ?').all(today) as { id: number; recipe_id: string }[];
  return new Map(rows.map((r) => [r.recipe_id, r.id]));
}

export interface DinnerIdea {
  recipe: Recipe;
  /** What it uses from the kitchen, needed soonest first. */
  uses: InKitchen[];
  /** What it still needs: the first of each missing group. */
  missing: string[];
  /** Of those, what's on the shopping list already (the recipe's word). */
  onList: string[];
  score: number;
  /** Times the family made it in the last half year; a favourite at FAVOURITE.often. */
  made: number;
  favourite: boolean;
}

/**
 * Dishes that use what's in the kitchen, best first: fresh food due soon counts most, then other fresh food,
 * then what keeps; each thing missing counts against it. The family's favourites come first, but one place is
 * kept for a dish using what needs eating in the next two days. A dish needs at least one fresh thing from the
 * kitchen, and half of what it needs; a favourite, just one thing.
 */
export function dinnerIdeas(today = dayKey(new Date()), limit = 3, have: InKitchen[] = kitchen(today), made: Map<string, Made> = madeLately(today),
  { keepToday = false }: { keepToday?: boolean } = {}): DinnerIdea[] {
  const ideas: DinnerIdea[] = [];
  const listed = listItems().map((i) => sameKey(i.name));
  const listedProducts = listItems().map((i) => findProduct(i.name)?.slug).filter((x): x is string => !!x);
  const onTheList = (group: string[]) => group.some((w) => listed.some((k) => isIngredient(k, w)) || listedProducts.some((s) => isIngredient(s, w)));
  for (const recipe of allRecipes()) {
    const m = made.get(recipe.id);
    // Made in the last few days: not suggested yet. Made today stays on the card (keepToday), so it can be undone.
    if (m && between(m.last, today) < FAVOURITE.rest && !(keepToday && m.last === today)) continue;
    const favourite = (m?.times ?? 0) >= FAVOURITE.often || isOwnKey(recipe.id);
    const uses: InKitchen[] = [];
    const missing: string[] = [];
    const onList: string[] = [];
    for (const group of recipe.needs) {
      const found = have.filter((k) => group.some((w) => isIngredient(k.product.slug, w)))
        .sort((a, b) => (a.daysLeft ?? 999) - (b.daysLeft ?? 999))[0];
      if (found) uses.push(found);
      else { missing.push(group[0]); if (onTheList(group)) onList.push(group[0]); }
    }
    const fresh = uses.filter((u) => u.daysLeft !== null);
    if (favourite ? !uses.length : !fresh.length || uses.length * 2 < recipe.needs.length) continue;
    // Among favourites, the more it's made the better; a dish made once counts a little.
    // A family recipe not made yet counts as made twice: a favourite from the start.
    const liked = favourite ? Math.min(m?.times ?? FAVOURITE.often, 6) : m ? 1 : 0;
    const score = uses.reduce((s, u) => s + (u.daysLeft === null ? 1 : u.daysLeft <= 2 ? 4 : 2), 0) - missing.length * 1.5 + liked;
    ideas.push({ recipe, uses: [...new Map(uses.map((u) => [u.product.id, u])).values()].sort((a, b) => (a.daysLeft ?? 999) - (b.daysLeft ?? 999)), missing, onList, score, made: m?.times ?? 0, favourite });
  }
  const sorted = ideas.sort((a, b) => Number(b.favourite) - Number(a.favourite) || b.score - a.score);
  const top = sorted.slice(0, limit);
  // Favourites come first, but what needs eating in the next two days keeps a place: the best dish that uses it.
  const due = (d: DinnerIdea) => d.uses.some((u) => u.daysLeft !== null && u.daysLeft <= 2);
  if (limit > 1 && top.length === limit && !top.some(due)) {
    const rescue = sorted.slice(limit).filter(due).sort((a, b) => b.score - a.score)[0];
    if (rescue) top[limit - 1] = rescue;
  }
  return top;
}

// ── Asked by voice and in Chat ──────────────────────────────────

/** "What's for dinner?", 今晚食咩好？, 今晚吃什么？, "tối nay ăn gì?": the language asked in, or null. */
export function readDinnerAsk(text: string): Lang | null {
  const t = text.trim().replace(/[\s。.!！?？]+$/u, '');
  if (!t || t.length > 80) return null;
  const lang = langOf(t);
  if (lang === 'en') {
    const s = t.replace(/^(?:(?:hey|ok|okay)\s+)?(?:homehub[,\s]+)?(?:please\s+)?/i, '');
    return /^what(?:'s|’s|\s+is|\s+(?:should|shall|can|could)\s+(?:we|i)\s+(?:have|make|cook|eat))\s+(?:for\s+)?(?:dinner|supper)(?:\s+tonight)?$/i.test(s)
      || /^what\s+(?:should|shall|can|could)\s+(?:we|i)\s+(?:make|cook)(?:\s+(?:tonight|today))?$/i.test(s)
      || /^(?:any\s+)?(?:dinner|supper)\s+ideas?(?:\s+for\s+tonight)?$/i.test(s)
      ? lang : null;
  }
  if (lang === 'vi') {
    const s = t.replace(/\s+(?:vậy|thế|nhỉ|hả|ạ)$/iu, '');
    return /^(?:tối\s+nay|bữa\s+tối(?:\s+nay)?)\s+(?:ăn|nấu|làm)\s+(?:gì|món\s+gì)(?:\s+(?:đây|ngon))?$/iu.test(s)
      || /^(?:nên|có\s+thể)\s+nấu\s+(?:gì|món\s+gì)\s+(?:tối\s+nay|bữa\s+tối)$/iu.test(s)
      ? lang : null;
  }
  const s = t.replace(/\s+/gu, '');
  return /^(?:今晚|今日晚餐|今天晚上|今晚夜|晚餐|晚饭|晚飯)(?:應該|应该|可以)?(?:食|吃|煮|做)(?:咩|乜嘢|乜|什麼|什么|啲咩)(?:餸|菜|好|好呢|好呀)?(?:呀|啊|呢|好)?$/u.test(s)
    ? lang : null;
}

export function runDinnerAsk(lang: Lang, today = dayKey(new Date())): ShoppingAnswer {
  const ideas = dinnerIdeas(today, 2);
  if (!ideas.length) return { response: say('shopping.dinner_none', lang), actions: [], lang };
  const dish = (r: Recipe) => (lang === 'en' ? r.en : r[lang as 'yue' | 'zh' | 'vi']);
  const item = (k: InKitchen) => { const n = nameIn(k.product, lang); return lang === 'en' && /^[\x00-\x7f]+$/.test(n) ? n.toLowerCase() : n; };
  const [first, second] = ideas;
  const parts = [say(first.favourite ? 'shopping.dinner_favourite' : 'shopping.dinner', lang, { dish: dish(first.recipe), items: first.uses.slice(0, 3).map(item) })];
  // What it still needs, named as a known product in the language asked; in English, the recipe's word.
  const needs = first.missing.map((w) => { const p = findProduct(w); return p ? item({ product: p, daysLeft: null }) : lang === 'en' ? w : null; })
    .filter((n): n is string => !!n);
  if (needs.length) parts.push(say('shopping.dinner_needs', lang, { items: needs }));
  // What it uses from the freezer needs taking out first.
  const frozen = first.uses.slice(0, 3).filter((u) => u.frozen).map(item);
  if (frozen.length) parts.push(say('shopping.dinner_thaw', lang, { items: frozen }));
  if (second) parts.push(say('shopping.dinner_or', lang, { dish: dish(second.recipe) }));
  return { response: parts.join(lang === 'yue' || lang === 'zh' ? '' : ' '), actions: [], lang };
}

/** heard: the language a voice speaker heard, which decides between Cantonese and Mandarin. */
export function runDinnerCommand(text: string, heard?: Lang | null): ShoppingAnswer | null {
  const lang = readDinnerAsk(text);
  return lang ? runDinnerAsk(asHeard(lang, heard)) : null;
}
