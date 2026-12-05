/** Which language a piece of text is in (language/lang.ts). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { chineseLang, detectLang, hasVietnamese } from './lang';

describe('Telling the four languages apart', () => {
  it('reads each language', () => {
    for (const [text, lang] of [
      ['turn on the kitchen lights', 'en'], ['熄廚房燈', 'yue'], ['关厨房灯', 'zh'], ['tắt đèn bếp', 'vi'],
      ['掃地機做緊咩？', 'yue'], ['扫地机在做什么？', 'zh'], ['Mấy giờ rồi nhé', 'vi'],
    ] as const) assert.equal(detectLang(text), lang, text);
  });

  it('a Cantonese word beats simplified characters: speech recognition writes Cantonese in them too', () => {
    assert.equal(chineseLang('而家几点钟'), 'yue');
    assert.equal(chineseLang('佢哋喺边'), 'yue');
    assert.equal(chineseLang('现在几点钟'), 'zh');
  });

  it('falls back to what the speaker heard, then Cantonese', () => {
    assert.equal(chineseLang('廚房燈', 'zh'), 'zh');
    assert.equal(chineseLang('廚房燈'), 'yue');
    assert.equal(chineseLang('廚房燈', 'yue'), 'yue');
  });

  it('strict counts only letters no other language uses', () => {
    assert.equal(hasVietnamese('café'), true, 'é is Vietnamese too (nhé)');
    assert.equal(hasVietnamese('café', true), false);
    assert.equal(hasVietnamese('bếp', true), true);
    assert.equal(detectLang('café au lait', { strict: true }), 'en');
  });
});
