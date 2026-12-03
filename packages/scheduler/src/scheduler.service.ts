import cron, { type ScheduledTask } from 'node-cron';
import Database from 'better-sqlite3';
import pino from 'pino';
import { nextSolarEventTime, type SolarEvent } from './solar';
import { readSecret } from './secrets';

function isTimezone(tz: string): boolean {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

const logger = pino(
  process.env.NODE_ENV === 'production'
    ? {}
    : { transport: { target: 'pino-pretty', options: { colorize: true } } }
);

interface ScheduleRow {
  id: number;
  /** The device it switches; null when it runs a scene. */
  device_id: number | null;
  /** The scene it runs instead. Older databases lack it. */
  scene_id?: number | null;
  label: string;
  trigger_type: 'cron' | 'solar' | 'auto_off';
  cron_expression: string | null;
  solar_event: SolarEvent | null;
  solar_offset_minutes: number;
  duration_minutes: number | null;
  /** On a Turn ON schedule: the backend turns the device off this many minutes later. Older databases lack it. */
  stay_on_minutes?: number | null;
  /** A robot vacuum's Clean schedule: its rooms' keys, as JSON. Older databases lack it. */
  rooms?: string | null;
  /** A Sonos Play schedule: the favorite it starts, as JSON { id, title }. Older databases lack it. */
  play?: string | null;
  state: number;
  enabled: number;
}

/** A Clean schedule's room keys, or null for the whole house (and for anything unreadable). */
function roomsOf(row: ScheduleRow): string[] | null {
  if (!row.rooms) return null;
  try {
    const keys: unknown = JSON.parse(row.rooms);
    return Array.isArray(keys) && keys.length ? keys.filter((k): k is string => typeof k === 'string') : null;
  } catch { return null; }
}

export class SchedulerService {
  private cronJobs      = new Map<number, ScheduledTask>();
  private solarTimers   = new Map<number, NodeJS.Timeout>();
  private autoOffTimers = new Map<number, NodeJS.Timeout>();
  /** Works out the day's sunrise and sunset times just after midnight. */
  private dailyRefresh: ScheduledTask | null = null;
  /**
   * The home's time zone, handed to every clock job. node-cron keeps the first
   * time zone it sees for jobs given none, which is the container's (UTC),
   * so a later change to process.env.TZ never reached them.
   */
  private tz: string | undefined;

  private lat = 37.7749;
  private lon = -122.4194;
  private readonly backendUrl: string;
  private readonly internalKey: string;
  private db: Database.Database;

  constructor(db: Database.Database) {
    this.db          = db;
    this.backendUrl  = process.env.BACKEND_URL   || 'http://backend:3000';
    this.internalKey = readSecret('INTERNAL_API_KEY');
    // Remember .env's TZ, so it stays the fallback after this process changes TZ.
    this.envTz       = process.env.TZ ?? '';
  }

  private readonly envTz: string;

  /**
   * Location and time zone from Settings → Home (the settings table), else
   * .env. Read on every load, so a change in Settings applies on the next
   * reload, which the backend triggers when they're saved.
   */
  applyHomeSettings(): void {
    let rows: { key: string; value: string }[] = [];
    try {
      rows = this.db.prepare("SELECT key, value FROM settings WHERE key IN ('home_latitude', 'home_longitude', 'home_timezone')")
        .all() as { key: string; value: string }[];
    } catch (err) {
      logger.warn({ err }, 'Could not read home settings; using .env');
    }
    const saved = new Map(rows.map((r) => [r.key, r.value]));
    const num = (v: string | undefined) => (v === undefined || v.trim() === '' ? NaN : Number(v));

    let lat = num(saved.get('home_latitude')), lon = num(saved.get('home_longitude'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) { lat = num(process.env.LATITUDE); lon = num(process.env.LONGITUDE); }
    if (Number.isFinite(lat) && Number.isFinite(lon)) { this.lat = lat; this.lon = lon; }

    const tz = saved.get('home_timezone') || process.env.TIMEZONE || this.envTz;
    if (tz && isTimezone(tz)) process.env.TZ = tz;   // Node applies a TZ change straight away
    this.tz = process.env.TZ && isTimezone(process.env.TZ) ? process.env.TZ : undefined;

    if (this.lat === 37.7749 && this.lon === -122.4194) {
      logger.warn('No home location set (Settings → Home), so solar schedules use San Francisco times');
    }
  }

  /** Load all enabled schedules from DB and register their jobs. */
  load(): void {
    this.clearAll();
    this.applyHomeSettings();

    const rows = this.db.prepare(
      "SELECT * FROM schedules WHERE enabled = 1"
    ).all() as ScheduleRow[];

    let cronCount  = 0;
    let solarCount = 0;

    let autoOffCount = 0;

    // Just after midnight in the home's time zone, set the new day's sunrise and sunset.
    this.dailyRefresh = cron.schedule('1 0 * * *', () => {
      logger.info('Midnight tick — refreshing solar schedules');
      this.refreshSolar();
    }, this.cronOptions());

    for (const row of rows) {
      if (row.trigger_type === 'cron') {
        this.registerCron(row);
        cronCount++;
      } else if (row.trigger_type === 'solar') {
        this.registerSolar(row);
        solarCount++;
      } else if (row.trigger_type === 'auto_off') {
        this.registerAutoOff(row);
        autoOffCount++;
      }
    }

    logger.info({ cronCount, solarCount, autoOffCount, timezone: this.tz ?? 'container' }, 'Schedules loaded');
  }

  /** Clear all active jobs and timers. */
  clearAll(): void {
    this.dailyRefresh?.stop();
    this.dailyRefresh = null;
    for (const task  of this.cronJobs.values())      task.stop();
    for (const timer of this.solarTimers.values())   clearTimeout(timer);
    for (const timer of this.autoOffTimers.values()) clearInterval(timer);
    this.cronJobs.clear();
    this.solarTimers.clear();
    this.solarTargets.clear();
    this.autoOffTimers.clear();
  }

  // ── Cron ──────────────────────────────────────────────────────

  private registerCron(row: ScheduleRow): void {
    if (!row.cron_expression || !cron.validate(row.cron_expression)) {
      logger.warn({ id: row.id, expr: row.cron_expression }, 'Invalid cron expression, skipping');
      return;
    }

    const task = cron.schedule(row.cron_expression, () => {
      this.execute(row).catch((err) =>
        logger.error({ err: err.message, scheduleId: row.id }, 'Cron execution failed')
      );
    }, this.cronOptions());

    this.cronJobs.set(row.id, task);
    logger.debug({ id: row.id, label: row.label, expr: row.cron_expression }, 'Cron scheduled');
  }

  // ── Solar ─────────────────────────────────────────────────────

  private cronOptions(): { timezone?: string } {
    return this.tz ? { timezone: this.tz } : {};
  }

  /** When each loaded sunrise/sunset schedule runs next (for tests and logs). */
  nextSolarRuns(): Map<number, Date> {
    return new Map(this.solarTargets);
  }
  private solarTargets = new Map<number, Date>();

  /** When each loaded clock schedule runs next. */
  nextCronRuns(): Map<number | 'daily', Date | null> {
    const runs = new Map<number | 'daily', Date | null>([...this.cronJobs].map(([id, t]) => [id, t.getNextRun()]));
    if (this.dailyRefresh) runs.set('daily', this.dailyRefresh.getNextRun());
    return runs;
  }

  private registerSolar(row: ScheduleRow): void {
    if (!row.solar_event) return;

    const now    = new Date();
    // Today's if still ahead, else tomorrow's: a load after this morning's
    // sunrise still runs tomorrow, whenever the next daily refresh comes.
    const target = nextSolarEventTime(now, row.solar_event, row.solar_offset_minutes, this.lat, this.lon);

    if (!target) {
      logger.warn({ id: row.id, event: row.solar_event }, 'Solar event time unavailable');
      return;
    }

    const msUntil = target.getTime() - now.getTime();
    this.solarTargets.set(row.id, target);

    const timer = setTimeout(() => {
      this.solarTimers.delete(row.id);
      this.solarTargets.delete(row.id);
      this.execute(row).catch((err) =>
        logger.error({ err: err.message, scheduleId: row.id }, 'Solar execution failed')
      );
    }, msUntil);

    this.solarTimers.set(row.id, timer);
    logger.debug({ id: row.id, label: row.label, target: target.toISOString(), msUntil }, 'Solar scheduled');
  }

  // ── Auto-off ──────────────────────────────────────────────────

  private registerAutoOff(row: ScheduleRow): void {
    const durationMs = (row.duration_minutes ?? 15) * 60_000;

    const timer = setInterval(async () => {
      // Re-check enabled in case it was toggled
      const latest = this.db.prepare('SELECT enabled FROM schedules WHERE id = ?')
        .get(row.id) as { enabled: number } | undefined;
      if (!latest || latest.enabled === 0) return;

      const device = this.db.prepare('SELECT turned_on_at FROM devices WHERE id = ?')
        .get(row.device_id) as { turned_on_at: string | null } | undefined;
      if (!device?.turned_on_at) return;

      const turnedOnAt   = new Date(device.turned_on_at.replace(' ', 'T') + 'Z');
      const elapsedMs    = Date.now() - turnedOnAt.getTime();
      if (elapsedMs < durationMs) return;

      logger.info(
        { id: row.id, label: row.label, deviceId: row.device_id, elapsedMinutes: Math.floor(elapsedMs / 60_000) },
        'Auto-off threshold reached, turning off'
      );
      this.execute(row).catch((err) =>
        logger.error({ err: err.message, scheduleId: row.id }, 'Auto-off execution failed')
      );
    }, 60_000);

    this.autoOffTimers.set(row.id, timer);
    logger.debug({ id: row.id, label: row.label, durationMinutes: row.duration_minutes }, 'Auto-off registered');
  }

  // ── Daily solar refresh ───────────────────────────────────────

  /** Re-schedule all solar jobs for the new day. Called at midnight. */
  refreshSolar(): void {
    // Clear existing solar timers
    for (const [id, timer] of this.solarTimers) {
      clearTimeout(timer);
      this.solarTimers.delete(id);
    }
    this.solarTargets.clear();

    const rows = this.db.prepare(
      "SELECT * FROM schedules WHERE enabled = 1 AND trigger_type = 'solar'"
    ).all() as ScheduleRow[];

    for (const row of rows) this.registerSolar(row);
    logger.info({ count: rows.length }, 'Solar schedules refreshed for new day');
  }

  // ── Execution ─────────────────────────────────────────────────

  private async execute(row: ScheduleRow): Promise<void> {
    // Re-read from DB to get latest enabled state (in case it changed)
    const latest = this.db.prepare('SELECT enabled FROM schedules WHERE id = ?')
      .get(row.id) as { enabled: number } | undefined;

    if (!latest || latest.enabled === 0) {
      logger.debug({ id: row.id }, 'Schedule disabled at execution time, skipping');
      return;
    }

    if (row.scene_id) {
      // The backend runs the scene, with a schedule's rules (it never arms the alarm).
      const res = await fetch(`${this.backendUrl}/internal/scenes/${row.scene_id}/run`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json', 'x-internal-key': this.internalKey },
        body:    JSON.stringify({ label: row.label }),
      });
      if (!res.ok) throw new Error(`Backend returned ${res.status}: ${await res.text()}`);
      logger.info({ id: row.id, label: row.label, sceneId: row.scene_id }, 'Schedule fired');
      return;
    }

    const url = `${this.backendUrl}/internal/devices/${row.device_id}/execute`;
    const res = await fetch(url, {
      method:  'POST',
      headers: {
        'Content-Type':   'application/json',
        'x-internal-key': this.internalKey,
      },
      // The label shows in HomeHub's Activity as the cause.
      body: JSON.stringify({
        state: row.state === 1,
        label: row.label,
        ...(row.state === 1 && row.stay_on_minutes ? { stayOnMinutes: row.stay_on_minutes } : {}),
        ...(row.state === 1 && roomsOf(row) ? { rooms: roomsOf(row) } : {}),
        // The backend checks it; passed on as stored.
        ...(row.state === 1 && row.play ? { play: row.play } : {}),
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Backend returned ${res.status}: ${body}`);
    }

    logger.info({ id: row.id, label: row.label, deviceId: row.device_id, state: row.state === 1 }, 'Schedule fired');
  }
}
