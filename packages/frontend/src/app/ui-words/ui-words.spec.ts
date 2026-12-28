import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PARTS as FIRST, WORDS as FIRST_WORDS } from './index.ts';
import { CHAT_WORDS } from './chat.ts';

// HomeHub Shopping's Ask loads its words when it opens (shared/ui-lang.ts addUiWords): checked with the rest.
const PARTS = { ...FIRST, chat: CHAT_WORDS };
const WORDS = { ...FIRST_WORDS, ...CHAT_WORDS };
import { pickUiLang, setUiLang, t, listJoin } from '../shared/ui-lang.ts';

const APP = path.join(import.meta.dirname, '..');
const LANGS = ['yue', 'zh', 'vi'] as const;

/** Every .ts file in the app that uses t(), and the English it's given. */
function used(): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const walk = (d: string): void => {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) { if (f.name !== 'ui-words') walk(p); continue; }
      if (!f.name.endsWith('.ts') || f.name.endsWith('.spec.ts')) continue;
      const src = fs.readFileSync(p, 'utf8');
      if (!/from '[./]+(shared\/)?ui-lang'/.test(src)) continue;
      for (const m of src.matchAll(/\bt\(\s*(['"])((?:\\.|(?!\1).)*?)\1/g)) {
        const en = m[2].replace(/\\n/g, '\n').replace(/\\(.)/g, '$1');
        out.set(en, [...(out.get(en) ?? []), path.relative(APP, p)]);
      }
    }
  };
  walk(APP);
  return out;
}
const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

describe('The words on screen in other languages', () => {
  it('has Cantonese, Mandarin and Vietnamese for every t() in the code', () => {
    const missing = [...used()].filter(([en]) => !WORDS[en]).map(([en, files]) => `${JSON.stringify(en)} (${files[0]})`);
    assert.deepEqual(missing, [], 'add these to src/app/ui-words');
  });

  it('fills in the same {names} as the English, in all three', () => {
    for (const [en, w] of Object.entries(WORDS)) for (const l of LANGS) {
      assert.ok(w[l]?.trim(), `${l} missing for ${JSON.stringify(en)}`);
      assert.equal(names(w[l]), names(en), `${l} for ${JSON.stringify(en)}`);
    }
  });

  it('has Spanish, with the same {names}, in every part HomeHub Shopping shows', () => {
    // Spanish is HomeHub Shopping's only for now (2026-12-26); the Kitchen tab isn't in it.
    for (const [part, w] of Object.entries(PARTS)) {
      if (part === 'kitchen') continue;
      for (const [en, x] of Object.entries(w)) {
        assert.ok(x.es?.trim(), `es missing for ${JSON.stringify(en)} (${part})`);
        assert.equal(names(x.es!), names(en), `es for ${JSON.stringify(en)}`);
      }
    }
  });

  it('writes Cantonese in traditional characters and Mandarin in simplified', () => {
    // A few characters that differ, to catch one written in the other's script.
    const simplified = /[们这时说买东车来对开发现话钱价单个后体]/, traditional = /[們這時說買東車來對開發現話錢價單個後體]/;
    for (const [en, w] of Object.entries(WORDS)) {
      assert.ok(!simplified.test(w.yue), `Cantonese has a simplified character: ${w.yue} (${en})`);
      assert.ok(!traditional.test(w.zh), `Mandarin has a traditional character: ${w.zh} (${en})`);
    }
  });

  it('doesn’t give one English two meanings in different parts', () => {
    const seen = new Map<string, string>();
    for (const [part, w] of Object.entries(PARTS)) for (const en of Object.keys(w)) {
      const before = seen.get(en);
      if (before) assert.deepEqual(PARTS[before][en], w[en], `${JSON.stringify(en)} differs in ${before} and ${part}: keep it in one`);
      seen.set(en, part);
    }
  });

  it('picks the language from the phone, and fills in the names', () => {
    assert.equal(pickUiLang(null, ['zh-HK', 'en']), 'yue');
    assert.equal(pickUiLang(null, ['zh-TW']), 'zh');
    assert.equal(pickUiLang(null, ['zh-CN']), 'zh');
    assert.equal(pickUiLang(null, ['vi-VN']), 'vi');
    assert.equal(pickUiLang(null, ['fr-FR']), 'en');
    assert.equal(pickUiLang('vi', ['zh-HK']), 'vi', 'what they chose wins');
    setUiLang('yue', { '{n} of {total} in the cart': { yue: '入咗車：{n}/{total} 樣', zh: '', vi: '' } });
    assert.equal(t('{n} of {total} in the cart', { n: 2, total: 5 }), '入咗車：2/5 樣');
    assert.equal(t('Not in the list'), 'Not in the list', 'English when there’s no word for it');
    assert.equal(listJoin(['雞蛋', '牛奶']), '雞蛋、牛奶');
    assert.equal(t('Not yet|bought'), 'Not yet|bought'.split('|')[0], 'a context after | isn’t shown');
    setUiLang('en', {});
    assert.equal(t('{n} of {total} in the cart', { n: 2, total: 5 }), '2 of 5 in the cart');
  });
});
