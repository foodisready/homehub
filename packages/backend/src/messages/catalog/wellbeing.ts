/**
 * Well-being's one question a day (body/daily.ts, docs/WELLBEING_PLAN.md part 2): the questions, their answers,
 * the foods they offer (body/nutrition.ts) and what HomeHub says back. The app shows the English; a speaker
 * says them in the person's language. Replies say nothing private: no weight, goal or target.
 */
import type { Entry } from './entry';

export const wellbeing = {
  // The questions.
  'wellbeing.q.protein_breakfast': {
    en: 'Protein at breakfast today?', yue: '今朝早餐有冇食蛋白質？', zh: '今天早餐有吃蛋白质吗？', vi: 'Sáng nay bữa sáng có ăn chất đạm không?',
  },
  'wellbeing.q.protein_lunch': {
    en: 'Protein with lunch yesterday?', yue: '琴日午餐有冇食蛋白質？', zh: '昨天午餐有吃蛋白质吗？', vi: 'Hôm qua bữa trưa có ăn chất đạm không?',
  },
  'wellbeing.q.protein_dinner': {
    en: 'Protein with dinner last night?', yue: '琴晚晚餐有冇食蛋白質？', zh: '昨晚晚餐有吃蛋白质吗？', vi: 'Tối qua bữa tối có ăn chất đạm không?',
  },
  'wellbeing.q.water': {
    en: 'How many glasses of water yesterday?', yue: '琴日飲咗幾多杯水？', zh: '昨天喝了几杯水？', vi: 'Hôm qua uống mấy ly nước?',
  },
  'wellbeing.q.movement': {
    en: 'Walking, tai chi or sport yesterday: how long?', yue: '琴日有冇行路、打太極或者做運動？做咗幾耐？',
    zh: '昨天有没有走路、打太极或运动？多久？', vi: 'Hôm qua có đi bộ, tập thái cực quyền hay chơi thể thao không? Bao lâu?',
  },
  'wellbeing.q.activity': {
    en: 'What did you do yesterday?', yue: '琴日做咗啲咩運動？', zh: '昨天做了什么运动？', vi: 'Hôm qua bạn đã vận động gì?',
  },
  'wellbeing.hint.activity': {
    en: 'Tap everything you did.', yue: '做咗嘅都撳埋。', zh: '做过的都点上。', vi: 'Chạm vào mọi thứ bạn đã làm.',
  },
  'wellbeing.act.walk': { en: 'Walk', yue: '行路', zh: '走路', vi: 'Đi bộ' },
  'wellbeing.act.stretch': { en: 'Stretching', yue: '拉筋', zh: '拉伸', vi: 'Giãn cơ' },
  'wellbeing.act.taichi': { en: 'Tai chi', yue: '太極', zh: '太极', vi: 'Thái cực quyền' },
  'wellbeing.act.strength': { en: 'Strength', yue: '肌力運動', zh: '力量训练', vi: 'Tập sức mạnh' },
  'wellbeing.act.sport': { en: 'Sport or dancing', yue: '運動或者跳舞', zh: '运动或跳舞', vi: 'Thể thao hoặc khiêu vũ' },
  'wellbeing.act.rest': { en: 'Rest day', yue: '休息日', zh: '休息日', vi: 'Ngày nghỉ' },
  'wellbeing.act.how_long': {
    en: '{what}: how long?', yue: '{what}：做咗幾耐？', zh: '{what}：做了多久？', vi: '{what}: bao lâu?', params: ['what'],
  },
  'wellbeing.q.strength': {
    en: 'Any strength exercise yesterday?', yue: '琴日有冇做肌力運動？', zh: '昨天有做力量训练吗？', vi: 'Hôm qua có tập sức mạnh không?',
  },
  'wellbeing.q.balance': {
    en: 'Any balance practice yesterday? Tai chi counts.', yue: '琴日有冇練平衡？打太極都計。', zh: '昨天有练平衡吗？打太极也算。',
    vi: 'Hôm qua có tập thăng bằng không? Thái cực quyền cũng tính.',
  },
  'wellbeing.q.veg': {
    en: 'How many servings of fruit and vegetables yesterday?', yue: '琴日食咗幾多份蔬菜同生果？', zh: '昨天吃了几份蔬菜和水果？',
    vi: 'Hôm qua ăn mấy phần rau và trái cây?',
  },
  'wellbeing.q.sleep': { en: 'How did you sleep?', yue: '琴晚瞓成點？', zh: '昨晚睡得怎么样？', vi: 'Tối qua ngủ thế nào?' },
  'wellbeing.q.sugary': {
    en: 'Any soda, juice or sweet coffee yesterday?', yue: '琴日有冇飲汽水、果汁或者甜咖啡？', zh: '昨天有喝汽水、果汁或甜咖啡吗？',
    vi: 'Hôm qua có uống nước ngọt, nước ép hay cà phê ngọt không?',
  },
  'wellbeing.q.fibre': {
    en: 'Beans, oats, berries or whole grains yesterday?', yue: '琴日有冇食豆、燕麥、莓或者全穀物？', zh: '昨天有吃豆类、燕麦、莓果或全谷物吗？',
    vi: 'Hôm qua có ăn đậu, yến mạch, quả mọng hay ngũ cốc nguyên hạt không?',
  },
  'wellbeing.q.alcohol': {
    en: 'Any drinks with alcohol yesterday?', yue: '琴日有冇飲酒？', zh: '昨天有喝酒吗？', vi: 'Hôm qua có uống rượu bia không?',
  },
  'wellbeing.q.stress': {
    en: 'How stressed have you been this week, 1 to 5?', yue: '呢個星期壓力有幾大？1到5。', zh: '这周压力有多大？1到5。',
    vi: 'Tuần này căng thẳng mức nào, từ 1 đến 5?',
  },
  'wellbeing.q.energy': {
    en: 'How’s your energy today, 1 to 5?', yue: '今日精神點？1到5。', zh: '今天精神怎么样？1到5。', vi: 'Hôm nay năng lượng thế nào, từ 1 đến 5?',
  },

  // Filling in a day by hand (body/daily.ts fillDayFor): the same questions, about whichever day is open.
  'wellbeing.fill.protein_breakfast': { en: 'Protein at breakfast?', yue: '早餐有冇食蛋白質？', zh: '早餐有吃蛋白质吗？', vi: 'Bữa sáng có ăn chất đạm không?' },
  'wellbeing.fill.protein_lunch': { en: 'Protein at lunch?', yue: '午餐有冇食蛋白質？', zh: '午餐有吃蛋白质吗？', vi: 'Bữa trưa có ăn chất đạm không?' },
  'wellbeing.fill.protein_dinner': { en: 'Protein at dinner?', yue: '晚餐有冇食蛋白質？', zh: '晚餐有吃蛋白质吗？', vi: 'Bữa tối có ăn chất đạm không?' },
  'wellbeing.fill.water': { en: 'Glasses of water?', yue: '飲咗幾多杯水？', zh: '喝了几杯水？', vi: 'Uống mấy ly nước?' },
  'wellbeing.fill.movement': {
    en: 'Walking, tai chi or sport: how long?', yue: '行路、打太極或者運動：做咗幾耐？', zh: '走路、打太极或运动：多久？',
    vi: 'Đi bộ, thái cực quyền hay thể thao: bao lâu?',
  },
  'wellbeing.fill.strength': { en: 'Any strength exercise?', yue: '有冇做肌力運動？', zh: '有做力量训练吗？', vi: 'Có tập sức mạnh không?' },
  'wellbeing.fill.balance': {
    en: 'Any balance practice? Tai chi counts.', yue: '有冇練平衡？打太極都計。', zh: '有练平衡吗？打太极也算。', vi: 'Có tập thăng bằng không? Thái cực quyền cũng tính.',
  },
  'wellbeing.fill.veg': { en: 'Servings of fruit and vegetables?', yue: '食咗幾多份蔬菜同生果？', zh: '吃了几份蔬菜和水果？', vi: 'Ăn mấy phần rau và trái cây?' },
  'wellbeing.fill.sleep': { en: 'How did you sleep the night before?', yue: '前一晚瞓成點？', zh: '前一晚睡得怎么样？', vi: 'Đêm hôm trước ngủ thế nào?' },
  'wellbeing.fill.sugary': {
    en: 'Any soda, juice or sweet coffee?', yue: '有冇飲汽水、果汁或者甜咖啡？', zh: '有喝汽水、果汁或甜咖啡吗？', vi: 'Có uống nước ngọt, nước ép hay cà phê ngọt không?',
  },
  'wellbeing.fill.fibre': {
    en: 'Beans, oats, berries or whole grains?', yue: '有冇食豆、燕麥、莓或者全穀物？', zh: '有吃豆类、燕麦、莓果或全谷物吗？',
    vi: 'Có ăn đậu, yến mạch, quả mọng hay ngũ cốc nguyên hạt không?',
  },
  'wellbeing.fill.alcohol': { en: 'Any drinks with alcohol?', yue: '有冇飲酒？', zh: '有喝酒吗？', vi: 'Có uống rượu bia không?' },
  'wellbeing.fill.energy': { en: 'Energy that day, 1 to 5?', yue: '嗰日精神點？1到5。', zh: '那天精神怎么样？1到5。', vi: 'Hôm đó năng lượng thế nào, từ 1 đến 5?' },

  // What one counts as, under the question (body/daily.ts questionView), by topic.
  'wellbeing.hint.protein': {
    en: 'Tap what was in it, then how much. A mixed dish counts by what’s in it: shrimp with leek is seafood; congee with a few slices of pork is meat, a little.',
    yue: '撳返食咗嘅嘢，再揀份量。混合嘅餸就睇入面有乜：韭黃炒蝦係海鮮；有幾片豬肉嘅粥係肉，少少。',
    zh: '点选吃了的，再选分量。混合的菜看里面有什么：韭黄炒虾是海鲜；有几片猪肉的粥是肉，少量。',
    vi: 'Chọn những gì đã ăn, rồi chọn bao nhiêu. Món trộn thì tính theo thứ bên trong: tôm xào hẹ là hải sản; cháo có vài lát thịt heo là thịt, ít.',
  },
  'wellbeing.hint.water': {
    en: 'A glass is 8 oz (250 ml): a 16.9 oz bottle is 2. Tea, coffee, milk and soup count, and a big bowl of soup or congee is 1 to 2.',
    yue: '一杯即係250毫升（8安士）：一支500毫升嘅水係兩杯。茶、咖啡、奶同湯都計，一大碗湯或者粥係一至兩杯。',
    zh: '一杯是250毫升（8盎司）：一瓶500毫升的水是两杯。茶、咖啡、奶和汤都算，一大碗汤或粥算一到两杯。',
    vi: 'Một ly là 250 ml (8 oz): chai 500 ml là 2 ly. Trà, cà phê, sữa và canh đều tính; một tô canh hay cháo lớn là 1 đến 2 ly.',
  },
  'wellbeing.hint.veg': {
    en: 'A bowl of stir-fried greens (choy sum, gai lan, leek) is 2. A side salad is 1. An apple, orange or banana is 1. Herbs and green onion don’t count.',
    yue: '一碗炒菜（菜心、芥蘭、韭菜）係兩份。一碟沙律係一份。一個蘋果、橙或者香蕉係一份。香草同葱唔計。',
    zh: '一碗炒青菜（菜心、芥蓝、韭菜）是两份。一小份沙拉是一份。一个苹果、橙子或香蕉是一份。香草和葱不算。',
    vi: 'Một tô rau xào (cải ngọt, cải làn, hẹ) là 2. Một đĩa salad nhỏ là 1. Một quả táo, cam hay chuối là 1. Rau thơm và hành lá không tính.',
  },
  'wellbeing.hint.movement': {
    en: 'Anything that makes you breathe a little harder: brisk walking, tai chi, cycling, dancing or sport. Add up the day: two 15-minute walks is 30.',
    yue: '令你呼吸急少少嘅都計：快行、打太極、踩單車、跳舞或者運動。成日加埋：行兩次十五分鐘即係三十分鐘。',
    zh: '让你呼吸稍快的都算：快走、打太极、骑车、跳舞或运动。全天加起来：走两次十五分钟就是三十分钟。',
    vi: 'Bất cứ gì làm bạn thở nhanh hơn một chút: đi bộ nhanh, thái cực quyền, đạp xe, khiêu vũ hay thể thao. Cộng cả ngày: hai lần đi bộ 15 phút là 30.',
  },
  'wellbeing.hint.strength': {
    en: 'Weights, resistance bands, push-ups, squats, or carrying heavy shopping.', yue: '舉重、拉力帶、掌上壓、深蹲，或者搬重嘢。',
    zh: '举重、弹力带、俯卧撑、深蹲，或搬重物。', vi: 'Tạ, dây kháng lực, hít đất, squat, hoặc xách đồ nặng.',
  },
  'wellbeing.hint.balance': {
    en: 'Tai chi, standing on one leg, or walking heel to toe.', yue: '打太極、單腳企，或者腳跟貼腳尖咁行。', zh: '打太极、单脚站，或脚跟贴脚尖走路。',
    vi: 'Thái cực quyền, đứng một chân, hoặc đi gót chạm mũi.',
  },
  'wellbeing.hint.sleep': {
    en: 'Well: you woke up rested (most adults need 7–9 hours). OK: you got by, but woke once or twice or felt a bit tired. Badly: hard to fall asleep, kept waking, or under about 6 hours.',
    yue: '好好：起身覺得精神（大部分成年人要7至9個鐘）。麻麻：都夠，但醒咗一兩次或者有啲攰。唔好：好難瞓着、成晚醒，或者唔夠6個鐘左右。',
    zh: '很好：醒来觉得精神（大多数成年人需要7到9小时）。一般：还行，但醒了一两次或有点累。不好：很难入睡、一直醒，或者不到6小时左右。',
    vi: 'Ngon: thức dậy thấy khỏe (đa số người lớn cần 7–9 tiếng). Tạm: đủ, nhưng thức giấc một hai lần hoặc hơi mệt. Không ngon: khó ngủ, hay thức giấc, hoặc dưới khoảng 6 tiếng.',
  },
  'wellbeing.hint.sugary': {
    en: 'One is a can of soda, a glass of juice, a milk tea or bubble tea, a sweet coffee such as cà phê sữa đá, or sweetened soy milk.',
    yue: '一杯即係：一罐汽水、一杯果汁、一杯奶茶或者珍珠奶茶、一杯甜咖啡（例如越南冰奶啡），或者一杯甜豆漿。',
    zh: '一杯是：一罐汽水、一杯果汁、一杯奶茶或珍珠奶茶、一杯甜咖啡（例如越南冰奶咖啡），或一杯甜豆浆。',
    vi: 'Một ly là: một lon nước ngọt, một ly nước ép, một ly trà sữa, một ly cà phê ngọt như cà phê sữa đá, hoặc một ly sữa đậu nành có đường.',
  },
  'wellbeing.hint.alcohol': {
    en: 'One drink: a 12 oz beer (355 ml), a 5 oz glass of wine (150 ml), or a 1.5 oz shot (45 ml).',
    yue: '一杯即係：一罐啤酒（355毫升）、一杯紅酒（150毫升）或者一杯烈酒（45毫升）。',
    zh: '一杯是：一罐啤酒（355毫升）、一杯葡萄酒（150毫升）或一小杯烈酒（45毫升）。',
    vi: 'Một ly là: một lon bia (355 ml), một ly rượu vang (150 ml) hoặc một ly rượu mạnh (45 ml).',
  },

  // Answers.
  'wellbeing.a.not_really': { en: 'Not really', yue: '冇乜', zh: '没怎么吃', vi: 'Không hẳn' },
  'wellbeing.a.yes': { en: 'Yes', yue: '有', zh: '有', vi: 'Có' },
  'wellbeing.a.no': { en: 'No', yue: '冇', zh: '没有', vi: 'Không' },
  'wellbeing.a.none': { en: 'None', yue: '冇', zh: '没有', vi: 'Không' },
  'wellbeing.a.well': { en: 'Well', yue: '好好', zh: '很好', vi: 'Ngon' },
  'wellbeing.a.ok': { en: 'OK', yue: '麻麻', zh: '一般', vi: 'Tạm' },
  'wellbeing.a.badly': { en: 'Badly', yue: '唔好', zh: '不好', vi: 'Không ngon' },

  // Foods (body/nutrition.ts).
  'wellbeing.food.egg': { en: 'Eggs', yue: '雞蛋', zh: '鸡蛋', vi: 'Trứng' },
  'wellbeing.food.yogurt': { en: 'Yogurt', yue: '乳酪', zh: '酸奶', vi: 'Sữa chua' },
  'wellbeing.food.tofu': { en: 'Tofu', yue: '豆腐', zh: '豆腐', vi: 'Đậu hũ' },
  'wellbeing.food.milk': { en: 'Milk or soy milk', yue: '牛奶或者豆漿', zh: '牛奶或豆浆', vi: 'Sữa hoặc sữa đậu nành' },
  'wellbeing.food.fish': { en: 'Fish, shrimp or seafood', yue: '魚、蝦或者海鮮', zh: '鱼、虾或海鲜', vi: 'Cá, tôm hoặc hải sản' },
  'wellbeing.food.chicken': { en: 'Chicken', yue: '雞肉', zh: '鸡肉', vi: 'Thịt gà' },
  'wellbeing.food.meat': { en: 'Meat: pork, beef, lamb, duck', yue: '肉：豬、牛、羊、鴨', zh: '肉：猪、牛、羊、鸭', vi: 'Thịt: heo, bò, cừu, vịt' },
  'wellbeing.food.beans': { en: 'Beans or lentils', yue: '豆類', zh: '豆类', vi: 'Đậu' },
  'wellbeing.food.cheese': { en: 'Cheese', yue: '芝士', zh: '奶酪', vi: 'Phô mai' },
  'wellbeing.food.nuts': { en: 'Nuts or seeds', yue: '果仁', zh: '坚果', vi: 'Các loại hạt' },
  'wellbeing.food.shake': { en: 'Protein shake', yue: '蛋白粉飲品', zh: '蛋白粉饮品', vi: 'Sữa protein' },
  'wellbeing.food.cha_lua': { en: 'Chả lụa', yue: '越南扎肉', zh: '越南扎肉', vi: 'Chả lụa' },
  'wellbeing.food.oats': { en: 'Oats or oatmeal', yue: '燕麥', zh: '燕麦', vi: 'Yến mạch' },
  'wellbeing.food.rice': { en: 'Rice or noodles', yue: '飯或者粉麵', zh: '米饭或面条', vi: 'Cơm, phở hoặc bún' },
  'wellbeing.food.berries': { en: 'Berries', yue: '莓', zh: '莓果', vi: 'Quả mọng' },
  'wellbeing.food.grains': { en: 'Whole grains', yue: '全穀物', zh: '全谷物', vi: 'Ngũ cốc nguyên hạt' },
  // Each point of the 1-to-5 questions in words (body/daily.ts choicesFor): which end is good differs.
  'wellbeing.scale.energy.one': { en: 'Very low', yue: '好冇精神', zh: '很没精神', vi: 'Rất mệt' },
  'wellbeing.scale.energy.two': { en: 'Low', yue: '冇乜精神', zh: '没什么精神', vi: 'Hơi mệt' },
  'wellbeing.scale.energy.three': { en: 'OK', yue: '一般', zh: '一般', vi: 'Bình thường' },
  'wellbeing.scale.energy.four': { en: 'Good', yue: '幾好', zh: '不错', vi: 'Khỏe' },
  'wellbeing.scale.energy.five': { en: 'Great', yue: '好有精神', zh: '精神很好', vi: 'Rất khỏe' },
  'wellbeing.scale.stress.one': { en: 'None', yue: '冇壓力', zh: '没有压力', vi: 'Không có' },
  'wellbeing.scale.stress.two': { en: 'A little', yue: '少少', zh: '一点点', vi: 'Một chút' },
  'wellbeing.scale.stress.three': { en: 'Some', yue: '有啲', zh: '有一些', vi: 'Vừa phải' },
  'wellbeing.scale.stress.four': { en: 'A lot', yue: '幾大', zh: '挺大', vi: 'Nhiều' },
  'wellbeing.scale.stress.five': { en: 'Too much', yue: '好大', zh: '很大', vi: 'Quá nhiều' },
  'wellbeing.r.protein_short': { en: 'about {g} g', yue: '大約{g}克', zh: '大约{g}克', vi: 'khoảng {g} g', params: ['g'] },
  // A food's portion when it wasn't one serving (body/daily.ts answerText): "Pork or beef (a little)".
  'wellbeing.size.small': { en: 'a little', yue: '少少', zh: '少量', vi: 'ít' },
  'wellbeing.size.large': { en: 'a lot', yue: '大份', zh: '大份', vi: 'nhiều' },
  // One serving of each food, on its button (body/daily.ts choicesFor): what its grams of protein are for.
  'wellbeing.serving.egg': { en: '2 eggs', yue: '兩隻', zh: '两个', vi: '2 quả' },
  'wellbeing.serving.yogurt': { en: '¾ cup', yue: '¾杯', zh: '¾杯', vi: '¾ cốc' },
  'wellbeing.serving.tofu': { en: '½ cup, about 100 g', yue: '半杯，約100克', zh: '半杯，约100克', vi: '½ cốc, khoảng 100 g' },
  'wellbeing.serving.milk': { en: '1 cup, 8 oz', yue: '一杯，250毫升', zh: '一杯，250毫升', vi: '1 ly, 250 ml' },
  'wellbeing.serving.fish': { en: 'palm-sized piece', yue: '手掌咁大一件', zh: '手掌大小一块', vi: 'miếng cỡ lòng bàn tay' },
  'wellbeing.serving.chicken': { en: 'palm-sized piece', yue: '手掌咁大一件', zh: '手掌大小一块', vi: 'miếng cỡ lòng bàn tay' },
  'wellbeing.serving.meat': { en: 'palm-sized piece', yue: '手掌咁大一件', zh: '手掌大小一块', vi: 'miếng cỡ lòng bàn tay' },
  'wellbeing.serving.beans': { en: '½ cup cooked', yue: '半杯（煮熟）', zh: '半杯（煮熟）', vi: '½ cốc đã nấu' },
  'wellbeing.serving.cheese': { en: '1 slice, 1 oz', yue: '一片', zh: '一片', vi: '1 lát' },
  'wellbeing.serving.nuts': { en: 'small handful, 2 tbsp seeds', yue: '一小把，或者兩湯匙籽', zh: '一小把，或两汤匙籽', vi: 'một nắm nhỏ, 2 thìa hạt' },
  'wellbeing.serving.shake': { en: '1 scoop or bottle', yue: '一匙或者一支', zh: '一勺或一瓶', vi: '1 muỗng hoặc 1 chai' },
  'wellbeing.serving.cha_lua': { en: '2–3 slices', yue: '兩三片', zh: '两三片', vi: '2–3 lát' },
  'wellbeing.serving.oats': { en: '½ cup dry', yue: '半杯（乾）', zh: '半杯（干）', vi: '½ cốc khô' },
  'wellbeing.serving.rice': { en: '1 bowl', yue: '一碗', zh: '一碗', vi: '1 bát' },
  'wellbeing.serving.berries': { en: '½ cup', yue: '半杯', zh: '半杯', vi: '½ cốc' },
  'wellbeing.serving.grains': { en: '½ cup brown rice, or a slice of bread', yue: '半杯糙米，或者一片麥包', zh: '半杯糙米，或一片全麦面包', vi: '½ cốc gạo lứt, hoặc 1 lát bánh mì' },

  // On a speaker (body/speaker-ask.ts): the person's name first, so they know it's for them.
  'wellbeing.ask.named': {
    en: '{name}, {question}', yue: '{name}，{question}', zh: '{name}，{question}', vi: '{name} ơi, {question}',
    params: ['name', 'question'], note: 'question: one of wellbeing.q.*',
  },
  'wellbeing.r.not_me': { en: 'Sorry, my mistake.', yue: '唔好意思，搞錯咗。', zh: '不好意思，弄错了。', vi: 'Xin lỗi, tôi nhầm rồi.' },

  // What HomeHub says back.
  'wellbeing.r.thanks': { en: 'Thanks, noted.', yue: '多謝，記低咗。', zh: '谢谢，记下了。', vi: 'Cảm ơn, đã ghi lại.' },
  'wellbeing.r.skipped': { en: 'OK, no more questions today.', yue: '好，今日唔再問。', zh: '好，今天不再问了。', vi: 'Được, hôm nay không hỏi nữa.' },
  'wellbeing.r.protein': {
    en: 'About {g} g of protein.', yue: '大約{g}克蛋白質。', zh: '大约{g}克蛋白质。', vi: 'Khoảng {g} g chất đạm.', params: ['g'],
  },
  'wellbeing.r.on_target': { en: 'That’s on target. Nice!', yue: '達標，好叻！', zh: '达标了，真棒！', vi: 'Đạt mục tiêu, giỏi lắm!' },
  'wellbeing.r.meal_aim': {
    en: 'Your meals aim for {lo}–{hi} g.', yue: '你每餐目標係{lo}至{hi}克。', zh: '你每餐的目标是{lo}到{hi}克。',
    vi: 'Mục tiêu mỗi bữa của bạn là {lo}–{hi} g.', params: ['lo', 'hi'],
  },
  'wellbeing.r.aim': {
    en: 'Your aim is {lo} or more.', yue: '你嘅目標係{lo}或以上。', zh: '你的目标是{lo}或以上。', vi: 'Mục tiêu của bạn là {lo} trở lên.', params: ['lo'],
  },
  'wellbeing.r.minutes_week': {
    en: '{n} minutes this week so far.', yue: '呢個星期到而家{n}分鐘。', zh: '这周到现在{n}分钟。', vi: 'Tuần này đến giờ {n} phút.', params: ['n'],
  },
  'wellbeing.r.strength_week': {
    en: '{n} of {of} strength days this week.', yue: '呢個星期{of}日肌力運動做咗{n}日。', zh: '这周{of}天力量训练做了{n}天。',
    vi: '{n} trên {of} ngày tập sức mạnh tuần này.', params: ['n', 'of'],
  },
  'wellbeing.r.rest': {
    en: 'A rest day. Rest is part of getting stronger.', yue: '休息日。休息都係變強嘅一部分。', zh: '休息日。休息也是变强的一部分。',
    vi: 'Ngày nghỉ. Nghỉ ngơi cũng giúp bạn khỏe hơn.',
  },
  'wellbeing.r.days_week': {
    en: '{n} of {of} days this week.', yue: '呢個星期{of}日入面做咗{n}日。', zh: '这周{of}天里做了{n}天。', vi: '{n} trên {of} ngày tuần này.', params: ['n', 'of'],
  },
  'wellbeing.r.sleep_enough': {
    en: 'About what’s suggested for your age ({lo}–{hi} hours).', yue: '差唔多係你呢個年紀建議嘅（{lo}至{hi}個鐘）。',
    zh: '差不多是你这个年龄建议的（{lo}到{hi}小时）。', vi: 'Khoảng mức gợi ý cho tuổi của bạn ({lo}–{hi} tiếng).', params: ['lo', 'hi'],
  },
  'wellbeing.r.sleep_aim': {
    en: '{lo}–{hi} hours is what’s suggested for your age.', yue: '你呢個年紀建議瞓{lo}至{hi}個鐘。',
    zh: '你这个年龄建议睡{lo}到{hi}小时。', vi: 'Tuổi của bạn nên ngủ {lo}–{hi} tiếng.', params: ['lo', 'hi'],
  },
  'wellbeing.r.none_good': { en: 'None: good for you.', yue: '冇：好嘢。', zh: '没有：很好。', vi: 'Không có: tốt lắm.' },
  'wellbeing.r.fibre_good': { en: 'Good for your gut.', yue: '對腸胃好。', zh: '对肠胃好。', vi: 'Tốt cho đường ruột.' },

  // A push after a morning weigh-in (body/wellbeing.ts askAfterWeighIn): never the weight or a target.
  'wellbeing.push.title': { en: 'Good morning!', yue: '早晨！', zh: '早上好！', vi: 'Chào buổi sáng!' },
  'wellbeing.push.body': {
    en: 'One question for today? It takes a tap.', yue: '今日問你一條問題好嗎？撳一下就得。', zh: '今天问你一个问题好吗？点一下就行。',
    vi: 'Hôm nay trả lời một câu hỏi nhé? Chỉ cần chạm một lần.',
  },
  // "I drank a glass of water", 飲咗一杯水 in Chat or on a speaker: added to today's water (body/drank.ts).
  'wellbeing.water.added_one': {
    en: 'Noted. That’s 1 glass of water today.', yue: '記低咗。今日飲咗1杯水。', zh: '记下了。今天喝了1杯水。', vi: 'Đã ghi. Hôm nay bạn đã uống 1 ly nước.',
  },
  'wellbeing.water.added': {
    en: 'Noted. That’s {total} glasses of water today.', yue: '記低咗。今日飲咗{total}杯水。', zh: '记下了。今天喝了{total}杯水。',
    vi: 'Đã ghi. Hôm nay bạn đã uống {total} ly nước.', params: ['total'],
  },
  'wellbeing.water.no_goal': {
    en: 'Water is counted with a goal: pick one on the Body page first.',
    yue: '要有目標先記到飲水：喺「身體」頁揀一個先。',
    zh: '要有目标才能记录喝水：先在“身体”页选一个。',
    vi: 'Cần có mục tiêu mới ghi được nước uống: hãy chọn một mục tiêu trên trang Cơ thể trước.',
  },
  'wellbeing.water.not_asked': {
    en: 'Your goal doesn’t count water. You can change that on the Body page.',
    yue: '你嘅目標冇計飲水。可以喺「身體」頁改。',
    zh: '你的目标不记录喝水。可以在“身体”页更改。',
    vi: 'Mục tiêu của bạn không tính nước uống. Bạn có thể đổi trên trang Cơ thể.',
  },
  'wellbeing.water.who_unknown': {
    en: 'I don’t know whose water to count on this speaker. Pick it as your speaker on the Body page, or tap +1 glass there.',
    yue: '我唔知呢個喇叭要幫邊個記飲水。喺「身體」頁揀佢做你嘅喇叭，或者喺嗰度撳「+1 glass」。',
    zh: '我不知道这个音箱要帮谁记录喝水。在“身体”页把它选为你的音箱，或在那里点“+1 glass”。',
    vi: 'Tôi không biết ghi nước uống cho ai trên loa này. Hãy chọn loa này là loa của bạn trên trang Cơ thể, hoặc bấm "+1 glass" ở đó.',
  },
  // "For lunch I had rice with fish", 早餐食咗兩隻蛋同一碗粥 in Chat or on a speaker: asked first, saved on a yes (body/said-meal.ts).
  'wellbeing.meal.breakfast': { en: 'breakfast', yue: '早餐', zh: '早餐', vi: 'bữa sáng' },
  'wellbeing.meal.lunch': { en: 'lunch', yue: '午餐', zh: '午餐', vi: 'bữa trưa' },
  'wellbeing.meal.dinner': { en: 'dinner', yue: '晚餐', zh: '晚餐', vi: 'bữa tối' },
  'wellbeing.meal.ask': {
    en: 'Should I save {when}{meal}: {foods}, about {g} g of protein?', yue: '要唔要記低{when}{meal}：{foods}，大約{g}克蛋白質？',
    zh: '要不要记下{when}{meal}：{foods}，大约{g}克蛋白质？', vi: 'Có lưu {meal}{when} không: {foods}, khoảng {g} g chất đạm?',
    params: ['when', 'meal', 'foods', 'g'], note: 'when: wellbeing.meal.yesterday or empty; meal: one of wellbeing.meal.breakfast/lunch/dinner',
  },
  'wellbeing.meal.ask_veg': {
    en: 'Should I save {when}{meal}: {foods}, about {g} g of protein, and {n} of fruit and veg?',
    yue: '要唔要記低{when}{meal}：{foods}，大約{g}克蛋白質，同{n}份蔬果？',
    zh: '要不要记下{when}{meal}：{foods}，大约{g}克蛋白质，和{n}份蔬果？',
    vi: 'Có lưu {meal}{when} không: {foods}, khoảng {g} g chất đạm, và {n} phần rau quả?',
    params: ['when', 'meal', 'foods', 'g', 'n'], note: 'as wellbeing.meal.ask, with servings of fruit and veg',
  },
  'wellbeing.meal.yesterday': { en: 'yesterday’s ', yue: '琴日', zh: '昨天', vi: ' hôm qua' },
  'wellbeing.meal.saved': {
    en: 'Saved your {meal}.', yue: '記低咗你嘅{meal}。', zh: '记下了你的{meal}。', vi: 'Đã lưu {meal} của bạn.',
    params: ['meal'], note: 'meal: one of wellbeing.meal.breakfast/lunch/dinner',
  },
  'wellbeing.meal.who_unknown': {
    en: 'I don’t know whose meal it is on this speaker. Pick it as your speaker on the Body page, or log it there.',
    yue: '我唔知呢個喇叭要幫邊個記低呢餐。喺「身體」頁揀佢做你嘅喇叭，或者喺嗰度記低。',
    zh: '我不知道这个音箱要帮谁记录这餐。在“身体”页把它选为你的音箱，或在那里记录。',
    vi: 'Tôi không biết bữa ăn này của ai trên loa này. Hãy chọn loa này là loa của bạn trên trang Cơ thể, hoặc ghi ở đó.',
  },
  'wellbeing.meal.needs_yes': {
    en: 'Saving a meal needs a yes, and this speaker can’t listen for one. Log it on the Body page.',
    yue: '記低一餐要你答「好」，但呢個喇叭聽唔到。請喺「身體」頁記低。',
    zh: '记录一餐需要你回答“好”，但这个音箱听不到。请在“身体”页记录。',
    vi: 'Lưu bữa ăn cần bạn đồng ý, nhưng loa này không nghe được. Hãy ghi trên trang Cơ thể.',
  },
  'wellbeing.meal.no_goal': {
    en: 'Meals are counted with a goal: pick one on the Body page first.',
    yue: '要有目標先記到每餐：喺「身體」頁揀一個先。',
    zh: '要有目标才能记录每餐：先在“身体”页选一个。',
    vi: 'Cần có mục tiêu mới ghi được bữa ăn: hãy chọn một mục tiêu trên trang Cơ thể trước.',
  },
  'wellbeing.meal.not_asked': {
    en: 'Your goal doesn’t count meals. You can change that on the Body page.',
    yue: '你嘅目標冇計每餐食咩。可以喺「身體」頁改。',
    zh: '你的目标不记录每餐吃什么。可以在“身体”页更改。',
    vi: 'Mục tiêu của bạn không tính các bữa ăn. Bạn có thể đổi trên trang Cơ thể.',
  },
} as const satisfies Record<string, Entry>;
