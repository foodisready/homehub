#!/usr/bin/env node
/**
 * Replays the commands people really said, to see how a build reads each one, so a change can be
 * checked against weeks of real speech before a release ("唱真的愛你beyond喺廚房" and friends).
 *
 *   1. export   (run inside the backend container on the HomeHub box; read-only):
 *        node replay-commands.js export /data/db.sqlite > commands.json
 *      The commands said to voice speakers and typed in Chat, with the names they're read against:
 *      devices, rooms, scenes and people. No passwords, keys or device settings; email addresses
 *      become @example.com.
 *   2. read     (on a development machine, for each build to compare):
 *        node scripts/replay-commands.js read commands.json dist > new.jsonl
 *        node scripts/replay-commands.js read commands.json ../old/dist > old.jsonl
 *      Reads each command with that build's rules, in a temp database. Only the readers run, in the
 *      voice speaker's order: nothing is switched, played or said.
 *   3. compare:
 *        node scripts/replay-commands.js compare old.jsonl new.jsonl
 *      Every command read differently: newly understood, no longer understood, or read another way.
 *
 *   Replies, not only readings (for changes to what HomeHub says, such as docs/MESSAGE_CATALOG_PLAN.md):
 *        node scripts/replay-commands.js answers commands.json dist > new-answers.jsonl
 *        node scripts/replay-commands.js answers commands.json ../old/dist > old-answers.jsonl
 *        node scripts/replay-commands.js compare-answers old-answers.jsonl new-answers.jsonl
 *      Each command is answered end to end, as Chat (processMessage) and as the voice speaker
 *      (POST /internal/voice/command), with every device driver a stand-in that switches nothing, no
 *      AI model, no network, and the same dice: the replies, buttons and switches are compared word
 *      for word. Clock times in replies are written as <time>, so two runs a minute apart match.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const [, , mode, ...args] = process.argv;

if (mode === 'export') {
  const Database = require(fs.existsSync('/app/node_modules/better-sqlite3') ? '/app/node_modules/better-sqlite3' : 'better-sqlite3');
  const db = new Database(args[0] || '/data/db.sqlite', { readonly: true, fileMustExist: true });
  const days = Number(args[1]) || 60;
  const since = `-${days} days`;
  const texts = (sql) => db.prepare(sql).all(since);
  const kindOnly = (config) => {
    try { const k = JSON.parse(config || '{}').kind; return typeof k === 'string' ? JSON.stringify({ kind: k }) : null; } catch { return null; }
  };
  const noEmail = (name) => (typeof name === 'string' ? name.replace(/@.*$/, '@example.com') : name);
  const out = {
    exportedAt: new Date().toISOString(),
    voice: texts("SELECT text, understood FROM voice_commands WHERE created_at > datetime('now', ?) ORDER BY id"),
    chat: texts("SELECT text, handled_by FROM chat_commands WHERE created_at > datetime('now', ?) ORDER BY id"),
    devices: db.prepare('SELECT id, alias, room, nicknames, driver_type, is_protected, driver_config FROM devices').all()
      .map((d) => ({ ...d, driver_config: kindOnly(d.driver_config) })),
    scenes: db.prepare('SELECT id, name, nicknames FROM scenes').all(),
    users: db.prepare('SELECT id, name, nicknames FROM users').all().map((u) => ({ ...u, name: noEmail(u.name) })),
  };
  // Exit only once it's all written: through a pipe (ssh), exiting straight away cut it off at 64 KB (2026-12-05).
  process.stdout.write(JSON.stringify(out), () => process.exit(0));
}

if (mode === 'read') {
  const [file, distArg] = args;
  const dist = path.resolve(distArg || 'dist');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'replay-')), 'db.sqlite');
  process.env.LOG_LEVEL = 'silent';
  const db = require(path.join(dist, 'db')).getDb();
  const insert = (table, rows) => {
    for (const r of rows) {
      const cols = Object.keys(r);
      db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map((c) => r[c]));
    }
  };
  // Addresses don't matter to the readers; each device needs its own.
  insert('devices', data.devices.map((d) => ({ ...d, ip: `127.1.${d.id >> 8}.${d.id & 255}` })));
  insert('scenes', data.scenes);
  insert('users', data.users.map((u) => ({ ...u, password_hash: 'x' })));

  const need = (rel) => { try { return require(path.join(dist, rel)); } catch { return {}; } };
  const music = need('nlp/music'), page = need('family/page'), home = need('nlp/home-again');
  const temp = need('nlp/thermostat-command'), indoor = need('nlp/indoor'), vacuum = need('nlp/vacuum-rooms');
  const commands = need('nlp/commands'), confirm = need('nlp/confirm'), find = need('nlp/find-device');
  const battery = need('nlp/battery-question'), vacuumAsked = need('nlp/vacuum-question'), openings = need('nlp/openings-question');
  const places = indoor.thermostatPlaces ? indoor.thermostatPlaces() : [];
  // What was heard, prepared as that build's voice route prepares it before reading.
  const spoken = need('nlp/spoken'), clean = need('nlp/voice-clean');
  const prepare = (from, text) => (from !== 'voice' ? text : clean.commandIn ? clean.commandIn(text) : spoken.saidOnce ? spoken.saidOnce(text) : text);

  const devicesFor = (name) => {
    try {
      const group = find.findDeviceGroup ? find.findDeviceGroup(name) : [];
      if (group.length) return group.map((d) => d.alias).sort();
      const one = find.findDeviceByName ? find.findDeviceByName(name) : null;
      return one && 'device' in one ? [one.device.alias] : one && 'candidates' in one ? ['?', ...one.candidates.map((d) => d.alias).sort()] : [];
    } catch { return []; }
  };
  /** What the voice speaker would take it as, in its order: the first reader that claims it. */
  const readOne = (text) => {
    const tries = [
      ['battery', () => battery.readBatteryQuestion?.(text)],
      ['vacuum-question', () => vacuumAsked.readVacuumQuestion?.(text)],
      ['openings', () => openings.readOpeningsQuestion?.(text)],
      ['page', () => page.readPage?.(text)],
      ['home', () => home.readImHome?.(text)],
      ['music', () => music.readMusic?.(text)],
      ['thermostat', () => temp.readTemperatureCommand?.(text, places)],
      ['vacuum', () => vacuum.readVacuumCommand?.(text)],
      ['scene', () => { const s = commands.sceneFromText?.(text); return s ? s.name : null; }],
      ['power', () => { const c = confirm.readCommand?.(text); return c ? { ...c, devices: devicesFor(c.name) } : null; }],
    ];
    for (const [kind, fn] of tries) {
      let got = null;
      try { got = fn(); } catch (err) { got = { error: String(err && err.message || err) }; }
      if (got) return { kind, got };
    }
    return { kind: 'none' };
  };
  const seen = new Set();
  const said = [...data.voice.map((r) => ({ from: 'voice', text: r.text })), ...data.chat.map((r) => ({ from: 'chat', text: r.text }))];
  for (const s of said) {
    const key = `${s.from}\u0000${s.text.trim()}`;
    if (!s.text.trim() || seen.has(key)) continue;
    seen.add(key);
    const read = prepare(s.from, s.text.trim());
    process.stdout.write(JSON.stringify({ from: s.from, text: s.text.trim(), ...(read !== s.text.trim() ? { read } : {}), ...readOne(read) }) + '\n');
  }
  process.exit(0);
}

