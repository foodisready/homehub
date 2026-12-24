import dotenv from 'dotenv';
import { lyricsRouter } from './routes/lyrics';
import { messagesRouter } from './routes/messages';
import path from 'path';
import net from 'net';
// Connections to the internet (Claude, lyrics, Spotify…): Node tries each of a name's addresses for only
// 250 ms before the next. The first connection from the box often takes longer than that, and with no IPv6
// route the IPv6 try fails at once, so the call failed ("Couldn't reach Anthropic", 2026-12-05). A few
// seconds each, as before Node raced them.
net.setDefaultAutoSelectFamilyAttemptTimeout(3000);
// Repo root .env is two levels up from packages/backend/
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

// Secrets not set in .env come from files HomeHub makes in its data volume.
// Before any other import: auth reads the JWT secrets when it loads.
import { loadSecrets } from './secrets';
const { created: createdSecrets } = loadSecrets();
if (createdSecrets.length) console.info(`[homehub] Generated ${createdSecrets.join(', ')} in the data volume`);

import { validateEnv } from './env';
validateEnv();   // crash early with a clear message if config is incomplete

import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { createServer } from 'http';
import { logger } from './logger';
import { healthRouter } from './routes/health';
import { authRouter } from './routes/auth';
import { lockRouter } from './routes/lock';
import { devicesRouter } from './routes/devices';
import { notifyScheduler, schedulesRouter } from './routes/schedules';
import { usersRouter } from './routes/users';
import { internalRouter, sensorReadingsRouter } from './routes/internal';
import { nlpRouter } from './routes/nlp';
import { energyRouter } from './routes/energy';
import { pushRouter } from './routes/push';
import { scenesRouter } from './routes/scenes';
import { tuyaRouter }   from './routes/tuya';
import { kasaRouter }   from './routes/kasa';
import { merossRouter } from './routes/meross';
import { roombaRouter } from './routes/roomba';
import { lgtvRouter } from './routes/lgtv';
import { sonosRouter } from './routes/sonos';
import { spotifyRouter } from './routes/spotify';
import { siriKeysRouter, siriRouter } from './routes/siri';
import { startRoombaUpdates } from './roomba/service';
import { honeywellRouter } from './routes/honeywell';
import { startHoneywell } from './honeywell/honeywell';
import { motionEventsRouter, motionRouter } from './routes/motion';
import { waveRouter } from './routes/wave';
import { bodyRouter } from './routes/body';
import { bleRelaysRouter } from './routes/ble-relays';
import { sensorsRouter } from './routes/sensors';
import { firmwareApiRouter, firmwarePublicRouter } from './routes/firmware';
import { floorsRouter } from './routes/floors';
import { notificationsAckRouter } from './routes/notifications-ack';
import { notificationSettingsRouter } from './routes/notification-settings';
import { notificationHistoryRouter } from './routes/notification-history';
import { systemRouter } from './routes/system';
import { backupSyncPublicRouter, backupsRouter } from './routes/backups';
import { startLocalName } from './discovery/local-name';
import { startCastDiscovery } from './cast/speakers';
import { camerasRouter } from './routes/cameras';
import { startCameraWatch } from './cameras/watch';
import { startSnapshotPruning } from './cameras/snapshots';
import { ringRouter } from './routes/ring';
import { startRing } from './ring/ring';
import { alarmRouter } from './routes/alarm';
import { startAlarmcom } from './alarmcom/alarmcom';
import { ipCamerasRouter } from './routes/ip-cameras';
import { startIpCameras } from './ipcam/ipcam';
import { activityMiddleware, startActivityPruning } from './activity/activity';
import { activityRouter } from './routes/activity';
import { runBackup } from './db/backup';
import { startBackupEmails } from './db/backup-email';
import { startBackupSync, whenCopied } from './db/backup-sync';
import { startComputerWatch } from './system/computer-watch';
import { startWatchdog } from './system/watchdog';
import { startPanel } from './energy/panel';
import { backupReadOnly } from './middleware/backup-read-only';
import { applyRole, isActiveServer } from './system/role';
import { checkAllSensors } from './sensors/stale-check';
import { authenticate, requireAdmin } from './middleware/auth';
import { homeOnlyGuard } from './auth/home-only';
import { getDb } from './db';
import { refreshDevices, startPolling } from './kasa/device.cache';
import { startPowerTimers } from './devices/power';
import { startMotionRules } from './sensors/motion';
import { startWaveSensors } from './wave/wave';
import { seedAdminIfEmpty } from './auth/auth.service';
import { applyHomeTimezone } from './home/home-settings';
import { homeSettingsRouter } from './routes/home-settings';
import { openingsRouter } from './routes/openings';
import { setupRouter } from './routes/setup';
import { matterRouter } from './routes/matter';
import { matterBridgeRouter } from './routes/matter-bridge';
import { sharingOn } from './matter/bridge/shared';
import { energyUsageRouter } from './routes/energy-usage';
import { familyRouter, sosButtonRouter } from './routes/family';
import { shoppingRouter } from './routes/shopping';
import { startSos } from './family/sos';
import { startCheckins } from './family/checkin';
import { startReminders } from './family/reminders';
import { startWellbeingAsks } from './body/speaker-ask';
import { personName } from './body/wellbeing';
import { warmMovementSpeech } from './family/movement/speech';
import { startMovementTimes } from './family/movement/times';
import { startWeekNote } from './family/week';
import { thermostatsRouter } from './routes/thermostats';
import { awayRouter } from './routes/away';
import { aiRouter } from './routes/ai';
import { startCollecting } from './nlp/plan-signup';
import { startMatter, stopMatter } from './matter/service';
import { noteRunningVersion } from './system/updater';
import { initSocket } from './socket';
import { warmModels } from './nlp/nlp.service';
import { aiMode } from './nlp/ai-choice';

