/**
 * Gentle movement to follow at home: the standing Eight-Form Tai Chi (八式太極拳, the short form taught for health,
 * with its opening and closing), and a seated set for anyone less steady on their feet. Written once for HomeHub,
 * in English, Cantonese, Mandarin and Vietnamese, and built in: it works without the internet.
 *
 * Each move is said on a speaker, step by step (family/movement/session.ts), and drawn in the app as a slow figure
 * (`pose`, the drawing the app shows). Slow, small and comfortable: nothing should hurt, and the balance moves are
 * done holding a chair.
 */
import type { Words } from '../recipes/types';

export interface Move {
  id: string;
  name: Words;
  /** What to do, said on the speaker and shown in the app: two or three short sentences. */
  cue: Words;
  /** How long it's done, in seconds, after the cue is said. */
  seconds: number;
  /** The app's drawing of it (frontend features/family/movement-figure.ts). */
  pose: string;
  /** Done standing on one leg: holding a chair is said, and shown. */
  balance?: true;
}

export interface Routine {
  id: string;
  name: Words;
  about: Words;
  /** Standing or seated. */
  seated: boolean;
  moves: Move[];
  /** Said first and last. */
  start: Words;
  end: Words;
}

const W = (en: string, yue: string, zh: string, vi: string): Words => ({ en, yue, zh, vi });

