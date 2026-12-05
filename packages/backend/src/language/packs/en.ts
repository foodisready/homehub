import type { LanguagePack } from '../pack';

export const en = {
  code: 'en', name: 'English', native: 'English', status: 'complete', script: 'latin',
  list: { sep: ', ', and: ' and ' },
  duration: { hour: { one: '{n} hour', other: '{n} hours' }, minute: { one: '{n} minute', other: '{n} minutes' }, join: ' ' },
} satisfies LanguagePack;
