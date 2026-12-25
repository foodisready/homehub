import Database from 'better-sqlite3';
import path from 'path';
import { logger } from '../logger';

const DB_PATH = process.env.DB_PATH || path.join(process.cwd(), 'data', 'db.sqlite');

let _db: Database.Database | null = null;

export function getDb(): Database.Database {
  if (!_db) {
    _db = new Database(DB_PATH);
    _db.pragma('journal_mode = WAL');
    _db.pragma('foreign_keys = ON');
    migrate(_db);
    logger.info({ path: DB_PATH }, 'Database initialized');
  }
  return _db;
}

function migrate(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS devices (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      alias      TEXT    NOT NULL UNIQUE,
      ip         TEXT    NOT NULL UNIQUE,
      model      TEXT,
      has_emeter INTEGER NOT NULL DEFAULT 0,
      icon       TEXT,
      created_at TEXT    NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS energy_readings (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id   INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
      wattage     REAL,
      voltage     REAL,
      current     REAL,
      recorded_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_energy_device_recorded
      ON energy_readings(device_id, recorded_at);

    CREATE TABLE IF NOT EXISTS users (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      name          TEXT    NOT NULL UNIQUE,
      password_hash TEXT    NOT NULL,
      role          TEXT    NOT NULL CHECK(role IN ('admin', 'member')) DEFAULT 'member',
      created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS schedules (
      id                   INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id            INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
      label                TEXT    NOT NULL,
      trigger_type         TEXT    NOT NULL CHECK(trigger_type IN ('cron', 'solar')),
      cron_expression      TEXT,
      solar_event          TEXT,
      solar_offset_minutes INTEGER NOT NULL DEFAULT 0,
      state                INTEGER NOT NULL CHECK(state IN (0, 1)),
      enabled              INTEGER NOT NULL DEFAULT 1,
      created_at           TEXT    NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      endpoint   TEXT    NOT NULL UNIQUE,
      p256dh     TEXT    NOT NULL,
      auth       TEXT    NOT NULL,
      created_at TEXT    NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS scenes (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      name       TEXT    NOT NULL UNIQUE,
      icon       TEXT,
      created_at TEXT    NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS scene_actions (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      scene_id  INTEGER NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
      device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
      state     INTEGER NOT NULL CHECK(state IN (0, 1))
    );

    CREATE TABLE IF NOT EXISTS chat_commands (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      text       TEXT NOT NULL,
      handled_by TEXT NOT NULL CHECK(handled_by IN ('rules', 'model')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- 👎 on a Chat answer: what was said, what HomeHub answered, and what they meant (nlp/feedback.ts).
    CREATE TABLE IF NOT EXISTS chat_feedback (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id    INTEGER,
      said       TEXT NOT NULL,
      answer     TEXT NOT NULL,
      handled_by TEXT,
      meant      TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE TABLE IF NOT EXISTS voice_commands (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      text       TEXT NOT NULL,
      understood INTEGER NOT NULL CHECK(understood IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS motion_rules (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      name              TEXT    NOT NULL UNIQUE,
      token             TEXT    NOT NULL UNIQUE,
      device_id         INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
      off_after_minutes INTEGER NOT NULL,
      occupied          INTEGER NOT NULL DEFAULT 0 CHECK(occupied IN (0, 1)),
      last_motion_at    TEXT,
      created_at        TEXT    NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Additive migrations — safe to re-run (SQLite ignores duplicate column errors)
  try { db.exec('ALTER TABLE motion_rules ADD COLUMN turn_on_with_motion INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE motion_rules ADD COLUMN sensor_ip TEXT'); } catch {}
  // The motion sensor's hardware address, noted when it calls from sensor_ip: a new address is followed only for it.
  try { db.exec('ALTER TABLE motion_rules ADD COLUMN sensor_mac TEXT'); } catch {}
  try { db.exec('ALTER TABLE motion_rules ADD COLUMN sensor_username TEXT'); } catch {}
  try { db.exec('ALTER TABLE motion_rules ADD COLUMN sensor_password TEXT'); } catch {}
  // When motion may turn the light on: 'always', 'dark' (sensor's light reading), 'sun' or 'hours'.
  try { db.exec("ALTER TABLE motion_rules ADD COLUMN turn_on_when TEXT NOT NULL DEFAULT 'always'"); } catch {}
  try { db.exec('ALTER TABLE motion_rules ADD COLUMN dark_below_lux INTEGER NOT NULL DEFAULT 100'); } catch {}
  try { db.exec('ALTER TABLE motion_rules ADD COLUMN sun_offset_minutes INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec("ALTER TABLE motion_rules ADD COLUMN hours_from TEXT NOT NULL DEFAULT '17:00'"); } catch {}
  try { db.exec("ALTER TABLE motion_rules ADD COLUMN hours_to TEXT NOT NULL DEFAULT '08:00'"); } catch {}
  try { db.exec('ALTER TABLE motion_rules ADD COLUMN last_lux INTEGER'); } catch {}
  try { db.exec('ALTER TABLE motion_rules ADD COLUMN last_lux_at TEXT'); } catch {}
  try { db.exec('ALTER TABLE motion_rules ADD COLUMN skipped_at TEXT'); } catch {}
  try { db.exec('ALTER TABLE motion_rules ADD COLUMN skipped_reason TEXT'); } catch {}
  // A Ring camera whose motion and doorbell presses count as motion for the rule. Ring's own id: Ring cameras aren't devices.
  try { db.exec('ALTER TABLE motion_rules ADD COLUMN ring_camera_id INTEGER'); } catch {}
  // A rule's lights. motion_rules.device_id stays its first light, so older backups and code still
  // find one; the view reads both, so a rule with no rows here still has that light.
  db.exec(`
    CREATE TABLE IF NOT EXISTS motion_rule_devices (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      rule_id   INTEGER NOT NULL REFERENCES motion_rules(id) ON DELETE CASCADE,
      device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
      UNIQUE (rule_id, device_id)
    );
    CREATE INDEX IF NOT EXISTS idx_motion_rule_devices_device ON motion_rule_devices(device_id);
    INSERT OR IGNORE INTO motion_rule_devices (rule_id, device_id) SELECT id, device_id FROM motion_rules;
    CREATE VIEW IF NOT EXISTS motion_rule_lights AS
      SELECT id AS rule_id, device_id FROM motion_rules
      UNION SELECT rule_id, device_id FROM motion_rule_devices;
    -- Deleting a rule's first light would delete the rule: when it has another light, that one becomes first.
    CREATE TRIGGER IF NOT EXISTS motion_rule_keeps_lights BEFORE DELETE ON devices
    BEGIN
      UPDATE motion_rules
         SET device_id = (SELECT device_id FROM motion_rule_devices
                           WHERE rule_id = motion_rules.id AND device_id <> OLD.id ORDER BY id LIMIT 1)
       WHERE device_id = OLD.id
         AND EXISTS (SELECT 1 FROM motion_rule_devices WHERE rule_id = motion_rules.id AND device_id <> OLD.id);
    END;
  `);
  try { db.exec('ALTER TABLE devices ADD COLUMN override_state INTEGER'); } catch {}
  try { db.exec('ALTER TABLE devices ADD COLUMN override_until TEXT'); } catch {}
  try { db.exec('ALTER TABLE devices ADD COLUMN timer_off_at TEXT'); } catch {}
  // The schedule that set the timer, when one did ("Turn off after" on a Turn ON schedule).
  try { db.exec('ALTER TABLE devices ADD COLUMN timer_label TEXT'); } catch {}
  try { db.exec('ALTER TABLE devices ADD COLUMN nicknames TEXT'); } catch {}
  try { db.exec('ALTER TABLE scenes ADD COLUMN nicknames TEXT'); } catch {}
  // An admin's choice: this scene may pause cameras when run by voice or Chat.
  try { db.exec('ALTER TABLE scenes ADD COLUMN voice_may_pause INTEGER NOT NULL DEFAULT 0'); } catch {}
  // A scene may arm the alarm: 'stay' (however it's run) or 'away' (only when tapped in the app). Never disarm.
  try { db.exec("ALTER TABLE scenes ADD COLUMN alarm TEXT CHECK (alarm IN ('stay', 'away'))"); } catch {}
  // A scene's Sonos action: the favorite or Sonos playlist it starts, as JSON { id, title }. Null: Play carries on.
  try { db.exec('ALTER TABLE scene_actions ADD COLUMN play TEXT'); } catch {}
  // A scene's Sonos Play action: the volume it sets on that speaker first. Null: left as it is.
  try { db.exec('ALTER TABLE scene_actions ADD COLUMN volume INTEGER'); } catch {}
  // A scene's On action may turn the device off again after this many minutes (Good night's sleep music).
  try { db.exec('ALTER TABLE scene_actions ADD COLUMN off_after INTEGER'); } catch {}
  // A person's own version of a house scene, run when they ask through Siri or Chat (nlp/personal-scenes.ts).
  try { db.exec('ALTER TABLE users ADD COLUMN personal_scenes TEXT'); } catch {}
  // Siri keys (siri/keys.ts): each lets one person's iPhone or iPad Shortcut talk to HomeHub. Only a hash
  // of the key is kept. Not in JSON backups.
  db.exec(`
    CREATE TABLE IF NOT EXISTS voice_keys (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name         TEXT    NOT NULL,
      key_hash     TEXT    NOT NULL UNIQUE,
      hint         TEXT    NOT NULL,
      created_at   TEXT    NOT NULL DEFAULT (datetime('now')),
      last_used_at TEXT
    );
  `);
  // Each person's Spotify sign-in (spotify/spotify.ts). Not in backups: the tokens stay on this HomeHub.
  db.exec(`
    CREATE TABLE IF NOT EXISTS spotify_accounts (
      user_id       INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      refresh_token TEXT NOT NULL,
      access_token  TEXT,
      expires_at    INTEGER,
      name          TEXT
    );
  `);
  // What the Sonos speakers played recently, to play again: what HomeHub started, and stations seen playing.
  db.exec(`
    CREATE TABLE IF NOT EXISTS sonos_recent (
      key       TEXT PRIMARY KEY,
      kind      TEXT NOT NULL,
      title     TEXT NOT NULL,
      note      TEXT,
      art       TEXT,
      payload   TEXT NOT NULL,
      played_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  // Set when someone teaches HomeHub what a missed command meant, or dismisses it.
  try { db.exec('ALTER TABLE chat_commands ADD COLUMN resolved INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE voice_commands ADD COLUMN resolved INTEGER NOT NULL DEFAULT 0'); } catch {}
  // The wake word a voice command came after ("老友"), or null: listening again after a question, or older bridges.
  try { db.exec('ALTER TABLE voice_commands ADD COLUMN wake TEXT'); } catch {}
  try { db.exec('ALTER TABLE devices ADD COLUMN room TEXT'); } catch {}
  try { db.exec('ALTER TABLE devices ADD COLUMN is_protected INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE devices ADD COLUMN turned_on_at TEXT'); } catch {}
  try { db.exec("ALTER TABLE devices ADD COLUMN driver_type TEXT NOT NULL DEFAULT 'kasa'"); } catch {}
  // What it draws when on, set by a person, for energy estimates. Null: typical for its name, or measured.
  try { db.exec('ALTER TABLE devices ADD COLUMN watts REAL'); } catch {}
  try { db.exec('ALTER TABLE devices ADD COLUMN driver_config TEXT'); } catch {}
  try { db.exec('ALTER TABLE devices ADD COLUMN mac TEXT'); } catch {}
  // Its hardware address as this computer last saw it answer, for any kind of device: so Health can say a
  // device that stopped answering is at another address now. Apart from `mac`, which each kind's discovery
  // writes in its own format and matches on.
  try { db.exec('ALTER TABLE devices ADD COLUMN net_mac TEXT'); } catch {}
  // Shared with Apple Home, Google Home and Alexa (the Matter bridge), and what it shows as there: 'light' or 'plug'.
  try { db.exec('ALTER TABLE devices ADD COLUMN matter_share INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE devices ADD COLUMN matter_kind TEXT'); } catch {}
  // The name Apple Home, Google Home and Alexa get, when it isn't the device's own (one name: Matter has no nicknames).
  try { db.exec('ALTER TABLE devices ADD COLUMN matter_name TEXT'); } catch {}
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_devices_mac ON devices(driver_type, mac) WHERE mac IS NOT NULL');

  // Recreate schedules to add auto_off trigger type + duration_minutes column
  const schedCols = db.prepare("PRAGMA table_info(schedules)").all() as { name: string }[];
  if (!schedCols.some((c) => c.name === 'duration_minutes')) {
    db.exec(`
      BEGIN;
      CREATE TABLE schedules_v2 (
        id                   INTEGER PRIMARY KEY AUTOINCREMENT,
        device_id            INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
        label                TEXT    NOT NULL,
        trigger_type         TEXT    NOT NULL CHECK(trigger_type IN ('cron', 'solar', 'auto_off')),
        cron_expression      TEXT,
        solar_event          TEXT,
        solar_offset_minutes INTEGER NOT NULL DEFAULT 0,
        duration_minutes     INTEGER,
        state                INTEGER NOT NULL CHECK(state IN (0, 1)),
        enabled              INTEGER NOT NULL DEFAULT 1,
        created_at           TEXT    NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO schedules_v2
        (id, device_id, label, trigger_type, cron_expression, solar_event, solar_offset_minutes, state, enabled, created_at)
        SELECT id, device_id, label, trigger_type, cron_expression, solar_event, solar_offset_minutes, state, enabled, created_at
        FROM schedules;
      DROP TABLE schedules;
      ALTER TABLE schedules_v2 RENAME TO schedules;
      COMMIT;
    `);
  }
  // A Turn ON schedule's "Turn off after": the device's timer it sets when it runs.
  // After the rebuild above, which would drop it.
  try { db.exec('ALTER TABLE schedules ADD COLUMN stay_on_minutes INTEGER'); } catch {}
  // A robot vacuum's Clean schedule: the rooms it cleans, as a JSON list of room keys. Null: the whole house.
  try { db.exec('ALTER TABLE schedules ADD COLUMN rooms TEXT'); } catch {}
  // A Sonos Play schedule: the favorite or Sonos playlist it starts, as JSON { id, title }. Null: carry on with what was playing.
  try { db.exec('ALTER TABLE schedules ADD COLUMN play TEXT'); } catch {}
  // A 👎 dealt with in Settings → Teach HomeHub (taught, or marked done), so it leaves the list.
  try { db.exec('ALTER TABLE chat_feedback ADD COLUMN resolved INTEGER NOT NULL DEFAULT 0'); } catch {}
  // A schedule may run a scene instead of switching a device ("Kitchen good morning" at 7 AM on
  // weekdays): device_id becomes optional and scene_id is added, exactly one of the two set. SQLite
  // can't change a column's NOT NULL, so the table is rebuilt once, keeping every row and id.
  // Foreign keys are off for the copy, so an old row whose device is gone can't stop HomeHub starting.
  const schedCols2 = db.prepare('PRAGMA table_info(schedules)').all() as { name: string }[];
  if (!schedCols2.some((c) => c.name === 'scene_id')) {
    const keep = ['id', 'device_id', 'label', 'trigger_type', 'cron_expression', 'solar_event', 'solar_offset_minutes',
      'duration_minutes', 'state', 'enabled', 'created_at', 'stay_on_minutes', 'rooms', 'play']
      .filter((c) => schedCols2.some((x) => x.name === c)).join(', ');
    db.pragma('foreign_keys = OFF');
    try {
      db.exec(`
        BEGIN;
        CREATE TABLE schedules_v3 (
          id                   INTEGER PRIMARY KEY AUTOINCREMENT,
          device_id            INTEGER REFERENCES devices(id) ON DELETE CASCADE,
          scene_id             INTEGER REFERENCES scenes(id) ON DELETE CASCADE,
          label                TEXT    NOT NULL,
          trigger_type         TEXT    NOT NULL CHECK(trigger_type IN ('cron', 'solar', 'auto_off')),
          cron_expression      TEXT,
          solar_event          TEXT,
          solar_offset_minutes INTEGER NOT NULL DEFAULT 0,
          duration_minutes     INTEGER,
          state                INTEGER NOT NULL CHECK(state IN (0, 1)),
          enabled              INTEGER NOT NULL DEFAULT 1,
          created_at           TEXT    NOT NULL DEFAULT (datetime('now')),
          stay_on_minutes      INTEGER,
          rooms                TEXT,
          play                 TEXT,
          CHECK ((device_id IS NULL) <> (scene_id IS NULL)),
          CHECK (scene_id IS NULL OR trigger_type IN ('cron', 'solar'))
        );
        INSERT INTO schedules_v3 (${keep}) SELECT ${keep} FROM schedules;
        DROP TABLE schedules;
        ALTER TABLE schedules_v3 RENAME TO schedules;
        COMMIT;
      `);
    } catch (err) {
      if (db.inTransaction) db.exec('ROLLBACK');
      throw err;
    } finally {
      db.pragma('foreign_keys = ON');
    }
  }

  // ── AuraFlow / sensor subsystem ────────────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS sensors (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      sensor_id           TEXT    NOT NULL UNIQUE,
      type                TEXT    NOT NULL,
      alias               TEXT    NOT NULL,
      config              TEXT,
      first_seen_mac      TEXT,
      last_seen_at        TEXT,
      last_rssi           INTEGER,
      last_uptime_sec     INTEGER,
      last_signal_quality INTEGER,
      firmware_version    TEXT,
      pending_state       TEXT    NOT NULL DEFAULT 'idle' CHECK(pending_state IN ('idle','flowing')),
      pending_count       INTEGER NOT NULL DEFAULT 0,
      snoozed_until       TEXT,
      created_at          TEXT    NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS flow_readings (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      sensor_id       INTEGER NOT NULL REFERENCES sensors(id) ON DELETE CASCADE,
      rate_m3h        REAL    NOT NULL,
      total_m3        REAL,
      signal_quality  INTEGER,
      t_offset_ms     INTEGER NOT NULL DEFAULT 0,
      recorded_at     TEXT    NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_flow_readings_sensor_time
      ON flow_readings(sensor_id, recorded_at);

    CREATE TABLE IF NOT EXISTS flow_events (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      sensor_id    INTEGER NOT NULL REFERENCES sensors(id) ON DELETE CASCADE,
      start_time   TEXT    NOT NULL DEFAULT (datetime('now')),
      end_time     TEXT,
      peak_rate    REAL    NOT NULL DEFAULT 0,
      avg_rate     REAL,
      total_m3     REAL,
      total_m3_start REAL,
      status       TEXT    NOT NULL DEFAULT 'active' CHECK(status IN ('active','closed')),
      alert_level  INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_flow_events_active
      ON flow_events(sensor_id, status);

    CREATE TABLE IF NOT EXISTS flow_event_acks (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id    INTEGER NOT NULL REFERENCES flow_events(id) ON DELETE CASCADE,
      user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      acked_at    TEXT    NOT NULL DEFAULT (datetime('now')),
      reason      TEXT
    );

    CREATE TABLE IF NOT EXISTS notification_preferences (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      channel           TEXT    NOT NULL CHECK(channel IN ('push','email','sms','voice')),
      min_level         INTEGER NOT NULL DEFAULT 1,
      quiet_hours_from  TEXT,
      quiet_hours_to    TEXT,
      enabled           INTEGER NOT NULL DEFAULT 1,
      destination       TEXT,
      UNIQUE(user_id, channel)
    );

    CREATE TABLE IF NOT EXISTS notification_dispatches (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id      INTEGER NOT NULL REFERENCES flow_events(id) ON DELETE CASCADE,
      user_id       INTEGER REFERENCES users(id) ON DELETE SET NULL,
      channel       TEXT    NOT NULL,
      level         INTEGER NOT NULL,
      sent_at       TEXT    NOT NULL DEFAULT (datetime('now')),
      acked_at      TEXT,
      ack_token     TEXT    UNIQUE
    );
    CREATE INDEX IF NOT EXISTS idx_notif_dispatches_event
      ON notification_dispatches(event_id);

    CREATE TABLE IF NOT EXISTS subscription (
      license_key   TEXT PRIMARY KEY,
      tier          TEXT NOT NULL DEFAULT 'free',
      features_json TEXT NOT NULL DEFAULT '[]',
      cached_at     TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at    TEXT,
      grace_until   TEXT
    );
  `);

  // ── AuraFlow Phase 6: shutoff tracking on flow_events ─────────
  // Additive — safe to re-run.
  try { db.exec("ALTER TABLE flow_events ADD COLUMN shutoff_status TEXT NOT NULL DEFAULT 'not_fired'"); } catch {}
  try { db.exec('ALTER TABLE flow_events ADD COLUMN shutoff_fired_at TEXT'); } catch {}
  try { db.exec('ALTER TABLE flow_events ADD COLUMN shutoff_completed_at TEXT'); } catch {}
  try { db.exec('ALTER TABLE flow_events ADD COLUMN shutoff_rate_at_fire REAL'); } catch {}

  // ── AuraFlow stale-sensor detection ────────────────────────────
  try { db.exec('ALTER TABLE sensors ADD COLUMN stale_since TEXT'); } catch {}

  // ── AuraFlow firmware releases (admin-uploaded .bin store) ─────
  // Captured on every successful ingestion so HomeHub knows where to POST
  // /ota when an admin clicks "Update". DHCP-friendly — refreshes on each
  // reading. Static-IP devices never change.
  try { db.exec('ALTER TABLE sensors ADD COLUMN last_ip TEXT'); } catch {}
  // Last-known meter reachability — set on every ingestion. NULL until the
  // first reading from firmware that emits the field. 1=reachable,
  // 0=unreachable (Modbus read failed; device is alive and posting
  // diagnostic heartbeats).
  try { db.exec('ALTER TABLE sensors ADD COLUMN last_meter_reachable INTEGER'); } catch {}
  // The sensor's own key (2026-12-23): it posts readings to /sensors/flow/readings and is asked for by the board's
  // /config and /ota, in place of HomeHub's internal key, which a board on the Wi-Fi shouldn't hold.
  try { db.exec('ALTER TABLE sensors ADD COLUMN device_key TEXT'); } catch {}

  // ── Activity: device changes and their causes ─────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS device_events (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id    INTEGER REFERENCES devices(id) ON DELETE SET NULL,
      device_alias TEXT    NOT NULL,
      kind         TEXT    NOT NULL CHECK(kind IN ('power', 'online')),
      state        INTEGER NOT NULL CHECK(state IN (0, 1)),
      source       TEXT    NOT NULL,
      detail       TEXT,
      via          TEXT,
      user_name    TEXT,             -- kept as text, so it survives the user being removed
      at           TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    CREATE INDEX IF NOT EXISTS idx_device_events_device ON device_events(device_id, kind, id);
    CREATE INDEX IF NOT EXISTS idx_device_events_at ON device_events(at);
  `);

  // ── The alarm system's history (alarmcom/alarmcom.ts): arming, disarming and sensors ──
  db.exec(`
    CREATE TABLE IF NOT EXISTS alarm_events (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      kind       TEXT    NOT NULL CHECK(kind IN ('arm', 'sensor')),
      name       TEXT    NOT NULL,   -- the partition or sensor, as Alarm.com names it
      state      TEXT    NOT NULL,   -- 'armed-away', 'disarmed', 'open', 'closed', …
      source     TEXT    NOT NULL,   -- 'app': from HomeHub; 'outside': the keypad, the Alarm.com app, a door
      user_name  TEXT,               -- who, from HomeHub
      detail     TEXT,
      at         TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    CREATE INDEX IF NOT EXISTS idx_alarm_events_at ON alarm_events(at);
  `);
  // Alarm.com's own id for an event read from its history, so a read twice is saved once.
  try { db.exec('ALTER TABLE alarm_events ADD COLUMN ext_id TEXT'); } catch {}
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_alarm_events_ext ON alarm_events(ext_id) WHERE ext_id IS NOT NULL');

  // ── Camera snapshots (files under data/snapshots) ──────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS camera_snapshots (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id   INTEGER REFERENCES devices(id) ON DELETE SET NULL,
      camera      TEXT    NOT NULL,
      camera_name TEXT    NOT NULL,
      file        TEXT    NOT NULL UNIQUE,
      trigger     TEXT    NOT NULL CHECK(trigger IN ('motion', 'manual')),
      size_bytes  INTEGER NOT NULL,
      taken_at    TEXT    NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_camera_snapshots_taken ON camera_snapshots(taken_at);
    CREATE INDEX IF NOT EXISTS idx_camera_snapshots_device ON camera_snapshots(device_id, taken_at);
  `);
  // 'doorbell' for a snapshot taken when a Ring doorbell was pressed (its trigger is 'motion').
  try { db.exec('ALTER TABLE camera_snapshots ADD COLUMN detail TEXT'); } catch {}
  db.exec('CREATE INDEX IF NOT EXISTS idx_camera_snapshots_camera ON camera_snapshots(camera, id)');

  // ── IP cameras reached directly on the home network (ONVIF / RTSP) ──
  // URLs are kept without the login, which has its own columns.
  db.exec(`
    CREATE TABLE IF NOT EXISTS ip_cameras (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      name         TEXT    NOT NULL,
      host         TEXT    NOT NULL,
      onvif_port   INTEGER,                 -- NULL: added by its RTSP address, no ONVIF
      username     TEXT    NOT NULL DEFAULT '',
      password     TEXT    NOT NULL DEFAULT '',
      main_url     TEXT    NOT NULL,
      sub_url      TEXT,
      snapshot_url TEXT,
      quality      TEXT    NOT NULL DEFAULT 'main' CHECK(quality IN ('main', 'sub')),
      maker        TEXT,
      model        TEXT,
      can_pan      INTEGER NOT NULL DEFAULT 0,
      motion       INTEGER NOT NULL DEFAULT 1,
      created_at   TEXT    NOT NULL DEFAULT (datetime('now'))
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS firmware_releases (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      target      TEXT    NOT NULL DEFAULT 'auraflow-mainline',
      version     TEXT    NOT NULL,
      filename    TEXT    NOT NULL UNIQUE,
      sha256      TEXT    NOT NULL,
      size_bytes  INTEGER NOT NULL,
      notes       TEXT,
      uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      uploaded_at TEXT    NOT NULL DEFAULT (datetime('now')),
      UNIQUE(target, version)
    );
    CREATE INDEX IF NOT EXISTS idx_firmware_target_uploaded
      ON firmware_releases(target, uploaded_at DESC);
  `);

  // ── Matter: HomeHub's own Matter identity and its paired devices ──
  // Kept here rather than in files, so backups and restores carry it: losing
  // it means pairing every Matter device again. It holds private keys.
  db.exec(`
    CREATE TABLE IF NOT EXISTS matter_storage (
      namespace TEXT NOT NULL,
      context   TEXT NOT NULL,
      key       TEXT NOT NULL,
      value     TEXT NOT NULL,
      PRIMARY KEY (namespace, context, key)
    );
  `);

  // ── Thermostats: each one's comfort range and limits, in °C ──
  // comfort: where the home should be when people are in and awake, for advice and the card.
  // allowed: the most that Chat, voice, schedules and scenes may ever set, for nights and time away too.
  db.exec(`
    CREATE TABLE IF NOT EXISTS thermostats (
      device_id     INTEGER PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
      comfort_low   REAL    NOT NULL,
      comfort_high  REAL    NOT NULL,
      allowed_low   REAL    NOT NULL,
      allowed_high  REAL    NOT NULL,
      last_mode     TEXT
    );
  `);
  // When the temperature schedule last looked for changes due, so one missed while HomeHub was down is made when it's back.
  try { db.exec('ALTER TABLE thermostats ADD COLUMN schedule_checked_at TEXT'); } catch {}
  // A thermostat's temperature schedule: on these days (bit 0 Sunday … bit 6 Saturday), at a time
  // or at sunrise or sunset, set the heating and cooling targets (°C). The mode is left alone.
  db.exec(`
    CREATE TABLE IF NOT EXISTS thermostat_schedule (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id     INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
      days          INTEGER NOT NULL CHECK(days BETWEEN 1 AND 127),
      at_minute     INTEGER CHECK(at_minute BETWEEN 0 AND 1439),
      solar_event   TEXT    CHECK(solar_event IN ('sunrise', 'sunset')),
      solar_offset  INTEGER NOT NULL DEFAULT 0,
      heat          REAL,
      cool          REAL,
      enabled       INTEGER NOT NULL DEFAULT 1,
      created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
      CHECK ((at_minute IS NULL) <> (solar_event IS NULL)),
      CHECK (heat IS NOT NULL OR cool IS NOT NULL)
    );
    CREATE INDEX IF NOT EXISTS idx_thermostat_schedule ON thermostat_schedule(device_id);
  `);

  // ── Thermostat history ──
  // samples: every 5 minutes, for the day chart. runs: each time heating or cooling ran,
  // from the thermostat's own reports, for running hours. outdoor_hours: the outdoor
  // temperature each hour of the home's local time, for degree-days.
  db.exec(`
    CREATE TABLE IF NOT EXISTS thermostat_samples (
      device_id   INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
      at          TEXT    NOT NULL,
      temperature REAL,
      heat        REAL,
      cool        REAL,
      mode        TEXT,
      running     TEXT,
      PRIMARY KEY (device_id, at)
    );
    CREATE TABLE IF NOT EXISTS thermostat_runs (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id   INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
      kind        TEXT    NOT NULL,
      started_at  TEXT    NOT NULL,
      ended_at    TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_thermostat_runs ON thermostat_runs(device_id, started_at);
    CREATE TABLE IF NOT EXISTS outdoor_hours (
      hour    TEXT PRIMARY KEY,
      temp_c  REAL NOT NULL
    );
  `);

  // ── Energy ──
  // homehub_uptime: when HomeHub was running, so time it wasn't watching isn't counted as on.
  // device_energy_days: each device's hours on and measured energy per local day, kept for
  // good: the activity they're made from is only kept for a while.
  db.exec(`
    CREATE TABLE IF NOT EXISTS homehub_uptime (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      started_at  TEXT NOT NULL,
      last_seen   TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS device_energy_days (
      device_id     INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
      day           TEXT    NOT NULL,
      on_seconds    REAL    NOT NULL,
      known_seconds REAL    NOT NULL,
      measured_wh   REAL,
      PRIMARY KEY (device_id, day)
    );
  `);
  // A thermostat's heating and cooling system, for estimating what its running hours cost.
  try { db.exec('ALTER TABLE thermostats ADD COLUMN heat_system TEXT'); } catch {}
  try { db.exec('ALTER TABLE thermostats ADD COLUMN heat_size REAL'); } catch {}
  try { db.exec('ALTER TABLE thermostats ADD COLUMN cool_system TEXT'); } catch {}
  try { db.exec('ALTER TABLE thermostats ADD COLUMN cool_size REAL'); } catch {}
  // Zones on one heating and cooling unit: the thermostat whose system this one shares, so the unit is counted once.
  try { db.exec('ALTER TABLE thermostats ADD COLUMN shares_system_with INTEGER'); } catch {}

  // ── Family invites: a QR code that lets someone make their own login ──
  // Only a hash of the code is kept, so a copy of the DB can't be used to join.
  db.exec(`
    CREATE TABLE IF NOT EXISTS invites (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      code_hash   TEXT    NOT NULL UNIQUE,
      created_by  INTEGER REFERENCES users(id) ON DELETE CASCADE,
      expires_at  TEXT    NOT NULL,
      max_uses    INTEGER NOT NULL,
      uses        INTEGER NOT NULL DEFAULT 0,
      cancelled   INTEGER NOT NULL DEFAULT 0,
      created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);

  // ── Family: daily check-ins and spoken reminders ───────────────
  // Times are the home's local "HH:MM"; days are local weekdays, 0 = Sunday.
  db.exec(`
    CREATE TABLE IF NOT EXISTS checkins (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      name          TEXT    NOT NULL,
      enabled       INTEGER NOT NULL DEFAULT 1,
      from_time     TEXT    NOT NULL DEFAULT '05:00',
      by_time       TEXT    NOT NULL DEFAULT '11:00',
      days          TEXT    NOT NULL DEFAULT '0123456',
      devices       TEXT,              -- JSON list of device ids that count; null: all
      motion        TEXT,              -- JSON list of motion rule ids; null: all but Ring cameras
      app_users     TEXT,              -- JSON list of user names whose app use counts; null: everyone
      voice         INTEGER NOT NULL DEFAULT 1,
      water         INTEGER NOT NULL DEFAULT 1,
      paused_until  TEXT,              -- a local day, YYYY-MM-DD, last day paused
      last_day      TEXT,              -- the local day last checked
      last_result   TEXT,              -- ok | alerted | all-clear | missed | away
      last_sign_at  TEXT,
      last_sign     TEXT,
      alerted_at    TEXT,
      created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE TABLE IF NOT EXISTS reminders (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      text          TEXT    NOT NULL,
      language      TEXT    NOT NULL DEFAULT 'auto',
      at_time       TEXT    NOT NULL,
      days          TEXT    NOT NULL DEFAULT '0123456',
      enabled       INTEGER NOT NULL DEFAULT 1,
      last_day      TEXT,
      last_status   TEXT,
      last_said_at  TEXT,
      created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    -- Motion a sensor reported, so a check-in can count it: kept as long as Activity.
    CREATE TABLE IF NOT EXISTS motion_seen (
      id       INTEGER PRIMARY KEY AUTOINCREMENT,
      rule_id  INTEGER NOT NULL,
      at       TEXT    NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_motion_seen_at ON motion_seen(at);

    -- Calls for help (SOS): by voice, a button or the app. Times are ISO.
    CREATE TABLE IF NOT EXISTS sos_alerts (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      started_at     TEXT    NOT NULL,
      via            TEXT    NOT NULL CHECK(via IN ('voice', 'button', 'app')),
      place          TEXT,
      who            TEXT,
      lang           TEXT,
      heard          TEXT,
      rounds         INTEGER NOT NULL DEFAULT 0,
      last_round_at  TEXT,
      told           TEXT,
      acked_at       TEXT,
      acked_by       TEXT,
      cancelled_at   TEXT,
      cancelled_by   TEXT,
      ended_at       TEXT
    );

    -- A reminder that asks back ("食咗藥未呀？"): one row a day, with the answer.
    CREATE TABLE IF NOT EXISTS reminder_asks (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      reminder_id  INTEGER NOT NULL REFERENCES reminders(id) ON DELETE CASCADE,
      day          TEXT    NOT NULL,
      first_at     TEXT    NOT NULL,
      last_at      TEXT    NOT NULL,
      asks         INTEGER NOT NULL DEFAULT 1,
      answer       TEXT,
      answered_at  TEXT,
      answered_by  TEXT,
      told_at      TEXT,
      UNIQUE(reminder_id, day)
    );

    -- A panel monitor's energy by hour (local "YYYY-MM-DDTHH") and clamp, from its running totals.
    CREATE TABLE IF NOT EXISTS panel_hours (
      hour     TEXT NOT NULL,
      channel  TEXT NOT NULL,
      wh       REAL NOT NULL,
      PRIMARY KEY (hour, channel)
    );
    -- The last running total read from each clamp, so time HomeHub was off is still counted.
    CREATE TABLE IF NOT EXISTS panel_counters (
      channel  TEXT PRIMARY KEY,
      wh       REAL NOT NULL,
      at       TEXT NOT NULL
    );

    -- Buttons that call for help: a press visits /sos/<token>/help, a double press /sos/<token>/cancel.
    CREATE TABLE IF NOT EXISTS sos_buttons (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT    NOT NULL,
      token       TEXT    NOT NULL UNIQUE,
      last_used_at TEXT,
      created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);
  try { db.exec('ALTER TABLE reminders ADD COLUMN ask INTEGER NOT NULL DEFAULT 0'); } catch {}
  // A one-time reminder's day ("remind me at 3 to call the doctor"); null repeats on its days.
  try { db.exec('ALTER TABLE reminders ADD COLUMN on_day TEXT'); } catch {}
  // A PIN that unlocks a shared screen (the wall display) signed in as this person; hashed like passwords.
  try { db.exec('ALTER TABLE users ADD COLUMN lock_pin TEXT'); } catch {}
  // Settings → People: "Home Wi-Fi only", and when and from where each person last used HomeHub (auth/home-only.ts).
  try { db.exec('ALTER TABLE users ADD COLUMN home_only INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE users ADD COLUMN last_seen_at TEXT'); } catch {}
  try { db.exec('ALTER TABLE users ADD COLUMN last_seen_where TEXT'); } catch {}
  // What the family calls each person (卓羲, Grandma), for the intercom: a JSON list (routes/users.ts).
  try { db.exec('ALTER TABLE users ADD COLUMN nicknames TEXT'); } catch {}
  // The language of their Shopping page and Shop mode (en, yue, zh, vi; null: English), set in Settings → Preferences.
  try { db.exec('ALTER TABLE users ADD COLUMN ui_lang TEXT'); } catch {}

  // A check-in can ask at home before telling the family: "亞娘，你冇事吖嘛？"
  try { db.exec('ALTER TABLE checkins ADD COLUMN ask_first INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec("ALTER TABLE checkins ADD COLUMN ask_lang TEXT NOT NULL DEFAULT 'auto'"); } catch {}
  // A quiet spell: no sign for quiet_hours (3, 4 or 6; null: off) between quiet_from and quiet_to, after the
  // morning's check. quiet_state: null, 'asking' or 'alerted'; quiet_spell: when the reported quiet began;
  // quiet_since: quiet counts from no earlier than this (after "I'm OK" with nothing else seen).
  try { db.exec('ALTER TABLE checkins ADD COLUMN quiet_hours INTEGER'); } catch {}
  try { db.exec("ALTER TABLE checkins ADD COLUMN quiet_from TEXT NOT NULL DEFAULT '08:00'"); } catch {}
  try { db.exec("ALTER TABLE checkins ADD COLUMN quiet_to TEXT NOT NULL DEFAULT '21:00'"); } catch {}
  try { db.exec('ALTER TABLE checkins ADD COLUMN quiet_state TEXT'); } catch {}
  try { db.exec('ALTER TABLE checkins ADD COLUMN quiet_spell TEXT'); } catch {}
  try { db.exec('ALTER TABLE checkins ADD COLUMN quiet_since TEXT'); } catch {}
  try { db.exec('ALTER TABLE checkins ADD COLUMN quiet_ask_id INTEGER'); } catch {}
  try { db.exec('ALTER TABLE checkins ADD COLUMN quiet_alerted_at TEXT'); } catch {}
  db.exec(`
    -- A check-in's question at home, one row a day: answer 'yes' (I'm OK) or 'no' (I'm not).
    CREATE TABLE IF NOT EXISTS checkin_asks (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      checkin_id   INTEGER NOT NULL REFERENCES checkins(id) ON DELETE CASCADE,
      day          TEXT    NOT NULL,
      lang         TEXT    NOT NULL,
      first_at     TEXT    NOT NULL,
      last_at      TEXT    NOT NULL,
      asks         INTEGER NOT NULL DEFAULT 1,
      said         INTEGER NOT NULL DEFAULT 0,   -- how many of the asks a speaker said
      answer       TEXT,
      answered_at  TEXT,
      closed_at    TEXT,
      UNIQUE(checkin_id, day)
    );

    -- The dashboard's map: a picture of each floor (a photo, a sketch, the robot's map), kept here
    -- so the daily backup has it, and where each room is on it.
    CREATE TABLE IF NOT EXISTS floor_maps (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT    NOT NULL,
      position    INTEGER NOT NULL DEFAULT 0,
      image       BLOB    NOT NULL,
      mime        TEXT    NOT NULL,
      updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    -- x and y: where on the picture, as a share (0–1) of its width and height.
    CREATE TABLE IF NOT EXISTS floor_pins (
      floor_id  INTEGER NOT NULL REFERENCES floor_maps(id) ON DELETE CASCADE,
      room      TEXT    NOT NULL,
      x         REAL    NOT NULL,
      y         REAL    NOT NULL,
      PRIMARY KEY (floor_id, room)
    );

    -- Where each door and window sensor on the alarm is on a floor's picture (docs/FLOOR_MAP.md): open ones show there.
    CREATE TABLE IF NOT EXISTS floor_sensor_pins (
      floor_id  INTEGER NOT NULL REFERENCES floor_maps(id) ON DELETE CASCADE,
      sensor_id TEXT    NOT NULL,
      x         REAL    NOT NULL,
      y         REAL    NOT NULL,
      PRIMARY KEY (floor_id, sensor_id)
    );

    -- Wave sensors (wave/wave.ts): a gesture sensor on the home network. password opens its web
    -- server's event stream, where it says each gesture.
    CREATE TABLE IF NOT EXISTS wave_sensors (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      name            TEXT    NOT NULL,
      host            TEXT    NOT NULL,
      password        TEXT,
      last_gesture    TEXT,
      last_gesture_at TEXT,
      created_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    -- What each gesture does: a device switched on, off or over (power 'on', 'off' or 'toggle'), or a scene.
    CREATE TABLE IF NOT EXISTS wave_gestures (
      sensor_id  INTEGER NOT NULL REFERENCES wave_sensors(id) ON DELETE CASCADE,
      gesture    TEXT    NOT NULL,
      device_id  INTEGER REFERENCES devices(id) ON DELETE CASCADE,
      scene_id   INTEGER REFERENCES scenes(id) ON DELETE CASCADE,
      power      TEXT,
      PRIMARY KEY (sensor_id, gesture)
    );

    -- The household's shopping list (family/shopping.ts). ticked_at: put in the cart, until Done shopping.
    CREATE TABLE IF NOT EXISTS shopping_items (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      name       TEXT    NOT NULL,
      added_by   TEXT,
      added_at   TEXT    NOT NULL,
      ticked_at  TEXT,
      ticked_by  TEXT
    );
    -- A trip to the shops: what it cost, typed in or read from the receipt. day: the home's local
    -- YYYY-MM-DD; money in cents. source: 'typed' or 'receipt'.
    CREATE TABLE IF NOT EXISTS shopping_trips (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      day          TEXT    NOT NULL,
      store        TEXT,
      total_cents  INTEGER NOT NULL,
      tax_cents    INTEGER,
      source       TEXT    NOT NULL DEFAULT 'typed' CHECK (source IN ('typed', 'receipt')),
      added_by     TEXT,
      created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    CREATE INDEX IF NOT EXISTS idx_shopping_trips_day ON shopping_trips(day);
    -- What was bought on a trip: from the receipt with prices, or the list's ticked items without.
    CREATE TABLE IF NOT EXISTS shopping_trip_items (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      trip_id      INTEGER NOT NULL REFERENCES shopping_trips(id) ON DELETE CASCADE,
      name         TEXT    NOT NULL,
      price_cents  INTEGER,
      quantity     REAL,
      category     TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_shopping_trip_items_trip ON shopping_trip_items(trip_id);
    -- What the household buys, whatever it's called (family/products.ts). slug: plain English, singular, lower
    -- case ("milk", "bok choy"). keeps_days: fresh food's days once bought; null keeps. fixed: the household
    -- edited it, so receipts no longer change it.
    CREATE TABLE IF NOT EXISTS shopping_products (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      slug          TEXT    NOT NULL UNIQUE,
      name_en       TEXT    NOT NULL,
      name_yue      TEXT,
      name_zh       TEXT,
      name_vi       TEXT,
      category      TEXT,
      keeps_days    INTEGER,
      remind        TEXT    NOT NULL DEFAULT 'yes' CHECK (remind IN ('yes', 'never')),
      snooze_until  TEXT,
      fixed         INTEGER NOT NULL DEFAULT 0
    );
    -- Every name a product has been read or said by (sameKey of it), so what people say finds it.
    -- source: 'receipt', 'list', 'claude' or 'household'.
    CREATE TABLE IF NOT EXISTS shopping_product_names (
      name_key    TEXT    PRIMARY KEY,
      product_id  INTEGER NOT NULL REFERENCES shopping_products(id) ON DELETE CASCADE,
      source      TEXT    NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_shopping_product_names_product ON shopping_product_names(product_id);
  `);
  // A gesture's devices, several since 2026-12-10 (wave_gestures.device_id was the one device before).
  db.exec(`
    CREATE TABLE IF NOT EXISTS wave_gesture_devices (
      sensor_id  INTEGER NOT NULL REFERENCES wave_sensors(id) ON DELETE CASCADE,
      gesture    TEXT    NOT NULL,
      device_id  INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
      PRIMARY KEY (sensor_id, gesture, device_id)
    );
  `);
  // The wave sensor's hardware address, noted as it connects, so it's followed to a new address (wave/wave.ts).
  try { db.exec('ALTER TABLE wave_sensors ADD COLUMN net_mac TEXT'); } catch {}
  // A trip's item: which product it is, its unit ('lb', 'kg', 'oz', 'each'), and, for fresh food, when it was
  // used up or thrown out (wasted = 1).
  // Why HomeHub put an item on the list, when it did: 'dinner:<recipe id>' (a dinner idea's Add to list) or 'low'
  // (running low). Null for what someone typed or said.
  try { db.exec('ALTER TABLE shopping_items ADD COLUMN added_for TEXT'); } catch {}
  // In the cart, while shopping (Shop mode): how many (or pounds) and what one (or a pound) costs, typed in the shop.
  // A trip saved without a receipt keeps them as its lines' prices.
  try { db.exec('ALTER TABLE shopping_items ADD COLUMN cart_quantity REAL'); } catch {}
  try { db.exec('ALTER TABLE shopping_items ADD COLUMN cart_price_cents INTEGER'); } catch {}
  try { db.exec('ALTER TABLE shopping_items ADD COLUMN cart_unit TEXT'); } catch {}
  // Set aside at one shop while going on to another (2026-12-23): bought there, waiting for its receipt to be read
  // or its total typed. The shop as it was named, and the day. Still in the cart (ticked_at), but not this shop's.
  try { db.exec('ALTER TABLE shopping_items ADD COLUMN held_store TEXT'); } catch {}
  try { db.exec('ALTER TABLE shopping_items ADD COLUMN held_day TEXT'); } catch {}
  // The part of the store someone moved a thing to in Shop mode (2026-12-21, family/aisles.ts), by its name, so it
  // stays there on every list after.
  db.exec('CREATE TABLE IF NOT EXISTS shopping_aisles (name_key TEXT PRIMARY KEY, category TEXT NOT NULL)');
  try { db.exec('ALTER TABLE shopping_trip_items ADD COLUMN product_id INTEGER REFERENCES shopping_products(id) ON DELETE SET NULL'); } catch {}
  try { db.exec('ALTER TABLE shopping_trip_items ADD COLUMN unit TEXT'); } catch {}
  try { db.exec('ALTER TABLE shopping_trip_items ADD COLUMN used_at TEXT'); } catch {}
  try { db.exec('ALTER TABLE shopping_trip_items ADD COLUMN wasted INTEGER'); } catch {}
  // In the freezer (2026-12-18, family/use-soon.ts): frozen_at, the day it went in (the day bought, unless said);
  // thawed_at, the day it came out, after which it's fresh food again for a couple of days. "Froze it" before this
  // was kept as used_at with wasted = 0: those move into the freezer once, as the column is added.
  try {
    db.exec('ALTER TABLE shopping_trip_items ADD COLUMN frozen_at TEXT');
    db.exec('UPDATE shopping_trip_items SET frozen_at = used_at, used_at = NULL, wasted = NULL WHERE used_at IS NOT NULL AND wasted = 0');
  } catch {}
  try { db.exec('ALTER TABLE shopping_trip_items ADD COLUMN thawed_at TEXT'); } catch {}
  // A restaurant's bill (2026-12-14): kept for spending, apart from groceries, with no items, so prices, the kitchen
  // and the list aren't touched. tip_cents: the tip, when the receipt shows one.
  try { db.exec("ALTER TABLE shopping_trips ADD COLUMN kind TEXT NOT NULL DEFAULT 'groceries'"); } catch {}
  try { db.exec('ALTER TABLE shopping_trips ADD COLUMN tip_cents INTEGER'); } catch {}
  // An online order brought in from a shop's file (2026-12-24, docs/ONLINE_PURCHASES_PLAN.md): the shop's order
  // number, so importing the same file again adds nothing. kind 'online' for what isn't groceries.
  try { db.exec('ALTER TABLE shopping_trips ADD COLUMN order_ref TEXT'); } catch {}
  db.exec('CREATE INDEX IF NOT EXISTS idx_shopping_trips_order ON shopping_trips(order_ref)');
  // Deleted scenes, kept 30 days so they can be brought back (activity/deleted-scenes.ts, 2026-12-25).
  db.exec(`
    CREATE TABLE IF NOT EXISTS deleted_scenes (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      scene_id   INTEGER NOT NULL,
      name       TEXT    NOT NULL,
      snapshot   TEXT    NOT NULL,   -- the scene, its devices, schedules and gestures, as JSON
      user_name  TEXT,
      at         TEXT    NOT NULL
    );
  `);
  db.exec('CREATE INDEX IF NOT EXISTS idx_shopping_trip_items_product ON shopping_trip_items(product_id)');
  // Dishes the family made (family/dinner.ts): "We made it" on a dinner idea. One a dish a day; made_by is the user.
  db.exec(`
    CREATE TABLE IF NOT EXISTS dinner_made (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      recipe_id  TEXT    NOT NULL,
      day        TEXT    NOT NULL,
      made_by    INTEGER,
      UNIQUE (recipe_id, day)
    );
  `);
  // The household's own recipes (family/recipes/own.ts): names and card as JSON in the four languages, written in
  // source_lang; original is the recipe as it was written or read from a photo. version: the card's format.
  db.exec(`
    CREATE TABLE IF NOT EXISTS household_recipes (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      label       TEXT,
      added_by    INTEGER,
      source_lang TEXT    NOT NULL,
      original    TEXT,
      cuisine     TEXT    NOT NULL,
      names       TEXT    NOT NULL,
      card        TEXT    NOT NULL,
      version     INTEGER NOT NULL DEFAULT 1,
      created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
      updated_at  TEXT    NOT NULL DEFAULT (datetime('now'))
    );
  `);
  // Tai chi times (family/movement/times.ts): a speaker asks someone at a set time if they'd like to do a routine,
  // and leads it on a yes. One invitation row a time a day: asks, the answer, whether it started, or why it wasn't asked.
  db.exec(`
    CREATE TABLE IF NOT EXISTS movement_times (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      name      TEXT,
      at_time   TEXT    NOT NULL,
      days      TEXT    NOT NULL DEFAULT '0123456',
      routine   TEXT    NOT NULL,
      speaker   TEXT    NOT NULL,
      lang      TEXT    NOT NULL,
      enabled   INTEGER NOT NULL DEFAULT 1,
      last_day  TEXT
    );
    CREATE TABLE IF NOT EXISTS movement_invites (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      time_id      INTEGER NOT NULL REFERENCES movement_times(id) ON DELETE CASCADE,
      day          TEXT    NOT NULL,
      first_at     TEXT    NOT NULL,
      last_at      TEXT    NOT NULL,
      asks         INTEGER NOT NULL DEFAULT 0,
      answer       TEXT,
      answered_at  TEXT,
      started      INTEGER NOT NULL DEFAULT 0,
      note         TEXT,
      UNIQUE(time_id, day)
    );

    -- Bluetooth relays (ESPHome Bluetooth proxies) the voice bridge reads the bathroom scale through
    -- (body/relays.ts). api_key: the relay's ESPHome API encryption key, never sent back to the app.
    CREATE TABLE IF NOT EXISTS ble_relays (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT    NOT NULL,
      host        TEXT    NOT NULL,
      api_key     TEXT    NOT NULL,
      created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    -- Who steps on the scale (body/body.ts): what body composition is worked out from. user_id: their
    -- HomeHub account, if they have one (null for a child without one).
    CREATE TABLE IF NOT EXISTS body_people (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT    NOT NULL,
      user_id     INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
      sex         TEXT    NOT NULL CHECK(sex IN ('male', 'female')),
      birth_date  TEXT    NOT NULL,
      height_cm   REAL    NOT NULL,
      athlete     INTEGER NOT NULL DEFAULT 0,
      unit        TEXT    NOT NULL CHECK(unit IN ('lb', 'kg')),
      created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    -- Each weigh-in. person_id null: not yet known whose (asked in the app). guessed: matched by weight,
    -- not chosen by someone. resistance: ohms from the scale's feet pads, null with shoes on.
    CREATE TABLE IF NOT EXISTS weigh_ins (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      at          TEXT    NOT NULL,
      person_id   INTEGER REFERENCES body_people(id) ON DELETE CASCADE,
      weight_kg   REAL    NOT NULL,
      resistance  INTEGER,
      guessed     INTEGER NOT NULL DEFAULT 0,
      scale       TEXT,
      address     TEXT,
      relay_id    INTEGER REFERENCES ble_relays(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS weigh_ins_person_at ON weigh_ins(person_id, at);
    -- Well-being (body/wellbeing.ts, docs/WELLBEING_PLAN.md): what HomeHub knows to work out each person's
    -- targets. protein_limited / fluids_limited: a doctor asked them to limit it (no number is shown until they
    -- enter theirs); asked_limits: that question was answered. overrides: JSON { protein?: 120, water?: 6, ... },
    -- numbers they entered ("my doctor gave me a different number"). shared_with_admins: admins may see the goal.
    CREATE TABLE IF NOT EXISTS wellbeing_profiles (
      person_id          INTEGER PRIMARY KEY REFERENCES body_people(id) ON DELETE CASCADE,
      protein_limited    INTEGER NOT NULL DEFAULT 0,
      fluids_limited     INTEGER NOT NULL DEFAULT 0,
      asked_limits       INTEGER NOT NULL DEFAULT 0,
      overrides          TEXT,
      shared_with_admins INTEGER NOT NULL DEFAULT 0
    );
    -- Each person's goals over time: ended null is the current one. Days are the home's (YYYY-MM-DD).
    CREATE TABLE IF NOT EXISTS wellbeing_goals (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      person_id   INTEGER NOT NULL REFERENCES body_people(id) ON DELETE CASCADE,
      goal        TEXT    NOT NULL,
      started     TEXT    NOT NULL,
      ended       TEXT
    );
    CREATE INDEX IF NOT EXISTS wellbeing_goals_person ON wellbeing_goals(person_id, ended);
    -- One question a day (body/daily.ts): each answer, on the day it was asked (asked_day) and about (day: the
    -- day before for "yesterday?" questions). answer: JSON { foods: [...] } | { none } | { n } | { minutes } |
    -- { yes } | { sleep } | { skipped } ("Skip today"). via: app | push | speaker | fill (filled in by hand). Answering again replaces it.
    CREATE TABLE IF NOT EXISTS wellbeing_answers (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      person_id   INTEGER NOT NULL REFERENCES body_people(id) ON DELETE CASCADE,
      asked_day   TEXT    NOT NULL,
      day         TEXT    NOT NULL,
      topic       TEXT    NOT NULL,
      question_id TEXT    NOT NULL,
      answer      TEXT    NOT NULL,
      via         TEXT    NOT NULL,
      at          TEXT    NOT NULL,
      UNIQUE (person_id, asked_day, question_id)
    );
    -- A goal belongs to the account the profile is linked to. When the link changes (an admin relinks or
    -- unlinks it, or the account is deleted), the goal, the doctor answers and the person's own numbers go,
    -- so nobody else (an admin who'd then look after the profile) reads them.
    CREATE TRIGGER IF NOT EXISTS wellbeing_owner_changed AFTER UPDATE OF user_id ON body_people
      WHEN OLD.user_id IS NOT NEW.user_id
    BEGIN
      DELETE FROM wellbeing_goals WHERE person_id = NEW.id;
      DELETE FROM wellbeing_profiles WHERE person_id = NEW.id;
    END;
  `);
  // The answers go too when a profile changes hands (the trigger above was made before they existed).
  db.exec(`DROP TRIGGER IF EXISTS wellbeing_owner_changed_answers;
    CREATE TRIGGER wellbeing_owner_changed_answers AFTER UPDATE OF user_id ON body_people
      WHEN OLD.user_id IS NOT NEW.user_id
    BEGIN
      DELETE FROM wellbeing_answers WHERE person_id = NEW.id;
    END;`);
  // ask_push: a push to their phone after a morning weigh-in, asking today's question (on unless turned off);
  // pushed_day: the day it last did, so it's once a day.
  try { db.exec('ALTER TABLE wellbeing_profiles ADD COLUMN ask_push INTEGER NOT NULL DEFAULT 1'); } catch {}
  try { db.exec('ALTER TABLE wellbeing_profiles ADD COLUMN pushed_day TEXT'); } catch {}
  // ask_speaker / speaker_lang: the voice speaker that asks today's question after a morning weigh-in, and in which
  // language (null: not on a speaker). wellbeing_asks: each time a speaker asked (body/speaker-ask.ts), once a day.
  try { db.exec('ALTER TABLE wellbeing_profiles ADD COLUMN ask_speaker TEXT'); } catch {}
  try { db.exec('ALTER TABLE wellbeing_profiles ADD COLUMN speaker_lang TEXT'); } catch {}
  db.exec(`CREATE TABLE IF NOT EXISTS wellbeing_asks (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      person_id   INTEGER NOT NULL REFERENCES body_people(id) ON DELETE CASCADE,
      day         TEXT    NOT NULL,
      question_id TEXT    NOT NULL,
      lang        TEXT    NOT NULL,
      speaker     TEXT    NOT NULL,
      first_at    TEXT    NOT NULL,
      last_at     TEXT    NOT NULL,
      asks        INTEGER NOT NULL DEFAULT 1,
      answered_at TEXT,
      closed_at   TEXT
    );
    CREATE INDEX IF NOT EXISTS wellbeing_asks_person_day ON wellbeing_asks(person_id, day);
    DROP TRIGGER IF EXISTS wellbeing_owner_changed_asks;
    CREATE TRIGGER wellbeing_owner_changed_asks AFTER UPDATE OF user_id ON body_people
      WHEN OLD.user_id IS NOT NEW.user_id
    BEGIN
      DELETE FROM wellbeing_asks WHERE person_id = NEW.id;
    END;`);
  // A relay HomeHub found on the network and set up itself: mac from its announcement; key_set 0 while the
  // key HomeHub made hasn't reached the relay yet (the bridge gives it over, body/relays.ts).
  try { db.exec('ALTER TABLE ble_relays ADD COLUMN mac TEXT'); } catch {}
  try { db.exec('ALTER TABLE ble_relays ADD COLUMN key_set INTEGER NOT NULL DEFAULT 1'); } catch {}
  // Where it was when the admin added it: its key is given there and nowhere else.
  try { db.exec('ALTER TABLE ble_relays ADD COLUMN found_address TEXT'); } catch {}
}