export const ROUTINES: Routine[] = [
  {
    id: 'tai-chi-8',
    name: W('Eight-Form Tai Chi', '八式太極拳', '八式太极拳', 'Thái cực quyền 8 thức'),
    about: W('The short standing form, slow and gentle: about 10 minutes. Hold a chair for the balance moves.',
      '企住做嘅短套路，慢慢做，大約十分鐘。金雞獨立同蹬腳可以扶住張櫈。',
      '站着做的短套路，慢慢做，大约十分钟。金鸡独立和蹬脚可以扶着椅子。',
      'Bài đứng ngắn, chậm và nhẹ nhàng: khoảng 10 phút. Vịn ghế khi làm các động tác giữ thăng bằng.'),
    seated: false,
    start: W("Let's do Eight-Form Tai Chi together. Stand tall, feet together, shoulders relaxed. Breathe slowly.",
      '我哋一齊打八式太極拳。企直，雙腳併埋，膊頭放鬆，慢慢呼吸。',
      '我们一起打八式太极拳。站直，双脚并拢，肩膀放松，慢慢呼吸。',
      'Cùng tập Thái cực quyền 8 thức nào. Đứng thẳng, hai chân khép, vai thả lỏng. Thở chậm.'),
    end: W('Well done. Stand quietly for a moment and feel your breathing. See you tomorrow.',
      '做得好好。企定一陣，感受吓自己嘅呼吸。聽日見。',
      '做得很好。静静站一会儿，感受一下自己的呼吸。明天见。',
      'Làm tốt lắm. Đứng yên một lát và cảm nhận hơi thở. Hẹn gặp ngày mai.'),
    moves: [
      { id: 'commencing', pose: 'commencing', seconds: 45,
        name: W('Commencing', '起勢', '起势', 'Khởi thế'),
        cue: W('Step your left foot out to shoulder width. Breathe in and float both arms up to shoulder height; breathe out and press them gently down as you bend your knees a little.',
          '左腳向左踏開，同膊頭一樣闊。吸氣，雙手慢慢升到膊頭咁高；呼氣，雙手輕輕按落，膝頭微微屈。',
          '左脚向左迈开，与肩同宽。吸气，双手慢慢抬到肩高；呼气，双手轻轻下按，膝盖微屈。',
          'Bước chân trái ra rộng bằng vai. Hít vào, nâng hai tay lên ngang vai; thở ra, nhẹ nhàng ấn tay xuống và hơi khuỵu gối.') },
      { id: 'repulse-monkey', pose: 'repulse-monkey', seconds: 60,
        name: W('Repulse Monkey', '卷肱勢', '卷肱势', 'Đảo quyển hồng'),
        cue: W('Turn your waist and let one hand circle back behind you, then push it forward past your ear while the other hand draws back to your hip. Change sides, slowly, left and right.',
          '轉腰，一隻手向後畫個圈，再經過耳邊向前推，另一隻手收返嚟腰邊。左右交替，慢慢做。',
          '转腰，一只手向后画圈，再经过耳边向前推，另一只手收回到腰边。左右交替，慢慢做。',
          'Xoay eo, một tay vòng ra sau rồi đẩy về phía trước ngang tai, tay kia rút về bên hông. Đổi bên, chậm rãi, trái rồi phải.') },
      { id: 'brush-knee', pose: 'brush-knee', seconds: 60,
        name: W('Brush Knee', '摟膝拗步', '搂膝拗步', 'Lâu tất ảo bộ'),
        cue: W('Step forward, heel first. One hand brushes past your knee as the other pushes forward from your ear. Shift your weight slowly onto the front foot, then change sides.',
          '向前踏一步，腳踭先落地。一隻手喺膝頭前面掃過，另一隻手由耳邊向前推。慢慢將重心移去前腳，再換邊。',
          '向前迈一步，脚跟先着地。一只手从膝前搂过，另一只手从耳边向前推。慢慢把重心移到前脚，再换边。',
          'Bước tới, gót chân chạm trước. Một tay lướt qua đầu gối, tay kia đẩy ra trước từ bên tai. Chuyển trọng tâm từ từ sang chân trước, rồi đổi bên.') },
      { id: 'wild-horse', pose: 'wild-horse', seconds: 60,
        name: W("Part the Wild Horse's Mane", '野馬分鬃', '野马分鬃', 'Dã mã phân tông'),
        cue: W('Hold an imaginary ball at your chest. Step out to the side and let your hands part: one rises in front to eye level, the other settles by your hip. Change sides.',
          '雙手喺胸前好似抱住個波。向側踏出，雙手分開：一隻升到眼咁高，一隻落返去腰邊。再換邊。',
          '双手在胸前像抱着一个球。向侧迈出，双手分开：一只升到眼睛高度，一只落到腰边。再换边。',
          'Hai tay ôm quả bóng tưởng tượng trước ngực. Bước sang bên và tách hai tay: một tay nâng ngang mắt, tay kia hạ bên hông. Đổi bên.') },
      { id: 'cloud-hands', pose: 'cloud-hands', seconds: 75,
        name: W('Cloud Hands', '雲手', '云手', 'Vân thủ'),
        cue: W('Let your hands float in slow circles in front of you, one high and one low, as your waist turns side to side. Step sideways gently if you like. Eyes follow the upper hand.',
          '雙手喺面前慢慢畫圈，一隻高一隻低，腰隨住左右轉。想嘅話可以輕輕橫行。眼睇住上面嗰隻手。',
          '双手在面前慢慢画圈，一只高一只低，腰随着左右转。想的话可以轻轻横移。眼睛看着上面那只手。',
          'Hai tay vẽ vòng tròn chậm trước mặt, một tay cao một tay thấp, eo xoay qua lại. Có thể bước ngang nhẹ nhàng. Mắt nhìn theo tay trên.') },
      { id: 'golden-rooster', pose: 'golden-rooster', seconds: 45, balance: true,
        name: W('Golden Rooster Stands on One Leg', '金雞獨立', '金鸡独立', 'Kim kê độc lập'),
        cue: W('Hold a chair if you like. Slowly raise one knee a little as the same hand rises in front of you; the other hand rests by your hip. Lower it gently, then the other side.',
          '可以扶住張櫈。慢慢提起一邊膝頭，唔使提好高，同一邊隻手升起；另一隻手放喺腰邊。輕輕放低，再換邊。',
          '可以扶着椅子。慢慢抬起一边膝盖，不用抬太高，同一边的手抬起；另一只手放在腰边。轻轻放下，再换边。',
          'Có thể vịn ghế. Từ từ nâng một đầu gối lên một chút, tay cùng bên nâng lên; tay kia đặt bên hông. Hạ xuống nhẹ nhàng, rồi đổi bên.') },
      { id: 'heel-kick', pose: 'heel-kick', seconds: 45, balance: true,
        name: W('Heel Kick', '蹬腳', '蹬脚', 'Đăng cước'),
        cue: W('Hold a chair. Cross your wrists in front of your chest, then open your arms wide as you push one heel forward, only a little, low and slow. Bring it back, then the other side.',
          '扶住張櫈。雙手喺胸前交叉，再向兩邊打開，同時一隻腳踭慢慢向前蹬，低低哋、慢慢嚟。收返，再換邊。',
          '扶着椅子。双手在胸前交叉，再向两边打开，同时一只脚跟慢慢向前蹬，低一点、慢慢来。收回，再换边。',
          'Vịn ghế. Bắt chéo cổ tay trước ngực, rồi mở rộng hai tay đồng thời đẩy gót chân ra trước, thấp và chậm. Thu về, rồi đổi bên.') },
      { id: 'grasp-sparrow', pose: 'grasp-sparrow', seconds: 75,
        name: W("Grasp the Sparrow's Tail", '攬雀尾', '揽雀尾', 'Lãm tước vĩ'),
        cue: W('Ward off: raise your forearm in front of your chest. Roll back: draw both hands back as you sit into the back leg. Press: hands together, push forward. Push: separate and push gently. Then the other side.',
          '掤：前臂升到胸前。捋：雙手向後收，坐落後腳。擠：雙手合埋向前擠。按：分開輕輕向前推。再做另一邊。',
          '掤：前臂抬到胸前。捋：双手向后收，坐到后脚。挤：双手合拢向前挤。按：分开轻轻向前推。再做另一边。',
          'Bằng: nâng cẳng tay trước ngực. Lý: kéo hai tay về sau, ngồi vào chân sau. Tễ: chụm tay đẩy tới. Án: tách tay đẩy nhẹ. Rồi bên kia.') },
      { id: 'cross-hands', pose: 'cross-hands', seconds: 40,
        name: W('Cross Hands', '十字手', '十字手', 'Thập tự thủ'),
        cue: W('Open both arms wide in a big circle, then bring them down and up to cross your wrists in front of your chest as your feet come back to shoulder width.',
          '雙手向兩邊打開畫個大圈，再由下面升返上嚟，喺胸前交叉，雙腳收返同膊頭一樣闊。',
          '双手向两边打开画一个大圈，再从下面升上来，在胸前交叉，双脚收回与肩同宽。',
          'Mở rộng hai tay thành vòng lớn, rồi đưa xuống và lên, bắt chéo cổ tay trước ngực, hai chân thu về rộng bằng vai.') },
      { id: 'closing', pose: 'closing', seconds: 40,
        name: W('Closing', '收勢', '收势', 'Thu thế'),
        cue: W('Turn your palms down and let your arms float slowly down to your sides as you breathe out. Bring your left foot back next to your right. Stand still.',
          '雙手反轉掌心向下，慢慢落返兩邊，同時呼氣。左腳收返埋右腳隔籬。企定。',
          '双手翻掌向下，慢慢落到两边，同时呼气。左脚收回到右脚旁边。站定。',
          'Lật lòng bàn tay xuống, từ từ hạ tay về hai bên khi thở ra. Thu chân trái về cạnh chân phải. Đứng yên.') },
    ],
  },
  {
    id: 'seated-stretch',
    name: W('Seated Tai Chi and Stretches', '坐式太極伸展', '坐式太极伸展', 'Thái cực và giãn cơ ngồi'),
    about: W('Done sitting on a firm chair, feet flat on the floor: about 7 minutes. Good for stiff joints.',
      '坐喺張實淨嘅櫈度做，雙腳平放喺地下，大約七分鐘。關節硬嘅話都啱做。',
      '坐在结实的椅子上做，双脚平放在地上，大约七分钟。关节僵硬也适合做。',
      'Ngồi trên ghế chắc chắn, hai bàn chân đặt phẳng trên sàn: khoảng 7 phút. Tốt cho khớp bị cứng.'),
    seated: true,
    start: W("Let's stretch together. Sit near the front of a firm chair, back tall, feet flat on the floor. Breathe slowly.",
      '我哋一齊伸展吓。坐喺張實淨嘅櫈前面少少，背脊挺直，雙腳平放喺地下，慢慢呼吸。',
      '我们一起伸展一下。坐在结实的椅子前面一点，背挺直，双脚平放在地上，慢慢呼吸。',
      'Cùng giãn cơ nào. Ngồi gần mép trước của ghế chắc chắn, lưng thẳng, chân đặt phẳng. Thở chậm.'),
    end: W('Well done. Sit quietly and take three slow breaths. See you tomorrow.',
      '做得好好。靜靜坐一陣，慢慢吸三啖氣。聽日見。',
      '做得很好。静静坐一会儿，慢慢做三次深呼吸。明天见。',
      'Làm tốt lắm. Ngồi yên và hít thở chậm ba lần. Hẹn gặp ngày mai.'),
    moves: [
      { id: 'breathing', pose: 'seated-breathing', seconds: 40,
        name: W('Deep Breathing', '深呼吸', '深呼吸', 'Hít thở sâu'),
        cue: W('Rest your hands on your belly. Breathe in slowly through your nose and feel your belly rise; breathe out slowly through your mouth.',
          '雙手放喺肚上面。用鼻慢慢吸氣，感覺個肚脹起；再用口慢慢呼氣。',
          '双手放在肚子上。用鼻子慢慢吸气，感觉肚子鼓起；再用嘴慢慢呼气。',
          'Đặt hai tay lên bụng. Hít vào chậm bằng mũi, cảm nhận bụng phồng lên; thở ra chậm bằng miệng.') },
      { id: 'neck-turns', pose: 'seated-neck', seconds: 40,
        name: W('Neck Turns', '轉頸', '转颈', 'Xoay cổ'),
        cue: W('Slowly turn your head to look over one shoulder, then back to the middle, then the other side. Gently, never further than is comfortable.',
          '慢慢轉頭望向一邊膊頭，返返中間，再望另一邊。輕輕哋，唔好轉到唔舒服。',
          '慢慢转头看向一边肩膀，回到中间，再看另一边。轻轻地，不要转到不舒服。',
          'Từ từ quay đầu nhìn qua một bên vai, về giữa, rồi bên kia. Nhẹ nhàng, đừng quay quá mức thoải mái.') },
      { id: 'shoulder-rolls', pose: 'seated-shoulders', seconds: 40,
        name: W('Shoulder Rolls', '轉膊頭', '转肩膀', 'Xoay vai'),
        cue: W('Lift your shoulders up towards your ears, roll them back, and let them drop. Slow circles, five times, then roll them forward.',
          '膊頭向上提近耳仔，向後轉，再放鬆落嚟。慢慢轉五次，再向前轉。',
          '肩膀向上提近耳朵，向后转，再放松落下。慢慢转五次，再向前转。',
          'Nâng vai lên gần tai, xoay ra sau, rồi thả xuống. Xoay chậm năm lần, rồi xoay về phía trước.') },
      { id: 'seated-cloud-hands', pose: 'seated-cloud-hands', seconds: 60,
        name: W('Seated Cloud Hands', '坐式雲手', '坐式云手', 'Vân thủ ngồi'),
        cue: W('Let your hands float in slow circles in front of you, one high and one low, turning gently from your waist. Eyes follow the upper hand.',
          '雙手喺面前慢慢畫圈，一隻高一隻低，由腰輕輕轉動。眼睇住上面嗰隻手。',
          '双手在面前慢慢画圈，一只高一只低，从腰部轻轻转动。眼睛看着上面那只手。',
          'Hai tay vẽ vòng tròn chậm trước mặt, một cao một thấp, xoay nhẹ từ eo. Mắt nhìn theo tay trên.') },
      { id: 'open-chest', pose: 'seated-open-chest', seconds: 40,
        name: W('Open the Chest', '擴胸', '扩胸', 'Mở ngực'),
        cue: W('Bring your palms together in front of your chest. Breathe in and open your arms wide to the sides; breathe out and bring them back together.',
          '雙手掌喺胸前合埋。吸氣，雙手向兩邊打開；呼氣，再合返埋。',
          '双手掌在胸前合拢。吸气，双手向两边打开；呼气，再合拢。',
          'Chắp hai lòng bàn tay trước ngực. Hít vào, mở rộng hai tay sang hai bên; thở ra, chắp lại.') },
      { id: 'seated-twist', pose: 'seated-twist', seconds: 40,
        name: W('Seated Twist', '坐式轉腰', '坐式转腰', 'Xoay eo ngồi'),
        cue: W('Sit tall. Place one hand on the opposite knee and gently turn your upper body to look behind you. Breathe, come back, then the other side.',
          '坐直。一隻手放喺對面膝頭，上身輕輕轉向後面。呼吸，返返中間，再轉另一邊。',
          '坐直。一只手放在对面膝盖上，上身轻轻转向后面。呼吸，回到中间，再转另一边。',
          'Ngồi thẳng. Đặt một tay lên đầu gối đối diện, nhẹ nhàng xoay thân trên nhìn ra sau. Thở, về giữa, rồi bên kia.') },
      { id: 'wrists-ankles', pose: 'seated-circles', seconds: 45,
        name: W('Wrist and Ankle Circles', '手腕腳腕轉圈', '手腕脚踝转圈', 'Xoay cổ tay và cổ chân'),
        cue: W('Hold your arms out and draw slow circles with your wrists. Lift one foot a little and circle the ankle, then the other foot.',
          '雙手伸出嚟，手腕慢慢轉圈。提起一隻腳少少，腳腕轉圈，再換另一隻。',
          '双手伸出来，手腕慢慢转圈。抬起一只脚一点，脚踝转圈，再换另一只。',
          'Duỗi hai tay ra và xoay cổ tay chậm. Nhấc một chân lên một chút và xoay cổ chân, rồi đổi chân.') },
      { id: 'knee-lifts', pose: 'seated-knees', seconds: 45,
        name: W('Knee Lifts', '提膝', '提膝', 'Nâng gối'),
        cue: W('Hold the sides of the chair. Slowly lift one knee a little, hold for a breath, and lower it. Then the other knee.',
          '扶住櫈邊。慢慢提起一邊膝頭少少，停一啖氣，再放低。再換另一邊。',
          '扶着椅子两边。慢慢抬起一边膝盖一点，停一口气，再放下。再换另一边。',
          'Vịn hai bên ghế. Từ từ nâng một đầu gối lên một chút, giữ một hơi thở, rồi hạ xuống. Rồi đổi bên.') },
    ],
  },
];

export function routineById(id: string): Routine | null {
  return ROUTINES.find((r) => r.id === id) ?? null;
}

/** How long a routine takes, in seconds: each move, and about 8 s for each cue to be said. */
export function routineSeconds(r: Routine): number {
  return r.moves.reduce((n, m) => n + m.seconds + 8, 16);
}