const app = express();
const httpServer = createServer(app);

// Socket.io must be attached before any listen() call
initSocket(httpServer);

app.use(cors({ origin: process.env.CORS_ORIGIN || 'http://localhost:4200', credentials: true }));
// Edited JSON backups (Settings → Backups) can pass the default 100 kB. A backup with floor pictures can
// pass 5 MB too: /api/backups reads its own, larger, only after an administrator is signed in.
const jsonBody = express.json({ limit: '5mb' });
app.use((req, res, next) => (req.path.startsWith('/api/backups/') ? next() : jsonBody(req, res, next)));
app.use(cookieParser());

// ── Public routes ──────────────────────────────────────────────
app.use(healthRouter);
app.use('/api/auth', authRouter);

// ── Internal service-to-service routes (key auth, no JWT) ──────
app.use('/internal', internalRouter);
// An AuraFlow board's readings, with the sensor's own key rather than the internal one (sensors/sensor-key.ts).
app.use('/sensors', sensorReadingsRouter);

// ── Public ack endpoint — token IS the auth, single-use, must precede JWT
app.use('/api/notifications/ack', notificationsAckRouter);

// ── Public firmware fetch — devices on the LAN pull .bin via the URL
//    HomeHub posted to their /ota endpoint. No JWT (devices have none);
//    the filename is the only secret, matching the project's existing
//    LAN-trust posture for sensor traffic.
app.use('/firmware', firmwarePublicRouter);

// ── Public motion events — sensors can't log in, so the URL's token is the auth.
app.use('/motion', motionEventsRouter);
app.use('/sos', sosButtonRouter);

// ── A backup HomeHub fetching the active one's settings: the pairing code is the auth.
app.use('/sync', backupSyncPublicRouter);

// ── Siri Shortcuts on an iPhone or iPad: the Siri key is the auth (routes/siri.ts).
app.use('/api/siri', siriRouter);

// ── All routes below require a valid JWT ──────────────────────
app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  authenticate(req, res, next);
});

// When and from where each person last used HomeHub, and "Home Wi-Fi only" (auth/home-only.ts).
app.use('/api', homeOnlyGuard);

// A backup HomeHub is read-only, apart from switching things by hand: it's copied from the active one.
app.use('/api', backupReadOnly);

// Activity records who made each change. The AI assistant server identifies itself.
app.use('/api', activityMiddleware((req) => (req.headers['x-homehub-client'] === 'mcp' ? 'assistant' : 'app')));

