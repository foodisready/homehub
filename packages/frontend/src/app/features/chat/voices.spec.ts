/** Which voice reads each language. Run with `npm run test:unit`. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { voiceFor } from './voices.ts';

const v = (...tags: string[]) => tags.map((lang) => ({ lang }));

describe('a voice for each language', () => {
  it('takes the exact one first', () => {
    assert.equal(voiceFor(v('en-GB', 'en-US'), 'en')?.lang, 'en-US');
    assert.equal(voiceFor(v('zh-TW', 'zh-CN'), 'zh')?.lang, 'zh-CN');
  });
  it('Cantonese only from a Hong Kong or Cantonese voice, never a Mandarin one', () => {
    assert.equal(voiceFor(v('zh_HK'), 'yue')?.lang, 'zh_HK');
    assert.equal(voiceFor(v('yue-Hant-HK'), 'yue')?.lang, 'yue-Hant-HK');
    assert.equal(voiceFor(v('zh-CN', 'zh-TW'), 'yue'), undefined);
  });
  it('Mandarin from any other Chinese voice, never the Hong Kong one', () => {
    assert.equal(voiceFor(v('zh-HK', 'zh-TW'), 'zh')?.lang, 'zh-TW');
    assert.equal(voiceFor(v('zh-HK'), 'zh'), undefined);
  });
  it('English and Vietnamese from any voice of that language', () => {
    assert.equal(voiceFor(v('en-AU'), 'en')?.lang, 'en-AU');
    assert.equal(voiceFor(v('vi_VN'), 'vi')?.lang, 'vi_VN');
    assert.equal(voiceFor(v('en-US', 'zh-CN'), 'vi'), undefined);
  });
});