if (mode === 'answers') {
  const [file, distArg] = args;
  const dist = path.resolve(distArg || 'dist');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-answers-'));
  Object.assign(process.env, {
    DB_PATH: path.join(tmp, 'db.sqlite'), LOG_LEVEL: 'silent', INTERNAL_API_KEY: 'replay-key',
    JWT_ACCESS_SECRET: 'replay-access-secret-replay-access-secret', JWT_REFRESH_SECRET: 'replay-refresh-secret-replay-refresh-secret',
    // Nothing leaves this computer: no AI model, no voice bridge, no Claude key in the temp database.
    OLLAMA_URL: 'http://127.0.0.1:1', VOICE_RECORDING_URL: 'http://127.0.0.1:1', ANTHROPIC_API_KEY: '',
  });
  // The same dice in both builds: reply styles are picked at random.
  Math.random = () => 0;
  // The same clock: "what time is it?" and "until 10:45" answer alike in both runs. Timers still run.
  const FROZEN = Date.parse('2026-12-05T15:30:00Z');
  const RealDate = Date;
  global.Date = class extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(FROZEN); }
    static now() { return FROZEN; }
  };
  const db = require(path.join(dist, 'db')).getDb();
  const insert = (table, rows) => {
    for (const r of rows) {
      const cols = Object.keys(r);
      db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map((c) => r[c]));
    }
  };
  insert('devices', data.devices.map((d) => ({ ...d, ip: `127.1.${d.id >> 8}.${d.id & 255}` })));
  insert('scenes', data.scenes);
  insert('users', data.users.map((u) => ({ ...u, password_hash: 'x' })));
  // Every driver a stand-in: it switches nothing and answers "off".
  const registry = require(path.join(dist, 'drivers/registry'));
  for (const d of registry.getAllDrivers()) {
    const any = d;
    any.setPower = async () => undefined;
    any.getPower = async () => false;
  }
  const need = (rel) => { try { return require(path.join(dist, rel)); } catch { return {}; } };
  const nlp = require(path.join(dist, 'nlp/nlp.service'));
  const offers = need('nlp/offers'), confirm = need('nlp/confirm');
  const express = require(require.resolve('express', { paths: [dist, process.cwd()] }));
  const { internalRouter } = require(path.join(dist, 'routes/internal'));
  const app = express();
  app.use(express.json());
  app.use('/internal', internalRouter);
  const times = (s) => (typeof s === 'string' ? s.replace(/\b\d{1,2}:\d\d(?:\s?[AP]M)?\b/g, '<time>') : s);
  const brief = (actions) => (actions ?? []).map((a) => {
    const r = a.result ?? {};
    return [a.tool, r.alias ?? a.args?.alias ?? '', r.state ?? a.args?.state ?? '', r.error ? 'error' : r.success ? 'ok' : ''].filter(Boolean).join(' ');
  });
  const server = app.listen(0, async () => {
    const base = `http://127.0.0.1:${server.address().port}`;
    const seen = new Set();
    const said = [...data.voice.map((r) => ({ from: 'voice', text: r.text })), ...data.chat.map((r) => ({ from: 'chat', text: r.text }))];
    for (const s of said) {
      const text = s.text.trim();
      const key = `${s.from}\u0000${text}`;
      if (!text || seen.has(key)) continue;
      seen.add(key);
      // Each command on its own: no question left waiting from the one before.
      confirm.takePending?.('user:1');
      let out;
      try {
        if (s.from === 'chat') {
          const offered = [];
          const run = () => nlp.processMessage(text, [], 'user:1', 'admin');
          const r = offers.collectingOffers ? await offers.collectingOffers(offered, run) : await run();
          out = { response: times(r.response), actions: brief(r.actions), ...(offered.length ? { offers: offered } : {}), ...(r.help ? { help: r.help } : {}) };
        } else {
          const res = await fetch(`${base}/internal/voice/command`, {
            method: 'POST', headers: { 'X-Internal-Key': 'replay-key', 'Content-Type': 'application/json' },
            body: JSON.stringify({ text, questions: true }),
          });
          const r = await res.json();
          out = { handled: r.handled, response: times(r.say ?? r.response), lang: r.lang, actions: brief(r.actions), ...(r.confirmId ? { asks: true } : {}) };
        }
      } catch (err) {
        const why = String(err && err.message || err);
        // Not understood by the rules, so it would go to the AI model, which isn't here.
        out = /fetch failed|ECONNREFUSED|Ollama/.test(why) ? { toModel: true } : { error: why.slice(0, 200) };
      }
      process.stdout.write(JSON.stringify({ from: s.from, text, ...out }) + '\n');
    }
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
    process.exit(0);
  });
}

