import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readAsk, readPeriod, readAmount, findItem } from './chat-read.ts';
import { answer, starterChips, suggestFor, allSuggestions } from './chat-answer.ts';
import { helpTopic } from './chat-help.ts';
import { sampleState, type DemoState, type DemoTrip } from './demo-home.ts';
import { setUiLang, type UiLang } from '../shared/ui-lang.ts';
import { WORDS } from '../ui-words/index.ts';
import { CHAT_WORDS } from '../ui-words/chat.ts';
import type { Category } from '../features/shopping/shopping-logic.ts';

const TODAY = '2026-12-27';
const guess = () => null as Category | null;
const ALL = { ...WORDS, ...CHAT_WORDS };
const inLang = (l: UiLang) => setUiLang(l, ALL);

let id = 1;
const trip = (day: string, store: string, lines: [string, number, Category, number?, string?][], kind: DemoTrip['kind'] = 'groceries', tip: number | null = null): DemoTrip => ({
  id: id++, day, store, kind, tipCents: tip, taxCents: null, source: 'typed', totalCents: lines.reduce((a, l) => a + l[1], 0),
  items: lines.map(([name, priceCents, category, quantity, unit]) => ({ name, priceCents, category, quantity: quantity ?? null, unit: unit ?? null })),
});
/** Eggs four times at two shops (usual $4.22–$4.57, $4.14 at Fresh Foods, $4.64 at Corner Market), a meal out, and November. */
const named = (eggs: string, milk: string, salmon: string): DemoState => ({
  nextId: 99, items: [],
  trips: [
    trip('2026-11-15', 'Fresh Foods', [[eggs, 429, 'dairy'], ['Jasmine rice', 1799, 'pantry']]),
    trip('2026-12-02', 'Corner Market', [[eggs, 449, 'dairy'], [milk, 389, 'dairy'], ['Bananas', 158, 'produce', 2.4, 'lb']]),
    trip('2026-12-09', 'Fresh Foods', [[eggs, 399, 'dairy'], [salmon, 1299, 'meat']]),
    trip('2026-12-16', 'Corner Market', [[eggs, 479, 'dairy'], [milk, 399, 'dairy']]),
    { ...trip('2026-12-20', 'Pho Saigon', [], 'dining', 400), totalCents: 2400 },
  ],
});
const S = named('Eggs', 'Milk', 'Salmon');
const ask = async (q: string, s = S) => (await answer(q, s, TODAY, guess)).text;

describe('HomeHub Shopping’s Ask: reading the question', () => {
  afterEach(() => setUiLang('en', {}));

  it('reads a time in each language, and leaves "may I" alone', async () => {
    const kind = (s: string) => readPeriod(s, TODAY).p?.kind ?? null;
    assert.equal(kind('how much did I spend last month'), 'last_month');
    assert.equal(kind('上個月使咗幾多？'), 'last_month');
    assert.equal(kind('上个月花了多少钱'), 'last_month');
    assert.equal(kind('tháng trước tiêu bao nhiêu'), 'last_month');
    assert.equal(kind('thang truoc tieu bao nhieu'), 'last_month', 'without its tone marks too');
    assert.equal(kind('¿cuánto gasté el mes pasado?'), 'last_month');
    assert.equal(kind('this week'), 'this_week');
    assert.equal(kind('may I ask something'), null);
    const m = (s: string) => readPeriod(s, TODAY).p;
    assert.deepEqual([m('in November')?.from, m('in November')?.to], ['2026-11-01', '2026-11-30']);
    assert.equal(m('11月使咗幾多')?.from, '2026-11-01');
    assert.equal(m('十一月')?.from, '2026-11-01');
    assert.equal(m('tháng 11')?.from, '2026-11-01');
    assert.equal(m('en noviembre')?.from, '2026-11-01');
    assert.equal(m('in March')?.from, '2026-03-01', 'a month still to come this year is last year’s: here, this year’s March is past');
  });

  it('finds the thing by the name in the trips, whole or by its last word, and an amount', async () => {
    const known = ['Large eggs', 'Whole milk', '雞蛋', 'Trứng'];
    assert.equal(findItem('how much were eggs?', known), 'Large eggs');
    assert.equal(findItem('上次雞蛋幾錢', known), '雞蛋');
    assert.equal(findItem('trung lan truoc bao nhieu', known), 'Trứng');
    assert.equal(findItem('how much did I spend this month', known), null);
    assert.equal(readAmount('is $3.99 good for eggs'), 399);
    assert.equal(readAmount('雞蛋 4.50 平唔平'), 450);
    assert.equal(readAmount('eggs for 4 dollars?'), 400);
    assert.equal(readAmount('2 eggs'), null);
  });

  it('tells spending from a thing’s price, a shop from a thing, and “whole milk” from Whole Foods', async () => {
    const known = { items: ['Whole milk', 'Eggs'], stores: ['Whole Foods', 'Costco Wholesale'] };
    assert.deepEqual(readAsk('how much did I spend on whole milk', known, TODAY), { q: 'spent', period: null, item: 'Whole milk' });
    assert.equal((readAsk('how much did we spend at costco this month', known, TODAY) as { store?: string }).store, 'Costco Wholesale');
    assert.equal(readAsk('how much were eggs', known, TODAY).q, 'price');
    assert.equal(readAsk('eggs', known, TODAY).q, 'price', 'just a name: its price');
    assert.equal(readAsk('hi', known, TODAY).q, 'hello');
    assert.equal(readAsk('how do I add eggs', known, TODAY).q, 'none', 'a how-to, not a price');
  });
});

