import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ago, boughtText, dayName, daysAgoText, everyText, leftText, money, monthName, parseMoney, photoSize, receiptCheck, shiftMonth, typedItems, runningLowText, useSoonText, dinnerText, groupFresh, freezerAgeText, freezerText, roughMoney, paceText, aisleGroups, aisleDone, toGoText, lastPriceText, lastPriceNote, cartUnit, cartLine, cartSubtotal, stepQuantity, quantityText, cartItems, cartCheck, lastIn, unitPriceText, typedPlan, budgetText, tillCheck, priceVerdict, bookNote, shareLink, shareText, sharedNames, tripsCsv, parseDeal, dealText, moveAisle, AISLE_ORDER, parseTaxRate, cartTax, waitingTrips, itemsForDone, heldKey } from './shopping-logic.ts';
import { splitRun } from './aisle-words.ts';

describe('spending pace', () => {
  it('rounds to $10 from $100, and says how the month compares', () => {
    assert.equal(roughMoney(45_349), '$450');
    assert.equal(roughMoney(123_456), '$1,230');
    assert.equal(roughMoney(8_740), '$87');
    assert.equal(paceText({ paceCents: 45_000, usualCents: 41_000, compared: 'more' }), 'On pace for about $450 this month, a little more than usual ($410).');
    assert.equal(paceText({ paceCents: 41_333, usualCents: 40_000, compared: 'same' }), 'On pace for about $410 this month, about usual ($400).');
  });
});

describe('shopping page logic', () => {
  it('money, both ways', () => {
    assert.equal(money(123450), '$1,234.50');
    assert.equal(money(-100), '−$1.00');
    assert.equal(parseMoney('12.5'), 1250);
    assert.equal(parseMoney('$12.50'), 1250);
    assert.equal(parseMoney(' 1,234 '), 123400);
    assert.equal(parseMoney('.99'), 99);
    assert.equal(parseMoney('-1.00'), null, 'no negative total');
    assert.equal(parseMoney('-1.00', true), -100);
    assert.equal(parseMoney('−$2', true), -200);
    for (const bad of ['', 'abc', '12.345', '1.2.3', '$', null, undefined]) assert.equal(parseMoney(bad as string), null, String(bad));
  });

  it('months and days', () => {
    assert.equal(monthName('2026-12'), 'December 2026');
    assert.equal(monthName('2026-01', true), 'Jan');
    assert.equal(shiftMonth('2026-12', 1), '2027-01');
    assert.equal(shiftMonth('2026-01', -1), '2025-12');
    assert.equal(dayName('2026-12-05'), 'Sat, Dec 5');
    const now = Date.parse('2026-12-08T12:00:00Z');
    assert.equal(ago('2026-12-08T11:59:40Z', now), 'just now');
    assert.equal(ago('2026-12-08T11:30:00Z', now), '30 min ago');
    assert.equal(ago('2026-12-08T09:00:00Z', now), '3 h ago');
    assert.equal(ago('2026-12-07T09:00:00Z', now), 'yesterday');
  });

  it('a receipt adds up, give or take a few cents', () => {
    assert.deepEqual(receiptCheck([399, 1200, -100], 150, 1649), { sum: 1649, off: 0 });
    assert.deepEqual(receiptCheck([399, 1200], 150, 1752), { sum: 1749, off: 0 }, 'rounding');
    assert.deepEqual(receiptCheck([399], null, 1649), { sum: 399, off: 1250 }, 'a line missing');
    assert.deepEqual(receiptCheck([399], null, null), { sum: 399, off: null });
  });

  it('photos are sent no bigger than Claude reads them', () => {
    assert.deepEqual(photoSize(3024, 4032), { width: 929, height: 1238 });
    assert.deepEqual(photoSize(1000, 3000), { width: 523, height: 1568 });
    assert.deepEqual(photoSize(800, 600), { width: 800, height: 600 });
  });

  it('items typed with commas', () => {
    assert.deepEqual(typedItems('milk, eggs ,bread'), ['milk', 'eggs', 'bread']);
    assert.deepEqual(typedItems('mac and cheese'), ['mac and cheese']);
    assert.deepEqual(typedItems('牛奶、雞蛋'), ['牛奶', '雞蛋']);
  });
});

