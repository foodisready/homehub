/**
 * The shopping list and trips, against a temp SQLite DB: what voice and Chat read as a list command in each
 * language, what's kept, what comes off the list, what a month cost, and what a receipt read by Claude becomes.
 */
process.env.TZ = 'America/New_York';

import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import type Database from 'better-sqlite3';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-shopping-test-'));

let db: Database.Database;
let s: typeof import('./shopping');
let r: typeof import('./receipts');
let p: typeof import('./products');
let pr: typeof import('./prices');
let rs: typeof import('./restock');
let us: typeof import('./use-soon');
let dn: typeof import('./dinner');

const names = () => s.listItems().map((i) => i.name);

describe('shopping list', () => {
  before(async () => {
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    db = (await import('../db')).getDb();
    s = await import('./shopping');
    r = await import('./receipts');
    p = await import('./products');
    pr = await import('./prices');
    rs = await import('./restock');
    us = await import('./use-soon');
    dn = await import('./dinner');
    db.prepare("INSERT INTO users (name, password_hash, role) VALUES ('jeff@example.com', 'x', 'admin')").run();
  });
  after(() => { db.close(); fs.rmSync(TMP, { recursive: true, force: true }); });
  beforeEach(() => {
    db.exec('DELETE FROM shopping_items; DELETE FROM shopping_trip_items; DELETE FROM shopping_trips; DELETE FROM shopping_product_names; DELETE FROM shopping_products; DELETE FROM dinner_made;');
    r.forgetReceiptAsks();
  });

  describe('a cart set aside at one shop, for the next', () => {
    it('keeps it bought there until it is saved, and unticking puts it back on the list', () => {
      s.addItems(['Lime', 'Oatly', 'Rice'], 'jeff@example.com');
      const [lime, oatly, rice] = s.listItems();
      s.tickItem(lime.id, true, 'jeff@example.com');
      s.tickItem(oatly.id, true, 'jeff@example.com');
      s.setHeld(lime.id, { store: '  Kroger ', day: '2026-12-23' });
      s.setHeld(oatly.id, { store: 'Kroger', day: '2026-12-23' });
      assert.deepEqual(s.listItems().map((i) => [i.name, i.held]), [
        ['Lime', { store: 'Kroger', day: '2026-12-23' }], ['Oatly', { store: 'Kroger', day: '2026-12-23' }], ['Rice', null]]);
      assert.throws(() => s.setHeld(rice.id, { store: 'Kroger', day: '2026-12-23' }), /in the cart/);
      assert.throws(() => s.setHeld(lime.id, { store: '', day: '2026-12-23' }), /which shop/);
      assert.throws(() => s.setHeld(lime.id, { store: 'Kroger', day: 'today' }), /YYYY-MM-DD/);
      s.setHeld(oatly.id, null);
      assert.equal(s.listItems().find((i) => i.id === oatly.id)?.held, null, 'back in the cart');
      s.tickItem(lime.id, false, 'jeff@example.com');
      s.tickItem(lime.id, true, 'jeff@example.com');
      assert.equal(s.listItems().find((i) => i.id === lime.id)?.held, null, 'out of the cart is out of the shop too');
    });
  });

  describe('reading what was said', () => {
    const read = (t: string) => s.readShopping(t);

    it('English: add, take off and read, however it is put', () => {
      assert.deepEqual(read('Add milk and eggs to the shopping list'), { op: 'add', items: ['milk', 'eggs'], lang: 'en' });
      assert.deepEqual(read('please put some bread on the grocery list.'), { op: 'add', items: ['bread'], lang: 'en' });
      assert.deepEqual(read('add oat milk, bananas & mac and cheese to the list'), { op: 'add', items: ['oat milk', 'bananas', 'mac and cheese'], lang: 'en' });
      assert.deepEqual(read('Add to the shopping list: rice, soy sauce'), { op: 'add', items: ['rice', 'soy sauce'], lang: 'en' });
      assert.deepEqual(read('take milk off the list'), { op: 'remove', items: ['milk'], lang: 'en' });
      assert.deepEqual(read('Remove eggs from the shopping list'), { op: 'remove', items: ['eggs'], lang: 'en' });
      for (const q of ['What’s on the shopping list?', "what's on the grocery list", 'Read me the shopping list', 'what do we need from the store', 'What do we need to buy?', "Show me what's on my shopping list", 'tell me what is on the grocery list']) {
        assert.deepEqual(read(q), { op: 'read', lang: 'en' }, q);
      }
      // The list by its other names.
      for (const q of ['add milk to the shopping cart', 'put eggs in the cart', 'add bread to my grocery basket', 'add rice to the shopping bag']) {
        assert.equal(read(q)?.op, 'add', q);
      }
      assert.deepEqual(read('take milk out of the cart'), { op: 'remove', items: ['milk'], lang: 'en' });
      assert.equal(read("what's in the shopping cart")?.op, 'read');
    });

    it('Cantonese and Mandarin', () => {
      const yue = read('加牛奶同雞蛋落購物清單');
      assert.equal(yue?.op, 'add');
      assert.deepEqual(yue && 'items' in yue ? yue.items : null, ['牛奶', '雞蛋']);
      const zh = read('把鸡蛋和豆腐加到购物清单');
      assert.deepEqual(zh && 'items' in zh ? zh.items : null, ['鸡蛋', '豆腐']);
      assert.equal(zh?.lang, 'zh');
      assert.deepEqual(read('購物清單加豉油')?.op, 'add');
      assert.deepEqual(read('幫我 加 牛 奶 落 購 物 清 單 呀'), { op: 'add', items: ['牛奶'], lang: yue!.lang }, 'spaces from speech recognition');
      const remove = read('將牛奶由購物清單剔走');
      assert.deepEqual(remove && 'items' in remove ? [remove.op, remove.items] : null, ['remove', ['牛奶']]);
      // 街市袋, 街市單, the receipt and the cart too; 街時代 is how speech recognition hears 街市袋.
      for (const q of ['加牛奶到街市袋', '加牛奶入街時代', '加牛奶落收條', '加牛奶入街市單', '把牛奶加到购物车', '加牛奶落買餸單']) {
        const got = read(q);
        assert.deepEqual(got && 'items' in got ? [got.op, got.items] : null, ['add', ['牛奶']], q);
      }
      for (const q of ['購物清單有咩？', '购物清单上有什么', '要買啲咩呀', '讀吓購物清單']) assert.equal(read(q)?.op, 'read', q);
    });

    it('Vietnamese', () => {
      assert.deepEqual(read('Thêm sữa và trứng vào danh sách mua sắm'), { op: 'add', items: ['sữa', 'trứng'], lang: 'vi' });
      assert.deepEqual(read('xóa sữa khỏi danh sách đi chợ'), { op: 'remove', items: ['sữa'], lang: 'vi' });
      assert.equal(read('Danh sách mua sắm có gì vậy?')?.op, 'read');
      assert.equal(read('cần mua gì')?.op, 'read');
      assert.deepEqual(read('thêm sữa vào giỏ hàng'), { op: 'add', items: ['sữa'], lang: 'vi' });
      assert.deepEqual(read('thêm trứng vào giỏ đi chợ'), { op: 'add', items: ['trứng'], lang: 'vi' });
      assert.deepEqual(read('bỏ sữa khỏi giỏ hàng'), { op: 'remove', items: ['sữa'], lang: 'vi' });
    });

    it('several said with nothing between them, as speech recognition writes them', () => {
      const items = (t: string) => { const a = read(t); return a && 'items' in a ? a.items : null; };
      assert.deepEqual(items('加雞蛋牛奶麵包落購物清單'), ['雞蛋', '牛奶', '麵包']);
      assert.deepEqual(items('幫我 加 雞 蛋 牛 奶 落 購 物 清 單'), ['雞蛋', '牛奶'], 'spaces from speech recognition');
      assert.deepEqual(items('把鸡蛋牛奶加到购物清单'), ['鸡蛋', '牛奶']);
      assert.deepEqual(items('加臘腸豉油同冬菇落購物清單'), ['臘腸', '豉油', '冬菇'], 'with 同 as well');
      assert.deepEqual(items('將雞蛋牛奶由購物清單剔走'), ['雞蛋', '牛奶']);
      assert.deepEqual(items('add lemon onion lime garlic to the list'), ['lemon', 'onion', 'lime', 'garlic']);
      assert.deepEqual(items('add bell pepper tomato pork belly to the shopping list'), ['bell pepper', 'tomato', 'pork belly']);
      // One thing stays one thing.
      assert.deepEqual(items('加牛肉麵落購物清單'), ['牛肉麵']);
      assert.deepEqual(items('加麻油落購物清單'), ['麻油']);
      assert.deepEqual(items('加雞翼落購物清單'), ['雞翼']);
      assert.deepEqual(items('add cream cheese to the list'), ['cream cheese'], 'two English words stay one thing');
      assert.deepEqual(items('add garlic bread and milk to the list'), ['garlic bread', 'milk']);
      assert.deepEqual(items('add soy sauce chicken thighs onions to the list'), ['soy sauce', 'chicken thighs', 'onions']);
      assert.deepEqual(items('add mac and cheese to the list'), ['mac and cheese']);
      assert.deepEqual(items('thêm rau răm ngò gai vào danh sách mua sắm'), ['rau răm ngò gai'], 'Vietnamese is not split this way');
    });

    it('nothing else', () => {
      for (const t of ['turn on the kitchen light', 'add 10 minutes', 'put the kids to bed', 'what is on the TV', 'tell Ethan to come down',
        '開廚房燈', '加大音量', 'add the song to the queue', 'put the dishes in the basket', '加牛奶落咖啡', 'bật đèn bếp', 'what do we need', 'list', 'add to the list']) {
        assert.equal(read(t), null, t);
      }
    });
  });

  describe('the list', () => {
    it('adds once, whatever the case or plural, and says who added it', () => {
      assert.deepEqual(s.addItems(['eggs', 'Milk'], 'user:1'), { added: ['eggs', 'Milk'], already: [] });
      assert.deepEqual(s.addItems(['Egg', 'milk', 'rice'], 'voice'), { added: ['rice'], already: ['eggs', 'Milk'] });
      const items = s.listItems();
      assert.deepEqual(items.map((i) => [i.name, i.addedBy]), [['eggs', 'Jeff'], ['Milk', 'Jeff'], ['rice', 'voice']]);
    });

    it('ticks, renames and takes off', () => {
      s.addItems(['Oat milk', 'Eggs', 'Bread'], 'user:1');
      const [oat] = s.listItems();
      assert.equal(s.tickItem(oat.id, true, 'user:1').ticked, true);
      assert.equal(s.tickItem(oat.id, false, 'user:1').ticked, false);
      assert.equal(s.renameItem(oat.id, ' oat milk, barista ').name, 'oat milk, barista');
      // "milk" is the only item with milk in it, so it's that one.
      assert.deepEqual(s.removeByNames(['milk', 'cheese']), { removed: ['oat milk, barista'], notOn: ['cheese'] });
      assert.deepEqual(names(), ['Eggs', 'Bread']);
      assert.throws(() => s.tickItem(9999, true, 'user:1'), s.ShoppingError);
    });

    it('answers by voice and in Chat in the language it was said in', () => {
      assert.equal(s.runShoppingCommand('add milk and eggs to the shopping list', 'voice')?.response, 'Added milk and eggs to the shopping list.');
      assert.equal(s.runShoppingCommand('add milk and bread to the list', 'voice')?.response, 'Added bread to the shopping list. Milk is on it already.');
      assert.equal(s.runShoppingCommand('add milk to the list', 'voice')?.response, 'Milk is already on the shopping list.');
      assert.equal(s.runShoppingCommand('購物清單有咩？', 'voice', 'yue')?.response, '購物清單有：milk、eggs、bread。');
      assert.equal(s.runShoppingCommand('xóa bread khỏi danh sách mua sắm', 'voice')?.response, 'Đã xóa bread khỏi danh sách mua sắm.');
      assert.equal(s.runShoppingCommand('take cheese off the list', 'voice')?.response, 'Cheese is not on the shopping list.');
      db.exec('DELETE FROM shopping_items');
      assert.equal(s.runShoppingCommand('what’s on the shopping list', 'voice')?.response, 'The shopping list is empty.');
      assert.equal(s.runShoppingCommand('turn on the porch light', 'voice'), null);
    });

    it('reads a long list out as its first twelve and how many more', () => {
      s.addItems(Array.from({ length: 16 }, (_, n) => `Thing ${n + 1}`), 'user:1');
      assert.match(s.runShoppingCommand('what’s on the shopping list', 'voice')!.response, /Thing 12, and 4 more\.$/);
    });

    it('shows two or more in Chat as bullets, every one, with a count', () => {
      s.addItems(Array.from({ length: 16 }, (_, n) => `Thing ${n + 1}`), 'user:1');
      const a = s.runShoppingCommand('show me what’s on my shopping list', 'user:1')!.actions;
      assert.equal(a.length, 1);
      assert.equal(a[0].tool, 'show_list');
      const r = a[0].result as { title: string; items: string[]; ids: number[] };
      assert.equal(r.title, 'On the shopping list (16):');
      assert.equal(r.items.length, 16);
      assert.deepEqual(r.ids, s.listItems().map((i) => i.id), 'each to tick by its id');
      db.exec('DELETE FROM shopping_items');
      s.addItems(['milk'], 'user:1');
      assert.deepEqual(s.runShoppingCommand('what’s on the shopping list', 'user:1')!.actions, [], 'one is said, not listed');
    });

    it('Claude’s tool adds, takes off and reads, and needs items', () => {
      assert.equal((s.runShoppingTool({ action: 'add', items: ['豉油'] }, 'user:1', 'yue') as { response: string }).response, '已經將豉油加咗落購物清單。');
      assert.deepEqual(s.runShoppingTool({ action: 'add' }, 'user:1', 'en'), { error: 'items is required: what to add or remove' });
      assert.deepEqual(s.runShoppingTool({ action: 'buy', items: ['x'] }, 'user:1', 'en'), { error: 'action must be add, remove, read, usual, use_soon, freezer, dinner, price or history' });
      assert.equal((s.runShoppingTool({ action: 'read' }, 'user:1', 'en') as { response: string }).response, 'On the shopping list: 豉油.');
    });
  });

  describe('trips and spending', () => {
    it('Done shopping records the trip and takes what was bought off the list', () => {
      s.addItems(['Milk', 'Eggs', 'Soy sauce'], 'user:1');
      const [milk, eggs] = s.listItems();
      const trip = s.saveTrip({ day: '2026-12-05', store: ' Kroger ', totalCents: 1234, source: 'typed', bought: [milk.id, eggs.id] }, 'user:1');
      assert.equal(trip.store, 'Kroger');
      assert.deepEqual(trip.items.map((i) => [i.name, i.priceCents]), [['Milk', null], ['Eggs', null]]);
      assert.deepEqual(names(), ['Soy sauce']);
      assert.throws(() => s.saveTrip({ day: '2026-13-40', store: null, totalCents: 1, source: 'typed' }, 'user:1'), s.ShoppingError);
      assert.throws(() => s.saveTrip({ day: '2099-01-01', store: null, totalCents: 1, source: 'typed' }, 'user:1'), /future/);
      assert.throws(() => s.saveTrip({ day: '2026-12-05', store: null, totalCents: -5, source: 'typed' }, 'user:1'), /total/);
      assert.throws(() => s.saveTrip({ day: '2026-12-05', store: null, totalCents: 1.5, source: 'typed' }, 'user:1'), /total/);
    });

    it('keeps a restaurant’s bill for spending only, apart from groceries (2026-12-14)', () => {
      s.addItems(['Beef'], 'user:1');
      const [beef] = s.listItems();
      s.saveTrip({ day: '2026-12-03', store: 'Kroger', totalCents: 2000, source: 'typed' }, 'user:1');
      const meal = s.saveTrip({ day: '2026-12-04', store: 'Pho 24', totalCents: 5600, taxCents: 400, tipCents: 800, source: 'receipt', kind: 'dining',
        items: [{ name: 'Beef pho', priceCents: 1500, quantity: 1, category: 'meat' }], bought: [beef.id] }, 'user:1');
      assert.deepEqual([meal.kind, meal.tipCents, meal.items.length], ['dining', 800, 0], 'no dishes kept');
      assert.deepEqual(names(), ['Beef'], 'nothing taken off the list');
      const dec = s.spending('2026-12');
      assert.equal(dec.totalCents, 2000, 'groceries only');
      assert.deepEqual(dec.dining, { cents: 5600, trips: 1, tipCents: 800 });
      assert.deepEqual(dec.byStore.map((b) => b.store), ['Kroger']);
      assert.equal(dec.months.at(-1)!.diningCents, 5600);
      assert.equal(dec.trips.length, 2, 'both listed for the month');
      assert.ok(!s.recentStores().includes('Pho 24'), 'not offered as a shop');
      assert.throws(() => s.saveTrip({ day: '2026-12-04', store: null, totalCents: 100, tipCents: -1, kind: 'dining', source: 'typed' }, 'user:1'), /tip/);
      for (const t of dec.trips) s.deleteTrip(t.id);
      s.deleteItem(beef.id);
    });

    it('brings in online orders from a shop’s file, by shop and apart from groceries, once each (2026-12-24)', () => {
      s.saveTrip({ day: '2026-12-03', store: 'Kroger', totalCents: 2000, source: 'typed' }, 'user:1');
      const orders = [
        { orderRef: '111-1', day: '2026-12-05', store: 'Amazon', totalCents: 2599, kind: 'online', items: [{ name: 'USB-C charger', priceCents: 2599, quantity: 1, category: null }] },
        { orderRef: '111-2', day: '2026-12-08', store: 'Amazon', totalCents: 1200, kind: 'groceries', items: [{ name: 'Almonds', priceCents: 1200, quantity: 1, category: 'snacks' }] },
        { orderRef: '111-2', day: '2026-12-08', store: 'Amazon', totalCents: 3400, kind: 'online', items: [{ name: 'Printer ink', priceCents: 3400, quantity: 1, category: null }] },
        { orderRef: 'T-9', day: '2026-12-09', store: 'Temu', totalCents: 800, kind: 'online', items: [{ name: 'Phone case', priceCents: 800, quantity: 1, category: null }] },
      ];
      assert.deepEqual(s.importOrders(orders, 'user:1'), { added: 4, already: 0 });
      assert.deepEqual(s.importOrders(orders, 'user:1'), { added: 0, already: 4 }, 'the same file again adds nothing');
      const dec = s.spending('2026-12');
      assert.equal(dec.totalCents, 3200, 'groceries: Kroger and the almonds');
      assert.deepEqual(dec.online, [{ store: 'Amazon', cents: 5999, orders: 2 }, { store: 'Temu', cents: 800, orders: 1 }]);
      assert.deepEqual(dec.byStore.map((b) => b.store), ['Kroger', 'Amazon'], 'Amazon groceries count as groceries');
      assert.equal(dec.months.at(-1)!.onlineCents, 6799);
      const ink = dec.trips.find((t) => t.items[0]?.name === 'Printer ink')!;
      assert.deepEqual([ink.kind, ink.orderRef, ink.items[0].productId], ['online', '111-2', null], 'no product for an online thing');
      assert.ok(dec.trips.find((t) => t.items[0]?.name === 'Almonds')!.items[0].productId, 'groceries learn their price');
      assert.throws(() => s.importOrders([{ ...orders[0], orderRef: '' }], 'user:1'), /order number/);
      assert.throws(() => s.importOrders([{ ...orders[0], orderRef: '222', day: 'soon' }], 'user:1'), /date/);
      assert.equal(s.spending('2026-12').trips.length, 5, 'a bad one saves none');
      assert.throws(() => s.importOrders([], 'user:1'), /no orders/);
    });

    it('trips from a saved copy: one already here is left out, so the same file twice adds them once', () => {
      s.saveTrip({ day: '2026-12-03', store: 'H Mart', totalCents: 1200, source: 'receipt', items: [{ name: 'Bok choy', priceCents: 400, quantity: null, category: 'produce' }, { name: 'Tofu', priceCents: 800, quantity: null, category: null }] }, 'user:2');
      const trips = [
        // The same as the receipt above, the shop in another case and the lines in another order.
        { day: '2026-12-03', store: 'h mart ', totalCents: 1200, taxCents: null, kind: 'groceries', items: [{ name: 'Tofu', priceCents: 800, quantity: null, category: null, unit: null }, { name: 'Bok choy', priceCents: 400, quantity: null, category: 'produce', unit: null }] },
        // Two alike on one day, neither here yet: both go in.
        { day: '2026-12-05', store: 'Corner Market', totalCents: 300, taxCents: null, kind: 'groceries', items: [{ name: 'Milk', priceCents: 300, quantity: null, category: null, unit: null }] },
        { day: '2026-12-05', store: 'Corner Market', totalCents: 300, taxCents: null, kind: 'groceries', items: [{ name: 'Milk', priceCents: 300, quantity: null, category: null, unit: null }] },
        { day: '2026-12-06', store: 'Pho 79', totalCents: 2400, taxCents: null, kind: 'dining', tipCents: 400, items: [] },
      ];
      assert.deepEqual(s.importTrips(trips, 'user:1'), { added: 3, already: 1 });
      assert.deepEqual(s.importTrips(trips, 'user:1'), { added: 0, already: 4 }, 'the same file again adds nothing');
      const dec = s.spending('2026-12');
      assert.equal(dec.totalCents, 1800);
      assert.deepEqual(dec.dining, { cents: 2400, trips: 1, tipCents: 400 });
      // A different price is a different trip.
      assert.deepEqual(s.importTrips([{ ...trips[1], totalCents: 350, items: [{ ...trips[1].items[0], priceCents: 350 }] }], 'user:1'), { added: 1, already: 0 });
      assert.throws(() => s.importTrips([trips[0], { ...trips[1], day: 'soon' }], 'user:1'), /date/);
      assert.equal(s.spending('2026-12').trips.length, 5, 'a bad one saves none');
      assert.throws(() => s.importTrips([], 'user:1'), /no trips/);
    });

    it('a month’s spending by shop and kind, and the months before', () => {
      s.saveTrip({ day: '2026-12-02', store: 'Kroger', totalCents: 2150, taxCents: 150, source: 'receipt', items: [
        { name: 'Milk', priceCents: 400, quantity: 1, category: 'dairy' },
        { name: 'Chicken thighs', priceCents: 1700, quantity: null, category: 'meat' },
        { name: 'Savings', priceCents: -100, quantity: null, category: 'other' },
      ] }, 'user:1');
      s.saveTrip({ day: '2026-12-06', store: 'kroger', totalCents: 1000, source: 'typed' }, 'user:1');
      s.saveTrip({ day: '2026-12-07', store: 'H Mart', totalCents: 3000, source: 'typed' }, 'user:1');
      s.saveTrip({ day: '2026-10-15', store: 'Costco', totalCents: 9900, source: 'typed' }, 'user:1');
      const dec = s.spending('2026-12');
      assert.equal(dec.totalCents, 6150);
      assert.deepEqual(dec.byStore.map((b) => [b.store, b.cents, b.trips]), [['kroger', 3150, 2], ['H Mart', 3000, 1]]);
      assert.deepEqual(dec.byCategory, [{ category: 'meat', cents: 1700 }, { category: 'dairy', cents: 400 }]);
      assert.equal(dec.taxCents, 150);
      assert.equal(dec.notItemizedCents, 4000);
      assert.deepEqual(dec.months.map((m) => [m.month, m.totalCents]), [['2026-10', 9900], ['2026-11', 0], ['2026-12', 6150]]);
      assert.deepEqual(s.spending('2027-01').months.at(-1), { month: '2027-01', totalCents: 0, trips: 0, diningCents: 0, onlineCents: 0 });
      assert.throws(() => s.spending('December'), s.ShoppingError);
      const id = dec.trips[0].id;
      s.deleteTrip(id);
      assert.equal(s.spending('2026-12').trips.length, 2);
    });

    it('spending pace: quiet until three whole months, then the month at this rate against the middle of the three before', () => {
      const trip = (day: string, cents: number) => s.saveTrip({ day, store: 'Kroger', totalCents: cents, source: 'typed' }, 'user:1');
      trip('2026-09-12', 30000);
      trip('2026-10-03', 40000); trip('2026-11-20', 50000);
      trip('2026-12-02', 10000); trip('2026-12-09', 10000);
      // September began on the 12th: not a whole month, so too soon.
      assert.equal(s.spendingPace('2026-12-15'), null);
      trip('2026-09-05', 1000);
      // Sep 31000, Oct 40000, Nov 50000: usual 40000. 20000 by the 15th of 31 days: 41333, about the same.
      assert.deepEqual(s.spendingPace('2026-12-15'), { paceCents: 41333, usualCents: 40000, compared: 'same' });
      assert.equal(s.spendingPace('2026-12-07'), null, 'not in the first week');
      assert.equal(s.spendingPace('2026-12-10')!.compared, 'much-more'); // 62000
      assert.equal(s.spendingPace('2026-12-13')!.compared, 'more');      // 47692
      assert.equal(s.spendingPace('2026-12-18')!.compared, 'less');      // 34444
      assert.equal(s.spendingPace('2026-12-31')!.compared, 'much-less'); // 20000
      db.prepare("DELETE FROM shopping_trips WHERE day LIKE '2026-10-%'").run();
      assert.equal(s.spendingPace('2026-12-15'), null, 'a month with no trips');
    });

    it('suggests what’s bought on two trips or more and isn’t on the list', () => {
      const today = new Date();
      const day = (n: number) => { const d = new Date(today.getTime() - n * 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
      const trip = (n: number, items: string[]) => s.saveTrip({ day: day(n), store: 'Kroger', totalCents: 100, source: 'receipt',
        items: items.map((name) => ({ name, priceCents: 100, quantity: null, category: 'other' as const })) }, 'user:1');
      trip(20, ['Milk', 'Eggs', 'Bread']);
      trip(10, ['Milk', 'eggs', 'Apples']);
      trip(3, ['Milk']);
      assert.deepEqual(s.usualItems(), ['Milk', 'eggs'], 'as last bought');
      s.addItems(['Milk'], 'user:1');
      assert.deepEqual(s.usualItems(), ['eggs']);
      assert.deepEqual(s.recentStores(), ['Kroger']);
    });
  });

  describe('products', () => {
    const milk = { slug: 'milk', yue: '牛奶', zh: '牛奶', vi: 'Sữa', keepsDays: 10 };
    const receipt = (day: string, items: Record<string, unknown>[], bought: number[] = []) =>
      s.saveTrip({ day, store: 'Kroger', totalCents: 1000, source: 'receipt', bought,
        items: items.map((i) => ({ priceCents: 399, quantity: null, category: 'dairy', ...i })) as never }, 'user:1');

    it('knows a thing whatever each receipt calls it, and by its names in each language', () => {
      const a = receipt('2026-12-01', [{ name: 'Milk, 2%, gallon', product: milk, unit: 'each' }]);
      const b = receipt('2026-12-05', [{ name: 'Whole milk', product: { ...milk, yue: null, keepsDays: 7 } }]);
      const id = a.items[0].productId;
      assert.ok(id);
      assert.equal(b.items[0].productId, id);
      assert.equal(a.items[0].unit, 'each');
      for (const said of ['牛奶', 'milk', 'Milks', 'Sữa', 'sua', 'Whole milk', 'MILK, 2%, GALLON']) assert.equal(p.findProduct(said)?.id, id, said);
      const m = p.getProduct(id!)!;
      assert.deepEqual([m.name, m.yue, m.vi, m.category, m.keepsDays, m.fixed], ['Milk', '牛奶', 'Sữa', 'dairy', 10, false], 'the first receipt’s fridge life stays');
      assert.equal(p.findProduct('oat milk'), null);
      assert.deepEqual(p.productHistory(id!), { trips: 2, lastDay: '2026-12-05', lastStore: 'Kroger' });
    });

    it('knows a thing by another name for it: scallions are green onions', () => {
      const a = receipt('2026-12-02', [{ name: 'Green onions', category: 'produce', priceCents: 99, product: { slug: 'green onion', yue: '蔥', zh: '葱', vi: 'hành lá', keepsDays: 7 } }]);
      const id = a.items[0].productId;
      assert.ok(id);
      for (const said of ['scallion', 'Scallions', 'spring onions', 'green onion', '蔥']) assert.equal(p.findProduct(said)?.id, id, said);
      assert.equal(p.findProduct('onion'), null, 'an onion isn’t a green onion');
      assert.equal(p.findProduct('leek'), null);
      const said = s.runShoppingCommand('How much did I pay for scallion?', 'user:1', 'en', true)?.response ?? '';
      assert.match(said, /\$0\.99/, said);
    });

    const taro = { slug: 'taro', yue: '芋頭', zh: '芋头', vi: 'khoai môn', keepsDays: 14 };
    const taroReceipt = () => receipt('2026-12-03', [{ name: 'Taro root', category: 'produce', priceCents: 249, product: taro }]).items[0].productId!;

    it('is taught another name in each language, and says so', () => {
      const id = taroReceipt();
      assert.equal(s.runShoppingCommand('Dasheen is taro', 'user:1')?.response, 'Got it: when you say “Dasheen”, I’ll know you mean taro.');
      assert.equal(p.findProduct('dasheen')?.id, id);
      assert.equal(s.runShoppingCommand('芋仔即係芋頭', 'user:1')?.response, '知道喇：芋仔即係芋頭，之後我會記得。');
      assert.equal(s.runShoppingCommand('芋艿就是芋头', 'user:1', 'zh')?.response, '好的：芋艿就是芋头，以后我会记住。');
      assert.equal(s.runShoppingCommand('khoai sọ là khoai môn', 'user:1')?.response, 'Đã nhớ: khoai sọ là khoai môn. Từ giờ tôi sẽ hiểu tên này.');
      for (const w of ['芋仔', '芋艿', 'khoai sọ']) assert.equal(p.findProduct(w)?.id, id, w);
      assert.equal(s.runShoppingCommand('taro is also called eddo', 'user:1')?.response, 'Got it: when you say “eddo”, I’ll know you mean taro.', 'either way round, said clearly');
      assert.equal(s.runShoppingCommand('dasheen is the same as taro', 'user:1')?.response, 'I already know “dasheen” means taro.');
      assert.match(s.runShoppingCommand('how much did I pay for dasheen', 'user:1', 'en', true)?.response ?? '', /\$2\.49/);
    });

    it('isn’t taught by what only sounds like it', () => {
      taroReceipt();
      receipt('2026-12-03', [{ name: 'Green onions', category: 'produce', priceCents: 99, product: { slug: 'green onion', yue: '蔥', zh: '葱', vi: 'hành lá', keepsDays: 7 } }]);
      for (const t of ['taro is out', 'the taro is bad', 'dinner is taro', 'this one is taro', 'today is a good day', 'onion is green onion', '今晚係芋頭', '芋頭係咪好貴',
        'taro is green onion', 'the kids are hungry', 'what is taro']) {
        const said = s.runShoppingCommand(t, 'user:1')?.response ?? '';
        assert.doesNotMatch(said, /Got it|知道喇|好的：|Đã nhớ/, t);
      }
      assert.equal(p.findProduct('out'), null);
      assert.equal(p.findProduct('onion'), null);
      assert.match(s.runShoppingCommand('taro and green onion are the same thing', 'user:1')?.response ?? '', /both things you’ve bought/);
    });

    it('gives Claude the names it has, once, and keeps the one it matched', () => {
      const id = taroReceipt();
      const turn = { offered: false, missed: null };
      const first = s.shoppingToolStep({ action: 'price', items: ['dasheen'] }, 'user:1', 'en', 'how much was dasheen?', turn);
      assert.ok('reply' in first);
      assert.deepEqual((first.reply as { notKnown: string[] }).notKnown, ['dasheen']);
      assert.ok((first.reply as { knownItems: string[] }).knownItems.includes('Taro'));
      const again = s.shoppingToolStep({ action: 'price', items: ['taro'], same_as: [{ said: 'dasheen', known: 'taro' }] }, 'user:1', 'en', 'how much was dasheen?', turn);
      assert.ok('final' in again);
      assert.match(again.final.response, /\$2\.49/);
      assert.equal(p.findProduct('dasheen')?.id, id, 'kept: HomeHub answers it next time');

      // Not kept: a word nobody said, or one that's part of the other.
      const t2 = { offered: true, missed: null };
      s.shoppingToolStep({ action: 'price', items: ['taro'], same_as: [{ said: 'eddo', known: 'taro' }] }, 'user:1', 'en', 'how much was taro?', t2);
      assert.equal(p.findProduct('eddo'), null);
      s.shoppingToolStep({ action: 'history', question: 'bought', items: ['taro'], same_as: [{ said: 'taro root chips', known: 'taro' }] }, 'user:1', 'en', 'did I buy taro root chips', t2);
      assert.equal(p.findProduct('taro root chips'), null);

      // Nothing the same: HomeHub's own answer, kept for when Claude stops.
      const t3 = { offered: false, missed: null as unknown };
      const miss = s.shoppingToolStep({ action: 'price', items: ['durian'] }, 'user:1', 'en', 'how much was durian', t3 as never);
      assert.ok('reply' in miss);
      assert.match((t3.missed as { response: string }).response, /don’t have a price for durian/);
    });

    it('learns the list’s word for a thing, only when it was agreed bought', () => {
      s.addItems(['豉油', '腐乳'], 'user:1');
      const [soy, furu] = s.listItems();
      receipt('2026-12-01', [
        { name: 'Soy sauce, Lee Kum Kee', category: 'pantry', listItemId: soy.id, product: { slug: 'soy sauce', yue: '生抽', zh: '酱油', vi: 'nước tương', keepsDays: null } },
        { name: 'Fermented bean curd', category: 'pantry', listItemId: furu.id, product: { slug: 'fermented bean curd', yue: null, zh: null, vi: null, keepsDays: null } },
      ], [soy.id]);
      assert.equal(p.findProduct('豉油')?.slug, 'soy sauce');
      assert.equal(p.findProduct('腐乳'), null, 'the household didn’t tick it off');
    });

    it('savings and fees aren’t things; a typed trip finds things by name', () => {
      const t = receipt('2026-12-01', [
        { name: 'Milk', product: milk },
        { name: 'Savings', priceCents: -100, category: 'other', product: null },
        { name: 'Bag fee', priceCents: 10, category: 'other', product: null },
        { name: 'GROCERY', priceCents: 250, category: 'other', product: null },
        { name: 'Dragon fruit', category: 'produce', product: null },
      ]);
      assert.deepEqual(t.items.map((i) => i.productId === null), [false, true, true, true, false], 'a line the household added still counts');
      assert.equal(p.findProduct('dragon fruit')?.name, 'Dragon fruit');
      s.addItems(['牛奶', 'Bok choy'], 'user:1');
      const typed = s.saveTrip({ day: '2026-12-03', store: null, totalCents: 500, source: 'typed', bought: s.listItems().map((i) => i.id) }, 'user:1');
      assert.equal(typed.items[0].productId, t.items[0].productId);
      assert.equal(p.getProduct(typed.items[1].productId!)?.name, 'Bok choy');
    });

    it('the household’s changes stay, and two things can be made one', () => {
      const a = receipt('2026-12-01', [{ name: 'Milk, 2%, gallon', product: null }]);
      const b = receipt('2026-12-02', [{ name: 'Milk', product: milk }]);
      const [old, now] = [a.items[0].productId!, b.items[0].productId!];
      assert.notEqual(old, now);
      p.updateProduct(now, { keepsDays: 7, yue: '鮮奶' });
      receipt('2026-12-03', [{ name: 'Milk', product: { ...milk, keepsDays: 12 } }]);
      assert.equal(p.getProduct(now)!.keepsDays, 7);
      assert.equal(p.findProduct('鮮奶')?.id, now);
      assert.throws(() => p.updateProduct(now, { keepsDays: 0 }), s.ShoppingError);
      assert.throws(() => p.updateProduct(now, { name: ' ' }), s.ShoppingError);
      const merged = p.mergeProducts(old, now);
      assert.equal(merged.id, now);
      assert.equal(p.getProduct(old), null);
      assert.equal(s.getTrip(a.id)!.items[0].productId, now);
      assert.equal(receipt('2026-12-04', [{ name: 'Milk, 2%, gallon', product: null }]).items[0].productId, now, 'its old name finds it');
      assert.throws(() => p.mergeProducts(now, now), s.ShoppingError);
    });

    it('matches trips saved before products, once', () => {
      const t = s.saveTrip({ day: '2026-11-29', store: 'Kroger', totalCents: 500, source: 'receipt', items: [] }, 'user:1');
      const add = db.prepare('INSERT INTO shopping_trip_items (trip_id, name, price_cents, category) VALUES (?, ?, ?, ?)');
      add.run(t.id, 'Tofu', 249, 'meat'); add.run(t.id, 'Savings', -100, 'other'); add.run(t.id, 'Bottle deposit', 10, 'other');
      assert.equal(p.linkOldItems(), 1);
      assert.equal(p.linkOldItems(), 0);
      assert.deepEqual(s.getTrip(t.id)!.items.map((i) => i.productId !== null), [true, false, false]);
      const tofu = s.getTrip(t.id)!.items[0].productId!;
      const later = receipt('2026-12-06', [{ name: 'Tofu', category: 'meat', product: { slug: 'firm tofu', yue: '硬豆腐', zh: '老豆腐', vi: 'Đậu phụ', keepsDays: 5 } }]);
      assert.equal(later.items[0].productId, tofu, 'found by the old receipt’s word');
      assert.deepEqual([p.getProduct(tofu)!.name, p.getProduct(tofu)!.slug, p.getProduct(tofu)!.keepsDays], ['Firm tofu', 'firm tofu', 5], 'and named as the new receipt says');
    });
  });

  describe('price memory', () => {
    const day = (n: number) => { const d = new Date(Date.now() - n * 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const milk = { slug: 'milk', yue: '牛奶', zh: '牛奶', vi: 'sữa', keepsDays: 10 };
    const bokchoy = { slug: 'bok choy', yue: '白菜', zh: '白菜', vi: 'cải thìa', keepsDays: 4 };
    const buy = (n: number, store: string, items: Record<string, unknown>[]) =>
      s.saveTrip({ day: day(n), store, totalCents: 1000, source: 'receipt', items: items.map((i) => ({ quantity: null, category: 'dairy', ...i })) as never }, 'user:1');
    const pt = (dayStr: string, priceCents: number, store: string | null = 'Kroger', quantity: number | null = null, unit: 'lb' | 'each' | null = null) =>
      ({ day: dayStr, store, priceCents, quantity, unit });

    it('works out the last price, the usual range and each shop’s, by the pound when weighed', () => {
      const today = '2026-12-08';
      const sum = pr.summarize([pt('2026-10-01', 349), pt('2026-10-20', 379), pt('2026-11-10', 299, 'Buford Highway'), pt('2026-11-29', 329), pt('2026-12-05', 319, 'Buford Highway')], today)!;
      assert.equal(sum.basis, 'item');
      assert.deepEqual([sum.last.value, sum.last.store], [319, 'Buford Highway']);
      assert.deepEqual(sum.usual, { low: 319, high: 349, median: 329 });
      assert.deepEqual(sum.stores.map((x) => [x.store, x.median, x.times]), [['Buford Highway', 309, 2], ['Kroger', 349, 3]]);
      const weighed = pr.summarize([pt('2026-12-01', 209, 'H Mart', 1.62, 'lb'), pt('2026-12-04', 300, 'H Mart', 2, 'lb')], today)!;
      assert.equal(weighed.basis, 'lb');
      assert.equal(weighed.last.value, 150, '$1.50 a pound');
      assert.equal(pr.valueOf(pt('2026-12-01', 238, null, 2, 'each'), 'item'), 119, 'each, for a count');
      assert.equal(pr.summarize([pt('2025-01-01', 349)], today), null, 'more than a year ago');
      assert.equal(pr.summarize([pt('2026-12-01', 349), pt('2026-12-02', 359)], today)!.usual, null, 'three prices or more');
    });

    it('flags a price far from usual', () => {
      const sum = pr.summarize([pt('2026-11-01', 300), pt('2026-11-10', 320), pt('2026-11-20', 310), pt('2026-12-01', 330)], '2026-12-08')!;
      assert.deepEqual(pr.priceFlag(pt('2026-12-08', 450), sum), { dir: 'up', pct: 43 });
      assert.deepEqual(pr.priceFlag(pt('2026-12-08', 199), sum), { dir: 'down', pct: 37 });
      assert.equal(pr.priceFlag(pt('2026-12-08', 345), sum), null);
      assert.equal(pr.priceFlag(pt('2026-12-08', 999), null), null);
    });

    it('reads price questions in each language; an open one only about something bought before', () => {
      buy(3, 'Kroger', [{ name: 'Milk', priceCents: 349, product: milk }]);
      const read = (t: string) => { const a = pr.readPriceAsk(t); return a && [a.item, a.mode, a.lang]; };
      assert.deepEqual(read('How much was milk last time?'), ['milk', 'last', 'en']);
      assert.deepEqual(read('what did we pay for the eggs'), ['eggs', 'last', 'en'], 'asked plainly: even if never bought');
      assert.deepEqual(read('how much is milk usually'), ['milk', 'usual', 'en']);
      assert.deepEqual(read('where are eggs cheapest?'), ['eggs', 'cheapest', 'en']);
      assert.deepEqual(read('how much is milk'), ['milk', 'last', 'en']);
      // When, and talk around it, isn't the thing (2026-12-09).
      for (const t of ['How much was milk from the last time?', 'How much was milk on the last shopping list or something',
        'How much did I pay for milk in the last trip', 'How much did I pay for milk previously', 'what did we pay for milk on our last shopping trip',
        'how much was the milk at the store', 'how much was milk on sale', 'How much I pay for milk previously?', 'what we paid for milk last time']) assert.deepEqual(read(t), ['milk', 'last', 'en'], t);
      assert.deepEqual(read('上次買牛奶係幾錢'), ['牛奶', 'last', 'yue']);
      // A thing the rules can't name goes to Claude when it's there (it reads any wording); without it, said as is.
      assert.equal(s.runShoppingCommand('what did we pay for the stuff in the blue bag', 'user:1', undefined, true), null);
      assert.match(s.runShoppingCommand('what did we pay for the stuff in the blue bag', 'user:1')!.response, /^I don’t have a price for/);
      assert.match(s.runShoppingCommand('how much was milk last time', 'user:1', undefined, true)!.response, /^Milk was /, 'a known thing: the rules answer');
      assert.deepEqual(read('上次牛奶幾錢？'), ['牛奶', 'last', 'yue']);
      assert.deepEqual(read('牛 奶 上 次 幾 多 錢'), ['牛奶', 'last', 'yue']);
      assert.deepEqual(read('牛奶通常幾錢'), ['牛奶', 'usual', 'yue']);
      assert.deepEqual(read('邊度買雞蛋最平？'), ['雞蛋', 'cheapest', 'yue']);
      assert.deepEqual(read('牛奶幾錢呀'), ['牛奶', 'last', 'yue']);
      assert.deepEqual(read('鸡蛋一般多少钱？')?.slice(0, 2), ['鸡蛋', 'usual']);
      assert.deepEqual(read('sữa lần trước bao nhiêu?'), ['sữa', 'last', 'vi']);
      assert.deepEqual(read('mua trứng ở đâu rẻ nhất?'), ['trứng', 'cheapest', 'vi']);
      assert.deepEqual(read('sữa giá bao nhiêu'), ['sữa', 'last', 'vi']);
      for (const not of ['how much is 5 times 7', 'how much is the electricity bill', 'how much longer is the timer', 'how much power does the dryer use',
        '電費幾錢', '今日幾多度', 'cái này bao nhiêu tiền', 'turn on the kitchen light', 'add milk to the shopping list']) {
        assert.equal(pr.readPriceAsk(not), null, not);
      }
    });

    it('answers in the language asked, with the shop, the day and the usual', () => {
      buy(40, 'Kroger', [{ name: 'Milk, 2%', priceCents: 379, product: milk }]);
      buy(20, 'Kroger', [{ name: 'Milk', priceCents: 349, product: milk }]);
      buy(9, 'Buford Highway', [{ name: 'Whole milk', priceCents: 299, product: milk }, { name: 'Bok choy', priceCents: 209, quantity: 1.62, unit: 'lb', category: 'produce', product: bokchoy }]);
      buy(2, 'Kroger', [{ name: 'Milk', priceCents: 329, product: milk }]);
      const ask = (t: string, heard?: 'yue' | 'zh') => s.runShoppingCommand(t, 'user:1', heard)!.response;
      assert.match(ask('how much was milk last time?'), /^Milk was \$3\.29 at Kroger, on \w+day\. It’s usually \$3\.\d\d to \$3\.\d\d\.$/);
      assert.match(ask('上次牛奶幾錢？'), /^牛奶上次星期.喺Kroger買，3\.29蚊。平時3\.\d+蚊至3\.\d+蚊。$/);
      assert.match(ask('牛奶上次多少钱', 'zh'), /^牛奶上次星期.在Kroger买的，3\.29美元。/);
      assert.match(ask('sữa lần trước bao nhiêu'), /^Sữa lần trước mua ở Kroger vào (?:thứ \S+|Chủ nhật), giá 3\.29 đô\./);
      assert.equal(ask('where is milk cheapest'), 'Milk has been cheapest at Buford Highway, usually $2.99. At Kroger, usually $3.49.');
      assert.match(ask('how much was bok choy'), /^Bok choy was \$1\.29 a pound at Buford Highway, on \w+ \d+\.$/);
      assert.equal(ask('上次蝦幾錢'), '我仲未有蝦嘅價錢。讀咗有佢嘅收據之後就會有。');
      assert.match((s.runShoppingTool({ action: 'price', items: ['milk'], mode: 'cheapest' }, 'user:1', 'en') as { response: string }).response, /^Milk has been cheapest/);
    });

    it('answers each thing in a question about several, not only the first (2026-12-14)', () => {
      buy(2, 'H Mart', [{ name: 'Milk', priceCents: 329, product: milk }, { name: 'Bok choy', priceCents: 209, category: 'produce', product: bokchoy }]);
      const read = pr.readPriceAsk('how much did I pay for milk, bok choy and shrimp?')!;
      assert.deepEqual([read.items, read.known], [['milk', 'bok choy', 'shrimp'], false]);
      assert.deepEqual(pr.readPriceAsk('上次牛奶同白菜幾錢')?.items, ['牛奶', '白菜']);
      const ask = (t: string, ai = false) => s.runShoppingCommand(t, 'user:1', undefined, ai)?.response ?? null;
      assert.match(ask('how much did I pay for milk, bok choy')!, /^Milk was \$3\.29 at H Mart, \S.*\. Bok choy was \$2\.09 at H Mart, /);
      assert.match(ask('how much did I pay for milk, bok choy, shrimp')!, /Bok choy was .* I don’t have a price for shrimp yet\./);
      // In Chat, a table of those with a price, the rest as a note under it; the sentences are what's said.
      const shown = s.runShoppingCommand('how much did I pay for milk, bok choy, shrimp', 'user:1')!.actions;
      assert.equal(shown.length, 1);
      const t = shown[0].result as { columns: string[]; rows: string[][]; note?: string };
      assert.equal(shown[0].tool, 'show_table');
      assert.deepEqual(t.columns, ['Item', 'Price', 'Where', 'When']);
      assert.deepEqual(t.rows.map((r) => r.slice(0, 3)), [['Milk', '$3.29', 'H Mart'], ['Bok choy', '$2.09', 'H Mart']]);
      assert.doesNotMatch(t.rows[0][3], /^on /, 'a day, without "on"');
      assert.equal(t.note, 'I don’t have a price for shrimp yet. It’ll be there after a receipt that has it.');
      assert.equal((s.runShoppingCommand('上次牛奶同白菜幾錢', 'user:1')!.actions[0].result as { columns: string[] }).columns.join('|'), '貨品|價錢|喺邊度買|幾時');
      assert.deepEqual(s.runShoppingCommand('how much was milk', 'user:1')!.actions, [], 'one thing: a sentence');
      assert.deepEqual(s.runShoppingCommand('where are milk and bok choy cheapest', 'user:1')!.actions, [], 'cheapest: sentences');
      // Those without a price, said once together.
      assert.match(ask('how much did I pay for milk, shrimp and squid')!, /^Milk was .* I don’t have a price for shrimp and squid yet\. They’ll be there after a receipt that has them\.$/);
      // One not known, perhaps misspelt ("beed shank"): Claude reads it, when it's there, and can ask about them all.
      assert.equal(ask('how much did I pay for milk, bok choy, shrimp', true), null);
      const tool = s.runShoppingTool({ action: 'price', items: ['milk', 'bok choy'] }, 'user:1', 'en') as { response: string };
      assert.match(tool.response, /^Milk was .* Bok choy was /);
      // Open questions about things never bought stay unread, as before.
      assert.equal(pr.readPriceAsk('how much is the water and electricity'), null);
    });

    it('roughly costs the list, and flags a receipt line far from usual', () => {
      for (const [n, c] of [[30, 300], [20, 320], [10, 310], [5, 330]] as const) buy(n, 'Kroger', [{ name: 'Milk', priceCents: c, product: milk }]);
      s.addItems(['牛奶', 'Dragon fruit'], 'user:1');
      assert.deepEqual(pr.listEstimate(), { cents: 330, priced: 1, unpriced: 1 });
      const lines = pr.flagLines([
        { name: 'Milk', priceCents: 450, quantity: null, unit: null, product: milk },
        { name: 'Milk', priceCents: 320, quantity: null, unit: null, product: milk },
        { name: 'Savings', priceCents: -100, quantity: null, unit: null, product: null },
      ]);
      assert.deepEqual(lines.map((l) => l.priceFlag), [{ dir: 'up', pct: 43 }, null, null]);
    });
  });

  describe('running low', () => {
    const day = (n: number) => { const d = new Date(Date.now() - n * 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const rice = { slug: 'jasmine rice', yue: '香米', zh: '香米', vi: 'gạo thơm', keepsDays: null };
    const eggs = { slug: 'eggs', yue: '雞蛋', zh: '鸡蛋', vi: 'trứng', keepsDays: 28 };
    const buy = (n: number, items: Record<string, unknown>[]) =>
      s.saveTrip({ day: day(n), store: 'H Mart', totalCents: 1000, source: 'receipt', items: items.map((i) => ({ priceCents: 500, quantity: null, category: 'pantry', ...i })) as never }, 'user:1');

    it('works out a steady rhythm, and when it’s due', () => {
      const r = rs.rhythmOf(['2026-11-01', '2026-11-22', '2026-10-11', '2026-11-22'], '2026-12-13')!;
      assert.deepEqual([r.every, r.since, r.steady, r.lastDay], [21, 21, true, '2026-11-22']);
      assert.equal(r.ratio, 1);
      assert.equal(rs.rhythmOf(['2026-11-01', '2026-11-22'], '2026-12-13'), null, 'three buys or more');
      assert.equal(rs.rhythmOf(['2026-09-01', '2026-09-04', '2026-11-03', '2026-11-08'], '2026-12-13')!.steady, false, 'every 3, then 60, then 5 days');
    });

    it('suggests what’s due, not what’s on the list, snoozed or turned off, and drops what stopped', () => {
      for (const n of [63, 42, 21]) buy(n, [{ name: 'Jasmine rice, 25 lb', product: rice }]);
      for (const n of [16, 9, 2]) buy(n, [{ name: 'Eggs, 12', category: 'dairy', product: eggs }]);
      // Far enough past three times its rhythm that the clock change (an hour) can't bring it back.
      for (const n of [130, 110, 90]) buy(n, [{ name: 'Fish sauce', product: { slug: 'fish sauce', yue: '魚露', zh: '鱼露', vi: 'nước mắm', keepsDays: null } }]);
      assert.deepEqual(rs.dueProducts().map((d) => [d.name, d.every, d.since]), [['Jasmine rice', 21, 21]], 'eggs aren’t due; fish sauce was 3 times its rhythm ago');
      s.addItems(['香米'], 'user:1');
      assert.deepEqual(rs.dueProducts(), [], 'on the list, by its Cantonese name');
      db.exec('DELETE FROM shopping_items');
      const id = rs.dueProducts()[0].productId;
      rs.snooze(id);
      assert.deepEqual(rs.dueProducts(), []);
      rs.setRemind(id, 'yes');
      assert.equal(rs.dueProducts().length, 1, 'suggesting again clears Not yet');
      rs.setRemind(id, 'never');
      assert.deepEqual(rs.dueProducts(), []);
      assert.throws(() => rs.setRemind(id, 'sometimes' as never), s.ShoppingError);
    });

    it('shows on the Dashboard only once its usual gap has passed', () => {
      for (const n of [63, 42, 21]) buy(n, [{ name: 'Jasmine rice', product: rice }]);
      for (const n of [61, 40, 19]) buy(n, [{ name: 'Soy sauce', product: { slug: 'soy sauce', yue: '豉油', zh: '酱油', vi: 'nước tương', keepsDays: null } }]);
      assert.deepEqual(rs.dueProducts().map((d) => d.name), ['Jasmine rice', 'Soy sauce'], 'the Shopping page: due and nearly due');
      assert.deepEqual(rs.runningOut().map((d) => d.name), ['Jasmine rice'], 'the Dashboard: soy sauce is 19 days into 21');
    });

    it('says it after the list, in the language asked, and adds the usual', () => {
      for (const n of [63, 42, 21]) buy(n, [{ name: 'Jasmine rice', product: rice }]);
      s.addItems(['Milk'], 'user:1');
      const ask = (t: string) => s.runShoppingCommand(t, 'user:1')!.response;
      assert.equal(ask('what’s on the shopping list?'), 'On the shopping list: Milk. Running low, maybe: Jasmine rice.');
      assert.equal(ask('購物清單有咩？'), '購物清單有：Milk。可能就快用晒：香米。');
      assert.deepEqual(s.readShopping('add the usual'), { op: 'usual', lang: 'en' });
      assert.deepEqual(s.readShopping('加返平時嗰啲落購物清單'), { op: 'usual', lang: 'yue' });
      assert.deepEqual(s.readShopping('加返就快用晒嘅嘢'), { op: 'usual', lang: 'yue' });
      assert.deepEqual(s.readShopping('把常买的加到购物清单')?.op, 'usual');
      assert.deepEqual(s.readShopping('thêm những thứ hay mua vào danh sách mua sắm'), { op: 'usual', lang: 'vi' });
      assert.deepEqual(s.readShopping('加牛奶落購物清單'), { op: 'add', items: ['牛奶'], lang: 'yue' }, 'an item is still an item');
      assert.equal(ask('加返平時嗰啲'), '已經將香米加咗落購物清單。');
      assert.deepEqual(names(), ['Milk', '香米']);
      assert.equal(ask('add the usual'), 'Nothing looks like it’s running low yet.');
      db.exec('DELETE FROM shopping_items');
      assert.equal(ask('what’s on the shopping list'), 'The shopping list is empty. Running low, maybe: Jasmine rice.');
    });
  });

  describe('use soon', () => {
    const day = (n: number) => { const d = new Date(Date.now() - n * 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const fresh = (slug: string, keepsDays: number | null, yue: string) => ({ slug, yue, zh: yue, vi: null, keepsDays });
    const buy = (n: number, items: Record<string, unknown>[]) =>
      s.saveTrip({ day: day(n), store: 'H Mart', totalCents: 1000, source: 'receipt', items: items.map((i) => ({ priceCents: 300, quantity: null, category: 'produce', ...i })) as never }, 'user:1');

    it('lists fresh food due soon, soonest first, and what was used or thrown out goes', () => {
      buy(4, [{ name: 'Tofu', category: 'meat', product: fresh('tofu', 5, '豆腐') }, { name: 'Jasmine rice', product: fresh('jasmine rice', null, '香米') }]);
      buy(0, [{ name: 'Fish fillet', category: 'meat', product: fresh('fish fillet', 2, '魚柳') }, { name: 'Milk', category: 'dairy', product: fresh('milk', 10, '牛奶') }]);
      buy(8, [{ name: 'Bok choy', product: fresh('bok choy', 4, '白菜') }, { name: 'Savings', priceCents: -100, product: null }]);
      buy(6, [{ name: 'Spinach', product: fresh('spinach', 4, '菠菜') }]);
      assert.deepEqual(us.useSoon().map((f) => [f.name, f.daysLeft]), [['Spinach', -2], ['Tofu', 1], ['Fish fillet', 2]],
        'not rice (it keeps), milk (8 days left) or bok choy (4 days past)');
      const tofu = us.useSoon().find((f) => f.name === 'Tofu')!;
      us.markFresh(tofu.id, 'used');
      assert.equal(us.useSoon().some((f) => f.name === 'Tofu'), false);
      us.markFresh(tofu.id, null);
      assert.equal(us.useSoon().some((f) => f.name === 'Tofu'), true, 'Undo');
      const spinach = us.useSoon()[0];
      us.markFresh(spinach.id, 'wasted');
      assert.deepEqual(us.thrownOut(day(0).slice(0, 7)), { cents: 300, items: 1 });
      assert.throws(() => us.markFresh(spinach.id, 'eaten' as never), s.ShoppingError);
      assert.throws(() => us.markFresh(999_999, 'used'), s.ShoppingError);
    });

    it('answers what to use up, in the language asked', () => {
      buy(4, [{ name: 'Tofu', category: 'meat', product: fresh('tofu', 5, '豆腐') }]);
      buy(2, [{ name: 'Fish fillet', category: 'meat', product: fresh('fish fillet', 2, '魚柳') }]);
      const ask = (t: string) => s.runShoppingCommand(t, 'user:1')?.response;
      assert.equal(ask('What should we use up?'), 'Use soon: Fish fillet today and Tofu by tomorrow.');
      assert.equal(ask('雪櫃有咩要快啲食？'), '要快啲食：魚柳今日、豆腐聽日之前。');
      assert.match(ask('冰箱里有什么要先吃') ?? '', /^要尽快吃：/);
      assert.match(ask('có gì cần ăn trước?') ?? '', /^Nên dùng sớm: /);
      assert.equal(us.readUseSoonAsk('what should we eat for dinner'), null);
      assert.equal(us.readUseSoonAsk('有咩食'), null);
      db.exec('UPDATE shopping_trip_items SET used_at = date(\'now\')');
      assert.equal(ask('what needs using up?'), 'Nothing needs using up soon.');
    });

    it('meat and fish can be frozen in time, which isn’t thrown out', () => {
      buy(4, [{ name: 'Chicken thighs', category: 'meat', product: fresh('chicken thigh', 3, '雞髀') }, { name: 'Spinach', product: fresh('spinach', 4, '菠菜') }]);
      const [chicken, spinach] = us.useSoon();
      assert.deepEqual([chicken.name, chicken.freezable, spinach.freezable], ['Chicken thigh', true, false]);
      us.markFresh(chicken.id, 'frozen');
      assert.deepEqual(us.useSoon().map((f) => f.name), ['Spinach']);
      assert.deepEqual(us.thrownOut(day(0).slice(0, 7)), { cents: 0, items: 0 });
    });

    it('keeps what’s in the freezer, from the day it was bought, past its best or not, and it comes out fresh for 2 days', () => {
      buy(5, [{ name: 'Pork belly', category: 'meat', product: fresh('pork belly', 3, '豬腩') }, { name: 'Pork belly', category: 'meat', product: fresh('pork belly', 3, '豬腩') },
        { name: 'Beef shank', category: 'meat', product: fresh('beef shank', 3, '牛𦟌') }, { name: 'Spinach', product: fresh('spinach', 4, '菠菜') }]);
      assert.deepEqual(us.useSoon().map((f) => [f.name, f.daysLeft]), [['Beef shank', -2], ['Pork belly', -2], ['Pork belly', -2], ['Spinach', -1]], 'past its best');
      const pork = us.useSoon().filter((f) => f.name === 'Pork belly');
      assert.equal(pork.length, 2);
      assert.equal(us.freezeAll([...pork.map((f) => f.id), us.useSoon().find((f) => f.name === 'Beef shank')!.id]), 3);
      assert.deepEqual(us.useSoon().map((f) => f.name), ['Spinach'], 'the freezer isn’t used soon');
      const inside = us.freezer();
      assert.deepEqual(inside.map((f) => [f.name, f.count, f.since, f.days, f.long]), [['Beef shank', 1, day(5), 5, false], ['Pork belly', 2, day(5), 5, false]],
        'one line a product, from the day bought');
      us.markFresh(inside[1].ids[0], 'thawed');
      assert.deepEqual(us.freezer().map((f) => [f.name, f.count]), [['Beef shank', 1], ['Pork belly', 1]]);
      const out = us.useSoon().find((f) => f.name === 'Pork belly')!;
      assert.deepEqual([out.daysLeft, out.thawed], [2, day(0)], 'fresh again for 2 days');
      us.markFresh(out.id, 'frozen');
      assert.equal(us.useSoon().some((f) => f.name === 'Pork belly'), false, 'Undo puts it back');
      assert.deepEqual(us.freezer().find((f) => f.name === 'Pork belly')?.count, 2);
      us.markFresh(inside[0].ids[0], 'used');
      assert.deepEqual(us.freezer().map((f) => f.name), ['Pork belly'], 'used from the freezer');
      assert.throws(() => us.markFresh(us.useSoon()[0].id, 'thawed'), s.ShoppingError, 'not in the freezer');
      us.markFresh(us.useSoon()[0].id, 'frozen', undefined, day(2));
      assert.equal(us.freezer().find((f) => f.name === 'Spinach')?.since, day(2), 'a day said');
      assert.throws(() => us.markFresh(inside[1].ids[1], 'frozen', undefined, day(-1)), s.ShoppingError, 'not after today');
      db.exec(`UPDATE shopping_trip_items SET frozen_at = '${day(95)}' WHERE name = 'Pork belly'`);
      assert.equal(us.freezer()[0].long, true, 'in there three months: use it next');
    });

    it('puts a receipt’s meat in the freezer as it’s saved', () => {
      buy(1, [{ name: 'Chicken', category: 'meat', frozen: true, product: fresh('chicken', 2, '雞') }, { name: 'Spinach', product: fresh('spinach', 4, '菠菜') }]);
      assert.deepEqual(us.freezer().map((f) => [f.name, f.since]), [['Chicken', day(1)]]);
      assert.deepEqual(us.useSoon().map((f) => f.name), [], 'spinach isn’t due yet');
      assert.deepEqual(dn.kitchen().filter((k) => k.frozen).map((k) => [k.product.name, k.daysLeft]), [['Chicken', null]], 'dinner ideas can use it');
      db.exec(`UPDATE shopping_trips SET day = '${day(200)}'`);
      assert.equal(dn.kitchen().some((k) => k.product.name === 'Chicken' && k.frozen), true, 'however long ago it was bought');
    });

    it('hears the freezer said in Chat or to a speaker, in four languages', () => {
      buy(3, [{ name: 'Pork belly', category: 'meat', product: fresh('pork belly', 3, '豬腩') }, { name: 'Chicken', category: 'meat', product: { ...fresh('chicken', 2, '雞'), zh: '鸡肉', vi: 'thịt gà' } },
        { name: 'Beef shank', category: 'meat', product: fresh('beef shank', 3, '牛𦟌') }]);
      const ask = (t: string, heard?: 'yue' | 'zh') => s.runShoppingCommand(t, 'user:1', heard)?.response;
      assert.equal(ask('What’s in the freezer?'), 'Nothing is marked as in the freezer.');
      assert.equal(ask('I put the pork belly and the chicken in the freezer'), 'Noted: pork belly and chicken are in the freezer.');
      assert.equal(ask('the beef shank is in the freezer'), 'Noted: beef shank is in the freezer.');
      assert.equal(ask('what’s in the freezer'), 'In the freezer: beef shank, chicken and pork belly.');
      assert.equal(ask('冰格有咩？'), '冰格有：牛𦟌、雞、豬腩。');
      assert.equal(ask('I took the chicken out of the freezer'), 'Chicken is out of the freezer: use it within 2 days.');
      assert.equal(ask('我攞咗豬腩出嚟解凍'), '豬腩已經攞出冰格，2日之內食咗佢。');
      assert.deepEqual(us.freezer().map((f) => f.name), ['Beef shank']);
      assert.equal(ask('豬腩放咗入冰格'), '記低咗：豬腩喺冰格。');
      assert.equal(ask('我把鸡肉放进冷冻室了', 'zh'), '记下了：鸡肉在冷冻室里。');
      assert.equal(ask('tôi lấy thịt gà ra rã đông'), 'Thịt gà đã lấy ra khỏi tủ đông: dùng trong 2 ngày.');
      assert.equal(ask('tôi để thịt gà vào tủ đông rồi'), 'Đã ghi: thịt gà đang ở trong tủ đông.');
      assert.equal(ask('trong tủ đông có gì?'), 'Trong tủ đông có: Beef shank, thịt gà và Pork belly.');
      assert.equal(ask('I put the salmon in the freezer'), 'I don’t see salmon bought in the last month.');
      assert.equal(ask('I took the salmon out of the freezer'), 'Salmon isn’t marked as in the freezer.');
      assert.equal(ask('I froze'), undefined);
      assert.equal(ask('I froze the screen'), undefined, '"froze" without the freezer only for something bought');
      assert.equal(ask('I took the trash out'), undefined);
      assert.equal(s.runShoppingTool({ action: 'freezer' }, 'user:1', 'en') && (s.runShoppingTool({ action: 'freezer' }, 'user:1', 'en') as { response: string }).response,
        'In the freezer: beef shank, chicken and pork belly.');
    });

    it('notes something added that was just bought, and adds it all the same', () => {
      buy(1, [{ name: 'Tofu', category: 'meat', product: fresh('tofu', 5, '豆腐') }]);
      buy(10, [{ name: 'Milk', category: 'dairy', product: fresh('milk', 10, '牛奶') }]);
      const ask = (t: string) => s.runShoppingCommand(t, 'user:1')!.response;
      assert.equal(ask('加豆腐同牛奶落購物清單'), '已經將豆腐、牛奶加咗落購物清單。豆腐尋日喺H Mart買咗喇。');
      assert.deepEqual(names(), ['豆腐', '牛奶'], 'added all the same');
      assert.deepEqual(rs.boughtRecently(['tofu', 'milk', 'dragon fruit']).map((r) => [r.name, r.since, r.store]), [['tofu', 1, 'H Mart']],
        'tofu keeps 5 days, so 1 day ago is recent; milk 10 days ago isn’t');
      db.exec('DELETE FROM shopping_items');
      assert.equal(ask('add tofu to the shopping list'), 'Added tofu to the shopping list. You bought tofu yesterday at H Mart.');
    });

    it('says it in the afternoon only when turned on, voice is on, and something is due today', () => {
      buy(2, [{ name: 'Fish fillet', category: 'meat', product: fresh('fish fillet', 2, '魚柳') }]);
      const said: [string, string][] = [];
      const say = (t: string, l: string) => said.push([t, l]);
      const noon = new Date(); noon.setHours(16, 5, 0, 0);
      assert.equal(us.checkUseSoonReminder(say, noon.getTime()), false, 'off by default');
      assert.deepEqual(us.getUseSoonReminder().on, false);
      us.setUseSoonReminder({ on: true, at: '16:00' });
      assert.equal(us.checkUseSoonReminder(say, noon.getTime()), false, 'voice is off');
      db.prepare("INSERT INTO settings (key, value) VALUES ('voice_settings', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
        .run(JSON.stringify({ enabled: true, languages: ['en', 'yue'] }));
      us.setUseSoonReminder({ on: true, at: '16:00', lastDay: null });
      db.prepare("UPDATE settings SET value = json_set(value, '$.lastDay', NULL) WHERE key = 'use_soon_reminder'").run();
      assert.equal(us.checkUseSoonReminder(say, noon.getTime()), true);
      assert.deepEqual(said, [['要快啲食：魚柳今日。', 'yue']], 'in the household’s language, not English');
      assert.equal(us.checkUseSoonReminder(say, noon.getTime() + 60_000), false, 'once a day');
      assert.throws(() => us.setUseSoonReminder({ at: '25:00' }), s.ShoppingError);
      assert.throws(() => us.setUseSoonReminder({ lang: 'fr' }), s.ShoppingError);
      db.exec("DELETE FROM settings WHERE key IN ('voice_settings', 'use_soon_reminder')");
    });
  });

  describe('tonight’s dinner', () => {
    const day = (n: number) => { const d = new Date(Date.now() - n * 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const p = (slug: string, keepsDays: number | null, yue: string, category = 'produce') => ({ category, product: { slug, yue, zh: yue, vi: null, keepsDays } });
    const buy = (n: number, items: Record<string, unknown>[]) =>
      s.saveTrip({ day: day(n), store: 'H Mart', totalCents: 1000, source: 'receipt', items: items.map((i) => ({ priceCents: 300, quantity: null, ...i })) as never }, 'user:1');

    it('a recipe book with every dish named in four languages', () => {
      assert.ok(dn.RECIPES.length >= 55);
      assert.equal(new Set(dn.RECIPES.map((r) => r.id)).size, dn.RECIPES.length);
      for (const r of dn.RECIPES) assert.ok(r.en && r.yue && r.zh && r.vi && r.needs.length && r.needs.every((g) => g.length && g.every(Boolean)), r.id);
    });

    it('knows a kind of a thing, and not something else that ends the same', () => {
      assert.ok(dn.isIngredient('firm tofu', 'tofu'));
      assert.ok(dn.isIngredient('yellow onion', 'onion'));
      assert.ok(dn.isIngredient('eggs', 'egg'));
      assert.equal(dn.isIngredient('green onion', 'onion'), false);
      assert.equal(dn.isIngredient('sweet potato', 'potato'), false);
      assert.equal(dn.isIngredient('eggplant', 'egg'), false);
      // Seen with real trips (2026-12-09): chili "used" mung beans, chow mein rice noodles.
      assert.equal(dn.isIngredient('mung bean', 'bean'), false);
      assert.equal(dn.isIngredient('rice noodle', 'noodle'), false);
      for (const r of dn.RECIPES) for (const g of r.needs) assert.ok(!g.includes('bean') && !g.includes('noodle'), `${r.id}: too general a word`);
    });

    it('suggests dishes that use what needs eating first, not what’s on the list or used up', () => {
      buy(3, [{ name: 'Tofu', ...p('tofu', 5, '豆腐', 'meat') }]);
      buy(1, [{ name: 'Ground pork', ...p('ground pork', 3, '免治豬肉', 'meat') }, { name: 'Roma tomatoes', ...p('roma tomato', 5, '番茄') },
        { name: 'Jasmine rice', ...p('jasmine rice', null, '香米', 'pantry') }]);
      const ideas = dn.dinnerIdeas();
      assert.equal(ideas[0].recipe.id, 'mapo-tofu', 'the tofu is due in 2 days');
      assert.deepEqual(ideas[0].uses.map((u) => u.product.slug), ['tofu', 'ground pork']);
      assert.ok(ideas.some((i) => i.recipe.id === 'tofu-tomato'));
      const tomatoEgg = dn.dinnerIdeas(undefined, 60).find((i) => i.recipe.id === 'tomato-egg')!;
      assert.deepEqual(tomatoEgg.missing, ['egg'], 'half of it is there: it says what it needs');
      s.addItems(['豆腐'], 'user:1');
      const mapo = dn.dinnerIdeas(undefined, 60).find((i) => i.recipe.id === 'mapo-tofu')!;
      assert.deepEqual(mapo.missing, ['tofu'], 'tofu on the list isn’t in the kitchen: it’s still to buy');
    });

    it('answers what’s for dinner in the language asked', () => {
      buy(3, [{ name: 'Tofu', ...p('tofu', 5, '豆腐', 'meat') }]);
      buy(1, [{ name: 'Ground pork', ...p('ground pork', 3, '免治豬肉', 'meat') }]);
      const ask = (t: string) => s.runShoppingCommand(t, 'user:1')?.response;
      assert.match(ask('今晚食咩好？') ?? '', /^今晚不如煮麻婆豆腐？用到豆腐、免治豬肉。/);
      assert.match(ask('What’s for dinner tonight?') ?? '', /^For dinner, how about Mapo tofu\? It uses the tofu and ground pork\./);
      assert.match(ask('今晚吃什么？') ?? '', /麻婆豆腐/);
      assert.match(ask('tối nay ăn gì?') ?? '', /^Tối nay nấu Đậu phụ Tứ Xuyên nhé\?/);
      for (const not of ['今晚幾點食飯', 'what time is dinner', 'add dinner rolls to the shopping list']) assert.equal(dn.readDinnerAsk(not), null, not);
      db.exec('DELETE FROM shopping_trip_items; DELETE FROM shopping_trips;');
      assert.equal(ask('what should we cook tonight'), 'I don’t have a dinner idea from what you’ve bought lately.');
    });
  });

  describe('dishes the family likes', () => {
    const day = (n: number) => { const d = new Date(Date.now() - n * 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const p = (slug: string, keepsDays: number | null, yue: string, category = 'produce') => ({ category, product: { slug, yue, zh: yue, vi: null, keepsDays } });
    const buy = (n: number, items: Record<string, unknown>[]) =>
      s.saveTrip({ day: day(n), store: 'H Mart', totalCents: 1000, source: 'receipt', items: items.map((i) => ({ priceCents: 300, quantity: null, ...i })) as never }, 'user:1');
    const kitchenWithTofu = () => {
      buy(3, [{ name: 'Tofu', ...p('tofu', 5, '豆腐', 'meat') }]);
      buy(1, [{ name: 'Ground pork', ...p('ground pork', 3, '免治豬肉', 'meat') }, { name: 'Roma tomatoes', ...p('roma tomato', 6, '番茄') },
        { name: 'Green beans', ...p('green bean', 6, '四季豆') }, { name: 'Bok choy', ...p('bok choy', 6, '白菜') }]);
    };

    it('“We made it” is kept once a dish a day, and can be undone', () => {
      const a = dn.markMade('tomato-egg', 1);
      buy(1, [{ name: 'Tomatoes', ...p('tomato', 6, '番茄') }]);
      assert.ok(!dn.dinnerIdeas(undefined, 60).some((i) => i.recipe.id === 'tomato-egg'), 'not suggested again today');
      assert.ok(dn.dinnerIdeas(undefined, 60, undefined, undefined, { keepToday: true }).some((i) => i.recipe.id === 'tomato-egg'), 'still on the card, to undo');
      assert.equal(dn.markMade('tomato-egg', 1), a, 'twice in a day is once');
      assert.equal(dn.madeLately().get('tomato-egg')?.times, 1);
      assert.deepEqual([...dn.madeToday()], [['tomato-egg', a]]);
      dn.unmarkMade(a);
      assert.equal(dn.madeLately().size, 0);
      assert.throws(() => dn.markMade('no-such-dish', 1), /isn’t known/);
      assert.throws(() => dn.unmarkMade(a), /isn’t known/);
    });

    it('puts favourites first, with just one thing for them at home, and rests what was just made', () => {
      kitchenWithTofu();
      assert.equal(dn.dinnerIdeas()[0].recipe.id, 'mapo-tofu', 'before any favourites');
      // A tomato dish made often comes first, though not all it needs is home: a favourite needs only one thing.
      const fav = dn.RECIPES.find((r) => r.id !== 'mapo-tofu' && r.needs.some((g) => g.some((w) => w === 'tomato')))!;
      dn.markMade(fav.id, 1, day(20));
      dn.markMade(fav.id, 1, day(40));
      const ideas = dn.dinnerIdeas();
      assert.equal(ideas[0].recipe.id, fav.id);
      assert.equal(ideas[0].favourite, true);
      assert.equal(ideas[0].made, 2);
      assert.ok(ideas.some((i) => i.recipe.id === 'mapo-tofu'), 'what needs eating soon keeps a place');
      // Made yesterday: not again for a few days.
      dn.markMade(fav.id, 1, day(1));
      assert.ok(!dn.dinnerIdeas(undefined, 60).some((i) => i.recipe.id === fav.id));
      // Older than half a year doesn't count.
      db.exec('DELETE FROM dinner_made');
      dn.markMade(fav.id, 1, day(200));
      dn.markMade(fav.id, 1, day(250));
      assert.equal(dn.madeLately().size, 0);
    });

    it('keeps a place for what needs eating, however many favourites there are', () => {
      kitchenWithTofu();
      const favs = dn.dinnerIdeas(undefined, 60).filter((i) => i.recipe.id !== 'mapo-tofu' && !i.uses.some((u) => u.product.slug === 'tofu' || u.product.slug === 'ground pork'));
      for (const f of favs.slice(0, 3)) { dn.markMade(f.recipe.id, 1, day(10)); dn.markMade(f.recipe.id, 1, day(30)); }
      const ideas = dn.dinnerIdeas();
      assert.equal(ideas.length, 3);
      assert.ok(ideas[0].favourite);
      assert.ok(ideas.some((i) => i.uses.some((u) => u.daysLeft !== null && u.daysLeft <= 2)), 'the tofu or pork dish is still offered');
    });

    it('knows what a dish needs that’s on the list already, and why HomeHub added it', () => {
      kitchenWithTofu();
      s.addItems(['Egg'], 'user:1', 'dinner:tomato-egg');
      const tomatoEgg = dn.dinnerIdeas(undefined, 60).find((i) => i.recipe.id === 'tomato-egg')!;
      assert.deepEqual(tomatoEgg.missing, ['egg']);
      assert.deepEqual(tomatoEgg.onList, ['egg'], 'on the list: not offered again');
      assert.equal(s.listItems()[0].addedFor, 'dinner:tomato-egg');
      s.addItems(['rice'], 'user:1', 'low');
      s.addItems(['milk'], 'user:1');
      assert.deepEqual(s.listItems().map((i) => i.addedFor), ['dinner:tomato-egg', 'low', null]);
      assert.throws(() => s.addItems(['x'], 'user:1', 'because'), /isn’t known/);
    });

    it('says when it’s a family favourite', () => {
      kitchenWithTofu();
      dn.markMade('mapo-tofu', 1, day(10));
      dn.markMade('mapo-tofu', 1, day(30));
      const ask = (t: string) => s.runShoppingCommand(t, 'user:1')?.response;
      assert.match(ask('What’s for dinner?') ?? '', /^For dinner, how about Mapo tofu, a family favourite\? It uses the tofu and ground pork\./);
      assert.match(ask('今晚食咩好？') ?? '', /^今晚不如煮麻婆豆腐？屋企人鍾意食。用到豆腐、免治豬肉。/);
    });
  });

  describe('for the voice speaker’s Claude', () => {
    it('knows words about shopping, and only what was said', () => {
      for (const t of ['冇晒豉油', 'we ran out of eggs', 'hết nước mắm rồi', '雪櫃有咩', 'what was the tofu going for', '今晚煮咩餸']) assert.ok(s.SHOPPING_WORDS.test(t), t);
      for (const t of ['turn on the porch light', '開廚房燈', 'mở đèn bếp']) assert.equal(s.SHOPPING_WORDS.test(t), false, t);
      assert.equal(s.itemsNotSaid(['豉油'], '冇晒豉油'), null);
      assert.equal(s.itemsNotSaid(['eggs'], 'we ran out of eggs'), null);
      assert.equal(s.itemsNotSaid(['egg'], 'we ran out of eggs'), null);
      assert.equal(s.itemsNotSaid(['nước mắm'], 'hết nước mắm rồi'), null);
      assert.match(s.itemsNotSaid(['milk'], '冇晒豉油') ?? '', /Not said: milk/);
    });

    it('the tool answers use soon and dinner too', () => {
      assert.equal((s.runShoppingTool({ action: 'use_soon' }, 'user:1', 'en') as { response: string }).response, 'Nothing needs using up soon.');
      assert.equal((s.runShoppingTool({ action: 'dinner' }, 'user:1', 'yue') as { response: string }).response, '我暫時諗唔到用屋企有嘅嘢煮咩。');
    });
  });

  describe('receipts', () => {
    const photo = { data: Buffer.from('not really a jpeg').toString('base64'), type: 'image/jpeg' };

    it('checks the photos', () => {
      assert.deepEqual(r.checkPhotos([{ ...photo, data: `data:image/jpeg;base64,${photo.data}` }]), [photo]);
      assert.throws(() => r.checkPhotos([]), r.ReceiptError);
      assert.throws(() => r.checkPhotos([{ data: photo.data, type: 'image/gif' }]), r.ReceiptError);
      assert.throws(() => r.checkPhotos([{ data: 'not base64!', type: 'image/jpeg' }]), r.ReceiptError);
      assert.throws(() => r.checkPhotos(Array(5).fill(photo)), /at most 4/);
      assert.throws(() => r.checkPhotos([{ data: 'A'.repeat(2_000_000), type: 'image/jpeg' }]), /too big/);
    });

    it('keeps only what makes sense of what Claude read', () => {
      const now = new Date(2026, 11, 8, 12);
      const d = r.draftFrom({
        is_receipt: true, store: ' Kroger ', date: '2026-12-07', total: 21.5, tax: 1.5,
        items: [
          { name: 'Milk, 2%, gallon', price: 3.99, quantity: 1, category: 'dairy', list_item_id: 1 },
          { name: 'Eggs', price: '4.49', quantity: null, category: 'dairy', list_item_id: 1 },
          { name: 'Chicken thighs', price: 12, quantity: null, category: 'poultry', list_item_id: 99 },
          { name: 'Savings', price: -1, quantity: null, category: 'other', list_item_id: null },
          { name: '', price: 2, quantity: null, category: 'other', list_item_id: null },
          { name: 'Unreadable', price: null, quantity: null, category: 'other', list_item_id: null },
        ],
      }, [1, 2], now);
      assert.equal(d.store, 'Kroger');
      assert.equal(d.day, '2026-12-07');
      assert.equal(d.totalCents, 2150);
      assert.equal(d.taxCents, 150);
      assert.deepEqual(d.items.map((i) => [i.name, i.priceCents, i.category, i.listItemId]), [
        ['Milk, 2%, gallon', 399, 'dairy', 1], ['Eggs', 449, 'dairy', null], ['Chicken thighs', 1200, 'other', null], ['Savings', -100, 'other', null],
      ]);
      assert.deepEqual(d.bought, [1]);
      const one = (item: Record<string, unknown>) => r.draftFrom({ is_receipt: true, items: [{ name: 'Tofu', price: 2.49, category: 'meat', ...item }] }, [], now).items[0];
      assert.deepEqual(one({ product: { slug: ' Tofu ', yue: '豆腐', zh: '豆腐', vi: 'Đậu phụ', keeps_days: 5 }, unit: 'each' }),
        { name: 'Tofu', priceCents: 249, quantity: null, category: 'meat', listItemId: null, product: { slug: 'tofu', yue: '豆腐', zh: '豆腐', vi: 'Đậu phụ', keepsDays: 5 }, unit: 'each' });
      assert.deepEqual(one({ product: { slug: 'tofu', yue: '', zh: null, vi: 7, keeps_days: 4000 }, unit: 'stone' }).product, { slug: 'tofu', yue: null, zh: null, vi: null, keepsDays: null }, 'only sensible names and days');
      assert.equal(one({ unit: 'stone' }).unit, null);
      assert.equal(one({ product: { slug: '  ', yue: '豆腐' } }).product, null, 'a product needs its slug');
      assert.equal(one({ product: null }).product, null);
      assert.equal(r.draftFrom({ is_receipt: true, date: '2031-01-01', items: [{ name: 'x', price: 1 }] }, [], now).day, null, 'not a day still to come');
      assert.equal(r.draftFrom({ is_receipt: true, date: '2019-01-01', items: [{ name: 'x', price: 1 }] }, [], now).day, null, 'a misread year');
      assert.throws(() => r.draftFrom({ is_receipt: false, items: [] }, [], now), (e: unknown) => (e as { reason: string }).reason === 'not_receipt');
      assert.throws(() => r.draftFrom({ is_receipt: true, items: [] }, [], now), (e: unknown) => (e as { reason: string }).reason === 'not_receipt');
      // A restaurant's bill: the total, tax and tip, and no dishes, even if Claude lists some (2026-12-14).
      const meal = r.draftFrom({ is_receipt: true, kind: 'dining', store: 'Pho 24', total: 56, tax: 4, tip: 8, items: [{ name: 'Beef pho', price: 15, list_item_id: 1 }] }, [1], now);
      assert.deepEqual([meal.kind, meal.store, meal.totalCents, meal.taxCents, meal.tipCents, meal.items.length, meal.bought.length], ['dining', 'Pho 24', 5600, 400, 800, 0, 0]);
      assert.throws(() => r.draftFrom({ is_receipt: true, kind: 'dining', total: null, items: [] }, [], now), (e: unknown) => (e as { reason: string }).reason === 'not_receipt', 'a bill with no total');
      assert.equal(r.draftFrom({ is_receipt: true, kind: 'groceries', tip: 3, items: [{ name: 'x', price: 1 }] }, [], now).tipCents, null, 'no tip on groceries');
      assert.equal(r.draftFrom({ is_receipt: true, items: [{ name: 'x', price: 1 }] }, [], now).kind, 'groceries', 'groceries unless said');
    });

    it('sends the photos and the list to Claude, and nothing without Claude', async () => {
      s.addItems(['Eggs'], 'user:1');
      const [eggs] = s.listItems();
      let sent: any;
      const client = { messages: { async create(body: unknown) {
        sent = body;
        return { stop_reason: 'end_turn', usage: { input_tokens: 1800, output_tokens: 200 }, content: [{ type: 'text', text: JSON.stringify({
          is_receipt: true, store: 'Kroger', date: null, total: 4.49, tax: null,
          items: [{ name: 'Eggs, large, 12', price: 4.49, quantity: 12, category: 'dairy', list_item_id: eggs.id }],
        }) }] };
      } } };
      const draft = await r.readReceipt([photo], 'user:1', { client });
      assert.deepEqual(draft.bought, [eggs.id]);
      assert.equal(sent.messages[0].content[0].type, 'image');
      assert.equal(sent.messages[0].content[0].source.data, photo.data);
      assert.match(sent.messages[0].content[1].text, /"name":"Eggs"/);
      assert.equal(sent.output_config.format.type, 'json_schema');
      assert.deepEqual(sent.output_config.format.schema.properties.items.items.required, ['name', 'price', 'quantity', 'category', 'list_item_id', 'product', 'unit']);
      await assert.rejects(r.readReceipt([photo], 'user:1'), (e: unknown) => (e as { reason: string }).reason === 'no_claude');
    });

    it('a few dozen an hour each, at most', async () => {
      const client = { messages: { async create() { return { stop_reason: 'end_turn', content: [{ type: 'text', text: '{"is_receipt":false,"items":[]}' }] }; } } };
      for (let n = 0; n < r.RECEIPT_LIMITS.perHour; n++) await assert.rejects(r.readReceipt([photo], 'user:9', { client }), (e: unknown) => (e as { reason: string }).reason === 'not_receipt');
      await assert.rejects(r.readReceipt([photo], 'user:9', { client }), (e: unknown) => (e as { reason: string }).reason === 'too_many');
    });
  });
});
