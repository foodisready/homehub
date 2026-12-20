/**
 * The words on Home's "what's open" strip (openings.component.ts), from GET /api/openings. Plain logic,
 * so it's tested without Angular (openings-summary.spec.ts).
 */

export type OpeningKind = 'garage' | 'door' | 'window';
export type OpeningState = 'open' | 'closed' | 'unknown' | 'unwatched';
export interface Opening { key: string; name: string; kind: OpeningKind; state: OpeningState; openSince: string | null; deviceId?: number; bypassed?: boolean }
export interface GarageAlert { on: boolean; minutes: number; when: 'dark' | 'always' }
export interface OpeningsView {
  items: Opening[];
  alarm: { connection: string; updatedAt: string | null; live?: boolean; armed: string | null } | null;
  /** When the garage openers were last read, the longest ago of them. */
  garagesCheckedAt?: string | null;
  garageAlert: GarageAlert;
}

export interface Chip { label: string; tone: 'ok' | 'warn' | 'muted' }
export interface Summary {
  /** warn: something's open, or a garage door isn't answering. */
  tone: 'ok' | 'warn';
  headline: string;
  chips: Chip[];
}

/** "2 min", "1 hr", "1 hr 30 min", "3 hr". */
export function since(iso: string | null, now: number): string {
  if (!iso) return '';
  const m = Math.max(1, Math.round((now - Date.parse(iso)) / 60_000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return `${h} hr${h < 3 && r >= 30 ? ' 30 min' : ''}`;
}

/** "5:22 PM" today, "Thu 5:22 PM" within the week, "Dec 2, 5:22 PM" before that: when it opened. */
export function clock(iso: string, now: number): string {
  const d = new Date(iso), n = new Date(now);
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === n.toDateString()) return time;
  if (now - d.getTime() < 6 * 86_400_000) return `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${time}`;
  return `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ${time}`;
}

/** "open for 53 min · since 5:22 PM": how long, never to be read as "53 min ago". */
export function openFor(iso: string, now: number): string {
  return `open for ${since(iso, now)} · since ${clock(iso, now)}`;
}

const GROUP: Record<OpeningKind, string> = { garage: 'Garage', door: 'Doors', window: 'Windows' };

export function summarize(v: OpeningsView, now: number): Summary | null {
  if (!v.items.length) return null;
  const open = v.items.filter((i) => i.state === 'open');
  const quiet = v.items.filter((i) => i.state === 'unknown' && i.kind === 'garage');
  const unwatched = v.items.filter((i) => i.state === 'unwatched').length;
  const muted: Chip[] = unwatched ? [{ label: `${unwatched} with no status`, tone: 'muted' }] : [];

  if (open.length === 1) {
    const o = open[0];
    return {
      tone: 'warn',
      headline: o.openSince ? `${o.name} ${openFor(o.openSince, now)}` : `Open: ${o.name}`,
      chips: [...quiet.map((q) => ({ label: `${q.name} not answering`, tone: 'warn' as const })), ...muted],
    };
  }
  if (open.length) {
    const shown = open.slice(0, 3).map((o) => `${o.name}${o.openSince ? ` for ${since(o.openSince, now)}` : ''}`);
    const more = open.length > 3 ? `, +${open.length - 3} more` : '';
    return {
      tone: 'warn',
      headline: `Open: ${shown.join(', ')}${more}`,
      chips: [...quiet.map((q) => ({ label: `${q.name} not answering`, tone: 'warn' as const })), ...muted],
    };
  }
  const kinds = (['garage', 'door', 'window'] as OpeningKind[]).filter((k) => v.items.some((i) => i.kind === k && i.state !== 'unwatched'));
  const chips: Chip[] = kinds.map((k) => {
    const bad = v.items.filter((i) => i.kind === k && i.state === 'unknown');
    return bad.length ? { label: `${GROUP[k]}: ${bad.length === 1 ? bad[0].name : bad.length} not answering`, tone: 'warn' as const } : { label: `${GROUP[k]} ✓`, tone: 'ok' as const };
  });
  if (quiet.length) {
    return { tone: 'warn', headline: quiet.length === 1 ? `${quiet[0].name} isn’t answering` : `${quiet.length} garage doors aren’t answering`, chips: [...chips.filter((c) => c.tone === 'ok'), ...muted] };
  }
  return { tone: 'ok', headline: 'All closed', chips: [...chips, ...muted] };
}

/** The alarm's state, for the strip's corner: null when there's no alarm. */
export function alarmWords(v: OpeningsView): string | null {
  const a = v.alarm;
  if (!a?.armed) return null;
  return { disarmed: 'Alarm off', 'armed-stay': 'Armed · Stay', 'armed-away': 'Armed · Away', 'armed-night': 'Armed · Night' }[a.armed] ?? null;
}

/** Older than this, what the strip says may be out of date: said in amber. */
export const STALE_MS = 5 * 60_000;

export interface Freshness {
  /** "Checked just now", "Checked 3 min ago". */
  label: string;
  tone: 'muted' | 'warn';
  /** Why it's amber: "Alarm.com last answered 12 min ago". */
  detail: string | null;
}

function ago(ms: number): string {
  const m = Math.floor(ms / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  return `${h} hr ago`;
}

/**
 * How fresh the strip is: from when the garage openers were last read and when Alarm.com last answered
 * (current while it's telling HomeHub about changes as they happen). The oldest of them is what's said.
 */
export function freshness(v: OpeningsView, now: number): Freshness | null {
  const hasGarage = v.items.some((i) => i.kind === 'garage');
  const sources: { name: string; at: number | null; down: boolean }[] = [];
  if (hasGarage) {
    const at = v.garagesCheckedAt ? Date.parse(v.garagesCheckedAt) : null;
    sources.push({ name: 'The garage openers', at, down: at === null });
  }
  if (v.alarm) {
    const at = v.alarm.live && v.alarm.connection === 'ready' ? now : v.alarm.updatedAt ? Date.parse(v.alarm.updatedAt) : null;
    sources.push({ name: 'Alarm.com', at, down: v.alarm.connection !== 'ready' && v.alarm.connection !== 'connecting' });
  }
  if (!sources.length) return null;
  const times = sources.map((x) => x.at).filter((t): t is number => t !== null);
  const oldest = times.length ? Math.min(...times) : null;
  const label = oldest === null ? 'Not checked yet' : `Checked ${ago(Math.max(0, now - oldest))}`;
  const bad = sources.find((x) => x.down || (x.at !== null && now - x.at > STALE_MS));
  if (!bad) return { label, tone: 'muted', detail: null };
  const detail = bad.at === null ? `${bad.name} ${bad.name === 'Alarm.com' ? 'isn’t' : 'aren’t'} answering, so this may be out of date.`
    : `${bad.name} last answered ${ago(now - bad.at)}, so this may be out of date.`;
  return { label, tone: 'warn', detail };
}
