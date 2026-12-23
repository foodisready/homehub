import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { amountAtEnd, dayOf, joinPhotos, listMatch, readReceipt, rowsOf, shopOf, tidy, type OcrLine } from './receipt-text.ts';

// Receipts as the phone's reader gives them back, one row of text each (made up, in the layouts real shops print,
// with the reader's usual slips: "@" read as "8", "$7 .99", tax marks run into the price).
const rows = (text: string, score = 0.95) => text.trim().split('\n').map((t) => ({ text: t.trim(), score }));
const NOW = new Date('2026-12-22T12:00:00');

describe('A price at the end of a row', () => {
  it('reads it however the reader wrote it', () => {
    for (const [text, cents, before] of [
      ['LEMON GRASS LB  $1.30 T1F', 130, 'LEMON GRASS LB'],
      ['AB FZ PANDAN LEAF  1 99 B', 199, 'AB FZ PANDAN LEAF'],
      ['Split Moongdal  $7 .99 T1F', 799, 'Split Moongdal'],
      ['LACTAID RF MILK  5.29B', 529, 'LACTAID RF MILK'],
      ['OATLY MILK  PC  4.99 8', 499, 'OATLY MILK PC'],
      ['MARADOL PAPAYA LB  $4.10 T1Fw', 410, 'MARADOL PAPAYA LB'],
      ['KROGER SAVINGS  -1.30', -130, 'KROGER SAVINGS'],
      ['TOTAL SALES  $206.89', 20689, 'TOTAL SALES'],
    ] as const) assert.deepEqual(amountAtEnd(text), { cents, before }, text);
  });

  it('isn’t fooled by dates, times, phone numbers or long numbers', () => {
    for (const text of ['#001-005 11/29/2026 14 38', '(770) 936 8858', '12/12/26 08:17am 335 515 9 999999515', 'Item count  30', 'TEL 770 986 23'])
      assert.equal(amountAtEnd(text), null, text);
  });
});

describe('Rows', () => {
  it('puts a name and its price side by side, on a photo taken at an angle', () => {
    // Tilted 3°: the price is lower in the photo than its name, and higher than the next name.
    const a = 3 * Math.PI / 180, line = (text: string, x: number, y: number, w: number): OcrLine => {
      const cx = x + w / 2, cy = y + Math.tan(a) * cx;
      return { text, score: 0.9, box: [cx - w / 2, cy - 15, cx + w / 2, cy + 15], center: [cx, cy], angle: a, width: w, height: 30 };
    };
    const got = rowsOf([line('LACTAID RF MILK', 100, 500, 400), line('5.29 B', 1100, 500, 120), line('LACTAID WHL MLK', 100, 540, 400), line('5.29 B', 1100, 540, 120)]);
    assert.deepEqual(got.map((r) => r.text), ['LACTAID RF MILK  5.29 B', 'LACTAID WHL MLK  5.29 B']);
  });

  it('keeps the overlap between two photos of one receipt once', () => {
    const one = rows('LEEK  2.99 B\nPOMEGRANATE  13.99 B\nENOKI MUSHROOM  2.99 B'), two = rows('POMEGRANATE  13.99 B\nENOKI MUSHROOM  2.99 B\nLIME  2.49 B');
    assert.deepEqual(joinPhotos([one, two]).map((r) => r.text), ['LEEK  2.99 B', 'POMEGRANATE  13.99 B', 'ENOKI MUSHROOM  2.99 B', 'LIME  2.49 B']);
  });
});

