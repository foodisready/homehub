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
  alarm: { connection: string; updatedAt: string | null; armed: string | null } | null;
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

const GROUP: Record<OpeningKind, string> = { garage: 'Garage', door: 'Doors', window: 'Windows' };

export function summarize(v: OpeningsView, now: number): Summary | null {
  if (!v.items.length) return null;
  const open = v.items.filter((i) => i.state === 'open');
  const quiet = v.items.filter((i) => i.state === 'unknown' && i.kind === 'garage');
  const unwatched = v.items.filter((i) => i.state === 'unwatched').length;
  const muted: Chip[] = unwatched ? [{ label: `${unwatched} not watched by alarm`, tone: 'muted' }] : [];

  if (open.length) {
    const shown = open.slice(0, 3).map((o) => `${o.name}${o.openSince ? ` · ${since(o.openSince, now)}` : ''}`);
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
