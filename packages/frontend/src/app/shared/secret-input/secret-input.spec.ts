/**
 * Every page with a masked box (input class="secret") loads SecretInputDirective. The eye is drawn by styles.css
 * either way, so a page without the directive shows an eye that does nothing when tapped (People and BLE relays,
 * until 2026-12-29).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return sources(p);
    return e.name.endsWith('.ts') && !e.name.endsWith('.spec.ts') ? [p] : [];
  });
}

describe('masked boxes', () => {
  it('load the eye that shows and hides what is typed', () => {
    const missing = sources(APP)
      .filter((f) => /<input\b[^>]*\bclass="(?:[^"]*\s)?secret(?:\s[^"]*)?"/.test(fs.readFileSync(f, 'utf8')))
      .filter((f) => !/imports:\s*\[[^\]]*\bSecretInputDirective\b/.test(fs.readFileSync(f, 'utf8')))
      .map((f) => path.relative(APP, f));
    assert.deepEqual(missing, []);
  });
});
