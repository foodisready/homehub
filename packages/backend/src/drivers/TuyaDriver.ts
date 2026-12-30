import * as dgram   from 'dgram';
import * as net     from 'net';
import * as crypto  from 'crypto';
import { DeviceDriver, DiscoveredDevice, EnergyMetrics } from './DeviceDriver';
import { logger } from '../logger';
import { searchNetworks } from '../discovery/networks';

/** HomeHub's own /24s plus any other networks added in Settings, e.g. ["192.168.0", "192.168.1"]. */
const localSubnets = searchNetworks;

/** Check if TCP port 6668 is open on an IP within timeoutMs. */
function probeTuyaPort(ip: string, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const sock = new net.Socket();
    const done = (result: boolean) => { sock.destroy(); resolve(result); };
    sock.setTimeout(timeoutMs);
    sock.once('connect', () => done(true));
    sock.once('timeout', () => done(false));
    sock.once('error',   () => done(false));
    sock.connect(6668, ip);
  });
}

// Well-known AES key used for Tuya v3.3+ UDP broadcast encryption
const BROADCAST_KEY = Buffer.from('yGAdlopoPVldABfn');

interface TuyaConfig {
  deviceId: string;
  key:      string;
  version?: string;  // '3.1' | '3.3' | '3.4'
}

function tryParsePayload(buf: Buffer): any | null {
  // Attempt 1: plain JSON
  try {
    return JSON.parse(buf.toString('utf8').replace(/\0+$/, ''));
  } catch {}

  // Attempt 2: AES-128-ECB decrypt with known broadcast key (v3.3+)
  try {
    const decipher = crypto.createDecipheriv('aes-128-ecb', BROADCAST_KEY, null);
    decipher.setAutoPadding(false);
    const dec = Buffer.concat([decipher.update(buf), decipher.final()]);
    return JSON.parse(dec.toString('utf8').replace(/\0+$/, ''));
  } catch {}

  return null;
}

