import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { tableOf, taggedActions } from './answer-table.ts';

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
