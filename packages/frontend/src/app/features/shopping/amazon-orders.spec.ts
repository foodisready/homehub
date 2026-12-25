import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { byMonth, csvsInZip, groceryKind, moneyCents, orderDay, parseCsv, readAmazonOrders, readOrderFile, shortName, withGroceries, type ReadOrders } from './amazon-orders.ts';

process.env.TZ = 'America/New_York';

const HEADER = 'Website,Order ID,Order Date,Purchase Order Number,Currency,Unit Price,Unit Price Tax,Shipping Charge,Total Discounts,Total Owed,Shipment Item Subtotal,Shipment Item Subtotal Tax,ASIN,Product Condition,Quantity,Payment Instrument Type,Order Status,Shipment Status,Ship Date,Shipping Option,Shipping Address,Billing Address,Carrier Name & Tracking Number,Product Name';
const row = (id: string, date: string, owed: string, qty: number, status: string, name: string, unit = owed) =>
  `Amazon.com,${id},${date},Not Applicable,USD,${unit},0,0,0,${owed},${owed},0,B0X,New,${qty},Visa - 1234,${status},Shipped,${date},standard,"1 Main St",same,"UPS(1Z)","${name.replace(/"/g, '""')}"`;
const CSV = [HEADER,
  row('111-1', '2026-11-03T15:20:00Z', '25.99', 1, 'Closed', 'Anker USB C Charger, 20W Fast Charging Block for iPhone 15'),
  row('111-2', '2026-11-20T01:30:00Z', '12.49', 2, 'Closed', 'Blue Diamond Almonds, Lightly Salted, 16 oz'),
  row('111-2', '2026-11-20T01:30:00Z', '34.00', 1, 'Closed', 'HP 67 Black Ink Cartridge'),
  row('111-3', '2026-12-01T12:00:00Z', '19.99', 1, 'Cancelled', 'Lipton Green Tea Bags, 100 count'),
  row('111-4', '2026-12-02T12:00:00Z', 'Not Available', 1, 'Closed', 'Gift card'),
  row('111-5', '2027-01-09T12:00:00Z', '9.99', 1, 'New', 'Coffee beans'),
].join('\r\n');
const TODAY = '2026-12-24';

describe('Amazon order history', () => {
  it('reads the CSV: quotes, commas in names, money and days', () => {
    assert.deepEqual(parseCsv('a,"b, ""c""",d\r\n\r\n1,2,3\n'), [['a', 'b, "c"', 'd'], ['1', '2', '3']]);
    assert.deepEqual(['$1,234.56', '12.99', "'7'", 'Not Available', ''].map(moneyCents), [123456, 1299, 700, null, null]);
    // On this phone's calendar: 01:30 UTC on the 20th is the evening of the 19th in New York.
    assert.deepEqual(['2026-11-20T01:30:00Z', '2026-11-20 01:30:00 UTC', '11/20/2026', '2026-11-20', 'soon'].map(orderDay), ['2026-11-19', '2026-11-19', '2026-11-20', '2026-11-20', null]);
    assert.equal(shortName('Anker USB C Charger, 20W Fast Charging Block for iPhone 15'), 'Anker USB C Charger');
    assert.equal(shortName('Kirkland Signature Organic Extra Virgin Olive Oil 2 Liter'), 'Kirkland Signature Organic Extra Virgin Olive Oil 2 Liter');
  });

  it('food and drink are groceries; a rice cooker, a water bottle and vitamins aren’t', () => {
    for (const n of ['Blue Diamond Almonds, Lightly Salted', 'Lipton Green Tea Bags, 100 count', 'Fiji Water, 24 bottles', 'Nongshim Shin Ramyun Noodle Cups', 'Kikkoman Soy Sauce']) assert.ok(groceryKind(n), n);
    for (const n of ['Zojirushi Rice Cooker', 'Stainless Steel Water Bottle', 'Nature Made Vitamin D3', 'Purina Dog Food Chicken', 'HP 67 Black Ink Cartridge', 'Coffee Maker 12 cup']) assert.equal(groceryKind(n), null, n);
  });

  it('splits each order into groceries and the rest, and leaves out cancelled, unpriced and future ones', () => {
    const r = readAmazonOrders([CSV], TODAY) as ReadOrders;
    assert.deepEqual(r.orders.map((o) => [o.orderRef, o.day, o.kind, o.totalCents, o.items.map((i) => i.name)]), [
      ['111-1', '2026-11-03', 'online', 2599, ['Anker USB C Charger']],
      ['111-2', '2026-11-19', 'groceries', 1249, ['Blue Diamond Almonds']],
      ['111-2', '2026-11-19', 'online', 3400, ['HP 67 Black Ink Cartridge']],
    ]);
    assert.deepEqual([r.count, r.from, r.to, r.onlineCents, r.groceryCents, r.cancelled], [2, '2026-11-03', '2026-11-19', 5999, 1249, 1]);
    assert.equal(r.orders[1].items[0].quantity, 2);
    assert.equal(r.orders.every((o) => o.store === 'Amazon'), true);
    assert.deepEqual(byMonth(r.orders), [{ month: '2026-11', orders: 2, onlineCents: 5999, groceryCents: 1249 }]);
  });

  it('a line ticked off as not food moves to the online order', () => {
    const r = readAmazonOrders([CSV], TODAY) as ReadOrders;
    const moved = withGroceries(r.orders, new Set(['111-2|Blue Diamond Almonds']));
    assert.deepEqual(moved.map((o) => [o.orderRef, o.kind, o.totalCents]), [['111-1', 'online', 2599], ['111-2', 'online', 4649]]);
    assert.equal(moved[1].items.every((i) => i.category === null), true);
  });

  it('says plainly when a file isn’t Amazon’s order history, or has no orders', () => {
    assert.equal(readAmazonOrders(['name,price\nmilk,3'], TODAY), 'not-amazon');
    assert.equal(readAmazonOrders([HEADER], TODAY), 'no-orders');
    assert.equal(readAmazonOrders([[HEADER, row('9', '2026-12-01T12:00:00Z', '5', 1, 'Cancelled', 'Tea')].join('\n')], TODAY), 'no-orders');
  });

  it('finds the order CSVs in Amazon’s zip, stored or compressed', async () => {
    const zip = makeZip([['Your Orders/Retail.OrderHistory.1/Retail.OrderHistory.1.csv', CSV, true], ['Your Orders/README.txt', 'hello', false], ['Your Orders/Retail.OrderHistory.2/Retail.OrderHistory.2.csv', HEADER, false]]);
    assert.deepEqual(await csvsInZip(zip), [CSV, HEADER]);
    const r = await readOrderFile({ name: 'Your Orders.zip', arrayBuffer: async () => zip.slice().buffer }, TODAY) as ReadOrders;
    assert.equal(r.count, 2);
    assert.equal(await readOrderFile({ name: 'x.zip', arrayBuffer: async () => new Uint8Array([0x50, 0x4b, 1, 2]).buffer }, TODAY), 'unreadable');
  });
});

/** A small zip: each file stored or deflated, with its central directory. */
function makeZip(files: [string, string, boolean][]): Uint8Array {
  const parts: Buffer[] = [], central: Buffer[] = [];
  let at = 0;
  for (const [name, text, deflate] of files) {
    const raw = Buffer.from(text), data = deflate ? zlib.deflateRawSync(raw) : raw, n = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(deflate ? 8 : 0, 8); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(deflate ? 8 : 0, 10); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(local, n, data); central.push(c, n);
    at += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, dir, end]));
}