if (mode === 'compare-answers') {
  const load = (f) => new Map(fs.readFileSync(f, 'utf8').split('\n').filter((l) => l.startsWith('{"from"')).map((l) => JSON.parse(l)).map((r) => [`${r.from}\u0000${r.text}`, r]));
  const [a, b] = [load(args[0]), load(args[1])];
  const strip = ({ from: _f, text: _t, ...rest }) => rest;
  const changed = [];
  for (const [key, before] of a) {
    const after = b.get(key);
    if (!after) { changed.push(`  [${before.from}] ${before.text}\n      missing in the new run`); continue; }
    const x = JSON.stringify(strip(before)), y = JSON.stringify(strip(after));
    if (x !== y) changed.push(`  [${before.from}] ${before.text}\n      before: ${x}\n      after:  ${y}`);
  }
  console.log(`${a.size} answers compared.\n\nAnswered differently: ${changed.length}`);
  if (changed.length) console.log(changed.join('\n'));
  process.exit(0);
}

if (mode === 'compare') {
  const load = (f) => new Map(fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).map((r) => [`${r.from}\u0000${r.text}`, r]));
  const [a, b] = [load(args[0]), load(args[1])];
  const show = (r) => (r ? (r.kind === 'none' ? 'not understood' : `${r.kind} ${JSON.stringify(r.got)}`) : '(missing)');
  const groups = { gained: [], lost: [], changed: [] };
  for (const [key, before] of a) {
    const after = b.get(key);
    // The reading, not how the text was tidied for it.
    const reading = (r) => JSON.stringify({ kind: r.kind, got: r.got });
    if (!after || reading(before) === reading(after)) continue;
    const group = before.kind === 'none' ? 'gained' : after.kind === 'none' ? 'lost' : 'changed';
    const as = (r) => (r && r.read ? ` (read as “${r.read}”)` : '');
    groups[group].push(`  [${before.from}] ${before.text}\n      before: ${show(before)}${as(before)}\n      after:  ${show(after)}${as(after)}`);
  }
  console.log(`${a.size} commands compared.`);
  for (const [name, title] of [['lost', 'No longer understood'], ['changed', 'Read differently'], ['gained', 'Newly understood']]) {
    console.log(`\n${title}: ${groups[name].length}`);
    if (groups[name].length) console.log(groups[name].join('\n'));
  }
  process.exit(0);
}

// export and answers carry on in a callback, and exit there.
if (mode !== 'answers' && mode !== 'export') {
  console.error('Usage: replay-commands.js export <db> [days] | read <commands.json> <dist> | compare <old.jsonl> <new.jsonl> | answers <commands.json> <dist> | compare-answers <old.jsonl> <new.jsonl>');
  process.exit(2);
}