describe('running low', () => {
  it('says how often and how long ago', () => {
  assert.equal(everyText(1), 'every day or so');
  assert.equal(everyText(9), 'every ~9 days');
  assert.equal(everyText(21), 'every ~3 weeks');
  assert.equal(everyText(7), 'every ~7 days');
  assert.equal(everyText(13), 'every ~2 weeks');
  assert.equal(everyText(62), 'every ~2 months');
  assert.equal(daysAgoText(0), 'today');
  assert.equal(daysAgoText(1), 'yesterday');
  assert.equal(daysAgoText(22), '22 days ago');
});
});

describe('use soon', () => {
  it('says how long is left and when it was bought', () => {
    assert.equal(leftText(-1), 'may be past its best');
    assert.equal(leftText(0), 'use today');
    assert.equal(leftText(1), '1 day left');
    assert.equal(leftText(2), '2 days left');
    const now = new Date(2026, 11, 9, 15);
    assert.equal(boughtText('2026-12-09', now), 'bought today');
    assert.equal(boughtText('2026-12-08', now), 'bought yesterday');
    assert.equal(boughtText('2026-12-07', now), 'bought Mon');
    assert.equal(boughtText('2026-11-29', now), 'bought Nov 29');
  });
});

describe('the Kitchen card', () => {
  it('names two and counts the rest', () => {
    assert.equal(runningLowText(['Jasmine rice']), 'Jasmine rice');
    assert.equal(runningLowText(['Jasmine rice', 'Eggs']), 'Jasmine rice and eggs');
    assert.equal(runningLowText(['Jasmine rice', 'Eggs', '豉油']), 'Jasmine rice, eggs and 豉油');
    assert.equal(runningLowText(['香米', '豉油', 'Eggs', 'Milk']), '香米, 豉油 and 2 more');
  });
  it('says what to use and when, and the dinner ideas', () => {
    assert.equal(useSoonText([{ name: 'Fish fillet', daysLeft: 0 }]), 'Fish fillet today');
    assert.equal(useSoonText([{ name: 'Fish fillet', daysLeft: -1 }, { name: 'Tofu', daysLeft: 1 }]), 'Fish fillet today and tofu tomorrow');
    assert.equal(useSoonText([{ name: 'Milk', daysLeft: 2 }, { name: 'Tofu', daysLeft: 2 }, { name: 'Bok choy', daysLeft: 2 }, { name: 'Eggs', daysLeft: 2 }]), 'Milk in 2 days, tofu in 2 days and 2 more');
    assert.equal(dinnerText(['Beef stew']), 'Beef stew');
    assert.equal(dinnerText(['Beef stew', 'Beef pho']), 'Beef stew · 1 more idea');
    assert.equal(dinnerText(['Beef stew', 'Beef pho', 'Tomato egg']), 'Beef stew · 2 more ideas');
  });
});

describe('the freezer', () => {
  it('puts the same thing bought together in one row', () => {
    const f = (id: number, productId: number, name: string, extra = {}) => ({ id, productId, name, day: '2026-12-13', keepsDays: 3, daysLeft: -2, freezable: true, ...extra });
    const groups = groupFresh([f(1, 7, 'Pork belly'), f(2, 7, 'Pork belly'), f(3, 8, 'Beef shank'), f(4, 7, 'Pork belly', { thawed: '2026-12-18', daysLeft: 2 })]);
    assert.deepEqual(groups.map((g) => [g.name, g.count, g.ids, g.thawed]), [['Pork belly', 2, [1, 2], false], ['Beef shank', 1, [3], false], ['Pork belly', 1, [4], true]]);
  });
  it('says how long it has been in, and what is in', () => {
    assert.equal(freezerAgeText(0), 'frozen today');
    assert.equal(freezerAgeText(1), 'frozen yesterday');
    assert.equal(freezerAgeText(13), 'frozen 13 days ago');
    assert.equal(freezerAgeText(21), 'frozen 3 weeks ago');
    assert.equal(freezerAgeText(95), 'frozen 3 months ago');
    assert.equal(freezerText([{ name: 'Pork belly', count: 2 }, { name: 'Beef shank', count: 1 }]), 'Pork belly ×2 and beef shank');
  });
});

