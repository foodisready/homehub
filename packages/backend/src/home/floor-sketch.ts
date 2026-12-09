/**
 * Make a clean plan: a floor's picture (a pencil sketch, a robot vacuum's map, an estate agent's plan) read by Claude,
 * through the HomeHub plan or the household's own key as receipts are, into its rooms as boxes. The phone draws the
 * clean plan from them (docs/FLOOR_MAP.md). The picture isn't kept, here or by the relay.
 */
import { aiMode, anthropicOptions, CLAUDE_MODEL, claudeErrorText, explainKey, overLimit, recordClaudeFailure, recordClaudeUse } from '../nlp/ai-choice';
import { logger } from '../logger';

export class SketchError extends Error {
  constructor(readonly reason: 'no_claude' | 'over_limit' | 'too_many' | 'not_plan' | 'bad_photo' | 'failed', message: string = reason) { super(message); }
}

export const ROOM_KINDS = ['bedroom', 'bathroom', 'closet', 'kitchen', 'dining', 'living', 'media', 'office', 'laundry',
  'hall', 'stairs', 'entry', 'garage', 'outdoor', 'other'] as const;
export type RoomKind = typeof ROOM_KINDS[number];
export type Front = 'top' | 'bottom' | 'left' | 'right' | null;

/** A room on the plan: x, y, w and h are shares (0–1) of the floor's width and height, from its top left. */
export interface PlanRoom { label: string; room: string | null; kind: RoomKind; x: number; y: number; w: number; h: number }
/** aspect: the floor's width over its height, as drawn. front: the side the front door is on, if it shows. */
export interface Plan { aspect: number; front: Front; rooms: PlanRoom[] }

export const SKETCH_LIMITS = { photoBytes: 1_200_000, perHour: 10, rooms: 40, label: 40 };
const PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const HOUR_MS = 3_600_000;
const asked = new Map<string, number[]>();

/** For tests. */
export function forgetSketchAsks(): void { asked.clear(); }

function allowed(who: string, now = Date.now()): boolean {
  const recent = (asked.get(who) ?? []).filter((t) => now - t < HOUR_MS);
  if (recent.length >= SKETCH_LIMITS.perHour) { asked.set(who, recent); return false; }
  asked.set(who, [...recent, now]);
  return true;
}

/** Whether a plan can be made here: Claude through the plan or the household's own key. */
export const canMakePlan = (): boolean => !!explainKey();

/** The picture as sent: base64 JPEG, PNG or WebP, shrunk by the phone to what Claude reads, with its size in pixels. */
export interface Sketch { data: string; type: string; width: number; height: number }
export function checkSketch(raw: unknown): Sketch {
  const o = (raw ?? {}) as Record<string, unknown>;
  const type = String(o['type'] ?? '');
  const data = typeof o['data'] === 'string' ? o['data'].replace(/^data:[^,]*,/, '') : '';
  if (!PHOTO_TYPES.has(type) || !data || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new SketchError('bad_photo', 'The picture couldn’t be read.');
  if (Math.floor(data.length * 3 / 4) > SKETCH_LIMITS.photoBytes) throw new SketchError('bad_photo', 'The picture is too big.');
  const side = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 50 && v <= 2000 ? v : null);
  const width = side(o['width']), height = side(o['height']);
  if (width === null || height === null) throw new SketchError('bad_photo', 'The picture’s size is missing.');
  return { data, type, width, height };
}