describe('Names, shops and days', () => {
  it('tidies a receipt’s name', () => {
    assert.equal(tidy('SMALL TARO ROOT LB'), 'Small taro root');
    assert.equal(tidy('WT  LYCHEE'), 'Lychee');
    assert.equal(tidy('PMO/EXTRA-SOFT TOFU 11oz'), 'Extra-soft tofu');
    assert.equal(tidy('GREEN POMELO I BUOI DA XANH'), 'Green pomelo');
    assert.equal(tidy('481831 Ona 46-oz. Pitcher'), 'Ona 46-oz. Pitcher');
    assert.equal(tidy('YELLOW ONION 5#'), 'Yellow onion');
  });

  it('finds the shop: one used before, a well-known one misread a little, else the first line of words', () => {
    assert.equal(shopOf(rows('Buford Hishwau Farmers Market\n5600 Buford Highway')), 'Buford Highway Farmers Market');
    assert.equal(shopOf(rows('FRESH\nKrogerEVERYONE\n4880 Lower Roswell Rd.')), 'Kroger');
    assert.equal(shopOf(rows('MART\nhttp://www hmart com')), 'H Mart', 'from its web address');
    assert.equal(shopOf(rows('Saigon Corner Grocery\n12 Main St')), 'Saigon Corner Grocery');
    assert.equal(shopOf(rows('Golden Dragon Market\n12 Main St'), ['Golden Dragon Market']), 'Golden Dragon Market');
    // A photo that starts partway down: no shop, not an item's name.
    assert.equal(shopOf(rows('BEEF TENDON  $12.35 T1F\nLEMON GRASS LB  $1.56 T1F')), null);
  });

  it('finds the day in the ways receipts print it', () => {
    assert.equal(dayOf(rows('12/10/26 08:42pm 112 4'), NOW), '2026-12-10');
    assert.equal(dayOf(rows('#001-005 11/29/2026 14:38:23'), NOW), '2026-11-29');
    assert.equal(dayOf(rows('DATE/TIME : DEC 13 2026 18:04'), NOW), '2026-12-13');
    assert.equal(dayOf(rows('10-Dec-2026 7:34:26P'), NOW), '2026-12-10');
    assert.equal(dayOf(rows('Date: 12/31/26'), NOW), null, 'not a day still to come');
  });

  it('finds a list item in a receipt’s name, each once', () => {
    const list = [{ id: 1, name: 'Lime' }, { id: 2, name: 'Green onion' }, { id: 3, name: 'Onion' }];
    assert.deepEqual(listMatch('LIMES', list, new Set()), { id: 1, name: 'Lime' });
    assert.deepEqual(listMatch('GREEN ONIONS I HANH LA', list, new Set()), { id: 2, name: 'Green onion' }, 'the fullest match');
    assert.deepEqual(listMatch('Red onions', list, new Set()), { id: 3, name: 'Onion' });
    assert.equal(listMatch('LIMES', list, new Set([1])), null);
    assert.equal(listMatch('Lemon', list, new Set()), null);
  });
});

