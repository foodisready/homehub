/** Lyrics from LRCLIB: the right recording by its length, timed lines first, kept a while, never guessed. A fake LRCLIB. */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-lyrics-'));
process.env.DB_PATH = path.join(TMP, 'db.sqlite');

const asked: string[] = [];
let down = false;
const server = http.createServer((req, res) => {
  const u = new URL(req.url ?? '', 'http://x');
  asked.push(`${u.pathname}?${u.searchParams}`);
  res.setHeader('content-type', 'application/json');
  if (down) { res.statusCode = 500; return res.end('{}'); }
  if (u.pathname === '/api/get') { res.statusCode = 404; return res.end('{}'); }
  if (u.pathname === '/api/search' && u.searchParams.get('track_name') === '总有你鼓励') {
    return res.end(JSON.stringify([
      { id: 1, trackName: '总有你鼓励', artistName: '嘉欣', duration: 260, plainLyrics: 'cover', syncedLyrics: '[00:01.00] cover' },
      { id: 2, trackName: '总有你鼓励', artistName: '谭咏麟, 李克勤', duration: 254, plainLyrics: '别离夜', syncedLyrics: null },
      { id: 3, trackName: '总有你鼓励', artistName: '谭咏麟, 李克勤', duration: 255, plainLyrics: '别离夜', syncedLyrics: '[00:19.80] 别离夜 像溶化了一切\n[00:23.68] 夜雨中她的影子渐细' },
    ]));
  }
  if (u.pathname === '/api/search' && u.searchParams.get('track_name') === '明天你是否依然愛我') {
    const mandarin = '[00:29.58] 午夜的收音機\n[00:33.00] 輕輕傳來一首歌\n[00:36.00] 那是你我都已熟悉的旋律\n[00:40.00] 在你遺忘的時候 我依然還記得';
    return res.end(JSON.stringify([
      { id: 11, trackName: '明天你是否依然愛我', artistName: '童安格', duration: 256, plainLyrics: 'x', syncedLyrics: mandarin.replace('機', '机') },
      { id: 12, trackName: '明天你是否依然愛我', artistName: '譚詠麟 & 關淑怡', duration: 256, plainLyrics: 'x', syncedLyrics: mandarin },
      { id: 13, trackName: '明天你是否依然愛我', artistName: '譚詠麟；關淑怡', albumName: '經典粵語老歌精選', duration: 257, plainLyrics: 'x', syncedLyrics: '[00:27.34] 松林白雪輕舖\n[00:30.46] 愛於小屋中過渡\n[00:34.20] 纏綿是最好\n[00:37.18] 四周冰山都仰慕' },
    ]));
  }
  return res.end('[]');
});

let lrclib: typeof import('./lrclib');
before(async () => {
  await new Promise<void>((r) => server.listen(0, () => r()));
  process.env.LRCLIB_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  lrclib = await import('./lrclib');
});
after(() => { server.close(); fs.rmSync(TMP, { recursive: true, force: true }); });
beforeEach(() => { asked.length = 0; down = false; lrclib.forgetLyrics(); });

