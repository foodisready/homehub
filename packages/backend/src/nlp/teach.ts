import { getDb } from '../db';
import { cleanUp, parsePowerCommand } from './commands';
import { findDeviceByName, findDeviceGroup, findScene, normalize } from './find-device';

/**
 * Teaching HomeHub what a missed command meant. The phrase becomes a
 * nickname on the chosen devices, or an extra name for a scene, so the same
 * rules understand it next time, in Chat and by voice. Nothing is guessed:
 * the result is checked, and refused if HomeHub would still read it some
 * other way.
 */

/** Where a miss came from: voice or Chat not understanding, or 👎 on a Chat answer. */
export type MissSource = 'voice' | 'chat' | 'feedback';

export interface Miss {
  source:    MissSource;
  id:        number;
  text:      string;
  createdAt: string;
  /** The part to teach, such as "brenden's light" from "Turn on Brenden's light". */
  phrase:    string;
  /** Whether it reads like a device command or a scene's name. */
  kind:      'device' | 'scene';
  /** On a 👎: what HomeHub answered, what they say they meant, and who. */
  answer?:   string;
  meant?:    string | null;
  userName?: string | null;
}

export class TeachError extends Error {}

const MAX_PHRASE = 60;

const CHINESE = /[\u3400-\u9fff]/;
// Cantonese and Mandarin: "please" first, a verb, the name, then a particle; or, in Mandarin, 把, the
// name, then the verb (把客厅灯打开). The voice bridge writes Cantonese in traditional characters.
const CHINESE_POLITE = /^(?:幫我|帮我|唔該|唔该|請|请|麻煩你|麻烦你|麻煩|麻烦|給我|给我)+/;
const CHINESE_VERB = /^(?:打開|打开|開啟|开启|開|开|着|著|關閉|关闭|關掉|关掉|關上|关上|關|关|熄滅|熄灭|熄|閂|闩|鎖|锁)(?:一下)?/;
const CHINESE_LAST_VERB = /(?:打開|打开|開啟|开启|開|开|關閉|关闭|關掉|关掉|關上|关上|關|关)(?:一下)?$/;
const CHINESE_PARTICLES = /(?:啦|呀|吖|囉|啰|咧|喇|嘅|吓|吧|了|啊|呢|嘛)+$/;

