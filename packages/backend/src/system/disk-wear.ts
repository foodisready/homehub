import fs from 'fs';
import path from 'path';

/**
 * How much HomeHub's disk is written to, and on an SD card, about how long a card like it lasts at that
 * rate. Flash wears out with writing, and frequent updates rewrite the images, so this shows whether
 * that matters (2026-12-03: about 11 GB a day on a 128 GB card, most of it HomeHub running, not updates).
 *
 * Linux only: from /proc/diskstats, which counts since the computer started, and /proc/uptime. Inside a
 * container both show the whole computer.
 */

/** A card is cautiously good for this many times its size in writes. Cards don't say; 40–100 TB is typical for 128 GB. */
export const SD_WRITES_PER_GB = 300;
/** Less running time than this and a day's rate isn't known yet. */
const MIN_UPTIME_S = 24 * 3600;

export interface DiskWear {
  disk: string;
  sd: boolean;
  /** Bytes the disk holds. */
  size: number | null;
  /** Bytes written a day, on average since the computer started. */
  perDay: number | null;
  /** Days since the computer started. */
  days: number;
  /** For an SD card, about how many years a new card like it lasts at this rate. */
  years: number | null;
}

/** The whole disk a partition is on: mmcblk0p2 → mmcblk0, nvme0n1p2 → nvme0n1, sda1 → sda. */
export function wholeDisk(name: string): string {
  if (/^(mmcblk\d+|nvme\d+n\d+)p\d+$/.test(name)) return name.replace(/p\d+$/, '');
  if (/^(sd|vd|hd)[a-z]+\d+$/.test(name)) return name.replace(/\d+$/, '');
  return name;
}

/** The disk HomeHub's data is on, its writes, and what that means for an SD card. Null when it can't tell. */
export function readDiskWear(dataDir: string, procRoot = '/proc', sysRoot = '/sys'): DiskWear | null {
  try {
    const dev = fs.statSync(dataDir).dev;
    // Linux packs the device number: major in bits 8–19, minor in bits 0–7 and 20–31.
    const major = (dev >> 8) & 0xfff;
    const minor = (dev & 0xff) | ((dev >> 12) & 0xfff00);
    const lines = fs.readFileSync(path.join(procRoot, 'diskstats'), 'utf8').split('\n').map((l) => l.trim().split(/\s+/));
    const part = lines.find((f) => Number(f[0]) === major && Number(f[1]) === minor);
    if (!part) return null;
    const disk = wholeDisk(part[2]);
    const row = lines.find((f) => f[2] === disk);
    // Field 10: sectors written, always 512 bytes each in this file.
    const written = row ? Number(row[9]) * 512 : NaN;
    const uptime = Number(fs.readFileSync(path.join(procRoot, 'uptime'), 'utf8').split(/\s+/)[0]);
    if (!Number.isFinite(written) || !Number.isFinite(uptime) || uptime <= 0) return null;
    const read = (f: string) => { try { return fs.readFileSync(path.join(sysRoot, 'block', disk, f), 'utf8').trim(); } catch { return null; } };
    const sectors = Number(read('size'));
    const size = Number.isFinite(sectors) && sectors > 0 ? sectors * 512 : null;
    const sd = read('device/type') === 'SD' || (/^mmcblk\d+$/.test(disk) && read('device/type') !== 'MMC');
    const perDay = uptime >= MIN_UPTIME_S ? written / (uptime / 86400) : null;
    const years = sd && size && perDay ? (size / 1e9) * SD_WRITES_PER_GB * 1e9 / (perDay * 365) : null;
    return { disk, sd, size, perDay, days: uptime / 86400, years };
  } catch {
    return null;
  }
}

const gb = (n: number) => (n >= 10e9 ? `${Math.round(n / 1e9)} GB` : n >= 1e9 ? `${Math.round(n / 1e8) / 10} GB` : `${Math.round(n / 1e6)} MB`);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** The line for the Health page: ok, or a warning when an SD card would wear out within two years. */
export function wearText(w: DiskWear): { level: 'ok' | 'info' | 'warn'; detail: string } {
  const what = w.sd ? `${w.size ? `${gb(w.size)} ` : ''}SD card` : 'disk';
  if (w.perDay === null) {
    return { level: 'info', detail: `Measuring how much is written to the ${what}: it needs a day of running, and the computer started ${w.days < 1 / 24 ? 'just now' : `${plural(Math.max(1, Math.round(w.days * 24)), 'hour')} ago`}.` };
  }
  const since = `since the computer started ${plural(Math.max(1, Math.round(w.days)), 'day')} ago`;
  const rate = `About ${gb(w.perDay)} written a day (${since})`;
  if (!w.sd || w.years === null) return { level: 'ok', detail: `${rate}.` };
  const y = Math.floor(w.years);
  if (w.years < 2) {
    return { level: 'warn', detail: `${rate}. At that rate a ${what} like this one may wear out within ${w.years < 1 ? 'a year' : '2 years'}. Keep a recent backup, and think about moving HomeHub to an SSD.` };
  }
  return { level: 'ok', detail: `${rate}. A ${what} like this one lasts roughly ${y >= 20 ? 'over 20' : y} years at that rate. Updates are a small part of it. An SSD lasts far longer.` };
}