describe('Lyrics', () => {
  it('reads timed lines', () => {
    assert.deepEqual(lrclib.parseLrc('[00:19.80] 別離夜\n[01:02.5]夜雨中\n[ar:x]\nno time'), [{ at: 19_800, text: '別離夜' }, { at: 62_500, text: '夜雨中' }]);
    assert.equal(lrclib.parseLrc(''), null);
  });

  it('reads word timing when the lyrics have it', () => {
    assert.deepEqual(lrclib.parseLrc('[00:12.00]<00:12.00>春<00:12.40>风<00:12.90>化雨'), [{ at: 12_000, text: '春风化雨', words: [
      { at: 12_000, text: '春' }, { at: 12_400, text: '风' }, { at: 12_900, text: '化雨' }] }]);
  });

  it('shows simplified lyrics in traditional for a song named in traditional, and offers the original', async () => {
    const { toTraditional } = await import('../language/traditional');
    assert.equal(toTraditional('春风化雨暖透我的心 头发 以后'), '春風化雨暖透我的心 頭髮 以後');
    const { scriptFor } = await import('./now');
    const song = (title: string) => ({ where: 'Kitchen', title, artist: 'Beyond', album: null, durationS: 200, positionMs: 0, at: 0, playing: true });
    const lyrics = { title: '真的爱你', artist: 'Beyond', synced: [{ at: 0, text: '春风化雨暖透我的心' }], plain: null, instrumental: false, source: 'LRCLIB' as const };
    assert.deepEqual(scriptFor(song('真的愛妳'), lyrics), { script: 'traditional', convertible: true });
    assert.deepEqual(scriptFor(song('真的愛妳'), lyrics, 'original'), { script: 'original', convertible: true });
    assert.deepEqual(scriptFor(song('Good Riddance'), { ...lyrics, synced: [{ at: 0, text: 'Another turning point' }] }), { script: 'original', convertible: false });
  });

  it('finds the recording by its length, timed lyrics first, the artist named in another script', async () => {
    const l = await lrclib.findLyrics({ title: '总有你鼓励', artist: 'Hacken Lee, Alan Tam', durationS: 254.6 });
    assert.equal(l?.synced?.[0].text, '别离夜 像溶化了一切');
    assert.equal(l?.artist, '谭咏麟, 李克勤', 'not the cover four seconds away… nor a closer one without timing');
    assert.ok(asked.some((a) => a.startsWith('/api/get?')), 'tried the exact match first');
  });

  it('takes the artist’s own words over another singer’s copied in at the same length; the original keeps its own', async () => {
    const duet = await lrclib.findLyrics({ title: '明天你是否依然愛我', artist: '譚詠麟.關淑怡', durationS: 256 });
    assert.equal(duet?.synced?.[0].text, '松林白雪輕舖', 'the Cantonese words, not 童安格’s Mandarin ones');
    const english = await lrclib.findLyrics({ title: '明天你是否依然愛我', artist: 'Alan Tam, Shirley Kwan', album: '經典粵語老歌精選', durationS: 256 });
    assert.equal(english?.synced?.[0].text, '松林白雪輕舖', 'the singers named in English, found by their album');
    // As Spotify really plays it: an album LRCLIB doesn't have, with the singer's Chinese name in its title.
    const compilation = await lrclib.findLyrics({ title: '明天你是否依然愛我', artist: 'Alan Tam, Shirley Kwan', album: '刻骨銘心 譚詠麟流行傳世自選集[感激篇]', durationS: 254 });
    assert.equal(compilation?.synced?.[0].text, '松林白雪輕舖', 'the singer found by the Chinese name in the album’s title');
    const original = await lrclib.findLyrics({ title: '明天你是否依然愛我', artist: '童安格', durationS: 256 });
    assert.equal(original?.artist, '童安格');
    assert.deepEqual([...lrclib.artistNames('Dr. Dre feat. Snoop Dogg')], ['dr.dre', 'snoopdogg']);
    assert.deepEqual([...lrclib.artistNames('谭咏麟、李克勤')], ['譚詠麟', '李克勤']);
  });

  it('never guesses: no recording near that length is no lyrics', async () => {
    assert.equal(await lrclib.findLyrics({ title: '总有你鼓励', durationS: 300 }), null);
    assert.equal(await lrclib.findLyrics({ title: 'Nothing like it', durationS: 200 }), null);
  });

  it('keeps what it found, and what it didn’t, for a while', async () => {
    await lrclib.findLyrics({ title: '总有你鼓励', durationS: 255 });
    await lrclib.findLyrics({ title: 'Nothing like it', durationS: 200 });
    const n = asked.length;
    await lrclib.findLyrics({ title: '总有你鼓励', durationS: 255 });
    await lrclib.findLyrics({ title: 'Nothing like it', durationS: 200 });
    assert.equal(asked.length, n, 'asked once each');
  });

  it('says when LRCLIB can’t be reached, rather than that there are no lyrics', async () => {
    down = true;
    await assert.rejects(lrclib.findLyrics({ title: '总有你鼓励', durationS: 255 }));
  });
});

describe('Chat: show the lyrics', () => {
  it('says nothing is playing when nothing is', async () => {
    const q = await import('../nlp/lyrics-question');
    assert.equal((await q.runLyricsQuestion('睇吓歌詞', 'user:1'))?.response, '而家冇播緊歌，所以冇歌詞睇。');
    assert.equal((await q.runLyricsQuestion('show the lyrics', 'user:1'))?.response, 'Nothing is playing right now, so there are no lyrics to show.');
    assert.equal(await q.runLyricsQuestion('turn on the kitchen light', 'user:1'), null);
  });
});

describe('Lyrics: how to say each character', () => {
  it('gives Jyutping or pinyin a character at a time, from the words around it, nothing for letters', async () => {
    const { soundsOf } = await import('./sounds');
    assert.deepEqual(soundsOf('我哋行過長街 ok', 'jyutping'), ['ngo5', 'dei6', 'haang4', 'gwo3', 'coeng4', 'gaai1', null, null, null]);
    assert.deepEqual(soundsOf('银行行长', 'pinyin'), ['yín', 'háng', 'háng', 'zhǎng'], 'a character with two readings, read by the word');
    assert.deepEqual(soundsOf('Good Riddance', 'pinyin'), Array(13).fill(null));
  });

  it('works Jyutping out from traditional characters, pinyin from the original, for the lyrics as shown', async () => {
    const { soundsFor, hasSounds } = await import('./sounds');
    const original = { title: 'x', artist: 'y', synced: [{ at: 0, text: '总有你鼓励' }], plain: '总有你\nla la', instrumental: false, source: 'LRCLIB' as const };
    const traditional = { ...original, synced: [{ at: 0, text: '總有你鼓勵' }], plain: '總有你\nla la' };
    assert.deepEqual(soundsFor(original, traditional, 'jyutping', () => traditional), {
      kind: 'jyutping', synced: [['zung2', 'jau5', 'nei5', 'gu2', 'lai6']], plain: [['zung2', 'jau5', 'nei5'], [null, null, null, null, null]],
    });
    assert.deepEqual(soundsFor(original, original, 'pinyin', () => traditional).synced, [['zǒng', 'yǒu', 'nǐ', 'gǔ', 'lì']]);
    assert.equal(hasSounds(original), true);
    assert.equal(hasSounds({ ...original, synced: [{ at: 0, text: 'Another turning point' }], plain: null }), false);
  });
});

