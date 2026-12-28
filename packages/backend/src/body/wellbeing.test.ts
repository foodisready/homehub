/**
 * Well-being goals and targets (body/targets.ts, body/wellbeing.ts): the numbers, who may see and change a goal,
 * and the guardrails (no weight-based goals under 18, a doctor's limit hides the number). Temp SQLite DB; modules
 * load in before(), after DB_PATH is set.
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import http from 'node:http';
import express from 'express';
import { goalsFor, targetsFor, type TargetInput } from './targets';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-wellbeing-test-'));

const input = (over: Partial<TargetInput> = {}): TargetInput => ({
  goal: 'recomp', age: 40, heightCm: 167.6, weightKg: 64.7, limits: { protein: false, fluids: false }, overrides: {}, ...over,
});
const find = (over: Partial<TargetInput>, key: string) => targetsFor(input(over)).find((t) => t.key === key);

describe('well-being targets', () => {
  it('works protein out per kg, rounded to 5 g, and spread over three meals', () => {
    const p = find({}, 'protein')!;
    // 64.7 kg × 1.4–1.6 g = 90.6–103.5 g.
    assert.deepEqual([p.lo, p.hi, p.unit, p.per], [90, 105, 'g', 'day']);
    assert.deepEqual(p.perMeal, [30, 35]);
    assert.equal(p.main, true);
    assert.deepEqual(p.basis, { kind: 'per-kg', perKg: [1.4, 1.6], weightKg: 64.7, adjusted: false, older: false });
  });

  it('puts the goal’s own targets first, in its order, then the rest', () => {
    assert.deepEqual(targetsFor(input()).map((t) => `${t.key}${t.main ? '*' : ''}`),
      ['protein*', 'strength*', 'movement*', 'water', 'veg', 'sleep']);
    assert.deepEqual(targetsFor(input({ goal: 'energy' })).filter((t) => t.main).map((t) => t.key), ['water', 'sleep', 'movement']);
  });

  it('raises protein to at least 1.2 g/kg from 65, and adds balance practice', () => {
    const p = find({ goal: 'energy', age: 70 }, 'protein')!;
    assert.deepEqual(p.basis.kind === 'per-kg' && p.basis.perKg, [1.2, 1.4]);
    assert.equal(p.basis.kind === 'per-kg' && p.basis.older, true);
    assert.ok(find({ goal: 'energy', age: 70 }, 'balance'));
    assert.equal(find({ goal: 'energy', age: 40 }, 'balance'), undefined);
    assert.deepEqual([find({ age: 70 }, 'sleep')!.lo, find({ age: 70 }, 'sleep')!.hi], [7, 8]);
  });

  it('uses the weight at a BMI of 25 for protein above a BMI of 30', () => {
    const p = find({ goal: 'lose_slowly', weightKg: 100, heightCm: 170 }, 'protein')!;
    // 25 × 1.7² = 72.25 kg; × 1.6–2.0 = 115.6–144.5 g.
    assert.deepEqual([p.lo, p.hi], [115, 145]);
    assert.equal(p.basis.kind === 'per-kg' && p.basis.adjusted, true);
    assert.equal(p.basis.kind === 'per-kg' && p.basis.weightKg, 72.3);
  });

  it('gives water in glasses from weight, capped, with a general number before any weigh-in', () => {
    assert.deepEqual([find({}, 'water')!.lo, find({}, 'water')!.hi], [8, 9]);
    assert.deepEqual([find({ weightKg: 180, heightCm: 190 }, 'water')!.hi], [16]);
    const none = find({ weightKg: null }, 'water')!;
    assert.deepEqual([none.lo, none.hi, none.basis.kind], [8, 10, 'guide']);
    assert.deepEqual(find({ weightKg: null }, 'protein')!.basis, { kind: 'need-weigh-in' });
  });

  it('hides the number a doctor limits, and shows the number the person entered', () => {
    const limited = input({ limits: { protein: true, fluids: true } });
    const t = targetsFor(limited);
    assert.deepEqual(t.find((x) => x.key === 'protein')!.basis, { kind: 'ask-doctor' });
    assert.equal(t.find((x) => x.key === 'protein')!.lo, null);
    assert.deepEqual(t.find((x) => x.key === 'water')!.basis, { kind: 'ask-doctor' });
    const own = find({ limits: { protein: true, fluids: false }, overrides: { protein: 60 } }, 'protein')!;
    assert.deepEqual([own.lo, own.hi, own.basis.kind, own.perMeal], [60, null, 'own', [20, 20]]);
  });

  it('gives children no protein or weight number, and their own movement, water and sleep', () => {
    assert.deepEqual(goalsFor(12), ['active', 'energy', 'veg']);
    assert.deepEqual(goalsFor(5), []);
    assert.equal(goalsFor(18).length, 7);
    const kid = targetsFor(input({ goal: 'active', age: 12 }));
    assert.equal(kid.find((t) => t.key === 'protein'), undefined);
    const move = kid.find((t) => t.key === 'movement')!;
    assert.deepEqual([move.lo, move.unit, move.per], [60, 'min', 'day']);
    assert.deepEqual([kid.find((t) => t.key === 'water')!.lo, kid.find((t) => t.key === 'water')!.hi], [7, 8]);
    assert.deepEqual(kid.find((t) => t.key === 'water')!.basis, { kind: 'guide', guide: 'children' });
    assert.deepEqual([kid.find((t) => t.key === 'sleep')!.lo, kid.find((t) => t.key === 'sleep')!.hi], [9, 12]);
  });
});

let server: http.Server;
let base: string;
let db: import('better-sqlite3').Database;
let users: Record<string, { sub: number; role: string }>;
const call = (who: string, method: string, url: string, body?: object) => fetch(`${base}${url}`, {
  method, headers: { 'Content-Type': 'application/json', 'X-Test-User': who }, body: body ? JSON.stringify(body) : undefined,
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const j = async (r: Response): Promise<any> => r.json();
const daysAgo = (d: number, hourUtc = 13) => { const t = new Date(Date.now() - d * 86_400_000); t.setUTCHours(hourUtc, 0, 0, 0); return t.toISOString(); };

describe('well-being goals', () => {
  let dadPerson: number, kidPerson: number;

  before(async () => {
    process.env.DB_PATH = path.join(TMP, 'db.sqlite');
    process.env.TIMEZONE = 'America/New_York';
    const { getDb } = await import('../db');
    const auth = await import('../auth/auth.service');
    const { bodyRouter } = await import('../routes/body');
    db = getDb();
    const mum = (await auth.createUser('mum', 'pass-word-1', 'admin')).id;
    const dad = (await auth.createUser('dad', 'pass-word-2', 'member')).id;
    users = { mum: { sub: mum, role: 'admin' }, dad: { sub: dad, role: 'member' } };
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      const u = users[String(req.headers['x-test-user'])];
      req.user = { sub: u.sub, name: String(req.headers['x-test-user']), role: u.role } as typeof req.user;
      next();
    });
    app.use('/api/body', bodyRouter);
    await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', () => resolve()); });
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });

  beforeEach(() => {
    db.prepare('DELETE FROM body_people').run();
    const add = db.prepare("INSERT INTO body_people (name, user_id, sex, birth_date, height_cm, unit) VALUES (?, ?, 'male', ?, 170, 'lb')");
    dadPerson = Number(add.run('Dad', users.dad.sub, '1975-05-01').lastInsertRowid);
    kidPerson = Number(add.run('Kid', null, '2014-05-01').lastInsertRowid);
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    fs.rmSync(TMP, { recursive: true, force: true });
  });

  it('lets a person set their own goal, worked out from their recent morning weight', async () => {
    const w = db.prepare('INSERT INTO weigh_ins (at, person_id, weight_kg) VALUES (?, ?, ?)');
    w.run(daysAgo(3), dadPerson, 70);    // 8 am in New York: a morning
    w.run(daysAgo(2), dadPerson, 72);
    w.run(daysAgo(2, 2), dadPerson, 80); // 9 pm the evening before: not counted while there are mornings
    w.run(daysAgo(40), dadPerson, 90);   // too long ago
    let res = await call('dad', 'PATCH', `/api/body/people/${dadPerson}/wellbeing`, { goal: 'recomp', limits: { protein: false, fluids: false } });
    assert.equal(res.status, 200, await res.clone().text());
    const w1 = await j(res);
    assert.equal(w1.goal.goal, 'recomp');
    assert.equal(w1.limits.asked, true);
    const protein = w1.targets.find((t: { key: string }) => t.key === 'protein');
    assert.equal(protein.basis.weightKg, 71);
    assert.deepEqual([protein.lo, protein.hi], [100, 115]);

    res = await call('dad', 'PATCH', `/api/body/people/${dadPerson}/wellbeing`, { overrides: { protein: 80 } });
    assert.equal((await j(res)).targets.find((t: { key: string }) => t.key === 'protein').lo, 80);
    res = await call('dad', 'PATCH', `/api/body/people/${dadPerson}/wellbeing`, { overrides: { protein: null } });
    assert.equal((await j(res)).targets.find((t: { key: string }) => t.key === 'protein').basis.kind, 'per-kg');
    res = await call('dad', 'PATCH', `/api/body/people/${dadPerson}/wellbeing`, { overrides: { protein: 9000 } });
    assert.equal(res.status, 400);
  });

  it('keeps a person’s goal from admins unless they share it, and admins never change it', async () => {
    await call('dad', 'PATCH', `/api/body/people/${dadPerson}/wellbeing`, { goal: 'steady' });
    assert.equal((await call('mum', 'GET', `/api/body/people/${dadPerson}/wellbeing`)).status, 404);
    await call('dad', 'PATCH', `/api/body/people/${dadPerson}/wellbeing`, { sharedWithAdmins: true });
    const seen = await call('mum', 'GET', `/api/body/people/${dadPerson}/wellbeing`);
    assert.equal(seen.status, 200);
    const body = await j(seen);
    assert.equal(body.canEdit, false);
    assert.equal(body.limits, undefined, 'a shared goal doesn’t show the doctor answers');
    assert.ok(!body.targets.some((t: { key: string }) => t.key === 'protein' || t.key === 'water'), 'protein and water are never shown, limited or not');
    await call('dad', 'PATCH', `/api/body/people/${dadPerson}/wellbeing`, { limits: { protein: true, fluids: false }, overrides: { water: 6 } });
    const keys = (await j(await call('mum', 'GET', `/api/body/people/${dadPerson}/wellbeing`))).targets.map((t: { key: string }) => t.key);
    assert.ok(!keys.includes('protein') && !keys.includes('water'), 'nor targets that give them away');
    assert.ok(keys.includes('strength'));
    assert.equal((await call('mum', 'PATCH', `/api/body/people/${dadPerson}/wellbeing`, { goal: 'energy' })).status, 403);
  });

  it('lets admins look after someone without an account, with goals for their age', async () => {
    assert.equal((await call('dad', 'GET', `/api/body/people/${kidPerson}/wellbeing`)).status, 404);
    let res = await call('mum', 'PATCH', `/api/body/people/${kidPerson}/wellbeing`, { goal: 'lose_slowly' });
    assert.equal(res.status, 400);
    assert.match((await j(res)).error, /for adults/);
    res = await call('mum', 'PATCH', `/api/body/people/${kidPerson}/wellbeing`, { goal: 'active' });
    const w = await j(res);
    assert.deepEqual(w.choices, ['active', 'energy', 'veg']);
    assert.equal(w.targets.some((t: { key: string }) => t.key === 'protein'), false);
    assert.equal((await call('mum', 'PATCH', `/api/body/people/${kidPerson}/wellbeing`, { sharedWithAdmins: true })).status, 400);
  });

  it('keeps earlier goals, except one changed the day it was picked', async () => {
    await call('dad', 'PATCH', `/api/body/people/${dadPerson}/wellbeing`, { goal: 'recomp' });
    await call('dad', 'PATCH', `/api/body/people/${dadPerson}/wellbeing`, { goal: 'energy' });
    let w = await j(await call('dad', 'GET', `/api/body/people/${dadPerson}/wellbeing`));
    assert.deepEqual([w.goal.goal, w.past.length], ['energy', 0]);
    db.prepare('UPDATE wellbeing_goals SET started = ? WHERE person_id = ?').run('2026-11-01', dadPerson);
    await call('dad', 'PATCH', `/api/body/people/${dadPerson}/wellbeing`, { goal: null });
    w = await j(await call('dad', 'GET', `/api/body/people/${dadPerson}/wellbeing`));
    assert.equal(w.goal, null);
    assert.deepEqual(w.past.map((g: { goal: string; started: string }) => [g.goal, g.started]), [['energy', '2026-11-01']]);
    assert.deepEqual(w.targets, []);
  });

  it('goes when the profile is linked to another account, or none, so an admin can’t read it', async () => {
    await call('dad', 'PATCH', `/api/body/people/${dadPerson}/wellbeing`, { goal: 'recomp', limits: { protein: true, fluids: false } });
    db.prepare('UPDATE body_people SET name = ? WHERE id = ?').run('Daddy', dadPerson);
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM wellbeing_goals').get() as { n: number }).n, 1, 'other changes keep it');
    assert.equal((await call('mum', 'PATCH', `/api/body/people/${dadPerson}`, { userId: null })).status, 200);
    const w = await j(await call('mum', 'GET', `/api/body/people/${dadPerson}/wellbeing`));
    assert.deepEqual([w.goal, w.limits.protein, w.limits.asked], [null, false, false]);
  });

  it('goes when the person does', async () => {
    await call('dad', 'PATCH', `/api/body/people/${dadPerson}/wellbeing`, { goal: 'recomp', limits: { protein: true, fluids: false } });
    db.prepare('DELETE FROM body_people WHERE id = ?').run(dadPerson);
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM wellbeing_goals').get() as { n: number }).n, 0);
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM wellbeing_profiles').get() as { n: number }).n, 0);
  });
  it('asks one question a day from the goal, takes a tap, offers one more, and fills the week’s ring', async () => {
    db.prepare('INSERT INTO weigh_ins (at, person_id, weight_kg) VALUES (?, ?, ?)').run(daysAgo(1), dadPerson, 70);
    let w = await j(await call('dad', 'PATCH', `/api/body/people/${dadPerson}/wellbeing`, { goal: 'recomp', limits: { protein: false, fluids: false } }));
    const first = w.today.question;
    assert.ok(['protein', 'strength', 'movement'].includes(first.topic), `the goal’s own topics first, not ${first.topic}`);
    assert.deepEqual(w.today.answered, []);
    assert.deepEqual(w.week.rows, []);
    // The protein question's foods, each with its grams; answered with two.
    const protein = async () => {
      for (let i = 0; i < 3 && w.today.question?.topic !== 'protein'; i++) {
        const q = w.today.question;
        const answer = q.kind === 'yesno' ? { yes: true } : q.kind === 'minutes' ? { minutes: 45 } : { n: 3 };
        w = await j(await call('dad', 'POST', `/api/body/people/${dadPerson}/wellbeing/answers`, { questionId: q.id, answer }));
      }
    };
    await protein();
    if (w.today.question?.topic === 'protein') {
      const q = w.today.question;
      assert.equal(q.choices.find((c: { key: string }) => c.key === 'egg').grams, 12);
      const res = await call('dad', 'POST', `/api/body/people/${dadPerson}/wellbeing/answers`, { questionId: q.id, answer: { foods: ['egg', 'chicken'] } });
      assert.equal(res.status, 200, await res.clone().text());
      w = await j(res);
      const a = w.today.answered.find((x: { topic: string }) => x.topic === 'protein');
      assert.equal(a.answer, 'Eggs, Chicken');
      assert.match(a.reply, /^About 35 g of protein\. That’s on target/);
    }
    assert.ok(w.today.answered.length >= 1 && w.today.answered.length <= 3);
    // By the day each answer is about ("water yesterday" counts on yesterday), within Monday to Sunday.
    const about = (db.prepare('SELECT DISTINCT day FROM wellbeing_answers WHERE person_id = ? AND day >= ? ORDER BY day').all(dadPerson, w.week.from) as { day: string }[]).map((r) => r.day);
    assert.deepEqual(w.week.days.filter((d: { answered: boolean | null }) => d.answered).map((d: { day: string }) => d.day), about);
    assert.equal(w.week.rows.length > 0, about.length > 0);
    // Three a day at most.
    while (w.today.question) {
      const q = w.today.question;
      const answer = q.kind === 'foods' ? { none: true } : q.kind === 'yesno' ? { yes: false } : q.kind === 'minutes' ? { minutes: 0 }
        : q.kind === 'sleep' ? { sleep: 'ok' } : q.kind === 'scale' ? { n: 3 } : { n: 0 };
      w = await j(await call('dad', 'POST', `/api/body/people/${dadPerson}/wellbeing/answers`, { questionId: q.id, answer }));
    }
    assert.equal(w.today.answered.length, 3);
    // An answer can be changed; a question not asked can't be answered.
    const again = w.today.answered[0];
    assert.equal((await call('dad', 'POST', `/api/body/people/${dadPerson}/wellbeing/answers`, { questionId: 'alcohol', answer: { n: 0 } })).status, 409);
    assert.equal((await call('dad', 'POST', `/api/body/people/${dadPerson}/wellbeing/answers`, { questionId: again.questionId, answer: { bogus: 1 } })).status, 400);
  });

  it('stops for the day at “Skip today” (until “Ask me after all”), and never asks protein or water a doctor limits', async () => {
    let w = await j(await call('dad', 'PATCH', `/api/body/people/${dadPerson}/wellbeing`, { goal: 'veg', limits: { protein: true, fluids: true } }));
    const seen = new Set<string>();
    for (let day = 0; day < 6; day++) {
      db.prepare('DELETE FROM wellbeing_answers').run();
      w = await j(await call('dad', 'GET', `/api/body/people/${dadPerson}/wellbeing`));
      if (w.today.question) seen.add(w.today.question.topic);
    }
    assert.ok(!seen.has('protein') && !seen.has('water'), [...seen].join());
    const q = w.today.question;
    w = await j(await call('dad', 'POST', `/api/body/people/${dadPerson}/wellbeing/answers`, { questionId: q.id, answer: { skipped: true } }));
    assert.deepEqual([w.today.question, w.today.skipped, w.today.answered.length], [null, true, 0]);
    // "Ask me after all" brings it back; only they can.
    assert.equal((await call('mum', 'DELETE', `/api/body/people/${dadPerson}/wellbeing/skip`)).status, 404);
    w = await j(await call('dad', 'DELETE', `/api/body/people/${dadPerson}/wellbeing/skip`));
    assert.deepEqual([w.today.question?.id, w.today.skipped], [q.id, false]);
  });

  it('asks moving, strength and balance as one “What did you do yesterday?”, counted on each', async () => {
    const { recordAnswer, todayFor, ringFor, questionById } = await import('./daily');
    const w = await j(await call('dad', 'PATCH', `/api/body/people/${dadPerson}/wellbeing`, { goal: 'steady', limits: { protein: false, fluids: false } }));
    // A Wednesday, so yesterday is in the same week (Monday to Sunday): on a real Monday it would be last week's.
    const today = '2026-12-23';
    db.prepare('DELETE FROM wellbeing_answers WHERE person_id = ?').run(dadPerson);
    const ctx = { personId: dadPerson, age: 70, goal: 'steady' as const, targets: w.targets, today };
    const view = (await import('./daily')).questionView(questionById('strength')!, ctx);
    assert.equal(view.activity?.text, 'What did you do yesterday?');
    assert.deepEqual(view.activity?.choices.map((c) => [c.key, c.ask ?? null]),
      [['walk', 'Walk: how long?'], ['stretch', 'Stretching: how long?'], ['taichi', 'Tai chi: how long?'], ['strength', null], ['sport', 'Sport or dancing: how long?']]);
    // Walked 30 and stretched 15: 30 moving minutes, balance practice, no strength.
    recordAnswer(ctx, 'strength', { activity: { walk: 30, stretch: 15 } }, 'app', new Date(), true);
    const rows = db.prepare('SELECT question_id, answer, via FROM wellbeing_answers WHERE person_id = ? ORDER BY question_id').all(dadPerson) as { question_id: string; answer: string; via: string }[];
    assert.deepEqual(rows.map((r) => [r.question_id, JSON.parse(r.answer).minutes ?? JSON.parse(r.answer).yes, r.via]),
      [['balance', true, 'fill'], ['movement', 30, 'fill'], ['strength', false, 'app']]);
    const t = todayFor(ctx);
    assert.equal(t.answered.length, 1, 'one of the day’s three');
    assert.equal(t.answered[0].answer, 'Walk 30 min, Stretching 15 min');
    assert.equal(t.answered[0].reply, '30 minutes this week so far.');
    assert.ok(!['movement', 'strength', 'balance'].includes(t.question?.topic ?? ''), 'none of the three asked again today');
    const ring = ringFor(ctx);
    assert.equal(ring.rows.find((r) => r.topic === 'balance')?.total?.n, 1);
    // Changed to strength and tai chi: a strength day, the minutes follow.
    recordAnswer(ctx, 'strength', { activity: { strength: 0, taichi: 20 } }, 'app', new Date(), true);
    const t2 = todayFor(ctx);
    assert.equal(t2.answered[0].answer, 'Tai chi 20 min, Strength');
    assert.match(t2.answered[0].reply, /^20 minutes this week so far\. 1 of 2 strength days this week\.$/);
    // A rest day; nonsense isn't saved.
    recordAnswer(ctx, 'strength', { activity: {} }, 'app', new Date(), true);
    assert.equal(todayFor(ctx).answered[0].reply, 'A rest day. Rest is part of getting stronger.');
    assert.throws(() => recordAnswer(ctx, 'strength', { activity: { swim: 30 } }, 'app', new Date(), true), /activity must be/);
    db.prepare('DELETE FROM wellbeing_answers WHERE person_id = ?').run(dadPerson);
  });

  it('fills in today and the two days before by hand, counted on that day and never asked again', async () => {
    let w = await j(await call('dad', 'PATCH', `/api/body/people/${dadPerson}/wellbeing`, { goal: 'recomp', limits: { protein: false, fluids: false } }));
    const today: string = w.week.days.find((d: { answered: boolean | null }, i: number, all: { answered: boolean | null }[]) => d.answered !== null && (i === 6 || all[i + 1].answered === null)).day;
    const back = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
    const yesterday = back(1);
    let day = await j(await call('dad', 'GET', `/api/body/people/${dadPerson}/wellbeing/days/${yesterday}`));
    assert.deepEqual(day.days, [today, yesterday, back(2)]);
    const ids = day.items.map((i: { id: string }) => i.id);
    assert.ok(ids.includes('protein_dinner') && ids.includes('strength') && !ids.includes('stress'), ids.join());
    assert.equal(day.items.find((i: { id: string }) => i.id === 'protein_dinner').text, 'Protein at dinner?');
    assert.match(day.items.find((i: { id: string }) => i.id === 'protein_dinner').hint, /^Tap what was in it, then how much\. A mixed dish/);
    // The person's own aim for a meal, beside the running total; each day's tab says how much is filled in.
    assert.deepEqual(day.items.find((i: { id: string }) => i.id === 'protein_dinner').aim, w.targets.find((t: { key: string }) => t.key === 'protein').perMeal);
    assert.deepEqual(day.counts.map((c: { day: string; answered: number }) => [c.day, c.answered]), [[today, 0], [yesterday, 0], [back(2), 0]]);
    assert.equal(day.counts[0].of, day.items.length);
    // Each food says what one serving of it is, as its grams count it.
    assert.deepEqual(day.items.find((i: { id: string }) => i.id === 'protein_dinner').choices.find((c: { key: string }) => c.key === 'fish'),
      { key: 'fish', label: 'Fish, shrimp or seafood', serving: 'palm-sized piece', grams: 20 });
    if (ids.includes('water')) assert.match(day.items.find((i: { id: string }) => i.id === 'water').hint, /8 oz \(250 ml\)/);
    assert.equal(day.items[0].topic === 'protein' || day.items[0].topic === 'strength' || day.items[0].topic === 'movement', true, 'the goal’s own first');
    // Only those three days, only the person, only its questions, only answers that fit.
    assert.equal((await call('dad', 'GET', `/api/body/people/${dadPerson}/wellbeing/days/${back(3)}`)).status, 400);
    assert.equal((await call('mum', 'GET', `/api/body/people/${dadPerson}/wellbeing/days/${yesterday}`)).status, 404);
    assert.equal((await call('dad', 'PUT', `/api/body/people/${dadPerson}/wellbeing/days/${yesterday}/stress`, { answer: { n: 3 } })).status, 400);
    assert.equal((await call('dad', 'PUT', `/api/body/people/${dadPerson}/wellbeing/days/${yesterday}/strength`, { answer: { skipped: true } })).status, 400);
    assert.equal((await call('dad', 'PUT', `/api/body/people/${dadPerson}/wellbeing/days/${yesterday}/strength`, {})).status, 400);
    // Yesterday's dinner and strength, then a change.
    let r = await j(await call('dad', 'PUT', `/api/body/people/${dadPerson}/wellbeing/days/${yesterday}/protein_dinner`, { answer: { foods: ['egg'] } }));
    r = await j(await call('dad', 'PUT', `/api/body/people/${dadPerson}/wellbeing/days/${yesterday}/protein_dinner`, { answer: { foods: ['fish', 'tofu'] } }));
    r = await j(await call('dad', 'PUT', `/api/body/people/${dadPerson}/wellbeing/days/${yesterday}/strength`, { answer: { yes: true } }));
    const dinner = r.day.items.find((i: { id: string }) => i.id === 'protein_dinner');
    assert.deepEqual([dinner.answer, dinner.answerText], [{ foods: ['fish', 'tofu'] }, 'Fish, shrimp or seafood, Tofu · about 30 g']);
    // The Today card for yesterday, as the Body page's date bar picks it: yesterday's dinner and strength.
    const was = await j(await call('dad', 'GET', `/api/body/people/${dadPerson}/wellbeing/progress/${yesterday}`));
    const byKey = Object.fromEntries(was.progress.map((x: { key: string }) => [x.key, x]));
    assert.equal(was.day, yesterday);
    assert.equal(byKey.protein.now, 30);
    assert.equal(byKey.strength.today, true);
    assert.equal((await call('dad', 'GET', `/api/body/people/${dadPerson}/wellbeing/progress/2099-01-01`)).status, 400);
    assert.equal((await call('dad', 'GET', `/api/body/people/${dadPerson}/wellbeing/progress/yesterday`)).status, 400);
    assert.equal((await call('mum', 'GET', `/api/body/people/${dadPerson}/wellbeing/progress/${yesterday}`)).status, 404);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM wellbeing_answers WHERE question_id = 'protein_dinner'").get() as { n: number }).n, 1);
    // A portion when it wasn't one serving: congee with a little pork.
    const bad = (answer: object) => call('dad', 'PUT', `/api/body/people/${dadPerson}/wellbeing/days/${yesterday}/protein_lunch`, { answer });
    assert.equal((await bad({ foods: ['meat'], sizes: { meat: 'huge' } })).status, 400);
    assert.equal((await bad({ foods: ['meat'], sizes: { egg: 'small' } })).status, 400);
    const lunch = (await j(await bad({ foods: ['meat', 'egg'], sizes: { meat: 'small' } }))).day.items.find((i: { id: string }) => i.id === 'protein_lunch');
    assert.deepEqual([lunch.answer, lunch.answerText], [{ foods: ['meat', 'egg'], sizes: { meat: 'small' } }, 'Meat: pork, beef, lamb, duck (a little), Eggs · about 25 g']);
    assert.equal((await j(await call('dad', 'GET', `/api/body/people/${dadPerson}/wellbeing/days/${yesterday}`))).counts[1].answered, 3);
    // A meal described in words keeps the words with it; without Claude, HomeHub's own food words read it.
    const noted = (await j(await bad({ foods: ['meat', 'rice'], sizes: { meat: 'small' }, note: '  beef brisket   noodle soup ' }))).day.items.find((i: { id: string }) => i.id === 'protein_lunch');
    assert.deepEqual([noted.answer.note, noted.answerText], ['beef brisket noodle soup', 'Meat: pork, beef, lamb, duck (a little), Rice or noodles · beef brisket noodle soup · about 15 g']);
    assert.equal((await call('dad', 'PUT', `/api/body/people/${dadPerson}/wellbeing/days/${yesterday}/protein_lunch`, { answer: { foods: ['meat'], note: 5 } })).status, 400);
    const read = await call('dad', 'POST', `/api/body/people/${dadPerson}/wellbeing/meal-text`, { text: '叉燒飯同菜心' });
    assert.deepEqual(await j(read), { dish: '叉燒飯同菜心', seen: '', foods: [{ food: 'meat', grams: 22 }, { food: 'rice', grams: 5 }], veg: 1, fruit: 0, drinks: [], by: 'words' });
    assert.equal((await call('dad', 'POST', `/api/body/people/${dadPerson}/wellbeing/meal-text`, { text: 'a burrito' })).status, 409);
    assert.equal((await call('mum', 'POST', `/api/body/people/${dadPerson}/wellbeing/meal-text`, { text: 'rice' })).status, 404);
    // Sleep, with hours if known (to the half hour), and a line on what one counts as.
    assert.ok(ids.includes('sleep'), ids.join());
    assert.match(day.items.find((i: { id: string }) => i.id === 'sleep').hint, /^Well: you woke up rested/);
    assert.equal((await call('dad', 'PUT', `/api/body/people/${dadPerson}/wellbeing/days/${yesterday}/sleep`, { answer: { sleep: 'ok', hours: 6.3 } })).status, 400);
    assert.equal((await call('dad', 'PUT', `/api/body/people/${dadPerson}/wellbeing/days/${yesterday}/sleep`, { answer: { sleep: 'ok', hours: 20 } })).status, 400);
    const slept = await j(await call('dad', 'PUT', `/api/body/people/${dadPerson}/wellbeing/days/${yesterday}/sleep`, { answer: { sleep: 'ok', hours: 6.5 } }));
    const sl = slept.day.items.find((i: { id: string }) => i.id === 'sleep');
    assert.deepEqual([sl.answer, sl.answerText], [{ sleep: 'ok', hours: 6.5 }, 'OK · 6.5 h']);
    // Counted on yesterday (when it's this week), not as today's question, and today doesn't ask about it.
    w = r.wellbeing;
    assert.deepEqual(w.today.answered, []);
    assert.ok(!['protein_dinner', 'strength'].includes(w.today.question.id), w.today.question.id);
    if (yesterday >= w.week.from) {
      assert.equal(w.week.days.find((d: { day: string }) => d.day === yesterday).answered, true);
      assert.equal(w.week.days.find((d: { day: string }) => d.day === today).answered, false);
      assert.equal(w.week.rows.find((x: { topic: string }) => x.topic === 'strength').total.n, 1);
    }
    // Today's lunch filled in now isn't asked about tomorrow; today's three are still three.
    await call('dad', 'PUT', `/api/body/people/${dadPerson}/wellbeing/days/${today}/protein_lunch`, { answer: { foods: ['chicken'] } });
    for (let i = 0; i < 3; i++) {
      const q = w.today.question;
      assert.ok(q, `question ${i + 1} of 3`);
      const answer = q.kind === 'foods' ? { none: true } : q.kind === 'yesno' ? { yes: false } : q.kind === 'minutes' ? { minutes: 0 }
        : q.kind === 'sleep' ? { sleep: 'ok' } : { n: 3 };
      w = await j(await call('dad', 'POST', `/api/body/people/${dadPerson}/wellbeing/answers`, { questionId: q.id, answer }));
    }
    assert.equal(w.today.question, null);
    const { pickQuestion } = await import('./daily');
    const ctx = { personId: dadPerson, age: 40, goal: 'recomp' as const, targets: [{ key: 'protein', main: true, basis: { kind: 'per-kg' } }] as never, today: back(-1) };
    for (let n = 0; n < 5; n++) assert.notEqual(pickQuestion(ctx)?.id, 'protein_lunch');
    // Cleared.
    r = await j(await call('dad', 'PUT', `/api/body/people/${dadPerson}/wellbeing/days/${yesterday}/strength`, { answer: null }));
    assert.equal(r.day.items.find((i: { id: string }) => i.id === 'strength').answer, null);
    // Today's own day, and the glasses of water drunk so far today, for Log a meal and +1 a glass.
    assert.equal(r.wellbeing.today.day, today);
    if (ids.includes('water')) {
      assert.deepEqual(r.wellbeing.today.water, { n: 0, max: 12 });
      r = await j(await call('dad', 'PUT', `/api/body/people/${dadPerson}/wellbeing/days/${today}/water`, { answer: { n: 3 } }));
      assert.deepEqual(r.wellbeing.today.water, { n: 3, max: 12 });
      // The Today card counts them too.
      assert.equal(r.wellbeing.today.progress.find((x: { key: string }) => x.key === 'water').now, 3);
      // Yesterday's glasses aren't today's.
      r = await j(await call('dad', 'PUT', `/api/body/people/${dadPerson}/wellbeing/days/${yesterday}/water`, { answer: { n: 7 } }));
      assert.equal(r.wellbeing.today.water.n, 3);
    } else {
      assert.equal(r.wellbeing.today.water, null);
    }
  });

  it('adds up each target for the Today card: today’s meals, water and sleep, and the week’s moving and strength', async () => {
    const { progressFor } = await import('./daily');
    const row = (day: string, topic: string, question_id: string, answer: object) =>
      ({ id: 0, person_id: 1, asked_day: day, day, topic, question_id, answer: JSON.stringify(answer), via: 'app', at: `${day}T12:00:00Z` });
    // Wednesday 2026-12-23: Monday and Tuesday are this week, Sunday the week before.
    const ctx = { personId: 1, age: 40, goal: 'recomp' as const, today: '2026-12-23', targets: [
      { key: 'protein', lo: 120, hi: 150, unit: 'g', per: 'day', main: true, perMeal: [40, 50], basis: { kind: 'own' } },
      { key: 'strength', lo: 2, hi: null, unit: 'days', per: 'week', main: true, basis: { kind: 'own' } },
      { key: 'movement', lo: 150, hi: null, unit: 'min', per: 'week', main: true, basis: { kind: 'own' } },
      { key: 'water', lo: 8, hi: 9, unit: 'glasses', per: 'day', main: false, basis: { kind: 'own' } },
      { key: 'sleep', lo: 7, hi: 9, unit: 'hours', per: 'day', main: false, basis: { kind: 'own' } },
      { key: 'veg', lo: 5, hi: null, unit: 'servings', per: 'day', main: false, basis: { kind: 'own' } },
    ] as never };
    const rows = [
      row('2026-12-20', 'movement', 'movement', { minutes: 90 }),
      row('2026-12-21', 'movement', 'movement', { minutes: 30 }),
      row('2026-12-22', 'strength', 'strength', { yes: true }),
      row('2026-12-22', 'protein', 'protein_dinner', { foods: ['fish'] }),
      row('2026-12-23', 'protein', 'protein_breakfast', { foods: ['egg'] }),
      row('2026-12-23', 'protein', 'protein_lunch', { none: true }),
      row('2026-12-23', 'water', 'water', { n: 2 }),
      row('2026-12-23', 'water', 'water', { n: 4 }),
      row('2026-12-23', 'sleep', 'sleep', { sleep: 'well', hours: 7.5 }),
      row('2026-12-23', 'movement', 'movement', { skipped: true }),
    ];
    const p = Object.fromEntries(progressFor(ctx, rows as never).map((x) => [x.key, x]));
    assert.deepEqual(Object.keys(p), ['protein', 'strength', 'movement', 'water', 'sleep', 'veg'], 'the goal’s own first');
    assert.ok((p.protein.now ?? 0) > 0 && p.protein.of === 120, 'today’s meals only, not last night’s');
    const { proteinGrams } = await import('./nutrition');
    assert.equal(p.protein.now, proteinGrams(['egg']));
    assert.deepEqual([p.water.now, p.water.of], [4, 8], 'the latest count');
    assert.deepEqual([p.sleep.now, p.sleep.sleep], [7.5, 'well']);
    assert.equal(p.veg.now, null, 'nothing said yet');
    assert.deepEqual([p.movement.now, p.movement.of, p.movement.today], [30, 150, false], 'this week from Monday; a skip isn’t moving');
    assert.deepEqual([p.strength.now, p.strength.today, p.strength.per], [1, false, 'week']);

    // An earlier day, as the date bar picks it: that day's meals, and its week only up to it.
    const tue = Object.fromEntries(progressFor({ ...ctx, today: '2026-12-22' }, rows as never).map((x) => [x.key, x]));
    assert.equal(tue.protein.now, proteinGrams(['fish']), 'that day’s dinner, not the next day’s breakfast');
    assert.equal(tue.water.now, null);
    assert.deepEqual([tue.strength.now, tue.strength.today], [1, true]);
    assert.equal(tue.movement.now, 30, 'from its Monday, not counting the Sunday before');
    const sun = Object.fromEntries(progressFor({ ...ctx, today: '2026-12-20' }, rows as never).map((x) => [x.key, x]));
    assert.equal(sun.movement.now, 90, 'the week before, up to its Sunday');
  });

  it('counts water said in Chat or on a speaker: "I drank a glass of water", 飲咗兩杯水', async () => {
    const { readDrank, runDrank } = await import('./drank');
    // What counts, in four languages, and what doesn't.
    assert.deepEqual(readDrank('I drank a glass of water'), { lang: 'en', glasses: 1 });
    assert.deepEqual(readDrank("I've had two cups of tea."), { lang: 'en', glasses: 2 });
    assert.deepEqual(readDrank('I just finished a bottle of water'), { lang: 'en', glasses: 2 });
    assert.deepEqual(readDrank('log a glass of water'), { lang: 'en', glasses: 1 });
    assert.deepEqual(readDrank('飲咗兩杯水'), { lang: 'yue', glasses: 2 });
    assert.deepEqual(readDrank('我啱啱飲咗杯茶'), { lang: 'yue', glasses: 1 });
    assert.deepEqual(readDrank('我刚刚喝了一瓶水'), { lang: 'zh', glasses: 2 });
    assert.deepEqual(readDrank('刚才喝了两杯水'), { lang: 'zh', glasses: 2 });
    assert.deepEqual(readDrank('Tôi vừa uống hai ly nước'), { lang: 'vi', glasses: 2 });
    for (const not of ['add a glass of water to the shopping list', 'how many glasses of water should I drink?', 'I want a glass of water',
      'turn on the water heater', '買兩樽水', '我應該飲幾多杯水？', 'mua hai chai nước', 'I had a great day']) assert.equal(readDrank(not), null, not);
    // In Chat: the asker's own water today, added to. Without a goal, it says to pick one.
    assert.match(runDrank('I drank a glass of water', `user:${users.dad.sub}`)!.response, /^Water is counted with a goal/);
    await call('dad', 'PATCH', `/api/body/people/${dadPerson}/wellbeing`, { goal: 'recomp', limits: { protein: false, fluids: false } });
    const before = (await j(await call('dad', 'GET', `/api/body/people/${dadPerson}/wellbeing`))).today.water;
    assert.ok(before, 'the goal counts water');
    const r = runDrank('I drank a glass of water', `user:${users.dad.sub}`)!;
    assert.equal(before.n, 0);
    assert.equal(r.response, 'Noted. That’s 1 glass of water today.');
    // On a speaker: whoever picked it for their daily question; anyone else's speaker doesn't know whose.
    db.prepare("UPDATE wellbeing_profiles SET ask_speaker = 'voice:Kitchen Voice' WHERE person_id = ?").run(dadPerson);
    assert.equal(runDrank('飲咗兩杯水', 'voice', 'yue', 'Kitchen Voice')!.response, '記低咗。今日飲咗3杯水。');
    assert.match(runDrank('飲咗兩杯水', 'voice', 'yue', 'Bedroom Voice')!.response, /^我唔知呢個喇叭/);
    db.prepare('UPDATE wellbeing_profiles SET ask_speaker = NULL WHERE person_id = ?').run(dadPerson);
    assert.equal((await j(await call('dad', 'GET', `/api/body/people/${dadPerson}/wellbeing`))).today.water.n, 3);
    // No body profile of their own.
    assert.match(runDrank('I drank a glass of water', `user:${users.mum.sub}`)!.response, /body profile/);
  });

  it('offers what a person usually has at a meal, once they’ve had it three times', async () => {
    let w = await j(await call('dad', 'PATCH', `/api/body/people/${dadPerson}/wellbeing`, { goal: 'recomp', limits: { protein: false, fluids: false } }));
    const today: string = w.today.day;
    const back = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
    const put = (day: string, id: string, answer: object) => call('dad', 'PUT', `/api/body/people/${dadPerson}/wellbeing/days/${day}/${id}`, { answer });
    const usual = async () => (await j(await call('dad', 'GET', `/api/body/people/${dadPerson}/wellbeing/days/${today}`)))
      .items.find((i: { id: string }) => i.id === 'protein_breakfast').usual;
    await put(back(1), 'protein_breakfast', { foods: ['egg', 'oats'] });
    await put(back(2), 'protein_breakfast', { foods: ['oats', 'egg'] });
    assert.deepEqual(await usual(), []);
    await put(today, 'protein_breakfast', { foods: ['egg', 'oats'] });
    assert.deepEqual(await usual(), [{ foods: ['egg', 'oats'], text: 'Eggs, Oats or oatmeal', grams: 15 }]);
    // A different size is a different meal; lunch has its own.
    await put(today, 'protein_breakfast', { foods: ['egg', 'oats'], sizes: { egg: 'small' } });
    assert.deepEqual(await usual(), []);
    assert.deepEqual((await j(await call('dad', 'GET', `/api/body/people/${dadPerson}/wellbeing/days/${today}`))).items.find((i: { id: string }) => i.id === 'protein_lunch').usual, []);
  });

  it('saves a meal said in Chat or to a speaker, after asking: "For lunch I had rice with fish", 早餐食咗兩隻蛋同一碗粥', async () => {
    const { readSaidMeal, runSaidMeal } = await import('./said-meal');
    const { confirm } = await import('../nlp/confirm');
    const read = (t: string) => { const m = readSaidMeal(t); return m && [m.lang, m.meal, m.yesterday, m.foods.join('+'), m.veg]; };
    assert.deepEqual(read('For lunch I had rice with fish and choy sum'), ['en', 'protein_lunch', false, 'fish+rice', 1]);
    assert.deepEqual(read('I ate two eggs and oatmeal for breakfast'), ['en', 'protein_breakfast', false, 'egg+oats', 0]);
    assert.deepEqual(read('Yesterday for dinner we had pork and broccoli'), ['en', 'protein_dinner', true, 'meat', 1]);
    assert.deepEqual(read('早餐食咗兩隻蛋同一碗粥'), ['yue', 'protein_breakfast', false, 'egg+rice', 0]);
    assert.deepEqual(read('我今天午饭吃了鸡肉和米饭，还有西兰花'), ['zh', 'protein_lunch', false, 'chicken+rice', 1]);
    assert.deepEqual(read('Tối nay tôi ăn phở bò'), ['vi', 'protein_dinner', false, 'meat+rice', 0]);
    for (const not of ['你食咗飯未？', '你食咗飯未', 'What should I eat for dinner?', 'add eggs to the shopping list', 'I had a great day',
      'I want fish for dinner', 'turn on the rice cooker', '今晚食咩好', 'tối nay ăn gì', 'Play Fish in the kitchen']) assert.equal(read(not), null, not);
    // Asked first, saved on a yes, added to what's logged.
    await call('dad', 'PATCH', `/api/body/people/${dadPerson}/wellbeing`, { goal: 'recomp', limits: { protein: false, fluids: false } });
    const today: string = (await j(await call('dad', 'GET', `/api/body/people/${dadPerson}/wellbeing`))).today.day;
    await call('dad', 'PUT', `/api/body/people/${dadPerson}/wellbeing/days/${today}/protein_lunch`, { answer: { foods: ['egg'] } });
    const asked = runSaidMeal('For lunch I had rice with fish and choy sum', `user:${users.dad.sub}`)!;
    assert.equal(asked.response, 'Should I save lunch: Fish, shrimp or seafood, Rice or noodles, about 25 g of protein, and 1 of fruit and veg?');
    const day = async () => (await j(await call('dad', 'GET', `/api/body/people/${dadPerson}/wellbeing/days/${today}`))).items;
    assert.deepEqual((await day()).find((i: { id: string }) => i.id === 'protein_lunch').answer, { foods: ['egg'] }, 'nothing saved before the yes');
    assert.equal((await confirm(asked.proposal!)).response, 'Saved your lunch.');
    const items = await day();
    assert.deepEqual(items.find((i: { id: string }) => i.id === 'protein_lunch').answer, { foods: ['egg', 'fish', 'rice'] });
    const veg = items.find((i: { topic: string }) => i.topic === 'veg');
    if (veg) assert.deepEqual(veg.answer, { n: 1 });
    // On a speaker: whoever picked it; in Cantonese.
    db.prepare("UPDATE wellbeing_profiles SET ask_speaker = 'voice:Kitchen Voice' WHERE person_id = ?").run(dadPerson);
    assert.equal(runSaidMeal('早餐食咗兩隻蛋同一碗粥', 'voice', 'yue', 'Kitchen Voice')!.response, '要唔要記低早餐：雞蛋、飯或者粉麵，大約15克蛋白質？');
    assert.match(runSaidMeal('早餐食咗兩隻蛋', 'voice', 'yue', 'Bedroom Voice')!.response, /^我唔知呢個喇叭/);
    db.prepare('UPDATE wellbeing_profiles SET ask_speaker = NULL WHERE person_id = ?').run(dadPerson);
  });

  it('puts every point of energy and stress in words', async () => {
    const { choicesFor, questionById } = await import('./daily');
    assert.deepEqual(choicesFor(questionById('energy')!, 1, '2026-12-17', 'en').map((c) => c.label), ['1 · Very low', '2 · Low', '3 · OK', '4 · Good', '5 · Great']);
    assert.deepEqual(choicesFor(questionById('stress')!, 1, '2026-12-17', 'en').map((c) => c.label), ['1 · None', '2 · A little', '3 · Some', '4 · A lot', '5 · Too much']);
  });

  it('gives the week’s protein meals their grams, the close ones, and the average', async () => {
    const { ringFor } = await import('./daily');
    const targets = [{ key: 'protein', lo: 90, hi: 105, unit: 'g', per: 'day', main: true, perMeal: [30, 35] }] as any;
    const ctx = { personId: 1, age: 60, goal: 'recomp' as const, targets, today: '2026-12-17' };
    let id = 0;
    const row = (day: string, question_id: string, answer: unknown) =>
      ({ id: ++id, person_id: 1, asked_day: day, day, topic: 'protein' as const, question_id, answer: JSON.stringify(answer), via: 'app', at: `${day}T0${id}:00:00Z` });
    const ring = ringFor(ctx, [
      row('2026-12-15', 'protein_lunch', { foods: ['egg'] }),
      row('2026-12-16', 'protein_breakfast', { foods: ['oats'] }),
      row('2026-12-16', 'protein_lunch', { none: true }),
      row('2026-12-16', 'protein_dinner', { foods: ['fish'] }),
      row('2026-12-17', 'protein_breakfast', { foods: ['oats', 'nuts'] }),
      row('2026-12-17', 'protein_lunch', { foods: ['fish', 'rice'] }),
      row('2026-12-17', 'protein_dinner', { foods: ['nuts', 'fish', 'rice'] }),
    ]);
    const p = ring.rows.find((r) => r.topic === 'protein')!;
    assert.equal(p.aim, 30);
    assert.deepEqual(p.meals!.map((m) => m.grams), [10, 5, 0, 20, 10, 25, 30]);
    assert.deepEqual(p.marks, [false, false, false, false, false, false, true]);
    assert.deepEqual(p.near, [false, false, false, true, false, true, false]);
    assert.equal(p.averageGrams, 15);
    assert.equal(p.meals![0].questionId, 'protein_lunch');
  });

  it('counts a little as half a serving and a lot as one and a half', async () => {
    const { proteinGrams } = await import('./nutrition');
    assert.equal(proteinGrams(['meat']), 20);
    assert.equal(proteinGrams(['meat'], { meat: 'small' }), 10);
    assert.equal(proteinGrams(['fish', 'egg'], { fish: 'large' }), 40);
  });

  it('says how sleep hours compare with what’s suggested for the age, when given', async () => {
    // Imported here, after before() has pointed DB_PATH at the test database.
    const { replyFor, questionById } = await import('./daily');
    const q = questionById('sleep')!;
    const ctx = (age: number) => ({ personId: 1, age, goal: 'recomp' as const, targets: targetsFor(input({ age })), today: '2026-12-17' });
    assert.equal(replyFor(q, { sleep: 'ok' }, ctx(40), null), 'Thanks, noted.');
    assert.equal(replyFor(q, { sleep: 'ok', hours: 7.5 }, ctx(40), null), 'About what’s suggested for your age (7–9 hours).');
    assert.equal(replyFor(q, { sleep: 'badly', hours: 5 }, ctx(70), null), '7–8 hours is what’s suggested for your age.');
    assert.equal(replyFor(q, { sleep: 'badly', hours: 5 }, ctx(70), null, 'en', true), 'Thanks, noted.', 'nothing about it aloud');
  });

  it('keeps answers the person’s own: not for an admin through a shared goal, and gone when the profile changes hands', async () => {
    let w = await j(await call('dad', 'PATCH', `/api/body/people/${dadPerson}/wellbeing`, { goal: 'energy', sharedWithAdmins: true }));
    w = await j(await call('dad', 'POST', `/api/body/people/${dadPerson}/wellbeing/answers`, { questionId: w.today.question.id, answer: { skipped: true } }));
    const seen = await j(await call('mum', 'GET', `/api/body/people/${dadPerson}/wellbeing`));
    assert.deepEqual([seen.today, seen.week, seen.askPush], [undefined, undefined, undefined]);
    assert.equal((await call('mum', 'POST', `/api/body/people/${dadPerson}/wellbeing/answers`, { questionId: 'energy', answer: { n: 3 } })).status, 403);
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM wellbeing_answers').get() as { n: number }).n, 1);
    await call('mum', 'PATCH', `/api/body/people/${dadPerson}`, { userId: null });
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM wellbeing_answers').get() as { n: number }).n, 0);
  });

  it('asks by push after a fresh morning weigh-in, once a day, only with an account, a goal and the push on', async () => {
    const { askAfterWeighIn } = await import('./wellbeing');
    const weigh = (personId: number, at: string) => Number(db.prepare('INSERT INTO weigh_ins (at, person_id, weight_kg) VALUES (?, ?, ?)').run(at, personId, 70).lastInsertRowid);
    // 8 am in New York today.
    const now = Date.parse(daysAgo(0));
    const at = new Date(now - 60_000).toISOString();
    assert.equal(askAfterWeighIn(weigh(dadPerson, at), now), null, 'no goal yet');
    await call('dad', 'PATCH', `/api/body/people/${dadPerson}/wellbeing`, { goal: 'energy' });
    assert.equal(askAfterWeighIn(weigh(dadPerson, new Date(now - 3_600_000).toISOString()), now), null, 'a weigh-in sent late');
    assert.equal(askAfterWeighIn(weigh(dadPerson, at), now), 'push');
    assert.equal(askAfterWeighIn(weigh(dadPerson, at), now), null, 'once a day');
    db.prepare('UPDATE wellbeing_profiles SET pushed_day = NULL').run();
    await call('dad', 'PATCH', `/api/body/people/${dadPerson}/wellbeing`, { askPush: false });
    assert.equal(askAfterWeighIn(weigh(dadPerson, at), now), null, 'turned off');
    await call('mum', 'PATCH', `/api/body/people/${kidPerson}/wellbeing`, { goal: 'active' });
    assert.equal(askAfterWeighIn(weigh(kidPerson, at), now), null, 'no account, no phone');
    assert.equal((await call('mum', 'PATCH', `/api/body/people/${kidPerson}/wellbeing`, { askPush: true })).status, 400);
  });
  it('asks on the person’s speaker, name first, and takes a spoken answer or "not me", even without an account', async () => {
    const { askAfterWeighIn } = await import('./wellbeing');
    const { openWellbeingAsks, answerSpoken, askAgain } = await import('./speaker-ask');
    const { speakerContext } = await import('./wellbeing');
    const { pendingAnnouncements } = await import('../family/reminders');
    const { setVoiceSettings } = await import('../system/voice-bridge');
    const weigh = (personId: number, at: string) => Number(db.prepare('INSERT INTO weigh_ins (at, person_id, weight_kg) VALUES (?, ?, ?)').run(at, personId, 40).lastInsertRowid);
    const now = Date.parse(daysAgo(0));
    const at = new Date(now - 60_000).toISOString();
    const said = () => pendingAnnouncements(now).filter((a) => a.askKind === 'wellbeing');

    await call('mum', 'PATCH', `/api/body/people/${kidPerson}/wellbeing`, { goal: 'active' });
    // Voice control off: the language can't be chosen.
    assert.equal((await call('mum', 'PATCH', `/api/body/people/${kidPerson}/wellbeing`, { askSpeaker: { speaker: 'Bathroom', lang: 'yue' } })).status, 400);
    setVoiceSettings({ enabled: true, languages: ['en', 'yue'] });
    const w = await j(await call('mum', 'PATCH', `/api/body/people/${kidPerson}/wellbeing`, { askSpeaker: { speaker: 'Bathroom', lang: 'yue' } }));
    assert.deepEqual(w.askSpeaker, { speaker: 'voice:Bathroom', lang: 'yue' }, 'a name from before keys had kinds is a voice speaker');
    assert.deepEqual(w.voiceLanguages, ['en', 'yue']);

    assert.equal(askAfterWeighIn(weigh(kidPerson, at), now), 'speaker');
    const a = said().at(-1)!;
    assert.match(a.text, /^Kid，/, 'their name first');
    assert.deepEqual([a.lang, a.speakers], ['yue', ['Bathroom']]);
    assert.ok(!/\d+\s*(?:kg|lb|g)\b|公斤|磅/.test(a.text), 'nothing private aloud');
    assert.equal(askAfterWeighIn(weigh(kidPerson, at), now), null, 'once a day');
    const [open] = openWellbeingAsks(now);
    assert.equal(open.kind, 'wellbeing');

    // Heard on another speaker, or not an answer: left for the bridge to take as a command. Then the answer, in Cantonese.
    assert.equal(answerSpoken(open.id, '三杯', speakerContext, null, 'Kitchen', now), null, 'another room can’t answer');
    assert.equal(answerSpoken(open.id, '三杯', speakerContext, null, null, now), null);
    assert.equal(answerSpoken(open.id, '開廚房燈', speakerContext, null, 'Bathroom', now), null);
    const ask = db.prepare('SELECT question_id FROM wellbeing_asks WHERE id = ?').get(open.id) as { question_id: string };
    const words: Record<string, string> = { water: '六杯', veg: '五份', movement: '半個鐘', strength: '有', sleep: '瞓得好好', energy: '四', fibre: '燕麥', sugary: '冇' };
    const reply = answerSpoken(open.id, words[ask.question_id], speakerContext, null, 'Bathroom', now);
    assert.equal(reply, '多謝，記低咗。', `${ask.question_id}: only thanks aloud`);
    const row = db.prepare('SELECT via FROM wellbeing_answers WHERE person_id = ? AND question_id = ?').get(kidPerson, ask.question_id) as { via: string };
    assert.equal(row.via, 'speaker');
    assert.equal(answerSpoken(open.id, words[ask.question_id], speakerContext, null, 'Bathroom', now), 'gone');

    // "Not me" drops it; no answer asks once more after 5 minutes, then stops.
    db.prepare('DELETE FROM wellbeing_answers').run();
    db.prepare('DELETE FROM wellbeing_asks').run();
    askAfterWeighIn(weigh(kidPerson, at), now);
    const [again] = openWellbeingAsks(now);
    assert.equal(answerSpoken(again.id, '唔係我', speakerContext, null, 'Bathroom', now), '唔好意思，搞錯咗。');
    assert.deepEqual(openWellbeingAsks(now), []);
    db.prepare('DELETE FROM wellbeing_asks').run();
    askAfterWeighIn(weigh(kidPerson, at), now);
    const before = said().length;
    askAgain(() => 'Kid', now + 6 * 60_000);
    assert.equal(said().length, before + 1, 'asked again once');
    askAgain(() => 'Kid', now + 12 * 60_000);
    assert.equal(said().length, before + 1, 'then not again');
    assert.deepEqual(openWellbeingAsks(now + 12 * 60_000), []);
    setVoiceSettings({ enabled: false, languages: ['en'] });
  });
  it('takes a Google or Sonos speaker, which only says it: the phone still asks, for the answer to be tapped', async () => {
    const { askAfterWeighIn } = await import('./wellbeing');
    const { setVoiceSettings } = await import('../system/voice-bridge');
    setVoiceSettings({ enabled: true, languages: ['en', 'vi'] });
    await call('dad', 'PATCH', `/api/body/people/${dadPerson}/wellbeing`, { goal: 'energy' });
    assert.equal((await call('dad', 'PATCH', `/api/body/people/${dadPerson}/wellbeing`, { askSpeaker: { speaker: 'nest:1', lang: 'vi' } })).status, 400);
    const w = await j(await call('dad', 'PATCH', `/api/body/people/${dadPerson}/wellbeing`, { askSpeaker: { speaker: 'cast:abc123', lang: 'vi' } }));
    assert.deepEqual(w.askSpeaker, { speaker: 'cast:abc123', lang: 'vi' });
    assert.ok(Array.isArray(w.speakerChoices));
    // That Google speaker isn't around now: nothing said, so the phone asks.
    const now = Date.parse(daysAgo(0));
    const id = Number(db.prepare('INSERT INTO weigh_ins (at, person_id, weight_kg) VALUES (?, ?, ?)').run(new Date(now - 60_000).toISOString(), dadPerson, 70).lastInsertRowid);
    assert.equal(askAfterWeighIn(id, now), 'push');
    setVoiceSettings({ enabled: false, languages: ['en'] });
  });
});
