/**
 * Sharing with Apple Home, Google Home and Alexa, end to end: HomeHub's own Matter controller plays the
 * other app. It pairs with the bridge from the bridge's code, sees only the shared devices, switches
 * one (which reaches the device's driver and is recorded as from that app), hears a change made in
 * HomeHub, and is refused a device that became protected. Temp DB; the Kasa driver is stood in for.
 * Needs mDNS, so it runs in the backend dev image with the other Matter tests (see CLAUDE.md).
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import type Database from 'better-sqlite3';
import { BasicInformation, BridgedDeviceBasicInformation, OnOff } from '@matter/main/clusters';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-bridge-test-'));

let db: Database.Database;
let bridge: typeof import('./bridge');
let shared: typeof import('./shared');
let service: typeof import('../service');
let controller: typeof import('../controller');
let registry: typeof import('../../drivers/registry');
let power: typeof import('../../devices/power');
const switched: { ip: string; on: boolean }[] = [];
const ids: Record<string, number> = {};

const until = async (check: () => boolean, ms = 10000) => {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error('Timed out');
    await new Promise((r) => setTimeout(r, 50));
  }
};

describe('Sharing with Alexa, Google & Apple Home', { timeout: 120_000 }, () => {
  before(async () => {
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    process.env.MATTER_BRIDGE_PORT = String(5700 + Math.floor(Math.random() * 200));
    db = (await import('../../db')).getDb();
    bridge = await import('./bridge');
    shared = await import('./shared');
    service = await import('../service');
    controller = await import('../controller');
    registry = await import('../../drivers/registry');
    power = await import('../../devices/power');
    const kasa = registry.getDriver('kasa');
    kasa.setPower = async (ip: string, on: boolean) => { switched.push({ ip, on }); };
    const add = (alias: string, driver: string, share: number, extra: { nicknames?: string[]; is_protected?: number } = {}) => {
      ids[alias] = Number(db.prepare('INSERT INTO devices (alias, ip, driver_type, nicknames, matter_share, is_protected) VALUES (?, ?, ?, ?, ?, ?)')
        .run(alias, `10.0.0.${Object.keys(ids).length + 1}`, driver, JSON.stringify(extra.nicknames ?? []), share, extra.is_protected ?? 0).lastInsertRowid);
    };
    add('Kitchen ceiling lights', 'kasa', 1);
    add('Desk fan', 'kasa', 1);
    add('Porch', 'kasa', 0);
    add('Garage Left', 'meross', 1);      // ticked somehow, still never shared
    add('Yoda Cam', 'wyze', 1);
  });

  after(async () => {
    await bridge.stopBridge().catch(() => undefined);
    await controller.stopController().catch(() => undefined);
    db.close();
    fs.rmSync(TMP, { recursive: true, force: true });
  });

  it('decides what may be shared, and what it shows as', () => {
    assert.equal(shared.guessKind('Kitchen ceiling lights'), 'light');
    assert.equal(shared.guessKind('Desk fan'), 'plug');
    assert.equal(shared.guessKind('Oil painting', ['油畫燈']), 'light');
    assert.equal(shared.guessKind('Bếp', ['đèn bếp']), 'light');
    assert.equal(shared.shareBlock({ id: 1, alias: 'Garage Left', driver_type: 'meross', is_protected: 0 }), 'garage');
    assert.equal(shared.shareBlock({ id: 1, alias: 'Yoda Cam', driver_type: 'wyze', is_protected: 0 }), 'camera');
    assert.equal(shared.shareBlock({ id: 1, alias: 'Main water valve', driver_type: 'tuya', is_protected: 0 }), 'protected');
    assert.equal(shared.shareBlock({ id: 1, alias: 'TV', driver_type: 'lgtv', is_protected: 0 }), 'unsupported');
    assert.equal(shared.shareBlock({ id: 1, alias: 'Hallway', driver_type: 'matter', is_protected: 0 }), 'matter');
    assert.deepEqual(shared.sharedDevices().map((d) => [d.alias, d.kind]).sort(), [['Desk fan', 'plug'], ['Kitchen ceiling lights', 'light']]);
    assert.equal(shared.labelFor('Kitchen ceiling lights'), 'Kitchen ceiling lights');
    assert.equal(Buffer.byteLength(shared.labelFor('客廳畫燈客廳畫燈客廳畫燈客廳畫燈')), 30, 'cut whole characters to fit 32 bytes');
    assert.equal(shared.appName(0x1349), 'Apple Home');
    assert.equal(shared.appName(0x6006), 'Google Home');
    assert.equal(shared.appName(0x1217), 'Alexa');
  });

  it('does nothing while sharing is off, or on a backup HomeHub', async () => {
    await bridge.startBridge();
    assert.equal(bridge.bridgeStatus().running, false);
    db.prepare("INSERT INTO settings (key, value) VALUES ('server_role', 'backup')").run();
    await bridge.setBridgeEnabled(true);
    assert.equal(shared.sharingOn(), false);
    assert.equal(bridge.bridgeStatus().running, false, 'a backup never shares');
    await bridge.setBridgeEnabled(false);
    db.prepare("DELETE FROM settings WHERE key = 'server_role'").run();
    // Its passcode and identity stay on this HomeHub: never in a backup or sent to a backup HomeHub.
    const { THIS_HOMEHUB_ONLY } = await import('../../db/json-backup');
    assert.ok(THIS_HOMEHUB_ONLY.includes('matter_bridge'));
  });

  let lights = 0;
  let fan = 0;

  it('pairs with another app from its code and shows only the shared devices', async () => {
    await bridge.setBridgeEnabled(true);
    const status = bridge.bridgeStatus();
    assert.equal(status.running, true, status.error ?? '');
    assert.ok(status.pairing, 'a code while nothing is paired');
    const created = await service.addMatterDevice(status.pairing!.manual);
    // The names it was shared under. They come back with " 2" only because this test's "other app" is
    // HomeHub itself, so the originals are already in the same database.
    assert.deepEqual(created.map((c) => c.alias).sort(), ['Desk fan 2', 'Kitchen ceiling lights 2']);
    lights = created.find((c) => c.alias.startsWith('Kitchen'))!.id;
    fan = created.find((c) => c.alias.startsWith('Desk'))!.id;
    assert.equal(bridge.bridgeStatus().apps.length, 1);
    assert.equal(bridge.bridgeStatus().pairing, null, 'no code showing once paired');
  });

  const viaApp = async (id: number, on: boolean) => {
    const row = db.prepare('SELECT ip, driver_config FROM devices WHERE id = ?').get(id) as { ip: string; driver_config: string };
    await registry.getDriver('matter').setPower(row.ip, on, JSON.parse(row.driver_config));
  };

  it('switches the real device when the app asks, and records which app', async () => {
    await viaApp(lights, true);
    assert.deepEqual(switched.at(-1), { ip: '10.0.0.1', on: true });
    const event = db.prepare("SELECT state, source, detail FROM device_events WHERE device_id = ? AND kind = 'power' ORDER BY id DESC LIMIT 1").get(ids['Kitchen ceiling lights']);
    assert.deepEqual({ ...(event as object) }, { state: 1, source: 'linked', detail: 'HomeHub' });   // the controller's label, as no known vendor
  });

  it('tells the app when the device changes in HomeHub', async () => {
    const cache = await import('../../kasa/device.cache');
    await until(() => cache.getCachedState(lights)?.state === true);   // on, from the step before
    await power.applyPower({ id: ids['Kitchen ceiling lights'], alias: 'Kitchen ceiling lights', ip: '10.0.0.1', driver_type: 'kasa', driver_config: null }, false);
    await until(() => cache.getCachedState(lights)?.state === false);
  });

  it('turns a device on for a while with a HomeHub timer, when the app asks (“on for 35 minutes”)', async () => {
    const row = db.prepare('SELECT driver_config FROM devices WHERE id = ?').get(lights) as { driver_config: string };
    const { nodeId, endpoint } = JSON.parse(row.driver_config);
    const node = await controller.connectNode(nodeId);
    type Ep = ReturnType<typeof node.getDevices>[number];
    const find = (eps: Ep[]): Ep | undefined => {
      for (const ep of eps) {
        if (Number(ep.number) === endpoint) return ep;
        const inner = find(ep.getChildEndpoints());
        if (inner) return inner;
      }
      return undefined;
    };
    // The client for the Lighting feature: its typings, like the server's, are cast (see bridge.ts).
    const onOff = find(node.getDevices())!.getClusterClient(OnOff.Cluster.with(OnOff.Feature.Lighting) as unknown as typeof OnOff.Cluster)! as unknown as {
      getFeatureMapAttribute(fresh?: boolean): Promise<{ lighting: boolean }>;
      onWithTimedOff(r: { onOffControl: { acceptOnlyWhenOn: boolean }; onTime: number; offWaitTime: number }): Promise<void>;
    };
    assert.equal((await onOff.getFeatureMapAttribute(true)).lighting, true, 'an On/Off Light has the Lighting feature');

    await onOff.onWithTimedOff({ onOffControl: { acceptOnlyWhenOn: false }, onTime: 35 * 600, offWaitTime: 0 });
    assert.deepEqual(switched.at(-1), { ip: '10.0.0.1', on: true });
    const timer = db.prepare("SELECT (julianday(timer_off_at) - julianday('now')) * 1440 AS minutes FROM devices WHERE id = ?").get(ids['Kitchen ceiling lights']) as { minutes: number | null };
    assert.ok(timer.minutes !== null && Math.abs(timer.minutes - 35) < 1, `a HomeHub timer for 35 minutes (${timer.minutes})`);
    const event = db.prepare("SELECT source, detail FROM device_events WHERE device_id = ? AND kind = 'power' ORDER BY id DESC LIMIT 1").get(ids['Kitchen ceiling lights']);
    assert.deepEqual({ ...(event as object) }, { source: 'linked', detail: 'HomeHub' });

    // HomeHub's timer runs out: the device goes off, and the app hears it.
    const cache = await import('../../kasa/device.cache');
    await until(() => cache.getCachedState(lights)?.state === true);
    db.prepare("UPDATE devices SET timer_off_at = datetime('now', '-1 minute'), override_until = datetime('now', '-1 minute') WHERE id = ?").run(ids['Kitchen ceiling lights']);
    await power.sweepPowerTimers();
    assert.deepEqual(switched.at(-1), { ip: '10.0.0.1', on: false }, 'the timer switched the real device off');
    await until(() => cache.getCachedState(lights)?.state === false);

    // Only when on: a device that's off stays off, and the command still succeeds.
    const before = switched.length;
    await onOff.onWithTimedOff({ onOffControl: { acceptOnlyWhenOn: true }, onTime: 600, offWaitTime: 0 });
    assert.equal(switched.length, before, 'acceptOnlyWhenOn left it off');
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(cache.getCachedState(lights)?.state, false, 'and the app still sees it off');

    // Switching it off from the app cancels a timer, as switching by hand does.
    await onOff.onWithTimedOff({ onOffControl: { acceptOnlyWhenOn: false }, onTime: 600, offWaitTime: 0 });
    await viaApp(lights, false);
    const cleared = db.prepare('SELECT timer_off_at FROM devices WHERE id = ?').get(ids['Kitchen ceiling lights']) as { timer_off_at: string | null };
    assert.equal(cleared.timer_off_at, null);
  });

  it('counts an app’s time in whole minutes, as HomeHub’s timers do', () => {
    assert.equal(bridge.timedMinutes(35 * 600), 35);
    assert.equal(bridge.timedMinutes(50), 1, 'five seconds is a minute, not none');
    assert.equal(bridge.timedMinutes(0), undefined);
    assert.equal(bridge.timedMinutes(0xffff), undefined, 'no time limit');
  });

  it('refuses a device made protected after it was shared', async () => {
    db.prepare('UPDATE devices SET is_protected = 1 WHERE id = ?').run(ids['Desk fan']);
    const before = switched.length;
    await assert.rejects(viaApp(fan, true));
    assert.equal(switched.length, before, 'the fan was not switched');
    db.prepare('UPDATE devices SET is_protected = 0 WHERE id = ?').run(ids['Desk fan']);
  });

  it('opens pairing again for another app, and keeps its pairings over a restart', async () => {
    await bridge.openPairing();
    assert.ok(bridge.bridgeStatus().pairing, 'the code shows again');
    await bridge.stopBridge();
    await bridge.startBridge();
    assert.equal(bridge.bridgeStatus().apps.length, 1);
    await viaApp(lights, true);
    assert.deepEqual(switched.at(-1), { ip: '10.0.0.1', on: true });
  });

  it('tells paired apps once, after an update, that its devices changed (so they read the Lighting feature)', async () => {
    const row = db.prepare('SELECT driver_config FROM devices WHERE id = ?').get(lights) as { driver_config: string };
    const versionNow = async () => {
      const node = await controller.connectNode(JSON.parse(row.driver_config).nodeId);
      return (node.getRootClusterClient(BasicInformation.Cluster) as unknown as { getConfigurationVersionAttribute(fresh: boolean): Promise<number> }).getConfigurationVersionAttribute(true);
    };
    const first = await versionNow();
    // As a bridge paired before the Lighting feature had it.
    const s = JSON.parse((db.prepare("SELECT value FROM settings WHERE key = 'matter_bridge'").get() as { value: string }).value);
    db.prepare("UPDATE settings SET value = ? WHERE key = 'matter_bridge'").run(JSON.stringify({ ...s, shape: 1 }));
    await bridge.stopBridge();
    await bridge.startBridge();
    assert.equal(await versionNow(), first + 1, 'raised once');
    await bridge.stopBridge();
    await bridge.startBridge();
    assert.equal(await versionNow(), first + 1, 'and not again');
    await viaApp(lights, true);
    assert.deepEqual(switched.at(-1), { ip: '10.0.0.1', on: true }, 'still paired and working');
  });

  it('renames a device in the app when it is renamed in HomeHub', async () => {
    db.prepare("UPDATE devices SET alias = 'Kitchen lights' WHERE id = ?").run(ids['Kitchen ceiling lights']);
    await bridge.sync();
    const row = db.prepare('SELECT driver_config FROM devices WHERE id = ?').get(lights) as { driver_config: string };
    const { nodeId, endpoint } = JSON.parse(row.driver_config);
    const node = await controller.connectNode(nodeId);
    // What the other app reads as the device's name, asked of the bridge itself.
    const find = (eps: ReturnType<typeof node.getDevices>): (typeof eps)[number] | undefined => {
      for (const ep of eps) {
        if (Number(ep.number) === endpoint) return ep;
        const inner = find(ep.getChildEndpoints());
        if (inner) return inner;
      }
      return undefined;
    };
    const info = find(node.getDevices())!.getClusterClient(BridgedDeviceBasicInformation.Cluster)!;
    assert.equal(await info.getNodeLabelAttribute(true), 'Kitchen lights');

    // A name chosen for the other apps wins over HomeHub's own, and clearing it brings that back.
    db.prepare("UPDATE devices SET matter_name = 'Ceiling' WHERE id = ?").run(ids['Kitchen ceiling lights']);
    await bridge.sync();
    assert.equal(await info.getNodeLabelAttribute(true), 'Ceiling');
    db.prepare('UPDATE devices SET matter_name = NULL WHERE id = ?').run(ids['Kitchen ceiling lights']);
    await bridge.sync();
    assert.equal(await info.getNodeLabelAttribute(true), 'Kitchen lights');
  });

  it('shares all, or none, never a blocked device', () => {
    db.prepare("INSERT INTO devices (alias, ip, driver_type, matter_share) VALUES ('192.168.86.208', '192.168.86.208', 'kasa', 0)").run();
    assert.ok(shared.setAllShared(true) >= 2);
    const on = (alias: string) => (db.prepare('SELECT matter_share s FROM devices WHERE alias = ?').get(alias) as { s: number }).s;
    assert.equal(on('Porch'), 1);
    assert.equal(on('192.168.86.208'), 1);
    assert.ok(shared.unnamed('192.168.86.208') && !shared.unnamed('Porch'));
    assert.deepEqual(shared.sharedDevices().map((d) => d.alias).includes('Garage Left'), false, 'garage still not shared');
    shared.setAllShared(false);
    assert.equal(shared.sharedDevices().length, 0);
    assert.equal(on('Garage Left'), 1, 'a blocked device is left as it was');
    db.prepare("DELETE FROM devices WHERE alias = '192.168.86.208'").run();
    db.prepare('UPDATE devices SET matter_share = 1 WHERE alias IN (?, ?)').run('Kitchen lights', 'Desk fan');
  });

  it('drops a device unticked, from the app too', async () => {
    db.prepare('UPDATE devices SET matter_share = 0 WHERE id = ?').run(ids['Desk fan']);
    await bridge.sync();
    await assert.rejects(viaApp(fan, false));
  });

  it('disconnects an app', async () => {
    const [app] = bridge.bridgeStatus().apps;
    await bridge.removeApp(app.index);
    await until(() => bridge.bridgeStatus().apps.length === 0);
    assert.ok(bridge.bridgeStatus().pairing, 'pairable again once no app is left');
  });
});
