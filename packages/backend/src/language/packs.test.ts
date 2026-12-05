/** The language packs, and what onboarding a new one relies on. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PACKS } from './packs';
import type { LanguagePack } from './pack';
import { detectLang, scoreAgainst } from './lang';
import { ENTRIES } from '../messages/catalog';

describe('Language packs', () => {
  for (const [code, pack] of Object.entries(PACKS) as [string, LanguagePack][]) {
    it(`${code}: complete, named, and its duration words fill`, () => {
      assert.equal(pack.code, code);
      assert.ok(pack.name && pack.native);
      for (const forms of [pack.duration.hour, pack.duration.minute]) {
        assert.match(forms.one, /\{n\}/);
        assert.match(forms.other, /\{n\}/);
      }
      if (pack.status === 'complete') {
        const missing = Object.entries(ENTRIES).filter(([, e]) => !(e as unknown as Record<string, string>)[code]).map(([id]) => id);
        assert.deepEqual(missing, [], `${code} is complete, so every message has it`);
      }
      if (pack.script === 'latin' && code !== 'en') assert.ok(pack.detect, `${code} needs markers to be told from English`);
    });
  }

  it('chooses only among the languages a household has on', () => {
    assert.equal(detectLang('tắt đèn bếp', { among: ['en', 'yue'] }), 'en');
    assert.equal(detectLang('熄廚房燈', { among: ['en', 'zh'] }), 'zh', 'Chinese with only Mandarin on is Mandarin');
    assert.equal(detectLang('熄廚房燈', { among: ['en'] }), 'en');
  });
});

describe('Onboarding a language: a Spanish pack, tried before it exists', () => {
  // What a new pack looks like: data only. Not registered, so nothing else changes.
  const es: LanguagePack = {
    code: 'es', name: 'Spanish', native: 'Español', status: 'partial', script: 'latin',
    list: { sep: ', ', and: ' y ' },
    duration: { hour: { one: '{n} hora', other: '{n} horas' }, minute: { one: '{n} minuto', other: '{n} minutos' }, join: ' ' },
    detect: { only: /[ñ¿¡]/i, shared: /[áéíóú]/i, words: ['la', 'el', 'de', 'apaga', 'enciende', 'luz', 'luces', 'por', 'favor', 'cocina'] },
  };
  const packs = [PACKS.en as LanguagePack, PACKS.vi as LanguagePack, es];
  const top = (text: string) => Object.entries(scoreAgainst(text, packs)).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'en';

  it('tells Spanish from Vietnamese, though both write á, é and ó', () => {
    assert.equal(top('apaga la luz de la cocina'), 'es');
    assert.equal(top('¿Qué hora es?'), 'es');
    assert.equal(top('enciende las luces, por favor'), 'es');
    assert.equal(top('tắt đèn bếp'), 'vi');
    assert.equal(top('có đèn nào bật không'), 'vi');
    assert.equal(top('turn off the kitchen light'), 'en');
  });
});
