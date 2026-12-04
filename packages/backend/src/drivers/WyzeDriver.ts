import type { DeviceDriver, DiscoveredDevice, EnergyMetrics } from './DeviceDriver';
import * as bridge from '../cameras/bridge';
import * as cloud from '../cameras/wyze-cloud';
import { cameraDevices, liveCameras, reconnect, type CameraDevice } from '../cameras/watch';
import { logger } from '../logger';

/**
 * Wyze cameras: video through the camera bridge, on/off through the Wyze
 * cloud. driver_config is { cam: "<bridge name>" }.
 *
 * "On" means the camera is watching; "off" pauses it with Wyze's own power
 * switch, which stops it streaming, recording and detecting motion (a Pan
 * also tucks its lens away). It stays on Wi-Fi, so it can be resumed.
 *
 * A camera the bridge doesn't know reads as offline. Asking Wyze whether a
 * camera is on is slow and rate-limited, so the answer is cached for a few
 * minutes; a switch from HomeHub updates the cache at once.
 */

const LIST_CACHE_MS = 10_000;
/**
 * A resumed camera takes a while to come back: about 10 seconds for a fixed
 * camera, up to a minute or more for a Pan, which unfolds its lens and starts
 * up again. The bridge's connection to it died when it was paused, so after
 * the first wait HomeHub asks for a picture, and has the bridge connect
 * afresh whenever none comes, every few seconds for up to two minutes. A
 * camera that sends a picture (one that was already on, say) is left alone.
 * Before, a camera that wasn't ready at a single reconnect stayed without a
 * picture until the camera watch's next repair.
 */
const RECONNECT_AFTER_RESUME_MS = Number(process.env.WYZE_RECONNECT_AFTER_MS) || 8_000;
const RECONNECT_EVERY_MS = Number(process.env.WYZE_RECONNECT_EVERY_MS) || 6_000;
const RECONNECT_FOR_MS = Number(process.env.WYZE_RECONNECT_FOR_MS) || 120_000;
/** The reconnect running for each camera; a newer resume or a pause replaces or ends it. */
const reconnecting = new Map<string, symbol>();
const POWER_CACHE_MS = 5 * 60 * 1000;
let listCache: { at: number; cameras: Promise<bridge.BridgeCamera[]> } | null = null;
const powerCache = new Map<string, { on: boolean; at: number }>();

export function cameraName(config?: Record<string, unknown>): string {
  const cam = config?.cam;
  if (typeof cam !== 'string' || !cam) throw new Error('This camera has no bridge name; add it again from Cameras');
  return cam;
}

/** For tests and after a Wyze sign-in. */
export function clearPowerCache(): void {
  listCache = null;
  powerCache.clear();
}

function cameras(): Promise<bridge.BridgeCamera[]> {
  if (!listCache || Date.now() - listCache.at > LIST_CACHE_MS) {
    const pending = liveCameras();
    listCache = { at: Date.now(), cameras: pending };
    pending.catch(() => { if (listCache?.cameras === pending) listCache = null; });
  }
  return listCache.cameras;
}

async function find(cam: string): Promise<bridge.BridgeCamera & { mac: string; model: string }> {
  const found = (await cameras()).find((c) => c.id === cam);
  if (!found) throw new Error('The camera bridge doesn\'t have this camera');
  if (!found.mac || !found.model) throw new Error('The camera bridge doesn\'t know this camera\'s hardware address');
  return found as bridge.BridgeCamera & { mac: string; model: string };
}

export class WyzeDriver implements DeviceDriver {
  readonly type = 'wyze';
  /** Wyze takes a few seconds to apply a power change. */
  readonly confirmAfterMs = 8000;

  async setPower(_ip: string, on: boolean, config?: Record<string, unknown>): Promise<void> {
    const name = cameraName(config);
    const cam = await find(name);
    await cloud.setCameraPower(cam, on);
    powerCache.set(name, { on, at: Date.now() });
    // go2rtc can stay stuck on the connection that died when the camera went off.
    if (on) void bringBack(cameraDevices().find((d) => d.cam === name) ?? { id: 0, alias: cam.name, cam: name, mac: cam.mac });
    else reconnecting.delete(name);
  }

  async getPower(_ip: string, config?: Record<string, unknown>): Promise<boolean> {
    const name = cameraName(config);
    const cam = await find(name);
    const cached = powerCache.get(name);
    if (cached && Date.now() - cached.at < POWER_CACHE_MS) return cached.on;
    try {
      const on = await cloud.getCameraPower(cam);
      powerCache.set(name, { on, at: Date.now() });
      return on;
    } catch (err) {
      // Wyze unreachable or not signed in: the bridge having the camera is the best answer there is.
      if (cached) return cached.on;
      bridge.logBridgeError(err, `Couldn't ask Wyze whether ${cam.name} is on`);
      return cam.enabled;
    }
  }

  async getEnergy(): Promise<EnergyMetrics | null> {
    return null;
  }

  /** Accepts a camera's IP address or its bridge name. */
  async probe(ipOrName: string): Promise<Omit<DiscoveredDevice, 'driverType'> | null> {
    const list = await bridge.listCameras().catch(() => []);
    const cam = list.find((c) => c.ip === ipOrName || c.id === ipOrName);
    return cam ? toDiscovered(cam) : null;
  }

  /** The cameras on the Wyze account, wherever they are on the network. */
  async discover(): Promise<DiscoveredDevice[]> {
    if ((await bridge.getState()).state !== 'ready') return [];
    return (await bridge.listCameras()).map((c) => ({ ...toDiscovered(c), driverType: this.type }));
  }
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms).unref());

/** Reconnects a resumed camera on the bridge until it sends a picture. See RECONNECT_AFTER_RESUME_MS. */
async function bringBack(device: CameraDevice): Promise<void> {
  const { cam: name, alias: label } = device;
  const mine = Symbol(name);
  reconnecting.set(name, mine);
  const still = () => reconnecting.get(name) === mine;
  const until = Date.now() + RECONNECT_FOR_MS;
  await wait(RECONNECT_AFTER_RESUME_MS);
  try {
    for (let restarts = 0; still(); restarts++) {
      // A picture means it's back (or never went away, if it was already on): leave the connection be.
      if (await bridge.snapshot(name, 2).then(() => true, () => false)) {
        if (restarts > 0) logger.info({ cam: name, restarts }, `${label} is back after resuming`);
        return;
      }
      if (!still()) return;
      if (Date.now() >= until) {
        logger.warn({ cam: name, restarts }, `${label} sent no picture within ${Math.round(RECONNECT_FOR_MS / 1000)} s of resuming`);
        return;
      }
      try {
        await reconnect(device);
      } catch (err) {
        bridge.logBridgeError(err, `Couldn't reconnect ${label} after resuming it`);
      }
      await wait(RECONNECT_EVERY_MS);
    }
  } finally {
    if (still()) reconnecting.delete(name);
  }
}

function toDiscovered(cam: bridge.BridgeCamera): Omit<DiscoveredDevice, 'driverType'> {
  return {
    // devices.ip must be unique; a camera the bridge hasn't seen on the network yet gets a placeholder.
    ip: cam.ip ?? `wyze:${cam.id}`,
    alias: cam.name,
    model: cam.modelName ?? cam.model ?? 'Wyze camera',
    hasEmeter: false,
    driverConfig: { cam: cam.id },
    ...(cam.mac ? { mac: cam.mac } : {}),
  };
}
