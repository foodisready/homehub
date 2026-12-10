import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { deviceHelp } from './device-help';

describe('help for a device that isn\'t answering', () => {
  it('has steps for each kind of device, and a guide heading that exists', () => {
    const guide = fs.readFileSync(path.join(__dirname, '../../../../docs/USER_GUIDE.md'), 'utf8');
    const anchors = new Set([...guide.matchAll(/^#{2,3} (.+)$/gm)].map((m) =>
      m[1].toLowerCase().replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-')));
    for (const driver of ['kasa', 'shelly', 'tuya', 'meross', 'wyze', 'matter', 'honeywell', 'roomba', 'lgtv', 'sonos', 'something-new']) {
      const help = deviceHelp(driver);
      assert.ok(help.steps.length >= 2, driver);
      assert.ok(anchors.has(help.guide), `${driver}: #${help.guide} is a heading in the user guide`);
    }
    assert.equal(deviceHelp('kasa').kind, 'Kasa plug');
    assert.equal(deviceHelp(null).guide, 'troubleshooting');
  });
});
