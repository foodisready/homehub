/**
 * What was bought, asked by voice and in Chat (purchases.ts), against a temp SQLite DB with a few saved trips:
 * "Did I get garlic in November?" (2026-12-10) and the questions like it, in each language, and Claude's tool.
 */
process.env.TZ = 'America/New_York';

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import type Database from 'better-sqlite3';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-purchases-test-'));
const TODAY = '2026-12-10';

let db: Database.Database;
let s: typeof import('./shopping');
let pu: typeof import('./purchases');

const garlic = { slug: 'garlic', yue: '蒜頭', zh: '大蒜', vi: 'tỏi', keepsDays: null };
const eggs = { slug: 'egg', yue: '雞蛋', zh: '鸡蛋', vi: 'trứng', keepsDays: 30 };
const milk = { slug: 'milk', yue: '牛奶', zh: '牛奶', vi: 'sữa', keepsDays: 10 };
const beef = { slug: 'beef', yue: '牛肉', zh: '牛肉', vi: 'thịt bò', keepsDays: 3 };

describe('what was bought', () => {
  const ask = (t: string, ai = false) => pu.runPurchaseCommand(t, undefined, ai, TODAY)?.response ?? null;

  before(async () => {
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    db = (await import('../db')).getDb();
    s = await import('./shopping');
    pu = await import('./purchases');
    db.prepare("INSERT INTO users (name, password_hash, role) VALUES ('jeff@example.com', 'x', 'admin')").run();
    const trip = (day: string, store: string | null, totalCents: number, items: Record<string, unknown>[] | undefined, taxCents: number | null = null) =>
      s.saveTrip({ day, store, totalCents, taxCents, source: items ? 'receipt' : 'typed', ...(items ? { items: items.map((i) => ({ quantity: null, category: 'pantry', ...i })) as never } : {}) }, 'user:1');
    trip('2026-09-20', 'Kroger', 1500, [{ name: 'Eggs, large, dozen', priceCents: 329, product: eggs, category: 'dairy' }, { name: 'Milk 2%', priceCents: 349, product: milk, category: 'dairy' }]);
    trip('2026-10-15', 'Costco', 9900, undefined);
    trip('2026-10-18', 'Kroger', 1200, [{ name: 'Eggs, large, dozen', priceCents: 339, product: eggs, category: 'dairy' }, { name: 'Milk 2%', priceCents: 349, product: milk, category: 'dairy' }]);
    trip('2026-11-29', 'Kroger', 2650, [{ name: 'Eggs, large, dozen', priceCents: 349, product: eggs, category: 'dairy' }, { name: 'Milk 2%', priceCents: 359, product: milk, category: 'dairy' },
      { name: 'Beef chuck', priceCents: 1299, quantity: 2.1, unit: 'lb', product: beef, category: 'meat' }, { name: 'Savings', priceCents: -100, product: null, category: 'other' }], 150);
    trip('2026-12-10', 'H Mart', 2398, [{ name: 'Garlic pack', priceCents: 398, quantity: 2, unit: 'each', product: garlic, category: 'produce' },
      { name: 'Milk', priceCents: 449, product: milk, category: 'dairy' }, { name: 'Eggs', priceCents: 359, product: eggs, category: 'dairy' }], 80);
  });
  after(() => { db.close(); fs.rmSync(TMP, { recursive: true, force: true }); });

  it('did I get it, and when: the question asked on 2026-12-10', () => {
    assert.equal(ask('Did I get garlic in November?'), 'No, garlic isn’t on the one shopping trip saved in November.');
    assert.equal(ask('did we buy garlic this month'), 'Yes, you bought garlic today at H Mart ($3.98).');
    assert.equal(ask('Have we ever bought garlic?'), 'Yes, you bought garlic today at H Mart ($3.98).');
    assert.equal(ask('did we get eggs in October'), 'Yes, you bought eggs on October 18 at Kroger ($3.39).');
    assert.equal(ask('Did we buy milk in October?', true), 'Yes, you bought milk on October 18 at Kroger ($3.49).', 'a known thing: the rules answer, Claude or not');
    assert.equal(ask('When did we last buy eggs?'), 'You last bought eggs today at H Mart ($3.59).');
    assert.equal(ask('when did we last buy beef'), 'You last bought beef on November 29 at Kroger ($12.99). That’s 11 days ago.');
    assert.equal(ask('How often do we buy eggs?'), 'You buy eggs about every 27 days: 4 times since September 20.');
    assert.equal(ask('how often do we buy garlic'), 'You’ve only bought garlic today at H Mart ($3.98): too few times to say how often.');
    assert.equal(ask('where did we get the milk'), 'You’ve bought milk at Kroger (3 times) and H Mart (once).');
    assert.equal(ask('how much beef did we buy this year'), '2.1 pounds of beef this year, bought once.');
  });

  it('keeps a word starting with d: only Cantonese D before a Chinese name is taken off', () => {
    assert.equal(pu.cleanItem('dates'), 'dates');
    assert.equal(pu.cleanItem('dasheen'), 'dasheen');
    assert.equal(pu.cleanItem('D菜心'), '菜心');
    assert.equal(pu.cleanItem('啲芋頭'), '芋頭');
  });

  it('says what it can’t tell, and what it never saw', () => {
    assert.equal(ask('did we buy eggs in October last year'), 'There are no shopping trips saved last year, so I can’t tell.', 'the year said last wins');
    assert.equal(ask('did we buy milk last week'), 'There are no shopping trips saved last week, so I can’t tell.');
    assert.equal(ask('did we buy milk eggs garlic last week'), 'There are no shopping trips saved last week, so I can’t tell.', 'said once for several');
    assert.equal(ask('Did we buy tofu in October?'), 'No, tofu isn’t on the one shopping trip saved in October. One more had only a total, so I can’t tell for it.');
    assert.equal(ask('when did we last buy tofu'), 'I don’t see tofu on any shopping trip saved yet. One more had only a total, so I can’t tell for it.');
    assert.equal(ask('when did we last buy tofu', true), null, 'never bought: Claude reads it, when it’s there');
    for (const t of ['did you get that', 'did I get the mail', 'how much was milk last time', 'what’s on the shopping list', 'turn on the kitchen light',
      'has the electricity bill gone up', 'is 5 a good price for the electricity', '電費貴咗未']) assert.equal(ask(t), null, t);
  });

  it('what was spent: in all, at a shop, on a thing, on a kind, and tax', () => {
    assert.equal(ask('How much did we spend this month?'), '$23.98 on shopping this month, over one trip.');
    assert.equal(ask('how much have we spent'), '$23.98 on shopping this month, over one trip.', 'spending: this month unless said');
    assert.equal(ask('how much did we spend in November'), '$26.50 on shopping in November, over one trip.');
    assert.equal(ask('How much did we spend at Kroger this year?'), '$53.50 at Kroger this year, over 3 trips.');
    assert.equal(ask('how much did we spend on eggs this year'), '$13.76 on eggs this year, bought 4 times.');
    assert.equal(ask('how much did we spend on meat in November'), '$12.99 on meat and fish in November, from the receipts.');
    assert.equal(ask('how much did we spend at Whole Foods'), 'I don’t see a trip to Whole Foods yet.');
    assert.equal(ask('how much did we spend at Whole Foods', true), null);
    assert.equal(ask('how much tax did we pay last month'), '$1.50 in tax last month, from the receipts.');
    assert.equal(ask('How much did I pay for garlic in November?'), 'No, garlic isn’t on the one shopping trip saved in November.');
    assert.equal(ask('what did eggs cost this year'), 'Yes, you bought eggs on September 20 at Kroger ($3.29), on October 18 at Kroger ($3.39), on November 29 at Kroger ($3.49) and today at H Mart ($3.59).');
  });

  it('eating out: asked about apart, and named after the groceries (2026-12-14)', () => {
    assert.equal(ask('how much did we spend eating out this month'), 'No meals out saved this month. Scan a restaurant’s receipt on the Shopping page to keep it.');
    const meal = (day: string, store: string, totalCents: number, tipCents: number | null) =>
      s.saveTrip({ day, store, totalCents, tipCents, kind: 'dining', source: 'receipt' }, 'user:1').id;
    const ids = [meal('2026-12-04', 'Pho 24', 5600, 800), meal('2026-12-08', 'Din Tai Fung', 8450, null)];
    assert.equal(ask('How much did we spend eating out this month?'), '$140.50 eating out this month, twice. At Din Tai Fung ($84.50) and Pho 24 ($56). That includes $8 in tips.');
    assert.equal(ask('what did we spend at restaurants in December'), '$140.50 eating out in December, twice. At Din Tai Fung ($84.50) and Pho 24 ($56). That includes $8 in tips.');
    // Which restaurant: the same answer, asked another way (2026-12-14).
    for (const q of ['Which restaurant did we go to this month?', 'which restaurants', 'where did we eat out this month', '今個月去咗邊間餐廳？', '这个月去了哪家餐厅', 'tháng này đi ăn nhà hàng nào']) {
      assert.match(ask(q)!, /Din Tai Fung/, q);
    }
    assert.equal(ask('how much did we spend eating out in November'), 'No meals out saved in November. Scan a restaurant’s receipt on the Shopping page to keep it.');
    assert.equal(ask('How much did we spend this month?'), '$23.98 on shopping this month, over one trip. Eating out was another $140.50.');
    assert.equal(ask('how much did we spend at Pho 24'), '$56 at Pho 24 so far, over one trip.', 'a restaurant by name: as a shop');
    assert.equal(ask('這個月出街食飯使咗幾多錢？'), '今個月出街食飯使咗140.50蚊，兩次。去咗Din Tai Fung（84.50蚊）、Pho 24（56蚊）。包括8蚊貼士。');
    assert.equal(ask('这个月在外面吃饭花了多少钱'), '这个月在外面吃饭花了140.50美元，两次。去了Din Tai Fung（84.50美元）、Pho 24（56美元）。其中小费8美元。');
    assert.match(ask('tháng này ăn ngoài hết bao nhiêu')!, /^Tháng này ăn ngoài hết 140\.50 đô, hai lần\. Ở Din Tai Fung \(84\.50 đô\) và Pho 24 \(56 đô\)\. Trong đó tiền boa 8 đô\.$/);
    // In Chat, two restaurants or more as a table under the total; the sentences are what's said.
    const t = pu.runPurchaseCommand('how much did we spend eating out this month', undefined, false, TODAY)!.actions[0];
    assert.equal(t.tool, 'show_table');
    assert.deepEqual(t.result, {
      title: '$140.50 eating out this month, twice.',
      columns: ['Restaurant', 'Times', 'Spent', 'Last time'],
      rows: [['Din Tai Fung', 'Once', '$84.50', 'Tuesday'], ['Pho 24', 'Once', '$56', 'Friday']],
      note: 'That includes $8 in tips.',
    });
    // Twice at one restaurant: each meal in the table (2026-12-19).
    const again = meal('2026-12-09', 'Pho 24', 4200, null);
    s.deleteTrip(ids.pop()!);
    assert.deepEqual(pu.runPurchaseCommand('how much did we spend eating out this month', undefined, false, TODAY)!.actions[0].result, {
      title: '$98 eating out this month, twice.',
      columns: ['When', 'Restaurant', 'Spent'],
      rows: [['Yesterday', 'Pho 24', '$42'], ['Friday', 'Pho 24', '$56']],
      note: 'That includes $8 in tips.',
    });
    s.deleteTrip(again);
    assert.deepEqual(pu.runPurchaseCommand('how much did we spend eating out this month', undefined, false, TODAY)!.actions, [], 'one restaurant: a sentence');
    assert.equal(ask('how much did we spend eating out this month'), '$56 eating out this month, once. That was at Pho 24, on Friday. That includes $8 in tips.');
    assert.equal(ask('what was the biggest shopping trip this month'), 'The biggest shop this month was today at H Mart ($23.98).', 'a meal out isn’t a shopping trip');
    for (const id of ids) s.deleteTrip(id);
  });

  it('online orders: named after the groceries, asked about by shop or thing, and not a shopping trip (2026-12-24)', () => {
    s.importOrders([
      { orderRef: '111-1', day: '2026-12-05', store: 'Amazon', totalCents: 3400, kind: 'online', items: [{ name: 'Printer ink', priceCents: 3400, quantity: 1, category: null }] },
      { orderRef: 'T-1', day: '2026-12-06', store: 'Temu', totalCents: 800, kind: 'online', items: [{ name: 'Phone case', priceCents: 800, quantity: 1, category: null }] },
    ], 'user:1');
    assert.equal(ask('How much did we spend this month?'), '$23.98 on shopping this month, over one trip. Online orders were another $42.');
    assert.equal(ask('how much did we spend at Amazon'), '$34 at Amazon so far, over one trip.');
    assert.match(ask('這個月使咗幾多錢？')!, /網上買嘢另外使咗42蚊。$/);
    assert.equal(ask('what was the biggest shopping trip this month'), 'The biggest shop this month was today at H Mart ($23.98).', 'an online order isn’t a shopping trip');
    for (const t of s.spending('2026-12').trips.filter((x) => x.kind === 'online')) s.deleteTrip(t.id);
  });

  it('a trip, a shop, and the most', () => {
    assert.equal(ask('What did we buy at Kroger last time?'), 'On November 29 at Kroger ($26.50): egg, milk and beef.');
    assert.equal(ask('what did we get today'), 'Today at H Mart ($23.98): garlic, milk and egg.');
    assert.equal(ask('what did we buy at costco'), 'On October 15 at Costco ($99). Only the total was saved.');
    assert.equal(ask('When did we last go to Costco?'), 'The last trip to Costco was on October 15, $99.');
    assert.equal(ask('which store do we go to most this year'), 'Most trips this year: Kroger (3 trips, $53.50), Costco (one trip, $99) and H Mart (one trip, $23.98).');
    assert.equal(ask('what do we spend the most on this year'), 'Most spent this year: milk ($15.06), egg ($13.76) and beef ($12.99).');
    assert.equal(ask('what was the most expensive thing last month'), 'The most expensive thing last month was beef, on November 29 at Kroger ($12.99).');
    assert.equal(ask('what was our biggest shop this year'), 'The biggest shop this year was on October 15 at Costco ($99).');
  });

  it('prices over time: up, and a good price', () => {
    assert.equal(ask('has milk gone up?'), 'The price of milk has gone up: $4.49 today, against a usual $3.49 to $3.82.');
    assert.equal(ask('is $3 a good price for milk'), 'Yes, $3 is less than you usually pay for milk ($3.49 to $3.82).');
    assert.equal(ask('Milk for $3.55, is that a good price?'), '$3.55 is about what you usually pay for milk ($3.49 to $3.82).');
    assert.equal(ask('has garlic gone up'), 'Too few prices for garlic to tell yet: today $1.99.');
  });

  it('in Cantonese, Mandarin and Vietnamese', () => {
    assert.equal(ask('十一月有冇買蒜頭？'), '冇，11月淨係記低咗一次買嘢，冇蒜頭。');
    assert.equal(ask('今個月有冇買蒜頭'), '有，今日喺H Mart（3.98蚊）買過蒜頭。');
    assert.equal(pu.runPurchaseCommand('十一月有没有买大蒜', 'zh', false, TODAY)?.response, '没有，11月只记录了一次购物，里面没有大蒜。');
    assert.equal(ask('上次幾時買雞蛋'), '雞蛋上次係今日喺H Mart（3.59蚊）買。');
    assert.equal(ask('雞蛋幾耐買一次'), '雞蛋大約每27日買一次，9月20號到而家買咗4次。');
    assert.equal(ask('上個月喺Kroger使咗幾多錢'), '上個月喺Kroger使咗26.50蚊，去咗一次。');
    assert.equal(ask('今個月使咗幾多錢'), '今個月買嘢使咗23.98蚊，去咗一次。');
    assert.equal(ask('上次喺Kroger買咗咩'), '11月29號喺Kroger（26.50蚊）：雞蛋、牛奶、牛肉。');
    assert.equal(ask('牛奶貴咗未'), '牛奶貴咗：今日4.49蚊，平時3.49蚊至3.82蚊。');
    assert.equal(ask('tháng 11 có mua tỏi không'), 'Không, tháng 11 chỉ có một lần đi chợ được lưu, không có tỏi.');
    assert.equal(ask('mua trứng lần cuối khi nào'), 'Trứng mua lần cuối hôm nay ở H Mart (3.59 đô).');
    assert.equal(ask('tháng này tiêu bao nhiêu'), 'Tháng này đi chợ hết 23.98 đô, một lần.');
  });

  it('several things in one question, each answered (beets and limes, 2026-12-10)', () => {
    assert.equal(ask('Did we buy milk and garlic last month?'), 'Yes, you bought milk ($3.59) on November 29 at Kroger. I don’t see garlic last month.');
    // Said together by trip; "buy buy" and "beef milk" without a comma, as typed on 2026-12-10.
    assert.equal(ask('Did I buy buy beef milk, eggs and tofu last month'),
      'Yes, you bought beef ($12.99), milk ($3.59) and eggs ($3.49) on November 29 at Kroger. I don’t see tofu last month.');
    assert.equal(ask('did we get garlic and beef this year'), 'Yes, you bought beef ($12.99) on November 29 at Kroger. And garlic ($3.98) today at H Mart.');
    assert.equal(ask('did we get tofu, limes and garlic last month'), 'No, tofu isn’t on the one shopping trip saved last month. No, limes isn’t on the one shopping trip saved last month. No, garlic isn’t on the one shopping trip saved last month.', 'none bought: each said');
    assert.equal(ask('when did we last buy beef, garlic and tofu'),
      'You last bought beef on November 29 at Kroger ($12.99). That’s 11 days ago. You last bought garlic today at H Mart ($3.98). I don’t see tofu on any shopping trip saved yet. One more had only a total, so I can’t tell for it.');
    assert.equal(ask('上個月有冇買牛奶同蒜頭'), '有，11月29號喺Kroger買咗牛奶（3.59蚊）。上個月冇見到蒜頭。');
    assert.equal(ask('did we buy tofu and limes last month', true), null, 'none bought before: Claude reads it');
    assert.equal((pu.runPurchaseTool({ question: 'bought', items: ['beef', 'garlic'], from: '2026-11-01', to: '2026-11-30' }, 'en', TODAY) as { response: string }).response,
      'Yes, you bought beef ($12.99) on November 29 at Kroger. I don’t see garlic in November.');
  });

  it('Claude’s tool: any wording, the same answers', () => {
    const tool = (args: Record<string, unknown>, lang: 'en' | 'yue' = 'en') => {
      const r = s.runShoppingTool({ action: 'history', ...args }, 'user:1', lang);
      return 'error' in r ? r.error : r.response;
    };
    assert.equal(pu.runPurchaseTool({ question: 'bought', items: ['garlic'], from: '2026-11-01', to: '2026-11-30' }, 'en', TODAY).hasOwnProperty('response'), true);
    assert.equal((pu.runPurchaseTool({ question: 'bought', items: ['garlic'], from: '2026-11-01', to: '2026-11-30' }, 'en', TODAY) as { response: string }).response,
      'No, garlic isn’t on the one shopping trip saved in November.');
    assert.equal((pu.runPurchaseTool({ question: 'spent', store: 'kroger', from: '2026-01-01', to: TODAY }, 'en', TODAY) as { response: string }).response,
      '$53.50 at Kroger this year, over 3 trips.');
    assert.equal((pu.runPurchaseTool({ question: 'trip', from: '2026-11-29', to: '2026-11-29' }, 'en', TODAY) as { response: string }).response,
      'On November 29 at Kroger ($26.50): egg, milk and beef.');
    assert.match(tool({ question: 'everything' }), /^question must be one of/);
    assert.match(tool({ question: 'bought' }), /items is required/);
    assert.match(tool({ question: 'good_price', items: ['milk'] }), /price is required/);
  });

  it('reads the period said', () => {
    const p = (t: string) => { const r = pu.readPurchaseAsk(t, TODAY); return r && r.ask.period && [r.ask.period.kind, r.ask.period.from, r.ask.period.to]; };
    assert.deepEqual(p('did we buy eggs in November'), ['month', '2026-11-01', '2026-11-30']);
    assert.deepEqual(p('did we buy eggs in December'), ['month', '2026-12-01', TODAY]);
    assert.deepEqual(p('did we buy eggs in January'), ['month', '2026-01-01', '2026-01-31'], 'the last January');
    assert.deepEqual(p('did we buy eggs last week'), ['last_week', '2026-11-30', '2026-12-06']);
    assert.deepEqual(p('did we buy eggs this week'), ['this_week', '2026-12-07', TODAY]);
    assert.deepEqual(p('did we buy eggs on Saturday'), ['day', '2026-12-05', '2026-12-05']);
    assert.deepEqual(p('did we buy eggs on November 29th'), ['day', '2026-11-29', '2026-11-29']);
    assert.deepEqual(p('did we buy eggs in the last 2 weeks'), ['days', '2026-11-27', TODAY]);
    assert.deepEqual(p('上個月有冇買雞蛋'), ['last_month', '2026-11-01', '2026-11-30']);
    assert.deepEqual(p('tháng trước có mua trứng không'), ['last_month', '2026-11-01', '2026-11-30']);
  });
});
