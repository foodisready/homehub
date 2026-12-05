import type { LanguagePack } from '../pack';

export const yue = {
  code: 'yue', name: 'Cantonese', native: '廣東話', status: 'complete', script: 'han',
  list: { sep: '、', and: '同' },
  duration: { hour: { one: '{n}個鐘', other: '{n}個鐘' }, minute: { one: '{n}分鐘', other: '{n}分鐘' }, join: '' },
} satisfies LanguagePack;