describe('Shop mode', () => {
  const it_ = (id: number, name: string, aisle: string | null, ticked = false, lastCents: number | null = null) => ({ id, name, aisle: aisle as never, ticked, lastCents });
  const list = [
    it_(1, 'Coffee', 'pantry', false, 999), it_(2, 'Paper plates', 'household'), it_(3, 'Beef bone', 'meat', false, 849),
    it_(4, 'Cilantro', 'produce', false, 99), it_(5, 'Scallion', 'produce', true, 129), it_(6, 'Gift', null),
  ];

  it('groups what is left by aisle, in walking order, unknown last', () => {
    const g = aisleGroups(list);
    assert.deepEqual(g.map((x) => [x.name, x.left.map((i) => i.name), x.all]), [
      ['Fruit & vegetables', ['Cilantro'], 2], ['Meat & fish', ['Beef bone'], 1], ['Pantry', ['Coffee'], 1], ['Household', ['Paper plates'], 1], ['Anything else', ['Gift'], 1],
    ]);
    assert.equal(aisleGroups(list.map((i) => ({ ...i, ticked: true }))).length, 0);
  });

  it('says when a tick finishes an aisle of two or more, and what is left to spend', () => {
    assert.equal(aisleDone(list, list[3]), 'Fruit & vegetables done ✓');
    assert.equal(aisleDone(list, list[2]), null, 'an aisle of one says nothing');
    assert.equal(toGoText(list), 'about $19.47 left');
    assert.equal(toGoText([it_(1, 'Gift', null)]), '');
  });
});

describe('Shop mode: prices and the cart', () => {
  const last = (cents: number, per: 'lb' | 'each' | 'line', store: string | null = 'H Mart') => ({ cents, per, lineCents: cents, store, day: '2026-12-10' });
  it('says what a last price is for', () => {
    assert.equal(lastPriceText(last(349, 'lb')), '$3.49/lb');
    assert.equal(lastPriceText(last(99, 'each')), '$0.99 each');
    assert.equal(lastPriceText(last(199, 'line')), '$1.99 total', 'no weight or count on the receipt');
    assert.equal(lastPriceNote(last(199, 'line')), 'last time at H Mart');
    assert.equal(lastPriceNote(last(199, 'line', null)), 'last time');
  });

  it('adds up the cart, by the pound where it was weighed', () => {
    const items = [
      { id: 1, name: 'Bok choy', ticked: true, cartQuantity: 2, cartPriceCents: 129 },
      { id: 2, name: 'Pork belly', ticked: true, cartQuantity: 1.5, cartPriceCents: 499, last: last(479, 'lb') },
      { id: 3, name: 'Tofu', ticked: true },
      { id: 4, name: 'Eggs', ticked: false, cartPriceCents: 399 },
    ];
    assert.deepEqual(items.map((i) => cartUnit(i)), ['each', 'lb', 'each', 'each']);
    assert.deepEqual(items.map((i) => cartLine(i)), [258, 749, null, 399]);
    assert.deepEqual(cartSubtotal(items), { cents: 1007, unpriced: 1 }, 'only what is in the cart');
    assert.deepEqual([stepQuantity(items[0], 1), stepQuantity(items[1], -1), stepQuantity(items[2], -1), stepQuantity({ id: 5, name: 'x', ticked: true, cartQuantity: 99 }, 1)], [3, 1.25, 0, 99]);
    assert.equal(stepQuantity({ id: 6, name: 'y', ticked: true, cartQuantity: 0.25, cartUnit: 'lb' }, -1), 0, 'the last quarter pound out');
    assert.equal(stepQuantity({ id: 7, name: 'z', ticked: true, cartQuantity: 0.5, cartUnit: 'lb' }, -1), 0.25, 'down to a quarter pound first');
    assert.equal(stepQuantity({ id: 8, name: 'w', ticked: true, cartQuantity: 0.75, cartUnit: 'lb' }, 1), 1, 'by the quarter pound');
    assert.equal(stepQuantity({ id: 9, name: 'v', ticked: true, cartQuantity: 1.3, cartUnit: 'lb' }, 1), 1.5, 'a weight off the scale goes to the next quarter');
    assert.equal(stepQuantity({ id: 11, name: 't', ticked: true, cartQuantity: 1.3, cartUnit: 'lb' }, -1), 1.25, 'or down to the one before');
    assert.equal(stepQuantity({ id: 12, name: 's', ticked: true, cartQuantity: 0.2, cartUnit: 'lb' }, -1), 0, 'under a quarter pound, out');
    assert.equal(stepQuantity({ id: 10, name: 'u', ticked: true, cartQuantity: 2, cartUnit: 'oz' }, 1), 3, 'ounces by one');
    assert.deepEqual([quantityText(1), quantityText(1.5), quantityText(0.5), quantityText(0.75), quantityText(0.25), quantityText(1.25), quantityText(2.75), quantityText(1.3)], ['1', '1½', '½', '¾', '¼', '1¼', '2¾', '1.3']);
  });
});

