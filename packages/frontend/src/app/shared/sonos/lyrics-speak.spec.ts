import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { pickVoice, speakErrorText, speakLangOf, SPEAK_TAG } from './lyrics-speak.ts';

describe('Lyrics: saying a line on the phone', () => {
  it('says Chinese as the sounds shown, else as the household speaks', () => {
    assert.equal(speakLangOf('我愛你', 'jyutping', ['en']), 'yue');
    assert.equal(speakLangOf('我爱你', 'pinyin', ['yue']), 'zh');
    assert.equal(speakLangOf('我愛你', null, ['zh', 'yue']), 'yue', 'Cantonese first');
    assert.equal(speakLangOf('我爱你', null, ['zh']), 'zh');
    assert.equal(speakLangOf('我愛你', null, []), 'yue');
    assert.equal(speakLangOf('Em yêu anh', null, ['vi']), 'vi');
    assert.equal(speakLangOf('I love you', null, ['vi']), 'en');
  });

  it('picks the phone’s voice for the language, on the device first', () => {
    const voices = [
      { lang: 'en-GB', name: 'Daniel', localService: true },
      { lang: 'en-US', name: 'Samantha', localService: true, default: true },
      { lang: 'zh-TW', name: 'Meijia', localService: true },
      { lang: 'zh-HK', name: 'Online Cantonese', localService: false },
      { lang: 'zh-HK', name: 'Sinji', localService: true },
      { lang: 'vi-VN', name: 'Linh', localService: true },
    ];
    assert.equal(pickVoice(voices, 'yue')?.name, 'Sinji');
    assert.equal(pickVoice(voices, 'zh')?.name, 'Meijia', 'Taiwan Mandarin when there’s no mainland voice');
    assert.equal(pickVoice(voices, 'vi')?.name, 'Linh');
    assert.equal(pickVoice(voices, 'en')?.name, 'Samantha');
    assert.equal(pickVoice([{ lang: 'yue_HK', name: 'x' }], 'yue')?.name, 'x', 'Android names it yue');
    assert.equal(pickVoice([{ lang: 'en-US', name: 'a' }], 'yue'), null);
  });

  it('says why nothing was heard, and nothing when it was only stopped', () => {
    assert.match(speakErrorText('not-allowed', 'yue'), /didn’t let the page speak/);
    assert.match(speakErrorText('language-unavailable', 'yue'), /no Cantonese voice.*Text-to-speech/);
    assert.match(speakErrorText('synthesis-failed', 'vi'), /couldn’t say it/);
    assert.equal(speakErrorText('interrupted', 'zh'), '');
    assert.equal(speakErrorText('canceled', 'zh'), '');
    assert.deepEqual(SPEAK_TAG, { en: 'en-US', yue: 'zh-HK', zh: 'zh-CN', vi: 'vi-VN' });
  });
});
