import type { RecipeCard } from './types';

export const CARDS: RecipeCard[] = [
  // Rau muống xào tỏi
  {
    id: 'rau-muong',
    serves: 4,
    prepMin: 10,
    cookMin: 5,
    ingredients: [
      {
        en: 'Water spinach', yue: '通菜', zh: '空心菜', vi: 'Rau muống',
        amount: { en: '1 large bunch', yue: '1大紮', zh: '1大把', vi: '1 bó lớn' },
        match: 'water spinach|morning glory',
      },
      {
        en: 'Garlic, minced', yue: '蒜頭，剁蓉', zh: '大蒜，切末', vi: 'Tỏi băm',
        amount: { en: '6 cloves', yue: '6粒', zh: '6瓣', vi: '6 tép' },
        pantry: true,
      },
      {
        en: 'Cooking oil', yue: '油', zh: '食用油', vi: 'Dầu ăn',
        amount: { en: '2 tbsp', yue: '2湯匙', zh: '2汤匙', vi: '2 muỗng canh' },
        pantry: true,
      },
      {
        en: 'Fish sauce', yue: '魚露', zh: '鱼露', vi: 'Nước mắm',
        amount: { en: '1 tbsp', yue: '1湯匙', zh: '1汤匙', vi: '1 muỗng canh' },
        pantry: true,
      },
      {
        en: 'Sugar', yue: '糖', zh: '糖', vi: 'Đường',
        amount: { en: '1/2 tsp', yue: '半茶匙', zh: '半茶匙', vi: '1/2 muỗng cà phê' },
        pantry: true,
      },
      {
        en: 'Salt', yue: '鹽', zh: '盐', vi: 'Muối',
        amount: { en: '', yue: '', zh: '', vi: '' },
        pantry: true,
      },
    ],
    steps: [
      {
        en: 'Snap off the tough ends and old leaves, and break the stems into finger-length pieces. Wash and drain well.',
        yue: '摘走老梗同黃葉，將通菜摘成手指咁長嘅段。洗乾淨，瀝乾水。',
        zh: '摘掉老梗和黄叶，把空心菜掐成手指长的段。洗净，沥干水。',
        vi: 'Nhặt bỏ phần gốc già và lá úa, ngắt rau thành khúc dài chừng một ngón tay. Rửa sạch, để thật ráo.',
      },
      {
        en: 'Bring a pot of water with a pinch of salt to a boil. Blanch the greens for 30 seconds until bright green, then drain and rinse in cold water.',
        yue: '煲滾一煲水，落少少鹽。將通菜灼30秒，變翠綠就撈起，用凍水沖一沖。',
        zh: '烧开一锅水，加少许盐。把空心菜焯30秒，变翠绿就捞出，用冷水冲一下。',
        vi: 'Đun sôi một nồi nước với chút muối. Trụng rau khoảng 30 giây cho xanh, vớt ra xả qua nước lạnh.',
      },
      {
        en: 'Heat the oil on high. Add half the garlic and stir until fragrant and light golden, about 30 seconds.',
        yue: '大火燒熱油，落一半蒜蓉炒香，炒到微黃，大約30秒。',
        zh: '大火烧热油，放一半蒜末炒香，炒到微黄，大约30秒。',
        vi: 'Bắc chảo lửa lớn cho dầu nóng, cho một nửa tỏi vào phi thơm đến khi hơi vàng, khoảng 30 giây.',
      },
      {
        en: 'Add the greens and toss quickly on high heat for 1 to 2 minutes. Season with the fish sauce and sugar, then taste and add salt if needed.',
        yue: '落通菜，大火快手兜炒1至2分鐘。落魚露同糖，試吓味，唔夠鹹再落啲鹽。',
        zh: '放入空心菜，大火快速翻炒1到2分钟。加鱼露和糖，尝一下，不够咸再加点盐。',
        vi: 'Cho rau vào, đảo nhanh tay trên lửa lớn 1–2 phút. Nêm nước mắm và đường, nếm lại, thiếu thì thêm chút muối.',
      },
      {
        en: 'Turn off the heat, toss in the rest of the garlic and serve right away.',
        yue: '熄火，落埋另一半蒜蓉兜勻，即刻上碟。',
        zh: '关火，放入剩下的蒜末拌匀，马上出锅。',
        vi: 'Tắt bếp, cho phần tỏi còn lại vào đảo đều rồi dọn ra ăn ngay.',
      },
    ],
    tip: {
      en: 'Blanch it quickly, cool it in cold water, and stir-fry on the highest heat: the greens stay crisp and green instead of turning dark.',
      yue: '灼得快、過冷河，再用最猛火炒，通菜就爽脆翠綠，唔會變黑。',
      zh: '焯得快、过凉水，再用最旺的火炒，空心菜就脆嫩翠绿，不会发黑。',
      vi: 'Trụng nhanh, xả nước lạnh rồi xào lửa thật lớn thì rau giòn, xanh mướt, không bị thâm.',
    },
  },

  // Đậu hũ sốt cà chua
  {
    id: 'tofu-tomato',
    serves: 4,
    prepMin: 10,
    cookMin: 20,
    ingredients: [
      {
        en: 'Firm tofu', yue: '硬豆腐', zh: '老豆腐', vi: 'Đậu hũ (loại chắc)',
        amount: { en: '2 blocks (14 oz each)', yue: '2磚（每磚400克）', zh: '2块（每块400克）', vi: '2 bìa (mỗi bìa 400 g)' },
        match: 'tofu',
      },
      {
        en: 'Ripe tomatoes', yue: '熟番茄', zh: '熟透的番茄', vi: 'Cà chua chín',
        amount: { en: '4', yue: '4個', zh: '4个', vi: '4 quả' },
        match: 'tomato',
      },
      {
        en: 'Green onions', yue: '蔥', zh: '葱', vi: 'Hành lá',
        amount: { en: '2 stalks', yue: '2棵', zh: '2根', vi: '2 cây' },
        match: 'green onion',
        optional: true,
      },
      {
        en: 'Shallots, minced', yue: '乾蔥，切碎', zh: '红葱头，切碎', vi: 'Hành tím băm',
        amount: { en: '2', yue: '2粒', zh: '2个', vi: '2 củ' },
        pantry: true,
      },
      {
        en: 'Cooking oil', yue: '油', zh: '食用油', vi: 'Dầu ăn',
        amount: { en: '3 tbsp', yue: '3湯匙', zh: '3汤匙', vi: '3 muỗng canh' },
        pantry: true,
      },
      {
        en: 'Fish sauce', yue: '魚露', zh: '鱼露', vi: 'Nước mắm',
        amount: { en: '1 1/2 tbsp', yue: '1湯匙半', zh: '1汤匙半', vi: '1 muỗng canh rưỡi' },
        pantry: true,
      },
      {
        en: 'Sugar', yue: '糖', zh: '糖', vi: 'Đường',
        amount: { en: '1 tsp', yue: '1茶匙', zh: '1茶匙', vi: '1 muỗng cà phê' },
        pantry: true,
      },
      {
        en: 'Black pepper', yue: '黑椒粉', zh: '黑胡椒粉', vi: 'Tiêu',
        amount: { en: '', yue: '', zh: '', vi: '' },
        pantry: true,
      },
    ],
    steps: [
      {
        en: 'Cut the tofu into bite-size cubes and pat dry with paper towels. Dice the tomatoes and slice the green onions.',
        yue: '豆腐切一口大小嘅粒，用廚紙索乾水。番茄切粒，蔥切段。',
        zh: '豆腐切成一口大小的块，用厨房纸吸干水。番茄切丁，葱切段。',
        vi: 'Cắt đậu hũ thành miếng vừa ăn, thấm khô bằng khăn giấy. Cà chua cắt hạt lựu, hành lá cắt khúc.',
      },
      {
        en: 'Heat the oil over medium-high. Fry the tofu, turning, until golden on all sides, 8 to 10 minutes. Lift it out.',
        yue: '中大火燒熱油，落豆腐煎，反幾次面，煎到每面金黃，大約8至10分鐘。撈起。',
        zh: '中大火烧热油，放豆腐煎，翻几次面，煎到每面金黄，大约8到10分钟。盛出。',
        vi: 'Đun dầu lửa vừa lớn, chiên đậu, trở đều tay cho vàng các mặt, khoảng 8–10 phút. Vớt ra.',
      },
      {
        en: 'Leave about 1 tbsp of oil in the pan. Fry the shallots until fragrant, add the tomatoes and a pinch of salt, and cook over medium, pressing them, until soft and saucy, about 5 minutes.',
        yue: '鑊入面留大約1湯匙油，落乾蔥炒香，再落番茄同少少鹽，中火炒，邊炒邊壓，炒到番茄軟晒出汁，大約5分鐘。',
        zh: '锅里留约1汤匙油，下红葱头炒香，再放番茄和少许盐，中火炒，边炒边压，炒到番茄软烂出汁，大约5分钟。',
        vi: 'Chừa lại khoảng 1 muỗng canh dầu, phi thơm hành tím, cho cà chua và chút muối vào, xào lửa vừa, vừa xào vừa dằm cho cà mềm nhừ ra nước sốt, khoảng 5 phút.',
      },
      {
        en: 'Add the fish sauce, sugar and 1/4 cup of water. Put the tofu back, stir gently and simmer on low so the tofu soaks up the sauce.',
        yue: '落魚露、糖同1/4杯水。放返豆腐落去，輕手兜勻，細火煮，等豆腐索晒汁。',
        zh: '加鱼露、糖和1/4杯水。把豆腐放回去，轻轻拌匀，小火煮，让豆腐吸满汤汁。',
        vi: 'Nêm nước mắm, đường và 1/4 chén nước. Cho đậu vào lại, đảo nhẹ tay, để lửa nhỏ liu riu cho đậu thấm sốt.',
        min: 5,
      },
      {
        en: 'Taste and adjust. Add the green onions and a little pepper, and serve with rice.',
        yue: '試吓味再調。落蔥同少少黑椒粉，送飯食。',
        zh: '尝一下再调味。撒上葱和少许胡椒粉，配米饭吃。',
        vi: 'Nêm nếm lại cho vừa. Rắc hành lá, chút tiêu, ăn với cơm nóng.',
      },
    ],
    tip: {
      en: 'Cook the tomatoes with a pinch of salt until they fall apart before the tofu goes back in: the sauce turns thick and red without any ketchup.',
      yue: '番茄落少少鹽，炒到爛晒先放豆腐落去，汁就會又紅又杰，唔使落茄汁。',
      zh: '番茄加少许盐炒到软烂再放豆腐，汤汁就会又红又浓，不用加番茄酱。',
      vi: 'Xào cà chua với chút muối cho thật nhừ rồi mới cho đậu vào, nước sốt sẽ sệt và đỏ đẹp mà không cần tương cà.',
    },
  },

  // Gỏi đu đủ
  {
    id: 'papaya-salad',
    serves: 4,
    prepMin: 25,
    cookMin: 5,
    ingredients: [
      {
        en: 'Green papaya', yue: '青木瓜', zh: '青木瓜', vi: 'Đu đủ xanh',
        amount: { en: '1 small (about 2 lb)', yue: '1個細（大約2磅）', zh: '1个小的（约2磅）', vi: '1 quả nhỏ (khoảng 1 kg)' },
        match: 'papaya|green papaya',
      },
      {
        en: 'Carrot', yue: '紅蘿蔔', zh: '胡萝卜', vi: 'Cà rốt',
        amount: { en: '1', yue: '1條', zh: '1根', vi: '1 củ' },
        match: 'carrot|thai basil|lime|shrimp',
      },
      {
        en: 'Shrimp', yue: '蝦', zh: '虾', vi: 'Tôm',
        amount: { en: '1/2 lb (225 g)', yue: '半磅（225克）', zh: '半磅（225克）', vi: 'nửa pound (225 g)' },
        match: 'carrot|thai basil|lime|shrimp',
      },
      {
        en: 'Thai basil', yue: '九層塔', zh: '九层塔', vi: 'Rau quế',
        amount: { en: '1 handful', yue: '1揸', zh: '1把', vi: '1 nắm' },
        match: 'carrot|thai basil|lime|shrimp',
      },
      {
        en: 'Limes', yue: '青檸', zh: '青柠', vi: 'Chanh',
        amount: { en: '2', yue: '2個', zh: '2个', vi: '2 quả' },
        match: 'carrot|thai basil|lime|shrimp',
      },
      {
        en: 'Roasted peanuts, crushed', yue: '烘花生，拍碎', zh: '烤花生，压碎', vi: 'Đậu phộng rang, giã dập',
        amount: { en: '1/4 cup', yue: '1/4杯', zh: '1/4杯', vi: '1/4 chén' },
        match: 'peanut',
        optional: true,
      },
      {
        en: 'Red chili, minced', yue: '紅辣椒，切碎', zh: '红辣椒，切碎', vi: 'Ớt băm',
        amount: { en: '1 to 2', yue: '1至2隻', zh: '1到2个', vi: '1–2 trái' },
        match: 'chili pepper',
        optional: true,
      },
      {
        en: 'Fish sauce', yue: '魚露', zh: '鱼露', vi: 'Nước mắm',
        amount: { en: '3 tbsp', yue: '3湯匙', zh: '3汤匙', vi: '3 muỗng canh' },
        pantry: true,
      },
      {
        en: 'Sugar', yue: '糖', zh: '糖', vi: 'Đường',
        amount: { en: '3 tbsp', yue: '3湯匙', zh: '3汤匙', vi: '3 muỗng canh' },
        pantry: true,
      },
      {
        en: 'Garlic, minced', yue: '蒜頭，剁蓉', zh: '大蒜，切末', vi: 'Tỏi băm',
        amount: { en: '3 cloves', yue: '3粒', zh: '3瓣', vi: '3 tép' },
        pantry: true,
      },
      {
        en: 'Salt', yue: '鹽', zh: '盐', vi: 'Muối',
        amount: { en: '', yue: '', zh: '', vi: '' },
        pantry: true,
      },
    ],
    steps: [
      {
        en: 'Peel the papaya, halve it and scoop out the seeds. Shred it and the carrot into thin strips. Soak the papaya in cold water with a pinch of salt, then rinse and squeeze dry.',
        yue: '木瓜批皮，切開兩邊，挖走啲核。木瓜同紅蘿蔔刨成幼絲。木瓜絲用凍水加少少鹽浸住，之後沖乾淨，揸乾水。',
        zh: '木瓜去皮，切成两半，挖掉籽。木瓜和胡萝卜刨成细丝。木瓜丝用冷水加少许盐泡着，然后冲净，挤干水。',
        vi: 'Đu đủ gọt vỏ, bổ đôi, bỏ hạt. Bào đu đủ và cà rốt thành sợi nhỏ. Ngâm đu đủ vào nước lạnh pha chút muối, rồi xả sạch và vắt thật ráo.',
        min: 10,
      },
      {
        en: 'Boil the shrimp for 2 to 3 minutes until pink and curled. Cool, peel and cut each in half lengthwise.',
        yue: '蝦落滾水烚2至3分鐘，至轉紅捲起。攤凍，剝殼，每隻打橫切開兩邊。',
        zh: '虾放进开水煮2到3分钟，煮到变红卷起。放凉，剥壳，每只纵向切成两半。',
        vi: 'Luộc tôm 2–3 phút đến khi đỏ và cong lại. Để nguội, lột vỏ, chẻ đôi theo chiều dọc.',
      },
      {
        en: 'Make the dressing: stir the fish sauce, sugar, lime juice and 2 tbsp of water until the sugar dissolves, then add the garlic and chili. It should taste sour, sweet and salty all at once.',
        yue: '整汁：魚露、糖、青檸汁同2湯匙水攪勻，攪到糖溶晒，再落蒜蓉同辣椒。要酸、甜、鹹啱啱好。',
        zh: '调汁：鱼露、糖、青柠汁和2汤匙水搅匀，搅到糖化开，再加蒜末和辣椒。要酸、甜、咸恰到好处。',
        vi: 'Pha nước trộn: khuấy nước mắm, đường, nước cốt chanh và 2 muỗng canh nước cho tan đường, rồi cho tỏi, ớt vào. Nếm thấy chua, ngọt, mặn hài hòa là được.',
      },
      {
        en: 'Just before eating, toss the papaya, carrot and shrimp with the dressing, and tear in the basil leaves.',
        yue: '就嚟食先將木瓜絲、紅蘿蔔絲同蝦加汁撈勻，再撕啲九層塔落去。',
        zh: '快吃的时候再把木瓜丝、胡萝卜丝和虾加汁拌匀，撕些九层塔放进去。',
        vi: 'Gần ăn mới trộn đu đủ, cà rốt và tôm với nước trộn, ngắt rau quế cho vào.',
      },
      {
        en: 'Pile it on a plate and sprinkle the peanuts on top.',
        yue: '上碟，面頭灑花生碎。',
        zh: '装盘，上面撒花生碎。',
        vi: 'Bày ra đĩa, rắc đậu phộng lên trên.',
      },
    ],
    tip: {
      en: 'Squeeze the papaya really dry and only dress it at the table, so it stays crunchy and doesn’t go watery.',
      yue: '木瓜絲要揸到好乾，臨食先撈汁，咁就爽脆，唔會出水。',
      zh: '木瓜丝要挤得很干，临吃才拌汁，这样才脆，不会出水。',
      vi: 'Vắt đu đủ thật khô và để lúc ăn mới trộn thì gỏi giòn, không bị chảy nước.',
    },
  },

  // Chả trứng hấp
  {
    id: 'cha-trung',
    serves: 4,
    prepMin: 20,
    cookMin: 35,
    ingredients: [
      {
        en: 'Ground pork', yue: '免治豬肉', zh: '猪肉末', vi: 'Thịt heo xay',
        amount: { en: '1 lb (450 g)', yue: '1磅（450克）', zh: '1磅（450克）', vi: '1 pound (450 g)' },
        match: 'ground pork',
      },
      {
        en: 'Eggs', yue: '雞蛋', zh: '鸡蛋', vi: 'Trứng gà',
        amount: { en: '5', yue: '5隻', zh: '5个', vi: '5 quả' },
        match: 'egg',
      },
      {
        en: 'Dried wood ear mushrooms', yue: '雲耳', zh: '木耳', vi: 'Nấm mèo (mộc nhĩ)',
        amount: { en: '5 pieces', yue: '5塊', zh: '5朵', vi: '5 tai' },
        match: 'wood ear mushroom',
        optional: true,
      },
      {
        en: 'Glass noodles', yue: '粉絲', zh: '粉丝', vi: 'Bún tàu (miến)',
        amount: { en: '1 small bundle (1 oz)', yue: '1細紮（30克）', zh: '1小把（30克）', vi: '1 bó nhỏ (30 g)' },
        match: 'glass noodle',
        optional: true,
      },
      {
        en: 'Green onions, chopped', yue: '蔥，切粒', zh: '葱，切碎', vi: 'Hành lá cắt nhỏ',
        amount: { en: '2 stalks', yue: '2棵', zh: '2根', vi: '2 cây' },
        match: 'green onion',
        optional: true,
      },
      {
        en: 'Shallots, minced', yue: '乾蔥，切碎', zh: '红葱头，切碎', vi: 'Hành tím băm',
        amount: { en: '3', yue: '3粒', zh: '3个', vi: '3 củ' },
        pantry: true,
      },
      {
        en: 'Fish sauce', yue: '魚露', zh: '鱼露', vi: 'Nước mắm',
        amount: { en: '1 1/2 tbsp', yue: '1湯匙半', zh: '1汤匙半', vi: '1 muỗng canh rưỡi' },
        pantry: true,
      },
      {
        en: 'Sugar', yue: '糖', zh: '糖', vi: 'Đường',
        amount: { en: '1 tsp', yue: '1茶匙', zh: '1茶匙', vi: '1 muỗng cà phê' },
        pantry: true,
      },
      {
        en: 'Black pepper', yue: '黑椒粉', zh: '黑胡椒粉', vi: 'Tiêu',
        amount: { en: '1/2 tsp', yue: '半茶匙', zh: '半茶匙', vi: '1/2 muỗng cà phê' },
        pantry: true,
      },
    ],
    steps: [
      {
        en: 'Soak the wood ear and glass noodles in warm water until soft. Drain, chop the wood ear finely and cut the noodles short.',
        yue: '雲耳同粉絲用暖水浸軟。瀝乾，雲耳切碎，粉絲剪短。',
        zh: '木耳和粉丝用温水泡软。沥干，木耳切碎，粉丝剪短。',
        vi: 'Ngâm nấm mèo và bún tàu vào nước ấm cho mềm. Vớt ra để ráo, nấm mèo băm nhỏ, bún tàu cắt ngắn.',
        min: 15,
      },
      {
        en: 'Set 2 egg yolks aside in a small bowl. Mix the pork with the other 3 eggs, the 2 whites, wood ear, noodles, shallots, green onions, fish sauce, sugar and pepper. Stir in one direction until sticky.',
        yue: '留起2隻蛋黃放細碗。豬肉加另外3隻蛋、2隻蛋白、雲耳、粉絲、乾蔥、蔥、魚露、糖同黑椒粉，順一個方向攪到起膠。',
        zh: '留出2个蛋黄放在小碗里。猪肉末加另外3个鸡蛋、2个蛋白、木耳、粉丝、红葱头、葱、鱼露、糖和胡椒粉，顺一个方向搅到上劲。',
        vi: 'Tách riêng 2 lòng đỏ ra chén nhỏ. Trộn thịt với 3 quả trứng còn lại, 2 lòng trắng, nấm mèo, bún tàu, hành tím, hành lá, nước mắm, đường và tiêu. Khuấy đều theo một chiều cho thịt dẻo kết lại.',
      },
      {
        en: 'Press the mixture into a heatproof dish about 1 inch thick and smooth the top.',
        yue: '將肉餡壓落一隻耐熱碟度，大約1吋厚，抹平面頭。',
        zh: '把肉馅压进耐热盘里，约1英寸厚，抹平表面。',
        vi: 'Cho hỗn hợp vào đĩa chịu nhiệt, nén dày khoảng 2,5 cm, miết phẳng mặt.',
      },
      {
        en: 'Steam over boiling water on medium heat until firm in the middle and a chopstick pushed into the center brings out clear juice, not pink.',
        yue: '水滾後中火蒸，蒸到中間實身，用筷子插落中間，流出嚟嘅汁係清嘅，唔係粉紅色。',
        zh: '水开后中火蒸，蒸到中间结实，用筷子插进中间，流出的汁是清的，不是粉红色。',
        vi: 'Hấp cách thủy lửa vừa đến khi giữa chả chắc lại, lấy đũa xiên vào giữa thấy nước chảy ra trong, không còn hồng.',
        min: 30,
      },
      {
        en: 'Beat the yolks with a few drops of fish sauce, brush over the top and steam until the yolk sets bright yellow.',
        yue: '蛋黃加幾滴魚露打勻，掃喺面頭，再蒸到蛋黃凝固、金黃靚仔。',
        zh: '蛋黄加几滴鱼露打匀，刷在表面，再蒸到蛋黄凝固、金黄好看。',
        vi: 'Đánh lòng đỏ với vài giọt nước mắm, phết đều lên mặt chả rồi hấp tiếp đến khi lớp trứng vàng óng và đông lại.',
        min: 5,
      },
      {
        en: 'Cut into wedges and serve with rice and a little fish sauce.',
        yue: '切件，配飯同少少魚露食。',
        zh: '切块，配米饭和少许鱼露吃。',
        vi: 'Cắt miếng, ăn với cơm và chút nước mắm.',
      },
    ],
    tip: {
      en: 'Wrap the steamer lid in a towel so water doesn’t drip on the meatloaf, and the yolk top stays smooth and golden.',
      yue: '用毛巾包住蒸籠蓋，倒汗水就唔會滴落肉餅，蛋黃面又滑又金黃。',
      zh: '用毛巾包住蒸锅盖，水汽就不会滴到肉饼上，蛋黄面又滑又金黄。',
      vi: 'Lấy khăn quấn nắp xửng hấp để hơi nước không nhỏ xuống chả, mặt trứng mới mịn và vàng đẹp.',
    },
  },

  // Bánh xèo
  {
    id: 'banh-xeo',
    serves: 4,
    prepMin: 30,
    cookMin: 40,
    ingredients: [
      {
        en: 'Bánh xèo flour (or rice flour)', yue: '越式煎餅粉（或者粘米粉）', zh: '越南煎饼粉（或大米粉）', vi: 'Bột bánh xèo (hoặc bột gạo)',
        amount: { en: '1 bag (12 oz)', yue: '1包（340克）', zh: '1包（340克）', vi: '1 gói (340 g)' },
        match: 'rice flour',
      },
      {
        en: 'Coconut milk', yue: '椰汁', zh: '椰浆', vi: 'Nước cốt dừa',
        amount: { en: '1 cup', yue: '1杯', zh: '1杯', vi: '1 chén' },
        match: 'coconut milk',
        optional: true,
      },
      {
        en: 'Ground turmeric (if the flour has none)', yue: '黃薑粉（粉入面冇就落）', zh: '姜黄粉（粉里没有就加）', vi: 'Bột nghệ (nếu bột chưa có sẵn)',
        amount: { en: '1 tsp', yue: '1茶匙', zh: '1茶匙', vi: '1 muỗng cà phê' },
        pantry: true,
      },
      {
        en: 'Green onions, sliced', yue: '蔥，切粒', zh: '葱，切碎', vi: 'Hành lá cắt nhỏ',
        amount: { en: '3 stalks', yue: '3棵', zh: '3根', vi: '3 cây' },
        match: 'green onion|lettuce|mint',
      },
      {
        en: 'Shrimp, peeled', yue: '蝦，去殼', zh: '虾，去壳', vi: 'Tôm lột vỏ',
        amount: { en: '1/2 lb (225 g)', yue: '半磅（225克）', zh: '半磅（225克）', vi: 'nửa pound (225 g)' },
        match: 'shrimp|pork|pork belly',
      },
      {
        en: 'Pork belly, thinly sliced', yue: '五花腩，切薄片', zh: '五花肉，切薄片', vi: 'Thịt ba chỉ thái mỏng',
        amount: { en: '1/2 lb (225 g)', yue: '半磅（225克）', zh: '半磅（225克）', vi: 'nửa pound (225 g)' },
        match: 'shrimp|pork|pork belly',
      },
      {
        en: 'Bean sprouts', yue: '芽菜', zh: '豆芽', vi: 'Giá',
        amount: { en: '1/2 lb', yue: '半磅', zh: '半磅', vi: 'nửa pound' },
        match: 'bean sprout',
      },
      {
        en: 'Lettuce', yue: '生菜', zh: '生菜', vi: 'Xà lách',
        amount: { en: '1 head', yue: '1棵', zh: '1棵', vi: '1 bắp' },
        match: 'green onion|lettuce|mint',
      },
      {
        en: 'Mint', yue: '薄荷葉', zh: '薄荷叶', vi: 'Rau thơm (húng lủi)',
        amount: { en: '1 bunch', yue: '1紮', zh: '1把', vi: '1 bó' },
        match: 'green onion|lettuce|mint',
      },
      {
        en: 'Lime (for the dipping sauce)', yue: '青檸（整蘸汁）', zh: '青柠（调蘸汁）', vi: 'Chanh (pha nước chấm)',
        amount: { en: '2', yue: '2個', zh: '2个', vi: '2 quả' },
        match: 'lime',
      },
      {
        en: 'Fish sauce', yue: '魚露', zh: '鱼露', vi: 'Nước mắm',
        amount: { en: '4 tbsp', yue: '4湯匙', zh: '4汤匙', vi: '4 muỗng canh' },
        pantry: true,
      },
      {
        en: 'Sugar', yue: '糖', zh: '糖', vi: 'Đường',
        amount: { en: '3 tbsp', yue: '3湯匙', zh: '3汤匙', vi: '3 muỗng canh' },
        pantry: true,
      },
      {
        en: 'Garlic, minced', yue: '蒜頭，剁蓉', zh: '大蒜，切末', vi: 'Tỏi băm',
        amount: { en: '4 cloves', yue: '4粒', zh: '4瓣', vi: '4 tép' },
        pantry: true,
      },
      {
        en: 'Cooking oil', yue: '油', zh: '食用油', vi: 'Dầu ăn',
        amount: { en: '1/3 cup', yue: '1/3杯', zh: '1/3杯', vi: '1/3 chén' },
        pantry: true,
      },
    ],
    steps: [
      {
        en: 'Whisk the flour, coconut milk, turmeric and the water the bag asks for (about 2 1/2 cups) into a thin batter. Stir in the green onions and let it rest.',
        yue: '將粉、椰汁、黃薑粉同包裝講嘅水量（大約2杯半）攪成稀粉漿，落蔥粒攪勻，放埋一邊等佢唞吓。',
        zh: '把粉、椰浆、姜黄粉和包装上说的水量（约2杯半）搅成稀面糊，加葱花拌匀，静置一会儿。',
        vi: 'Khuấy bột, nước cốt dừa, bột nghệ với lượng nước ghi trên gói (khoảng 2 chén rưỡi) thành bột loãng. Cho hành lá vào khuấy đều rồi để bột nghỉ.',
        min: 30,
      },
      {
        en: 'Season the pork with 1 tsp of fish sauce and a little garlic. Devein the shrimp and halve any big ones.',
        yue: '豬肉用1茶匙魚露同少少蒜蓉醃一醃。蝦挑走蝦腸，大隻就切開兩邊。',
        zh: '猪肉用1茶匙鱼露和少许蒜末腌一下。虾去虾线，大的切成两半。',
        vi: 'Ướp thịt với 1 muỗng cà phê nước mắm và chút tỏi. Tôm rút chỉ, con lớn thì chẻ đôi.',
      },
      {
        en: 'Make the dipping sauce: stir 3 tbsp each of sugar, lime juice and fish sauce into 1/2 cup of warm water, then add the rest of the garlic.',
        yue: '整蘸汁：糖、青檸汁、魚露各3湯匙，加半杯暖水攪勻，再落返剩低嘅蒜蓉。',
        zh: '调蘸汁：糖、青柠汁、鱼露各3汤匙，加半杯温水搅匀，再放剩下的蒜末。',
        vi: 'Pha nước mắm chấm: 3 muỗng canh đường, 3 muỗng canh nước cốt chanh, 3 muỗng canh nước mắm khuấy với nửa chén nước ấm, rồi cho phần tỏi còn lại vào.',
      },
      {
        en: 'Heat 1 tsp of oil in a nonstick pan over medium-high. Fry a few slices of pork and a few shrimp for 1 to 2 minutes, until the shrimp turn pink and the pork is no longer pink.',
        yue: '易潔鑊落1茶匙油，中大火燒熱。落幾片豬肉同幾隻蝦炒1至2分鐘，炒到蝦轉紅、豬肉冇晒粉紅色。',
        zh: '不粘锅放1茶匙油，中大火烧热。放几片猪肉和几只虾炒1到2分钟，炒到虾变红、猪肉不再发粉。',
        vi: 'Cho 1 muỗng cà phê dầu vào chảo chống dính, lửa vừa lớn. Cho vài lát thịt và vài con tôm vào xào 1–2 phút đến khi tôm đỏ, thịt hết hồng.',
      },
      {
        en: 'Stir the batter, pour in about 1/3 cup and swirl the pan so it spreads thin; it should sizzle. Add a handful of bean sprouts and cover for 2 minutes.',
        yue: '攪勻粉漿，倒大約1/3杯落鑊，轉個鑊等粉漿攤到薄薄一層，會聽到「吱吱」聲。放一揸芽菜，冚蓋煮2分鐘。',
        zh: '把面糊搅匀，倒约1/3杯进锅，转动锅让面糊摊成薄薄一层，会听到“滋滋”声。放一把豆芽，盖上盖子煮2分钟。',
        vi: 'Khuấy đều bột, múc khoảng 1/3 chén đổ vào chảo, nghiêng chảo cho bột tráng thật mỏng, nghe kêu xèo xèo là được. Cho một nắm giá lên, đậy nắp 2 phút.',
      },
      {
        en: 'Uncover, drizzle a little oil around the edge and cook until the edges are crisp and golden, 3 to 4 minutes. Fold in half and slide onto a plate. Repeat with the rest.',
        yue: '打開蓋，沿鑊邊淋少少油，煎到邊位脆卜卜、金黃，大約3至4分鐘。摺埋一半，推上碟。照做煎晒其餘嘅。',
        zh: '揭开盖子，沿锅边淋少许油，煎到边缘酥脆金黄，大约3到4分钟。对折，滑到盘里。照样煎完其余的。',
        vi: 'Mở nắp, rưới chút dầu quanh mép bánh, chiên đến khi mép giòn vàng, khoảng 3–4 phút. Gấp đôi bánh, trượt ra đĩa. Làm tiếp đến hết bột.',
      },
      {
        en: 'Eat hot: wrap pieces in lettuce with mint and dip in the sauce.',
        yue: '趁熱食：用生菜包住一舊煎餅同薄荷葉，點汁食。',
        zh: '趁热吃：用生菜包一块煎饼和薄荷叶，蘸汁吃。',
        vi: 'Ăn nóng: cuốn bánh với xà lách, rau thơm, chấm nước mắm pha.',
      },
    ],
    tip: {
      en: 'Pour it thin and listen for the sizzle, don’t lift the lid too early, and stir the batter every time, because the flour sinks to the bottom.',
      yue: '粉漿要倒得薄，聽到「吱吱」聲先啱；唔好太早打開蓋；每次倒之前都要攪一攪，因為啲粉會沉底。',
      zh: '面糊要倒得薄，听到“滋滋”声才对；别太早揭盖；每次倒之前都要搅一搅，因为粉会沉底。',
      vi: 'Tráng bánh thật mỏng, phải nghe tiếng xèo mới đúng, đừng mở nắp sớm, và mỗi lần múc nhớ khuấy bột vì bột hay lắng xuống đáy.',
    },
  },

  // Canh khoai môn
  {
    id: 'taro-soup',
    serves: 4,
    prepMin: 15,
    cookMin: 25,
    ingredients: [
      {
        en: 'Taro', yue: '芋頭', zh: '芋头', vi: 'Khoai môn',
        amount: { en: '1 lb (450 g)', yue: '1磅（450克）', zh: '1磅（450克）', vi: '1 pound (450 g)' },
        match: 'taro',
      },
      {
        en: 'Ground pork (or pork ribs, or peeled shrimp)', yue: '免治豬肉（或者排骨、蝦仁）', zh: '猪肉末（或排骨、虾仁）', vi: 'Thịt heo xay (hoặc sườn non, tôm lột vỏ)',
        amount: { en: '1/2 lb (225 g)', yue: '半磅（225克）', zh: '半磅（225克）', vi: 'nửa pound (225 g)' },
        match: 'ground pork|pork rib|shrimp',
      },
      {
        en: 'Green onions', yue: '蔥', zh: '葱', vi: 'Hành lá',
        amount: { en: '2 stalks', yue: '2棵', zh: '2根', vi: '2 cây' },
        match: 'green onion',
        optional: true,
      },
      {
        en: 'Cilantro (or culantro)', yue: '芫荽（或者刺芫荽）', zh: '香菜（或刺芫荽）', vi: 'Ngò rí (hoặc ngò gai)',
        amount: { en: 'a few sprigs', yue: '幾棵', zh: '几根', vi: 'vài nhánh' },
        match: 'cilantro',
        optional: true,
      },
      {
        en: 'Shallots, minced', yue: '乾蔥，切碎', zh: '红葱头，切碎', vi: 'Hành tím băm',
        amount: { en: '2', yue: '2粒', zh: '2个', vi: '2 củ' },
        pantry: true,
      },
      {
        en: 'Cooking oil', yue: '油', zh: '食用油', vi: 'Dầu ăn',
        amount: { en: '1 tbsp', yue: '1湯匙', zh: '1汤匙', vi: '1 muỗng canh' },
        pantry: true,
      },
      {
        en: 'Fish sauce', yue: '魚露', zh: '鱼露', vi: 'Nước mắm',
        amount: { en: '2 tbsp', yue: '2湯匙', zh: '2汤匙', vi: '2 muỗng canh' },
        pantry: true,
      },
      {
        en: 'Sugar', yue: '糖', zh: '糖', vi: 'Đường',
        amount: { en: '1 tsp', yue: '1茶匙', zh: '1茶匙', vi: '1 muỗng cà phê' },
        pantry: true,
      },
      {
        en: 'Black pepper', yue: '黑椒粉', zh: '黑胡椒粉', vi: 'Tiêu',
        amount: { en: '', yue: '', zh: '', vi: '' },
        pantry: true,
      },
    ],
    steps: [
      {
        en: 'Wear gloves to peel the taro, as the sap can itch. Cut it into 1-inch chunks and rinse.',
        yue: '戴手套批芋頭皮，因為啲黏液會痕。切成1吋大嘅舊，沖乾淨。',
        zh: '戴手套给芋头去皮，因为黏液会让手发痒。切成1英寸大的块，冲洗干净。',
        vi: 'Đeo bao tay khi gọt khoai môn vì nhựa khoai làm ngứa tay. Cắt khoai thành miếng cỡ 2,5 cm, rửa sạch.',
      },
      {
        en: 'Season the pork with 1 tsp of fish sauce and a pinch of pepper. (If using shrimp, chop it roughly.)',
        yue: '豬肉用1茶匙魚露同少少黑椒粉醃一醃。（用蝦就切粗粒。）',
        zh: '猪肉末用1茶匙鱼露和少许胡椒粉腌一下。（用虾的话就切成粗粒。）',
        vi: 'Ướp thịt với 1 muỗng cà phê nước mắm và chút tiêu. (Nếu dùng tôm thì băm sơ.)',
      },
      {
        en: 'Heat the oil over medium, fry the shallots until fragrant, then add the pork and stir until no longer pink, about 3 minutes.',
        yue: '中火燒熱油，落乾蔥炒香，再落豬肉炒到冇晒粉紅色，大約3分鐘。',
        zh: '中火烧热油，下红葱头炒香，再放猪肉炒到不再发粉，大约3分钟。',
        vi: 'Đun dầu lửa vừa, phi thơm hành tím, cho thịt vào xào đến khi hết màu hồng, khoảng 3 phút.',
      },
      {
        en: 'Add 6 cups of water and bring to a boil. Add the taro and simmer on medium-low until soft and a few pieces start to break down.',
        yue: '加6杯水煲滾，落芋頭，中細火煮到芋頭腍晒，有幾舊開始散開。',
        zh: '加6杯水烧开，放芋头，中小火煮到芋头软烂，有几块开始化开。',
        vi: 'Đổ 6 chén nước vào, đun sôi rồi cho khoai môn vào, hạ lửa vừa nhỏ nấu đến khi khoai mềm, vài miếng bắt đầu bở ra.',
        min: 20,
      },
      {
        en: 'Season with the fish sauce, sugar and salt to taste. Add the green onions, herbs and pepper, and turn off the heat.',
        yue: '落魚露、糖，再落鹽試味。落蔥、芫荽同黑椒粉，熄火。',
        zh: '加鱼露、糖，再加盐调味。放葱、香菜和胡椒粉，关火。',
        vi: 'Nêm nước mắm, đường, nếm lại cho vừa. Cho hành lá, ngò và tiêu vào rồi tắt bếp.',
      },
    ],
    tip: {
      en: 'Press a few pieces of taro against the side of the pot: the soup turns creamy and thick, just like Grandma’s.',
      yue: '將幾舊芋頭壓爛喺煲邊，個湯就會變得綿滑濃稠，好似婆婆煲嘅咁。',
      zh: '把几块芋头在锅边压烂，汤就会变得绵滑浓稠，跟外婆做的一样。',
      vi: 'Dằm vài miếng khoai vào thành nồi cho canh sánh lại, bùi béo như bà nấu.',
    },
  },

  // Cà ri gà
  {
    id: 'ca-ri-ga',
    serves: 4,
    prepMin: 25,
    cookMin: 50,
    ingredients: [
      {
        en: 'Bone-in chicken thighs or drumsticks, cut in pieces', yue: '連骨雞髀，斬件', zh: '带骨鸡腿，剁块', vi: 'Đùi gà có xương, chặt miếng',
        amount: { en: '2 lb (900 g)', yue: '2磅（900克）', zh: '2磅（900克）', vi: '2 pound (900 g)' },
        match: 'chicken|chicken thigh|chicken leg|chicken drumstick|chicken breast|whole chicken|chicken wing',
      },
      {
        en: 'Potatoes', yue: '薯仔', zh: '土豆', vi: 'Khoai tây',
        amount: { en: '2 medium', yue: '2個中型', zh: '2个中等大小', vi: '2 củ vừa' },
        match: 'potato|sweet potato|carrot',
      },
      {
        en: 'Sweet potato', yue: '番薯', zh: '红薯', vi: 'Khoai lang',
        amount: { en: '1', yue: '1個', zh: '1个', vi: '1 củ' },
        match: 'potato|sweet potato|carrot',
      },
      {
        en: 'Carrots', yue: '紅蘿蔔', zh: '胡萝卜', vi: 'Cà rốt',
        amount: { en: '2', yue: '2條', zh: '2根', vi: '2 củ' },
        match: 'potato|sweet potato|carrot',
      },
      {
        en: 'Coconut milk', yue: '椰汁', zh: '椰浆', vi: 'Nước cốt dừa',
        amount: { en: '1 can (13.5 oz)', yue: '1罐（400毫升）', zh: '1罐（400毫升）', vi: '1 lon (400 ml)' },
        match: 'coconut milk|lemongrass',
      },
      {
        en: 'Lemongrass', yue: '香茅', zh: '香茅', vi: 'Sả',
        amount: { en: '3 stalks', yue: '3枝', zh: '3根', vi: '3 cây' },
        match: 'coconut milk|lemongrass',
      },
      {
        en: 'Onion, cut in wedges', yue: '洋蔥，切角', zh: '洋葱，切块', vi: 'Hành tây cắt múi cau',
        amount: { en: '1', yue: '1個', zh: '1个', vi: '1 củ' },
        match: 'onion',
        optional: true,
      },
      {
        en: 'Curry powder', yue: '咖喱粉', zh: '咖喱粉', vi: 'Bột cà ri',
        amount: { en: '3 tbsp', yue: '3湯匙', zh: '3汤匙', vi: '3 muỗng canh' },
        pantry: true,
      },
      {
        en: 'Shallots, minced', yue: '乾蔥，切碎', zh: '红葱头，切碎', vi: 'Hành tím băm',
        amount: { en: '3', yue: '3粒', zh: '3个', vi: '3 củ' },
        pantry: true,
      },
      {
        en: 'Garlic, minced', yue: '蒜頭，剁蓉', zh: '大蒜，切末', vi: 'Tỏi băm',
        amount: { en: '4 cloves', yue: '4粒', zh: '4瓣', vi: '4 tép' },
        pantry: true,
      },
      {
        en: 'Fish sauce', yue: '魚露', zh: '鱼露', vi: 'Nước mắm',
        amount: { en: '2 tbsp', yue: '2湯匙', zh: '2汤匙', vi: '2 muỗng canh' },
        pantry: true,
      },
      {
        en: 'Sugar', yue: '糖', zh: '糖', vi: 'Đường',
        amount: { en: '1 tbsp', yue: '1湯匙', zh: '1汤匙', vi: '1 muỗng canh' },
        pantry: true,
      },
      {
        en: 'Cooking oil', yue: '油', zh: '食用油', vi: 'Dầu ăn',
        amount: { en: '1/4 cup', yue: '1/4杯', zh: '1/4杯', vi: '1/4 chén' },
        pantry: true,
      },
      {
        en: 'Baguette, to serve', yue: '法包，伴食', zh: '法棍，配着吃', vi: 'Bánh mì, để chấm',
        amount: { en: '1', yue: '1條', zh: '1根', vi: '1 ổ' },
        match: 'baguette',
        optional: true,
      },
    ],
    steps: [
      {
        en: 'Finely chop 1 lemongrass stalk; cut the others into lengths and bruise them. Marinate the chicken with 2 tbsp curry powder, the fish sauce, sugar, chopped lemongrass and half the shallots and garlic.',
        yue: '1枝香茅切到好碎，其餘切段拍扁。雞用2湯匙咖喱粉、魚露、糖、香茅碎同一半乾蔥蒜蓉醃住。',
        zh: '1根香茅切得很碎，其余切段拍扁。鸡块用2汤匙咖喱粉、鱼露、糖、香茅碎和一半的红葱头、蒜末腌着。',
        vi: 'Băm nhuyễn 1 cây sả, mấy cây còn lại cắt khúc đập dập. Ướp gà với 2 muỗng canh bột cà ri, nước mắm, đường, sả băm và một nửa hành tím, tỏi.',
        min: 30,
      },
      {
        en: 'Peel the potatoes, sweet potato and carrots and cut into large chunks. Fry the potatoes and sweet potato in the oil until the edges are golden, then lift them out.',
        yue: '薯仔、番薯同紅蘿蔔批皮，切大舊。薯仔同番薯落油煎到邊位金黃，撈起。',
        zh: '土豆、红薯和胡萝卜去皮，切大块。土豆和红薯下油煎到边缘金黄，盛出。',
        vi: 'Gọt vỏ khoai tây, khoai lang, cà rốt, cắt miếng to. Chiên sơ khoai tây và khoai lang cho vàng cạnh rồi vớt ra.',
      },
      {
        en: 'In the same pot, fry the rest of the shallots and garlic, the bruised lemongrass and 1 tbsp curry powder until fragrant. Add the chicken and onion and brown for about 5 minutes.',
        yue: '用返同一個煲，落剩低嘅乾蔥、蒜蓉、香茅段同1湯匙咖喱粉炒香，再落雞同洋蔥炒大約5分鐘，炒到雞皮微黃。',
        zh: '用同一口锅，下剩下的红葱头、蒜末、香茅段和1汤匙咖喱粉炒香，再放鸡块和洋葱炒约5分钟，炒到鸡皮微黄。',
        vi: 'Cũng nồi đó, phi thơm phần hành tỏi còn lại, sả đập dập và 1 muỗng canh bột cà ri. Cho gà và hành tây vào xào săn khoảng 5 phút.',
      },
      {
        en: 'Add about 3 cups of water, just to cover, and the carrots. Cover and simmer on low.',
        yue: '加大約3杯水，啱啱浸過雞，落紅蘿蔔。冚蓋細火煮。',
        zh: '加约3杯水，刚好没过鸡块，放胡萝卜。盖上盖子小火煮。',
        vi: 'Đổ khoảng 3 chén nước, vừa ngập gà, cho cà rốt vào. Đậy nắp, hầm lửa nhỏ.',
        min: 20,
      },
      {
        en: 'Add the potatoes, sweet potato and coconut milk and simmer gently, without boiling hard, until the vegetables are tender and the chicken is cooked through with clear juices.',
        yue: '落薯仔、番薯同椰汁，細火慢慢煮，唔好大滾，煮到啲菜腍晒，雞熟透，流出嚟嘅汁係清嘅。',
        zh: '放土豆、红薯和椰浆，小火慢慢煮，不要大滚，煮到蔬菜软烂，鸡肉熟透，流出的汁是清的。',
        vi: 'Cho khoai tây, khoai lang và nước cốt dừa vào, nấu liu riu, đừng để sôi bùng, đến khi khoai mềm, gà chín kỹ, nước thịt chảy ra trong.',
        min: 15,
      },
      {
        en: 'Taste and adjust with fish sauce or sugar. Serve with baguette, rice or rice vermicelli.',
        yue: '試味，用魚露或者糖調吓。配法包、白飯或者檬粉食。',
        zh: '尝一下，用鱼露或糖调味。配法棍、米饭或米粉吃。',
        vi: 'Nêm nếm lại với nước mắm hoặc đường. Ăn với bánh mì, cơm hoặc bún.',
      },
    ],
    tip: {
      en: 'Add the coconut milk last and keep it at a gentle simmer, since a hard boil makes it split. Frying the potatoes first keeps them from falling apart.',
      yue: '椰汁最後先落，用細火慢慢煮，大滾會油水分離。薯仔先煎過就唔會煮到散晒。',
      zh: '椰浆最后才放，小火慢煮，大火滚了会油水分离。土豆先煎过就不会煮散。',
      vi: 'Nước cốt dừa cho vào sau cùng và chỉ nấu liu riu, sôi mạnh sẽ bị tách dầu. Khoai chiên sơ trước thì không bị nát.',
    },
  },

  // Canh cà chua trứng
  {
    id: 'canh-ca-chua',
    serves: 4,
    prepMin: 10,
    cookMin: 12,
    ingredients: [
      {
        en: 'Tomatoes', yue: '番茄', zh: '番茄', vi: 'Cà chua',
        amount: { en: '3', yue: '3個', zh: '3个', vi: '3 quả' },
        match: 'tomato',
      },
      {
        en: 'Eggs', yue: '雞蛋', zh: '鸡蛋', vi: 'Trứng gà',
        amount: { en: '2', yue: '2隻', zh: '2个', vi: '2 quả' },
        match: 'egg',
      },
      {
        en: 'Green onions, chopped', yue: '蔥，切粒', zh: '葱，切碎', vi: 'Hành lá cắt nhỏ',
        amount: { en: '2 stalks', yue: '2棵', zh: '2根', vi: '2 cây' },
        match: 'green onion|cilantro',
      },
      {
        en: 'Cilantro, chopped', yue: '芫荽，切碎', zh: '香菜，切碎', vi: 'Ngò rí cắt nhỏ',
        amount: { en: 'a few sprigs', yue: '幾棵', zh: '几根', vi: 'vài nhánh' },
        match: 'green onion|cilantro',
        optional: true,
      },
      {
        en: 'Shallot, minced', yue: '乾蔥，切碎', zh: '红葱头，切碎', vi: 'Hành tím băm',
        amount: { en: '1', yue: '1粒', zh: '1个', vi: '1 củ' },
        pantry: true,
      },
      {
        en: 'Cooking oil', yue: '油', zh: '食用油', vi: 'Dầu ăn',
        amount: { en: '1 tbsp', yue: '1湯匙', zh: '1汤匙', vi: '1 muỗng canh' },
        pantry: true,
      },
      {
        en: 'Fish sauce', yue: '魚露', zh: '鱼露', vi: 'Nước mắm',
        amount: { en: '1 1/2 tbsp', yue: '1湯匙半', zh: '1汤匙半', vi: '1 muỗng canh rưỡi' },
        pantry: true,
      },
      {
        en: 'Sugar', yue: '糖', zh: '糖', vi: 'Đường',
        amount: { en: '1/2 tsp', yue: '半茶匙', zh: '半茶匙', vi: '1/2 muỗng cà phê' },
        pantry: true,
      },
      {
        en: 'Salt', yue: '鹽', zh: '盐', vi: 'Muối',
        amount: { en: '', yue: '', zh: '', vi: '' },
        pantry: true,
      },
      {
        en: 'Black pepper', yue: '黑椒粉', zh: '黑胡椒粉', vi: 'Tiêu',
        amount: { en: '', yue: '', zh: '', vi: '' },
        pantry: true,
      },
    ],
    steps: [
      {
        en: 'Cut the tomatoes into wedges. Beat the eggs with a pinch of salt.',
        yue: '番茄切角。雞蛋加少少鹽打勻。',
        zh: '番茄切块。鸡蛋加少许盐打散。',
        vi: 'Cà chua cắt múi cau. Đánh tan trứng với chút muối.',
      },
      {
        en: 'Heat the oil over medium, fry the shallot until fragrant, then add the tomatoes and a pinch of salt and stir for 2 to 3 minutes until soft.',
        yue: '中火燒熱油，落乾蔥炒香，再落番茄同少少鹽炒2至3分鐘，炒到軟身。',
        zh: '中火烧热油，下红葱头炒香，再放番茄和少许盐炒2到3分钟，炒到变软。',
        vi: 'Đun dầu lửa vừa, phi thơm hành tím, cho cà chua và chút muối vào xào 2–3 phút cho mềm.',
      },
      {
        en: 'Add 5 cups of water, bring to a boil and simmer so the tomato flavors the soup.',
        yue: '加5杯水煲滾，再滾一陣等番茄味出晒嚟。',
        zh: '加5杯水烧开，再煮一会儿让番茄味出来。',
        vi: 'Đổ 5 chén nước vào, đun sôi rồi nấu thêm cho nước canh ngọt vị cà chua.',
        min: 3,
      },
      {
        en: 'Season with the fish sauce and sugar. Turn the heat down to a gentle simmer and pour in the eggs in a thin stream while stirring slowly, then cook for 1 minute.',
        yue: '落魚露同糖。轉細火，一路慢慢攪一路將蛋液幼幼咁倒落去，再煮1分鐘。',
        zh: '加鱼露和糖。转小火，一边慢慢搅一边把蛋液细细地倒进去，再煮1分钟。',
        vi: 'Nêm nước mắm và đường. Hạ lửa nhỏ, vừa khuấy nhẹ vừa rót trứng thành dòng nhỏ vào nồi, nấu thêm 1 phút.',
      },
      {
        en: 'Turn off the heat and add the green onions, cilantro and a little pepper.',
        yue: '熄火，落蔥、芫荽同少少黑椒粉。',
        zh: '关火，放葱、香菜和少许胡椒粉。',
        vi: 'Tắt bếp, cho hành lá, ngò rí và chút tiêu vào.',
      },
    ],
    tip: {
      en: 'Pour the egg slowly and stir gently, so it forms soft ribbons and the soup stays clear.',
      yue: '蛋液要慢慢倒、輕輕攪，蛋花先會滑，湯又清。',
      zh: '蛋液要慢慢倒、轻轻搅，蛋花才嫩，汤也清。',
      vi: 'Rót trứng từ từ và khuấy nhẹ tay thì trứng nở thành vân mềm, nước canh lại trong.',
    },
  },
];