/** Parse a raw Tuya UDP broadcast packet and return device info, or null. */
function extractPacket(buf: Buffer): any | null {
  if (buf.length < 20) return null;

  const magic = buf.readUInt32BE(0);
  if (magic === 0x000055AA) {
    // Standard Tuya packet: 16-byte header + payload + 4-byte CRC + 4-byte suffix
    const dataLen = buf.readUInt32BE(12);
    const payloadEnd = Math.min(16 + dataLen - 4, buf.length - 4);
    if (payloadEnd <= 16) return null;
    return tryParsePayload(buf.slice(16, payloadEnd));
  }

  // Non-standard — try parsing the whole buffer as-is
  return tryParsePayload(buf);
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const TuyAPI = require('tuyapi');

/** Create a TuyAPI device instance with a no-op error handler to prevent unhandled error events crashing the process. */
function makeTuyaDevice(deviceId: string, key: string, ip: string, version: string): any {
  const device = new TuyAPI({ id: deviceId, key, ip, issueGetOnConnect: false, version });
  device.on('error', () => {}); // suppress async ECONNRESET / socket errors
  return device;
}

/**
 * A Tuya plug takes one local connection at a time, so a switch can find it busy for a moment:
 * another HomeHub checking it, or the Smart Life app. A healthy connection takes well under a
 * second, so the first try gives up after 2 s and, after a short wait, a second try gets 3 s:
 * about as long as one failure took before.
 */
export const TUYA_TRIES = [{ connectS: 2 }, { connectS: 3 }];
export const TUYA_RETRY_WAIT_MS = 700;

/**
 * How long a connected plug gets to answer a read or a switch. tuyapi's own get() and set() wait for ever: on
 * 2026-12-29 the main valve, back at its address with a new key, took a connection and never answered, and
 * every check after it shared that read (device.cache.ts pollDevice), so HomeHub showed it offline for half an
 * hour until a restart. A healthy plug answers in well under a second. Connecting gets its own limit too
 * (connectS, and a second for the handshake): with a wrong key, a v3.5 plug's handshake never finishes either.
 */
export const TUYA_ANSWER_MS = 3000;

/** The plug's answer, or an error once `ms` have passed without one. */
export function answerWithin<T>(answer: Promise<T>, ms = TUYA_ANSWER_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer after ${ms} ms`)), ms);
  });
  return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}

/**
 * Closes a try's connection, finished or not. tuyapi's disconnect() does nothing until the handshake is done,
 * so a try that ran out of time mid-handshake would leave its socket open, and a plug takes one connection at
 * a time: it would stay busy for the next check.
 */
export function closeTuya(device: { disconnect(): void; client?: { destroy(): void } }): void {
  try { device.disconnect(); } catch {}
  try { device.client?.destroy(); } catch {}
}

export async function withTuyaRetry<T>(
  attempt: (connectS: number) => Promise<T>,
  wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
): Promise<T> {
  let last: unknown;
  for (const [i, t] of TUYA_TRIES.entries()) {
    if (i) await wait(TUYA_RETRY_WAIT_MS);
    try {
      return await attempt(t.connectS);
    } catch (err) {
      last = err;
    }
  }
  throw last;
}

export class TuyaDriver implements DeviceDriver {
  readonly type = 'tuya';

  async setPower(ip: string, on: boolean, config?: Record<string, unknown>): Promise<void> {
    const { deviceId, key, version = '3.3' } = (config ?? {}) as unknown as TuyaConfig;
    if (!deviceId || !key) throw new Error('Tuya device requires deviceId and key in driver_config');

    // Slow or retried switches are logged: a voice command once waited 6 s on a Tuya lamp (2026-11-21),
    // and nothing said why.
    const t0 = Date.now();
    const failed: string[] = [];
    try {
      await withTuyaRetry(async (connectS) => {
        const device = makeTuyaDevice(deviceId, key, ip, version);
        device._connectTimeout = connectS;   // tuyapi's own wait is 5 s
        const t = Date.now();
        try {
          await answerWithin(device.connect(), connectS * 1000 + 1000);
          await answerWithin(device.set({ dps: '1', set: on }));
        } catch (err) {
          failed.push(`${(err as Error).message} after ${Date.now() - t} ms`);
          throw err;
        } finally {
          closeTuya(device);
        }
      });
    } finally {
      const ms = Date.now() - t0;
      if (failed.length || ms > 2000) logger.warn({ ip, ms, failed }, 'Tuya switch was slow');
    }
  }

  async getPower(ip: string, config?: Record<string, unknown>): Promise<boolean> {
    const { deviceId, key, version = '3.3' } = (config ?? {}) as unknown as TuyaConfig;
    if (!deviceId || !key) throw new Error('Tuya device requires deviceId and key in driver_config');

    // Tried twice, as a switch is: one busy moment (the Smart Life app, a switch in flight) otherwise shows
    // the plug offline until the next check, 5 minutes on. Ethan's lamp missed one right after an update
    // and answered every read by hand (2026-12-10).
    return withTuyaRetry(async (connectS) => {
      const device = makeTuyaDevice(deviceId, key, ip, version);
      device._connectTimeout = connectS;
      try {
        await answerWithin(device.connect(), connectS * 1000 + 1000);
        const status = await answerWithin(device.get({ dps: '1' }));
        return status === true || status === 'true' || status === 1;
      } finally {
        closeTuya(device);
      }
    });
  }

  async getEnergy(): Promise<EnergyMetrics | null> {
    // Most Tuya plugs don't expose energy via the local API
    return null;
  }

  async probe(ip: string, config?: Record<string, unknown>): Promise<Omit<DiscoveredDevice, 'driverType'> | null> {
    const { deviceId, key, version = '3.3' } = (config ?? {}) as unknown as TuyaConfig;
    if (!deviceId || !key) return null;

    try {
      const device = makeTuyaDevice(deviceId, key, ip, version);
      await device.connect();
      try { device.disconnect(); } catch {}
      return {
        ip,
        alias:        ip,                // Local protocol doesn't expose device name
        model:        'Tuya Smart Plug',
        hasEmeter:    false,
        driverConfig: { deviceId, key, version },
      };
    } catch {
      return null;
    }
  }

  async discover(udpTimeoutMs = 3000): Promise<DiscoveredDevice[]> {
    const found = new Map<string, DiscoveredDevice>(); // keyed by IP

    // ── 1. UDP broadcast (catches devices that recently joined the network) ──
    await new Promise<void>((resolve) => {
      const sockets: dgram.Socket[] = [];
      const finish = () => {
        clearTimeout(timer);
        sockets.forEach((s) => { try { s.close(); } catch {} });
        resolve();
      };
      // eslint-disable-next-line prefer-const
      let timer = setTimeout(finish, udpTimeoutMs);

      const onMessage = (msg: Buffer) => {
        const data = extractPacket(msg);
        if (!data?.gwId || !data?.ip) return;
        if (found.has(data.ip)) return;
        logger.debug({ gwId: data.gwId, ip: data.ip, version: data.version }, 'Discovered Tuya device via UDP');
        found.set(data.ip, {
          ip:          data.ip,
          alias:       data.ip,
          model:       'Tuya Smart Plug',
          hasEmeter:   false,
          driverType:  'tuya',
          driverConfig: { deviceId: data.gwId, version: data.version ?? '3.3' },
        });
      };

      for (const port of [6666, 6667]) {
        try {
          const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
          sockets.push(sock);
          sock.on('message', onMessage);
          sock.on('error', () => {});
          sock.bind(port);
        } catch {}
      }
    });

    // ── 2. TCP port-6668 subnet scan (catches already-paired devices) ──
    const subnets = localSubnets();
    if (!subnets.length) {
      logger.warn('Tuya scan: no non-loopback IPv4 interfaces found');
      return Array.from(found.values());
    }

    logger.info({ subnets }, 'Tuya TCP port-6668 subnet scan started');

    await Promise.allSettled(
      subnets.flatMap((prefix) =>
        Array.from({ length: 254 }, (_, i) => i + 1).map(async (host) => {
          const ip = `${prefix}.${host}`;
          if (found.has(ip)) return; // already found via UDP
          const open = await probeTuyaPort(ip, 1000);
          if (!open) return;
          logger.debug({ ip }, 'Tuya device found via TCP scan (key required)');
          found.set(ip, {
            ip,
            alias:       ip,
            model:       'Tuya Smart Plug',
            hasEmeter:   false,
            driverType:  'tuya',
            driverConfig: { version: '3.3' }, // deviceId + key must be supplied by user
          });
        })
      )
    );

    logger.info({ count: found.size }, 'Tuya scan complete');
    return Array.from(found.values());
  }
}