app.use('/api/devices',   devicesRouter);
app.use('/api/schedules', schedulesRouter);
app.use('/api/users',     usersRouter);
app.use('/api/lock',      lockRouter);
app.use('/api/nlp',       nlpRouter);
app.use('/api/push',      pushRouter);
app.use('/api/scenes',    scenesRouter);
app.use('/api/devices',   energyRouter);   // history sub-routes: /api/devices/:id/energy/history
app.use('/api/tuya',      tuyaRouter);
app.use('/api/kasa',      requireAdmin, kasaRouter);
app.use('/api/meross',    requireAdmin, merossRouter);
app.use('/api/roomba',    roombaRouter);
app.use('/api/lgtv',      lgtvRouter);
app.use('/api/sonos',     sonosRouter);
app.use('/api/spotify',   spotifyRouter);
app.use('/api/siri-keys', siriKeysRouter);
app.use('/api/honeywell', requireAdmin, honeywellRouter);
app.use('/api/motion',    requireAdmin, motionRouter);
app.use('/api/wave',      requireAdmin, waveRouter);
app.use('/api/ble-relays', requireAdmin, bleRelaysRouter);
app.use('/api/body',      bodyRouter);
app.use('/api/sensors',   sensorsRouter);
app.use('/api/firmware',  firmwareApiRouter);
app.use('/api/notifications/settings', notificationSettingsRouter);
app.use('/api/notifications/history',  notificationHistoryRouter);
app.use('/api/system',                 systemRouter);
app.use('/api/messages',               requireAdmin, messagesRouter);
app.use('/api/lyrics',                 lyricsRouter);
app.use('/api/backups',                requireAdmin, backupsRouter);
app.use('/api/cameras',                camerasRouter);
app.use('/api/ring',                   ringRouter);
app.use('/api/alarm',                  alarmRouter);
app.use('/api/ip-cameras',             ipCamerasRouter);
app.use('/api/activity',               activityRouter);
app.use('/api/home-settings',          homeSettingsRouter);
app.use('/api/setup',                  setupRouter);
app.use('/api/matter',                 requireAdmin, matterRouter);
app.use('/api/matter-bridge',          requireAdmin, matterBridgeRouter);
app.use('/api/thermostats',            thermostatsRouter);
app.use('/api/away',                   awayRouter);
app.use('/api/openings',               openingsRouter);
app.use('/api/ai',                     aiRouter);
app.use('/api/energy',                 energyUsageRouter);
app.use('/api/family',                 familyRouter);
app.use('/api/shopping',               shoppingRouter);
app.use('/api/floors',                 floorsRouter);

// ── Global error handler ───────────────────────────────────────
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  logger.error(err, 'Unhandled error');
  res.status(500).json({ error: 'Internal server error', code: 'INTERNAL_ERROR' });
});

// ── Start ──────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;

