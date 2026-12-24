import { getDb } from '../db';
import { emitBody } from '../socket';
import { getHomeSettings } from '../home/home-settings';
import { ageOn, metricsOf, rangesFor, type Metrics, type Ranges, type Sex } from './composition';

/**
 * Who steps on the bathroom scale, and their weigh-ins (read by the voice bridge through a Bluetooth relay:
 * body/relays.ts). Each weigh-in goes to the person whose weight it's closest to, when that's clear;
 * otherwise it waits in the app for someone to say whose it was.
 */

export type Unit = 'lb' | 'kg';

export interface PersonRow {
  id: number; name: string; user_id: number | null; sex: Sex; birth_date: string; height_cm: number;
  athlete: number; unit: Unit; created_at: string;
}
interface WeighInRow {
  id: number; at: string; person_id: number | null; weight_kg: number; resistance: number | null; guessed: number;
  scale: string | null; address: string | null; relay_id: number | null;
}

export interface Reading {
  id: number; at: string; weightKg: number; resistance: number | null; guessed: boolean; personId: number | null;
  metrics: Metrics | null;
}
export interface Person {
  id: number; name: string; userId: number | null; sex: Sex; birthDate: string; heightCm: number; athlete: boolean;
  unit: Unit; canEdit: boolean; age: number; latest: Reading | null; ranges: Ranges;
}
/** Who's asking: their account, and whether they're an admin. */
export interface Who { userId: number; admin: boolean }

export class BodyError extends Error {
  constructor(message: string, readonly code: 'VALIDATION_ERROR' | 'FORBIDDEN' | 'NOT_FOUND' | 'CONFLICT' = 'VALIDATION_ERROR') { super(message); }
}

/** A weigh-in this close to someone's last one (or 3% of it, if more) can be theirs. */
const MATCH_KG = 2;
const MATCH_SHARE = 0.03;
/** Only someone weighed this recently is matched by weight: a month away, weight may have moved. */
const MATCH_DAYS = 90;
/** The same weigh-in sent twice (a relay reconnecting mid-reading) is kept once. */
const SAME_WEIGH_IN_S = 120;
const SAME_WEIGHT_KG = 0.05;
const UNCLAIMED_DAYS = 30;
const UNCLAIMED_MAX = 20;
export const MAX_NAME = 40;

/** The home's day, for ages: YYYY-MM-DD in its time zone. */
export function homeToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: getHomeSettings().timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/**
 * A morning weigh-in (3 am to noon, home time). Evenings run 1–3 lb heavier with the day's food and water, so
 * a change is worked out morning to morning when there's one near.
 */
export function isMorning(at: string): boolean {
  const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: getHomeSettings().timezone, hour: 'numeric', hourCycle: 'h23' }).format(new Date(at)));
  return h >= 3 && h < 12;
}

/** The household's unit for weight: pounds where temperatures are in °F. */
export const householdUnit = (): Unit => (getHomeSettings().temperatureUnit === 'F' ? 'lb' : 'kg');

const personRow = (id: number) => getDb().prepare('SELECT * FROM body_people WHERE id = ?').get(id) as PersonRow | undefined;

/** Admins see everyone; others see themself and people with no account (children). */
export const canSee = (p: PersonRow, who: Who) => who.admin || p.user_id === null || p.user_id === who.userId;
export const canEdit = (p: PersonRow, who: Who) => who.admin || p.user_id === who.userId;

function profileOf(p: PersonRow, today = homeToday()) {
  return { sex: p.sex, age: ageOn(p.birth_date, today), heightCm: p.height_cm, athlete: !!p.athlete };
}

function toReading(r: WeighInRow, person: PersonRow | undefined, today: string): Reading {
  return {
    id: r.id, at: r.at, weightKg: r.weight_kg, resistance: r.resistance, guessed: !!r.guessed, personId: r.person_id,
    metrics: person ? metricsOf(r.weight_kg, r.resistance, profileOf(person, today)) : null,
  };
}