describe('Shop mode: the cart sheet', () => {
  it('lists the latest put in first', () => {
    const items = [
      { id: 1, name: 'A', ticked: true, tickedAt: '2026-12-20T10:00:00Z' }, { id: 2, name: 'B', ticked: false },
      { id: 3, name: 'C', ticked: true, tickedAt: '2026-12-20T10:05:00Z' }, { id: 4, name: 'D', ticked: true, tickedAt: null },
    ];
    assert.deepEqual(cartItems(items).map((i) => i.name), ['C', 'A', 'D']);
  });
});

describe('Shop mode: priced ahead', () => {
  it('counts a price typed before it goes in the cart', () => {
    assert.equal(toGoText([{ id: 1, name: 'a', ticked: false, lastCents: 500 }, { id: 2, name: 'b', ticked: false, lastCents: 500, cartPriceCents: 249, cartQuantity: 2 }]), 'about $9.98 left');
  });
});

describe('Shop mode: units', () => {
  const lb = { cents: 400, per: 'lb' as const, lineCents: 800, store: 'H Mart', day: '2026-12-10' };
  it('starts in the unit last time was weighed in, and says last time in any unit', () => {
    assert.equal(cartUnit({ id: 1, name: 'Shrimp', ticked: true, last: { ...lb, unit: 'kg' } }), 'kg');
    assert.equal(cartUnit({ id: 1, name: 'Shrimp', ticked: true, last: { ...lb, unit: 'kg' }, cartUnit: 'each' }), 'each', 'as chosen');
    assert.deepEqual([lastIn(lb, 'lb'), lastIn(lb, 'oz'), lastIn(lb, 'kg'), lastIn(lb, 'each')], [400, 25, 882, null]);
    assert.equal(lastIn({ ...lb, per: 'line' }, 'each'), 400);
    assert.deepEqual([unitPriceText(399, 'lb'), unitPriceText(129, 'each')], ['$3.99/lb', '$1.29']);
    assert.equal(stepQuantity({ id: 2, name: 'x', ticked: true, cartUnit: 'kg', cartQuantity: 1 }, 1), 1.25);
  });
});

describe('Shop mode: the receipt against the cart', () => {
  const cart = [
    { id: 1, name: 'Bok choy', ticked: true, cartPriceCents: 129, cartQuantity: 2 },
    { id: 2, name: 'Beef shank', ticked: true, cartPriceCents: 399, cartUnit: 'lb' as const, cartQuantity: 2 },
    { id: 3, name: 'Tofu', ticked: true, cartPriceCents: 199 },
    { id: 4, name: 'Milk', ticked: true, cartPriceCents: 449 },
    { id: 5, name: 'Eggs', ticked: true, cartPriceCents: 399 },
    { id: 6, name: 'Coffee', ticked: true },
    { id: 7, name: 'Rice', ticked: false, cartPriceCents: 999 },
    { id: 8, name: 'Lemons', ticked: true, cartPriceCents: 79 },
  ];
  const line = (name: string, priceCents: number, listItemId: number | null, quantity: number | null = null, unit: string | null = null) => ({ name, priceCents, listItemId, quantity, unit });
  it('says only what differs', () => {
    const r = cartCheck(cart, [
      line('Bok choy', 260, 1, 2, 'each'),            // 2 × 1.29 = 2.58: the same, give or take
      line('Beef shank', 1078, 2, 2.4, 'lb'),         // 4.49/lb, not 3.99
      line('Milk', 449, 4), line('Milk', 449, null),  // twice
      line('Eggs', 349, 5),                           // less
      line('Lemons', 237, 8, 3, 'each'),              // 3, not 1
    ]);
    assert.deepEqual(r.issues.map((i) => [i.name, i.kind, i.text]), [
      ['Beef shank', 'more', 'Charged $4.49/lb, you saw $3.99/lb'],
      ['Tofu', 'missing', 'Not found on the receipt'],
      ['Milk', 'twice', 'Rang up twice ($4.49 each time)'],
      ['Eggs', 'less', 'Charged $3.49, you saw $3.99'],
      ['Lemons', 'count', 'Charged for 3, you have 1'],
    ]);
    assert.equal(r.checked, 4, 'bok choy, beef, eggs and lemons');
  });
  it('compares a weight in another unit, and leaves a weighed one without a weight alone', () => {
    const kg = [{ id: 1, name: 'Shrimp', ticked: true, cartPriceCents: 1500, cartUnit: 'kg' as const }];
    assert.deepEqual(cartCheck(kg, [line('Shrimp', 1361, 1, 2, 'lb')]).issues, [], '$6.80/lb is $15/kg');
    assert.deepEqual(cartCheck(kg, [line('Shrimp', 1361, 1)]), { issues: [], checked: 0 });
  });
});

