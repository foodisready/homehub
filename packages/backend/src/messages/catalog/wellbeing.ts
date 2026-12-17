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
    en: 'A serving: 2 eggs, a palm-sized piece of meat or fish, ¾ cup of yogurt, a cup of milk, ½ cup of beans or oats (dry), or a small handful of nuts or seeds.',
    yue: '一份即係：兩隻蛋、手掌咁大嘅肉或者魚、¾杯乳酪、一杯奶、半杯豆或者燕麥（乾），或者一小把果仁。',
    zh: '一份是：两个鸡蛋、手掌大小的肉或鱼、¾杯酸奶、一杯奶、半杯豆类或燕麦（干），或一小把坚果。',
    vi: 'Một phần: 2 quả trứng, miếng thịt hoặc cá cỡ lòng bàn tay, ¾ cốc sữa chua, 1 ly sữa, ½ cốc đậu hoặc yến mạch (khô), hoặc một nắm hạt nhỏ.',
  },
  'wellbeing.hint.water': {
    en: 'A glass is 8 oz (250 ml): a 16.9 oz bottle is 2. Tea, coffee, milk and soup count.',
    yue: '一杯即係250毫升（8安士）：一支500毫升嘅水係兩杯。茶、咖啡、奶同湯都計。',
    zh: '一杯是250毫升（8盎司）：一瓶500毫升的水是两杯。茶、咖啡、奶和汤都算。',
    vi: 'Một ly là 250 ml (8 oz): chai 500 ml là 2 ly. Trà, cà phê, sữa và canh đều tính.',
  },
  'wellbeing.hint.veg': {
    en: 'A serving: a fist-sized piece of fruit, 1 cup of salad or raw leafy greens, or ½ cup of cooked vegetables or chopped fruit.',
    yue: '一份即係：拳頭咁大嘅生果、一杯沙律或者生菜葉，或者半杯煮熟嘅蔬菜或者切好嘅生果。',
    zh: '一份是：拳头大小的水果、一杯沙拉或生叶菜，或半杯煮熟的蔬菜或切好的水果。',
    vi: 'Một phần: một quả cỡ nắm tay, 1 cốc salad hoặc rau lá sống, hoặc ½ cốc rau nấu chín hay trái cây cắt nhỏ.',
  },
  'wellbeing.hint.movement': {
    en: 'Anything that makes you breathe a little harder: brisk walking, tai chi, cycling, dancing or sport.',
    yue: '令你呼吸急少少嘅都計：快行、打太極、踩單車、跳舞或者運動。', zh: '让你呼吸稍快的都算：快走、打太极、骑车、跳舞或运动。',
    vi: 'Bất cứ gì làm bạn thở nhanh hơn một chút: đi bộ nhanh, thái cực quyền, đạp xe, khiêu vũ hay thể thao.',
  },
  'wellbeing.hint.strength': {
    en: 'Weights, resistance bands, push-ups, squats, or carrying heavy shopping.', yue: '舉重、拉力帶、掌上壓、深蹲，或者搬重嘢。',
    zh: '举重、弹力带、俯卧撑、深蹲，或搬重物。', vi: 'Tạ, dây kháng lực, hít đất, squat, hoặc xách đồ nặng.',
  },
  'wellbeing.hint.balance': {
    en: 'Tai chi, standing on one leg, or walking heel to toe.', yue: '打太極、單腳企，或者腳跟貼腳尖咁行。', zh: '打太极、单脚站，或脚跟贴脚尖走路。',
    vi: 'Thái cực quyền, đứng một chân, hoặc đi gót chạm mũi.',
  },
  'wellbeing.hint.sugary': {
    en: 'One is a can of soda, a glass of juice, or a sweet coffee or bubble tea.', yue: '一杯即係：一罐汽水、一杯果汁，或者一杯甜咖啡或者珍珠奶茶。',
    zh: '一杯是：一罐汽水、一杯果汁，或一杯甜咖啡或珍珠奶茶。', vi: 'Một ly là: một lon nước ngọt, một ly nước ép, hoặc một ly cà phê ngọt hay trà sữa.',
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
  'wellbeing.a.low': { en: 'Low', yue: '好少', zh: '很低', vi: 'Thấp' },
  'wellbeing.a.high': { en: 'High', yue: '好大', zh: '很高', vi: 'Cao' },

  // Foods (body/nutrition.ts).
  'wellbeing.food.egg': { en: 'Eggs', yue: '雞蛋', zh: '鸡蛋', vi: 'Trứng' },
  'wellbeing.food.yogurt': { en: 'Yogurt', yue: '乳酪', zh: '酸奶', vi: 'Sữa chua' },
  'wellbeing.food.tofu': { en: 'Tofu', yue: '豆腐', zh: '豆腐', vi: 'Đậu hũ' },
  'wellbeing.food.milk': { en: 'Milk or soy milk', yue: '牛奶或者豆漿', zh: '牛奶或豆浆', vi: 'Sữa hoặc sữa đậu nành' },
  'wellbeing.food.fish': { en: 'Fish or seafood', yue: '魚或者海鮮', zh: '鱼或海鲜', vi: 'Cá hoặc hải sản' },
  'wellbeing.food.chicken': { en: 'Chicken', yue: '雞肉', zh: '鸡肉', vi: 'Thịt gà' },
  'wellbeing.food.meat': { en: 'Pork or beef', yue: '豬肉或者牛肉', zh: '猪肉或牛肉', vi: 'Thịt heo hoặc bò' },
  'wellbeing.food.beans': { en: 'Beans or lentils', yue: '豆類', zh: '豆类', vi: 'Đậu' },
  'wellbeing.food.cheese': { en: 'Cheese', yue: '芝士', zh: '奶酪', vi: 'Phô mai' },
  'wellbeing.food.nuts': { en: 'Nuts or seeds', yue: '果仁', zh: '坚果', vi: 'Các loại hạt' },
  'wellbeing.food.shake': { en: 'Protein shake', yue: '蛋白粉飲品', zh: '蛋白粉饮品', vi: 'Sữa protein' },
  'wellbeing.food.cha_lua': { en: 'Chả lụa', yue: '越南扎肉', zh: '越南扎肉', vi: 'Chả lụa' },
  'wellbeing.food.oats': { en: 'Oats or oatmeal', yue: '燕麥', zh: '燕麦', vi: 'Yến mạch' },
  'wellbeing.food.berries': { en: 'Berries', yue: '莓', zh: '莓果', vi: 'Quả mọng' },
  'wellbeing.food.grains': { en: 'Whole grains', yue: '全穀物', zh: '全谷物', vi: 'Ngũ cốc nguyên hạt' },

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
  'wellbeing.r.days_week': {
    en: '{n} of {of} days this week.', yue: '呢個星期{of}日入面做咗{n}日。', zh: '这周{of}天里做了{n}天。', vi: '{n} trên {of} ngày tuần này.', params: ['n', 'of'],
  },
  'wellbeing.r.none_good': { en: 'None: good for you.', yue: '冇：好嘢。', zh: '没有：很好。', vi: 'Không có: tốt lắm.' },
  'wellbeing.r.fibre_good': { en: 'Good for your gut.', yue: '對腸胃好。', zh: '对肠胃好。', vi: 'Tốt cho đường ruột.' },

  // A push after a morning weigh-in (body/wellbeing.ts askAfterWeighIn): never the weight or a target.
  'wellbeing.push.title': { en: 'Good morning!', yue: '早晨！', zh: '早上好！', vi: 'Chào buổi sáng!' },
  'wellbeing.push.body': {
    en: 'One question for today? It takes a tap.', yue: '今日問你一條問題好嗎？撳一下就得。', zh: '今天问你一个问题好吗？点一下就行。',
    vi: 'Hôm nay trả lời một câu hỏi nhé? Chỉ cần chạm một lần.',
  },
} as const satisfies Record<string, Entry>;