httpServer.listen(PORT, async () => {
  logger.info({ port: PORT }, 'HomeHub backend started');
  getDb();                   // init DB + run migrations
  applyHomeTimezone();       // the time zone chosen in Settings, if any
  await seedAdminIfEmpty();  // admin from ADMIN_PASSWORD, or wait for setup in the browser
  startPolling();            // begin device state polling
  startRoombaUpdates();      // robot vacuums report what they're doing as it changes
  startPowerTimers();        // turn devices off when their timers end
  startMotionRules();        // turn lights off when a room has been empty long enough
  startWaveSensors();        // listen for gestures over wave sensors
  startCameraWatch();        // save snapshots when Wyze cameras see motion
  startRing();               // Ring doorbell presses and motion, once someone signs in to Ring
  startIpCameras();          // motion from IP cameras added on the Cameras page
  startSnapshotPruning();    // delete camera snapshots older than the keep setting
  startActivityPruning();    // delete activity older than the keep setting
  applyRole();               // a backup or dev server holds the voice and camera bridges back
  startLocalName();          // answer for homehub.local (or <name>-backup.local) on the home network
  startCastDiscovery();     // find the home's Google speakers, for pages (cast/speakers.ts)
  noteRunningVersion();   // remember the version before this one, to go back to
  startMatter().catch(() => undefined);   // connect to Matter devices, if there are any
  // Share devices with Apple Home, Google Home and Alexa, if turned on. matter.js loads only then.
  if (sharingOn()) void import('./matter/bridge/bridge').then((b) => b.startBridge());
  startHoneywell();          // read Honeywell thermostats on Total Connect Comfort each minute, once signed in
  startAlarmcom();           // read the alarm system from Alarm.com, once signed in
  startCollecting();         // a HomeHub plan sign-up waiting for payment: collect its code once it's paid
  // Energy: HomeHub's running times, and each device's daily hours on, for estimates.
  void import('./energy/usage').then(({ startEnergy }) => startEnergy());
  // Thermostat history: samples every 5 minutes, outdoor temperatures hourly, once there's a thermostat.
  void import('./thermostat/history').then(async ({ startHistory }) => {
    const { listThermostats } = await import('./thermostat/thermostat');
    startHistory(listThermostats);
  });
  // Thermostats' temperature schedules, and any change missed while HomeHub was down.
  void import('./thermostat/schedule').then(({ startThermostatSchedules }) => startThermostatSchedules());
  // Away mode: thermostats, lived-in lights, and ending on the day you're back.
  void import('./home/away').then(({ startAwayMode }) => startAwayMode());
  // Low batteries: told once by notification, and again a week later if still low.
  void import('./devices/batteries').then(({ startBatteryWatch }) => startBatteryWatch());
  // A garage door left open after dark: told once, and again 45 minutes later.
  void import('./home/openings').then(({ startGarageWatch }) => startGarageWatch());

  // Daily DB backup: run once at startup, then every 24 hours
  runBackup();
  setInterval(runBackup, 24 * 60 * 60 * 1000);
  startBackupEmails();       // weekly and after-update backup emails, when turned on
  startCheckins();           // tell the family when there's no sign of someone by their check time
  startReminders();          // spoken reminders, said by the voice bridge
  startWellbeingAsks(personName); // today's well-being question asked again once on a speaker
  warmMovementSpeech();      // tai chi's instructions in HomeHub's voice, made ahead for the app's player
  startMovementTimes();      // tai chi times: a speaker asks if they'd like to start, and leads it on a yes
  startWeekNote();           // the weekly note to the family, when turned on: mornings, reminders, tai chi
  startSos();                // says a call for help again every few minutes until someone is on it
  // Trip items from before products, or from an older backup: matched to what they are, once.
  const linkProducts = () => void import('./family/products').then(({ linkOldItems }) => linkOldItems())
    .catch((err) => logger.warn({ err }, 'Matching shopping items to products failed'));
  linkProducts();
  whenCopied(() => {         // as after a restore by hand
    linkProducts();
    notifyScheduler();
    refreshDevices().catch((err) => logger.warn({ err }, 'Device refresh after backup sync failed'));
  });
  startBackupSync();         // on a paired backup, copy the active HomeHub every hour
  startComputerWatch();      // how hot the computer is, and on a Pi whether it has enough power
  startPanel();              // reads the panel monitor (whole-home energy), if one is set up
  startWatchdog();           // checks in with an outside watchdog, if one is set, so the family hears if HomeHub stops
  // Load the model on this HomeHub now, not on the first message: only when Chat uses it (with Claude it needn't run).
  if (isActiveServer() && aiMode() === 'local') warmModels().catch(() => undefined);

  // Hourly prune of flow_readings older than 7 days. flow_events are kept indefinitely.
  pruneFlowReadings();
  setInterval(pruneFlowReadings, 60 * 60 * 1000);

  // Stale-sensor check: every 60s, alert if a sensor has stopped reporting.
  setInterval(() => {
    try { checkAllSensors(); } catch (err) {
      logger.error(err, 'stale-check failed');
    }
  }, 60 * 1000);
});

function pruneFlowReadings(): void {
  try {
    const r = getDb()
      .prepare("DELETE FROM flow_readings WHERE recorded_at < datetime('now', '-7 days')")
      .run();
    if (r.changes > 0) {
      logger.info({ deleted: r.changes }, 'Pruned old flow_readings');
    }
  } catch (err) {
    logger.error(err, 'flow_readings prune failed');
  }
}

process.on('SIGTERM', async () => {
  logger.info('SIGTERM received, shutting down');
  // Matter first, with a limit: a device that doesn't answer mustn't hold up the stop.
  await Promise.race([stopMatter(), new Promise((r) => setTimeout(r, 3000))]);
  if (sharingOn()) await Promise.race([import('./matter/bridge/bridge').then((b) => b.stopBridge()), new Promise((r) => setTimeout(r, 3000))]);
  httpServer.close(() => {
    logger.info('HTTP server closed');
    process.exit(0);
  });
});

export { app, httpServer };
