import crypto from 'crypto';
import { Environment, Logger, LogLevel, ServerNode, Endpoint, Seconds, StorageService, VendorId } from '@matter/main';
import { DeviceCommissioner, FabricManager } from '@matter/main/protocol';
import { AggregatorEndpoint } from '@matter/main/endpoints';
import { OnOffLightDevice, OnOffPlugInUnitDevice } from '@matter/main/devices';
import { AdministratorCommissioningServer, BridgedDeviceBasicInformationServer, OnOffServer } from '@matter/main/behaviors';
import { Status, StatusResponseError } from '@matter/main/types';
import { SqliteStorageDriver } from '../storage';
import { getDb } from '../../db';
import { logger } from '../../logger';
import { getAllCachedStates } from '../../kasa/device.cache';
import { applyPower, assistantMaySwitch, type PowerDevice } from '../../devices/power';
import { withActivity } from '../../activity/activity';
import { onDeviceChange } from '../../socket';
import { appName, labelFor, sharedDevices, sharingOn, type ShareKind } from './shared';

/**
 * HomeHub as a Matter bridge: one accessory in Apple Home, Google Home or Alexa, with each shared
 * device behind it. A command from one of them switches the device the way the dashboard does
 * (applyPower), and a change anywhere else is reported back. Separate from the Matter controller
 * (../controller.ts), which is HomeHub using other Matter devices: its own node, storage and port.
 */

const NODE_ID = 'homehub-bridge';
const SETTINGS_KEY = 'matter_bridge';
/** 5540 is Matter's usual port; the controller may hold it, so the bridge uses the next. */
const PORT = Number(process.env.MATTER_BRIDGE_PORT) || 5541;
/** How long "Add another app" keeps the code working. */
export const WINDOW_SECONDS = 15 * 60;

interface Saved { enabled: boolean; passcode: number; discriminator: number; serial: string }

/** Passcodes the Matter spec forbids: all one digit, 12345678 and 87654321. */
const BAD_PASSCODES = new Set([0, 11111111, 22222222, 33333333, 44444444, 55555555, 66666666, 77777777, 88888888, 99999999, 12345678, 87654321]);

function saved(): Saved {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(SETTINGS_KEY) as { value: string } | undefined;
  try {
    const v = row ? JSON.parse(row.value) : null;
    if (v && typeof v.passcode === 'number' && typeof v.discriminator === 'number' && typeof v.serial === 'string') return { ...v, enabled: !!v.enabled };
  } catch { /* made again below */ }
  let passcode: number;
  do passcode = crypto.randomInt(1, 99999999); while (BAD_PASSCODES.has(passcode));
  const fresh = { enabled: false, passcode, discriminator: crypto.randomInt(0, 4096), serial: crypto.randomBytes(8).toString('hex') };
  save(fresh);
  return fresh;
}

function save(s: Saved): void {
  getDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value')
    .run(SETTINGS_KEY, JSON.stringify(s));
}

export const bridgeEnabled = (): boolean => saved().enabled;

/**
 * The parts of matter.js's ServerNode and Endpoint used here. Its own types don't resolve fully under
 * this project's "node" module resolution (see controller.ts), so they're stated here.
 */
interface Fabric { fabricIndex: number; rootVendorId: number; label: string }
interface BridgeNode {
  state: {
    commissioning: { commissioned: boolean; fabrics: Record<number, Fabric>; pairingCodes: { qrPairingCode: string; manualPairingCode: string } };
  };
  env: { get<T>(type: abstract new (...args: never[]) => T): T };
  add(endpoint: Endpoint): Promise<void>;
  start(): Promise<void>;
  close(): Promise<void>;
}
interface BridgeEndpoint { set(values: object): Promise<void>; delete(): Promise<void> }

let node: BridgeNode | null = null;
let aggregator: BridgeNode | null = null;
let starting: Promise<void> | null = null;
let unlisten: (() => void) | null = null;
let resyncTimer: ReturnType<typeof setInterval> | null = null;
/** Each shared device's endpoint, with what it was made as. */
const endpoints = new Map<number, { endpoint: BridgeEndpoint; kind: ShareKind; label: string }>();
let lastError: string | null = null;

/** The node's id for a device's endpoint. */
const endpointId = (deviceId: number) => `device-${deviceId}`;

