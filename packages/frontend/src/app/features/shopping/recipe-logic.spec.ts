import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { clock, dishLook, duration, haveCount, recipeMatches, recipeOrder, recipeScore, searchKey, startLang, ui, watchUrl, type RecipeSummary } from './recipe-logic.ts';

describe('recipe card', () => {
  it('says its own words in the language chosen', () => {
    assert.equal(ui('serves', 'en', { n: 4 }), 'Serves 4');
    assert.equal(ui('serves', 'yue', { n: 4 }), '4人份');
    assert.equal(ui('stepOf', 'vi', { n: 2, of: 6 }), 'Bước 2/6');
    assert.equal(ui('ingredients', 'zh'), '材料');
  });

  it('says how long, and counts a timer down', () => {
    assert.equal(duration(25, 'en'), '25 min');
    assert.equal(duration(90, 'en'), '1 hr 30 min');
    assert.equal(duration(120, 'yue'), '2個鐘');
    assert.equal(duration(45, 'vi'), '45 phút');
    assert.equal(clock(600_000), '10:00');
    assert.equal(clock(61_500), '1:02');
    assert.equal(clock(3_725_000), '1:02:05');
    assert.equal(clock(-5), '0:00');
  });

  it('looks like what the dish is, from where it’s from', () => {
    assert.equal(dishLook('pho-bo', 'Beef pho').emoji, '🍜');
    assert.equal(dishLook('steamed-fish', 'Steamed fish with ginger and green onion').emoji, '🐟');
    assert.equal(dishLook('watercress-soup', 'Watercress and pork soup').emoji, '🍲');
    assert.equal(dishLook('pho-bo', 'Beef pho', 'vietnamese').from, '#14532d', 'Vietnamese: greens');
    assert.equal(dishLook('chili', 'Chili', 'american').from, '#1e3a8a', 'American: blues');
    assert.equal(dishLook('wonton-soup', 'Wonton soup').emoji, '🥟');
    assert.equal(dishLook('claypot-rice', 'Chicken and sausage claypot rice').emoji, '🍚');
    assert.equal(dishLook('mapo-tofu', 'Mapo tofu').from, '#7f1d1d', 'Chinese: red and gold');
  });

  it('finds it made in videos, in the language', () => {
    const names = { en: 'Ginger and green onion chicken', yue: '薑蔥雞', zh: '姜葱鸡', vi: 'Gà hấp gừng hành' };
    assert.match(watchUrl(names, 'yue'), /search_query=%E8%96%91%E8%94%A5%E9%9B%9E%20%E5%81%9A%E6%B3%95/);
    assert.match(watchUrl(names, 'vi'), /c%C3%A1ch%20l%C3%A0m/);
    assert.match(watchUrl(names, 'en'), /recipe$/);
  });

  it('counts only what’s bought for it', () => {
    assert.deepEqual(haveCount([{ have: 'kitchen' }, { have: 'need' }, { have: 'pantry' }, { have: 'list' }, { have: 'need', optional: true }]), { have: 1, of: 3 });
  });

  it('starts in the language chosen before, else the phone’s', () => {
    assert.equal(startLang('vi', ['en-US']), 'vi');
    assert.equal(startLang(null, ['zh-HK', 'en']), 'yue');
    assert.equal(startLang(null, ['zh-CN']), 'zh');
    assert.equal(startLang('klingon', ['fr-FR']), 'en');
  });

  it('finds a recipe by any name or ingredient, Vietnamese without its marks', () => {
    const pho: RecipeSummary = { id: 'pho-bo', names: { en: 'Beef pho', yue: '越南牛肉河', zh: '越南牛肉粉', vi: 'Phở bò' }, cuisine: 'vietnamese', minutes: 200, have: 1, of: 4, useSoon: false, words: ['Beef brisket', '牛腩', '牛腩', 'Nạm bò'], own: null };
    assert.equal(searchKey('Gà Đồng'), 'ga dong');
    for (const q of ['pho', 'PHỞ', 'pho bo', '牛肉', '牛腩', 'brisket', 'nam bo', '']) assert.ok(recipeMatches(pho, q), q);
    assert.ok(!recipeMatches(pho, 'chicken'));
    const egg: RecipeSummary = { ...pho, id: 'chives-egg', names: { en: 'Chives with egg', yue: '韭菜炒蛋', zh: '韭菜炒蛋', vi: 'Hẹ xào trứng' }, words: ['Eggs', '雞蛋', '鸡蛋', 'Trứng gà', 'Garlic chives'] };
    const chicken: RecipeSummary = { ...pho, id: 'soy-chicken', names: { en: 'Soy sauce chicken', yue: '豉油雞', zh: '豉油鸡', vi: 'Gà xì dầu' }, words: [] };
    assert.equal(recipeScore(chicken, 'gà'), 2, 'by its name');
    assert.equal(recipeScore(egg, 'gà'), 1, 'only by an ingredient: after');
    assert.equal(recipeScore(egg, 'gá'), 0, 'marks typed must match');
    assert.equal(recipeScore(egg, 'ga'), 1, 'no marks typed: gà, and garlic');
    assert.equal(recipeScore(pho, 'rlic'), 0, 'from the start of a word');
  });

  it('puts first what needs using, then what you have most of, then the quickest', () => {
    const r = (id: string, have: number, of: number, minutes: number, useSoon = false): RecipeSummary =>
      ({ id, names: { en: id, yue: id, zh: id, vi: id }, cuisine: 'chinese', minutes, have, of, useSoon, words: [], own: null });
    const mine = { ...r('mine', 0, 0, 90), own: { label: 'Grandma’s', addedBy: 1 } };
    const sorted = [r('a', 1, 4, 10), r('b', 3, 3, 40), mine, r('c', 3, 3, 20), r('d', 0, 2, 5, true)].sort(recipeOrder).map((x) => x.id);
    assert.deepEqual(sorted, ['mine', 'd', 'c', 'b', 'a'], 'the family’s own first');
  });
});
