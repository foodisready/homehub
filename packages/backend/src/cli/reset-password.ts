/**
 * Sets a new password for a HomeHub account, from the HomeHub computer itself: for a forgotten
 * password. Being able to run this is the proof of owning the home, so it asks for nothing else.
 *
 *   docker exec -it homehub-backend-1 node dist/cli/reset-password.js admin
 *
 * Without a name it lists the accounts. The password is typed twice and never shown, so it isn't
 * left on screen or in the shell's history. It also lifts any "try again in 15 minutes" block.
 */
import path from 'path';
import fs from 'fs';
import Database from 'better-sqlite3';
import bcrypt from 'bcrypt';
import { RESET_KEY } from '../auth/password-reset';

const MIN_LENGTH = 8;          // as in Settings → People
const BCRYPT_ROUNDS = 12;      // as in auth.service.ts

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

/** Reads one line. On a terminal nothing is echoed; piped input (tests) is read as plain lines. */
const pipedLines: string[] = [];
let pipedDone = false;
function ask(prompt: string): Promise<string> {
  process.stdout.write(prompt);
  if (!process.stdin.isTTY) {
    return new Promise((resolve) => {
      const take = () => {
        if (pipedLines.length) return resolve(pipedLines.shift()!);
        if (pipedDone) return resolve('');
        setTimeout(take, 10);
      };
      take();
    });
  }
  return new Promise((resolve) => {
    const stdin = process.stdin;
    let text = '';
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off('data', onData);
          process.stdout.write('\n');
          return resolve(text);
        }
        if (ch === '\u0003') { process.stdout.write('\n'); process.exit(130); }   // Ctrl-C
        if (ch === '\u007f' || ch === '\b') text = text.slice(0, -1);
        else text += ch;
      }
    };
    stdin.on('data', onData);
  });
}

async function main(): Promise<void> {
  if (!process.stdin.isTTY) {
    let buf = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (d) => {
      buf += d;
      const parts = buf.split(/\r?\n/);
      buf = parts.pop()!;
      pipedLines.push(...parts);
    });
    process.stdin.on('end', () => { if (buf) pipedLines.push(buf); pipedDone = true; });
  }

  const dbPath = process.env.DB_PATH || path.join(process.cwd(), 'data', 'db.sqlite');
  if (!fs.existsSync(dbPath)) fail(`No HomeHub database at ${dbPath}. Run this in the backend container: docker exec -it homehub-backend-1 node dist/cli/reset-password.js <name>`);
  const db = new Database(dbPath);
  const users = db.prepare('SELECT id, name, role FROM users ORDER BY id').all() as { id: number; name: string; role: string }[];
  const list = users.map((u) => `  ${u.name}${u.role === 'admin' ? ' (admin)' : ''}`).join('\n');

  const name = process.argv[2];
  if (!name) fail(`Which account? Give its name:\n  node dist/cli/reset-password.js <name>\n\nAccounts:\n${list}`);
  const user = users.find((u) => u.name === name) ?? users.find((u) => u.name.toLowerCase() === name.toLowerCase());
  if (!user) fail(`There's no account called "${name}". Accounts:\n${list}`);

  const first = await ask(`New password for ${user.name}: `);
  if (first.length < MIN_LENGTH) fail(`The password must be at least ${MIN_LENGTH} characters. Nothing was changed.`);
  const again = await ask('Type it again: ');
  if (again !== first) fail('The two didn’t match. Nothing was changed.');

  const hash = bcrypt.hashSync(first, BCRYPT_ROUNDS);
  db.transaction(() => {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, user.id);
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value')
      .run(RESET_KEY, JSON.stringify({ name: user.name, at: new Date().toISOString() }));
  })();
  db.close();
  process.stdout.write(`Done. Sign in as ${user.name} with the new password. Any "try again in 15 minutes" block is lifted.\n`);
  process.exit(0);
}

main().catch((err) => fail(String(err?.message ?? err)));
