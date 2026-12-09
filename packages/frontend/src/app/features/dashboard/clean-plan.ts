/**
 * Make a clean plan: the rooms Claude read from a floor's picture (the backend's home/floor-sketch.ts), drawn as a tidy
 * plan, and where each of HomeHub's rooms goes on it. Plain logic, tested in clean-plan.spec.ts.
 */

export type RoomKind = 'bedroom' | 'bathroom' | 'closet' | 'kitchen' | 'dining' | 'living' | 'media' | 'office' | 'laundry'
  | 'hall' | 'stairs' | 'entry' | 'garage' | 'outdoor' | 'other';
export interface PlanRoom { label: string; room: string | null; kind: RoomKind; x: number; y: number; w: number; h: number }
export interface Plan { aspect: number; front: 'top' | 'bottom' | 'left' | 'right' | null; rooms: PlanRoom[] }
export interface Pin { room: string; x: number; y: number }

/** Soft colours by kind, readable with dark labels; the same in light and dark mode, as a picture is. */
const FILL: Record<RoomKind, string> = {
  bedroom: '#dbeafe', bathroom: '#ccfbf1', closet: '#f1f5f9', kitchen: '#fef3c7', dining: '#fef9c3', living: '#dcfce7',
  media: '#ede9fe', office: '#e0e7ff', laundry: '#e0f2fe', hall: '#f8fafc', stairs: '#e2e8f0', entry: '#fae8ff',
  garage: '#e5e7eb', outdoor: '#ecfccb', other: '#f5f5f4',
};

/** The longest side of the drawn plan, in pixels: sharp on a tablet, well under the 2,000 px pictures are kept at. */
export const PLAN_SIDE = 1600;
const PAD = 40;
/** Room beside the side the front is on, for "FRONT". */
const FRONT_ROOM = 56;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** About how wide a label is at a font size: CJK characters are about one em, others about 0.58. */
export function labelWidth(label: string, size: number): number {
  let w = 0;
  for (const ch of label) w += /[⺀-鿿가-힯＀-￯]/.test(ch) ? 1 : 0.58;
  return w * size;
}

/** The plan as an SVG, its size, and where each matched room's marker goes (shares of the picture, 0–1). */
export function planSvg(plan: Plan): { svg: string; width: number; height: number; pins: Pin[] } {
  const aspect = Math.min(4, Math.max(0.25, plan.aspect || 1));
  const extra = { top: 0, bottom: 0, left: 0, right: 0 };
  if (plan.front) extra[plan.front] = FRONT_ROOM;
  // The floor fits in PLAN_SIDE less the margins, keeping its shape.
  const room = PLAN_SIDE - 2 * PAD;
  const fw = Math.round(aspect >= 1 ? room - extra.left - extra.right : (room - extra.top - extra.bottom) * aspect);
  const fh = Math.round(aspect >= 1 ? fw / aspect : room - extra.top - extra.bottom);
  const ox = PAD + extra.left;
  const oy = PAD + extra.top;
  const width = fw + 2 * PAD + extra.left + extra.right;
  const height = fh + 2 * PAD + extra.top + extra.bottom;
  const parts: string[] = [];
  parts.push(`<rect width="${width}" height="${height}" fill="#ffffff"/>`);
  const pins: Pin[] = [];
  for (const r of plan.rooms) {
    const x = ox + r.x * fw, y = oy + r.y * fh, w = r.w * fw, h = r.h * fh;
    parts.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="${FILL[r.kind] ?? FILL.other}" stroke="#334155" stroke-width="5"/>`);
    if (r.kind === 'stairs') {
      // Treads across the shorter way.
      const across = w >= h;
      const n = Math.max(3, Math.floor((across ? w : h) / 26));
      for (let i = 1; i < n; i++) {
        const t = i / n;
        parts.push(across
          ? `<line x1="${(x + t * w).toFixed(1)}" y1="${y.toFixed(1)}" x2="${(x + t * w).toFixed(1)}" y2="${(y + h).toFixed(1)}" stroke="#94a3b8" stroke-width="2"/>`
          : `<line x1="${x.toFixed(1)}" y1="${(y + t * h).toFixed(1)}" x2="${(x + w).toFixed(1)}" y2="${(y + t * h).toFixed(1)}" stroke="#94a3b8" stroke-width="2"/>`);
      }
    }
    // The label as large as fits, at most 40 px; a long one in a small room gets smaller, never under 14. A room with
    // a marker has its name near the top, so the marker in the middle doesn't hide it. A halo in the room's colour
    // keeps it readable over the stairs' treads.
    const size = Math.max(14, Math.min(40, h / 3, (w - 16) / Math.max(1, labelWidth(r.label, 1))));
    const ly = r.room ? y + Math.min(h / 2, Math.max(size * 0.9 + 8, h * 0.2)) : y + h / 2;
    const fill = FILL[r.kind] ?? FILL.other;
    parts.push(`<text x="${(x + w / 2).toFixed(1)}" y="${ly.toFixed(1)}" font-size="${size.toFixed(1)}" text-anchor="middle" dominant-baseline="central" fill="#0f172a" font-weight="600" stroke="${fill}" stroke-width="8" stroke-linejoin="round" paint-order="stroke">${esc(r.label)}</text>`);
    if (r.room) pins.push({ room: r.room, x: round((x + w / 2) / width), y: round((y + h / 2) / height) });
  }
  if (plan.front) {
    const cx = plan.front === 'left' ? PAD + FRONT_ROOM / 2 : plan.front === 'right' ? width - PAD - FRONT_ROOM / 2 : width / 2;
    const cy = plan.front === 'top' ? PAD + FRONT_ROOM / 2 : plan.front === 'bottom' ? height - PAD - FRONT_ROOM / 2 : height / 2;
    const turn = plan.front === 'left' ? -90 : plan.front === 'right' ? 90 : 0;
    parts.push(`<text x="${cx}" y="${cy}" font-size="26" letter-spacing="6" text-anchor="middle" dominant-baseline="central" fill="#64748b" font-weight="700"${turn ? ` transform="rotate(${turn} ${cx} ${cy})"` : ''}>FRONT</text>`);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, 'PingFang HK', 'Noto Sans CJK TC', sans-serif">${parts.join('')}</svg>`;
  return { svg, width, height, pins };
}

const round = (n: number) => Math.round(n * 10_000) / 10_000;

/**
 * The markers once the plan is used: each room Claude matched goes in the middle of its box; a room already placed
 * that it didn't match keeps its marker, and is named to check (it was placed on the old picture).
 */
export function mergePins(old: Pin[], fromPlan: Pin[]): { pins: Pin[]; toCheck: string[] } {
  const placed = new Set(fromPlan.map((p) => p.room));
  const kept = old.filter((p) => !placed.has(p.room));
  return { pins: [...fromPlan, ...kept], toCheck: kept.map((p) => p.room) };
}

const TURNED = { top: 'right', right: 'bottom', bottom: 'left', left: 'top' } as const;

/** The plan a quarter turn clockwise: the rooms move round, their names are drawn upright again. */
export function turnPlan(plan: Plan): Plan {
  return {
    aspect: 1 / (plan.aspect || 1),
    front: plan.front ? TURNED[plan.front] : null,
    rooms: plan.rooms.map((r) => ({ ...r, x: round(1 - r.y - r.h), y: r.x, w: r.h, h: r.w })),
  };
}

/** Markers on a picture turned a quarter clockwise. */
export function turnPins<T extends Pin>(pins: T[]): T[] {
  return pins.map((p) => ({ ...p, x: round(1 - p.y), y: p.x }));
}
