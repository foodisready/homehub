import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { listOf, tableOf, taggedActions } from './answer-table.ts';

describe('a table sent with an answer', () => {
  const table = { columns: ['Item', 'Price'], rows: [['Leek', '$2.99'], ['Beef bone', '$8.49']] };

  it('is read from the answer’s actions, with a note when there is one', () => {
    assert.deepEqual(tableOf([{ tool: 'set_power_state' }, { tool: 'show_table', result: table }]), table);
    assert.deepEqual(tableOf([{ tool: 'show_table', result: { ...table, note: 'No price for squid yet.' } }])?.note, 'No price for squid yet.');
    assert.equal(tableOf([{ tool: 'show_table', result: { ...table, title: '$140.50 eating out this month.' } }])?.title, '$140.50 eating out this month.');
  });

  it('is left out when missing or malformed, so the sentences show', () => {
    assert.equal(tableOf(undefined), null);
    assert.equal(tableOf([{ tool: 'list_devices', result: table }]), null);
    assert.equal(tableOf([{ tool: 'show_table', result: { columns: ['Item'], rows: [] } }]), null);
    assert.equal(tableOf([{ tool: 'show_table', result: { columns: ['Item', 'Price'], rows: [['Leek']] } }]), null, 'a short row');
    assert.equal(tableOf([{ tool: 'show_table', result: { columns: ['Item'], rows: [[3]] } }]), null);
  });

  it('isn’t shown as a tag', () => {
    assert.deepEqual(taggedActions([{ tool: 'show_table' }, { tool: 'set_power_state' }]), [{ tool: 'set_power_state' }]);
  });
});

describe('a list in an answer', () => {
  it('is shown as bullets when it is well formed, and is not a tag', () => {
    const list = { title: 'On the shopping list (2):', items: ['Coffee', 'Paper plates'] };
    assert.deepEqual(listOf([{ tool: 'show_list', result: list }]), list);
    assert.equal(listOf([{ tool: 'show_list', result: { items: [] } }]), null);
    assert.equal(listOf([{ tool: 'show_list', result: { items: [3] } }]), null);
    assert.equal(listOf(undefined), null);
    assert.deepEqual(listOf([{ tool: 'show_list', result: { ...list, ids: [4, 9] } }])?.ids, [4, 9], 'each one to tick');
    assert.equal(listOf([{ tool: 'show_list', result: { ...list, ids: [4] } }])?.ids, undefined, 'one id short: not tickable');
    assert.deepEqual(taggedActions([{ tool: 'show_list' }, { tool: 'set_power_state' }]), [{ tool: 'set_power_state' }]);
  });
});