export const SKETCH_SYSTEM = `You turn a picture of one floor of a home into a clean floor plan. The picture may be a pencil sketch, a robot vacuum's map (speckled areas with room labels, often a phone screenshot with buttons around it), a printed plan, or a photo of one. Only the floor matters: leave out the phone's buttons, menus, scale bars and anything else around it.

Fill in:
- is_plan: false if the picture isn't a floor plan, sketch or map of rooms; then leave rooms empty.
- front: the side of the picture the front of the home is on ("top", "bottom", "left", "right"), when the picture shows it (a front door, foyer or entry on an outside wall, a porch, "front", the street, a driveway, "Outside"); else null.
- rooms: every room and space on the floor, each labelled area once: bedrooms, bathrooms, closets, halls, landings, stairs, entries, the kitchen, dining room, laundry, garage and so on. A label that's on the picture is a room, even where its area is hard to see; place it where its label and area are. Leave out furniture, doors, windows, the robot's dock and its icons. For each:
  - label: the room's name as written on the picture, cleaned up and in the language it's written in ("Master Bath", "主人房"); for an unlabelled room, a short plain name for what it clearly is ("Hall", "Stairs", "Closet"), or "Room".
  - kind: bedroom, bathroom (also a toilet or powder room), closet (also a pantry or wardrobe), kitchen (also a breakfast area), dining, living (also a family room), media (also a game room or theater), office (also a study), laundry, hall (also a landing or corridor), stairs, entry (also a foyer or mudroom), garage, outdoor (a porch, deck, patio or balcony), other.
  - room: when the room is plainly one of the household's rooms named below, that name exactly as given; else null. Never the same name twice.
  - left, top, right, bottom: the room's rectangle in the picture's pixels (its size is given below), measured on the picture: where its walls or the edges of its area are. Straighten wobbly lines and square the corners. Rooms that share a wall share that edge exactly, and rooms don't overlap. An L-shaped room is its largest rectangle, with the rest given to the hall or room next to it.

Before answering, look over the whole floor: every label on it should be a room, neighbouring rooms should meet at their shared walls, and the rooms should be where the picture shows them.`;

/** The answer's form, with the household's room names to choose from. */
export function sketchSchema(rooms: string[]): Record<string, unknown> {
  const room = rooms.length ? { anyOf: [{ type: 'null' }, { type: 'string', enum: rooms }] } : { type: 'null' };
  return {
    type: 'object',
    properties: {
      is_plan: { type: 'boolean' },
      front: { anyOf: [{ type: 'null' }, { type: 'string', enum: ['top', 'bottom', 'left', 'right'] }] },
      rooms: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string' },
            kind: { type: 'string', enum: [...ROOM_KINDS] },
            room,
            left: { type: 'number' }, top: { type: 'number' }, right: { type: 'number' }, bottom: { type: 'number' },
          },
          required: ['label', 'kind', 'room', 'left', 'top', 'right', 'bottom'],
          additionalProperties: false,
        },
      },
    },
    required: ['is_plan', 'front', 'rooms'],
    additionalProperties: false,
  };
}

type Client = { messages: { create: (body: any) => Promise<any> } };

/** Reads the floor in this picture. `rooms`: HomeHub's room names; `who`: the person asking, for the hourly limit. */
export async function readSketch(photo: Sketch, rooms: string[], who: string, opts: { client?: Client } = {}): Promise<Plan> {
  const apiKey = explainKey();
  if (!apiKey && !opts.client) throw new SketchError('no_claude');
  if (aiMode() !== 'plan' && overLimit()) throw new SketchError('over_limit');
  if (!allowed(who)) throw new SketchError('too_many');
  const names = [...new Set(rooms.map((r) => r.trim()).filter(Boolean))];

  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client: Client = opts.client ?? new Anthropic({ ...anthropicOptions(apiKey!), timeout: 90_000, maxRetries: 0 });
  let res: any;
  const t0 = Date.now();
  try {
    res = await client.messages.create({
      model: CLAUDE_MODEL,
      // Medium effort: placing rooms is spatial work, and low effort left rooms out and apart (2026-12-09).
      max_tokens: 16_000,
      system: SKETCH_SYSTEM,
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: photo.type, data: photo.data } },
          { type: 'text', text: [
            `The picture is ${photo.width} × ${photo.height} pixels.`,
            names.length ? `The household's rooms: ${JSON.stringify(names)}` : 'The household hasn’t named any rooms yet.',
          ].join('\n') },
        ],
      }],
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: sketchSchema(names) } },
    });
  } catch (err) {
    const e = err as { status?: number; message?: string };
    logger.warn({ status: e.status, err: e.message }, 'Floor sketch not read');
    recordClaudeFailure(claudeErrorText(e.status, e.message ?? ''));
    throw new SketchError('failed', claudeErrorText(e.status, e.message ?? ''));
  }
  recordClaudeUse(res.usage?.input_tokens ?? 0, res.usage?.output_tokens ?? 0);
  if (res.stop_reason === 'refusal' || res.stop_reason === 'max_tokens') throw new SketchError('failed', 'Claude couldn’t draw it.');
  const text = (res.content as any[]).filter((b) => b.type === 'text').map((b) => b.text).join('');
  let got: Record<string, unknown>;
  try { got = JSON.parse(text); } catch { throw new SketchError('failed', 'Claude’s answer couldn’t be read.'); }
  const plan = planFrom(got, names, photo);
  logger.info({ ms: Date.now() - t0, rooms: plan.rooms.length, matched: plan.rooms.filter((r) => r.room).length }, 'Floor sketch read');
  return plan;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const round = (n: number) => Math.round(n * 10_000) / 10_000;