function toPerson(p: PersonRow, who: Who, today = homeToday()): Person {
  const latest = getDb().prepare('SELECT * FROM weigh_ins WHERE person_id = ? ORDER BY at DESC, id DESC LIMIT 1').get(p.id) as WeighInRow | undefined;
  const age = ageOn(p.birth_date, today);
  return {
    id: p.id, name: p.name, userId: p.user_id, sex: p.sex, birthDate: p.birth_date, heightCm: p.height_cm,
    athlete: !!p.athlete, unit: p.unit, canEdit: canEdit(p, who), age,
    latest: latest ? toReading(latest, p, today) : null, ranges: rangesFor(p.sex, age, p.height_cm),
  };
}

export function bodyOverview(who: Who) {
  const db = getDb();
  const today = homeToday();
  const people = (db.prepare('SELECT * FROM body_people ORDER BY name COLLATE NOCASE').all() as PersonRow[])
    .filter((p) => canSee(p, who)).map((p) => toPerson(p, who, today));
  const since = new Date(Date.now() - UNCLAIMED_DAYS * 86_400_000).toISOString();
  const unclaimed = (db.prepare('SELECT * FROM weigh_ins WHERE person_id IS NULL AND at >= ? ORDER BY at DESC LIMIT ?')
    .all(since, UNCLAIMED_MAX) as WeighInRow[]).map((r) => toReading(r, undefined, today));
  const mine = db.prepare('SELECT id FROM body_people WHERE user_id = ?').get(who.userId) as { id: number } | undefined;
  const relays = (db.prepare('SELECT COUNT(*) AS n FROM ble_relays').get() as { n: number }).n;
  return { unit: householdUnit(), people, unclaimed, canAddAnyone: who.admin, me: { userId: who.userId, personId: mine?.id ?? null }, relays };
}

export function personFor(id: number, who: Who): Person {
  const p = personRow(id);
  if (!p || !canSee(p, who)) throw new BodyError('Person not found', 'NOT_FOUND');
  return toPerson(p, who);
}

/** Oldest first. days 0: all of them. */
export function readings(personId: number, days: number, who: Who): Reading[] {
  const p = personRow(personId);
  if (!p || !canSee(p, who)) throw new BodyError('Person not found', 'NOT_FOUND');
  const since = days > 0 ? new Date(Date.now() - days * 86_400_000).toISOString() : '';
  const today = homeToday();
  return (getDb().prepare('SELECT * FROM weigh_ins WHERE person_id = ? AND at >= ? ORDER BY at, id').all(p.id, since) as WeighInRow[])
    .map((r) => toReading(r, p, today));
}

// ── People ──────────────────────────────────────────────────────────────────

export interface PersonInput { name?: unknown; userId?: unknown; sex?: unknown; birthDate?: unknown; heightCm?: unknown; athlete?: unknown; unit?: unknown }
type Checked = Partial<{ name: string; user_id: number | null; sex: Sex; birth_date: string; height_cm: number; athlete: number; unit: Unit }>;

function check(input: PersonInput, creating: boolean, who: Who): Checked {
  const out: Checked = {};
  const need = (k: keyof PersonInput) => creating || input[k] !== undefined;
  if (need('name')) {
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (!name || name.length > MAX_NAME) throw new BodyError(`A name of up to ${MAX_NAME} characters is needed`);
    out.name = name;
  }
  if (need('sex')) {
    if (input.sex !== 'male' && input.sex !== 'female') throw new BodyError('Choose male or female: body fat is worked out differently for each');
    out.sex = input.sex;
  }
  if (need('birthDate')) {
    const d = typeof input.birthDate === 'string' ? input.birthDate : '';
    const today = homeToday();
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d);
    if (!valid || d > today || ageOn(d, today) > 120) throw new BodyError('Enter a real birthday');
    if (ageOn(d, today) < 6) throw new BodyError('Body composition is only worked out from age 6');
    out.birth_date = d;
  }
  if (need('heightCm')) {
    const h = Number(input.heightCm);
    if (!Number.isFinite(h) || h < 90 || h > 250) throw new BodyError('Height must be between 90 and 250 cm (3 ft and 8 ft 2 in)');
    out.height_cm = Math.round(h * 10) / 10;
  }
  if (input.athlete !== undefined) out.athlete = input.athlete ? 1 : 0;
  if (input.unit !== undefined) {
    if (input.unit !== 'lb' && input.unit !== 'kg') throw new BodyError('Unit must be lb or kg');
    out.unit = input.unit;
  }
  if (input.userId !== undefined || creating) {
    const raw = input.userId === undefined ? (who.admin ? null : who.userId) : input.userId;
    if (raw !== null && !Number.isInteger(raw)) throw new BodyError('userId must be a number or null');
    const userId = raw as number | null;
    if (!who.admin && userId !== who.userId) throw new BodyError('You can only set up your own profile', 'FORBIDDEN');
    if (userId !== null && !getDb().prepare('SELECT 1 FROM users WHERE id = ?').get(userId)) throw new BodyError('No such account');
    out.user_id = userId;
  }
  return out;
}