describe('the add box', () => {
  it('offers to split what dictation ran together, without "add … to the list"', () => {
    assert.deepEqual(typedPlan('Lemon onion, lime scallion garlic bell pepper tomato to the list.', splitRun), {
      names: ['Lemon onion', 'lime scallion garlic bell pepper tomato'],
      split: ['Lemon', 'onion', 'lime', 'scallion', 'garlic', 'bell pepper', 'tomato'],
    });
    assert.deepEqual(typedPlan('add milk, eggs', splitRun), { names: ['milk', 'eggs'], split: null });
    assert.deepEqual(typedPlan('pork belly', splitRun), { names: ['pork belly'], split: null });
    assert.deepEqual(typedPlan('Add rice to my shopping list', splitRun), { names: ['rice'], split: null });
  });
});

describe('the trip budget and the till', () => {
  it('says what’s left, and when the rest looks like going over', () => {
    assert.deepEqual(budgetText(8000, 5700, 1500), { text: '$23.00 left of $80.00', ok: true });
    assert.deepEqual(budgetText(8000, 5700, 3500), { text: '$23.00 left of $80.00 · the rest is about $35.00', ok: false });
    assert.deepEqual(budgetText(8000, 9250, null), { text: '$12.50 over your $80.00 budget', ok: false });
  });

  it('compares the receipt’s total with the cart', () => {
    assert.deepEqual(tillCheck(6140, 6150, []), { text: '✓ Matches your cart ($61.40).', ok: true });
    assert.deepEqual(tillCheck(6140, 6490, ['Tofu', 'Milk']), { text: 'The receipt is $3.50 more than your cart ($61.40). Not priced in the cart: Tofu, Milk.', ok: false });
    assert.match(tillCheck(6140, 6490, []).text, /Tax, or something rung up twice/);
    assert.match(tillCheck(6140, 5900, []).text, /\$2\.40 less than your cart/);
  });
});

