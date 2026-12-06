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