function linkFree(userId: number | null | undefined, except?: number) {
  if (userId == null) return;
  const taken = getDb().prepare('SELECT id FROM body_people WHERE user_id = ? AND id IS NOT ?').get(userId, except ?? null);
  if (taken) throw new BodyError('That account already has a profile');
}

export function addPerson(input: PersonInput, who: Who): Person {
  const f = check(input, true, who);
  linkFree(f.user_id);
  const { lastInsertRowid } = getDb().prepare(
    'INSERT INTO body_people (name, user_id, sex, birth_date, height_cm, athlete, unit) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(f.name, f.user_id ?? null, f.sex, f.birth_date, f.height_cm, f.athlete ?? 0, f.unit ?? householdUnit());
  emitBody();
  return toPerson(personRow(Number(lastInsertRowid))!, who);
}

export function updatePerson(id: number, input: PersonInput, who: Who): Person {
  const p = personRow(id);
  if (!p || !canSee(p, who)) throw new BodyError('Person not found', 'NOT_FOUND');
  if (!canEdit(p, who)) throw new BodyError('Only they or an admin can change this profile', 'FORBIDDEN');
  const f = check(input, false, who);
  if ('user_id' in f) linkFree(f.user_id, id);
  const next = { ...p, ...f };
  getDb().prepare('UPDATE body_people SET name = ?, user_id = ?, sex = ?, birth_date = ?, height_cm = ?, athlete = ?, unit = ? WHERE id = ?')
    .run(next.name, next.user_id, next.sex, next.birth_date, next.height_cm, next.athlete, next.unit, id);
  emitBody();
  return toPerson(personRow(id)!, who);
}

export function removePerson(id: number, who: Who): void {
  const p = personRow(id);
  if (!p || !canSee(p, who)) throw new BodyError('Person not found', 'NOT_FOUND');
  if (!canEdit(p, who)) throw new BodyError('Only they or an admin can remove this profile', 'FORBIDDEN');
  getDb().prepare('DELETE FROM body_people WHERE id = ?').run(id);
  emitBody();
}

// ── Weigh-ins ───────────────────────────────────────────────────────────────

/**
 * Whose a new weight is: the one person weighed in the last 90 days whose latest weight it's within 2 kg
 * (or 3%) of, and clearly closer to than anyone else's. Null when nobody, or two, could be it.
 */
export function matchPerson(weightKg: number, at: string): number | null {
  const since = new Date(Date.parse(at) - MATCH_DAYS * 86_400_000).toISOString();
  const last = getDb().prepare(`
    SELECT w.person_id AS id, w.weight_kg AS kg FROM weigh_ins w
    WHERE w.person_id IS NOT NULL AND w.at >= ? AND w.at <= ?
      AND w.id = (SELECT id FROM weigh_ins x WHERE x.person_id = w.person_id AND x.at <= ? ORDER BY x.at DESC, x.id DESC LIMIT 1)
  `).all(since, at, at) as { id: number; kg: number }[];
  const near = last.map((l) => ({ id: l.id, off: Math.abs(l.kg - weightKg), limit: Math.max(MATCH_KG, l.kg * MATCH_SHARE) }))
    .sort((a, b) => a.off - b.off);
  const best = near[0];
  if (!best || best.off > best.limit) return null;
  const next = near[1];
  // Two people this close (within the limit, and the second less than twice as far): ask.
  if (next && next.off <= next.limit && next.off < best.off * 2 + 0.5) return null;
  return best.id;
}

export interface WeighInInput { relayId?: unknown; scale?: unknown; address?: unknown; weightKg?: unknown; resistance?: unknown; at?: unknown }

/** From the voice bridge: one weigh-in. A repeat of the last one (same scale, weight and minutes) is kept once. */
export function recordWeighIn(input: WeighInInput): { id: number; personId: number | null; duplicate: boolean } {
  const weightKg = Number(input.weightKg);
  if (!Number.isFinite(weightKg) || weightKg < 2 || weightKg > 300) throw new BodyError('weightKg must be between 2 and 300');
  const r = input.resistance == null ? null : Number(input.resistance);
  const resistance = r !== null && Number.isInteger(r) && r > 0 && r < 5000 ? r : null;
  const atMs = typeof input.at === 'string' ? Date.parse(input.at) : NaN;
  const at = new Date(Number.isFinite(atMs) && atMs <= Date.now() + 60_000 ? atMs : Date.now()).toISOString();
  const address = typeof input.address === 'string' ? input.address.slice(0, 40) : null;
  const scale = typeof input.scale === 'string' ? input.scale.slice(0, 40) : null;
  const relayId = Number.isInteger(input.relayId) && getDb().prepare('SELECT 1 FROM ble_relays WHERE id = ?').get(input.relayId)
    ? input.relayId as number : null;

  const db = getDb();
  const since = new Date(Date.parse(at) - SAME_WEIGH_IN_S * 1000).toISOString();
  const same = db.prepare('SELECT id, person_id FROM weigh_ins WHERE address IS ? AND at >= ? AND ABS(weight_kg - ?) < ? ORDER BY at DESC LIMIT 1')
    .get(address, since, weightKg, SAME_WEIGHT_KG) as { id: number; person_id: number | null } | undefined;
  if (same) return { id: same.id, personId: same.person_id, duplicate: true };

  const personId = matchPerson(weightKg, at) ?? onlyPerson(weightKg);
  const { lastInsertRowid } = db.prepare(
    'INSERT INTO weigh_ins (at, person_id, weight_kg, resistance, guessed, scale, address, relay_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(at, personId, Math.round(weightKg * 100) / 100, resistance, personId === null ? 0 : 1, scale, address, relayId);
  emitBody();
  return { id: Number(lastInsertRowid), personId, duplicate: false };
}

/**
 * With one profile in the home, a weigh-in is theirs until a second person is added, unless it's far from
 * their last one (8%, at least 5 kg): a visitor, asked about rather than added to their trend.
 */
function onlyPerson(weightKg: number): number | null {
  const all = getDb().prepare('SELECT id FROM body_people LIMIT 2').all() as { id: number }[];
  if (all.length !== 1) return null;
  const last = getDb().prepare('SELECT weight_kg FROM weigh_ins WHERE person_id = ? ORDER BY at DESC, id DESC LIMIT 1').get(all[0].id) as { weight_kg: number } | undefined;
  if (last && Math.abs(last.weight_kg - weightKg) > Math.max(5, last.weight_kg * 0.08)) return null;
  return all[0].id;
}

const weighInRow = (id: number) => getDb().prepare('SELECT * FROM weigh_ins WHERE id = ?').get(id) as WeighInRow | undefined;

/** Whether `who` may change a weigh-in: theirs, an unclaimed one, or any for an admin. */
function mayChange(r: WeighInRow, who: Who): boolean {
  if (who.admin || r.person_id === null) return true;
  const p = personRow(r.person_id);
  return !!p && canEdit(p, who);
}

/** Says whose a weigh-in is (null: "not me"), chosen by someone, so no longer a guess. */
export function assignWeighIn(id: number, personId: unknown, who: Who): Reading {
  const r = weighInRow(id);
  if (!r) throw new BodyError('Weigh-in not found', 'NOT_FOUND');
  if (!mayChange(r, who)) throw new BodyError('That weigh-in is someone else’s', 'FORBIDDEN');
  let target: PersonRow | undefined;
  if (personId !== null) {
    if (!Number.isInteger(personId)) throw new BodyError('personId must be a number or null');
    target = personRow(personId as number);
    if (!target || !canSee(target, who)) throw new BodyError('Person not found', 'NOT_FOUND');
    if (!canEdit(target, who) && target.user_id !== null) throw new BodyError('Only they or an admin can give them a weigh-in', 'FORBIDDEN');
  }
  getDb().prepare('UPDATE weigh_ins SET person_id = ?, guessed = 0 WHERE id = ?').run(target?.id ?? null, id);
  emitBody();
  return toReading(weighInRow(id)!, target, homeToday());
}

/**
 * Deletes a weigh-in. One nobody has claimed yet may be someone's real weigh-in waiting for them, so only an
 * admin deletes those; otherwise they leave the list on their own after 30 days.
 */
export function removeWeighIn(id: number, who: Who): void {
  const r = weighInRow(id);
  if (!r) throw new BodyError('Weigh-in not found', 'NOT_FOUND');
  if (r.person_id === null && !who.admin) throw new BodyError('Only an admin can delete a weigh-in nobody has claimed', 'FORBIDDEN');
  if (!mayChange(r, who)) throw new BodyError('That weigh-in is someone else’s', 'FORBIDDEN');
  getDb().prepare('DELETE FROM weigh_ins WHERE id = ?').run(id);
  emitBody();
}

/** For the scale's guest profile: the last weight anyone weighed (the scale wants one before it measures). */
export function lastWeightKg(): number | null {
  const r = getDb().prepare('SELECT weight_kg FROM weigh_ins ORDER BY at DESC, id DESC LIMIT 1').get() as { weight_kg: number } | undefined;
  return r?.weight_kg ?? null;
}

/** A person's own latest reading, for "how much do I weigh?": the asker's profile, or null. */
export function latestFor(userId: number): { person: PersonRow; reading: Reading; before: Reading | null } | null {
  const p = getDb().prepare('SELECT * FROM body_people WHERE user_id = ?').get(userId) as PersonRow | undefined;
  if (!p) return null;
  return latestOf(p);
}

export function latestOf(p: PersonRow): { person: PersonRow; reading: Reading; before: Reading | null } | null {
  const rows = getDb().prepare('SELECT * FROM weigh_ins WHERE person_id = ? ORDER BY at DESC, id DESC LIMIT 1').all(p.id) as WeighInRow[];
  if (!rows.length) return null;
  const today = homeToday();
  const t = Date.parse(rows[0].at);
  const weekAgo = new Date(t - 6 * 86_400_000).toISOString();
  // A week before, morning with morning (or evening with evening) when one is within a day and a half of it.
  const near = getDb().prepare('SELECT * FROM weigh_ins WHERE person_id = ? AND at BETWEEN ? AND ? ORDER BY at DESC, id DESC')
    .all(p.id, new Date(t - 8.5 * 86_400_000).toISOString(), new Date(t - 5.5 * 86_400_000).toISOString()) as WeighInRow[];
  const alike = near.filter((r) => isMorning(r.at) === isMorning(rows[0].at))
    .sort((a, b) => Math.abs(Date.parse(a.at) - (t - 7 * 86_400_000)) - Math.abs(Date.parse(b.at) - (t - 7 * 86_400_000)))[0];
  const before = alike ?? getDb().prepare('SELECT * FROM weigh_ins WHERE person_id = ? AND at <= ? ORDER BY at DESC, id DESC LIMIT 1')
    .get(p.id, weekAgo) as WeighInRow | undefined;
  return { person: p, reading: toReading(rows[0], p, today), before: before ? toReading(before, p, today) : null };
}

export const personRowById = personRow;