/** A command from Apple Home, Google Home or Alexa. */
async function command(endpointName: string, on: boolean, fabricIndex: number | undefined): Promise<void> {
  const deviceId = Number(endpointName.replace('device-', ''));
  const device = getDb().prepare('SELECT * FROM devices WHERE id = ?').get(deviceId) as (PowerDevice & { matter_share: number }) | undefined;
  // Checked again here: a device made protected, or unticked, after it was shared isn't switched.
  if (!device || !device.matter_share || !sharedDevices().some((d) => d.id === deviceId) || !assistantMaySwitch(device, on)) {
    throw new StatusResponseError('HomeHub does not share this device', Status.UnsupportedAccess);
  }
  const fabric = fabricIndex === undefined ? undefined : node?.state.commissioning.fabrics[fabricIndex];
  const detail = appName(fabric?.rootVendorId, fabric?.label);
  try {
    await withActivity({ source: 'linked', detail }, () => applyPower(device, on));
  } catch (err) {
    logger.warn({ deviceId, on, app: detail, err: String((err as Error)?.message ?? err) }, 'Matter bridge: could not switch device');
    throw new StatusResponseError('Device unreachable', Status.Failure);
  }
}

/** On/off that switches the real device before saying it did. */
class HomeHubOnOff extends OnOffServer {
  override async on() {
    await command(this.endpoint.id, true, (this.context as { fabric?: number }).fabric);
    await super.on();
  }
  override async off() {
    await command(this.endpoint.id, false, (this.context as { fabric?: number }).fabric);
    await super.off();
  }
  override async toggle() {
    if (this.state.onOff) await this.off(); else await this.on();
  }
}

const LightType = OnOffLightDevice.with(BridgedDeviceBasicInformationServer, HomeHubOnOff);
const PlugType = OnOffPlugInUnitDevice.with(BridgedDeviceBasicInformationServer, HomeHubOnOff);

function environment(): Environment {
  const env = Environment.default;
  if (!process.env.MATTER_LOG_LEVEL) Logger.level = LogLevel.WARN;
  // HomeHub handles SIGTERM itself (see controller.ts).
  env.vars.set('runtime.signals', false);
  const storage = env.get(StorageService);
  if (storage.configuredDriver !== SqliteStorageDriver.id) {
    storage.registerDriver({
      id: SqliteStorageDriver.id,
      create: (namespace) => {
        const driver = new SqliteStorageDriver(typeof namespace === 'string' ? namespace : namespace.namespace);
        driver.initialize();
        return driver;
      },
    });
    storage.configuredDriver = SqliteStorageDriver.id;
  }
  return env;
}

async function startNode(): Promise<void> {
  const s = saved();
  // The basic window lets "Add another app" reuse the same code.
  const Root = ServerNode.RootEndpoint.with((AdministratorCommissioningServer as unknown as { with(f: string): typeof AdministratorCommissioningServer }).with('Basic'));
  const n = await ServerNode.create(Root, {
    id: NODE_ID,
    environment: environment(),
    network: { port: PORT },
    commissioning: { passcode: s.passcode, discriminator: s.discriminator },
    productDescription: { name: 'HomeHub', deviceType: AggregatorEndpoint.deviceType },
    basicInformation: {
      vendorName: 'HomeHub',
      vendorId: VendorId(0xfff1),   // the Matter test vendor: HomeHub isn't certified, so apps call it "uncertified"
      productName: 'HomeHub',
      productId: 0x8000,
      nodeLabel: 'HomeHub',
      serialNumber: s.serial,
      uniqueId: s.serial,
      hardwareVersion: 1,
      softwareVersion: 1,
    },
  });
  const agg = new Endpoint(AggregatorEndpoint, { id: 'devices' });
  node = n as unknown as BridgeNode;
  await node.add(agg);
  aggregator = agg as unknown as BridgeNode;
  await sync();
  await node.start();
  unlisten = onDeviceChange((deviceId, change) => {
    const e = endpoints.get(deviceId);
    if (!e) return;
    if (change.state !== undefined) e.endpoint.set({ onOff: { onOff: change.state } }).catch(() => undefined);
    if (change.online !== undefined) e.endpoint.set({ bridgedDeviceBasicInformation: { reachable: change.online } }).catch(() => undefined);
  });
  resyncTimer = setInterval(() => { sync().catch(() => undefined); }, 60_000);
  resyncTimer.unref();
  logger.info({ port: PORT, devices: endpoints.size, paired: node.state.commissioning.commissioned }, 'Matter bridge started');
}

let syncing: Promise<void> = Promise.resolve();

/**
 * Makes the bridge's devices match what's ticked: adds, removes, renames, and remakes one whose kind
 * changed. One at a time. Also every minute, which picks up a device renamed or deleted in HomeHub.
 */
export function sync(): Promise<void> {
  syncing = syncing.then(syncNow, syncNow);
  return syncing;
}