describe('Lyrics: a line explained', () => {
  const asked = { title: '總有你鼓勵', artist: '譚詠麟', line: '枉費我一生的努力', before: null, after: null, lang: 'en' as const, sounds: 'jyutping' as const };
  const answer = (o: object, stop = 'end_turn') => ({ stop_reason: stop, usage: { input_tokens: 300, output_tokens: 80 }, content: [{ type: 'text', text: JSON.stringify(o) }] });

  it('needs Claude', async () => {
    const e = await import('./explain');
    e.forgetExplanations();
    await assert.rejects(e.explainLine(asked, 'user:1'), (err: unknown) => err instanceof e.ExplainError && err.reason === 'no_claude');
  });

  it('gives the meaning, the words that are really in the line with their sounds, and keeps the answer', async () => {
    const e = await import('./explain');
    e.forgetExplanations();
    const bodies: any[] = [];
    const client = { messages: { create: async (b: any) => { bodies.push(b); return answer({
      translation: 'All my life’s effort, wasted', note: '',
      words: [{ text: '枉費', meaning: 'wasted (effort)' }, { text: '一生', meaning: 'a lifetime' }, { text: '鼓勵', meaning: 'not in this line' }],
    }); } } };
    const got = await e.explainLine(asked, 'user:1', { client });
    assert.deepEqual(got, { translation: 'All my life’s effort, wasted', note: null, words: [
      { text: '枉費', sound: 'wong2 fai3', meaning: 'wasted (effort)' }, { text: '一生', sound: 'jat1 sang1', meaning: 'a lifetime' },
    ] });
    assert.match(bodies[0].messages[0].content, /Line to explain: 枉費我一生的努力[\s\S]*Write the translation, every meaning and the note in English\./);
    assert.equal(bodies[0].output_config.format.type, 'json_schema');
    await e.explainLine(asked, 'user:1', { client });
    assert.equal(bodies.length, 1, 'the same line again is kept, not asked again');
  });

  it('says it couldn’t when Claude declines', async () => {
    const e = await import('./explain');
    e.forgetExplanations();
    const client = { messages: { create: async () => answer({}, 'refusal') } };
    await assert.rejects(e.explainLine({ ...asked, lang: 'yue' }, 'user:1', { client }), (err: unknown) => err instanceof e.ExplainError && err.reason === 'failed');
  });

  it('lets one person have only so many new lines explained an hour; lines already explained stay free', async () => {
    const e = await import('./explain');
    e.forgetExplanations();
    let calls = 0;
    const client = { messages: { create: async () => { calls++; return answer({ translation: 'x', words: [], note: '' }); } } };
    for (let n = 0; n < e.PER_HOUR; n++) await e.explainLine({ ...asked, line: `line ${n}` }, 'user:2', { client });
    await assert.rejects(e.explainLine({ ...asked, line: 'one more' }, 'user:2', { client }), (err: unknown) => err instanceof e.ExplainError && err.reason === 'too_many');
    await e.explainLine({ ...asked, line: 'line 0' }, 'user:2', { client });
    await e.explainLine({ ...asked, line: 'one more' }, 'user:3', { client });
    assert.equal(calls, e.PER_HOUR + 1, 'a line already explained, and someone else, still answered');
  });
});

describe('Lyrics: a line played again', () => {
  it('starts a timed line a moment early, and only a timed line with words', async () => {
    const { replayFrom, REPLAY_LEAD_MS } = await import('./now');
    const l = { title: 't', artist: 'a', plain: null, instrumental: false, source: 'LRCLIB' as const,
      synced: [{ at: 100, text: 'first' }, { at: 5000, text: '' }, { at: 9000, text: '第二句' }] };
    assert.equal(replayFrom(l, 0), 0, 'never before the start');
    assert.equal(replayFrom(l, 2), 9000 - REPLAY_LEAD_MS);
    assert.equal(replayFrom(l, 1), null, 'a gap');
    assert.equal(replayFrom(l, 3), null);
    assert.equal(replayFrom({ ...l, synced: null, plain: 'words' }, 0), null, 'untimed');
    assert.equal(replayFrom(null, 0), null);
  });
});