/** "唔該開主人房燈啦。" or "把客厅灯打开吧" → a device's name; "晚安" → a scene. */
function suggestChinese(text: string): { phrase: string; kind: 'device' | 'scene' } {
  const words = text.replace(/[\s.,!?。，！？、：:；;「」"']/g, '').replace(CHINESE_POLITE, '');
  const name = words.replace(CHINESE_VERB, '').replace(CHINESE_PARTICLES, '');
  if (CHINESE_VERB.test(words) && name) return { phrase: name, kind: 'device' };
  const led = words.replace(/^(?:把|將|将)/, '').replace(CHINESE_PARTICLES, '');
  const last = led.replace(CHINESE_LAST_VERB, '');
  if (last && last !== led) return { phrase: last, kind: 'device' };
  return { phrase: words.replace(CHINESE_PARTICLES, ''), kind: 'scene' };
}

export function suggestPhrase(text: string): { phrase: string; kind: 'device' | 'scene' } {
  if (CHINESE.test(text)) return suggestChinese(text);
  const command = parsePowerCommand(text);
  if (command) return { phrase: command.name.replace(/^(?:the|my)\s+/, ''), kind: 'device' };
  const scene = cleanUp(text).replace(/^(?:(?:run|start|activate|trigger|set)\s+)?(?:the\s+)?(?:scene\s+)?/, '').replace(/\s+scene$/, '');
  return { phrase: scene, kind: 'scene' };
}

const toIso = (sqlite: string) => sqlite.replace(' ', 'T') + 'Z';

/**
 * Commands neither the rules nor anyone has dealt with yet, newest first, one per wording. A 👎 on
 * a Chat answer comes first among the same wording, since it says what HomeHub answered and what
 * was meant.
 */
export function listMisses(limit = 30): Miss[] {
  const db = getDb();
  const voice = db.prepare(
    'SELECT id, text, created_at FROM voice_commands WHERE understood = 0 AND resolved = 0 ORDER BY id DESC LIMIT 200',
  ).all() as { id: number; text: string; created_at: string }[];
  const chat = db.prepare(
    "SELECT id, text, created_at FROM chat_commands WHERE handled_by = 'model' AND resolved = 0 ORDER BY id DESC LIMIT 200",
  ).all() as { id: number; text: string; created_at: string }[];

  const wrong = db.prepare(`
    SELECT f.id, f.said, f.answer, f.meant, f.created_at, u.name AS user_name
    FROM chat_feedback f LEFT JOIN users u ON u.id = f.user_id WHERE f.resolved = 0 ORDER BY f.id DESC LIMIT 200
  `).all() as { id: number; said: string; answer: string; meant: string | null; created_at: string; user_name: string | null }[];

  type Row = { source: MissSource; id: number; text: string; at: string; extra?: Pick<Miss, 'answer' | 'meant' | 'userName'> };
  const all: Row[] = [
    // 👎 times are already ISO; the command logs' are SQLite's.
    ...wrong.map((r) => ({ source: 'feedback' as const, id: r.id, text: r.said, at: r.created_at, extra: { answer: r.answer, meant: r.meant, userName: r.user_name } })),
    ...voice.map((r) => ({ source: 'voice' as const, id: r.id, text: r.text, at: toIso(r.created_at) })),
    ...chat.map((r) => ({ source: 'chat' as const, id: r.id, text: r.text, at: toIso(r.created_at) })),
  ].filter((r) => r.text.trim());

  // One per wording: a 👎 wins over a plain miss of the same words, then the newest.
  const best = new Map<string, Row>();
  for (const r of all) {
    const key = cleanUp(r.text);
    if (!key) continue;
    const had = best.get(key);
    const isWrong = (x: Row) => x.source === 'feedback';
    const better = !had || (isWrong(r) && !isWrong(had)) || (isWrong(r) === isWrong(had) && r.at > had.at);
    if (better) best.set(key, r);
  }
  return [...best.values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit)
    .map((r) => ({ source: r.source, id: r.id, text: r.text, createdAt: r.at, ...suggestPhrase(r.text), ...(r.extra ?? {}) }));
}

function missText(source: MissSource, id: number): string {
  const sql = source === 'voice' ? 'SELECT text FROM voice_commands WHERE id = ?'
    : source === 'chat' ? 'SELECT text FROM chat_commands WHERE id = ?'
    : 'SELECT said AS text FROM chat_feedback WHERE id = ?';
  const row = getDb().prepare(sql).get(id) as { text: string } | undefined;
  if (!row) throw new TeachError('That command is no longer in the list.');
  return row.text;
}

/** Hide a miss, and the same wording elsewhere in the list. */
export function resolve(text: string): void {
  const db = getDb();
  const key = cleanUp(text);
  for (const [table, column] of [['voice_commands', 'text'], ['chat_commands', 'text'], ['chat_feedback', 'said']]) {
    const rows = db.prepare(`SELECT id, ${column} AS text FROM ${table} WHERE resolved = 0`).all() as { id: number; text: string }[];
    const mark = db.prepare(`UPDATE ${table} SET resolved = 1 WHERE id = ?`);
    for (const r of rows) if (cleanUp(r.text) === key) mark.run(r.id);
  }
}

export function dismissMiss(source: MissSource, id: number): void {
  resolve(missText(source, id));
}

const readNames = (value: unknown): string[] => {
  try {
    const list = JSON.parse(String(value ?? '[]'));
    return Array.isArray(list) ? list.map(String) : [];
  } catch {
    return [];
  }
};

/** What "turn on <phrase>" would switch now: the same order runPowerCommand uses. */
function devicesFor(phrase: string): number[] {
  const group = findDeviceGroup(phrase);
  if (group.length) return group.map((d) => d.id).sort((a, b) => a - b);
  const match = findDeviceByName(phrase);
  return 'device' in match ? [match.device.id] : [];
}

function checkPhrase(phrase: unknown): string {
  if (typeof phrase !== 'string') throw new TeachError('Enter the words to teach.');
  const trimmed = phrase.trim().replace(/\s+/g, ' ');
  if (!/[a-z0-9\u3400-\u9fff]/i.test(trimmed)) throw new TeachError('Enter the words to teach.');
  if (trimmed.length > MAX_PHRASE) throw new TeachError(`Use ${MAX_PHRASE} characters or fewer.`);
  return trimmed;
}

/**
 * Saves `phrase` as a nickname on these devices, and checks that "turn on <phrase>" now switches
 * exactly them. Throws TeachError, saving nothing, when it wouldn't.
 * Returns the devices' names, and whether the phrase is new to any of them.
 */
export function saveDeviceNickname(phrase: string, ids: unknown): { devices: string[]; added: boolean } {
  const db = getDb();
  // Its own transaction (a savepoint inside teach's), so a refused nickname is never left saved.
  return db.transaction(() => {
    if (!Array.isArray(ids) || !ids.length || ids.some((x) => !Number.isInteger(x))) {
      throw new TeachError('Choose at least one device.');
    }
    const chosen = [...new Set(ids as number[])].sort((a, b) => a - b);
    const devices = chosen.map((id) =>
      db.prepare('SELECT id, alias, nicknames FROM devices WHERE id = ?').get(id) as
        { id: number; alias: string; nicknames: string | null } | undefined);
    if (devices.some((d) => !d)) throw new TeachError('One of those devices no longer exists.');

    const other = db.prepare('SELECT alias FROM devices WHERE id NOT IN (' + chosen.map(() => '?').join(',') + ')')
      .all(...chosen) as { alias: string }[];
    const taken = other.find((d) => normalize(d.alias) === normalize(phrase));
    if (taken) throw new TeachError(`"${taken.alias}" is already called that. Choose different words.`);

    const save = db.prepare('UPDATE devices SET nicknames = ? WHERE id = ?');
    let added = false;
    for (const d of devices as { id: number; alias: string; nicknames: string | null }[]) {
      const names = readNames(d.nicknames);
      if (normalize(d.alias) === normalize(phrase) || names.some((n) => normalize(n) === normalize(phrase))) continue;
      save.run(JSON.stringify([...names, phrase]), d.id);
      added = true;
    }

    const now = devicesFor(phrase);
    if (now.join(',') !== chosen.join(',')) {
      throw new TeachError(
        now.length
          ? `HomeHub would still read "${phrase}" as other devices, such as a room or a shared nickname. Choose different words, or change that nickname in Settings → Devices.`
          : `HomeHub still couldn't tell which device "${phrase}" means. Choose different words.`,
      );
    }
    return { devices: (devices as { alias: string }[]).map((d) => d.alias), added };
  })();
}

export function teach(input: {
  source: MissSource; id: number; phrase: unknown; deviceIds?: unknown; sceneId?: unknown;
}): { phrase: string; devices?: string[]; scene?: string } {
  const text = missText(input.source, input.id);
  const phrase = checkPhrase(input.phrase);
  const db = getDb();
  let result: { phrase: string; devices?: string[]; scene?: string } = { phrase };

  const run = db.transaction(() => {
    if (input.sceneId !== undefined) {
      const scene = db.prepare('SELECT id, name, nicknames FROM scenes WHERE id = ?').get(input.sceneId) as
        { id: number; name: string; nicknames: string | null } | undefined;
      if (!scene) throw new TeachError('Choose a scene.');
      const names = readNames(scene.nicknames);
      if (!names.some((n) => normalize(n) === normalize(phrase)) && normalize(scene.name) !== normalize(phrase)) {
        db.prepare('UPDATE scenes SET nicknames = ? WHERE id = ?').run(JSON.stringify([...names, phrase]), scene.id);
      }
      if (findScene(phrase)?.id !== scene.id) {
        throw new TeachError(`"${phrase}" already means another scene. Choose different words.`);
      }
      result = { phrase, scene: scene.name };
      return;
    }

    result = { phrase, devices: saveDeviceNickname(phrase, input.deviceIds).devices };
  });

  run();
  resolve(text);
  return result;
}
