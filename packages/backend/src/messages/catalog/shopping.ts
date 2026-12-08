/** The shopping list, by voice and in Chat (family/shopping.ts). */
import type { Entry } from './entry';

export const shopping = {
  'shopping.added': {
    en: 'Added {items:and} to the shopping list.', yue: '已經將{items:list}加咗落購物清單。',
    zh: '已把{items:list}加到购物清单。', vi: 'Đã thêm {items:and} vào danh sách mua sắm.',
    params: ['items'],
  },
  'shopping.already': {
    en: '{items:cap} {items:are} already on the shopping list.', yue: '{items:list}已經喺購物清單度。',
    zh: '{items:list}已经在购物清单上了。', vi: '{items:cap} đã có trong danh sách mua sắm.',
    params: ['items'],
  },
  'shopping.added_already': {
    en: 'Added {added:and} to the shopping list. {already:cap} {already:are} on it already.',
    yue: '已經將{added:list}加咗落購物清單。{already:list}本身已經有。',
    zh: '已把{added:list}加到购物清单。{already:list}本来就有。',
    vi: 'Đã thêm {added:and} vào danh sách mua sắm. {already:cap} đã có sẵn.',
    params: ['added', 'already'],
  },
  'shopping.list': {
    en: 'On the shopping list: {items:and}.', yue: '購物清單有：{items:list}。',
    zh: '购物清单上有：{items:list}。', vi: 'Danh sách mua sắm có: {items:and}.',
    params: ['items'],
  },
  'shopping.list_more': {
    en: 'On the shopping list: {items:list}, and {more} more.', yue: '購物清單有：{items:list}，仲有{more}樣。',
    zh: '购物清单上有：{items:list}，还有{more}样。', vi: 'Danh sách mua sắm có: {items:list}, và {more} món nữa.',
    params: ['items', 'more'], note: 'A long list, read out: the first 12, then how many more',
  },
  'shopping.empty': {
    en: 'The shopping list is empty.', yue: '購物清單冇嘢。', zh: '购物清单是空的。', vi: 'Danh sách mua sắm đang trống.',
  },
  'shopping.removed': {
    en: 'Took {items:and} off the shopping list.', yue: '已經將{items:list}由購物清單剔走。',
    zh: '已把{items:list}从购物清单删除。', vi: 'Đã xóa {items:and} khỏi danh sách mua sắm.',
    params: ['items'],
  },
  'shopping.not_on': {
    en: '{items:cap} {items:are} not on the shopping list.', yue: '購物清單冇{items:list}。',
    zh: '购物清单上没有{items:list}。', vi: 'Danh sách mua sắm không có {items:and}.',
    params: ['items'],
  },
} as const satisfies Record<string, Entry>;
