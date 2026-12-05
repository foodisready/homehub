import type { LanguagePack } from '../pack';

export const zh = {
  code: 'zh', name: 'Mandarin', native: '普通话', status: 'complete', script: 'han',
  list: { sep: '、', and: '和' },
  duration: { hour: { one: '{n}小时', other: '{n}小时' }, minute: { one: '{n}分钟', other: '{n}分钟' }, join: '' },
} satisfies LanguagePack;