describe('HomeHub Shopping’s Ask: answers from the trips', () => {
  afterEach(() => setUiLang('en', {}));

  it('says what was spent this month, a shop so far, a kind, a month and a thing', async () => {
    assert.equal(await ask('How much did I spend this month?'), 'You spent $35.72 on groceries this month, 3 trips. Eating out: $24.00 more.');
    assert.equal(await ask('how much did I spend at fresh foods'), '$39.26 at Fresh Foods so far, 2 trips.');
    assert.equal(await ask('how much did we spend on meat this month?'), 'Meat & fish: $12.99 this month.');
    assert.equal(await ask('how much did I spend in November'), 'You spent $22.28 on groceries in November, 1 trip.');
    assert.equal(await ask('how much have we spent on eggs'), 'You spent $17.56 on eggs so far, 4 times.');
    assert.equal(await ask('what did I spend most on this month?'), 'What you spent most on this month: Eggs $13.27, Salmon $12.99, Milk $7.88.');
    assert.equal(await ask('how much on eating out this month?'), 'Eating out came to $24.00 this month, 1 meal. Tips: $4.00.');
    assert.equal(await ask('how much tax did I pay this month?'), 'Tax on groceries came to $0.00 this month.');
  });

  it('says a thing’s last price, where it’s cheapest, a good price and when it was last bought', async () => {
    assert.equal(await ask('how much were eggs last time?'), 'Last time, eggs cost $4.79 at Corner Market, on Dec 16. It’s usually $4.22 to $4.57.');
    assert.equal(await ask('where are eggs cheapest?'), 'Cheapest at Fresh Foods: usually $4.14. Then Corner Market $4.64.');
    assert.equal(await ask('is $3.99 a good price for eggs?'), 'Yes, $3.99 is a good price for eggs: it’s usually $4.22 to $4.57.');
    assert.equal(await ask('eggs $4.40?'), '$4.40 is about usual for eggs ($4.22 to $4.57).');
    assert.equal(await ask('is $5.20 good for eggs'), '$5.20 is more than usual for eggs: it’s usually $4.22 to $4.57. Fresh Foods is usually cheaper, at $4.14.');
    assert.equal(await ask('when did I last buy milk?'), 'You last bought milk on Dec 16, at Corner Market. That’s 11 days ago.');
    assert.equal(await ask('have eggs gone up?'), 'About the same: last time eggs cost $4.79, on Dec 16, and it’s usually $4.22 to $4.57.');
    assert.match(await ask('how much was salmon'), /^Last time, salmon cost \$12\.99 at Fresh Foods, on Dec 9\.$/);
    assert.match(await ask('how much were bananas'), /\$0\.66 per lb/, 'something weighed, by the pound');
  });

  it('says when a thing isn’t in the trips, and answers how-to questions and what it can’t', async () => {
    assert.equal(await ask('how much is saffron?'), 'I don’t see “saffron” in your trips yet. Once a trip with it is saved, I can tell you its price.');
    assert.equal(helpTopic('How do I scan a price tag?'), 'tag');
    // Several shops, each receipt read later (2026-12-28), before "receipt".
    for (const q of ['I shop at two stores, how does that work?', 'can I scan the receipt later?', '去幾間舖點算？', '可以之后再拍收据吗？', 'mua ở hai cửa hàng thì sao?', '¿y si compro en dos tiendas?', 'how do I read a receipt']) {
      assert.equal(helpTopic(q), q === 'how do I read a receipt' ? 'receipt' : 'shops', q);
    }
    // Keeping meals out (2026-12-28): how to, in each language; what was spent eating out stays a sum.
    for (const q of ['How do I track eating out?', 'add a restaurant receipt', '出街食點樣記？', '怎么记录在外面吃饭？', 'làm sao ghi ăn ngoài?', '¿Cómo anoto comer fuera?']) {
      assert.equal(helpTopic(q), 'dining', q);
      assert.match(await ask(q), /Dining out/, q);
    }
    assert.match(await ask('how much did we spend eating out this month?'), /^Eating out came to/);
    assert.doesNotMatch(await ask('how much did we spend eating out this month?'), /keep track/);
    assert.equal(helpTopic('where did my list go?'), 'keep');
    assert.equal(helpTopic('how do I restore a backup?'), 'backups');
    assert.equal(helpTopic('還原備份'), 'backups');
    assert.equal(helpTopic('I deleted a trip by mistake'), 'backups');
    assert.equal(helpTopic('how do I set a budget'), 'budget');
    assert.equal(helpTopic('how do I delete a trip'), 'delete');
    assert.equal(helpTopic('¿cómo agrego cosas?'), 'add');
    assert.equal(helpTopic('¿cómo guardo mi lista?'), 'keep');
    assert.match(await ask('thanks!'), /^You’re welcome/);
    assert.match(await ask('how much does this app cost?'), /^HomeHub Shopping is free/);
    assert.match(await ask('how much is a price tag scan?'), /^In the store, tap Start shopping/, 'a how-to, though it says how much');
    const none = await answer('purple elephants dancing', S, TODAY, guess);
    assert.match(none.text, /^I didn’t understand that/);
    assert.ok(none.chips!.length >= 3);
    assert.match(await ask('how much did I spend?', { nextId: 1, items: [], trips: [] }), /^There are no trips saved yet/);
  });

  it('answers in Cantonese, Mandarin, Vietnamese and Spanish, by the names typed in them', async () => {
    inLang('yue');
    const yue = named('雞蛋', '牛奶', '三文魚');
    assert.equal(await ask('上次雞蛋幾錢？', yue), '上次雞蛋喺Corner Market係$4.79，12月16日。通常係$4.22至$4.57。');
    assert.equal(await ask('今個月使咗幾多錢？', yue), '今個月買餸使咗$35.72，買咗3次。出街食飯另外$24.00。');
    assert.equal(await ask('雞蛋邊度最平？', yue), 'Fresh Foods最平：通常$4.14。跟住係Corner Market $4.64。');
    inLang('zh');
    assert.equal(await ask('鸡蛋 $3.99 划算吗？', named('鸡蛋', '牛奶', '三文鱼')), '是的，鸡蛋 $3.99很划算：平时通常$4.22到$4.57。');
    inLang('vi');
    assert.equal(await ask('trứng lần trước bao nhiêu?', named('Trứng', 'Sữa', 'Cá hồi')), 'Lần trước, Trứng giá $4.79 ở Corner Market, vào 16 thg 12. Thường là $4.22 đến $4.57.');
    assert.match(await ask('thang nay tieu bao nhieu', named('Trứng', 'Sữa', 'Cá hồi')), /^Bạn đã chi \$35\.72 đi chợ tháng này, 3 lần đi chợ\./);
    inLang('es');
    assert.match(await ask('¿Cuánto gasté este mes?', named('Huevos', 'Leche', 'Salmón')), /^Gastaste \$35\.72 en comestibles este mes, 3 compras\./);
    assert.match(await ask('¿Dónde están más baratos los huevos?', named('Huevos', 'Leche', 'Salmón')), /^Más barato en Fresh Foods/);
  });

  it('reads back every question it offers to tap, in each language, on the sample list', async () => {
    for (const l of ['en', 'yue', 'zh', 'vi', 'es'] as UiLang[]) {
      inLang(l);
      const s = sampleState(new Date(`${TODAY}T12:00:00`));
      s.trips.push({ ...trip('2026-12-26', 'Pho Saigon', [], 'dining'), totalCents: 2100 });
      const chips = starterChips(s);
      assert.ok(chips.length >= 5, `${l}: ${chips.join(' | ')}`);
      for (const c of chips) {
        const r = await answer(c, s, TODAY, guess);
        assert.ok(!/understand|唔明|没听懂|chưa hiểu|No entendí|don’t see|未見到|还没有“|chưa thấy|no veo/i.test(r.text), `${l}: "${c}" → ${r.text}`);
      }
    }
  });

  it('reads the list, says what’s on it, and asks before adding', async () => {
    const s: DemoState = { ...S, items: [
      { id: 1, name: 'Milk', addedAt: '', ticked: false, tickedAt: null, cartQuantity: null, cartPriceCents: null, cartUnit: null },
      { id: 2, name: 'Bread', addedAt: '', ticked: true, tickedAt: null, cartQuantity: null, cartPriceCents: null, cartUnit: null },
    ] };
    assert.equal(await ask('what’s on my list?', s), '1 thing to get: Milk. 1 in the cart already.');
    assert.equal(await ask('is milk on my list?', s), 'Milk is on your list.');
    assert.equal(await ask('is bread on the list', s), 'Bread: already in your cart.');
    const salmon = await answer('is salmon on my list?', s, TODAY, guess);
    assert.equal(salmon.text, 'Salmon isn’t on your list.');
    assert.deepEqual(salmon.actions?.[0].names, ['Salmon']);
    const add = await answer('add eggs, milk and dish soap', s, TODAY, guess);
    assert.equal(add.text, 'Add to your list: eggs, dish soap? Already on your list: milk.');
    assert.deepEqual(add.actions?.[0], { label: 'Add 2', do: 'add', names: ['eggs', 'dish soap'] });
    assert.match(await ask('add a trip', s), /^On Spending, Add a trip saves one/, 'not a thing for the list');
    inLang('yue');
    assert.deepEqual((await answer('加牛奶同雞蛋落清單', { ...S, items: [] }, TODAY, guess)).actions?.[0].names, ['牛奶', '雞蛋']);
    assert.deepEqual((await answer('加豉油麻油', { ...S, items: [] }, TODAY, guess)).actions?.[0].names, ['豉油', '麻油']);
    inLang('vi');
    assert.deepEqual((await answer('thêm sữa và trứng vào danh sách', { ...S, items: [] }, TODAY, guess)).actions?.[0].names, ['sữa', 'trứng']);
    inLang('es');
    assert.deepEqual((await answer('agrega leche y huevos a la lista', { ...S, items: [] }, TODAY, guess)).actions?.[0].names, ['leche', 'huevos']);
  });

  it('says what’s in the kitchen and the freezer, and what to cook with it', async () => {
    assert.equal(await ask('what’s in the freezer?'), 'Nothing in the freezer here. In the Kitchen tab, Freezer moves something there.');
    assert.equal(await ask('what do I have in the fridge?'), 'In the kitchen, oldest first: Milk, Eggs.');
    assert.match(await ask('what can I make for dinner?'), /^With what’s in your kitchen, you could make: .+\(\d of \d\)/);
    assert.match(await ask('how do I use the kitchen tab?'), /^The Kitchen tab lists/, 'how, not what');
    assert.match(await ask('what can I cook?', { ...S, trips: S.trips.filter((x) => x.day < '2026-12-01') }), /^The Kitchen tab is empty/);
  });

  it('finds a thing named in another language than the trips, by the recipe book’s names', async () => {
    inLang('yue');
    assert.equal(await ask('雞蛋幾錢？'), '上次Eggs喺Corner Market係$4.79，12月16日。通常係$4.22至$4.57。');
    assert.match(await ask('雞蛋'), /^上次Eggs/);
    inLang('en');
    assert.match(await ask('how much were eggs?', named('雞蛋', '牛奶', '三文魚')), /^Last time, 雞蛋 cost \$4\.79/);
  });

  it('offers questions as one types, and answers every one it offers, in each language', async () => {
    assert.deepEqual(suggestFor('how much did eg', S), ['How much did eggs cost last time?']);
    assert.deepEqual(suggestFor('how much', S).slice(0, 2), ['How much did eggs cost last time?', 'How much did I spend this month?']);
    assert.ok(suggestFor('eggs', S).includes('Where’s the best price for eggs?'));
    assert.equal(suggestFor('budg', S)[0], 'How do I set a budget?');
    assert.deepEqual(suggestFor('x', S), [], 'one letter is too few');
    assert.match(await ask('what about GitHub shopping page?'), /^This is HomeHub Shopping/);
    for (const l of ['en', 'yue', 'zh', 'vi', 'es'] as UiLang[]) {
      inLang(l);
      const s = sampleState(new Date(`${TODAY}T12:00:00`));
      for (const q of allSuggestions(s)) {
        const r = await answer(q, s, TODAY, guess);
        assert.ok(!/understand|唔明|没听懂|chưa hiểu|No entendí|don’t see|未見到|还没有“|chưa thấy|no veo/i.test(r.text), `${l}: "${q}" → ${r.text}`);
      }
    }
    inLang('yue');
    const yue = sampleState(new Date(`${TODAY}T12:00:00`));
    assert.ok(suggestFor('雞蛋', yue).some((q) => q.includes('雞蛋')), suggestFor('雞蛋', yue).join(' | '));
  });
});

