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

describe('Cantonese or Mandarin: the one rule (2026-12-05)', () => {
  it('a Cantonese word beats the recogniser\'s label and simplified characters', () => {
    assert.equal(chineseLang('掃地機識邊啲房', 'zh'), 'yue');
    assert.equal(chineseLang('听日会唔会落雨'), 'yue');
    assert.equal(chineseLang('閂車房門'), 'yue');
    assert.equal(chineseLang('車房門閂咗未'), 'yue');
  });

  it('then the label, then simplified characters or Mandarin words', () => {
    assert.equal(chineseLang('廚房調到21度', 'zh'), 'zh');
    assert.equal(chineseLang('开厨房灯', 'yue'), 'yue', 'Cantonese speech written in simplified characters');
    assert.equal(chineseLang('播放周杰伦的专辑'), 'zh');
    assert.equal(chineseLang('空调调到26度'), 'zh');
    assert.equal(chineseLang('哪些电池快没电了'), 'zh');
  });

  it('traditional characters Hong Kong and Taiwan write are never taken for simplified', () => {
    // 床 is in OpenCC's table as simplified for the old 牀; 后 is also the traditional "queen".
    assert.equal(chineseLang('熄床房天花板燈'), 'yue');
    assert.equal(chineseLang('開女人床頭燈'), 'yue');
    assert.equal(chineseLang('唱真的愛你beyond'), 'yue', 'the title\'s 的 isn\'t a Mandarin sign');
  });
});
