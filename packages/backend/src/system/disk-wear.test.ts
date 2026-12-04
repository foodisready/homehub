/**
 * The disk wear line on the Health page, from a fake /proc and /sys made to match the temp folder's disk.
 */
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readDiskWear, wearText, wholeDisk } from './disk-wear';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-disk-wear-'));
const DAY = 86400;

/** A fake computer: the temp folder's partition on `disk`, with this many bytes written and seconds running. */
function fake(name: string, disk: string, written: number, uptime: number, opts: { size?: number; type?: string } = {}) {
  const root = fs.mkdtempSync(path.join(TMP, 'c-'));
  const dev = fs.statSync(TMP).dev;
  const major = (dev >> 8) & 0xfff;
  const minor = (dev & 0xff) | ((dev >> 12) & 0xfff00);
  const row = (maj: number, min: number, n: string, sectors: number) => `  ${maj}  ${min} ${n} 1 0 2 3 4 5 ${sectors} 7 0 9 10`;
  fs.mkdirSync(path.join(root, 'proc'));
  fs.writeFileSync(path.join(root, 'proc', 'diskstats'), [
    row(7, 0, 'loop0', 999999999),
    row(major, minor === 0 ? 1 : 0, disk, written / 512),
    row(major, minor, name, 1),
  ].join('\n') + '\n');
  fs.writeFileSync(path.join(root, 'proc', 'uptime'), `${uptime} 12345.6\n`);
  fs.mkdirSync(path.join(root, 'sys', 'block', disk, 'device'), { recursive: true });
  if (opts.size) fs.writeFileSync(path.join(root, 'sys', 'block', disk, 'size'), `${opts.size / 512}\n`);
  if (opts.type) fs.writeFileSync(path.join(root, 'sys', 'block', disk, 'device', 'type'), `${opts.type}\n`);
  return readDiskWear(TMP, path.join(root, 'proc'), path.join(root, 'sys'));
}

describe('disk wear', () => {
  after(() => fs.rmSync(TMP, { recursive: true, force: true }));

  it('finds the whole disk a partition is on', () => {
    assert.equal(wholeDisk('mmcblk0p2'), 'mmcblk0');
    assert.equal(wholeDisk('nvme0n1p2'), 'nvme0n1');
    assert.equal(wholeDisk('sda1'), 'sda');
    assert.equal(wholeDisk('mmcblk0'), 'mmcblk0');
  });

  it('on the HomeHub box: 262 GB in 23 days on a 128 GB SD card is about 9 years', () => {
    const w = fake('mmcblk0p2', 'mmcblk0', 262e9, 23.27 * DAY, { size: 128.2e9, type: 'SD' });
    assert.ok(w);
    assert.equal(w.disk, 'mmcblk0');
    assert.equal(w.sd, true);
    assert.ok(Math.abs(w.perDay! - 11.26e9) < 0.05e9, String(w.perDay));
    const t = wearText(w);
    assert.equal(t.level, 'ok');
    assert.match(t.detail, /^About 11 GB written a day \(since the computer started 23 days ago\)\. A 128 GB SD card like this one lasts roughly 9 years/);
  });

  it('warns when an SD card would wear out within two years', () => {
    const t = wearText(fake('mmcblk0p2', 'mmcblk0', 300e9, 2 * DAY, { size: 32e9, type: 'SD' })!);
    assert.equal(t.level, 'warn');
    assert.match(t.detail, /may wear out within a year/);
    assert.match(t.detail, /SSD/);
  });

  it('only measures an SSD, and waits a day before saying a rate', () => {
    const ssd = fake('nvme0n1p2', 'nvme0n1', 50e9, 5 * DAY, { size: 256e9 });
    assert.equal(ssd!.sd, false);
    assert.deepEqual(wearText(ssd!), { level: 'ok', detail: 'About 10 GB written a day (since the computer started 5 days ago).' });
    const fresh = wearText(fake('mmcblk0p2', 'mmcblk0', 5e9, 3 * 3600, { size: 128e9, type: 'SD' })!);
    assert.equal(fresh.level, 'info');
    assert.match(fresh.detail, /needs a day of running, and the computer started 3 hours ago/);
  });

  it('says nothing where it can’t tell, such as on a Mac', () => {
    assert.equal(readDiskWear(TMP, path.join(TMP, 'no-proc'), path.join(TMP, 'no-sys')), null);
  });
});
