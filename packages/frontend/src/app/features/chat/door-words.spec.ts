import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DOOR_WORDS, doorLang } from './door-words.ts';

describe('the garage button\'s words', () => {
  it('follow the language of the answer it was under', () => {
    assert.equal(doorLang('為咗安全，我唔會淨係聽講就開車房門。㩒下面個掣就開到，或者用主頁上面個掣。'), 'yue');
    assert.equal(doorLang('为了安全，我不会只凭一句话就打开车库门。点下面的按钮就能打开，或者用主页上的按钮。'), 'zh');
    assert.equal(doorLang('Vì an toàn, tôi không mở cửa ga-ra chỉ từ lời nói. Bấm nút bên dưới để mở.'), 'vi');
    assert.equal(doorLang("For safety, I won't open a garage door from words alone. Tap the button below to open it."), 'en');
  });

  it('say opened, or not, with the door and the time', () => {
    assert.equal(DOOR_WORDS.yue.open('Garage Left', '11:17'), '✓ Garage Left開咗（11:17）。');
    assert.equal(DOOR_WORDS.en.open('Garage Left', '11:17 AM'), '✓ Garage Left is open (11:17 AM).');
    assert.match(DOOR_WORDS.en.notOpen('Garage Left'), /didn't open/);
    assert.equal(DOOR_WORDS.zh.confirm('Garage Left'), '打开Garage Left？');
  });
});
