import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { nameFromLines, priceFromLines, tidyLine } from './price-tag-text.ts';

const L = (...rows: [string, number][]) => rows.map(([text, height]) => ({ text, height }));

describe('a price read on the phone', () => {
  it('takes the big shelf price, not the small comparison one', () => {
    assert.deepEqual(priceFromLines(L(['KIRKLAND OLIVE OIL 2L', 14], ['$12.99', 60], ['UNIT PRICE $0.19 per fl oz', 10])), { priceCents: 1299, unit: 'each', quantity: null });
    assert.deepEqual(priceFromLines(L(['Bananas', 18], ['$0.69 /lb', 55])), { priceCents: 69, unit: 'lb', quantity: null });
    assert.deepEqual(priceFromLines(L(['ROMA TOMATOES', 16], ['$1.29', 58], ['per lb', 14])), { priceCents: 129, unit: 'lb', quantity: null });
  });

  it('reads cents printed small, a sale beside the regular price, and a deal', () => {
    assert.deepEqual(priceFromLines(L(['GREEK YOGURT', 15], ['$3 99', 62])), { priceCents: 399, unit: 'each', quantity: null });
    assert.deepEqual(priceFromLines(L(['SALE', 30], ['$4.49', 64], ['REG $5.99', 20])), { priceCents: 449, unit: 'each', quantity: null });
    assert.deepEqual(priceFromLines(L(['AVOCADOS', 15], ['2 for $5', 50])), { priceCents: 250, unit: 'each', quantity: null });
    assert.deepEqual(priceFromLines(L(['3/$10.00', 44])), { priceCents: 333, unit: 'each', quantity: null });
  });

  it('reads a scale’s sticker', () => {
    assert.deepEqual(priceFromLines(L(['PORK BELLY', 14], ['NET WT 1.23 LB', 12], ['PRICE/LB $4.99', 12], ['TOTAL PRICE $6.14', 18])), { priceCents: 499, unit: 'lb', quantity: 1.23 });
    assert.deepEqual(priceFromLines(L(['SALMON', 14], ['NET WT 0.80 LB', 12], ['TOTAL $10.39', 18])), { priceCents: 1299, unit: 'lb', quantity: 0.8 });
  });

  it('puts right what big print is misread as', () => {
    assert.equal(tidyLine('S 1 [| 2 9'), '$129');
    assert.equal(tidyLine('per Ib'), 'per lb');
    assert.equal(tidyLine('$4.49 |'), '$4.49');
    assert.equal(tidyLine('$ 1 LJ 2 9'), '$129');
    assert.equal(tidyLine('$ 2 99 per Ib'), '$299 per lb');
    assert.equal(tidyLine('$5 OFF 2'), '$5 OFF 2');
    assert.equal(tidyLine('ROMA TOMATOES'), 'ROMA TOMATOES');
    assert.equal(tidyLine('SKU 40113'), 'SKU 40113');
    assert.deepEqual(priceFromLines(L(['ROMA TOMATOES', 39], ['Product of Mexico', 22], ['S 1 [| 2 9', 198], ['per Ib', 56], ['UNIT PRICE $0.08 per oz SKU 40113', 24])),
      { priceCents: 129, unit: 'lb', quantity: null });
  });

  it('finds nothing in text with no price', () => {
    assert.equal(priceFromLines(L(['ORGANIC', 20], ['Product of Mexico', 12])), null);
    assert.equal(priceFromLines(L(['SKU 40113', 10], ['Aisle 12', 18])), null);
    assert.equal(priceFromLines([]), null);
  });

  it('reads the thing’s name, for adding what isn’t on the list', () => {
    assert.equal(nameFromLines(L(['KIRKLAND OLIVE OIL 2L', 14], ['$12.99', 60], ['UNIT PRICE $0.19 per fl oz', 10])), 'Kirkland olive oil');
    assert.equal(nameFromLines(L(['Bananas', 18], ['$0.69 /lb', 55])), 'Bananas');
    assert.equal(nameFromLines(L(['SALE', 30], ['GREEK YOGURT', 15], ['$4.49', 64], ['REG $5.99', 20])), 'Greek yogurt', 'not SALE');
    assert.equal(nameFromLines(L(['PORK BELLY', 14], ['NET WT 1.23 LB', 12], ['PRICE/LB $4.99', 12], ['TOTAL PRICE $6.14', 18])), 'Pork belly');
    assert.equal(nameFromLines(L(['LOW FAT MILK 1 GAL', 16], ['$3.49', 60], ['0 41500 12345 6', 8])), 'Low fat milk');
    assert.equal(nameFromLines(L(['GREEK YOGURT 32 OZ', 15], ['$4.49', 64])), 'Greek yogurt', 'without its size');
    assert.equal(nameFromLines(L(['2% MILK', 15], ['$3.49', 64])), '2% milk');
    assert.equal(nameFromLines(L(['$3.49', 60], ['SALE', 20])), null, 'no name on it');
  });
});
