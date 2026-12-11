/**
 * The recipe book's cards: one for every dinner idea, whole in all four languages, each the dish's own (what
 * dinner.ts looks for is in it), and what the household has for it shown right. Against a temp SQLite DB.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-recipes-test-'));

let rc: typeof import('./index');
let dn: typeof import('../dinner');
let s: typeof import('../shopping');

const LANGS = ['en', 'yue', 'zh', 'vi'] as const;
/** Characters only Simplified writes, and only Traditional writes: Cantonese is Traditional, Mandarin Simplified. */
const SIMPLIFIED = /[这个们汤鸡鱼葱姜酱锅热凉炖烧边块条将须让还盐软时]/u;
const TRADITIONAL = /[這個們湯雞魚蔥薑醬鍋熱涼燉燒邊塊條將須讓還鹽軟時]/u;

describe('recipe book', () => {
  before(async () => {
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    (await import('../../db')).getDb();
    rc = await import('./index');
    dn = await import('../dinner');
    s = await import('../shopping');
  });
  after(() => fs.rmSync(TMP, { recursive: true, force: true }));

  it('has a card for every dinner idea, and none for a dish that isn’t one', () => {
    const ids = dn.RECIPES.map((r) => r.id);
    assert.deepEqual(ids.filter((id) => !rc.CARDS.has(id)), [], 'dishes with no recipe');
    assert.deepEqual([...rc.CARDS.keys()].filter((id) => !ids.includes(id)), [], 'recipes for no dish');
  });

  it('says everything in all four languages, step for step', () => {
    for (const c of rc.CARDS.values()) {
      assert.ok(c.serves >= 1 && c.serves <= 8, `${c.id} serves`);
      assert.ok(c.prepMin >= 0 && c.cookMin >= 0 && c.prepMin + c.cookMin > 0, `${c.id} minutes`);
      assert.ok(c.ingredients.length >= 3 && c.ingredients.length <= 16, `${c.id} ingredients: ${c.ingredients.length}`);
      assert.ok(c.steps.length >= 3 && c.steps.length <= 10, `${c.id} steps: ${c.steps.length}`);
      const said = [...c.ingredients, ...c.steps, ...(c.tip ? [c.tip] : [])];
      for (const w of said) for (const l of LANGS) assert.ok(typeof w[l] === 'string' && w[l].trim(), `${c.id}: ${l} missing in ${JSON.stringify(w).slice(0, 80)}`);
      for (const i of c.ingredients) {
        const empty = LANGS.filter((l) => !i.amount[l]?.trim()).length;
        assert.ok(empty === 0 || empty === 4, `${c.id}: ${i.en}'s amount is missing in some languages`);
        assert.ok(!(i.pantry && i.match), `${c.id}: ${i.en} is both pantry and matched`);
      }
      for (const st of c.steps) {
        if (st.min !== undefined) assert.ok(Number.isInteger(st.min) && st.min > 0 && st.min <= 300, `${c.id}: timer ${st.min}`);
        assert.match(st.yue, /\p{Script=Han}/u, `${c.id}: Cantonese step`);
        assert.match(st.zh, /\p{Script=Han}/u, `${c.id}: Mandarin step`);
        assert.doesNotMatch(st.yue, SIMPLIFIED, `${c.id}: Cantonese in Simplified: ${st.yue}`);
        assert.doesNotMatch(st.zh, TRADITIONAL, `${c.id}: Mandarin in Traditional: ${st.zh}`);
      }
      assert.ok(c.steps.some((st) => /[ăâđêôơưàáảãạèéẻẽẹìíỉĩịòóỏõọùúủũụỳýỷỹỵ]/iu.test(st.vi)), `${c.id}: Vietnamese without its marks`);
    }
  });

  it('uses what dinner.ts suggests it for', () => {
    for (const r of dn.RECIPES) {
      const card = rc.CARDS.get(r.id)!;
      const matched = card.ingredients.filter((i) => i.match).map((i) => i.match!.split('|'));
      for (const group of r.needs) {
        assert.ok(matched.some((m) => m.some((w) => group.includes(w))), `${r.id}: nothing in it for ${group.join('|')}`);
      }
    }
  });

  it('shows what the household has: in the kitchen, on the list, always there, or to buy', () => {
    s.addItems(['ginger'], 'user:1');
    const fish = { product: { id: 1, slug: 'tilapia', name: 'Tilapia' } as never, daysLeft: 1 };
    const onion = { product: { id: 2, slug: 'green onion', name: 'Green onion' } as never, daysLeft: 6 };
    // Ginger and green onion are one group for the dish, but each is itself: green onions home don't make ginger home.
    const view = rc.recipeView('steamed-fish', [fish, onion])!;
    assert.equal(view.names.yue, '薑蔥蒸魚');
    const by = (word: string) => view.ingredients.find((i) => i.match?.split('|').some((w) => w === word) && i.en.toLowerCase().includes(word))
      ?? view.ingredients.find((i) => i.match?.includes(word));
    const f = view.ingredients.find((i) => i.match?.includes('tilapia'))!;
    assert.equal(f.have, 'kitchen');
    assert.equal(f.daysLeft, 1);
    assert.equal(by('ginger')?.have, 'list');
    assert.equal(view.ingredients.find((i) => /green onion/i.test(i.en))?.have, 'kitchen');
    assert.ok(view.ingredients.some((i) => i.have === 'pantry'));
    // One fish for the group: tilapia home is the catfish or snakehead the soup names.
    const soup = rc.recipeView('canh-chua', [fish])!;
    assert.equal(soup.ingredients.find((i) => i.match?.includes('tilapia'))?.have, 'kitchen');
    assert.equal(rc.recipeView('no-such-dish'), null);
    const list = rc.recipeList([fish, onion]);
    assert.equal(list.length, dn.RECIPES.length, 'the whole book');
    const sf = list.find((r) => r.id === 'steamed-fish')!;
    assert.deepEqual([sf.cuisine, sf.have, sf.of, sf.useSoon], ['chinese', 2, 3, true]);
    assert.equal(list.find((r) => r.id === 'pho-bo')!.cuisine, 'vietnamese');
    assert.equal(list.find((r) => r.id === 'tacos')!.cuisine, 'american');
    assert.ok(sf.words.includes('薑（一半切片，一半切幼絲）') || sf.words.some((w) => w.startsWith('薑')));
    assert.equal(rc.recipeView('mapo-tofu', [])!.wikibooks?.url, 'https://en.wikibooks.org/wiki/Cookbook:Mapo_Tofu');
  });
});
