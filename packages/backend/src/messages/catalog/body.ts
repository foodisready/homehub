/**
 * The bathroom scale (body/question.ts): "how much do I weigh?", 我而家幾重？, 我现在多重？, "tôi nặng bao nhiêu?".
 */
import type { Entry } from './entry';

export const body = {
  'body.weight.lb': { en: '{n} lb', yue: '{n}磅', zh: '{n}磅', vi: '{n} pound', params: ['n'] },
  'body.weight.kg': { en: '{n} kg', yue: '{n}公斤', zh: '{n}公斤', vi: '{n} kg', params: ['n'] },
  'body.weighed_you': {
    en: 'You weighed {weight} {when}.', yue: '你{when}磅咗{weight}。', zh: '你{when}称了{weight}。', vi: 'Bạn cân {when} được {weight}.',
    params: ['weight', 'when'], note: 'when: purchases.period.today, purchases.period.yesterday or "on" a purchases.date',
  },
  'body.weighed_named': {
    en: '{name} weighed {weight} {when}.', yue: '{name}{when}磅咗{weight}。', zh: '{name}{when}称了{weight}。', vi: '{name} cân {when} được {weight}.',
    params: ['name', 'weight', 'when'],
  },
  'body.on_day': { en: 'on {date}', yue: '{date}', zh: '{date}', vi: '{date}', params: ['date'], note: 'date: purchases.date' },
  'body.fat': { en: 'Body fat {pct}%.', yue: '體脂{pct}%。', zh: '体脂{pct}%。', vi: 'Mỡ cơ thể {pct}%.', params: ['pct'] },
  'body.change_less': {
    en: 'That’s {diff} less than a week before.', yue: '比一個星期前輕咗{diff}。', zh: '比一周前轻了{diff}。', vi: 'Nhẹ hơn một tuần trước {diff}.',
    params: ['diff'],
  },
  'body.change_more': {
    en: 'That’s {diff} more than a week before.', yue: '比一個星期前重咗{diff}。', zh: '比一周前重了{diff}。', vi: 'Nặng hơn một tuần trước {diff}.',
    params: ['diff'],
  },
  'body.change_same': {
    en: 'The same as a week before.', yue: '同一個星期前一樣。', zh: '跟一周前一样。', vi: 'Bằng một tuần trước.',
  },
  'body.no_profile': {
    en: 'You don’t have a body profile yet: set one up on the Body page, then step on the scale.',
    yue: '你未有身體資料：喺「身體」頁設定好，再企上磅。',
    zh: '你还没有身体资料：在“身体”页设置好，再站上秤。',
    vi: 'Bạn chưa có hồ sơ cơ thể: hãy tạo trên trang Cơ thể, rồi bước lên cân.',
  },
  'body.no_weigh_in': {
    en: 'No weigh-in yet: step on the scale barefoot, and it shows on the Body page.',
    yue: '未有磅過：赤腳企上磅，就會喺「身體」頁見到。',
    zh: '还没有称过：光脚站上秤，就会在“身体”页看到。',
    vi: 'Chưa có lần cân nào: hãy đi chân trần bước lên cân, kết quả sẽ hiện trên trang Cơ thể.',
  },
  'body.who_unknown': {
    en: 'I can’t tell who’s asking. Step on the scale first, or look on the Body page.',
    yue: '我唔知係邊個問。你可以先企上磅，或者睇「身體」頁。',
    zh: '我不知道是谁在问。可以先站上秤，或者看“身体”页。',
    vi: 'Tôi không biết ai đang hỏi. Hãy bước lên cân trước, hoặc xem trang Cơ thể.',
  },
} as const satisfies Record<string, Entry>;