describe('the price book in the shop', () => {
  const last = { cents: 349, per: 'lb' as const, lineCents: 1047, store: 'H Mart', day: '2026-12-01', unit: 'lb' };
  const item = (book: object | null) => ({ id: 1, name: 'Pork belly', ticked: false, last, book: book as never });
  it('says whether a price typed is a good one', () => {
    const book = { low: 329, times: 5, usual: { low: 339, high: 369 }, cheapest: { store: '99 Ranch', cents: 335 } };
    assert.deepEqual(priceVerdict(item(book), 'lb', 299), { text: '👍 The lowest you’ve paid', good: true });
    assert.deepEqual(priceVerdict(item(book), 'lb', 329), { text: '👍 As low as you’ve paid', good: true });
    assert.deepEqual(priceVerdict(item(book), 'lb', 335), { text: '👍 A good price: you usually pay $3.39–$3.69/lb', good: true });
    assert.equal(priceVerdict(item(book), 'lb', 349), null, 'about usual: nothing to say');
    assert.deepEqual(priceVerdict(item(book), 'lb', 449), { text: 'More than usual: you usually pay $3.39–$3.69/lb · cheaper at 99 Ranch ($3.35/lb)', good: false });
    assert.equal(priceVerdict(item(book), 'each', 449), null, 'a price for one can’t be compared with pounds');
    assert.deepEqual(priceVerdict(item(book), 'kg', 990)?.good, false, 'a kilogram’s price by the pound: $4.49');
  });
  it('goes by last time with too few prices', () => {
    const book = { low: 349, times: 1, usual: null, cheapest: null };
    assert.deepEqual(priceVerdict(item(book), 'lb', 449), { text: '29% more than last time ($3.49/lb)', good: false });
    assert.deepEqual(priceVerdict(item(book), 'lb', 299), { text: '👍 Less than last time ($3.49/lb)', good: true });
    assert.equal(priceVerdict(item(null), 'lb', 360), null);
  });
  it('notes the usual range and a cheaper shop before a price is typed', () => {
    assert.equal(bookNote(item({ low: 329, times: 5, usual: { low: 339, high: 369 }, cheapest: { store: '99 Ranch', cents: 335 } })), 'usually $3.39–$3.69/lb · cheaper at 99 Ranch ($3.35/lb)');
    assert.equal(bookNote(item({ low: 349, times: 1, usual: null, cheapest: null })), '');
  });
});

describe('sending the list, and spending as a spreadsheet', () => {
  it('makes a link that brings the same names back', () => {
    const names = ['Milk', 'Bok choy', 'Salt, coarse', 'Café au lait'];
    const link = shareLink('https://x.example/shopping/', names);
    assert.equal(link, 'https://x.example/shopping/#add=Milk,Bok%20choy,Salt%2C%20coarse,Caf%C3%A9%20au%20lait');
    assert.deepEqual(sharedNames(new URL(link).hash), names);
    assert.equal(shareText(['Milk', 'Eggs'], 'L'), 'Shopping list: Milk, Eggs\n\nTick it off on your phone: L');
    assert.deepEqual(sharedNames('#add=milk,Milk,,%E0%A4%A'), ['milk'], 'the same once, and nothing broken');
    assert.equal(sharedNames('#list'), null);
  });
  it('writes trips as rows', () => {
    const csv = tripsCsv([
      { day: '2026-12-14', store: 'Fresh Foods', totalCents: 1647, taxCents: 99, items: [{ name: 'Salmon', priceCents: 1548, quantity: 1.2, unit: 'lb', category: 'meat' }] },
      { day: '2026-12-02', store: 'Pho "88", Downtown', kind: 'dining', totalCents: 4200, tipCents: 600, items: [] },
      { day: '2026-12-01', store: null, totalCents: 1000, items: [{ name: '=SUM(A1)', priceCents: null, quantity: null, category: null }] },
    ]);
    assert.equal(csv.split('\r\n')[0], 'Date,Shop,Kind,Item,Aisle,Quantity,Unit,Price,Trip total');
    assert.deepEqual(csv.trim().split('\r\n').slice(1), [
      ',,Groceries,\'=SUM(A1),,,,,10.00'.replace(/^/, '2026-12-01'),
      '2026-12-02,"Pho ""88"", Downtown",Eating out,Tip,,,,6.00,42.00',
      '2026-12-14,Fresh Foods,Groceries,Salmon,Meat & fish,1.2,lb,15.48,16.47',
      '2026-12-14,Fresh Foods,Groceries,Tax,,,,0.99,16.47',
    ]);
  });
});