describe('A receipt', () => {
  it('reads a supermarket’s: weights above their items, deals, savings lines, tax and balance', () => {
    const r = readReceipt(rows(`
      H MART
      6035 Peachtree Rd
      Your Cashier was ALEX
      AB FZ PANDAN LEAF  1.99 B
      2 37 1b @ 8 99 /1b
      WT  LYCHEE  21.31 B
      3 @ 3/1.99
      GREEN ONION  1.99 B
      Regular Price 1.99 , You saved 3.98
      4 @ 4/2.49
      LIME  2.49 B
      Regular Price 0.69 , You saved 0.27
      2.65 1b 8 1.49 /1b
      WT  KABOCHA  3.95 B
      TAX  0.65
      **** BALANCE  32.38
      MasterCard Credit - C
      ACCOUNT NUMBER: ************0000
      TOTAL AMOUNT: $32.38
      12/10/26 08:42pm 112 4
      MasterCard  32.38
      CHANGE  0.00
      TOTAL NUMBER OF ITEMS SOLD =  10`), { list: [{ id: 7, name: 'Limes' }], now: NOW });
    assert.equal(r.kind, 'groceries');
    assert.equal(r.store, 'H Mart');
    assert.equal(r.day, '2026-12-10');
    assert.equal(r.taxCents, 65);
    assert.equal(r.totalCents, 3238);
    assert.ok(r.adds);
    assert.deepEqual(r.items.map((i) => [i.name, i.priceCents, i.quantity, i.unit, i.category, i.listItemId]), [
      ['Ab fz pandan leaf', 199, null, null, 'produce', null],
      ['Lychee', 2131, 2.37, 'lb', 'produce', null],
      ['Green onion', 199, 3, 'each', 'produce', null],
      ['Limes', 249, 4, 'each', 'produce', 7],
      ['Kabocha', 395, 2.65, 'lb', 'produce', null],
    ]);
    assert.deepEqual(r.bought, [7]);
  });

  it('reads a market’s: tax marks, case prices, markdowns, and a tax it couldn’t read from the subtotal', () => {
    const r = readReceipt(rows(`
      City Farmers Market
      5000 Buford Highway
      #003-012 12/13/2026 18 04 20
      1 8 $6.59 each (12/$70.99)
      PHO NOODLES  $6.59 T1F
      BEEF SHANK BONELESS  $12.15 T1F
      Markdown: $0.47
      3.96 lb @ $0.49/lb
      GREEN CHAYOTE I SU SU LB  $1.94 T1FW
      6.46 lb @ $2.99/lb
      GREEN POMELO I BUOI DA XANH  $19.32 T1F
      Net Sales  $40.00
      Tax 1 [$40.00]  $1 2O
      TOTAL SALES  $41.20
      SUB TOTAL  $41.20
      Master  $41.20
      Change  $0.00
      Item count  4
      Temporary markdown  $0.47`), { now: NOW });
    assert.equal(r.store, 'City Farmers Market');
    assert.equal(r.day, '2026-12-13');
    assert.equal(r.taxCents, 120, 'the total less the net sales');
    assert.equal(r.totalCents, 4120);
    assert.ok(r.adds);
    assert.deepEqual(r.items.map((i) => [i.name, i.priceCents, i.quantity, i.unit]), [
      ['Pho noodles', 659, 1, 'each'], ['Beef shank boneless', 1215, null, null], ['Green chayote', 194, 3.96, 'lb'], ['Green pomelo', 1932, 6.46, 'lb'],
    ]);
  });

  it('reads one that prints each name above its price', () => {
    const r = readReceipt(rows(`
      Crate&Barrel
      12/13/2026 3:54 PM
      481831 Ona 46-oz. Pitcher
      1 @ $39.95  $39.95
      115753 OXO 7in Stainless Steel Mini Tongs
      2 @ $9.95  $19.90
      Subtotal  $59.85
      Tax GA - 8.90%  $5.33
      Total  $65.18
      mc #-0000  $65.18`), { now: NOW });
    assert.equal(r.store, 'Crate & Barrel');
    assert.equal(r.kind, 'groceries', 'a "Server Tower" or "Mini Tongs" isn’t a restaurant');
    assert.deepEqual(r.items.map((i) => [i.name, i.priceCents, i.quantity]), [['Ona 46-oz. Pitcher', 3995, 1], ['OXO 7in Stainless Steel Mini Tongs', 1990, 2]]);
    assert.equal(r.taxCents, 533);
    assert.equal(r.totalCents, 6518);
    assert.ok(r.adds);
  });

  it('reads a restaurant’s bill: what was paid with the tip, and no items', () => {
    const r = readReceipt(rows(`
      NEW SUPER PHO
      ORDER: Table 5 - Main
      Cashier: Server
      10-Dec-2026 7:34:26P
      1 P16. Ga Combo  $0.00
      Medium $14.50
      Subtotal  $14.50
      Sale Tax  8.9%  $1.29
      Total  $15.79
      Tip  $3.00
      CREDIT CARD SALE  $18.79`), { now: NOW });
    assert.equal(r.kind, 'dining');
    assert.deepEqual([r.totalCents, r.taxCents, r.tipCents, r.items.length], [1879, 129, 300, 0]);
  });

  it('says when the items don’t come to the total, and marks what the reader wasn’t sure of', () => {
    const r = readReceipt([...rows('Kroger\nLACTAID RF MILK  5.29 B'), { text: 'OATIY HIIK  PC  4.99 B', score: 0.7 }, ...rows('TAX  0.31\n**** BALANCE  15.88')], { now: NOW });
    assert.equal(r.totalCents, 1588);
    assert.equal(r.adds, false);
    assert.deepEqual(r.items.map((i) => [i.name, i.unsure]), [['Lactaid rf milk', false], ['Oatiy hiik', true]]);
  });

  it('keeps a name whose price couldn’t be read, unpriced, when something’s missing', () => {
    const r = readReceipt(rows('Kroger\nLACTAID RF MILK  5.29 B\nLACTAID WHL MLK  .28\nOATLY MILK  PC  4.99 B\nTAX  0.31\n**** BALANCE  15.88'), { now: NOW });
    assert.deepEqual(r.items.map((i) => [i.name, i.priceCents, i.unsure]), [['Lactaid rf milk', 529, false], ['Lactaid whl mlk', null, true], ['Oatly milk', 499, false]]);
    // When everything adds up without it, it's the reader's noise: left out.
    const ok = readReceipt(rows('Kroger\nLACTAID RF MILK  5.29 B\nTHANK YOU\nOATLY MILK  PC  4.99 B\nTAX  0.31\n**** BALANCE  10.59'), { now: NOW });
    assert.deepEqual(ok.items.map((i) => i.name), ['Lactaid rf milk', 'Oatly milk']);
  });
});

describe('The receipt reader’s files', () => {
  it('are served from a folder named by the onnxruntime-web version installed', () => {
    const root = path.join(import.meta.dirname, '../../../..');
    const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).dependencies['onnxruntime-web'];
    const ocr = fs.readFileSync(path.join(import.meta.dirname, 'receipt-ocr.ts'), 'utf8');
    const angular = fs.readFileSync(path.join(root, 'angular.json'), 'utf8');
    assert.ok(ocr.includes(`'ocr/ort-${version}/'`), 'receipt-ocr.ts RUNTIME names the installed version');
    assert.equal(angular.split(`"output": "ocr/ort-${version}"`).length - 1, 2, 'angular.json copies it, for the app and the try-out');
    for (const f of ['det.onnx', 'rec.onnx', 'keys.txt']) assert.ok(fs.existsSync(path.join(root, 'ocr-models/ppocr-v6-tiny', f)), f);
  });
});
