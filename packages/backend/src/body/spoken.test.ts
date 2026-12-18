/**
 * Spoken answers to the daily well-being question (body/spoken.ts), in English, Cantonese, Mandarin and Vietnamese.
 * Pure: no database.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { QUESTIONS } from './daily';
import { readSpoken } from './spoken';

const q = (id: string) => QUESTIONS.find((x) => x.id === id)!;
const read = (id: string, text: string, lang: 'en' | 'yue' | 'zh' | 'vi') => readSpoken(q(id), text, lang);
const answer = (id: string, text: string, lang: 'en' | 'yue' | 'zh' | 'vi') => {
  const r = read(id, text, lang);
  return r && 'answer' in r ? r.answer : r;
};

describe('spoken answers', () => {
  it('reads a count in each language, with its unit and filler around it', () => {
    for (const [text, lang, n] of [
      ['三杯', 'yue', 3], ['大概六杯水啦', 'yue', 6], ['十二杯', 'yue', 12], ['3杯', 'yue', 3], ['兩杯', 'yue', 2],
      ['喝了八杯', 'zh', 8], ['五', 'zh', 5],
      ['ba ly', 'vi', 3], ['Bà uống năm ly', 'vi', 5], ['mười ly', 'vi', 10], ['hai mươi', 'vi', 12],
      ['six glasses', 'en', 6], ['I had about eight', 'en', 8], ['7', 'en', 7], ['twelve glasses of water', 'en', 12],
    ] as const) {
      assert.deepEqual(answer('water', text, lang), { n }, `${text} (${lang})`);
    }
    assert.deepEqual(answer('water', '冇', 'yue'), { n: 0 });
    assert.deepEqual(answer('water', 'none', 'en'), { n: 0 });
  });

  it('never takes a command said while it waits for a number', () => {
    for (const [text, lang] of [['開兩盞燈', 'yue'], ['熄廚房燈', 'yue'], ['打开客厅灯', 'zh'], ['bật đèn bếp', 'vi'],
      ['turn on the kitchen light', 'en'], ['set a timer for five minutes', 'en'], ['what time is it', 'en']] as const) {
      assert.equal(read('water', text, lang), null, `${text} (${lang})`);
      assert.equal(read('movement', text, lang), null, `${text} (${lang}), minutes`);
    }
  });

  it('reads minutes, hours and halves', () => {
    for (const [text, lang, minutes] of [
      ['半個鐘', 'yue', 30], ['一個鐘', 'yue', 60], ['一個半鐘', 'yue', 90], ['行咗四十五分鐘', 'yue', 45], ['半小时', 'zh', 30], ['两个小时', 'zh', 120],
      ['nửa tiếng', 'vi', 30], ['một tiếng', 'vi', 60], ['một tiếng rưỡi', 'vi', 90], ['ba mươi phút', 'vi', 30],
      ['half an hour', 'en', 30], ['an hour', 'en', 60], ['an hour and a half', 'en', 90], ['twenty five minutes', 'en', 25], ['45', 'en', 45],
    ] as const) {
      assert.deepEqual(answer('movement', text, lang), { minutes }, `${text} (${lang})`);
    }
    assert.deepEqual(answer('movement', '冇行', 'yue'), { minutes: 0 });
  });

  it('reads foods, together, and "not really"', () => {
    assert.deepEqual(answer('protein_breakfast', '雞蛋同豆腐', 'yue'), { foods: ['tofu', 'egg'] });
    assert.deepEqual(answer('protein_breakfast', '食咗兩隻蛋', 'yue'), { foods: ['egg'] });
    assert.deepEqual(answer('protein_breakfast', '牛奶和鸡蛋', 'zh'), { foods: ['milk', 'egg'] });
    assert.deepEqual(answer('protein_breakfast', 'trứng và sữa chua', 'vi'), { foods: ['yogurt', 'egg'] });
    assert.deepEqual(answer('protein_breakfast', 'đậu hũ', 'vi'), { foods: ['tofu'] });
    assert.deepEqual(answer('protein_breakfast', 'chả lụa', 'vi'), { foods: ['cha_lua'] });
    assert.deepEqual(answer('protein_dinner', 'chicken and some fish', 'en'), { foods: ['fish', 'chicken'] });
    assert.deepEqual(answer('protein_dinner', 'eggs', 'en'), { foods: ['egg'] });
    assert.deepEqual(answer('protein_dinner', '燒鴨', 'yue'), { foods: ['meat'] });
    assert.deepEqual(answer('protein_dinner', 'roast duck', 'en'), { foods: ['meat'] });
    assert.deepEqual(answer('protein_dinner', '冇乜', 'yue'), { none: true });
    assert.deepEqual(answer('fibre', '燕麥同藍莓', 'yue'), { foods: ['oats', 'berries'] });
    assert.deepEqual(answer('protein_breakfast', '麥皮同牛奶', 'yue'), { foods: ['milk', 'oats'] });
    assert.deepEqual(answer('protein_breakfast', 'oatmeal with chia seeds', 'en'), { foods: ['nuts', 'oats'] });
    // Rice or noodles, and brown rice as whole grains when that's asked.
    assert.deepEqual(answer('protein_dinner', '白飯同魚', 'yue'), { foods: ['fish', 'rice'] });
    assert.deepEqual(answer('protein_lunch', '牛腩麵', 'yue'), { foods: ['meat', 'rice'] });
    assert.deepEqual(answer('protein_lunch', '鸡肉同饭', 'yue'), { foods: ['chicken', 'rice'] });
    assert.deepEqual(answer('protein_lunch', '魚肉', 'yue'), { foods: ['fish'] });
    assert.deepEqual(answer('protein_breakfast', '牛奶同麥皮', 'yue'), { foods: ['milk', 'oats'] });
    assert.deepEqual(answer('protein_lunch', 'phở bò', 'vi'), { foods: ['meat', 'rice'] });
    assert.deepEqual(answer('protein_dinner', 'rice and chicken', 'en'), { foods: ['chicken', 'rice'] });
    assert.deepEqual(answer('fibre', 'brown rice', 'en'), { foods: ['grains'] });
    assert.deepEqual(answer('fibre', '糙米', 'yue'), { foods: ['grains'] });
    assert.equal(read('protein_dinner', '開廚房燈', 'yue'), null);
  });

  it('reads yes or no, sleep, none-or-some and 1 to 5', () => {
    assert.deepEqual(answer('strength', '有', 'yue'), { yes: true });
    assert.deepEqual(answer('strength', '冇', 'yue'), { yes: false });
    assert.deepEqual(answer('strength', 'có', 'vi'), { yes: true });
    assert.deepEqual(answer('strength', 'no', 'en'), { yes: false });
    assert.deepEqual(answer('sleep', '瞓得好好', 'yue'), { sleep: 'well' });
    assert.deepEqual(answer('sleep', '麻麻', 'yue'), { sleep: 'ok' });
    assert.deepEqual(answer('sleep', '瞓唔着', 'yue'), { sleep: 'badly' });
    assert.deepEqual(answer('sleep', 'ngủ ngon', 'vi'), { sleep: 'well' });
    assert.deepEqual(answer('sleep', 'not great', 'en'), { sleep: 'badly' });
    assert.deepEqual(answer('sleep', '瞓得好好，七個鐘', 'yue'), { sleep: 'well', hours: 7 });
    assert.deepEqual(answer('sleep', '麻麻，六個半鐘', 'yue'), { sleep: 'ok', hours: 6.5 });
    assert.deepEqual(answer('sleep', '不好，五个小时', 'zh'), { sleep: 'badly', hours: 5 });
    assert.deepEqual(answer('sleep', '麻麻地，大概六個半鐘', 'yue'), { sleep: 'ok', hours: 6.5 });
    assert.deepEqual(answer('sleep', 'pretty well, about eight and a half hours', 'en'), { sleep: 'well', hours: 8.5 });
    assert.deepEqual(answer('sleep', 'ngủ ngon, bảy tiếng', 'vi'), { sleep: 'well', hours: 7 });
    assert.deepEqual(answer('sleep', 'pretty well, about eight hours', 'en'), { sleep: 'well', hours: 8 });
    assert.deepEqual(answer('sugary', '冇', 'yue'), { n: 0 });
    assert.deepEqual(answer('sugary', '三杯', 'yue'), { n: 2 });
    assert.deepEqual(answer('energy', 'four', 'en'), { n: 4 });
    assert.equal(read('energy', 'nine', 'en'), null);
  });

  it('hears "not me"', () => {
    for (const [text, lang] of [['唔係我', 'yue'], ['不是我', 'zh'], ['không phải tôi', 'vi'], ['Not me.', 'en'], ["it's not me", 'en']] as const) {
      assert.deepEqual(read('water', text, lang), { notMe: true }, text);
    }
  });
});
