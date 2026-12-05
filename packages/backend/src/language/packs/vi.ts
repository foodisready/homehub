import type { LanguagePack } from '../pack';

export const vi = {
  code: 'vi', name: 'Vietnamese', native: 'Tiếng Việt', status: 'complete', script: 'latin',
  list: { sep: ', ', and: ' và ' },
  duration: { hour: { one: '{n} tiếng', other: '{n} tiếng' }, minute: { one: '{n} phút', other: '{n} phút' }, join: ' ' },
  detect: {
    // ă â đ ê ô ơ ư, and vowels with a dot below or a hook above: no other language here writes them.
    only: /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỷỹỵ]/i,
    // Grave, acute and tilde vowels: Vietnamese (có, là, mã), but Spanish and French write some too.
    shared: /[àáãèéìíĩòóõùúũỳý]/i,
  },
} satisfies LanguagePack;