async function syncNow(): Promise<void> {
  if (!aggregator) return;
  const want = new Map(sharedDevices().map((d) => [d.id, d]));
  for (const [id, e] of endpoints) {
    const d = want.get(id);
    if (!d || d.kind !== e.kind) {
      await e.endpoint.delete().catch((err) => logger.warn({ id, err: String(err) }, 'Matter bridge: could not remove device'));
      endpoints.delete(id);
    }
  }
  const cache = getAllCachedStates();
  for (const d of want.values()) {
    const label = labelFor(d.alias);
    const now = cache.get(d.id);
    const existing = endpoints.get(d.id);
    if (existing) {
      if (existing.label !== label) {
        await existing.endpoint.set({ bridgedDeviceBasicInformation: { nodeLabel: label } }).catch(() => undefined);
        existing.label = label;
      }
      continue;
    }
    const endpoint = new Endpoint(d.kind === 'light' ? LightType : PlugType, {
      id: endpointId(d.id),
      bridgedDeviceBasicInformation: {
        nodeLabel: label,
        productName: d.kind === 'light' ? 'HomeHub light' : 'HomeHub plug',
        uniqueId: `homehub-${d.id}`,
        reachable: now?.online ?? true,
      },
      onOff: { onOff: now?.state ?? false },
    });
    await aggregator.add(endpoint);
    endpoints.set(d.id, { endpoint: endpoint as unknown as BridgeEndpoint, kind: d.kind, label });
  }
}

/** At startup, and when turned on: start if sharing is on. Never throws; a failure shows on Settings and Health. */
export function startBridge(): Promise<void> {
  if (!sharingOn()) return Promise.resolve();   // off, or this is a backup HomeHub
  if (node) return Promise.resolve();
  starting ??= startNode()
    .then(() => { lastError = null; })
    .catch(async (err) => {
      lastError = String((err as Error)?.message ?? err);
      logger.error({ err }, 'Matter bridge failed to start');
      await stopNode();
    })
    .finally(() => { starting = null; });
  return starting;
}

async function stopNode(): Promise<void> {
  unlisten?.();
  unlisten = null;
  if (resyncTimer) clearInterval(resyncTimer);
  resyncTimer = null;
  await syncing.catch(() => undefined);
  const n = node;
  node = null;
  aggregator = null;
  endpoints.clear();
  if (n) await n.close().catch(() => undefined);
}

/** On shutdown. Keeps the pairings. */
export async function stopBridge(): Promise<void> {
  await starting?.catch(() => undefined);
  await stopNode();
}

/** Turns sharing on or off. Off stops the bridge; the apps show its devices as not responding until it's on again. */
export async function setBridgeEnabled(on: boolean): Promise<void> {
  save({ ...saved(), enabled: on });
  if (on) await startBridge(); else await stopBridge();
}

export interface ConnectedApp { index: number; name: string }

export interface BridgeStatus {
  enabled: boolean;
  running: boolean;
  error: string | null;
  /** The QR code's text and the 11-digit code. Only while an app can pair: never paired, or "Add another app". */
  pairing: { qr: string; manual: string } | null;
  apps: ConnectedApp[];
  port: number;
}

export function bridgeStatus(): BridgeStatus {
  const s = saved();
  const c = node?.state.commissioning;
  const apps = c ? Object.values(c.fabrics).map((f) => ({ index: Number(f.fabricIndex), name: appName(f.rootVendorId, f.label) })) : [];
  const window = node ? node.env.get(DeviceCommissioner).windowStatus : 0;
  const open = !!c && (!c.commissioned || window !== 0);
  return {
    enabled: s.enabled,
    running: !!node,
    error: lastError,
    pairing: open && c ? { qr: c.pairingCodes.qrPairingCode, manual: c.pairingCodes.manualPairingCode } : null,
    apps,
    port: PORT,
  };
}

/** "Add another app": the same code works again for 15 minutes. */
export async function openPairing(): Promise<void> {
  if (!node) throw new Error('Sharing is off');
  if (!node.state.commissioning.commissioned) return;   // already pairable
  // Opened by HomeHub itself, not by a paired app, so straight through matter.js's commissioner:
  // the cluster command would want a paired app's session.
  const commissioner = node.env.get(DeviceCommissioner);
  if (commissioner.windowStatus !== 0) return;   // already open
  await commissioner.allowBasicCommissioning({ timeout: Seconds(WINDOW_SECONDS) });
}

/** Disconnects one app. It shows HomeHub's devices as not responding until removed there too. */
export async function removeApp(index: number): Promise<void> {
  if (!node) throw new Error('Sharing is off');
  const fabric = node.env.get(FabricManager).maybeFor(index as never);
  if (!fabric) throw new Error('That app is no longer connected');
  await fabric.leave();
}

/** Forgets every app and makes a new code: for "Start again". Sharing stays as it was. */
export async function resetBridge(): Promise<void> {
  const wasOn = bridgeEnabled();
  await stopBridge();
  getDb().prepare('DELETE FROM matter_storage WHERE namespace = ?').run(NODE_ID);
  getDb().prepare('DELETE FROM settings WHERE key = ?').run(SETTINGS_KEY);
  save({ ...saved(), enabled: wasOn });
  if (wasOn) await startBridge();
}