describe('HomeHub Shopping’s Ask: what can still go back', () => {
  afterEach(() => setUiLang('en', {}));
  const shop = (): DemoState => ({
    nextId: 99, items: [], returnDays: { target: 14 },
    trips: [trip('2026-12-20', 'Target', [['Desk lamp', 3499, 'household'], ['Milk', 389, 'dairy']]), { ...trip('2026-12-24', 'Amazon', [['Phone case', 2599, 'other']], 'online') },
      trip('2026-12-26', 'Costco', [['Vacuum', 19999, 'household']])],
  });
  it('lists them with their last day, and asks about a shop not yet answered', async () => {
    assert.equal(await ask('what can I still return?', shop()), 'You can still return: Desk lamp (Target, $34.99) until Sun, Jan 3; Phone case (Amazon, $25.99) until Sat, Jan 23. First, tell me how long Costco gives for returns: Spending asks, at the top.');
    assert.equal(await ask('when do I have to return the lamp?', shop()), 'Desk lamp can go back to Target until Sun, Jan 3.');
    assert.equal(await ask('can I return the milk?', shop()), 'Milk isn’t among the things that can still go back. First, tell me how long Costco gives for returns: Spending asks, at the top.');
    assert.match(await ask('what can I return?'), /^Nothing bought recently can still go back/);
  });
  it('reads it in each language', () => {
    const known = { items: ['Desk lamp', 'Milk'], stores: ['Target'] };
    for (const q of ['仲有咩可以退？', '还有什么可以退货？', 'Còn món nào trả lại được?', '¿Qué puedo devolver todavía?', 'any returns left?']) assert.equal(readAsk(q, known, TODAY).q, 'returns', q);
    assert.deepEqual(readAsk('desk lamp 幾時要退貨？', known, TODAY), { q: 'return_item', item: 'Desk lamp' });
    assert.equal(readAsk('add milk', known, TODAY).q, 'add');
  });
});

