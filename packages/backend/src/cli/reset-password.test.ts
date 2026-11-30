/**
 * Resetting a forgotten password on the HomeHub computer: the real command, run as a separate process
 * against a temp DB, as `docker exec … node dist/cli/reset-password.js <name>` would. It changes only
 * that account, refuses a short or mismatched password and an unknown name, and lifts a sign-in block.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import bcrypt from 'bcrypt';
import type Database from 'better-sqlite3';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-reset-test-'));
const DB_PATH = path.join(TMP, 'db.sqlite');
const SCRIPT = path.join(__dirname, 'reset-password.js');

let db: Database.Database;

const run = (args: string[], input = '') =>
  spawnSync(process.execPath, [SCRIPT, ...args], { input, env: { ...process.env, DB_PATH }, encoding: 'utf8' });
const hashOf = (name: string) => (db.prepare('SELECT password_hash h FROM users WHERE name = ?').get(name) as { h: string }).h;

describe('Reset a password on the HomeHub computer', () => {
  before(async () => {
    process.env.DB_PATH = DB_PATH;
    db = (await import('../db')).getDb();
    const add = db.prepare('INSERT INTO users (name, password_hash, role) VALUES (?, ?, ?)');
    add.run('admin', bcrypt.hashSync('old-password', 4), 'admin');
    add.run('ethan', bcrypt.hashSync('ethans-password', 4), 'member');
  });

  after(() => {
    db.close();
    fs.rmSync(TMP, { recursive: true, force: true });
  });

  it('lists the accounts when no name is given, and for a name that isn’t one', () => {
    const none = run([]);
    assert.equal(none.status, 1);
    assert.match(none.stderr, /admin \(admin\)\n {2}ethan/);
    const wrong = run(['bob'], 'whatever1\nwhatever1\n');
    assert.equal(wrong.status, 1);
    assert.match(wrong.stderr, /no account called "bob"/);
  });

  it('changes nothing for a short password, or two that don’t match', () => {
    const before = hashOf('admin');
    assert.match(run(['admin'], 'short\nshort\n').stderr, /at least 8 characters/);
    assert.match(run(['admin'], 'new-password-1\nnew-password-2\n').stderr, /didn’t match/);
    assert.equal(hashOf('admin'), before);
  });

  it('sets the new password for that account only, and never prints it', () => {
    const ethan = hashOf('ethan');
    const r = run(['Admin'], 'brand-new-pass\nbrand-new-pass\n');   // any capitals
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Done\. Sign in as admin/);
    assert.doesNotMatch(r.stdout + r.stderr, /brand-new-pass/);
    assert.ok(bcrypt.compareSync('brand-new-pass', hashOf('admin')));
    assert.ok(!bcrypt.compareSync('old-password', hashOf('admin')));
    assert.equal(hashOf('ethan'), ethan);
  });

  it('lifts a "try again in 15 minutes" block in the running HomeHub', async () => {
    const limiter = await import('../auth/login-limiter');
    const reset = await import('../auth/password-reset');
    limiter.resetLoginLimiter();
    reset.clearLimitsAfterReset();   // as at the first sign-in after HomeHub starts
    for (let i = 0; i < 5; i++) assert.equal(limiter.startLoginAttempt('10.0.0.9', 'admin').allowed, true);
    assert.equal(limiter.startLoginAttempt('10.0.0.9', 'admin').allowed, false, 'blocked after five');
    reset.clearLimitsAfterReset();
    assert.equal(limiter.startLoginAttempt('10.0.0.9', 'admin').allowed, false, 'still blocked with no new reset');

    assert.equal(run(['admin'], 'another-pass-1\nanother-pass-1\n').status, 0);
    reset.clearLimitsAfterReset();
    assert.equal(limiter.startLoginAttempt('10.0.0.9', 'admin').allowed, true, 'lifted by the reset');
  });
});