/**
 * Edges a little apart that are meant to be one wall, made one: each edge goes to the middle of the edges within
 * `tol` of it (pixels), so neighbouring rooms meet and rooms in a row line up.
 */
export function snapEdges(values: number[], tol: number): (v: number) => number {
  const sorted = [...values].sort((a, b) => a - b);
  const groups: number[][] = [];
  for (const v of sorted) {
    const g = groups[groups.length - 1];
    if (g && v - g[0] <= tol) g.push(v); else groups.push([v]);
  }
  const to = new Map<number, number>();
  for (const g of groups) { const mid = g.reduce((a, b) => a + b, 0) / g.length; for (const v of g) to.set(v, mid); }
  return (v) => to.get(v) ?? v;
}

/**
 * What Claude drew, checked: rooms inside the picture and big enough to see, walls snapped together, real kinds, each
 * household room once; then as shares of the floor's outline (all the rooms together), whose shape is the aspect.
 */
export function planFrom(got: Record<string, unknown>, rooms: string[], size: { width: number; height: number }): Plan {
  if (got['is_plan'] === false) throw new SketchError('not_plan');
  const known = new Set(rooms);
  const used = new Set<string>();
  const boxes: { label: string; room: string | null; kind: RoomKind; l: number; t: number; r: number; b: number }[] = [];
  const min = 0.015 * Math.max(size.width, size.height);
  for (const raw of Array.isArray(got['rooms']) ? got['rooms'] : []) {
    if (boxes.length >= SKETCH_LIMITS.rooms) break;
    const o = (raw ?? {}) as Record<string, unknown>;
    const v = [num(o['left']), num(o['top']), num(o['right']), num(o['bottom'])];
    if (v.some((n) => n === null)) continue;
    let [l, t, r, b] = v as number[];
    [l, r] = [Math.min(l, r), Math.max(l, r)];
    [t, b] = [Math.min(t, b), Math.max(t, b)];
    l = clamp(l, 0, size.width); r = clamp(r, 0, size.width); t = clamp(t, 0, size.height); b = clamp(b, 0, size.height);
    if (r - l < min || b - t < min) continue;
    const label = typeof o['label'] === 'string' ? o['label'].trim().replace(/\s+/g, ' ').slice(0, SKETCH_LIMITS.label) : '';
    const kind = (ROOM_KINDS as readonly string[]).includes(String(o['kind'])) ? o['kind'] as RoomKind : 'other';
    const name = typeof o['room'] === 'string' && known.has(o['room']) && !used.has(o['room']) ? o['room'] : null;
    if (name) used.add(name);
    boxes.push({ label: label || name || 'Room', room: name, kind, l, t, r, b });
  }
  if (!boxes.length) throw new SketchError('not_plan');
  const tol = 0.02 * Math.max(size.width, size.height);
  const sx = snapEdges(boxes.flatMap((x) => [x.l, x.r]), tol);
  const sy = snapEdges(boxes.flatMap((x) => [x.t, x.b]), tol);
  const snapped = boxes.map((x) => ({ ...x, l: sx(x.l), r: sx(x.r), t: sy(x.t), b: sy(x.b) })).filter((x) => x.r - x.l > 0 && x.b - x.t > 0);
  const L = Math.min(...snapped.map((x) => x.l)), T = Math.min(...snapped.map((x) => x.t));
  const W = Math.max(...snapped.map((x) => x.r)) - L, H = Math.max(...snapped.map((x) => x.b)) - T;
  const front = ['top', 'bottom', 'left', 'right'].includes(String(got['front'])) ? got['front'] as Front : null;
  return {
    aspect: round(clamp(W / H, 0.25, 4)),
    front,
    rooms: snapped.map((x) => ({
      label: x.label, room: x.room, kind: x.kind,
      x: round((x.l - L) / W), y: round((x.t - T) / H), w: round((x.r - x.l) / W), h: round((x.b - x.t) / H),
    })),
  };
}