describe('deals, and Chinese lists run together', () => {
  it('reads a deal typed in the price box, so the line is its total', () => {
    assert.deepEqual(parseDeal('3/2'), { count: 3, totalCents: 200, eachCents: 66.67 });
    assert.deepEqual(parseDeal('3 for $2.00'), { count: 3, totalCents: 200, eachCents: 66.67 });
    assert.deepEqual(parseDeal('2 for 5'), { count: 2, totalCents: 500, eachCents: 250 });
    assert.deepEqual(parseDeal('3個$10'), { count: 3, totalCents: 1000, eachCents: 333.33 });
    for (const no of ['2.00', '1/2', '0/5', '3 for', 'abc']) assert.equal(parseDeal(no), null, no);
    const scallion = { id: 1, name: 'Scallion', ticked: true, cartQuantity: 3, cartPriceCents: 66.67, cartUnit: 'each' as const };
    assert.equal(cartLine(scallion), 200);
    assert.equal(dealText(scallion), '3 for $2.00');
    assert.equal(dealText({ ...scallion, cartPriceCents: 67 }), '');
  });
  it('splits a Chinese list with nothing between the things, and leaves off 加…落購物清單', () => {
    assert.deepEqual(typedPlan('臘腸豉油麻油冬菇', splitRun), { names: ['臘腸豉油麻油冬菇'], split: ['臘腸', '豉油', '麻油', '冬菇'] });
    assert.deepEqual(typedPlan('加雞蛋牛奶落購物清單', splitRun), { names: ['雞蛋牛奶'], split: ['雞蛋', '牛奶'] });
    assert.deepEqual(typedPlan('把鸡蛋加到购物清单', splitRun), { names: ['鸡蛋'], split: null });
    assert.deepEqual(typedPlan('牛肉麵', splitRun), { names: ['牛肉麵'], split: null });
  });
});

describe('the store’s own order', () => {
  it('lists the parts in it, and moves one up or down', () => {
    const items = [{ id: 1, name: 'Milk', ticked: false, aisle: 'dairy' as const }, { id: 2, name: 'Apples', ticked: false, aisle: 'produce' as const }];
    assert.deepEqual(aisleGroups(items).map((g) => g.aisle), ['produce', 'dairy']);
    const order = moveAisle(moveAisle(moveAisle(moveAisle([...AISLE_ORDER], 'dairy', -1), 'dairy', -1), 'dairy', -1), 'dairy', -1);
    assert.deepEqual(order.slice(0, 2), ['dairy', 'produce']);
    assert.deepEqual(aisleGroups(items, order).map((g) => g.aisle), ['dairy', 'produce']);
    assert.deepEqual(moveAisle(order, 'dairy', -1), order, 'already first');
  });
});

describe('sales tax in the cart', () => {
  it('reads a rate in percent, within reason', () => {
    assert.equal(parseTaxRate('7'), 7);
    assert.equal(parseTaxRate('8.875%'), 8.875);
    assert.equal(parseTaxRate(' 7.25 '), 7.25);
    for (const no of ['', '0', 'abc', '-3', '30']) assert.equal(parseTaxRate(no), null, no);
  });
  it('adds it to the cent', () => {
    assert.equal(cartTax(2006, 7.25), 145);
    assert.equal(cartTax(3314, 8.875), 294);
    assert.equal(cartTax(3314, null), null);
  });
});

describe('a cart set aside at one shop, for the next', () => {
  const kroger = { store: 'Kroger', day: '2026-12-23' };
  const items = [
    { id: 1, name: 'Lime', ticked: true, held: kroger, cartQuantity: 5, cartPriceCents: 20, cartUnit: 'each' as const },
    { id: 2, name: 'Oatly', ticked: true, held: kroger, cartQuantity: 1, cartPriceCents: 459, cartUnit: 'each' as const },
    { id: 3, name: 'Tofu', ticked: true, held: null, cartQuantity: 1, cartPriceCents: 199, cartUnit: 'each' as const },
    { id: 4, name: 'Rice', ticked: false },
    { id: 5, name: 'Garlic', ticked: true, held: { store: 'kroger ', day: '2026-12-23' } },
  ];
  it('groups by shop and day, with what it came to', () => {
    const w = waitingTrips(items);
    assert.equal(w.length, 1);
    assert.deepEqual([w[0].store, w[0].ids, w[0].cents, w[0].unpriced], ['Kroger', [1, 2, 5], 559, 1]);
  });
  it('gives Done shopping just that shop’s cart, or just the cart in hand', () => {
    const forKroger = itemsForDone(items, heldKey(kroger));
    assert.deepEqual(forKroger.filter((i) => i.ticked).map((i) => i.id), [1, 2, 5]);
    assert.ok(forKroger.every((i) => !i.held));
    assert.deepEqual(itemsForDone(items, null).filter((i) => i.ticked).map((i) => i.id), [3]);
    assert.equal(cartSubtotal(items).cents, 199, 'what’s set aside isn’t in the cart');
  });
});
