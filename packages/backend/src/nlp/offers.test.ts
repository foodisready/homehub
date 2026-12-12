/**
 * Opening a garage door from Chat: never from the words, but in the app a button to tap (offers.ts).
 * Temp DB; the garage door's driver is a stand-in, so nothing opens.
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'homehub-offers-'));
process.env.DB_PATH = path.join(TMP, 'db.sqlite');
process.env.OLLAMA_URL = 'http://127.0.0.1:1';

import { getDb } from '../db';
import { getDriver } from '../drivers/registry';
import { asksWhichSpeaker, collectingOffers, offerChoices, type ChatOffer } from './offers';
import { processMessage, processMessageStream } from './nlp.service';
import { DOOR_OPEN_REFUSED, DOOR_OPEN_TAP } from './commands';

const calls: { ip: string; state: boolean }[] = [];
let door = 0;

before(() => {
  for (const type of ['meross', 'kasa']) {
    (getDriver(type) as unknown as { setPower: unknown }).setPower = async (ip: string, state: boolean) => { calls.push({ ip, state }); };
  }
  const add = getDb().prepare('INSERT INTO devices (alias, ip, driver_type, nicknames, room) VALUES (?, ?, ?, ?, ?)');
  door = Number(add.run('Garage Left', '10.0.0.40', 'meross', JSON.stringify(['Garage door', '車房門', 'cửa gara']), 'Garage').lastInsertRowid);
  add.run('Garage light', '10.0.0.41', 'kasa', null, 'Garage');
});

after(() => {
  try { getDb().close(); } catch { /* closed */ }
  fs.rmSync(TMP, { recursive: true, force: true });
});

beforeEach(() => { calls.length = 0; });

async function chat(text: string): Promise<{ response: string; offers: ChatOffer[] }> {
  const offers: ChatOffer[] = [];
  const r = await collectingOffers(offers, () => processMessage(text, [], 'user:1', 'admin'));
  return { response: r.response, offers };
}

describe('Opening a garage door from Chat', () => {
  it('offers a button instead, and opens nothing', async () => {
    for (const text of ['open the garage door', 'open garage left', 'turn on garage left']) {
      const r = await chat(text);
      assert.equal(r.response, DOOR_OPEN_TAP, text);
      assert.deepEqual(r.offers, [{ kind: 'open-garage', deviceId: door, name: 'Garage Left' }], text);
    }
    assert.deepEqual(calls, []);
  });

  it('says so in the language asked', async () => {
    const yue = await chat('開車房門');
    assert.match(yue.response, /㩒下面個掣/);
    assert.equal(yue.offers.length, 1);
    const vi = await chat('mở cửa gara');
    assert.match(vi.response, /Bấm nút bên dưới/);
    assert.deepEqual(calls, []);
  });

  it('a room with a door in it: the light goes on, and the door is offered', async () => {
    const r = await chat('turn on the garage');
    assert.deepEqual(calls, [{ ip: '10.0.0.41', state: true }]);
    assert.deepEqual(r.offers.map((o) => (o.kind === 'open-garage' ? o.name : o.kind)), ['Garage Left']);
  });

  it('closing needs no button', async () => {
    const r = await chat('close the garage door');
    assert.equal(r.offers.length, 0);
    assert.deepEqual(calls, [{ ip: '10.0.0.40', state: false }]);
  });

  it('nothing to tap outside the app: the voice speakers and Siri are refused as before', async () => {
    const r = await processMessage('open the garage door', [], 'user:1', 'member');
    assert.equal(r.response, DOOR_OPEN_REFUSED);
  });

  it('is collected while Chat streams its answer, before it says done', async () => {
    const offers: ChatOffer[] = [];
    let atDone = -1;
    await collectingOffers(offers, async () => {
      for await (const event of processMessageStream('open the garage door', [], 'user:1', 'admin')) {
        if (event.type === 'done') { atDone = offers.length; break; }
      }
    });
    assert.equal(atDone, 1);
  });
});

describe('Yes and No buttons when Chat asks', () => {
  it('are offered with "Should I…?", in its language, and only in the app', async () => {
    const { setPending, takePending } = await import('./confirm');
    const proposal = { kind: 'power', lang: 'yue' } as unknown as Parameters<typeof setPending>[1];
    const offers: ChatOffer[] = [];
    await collectingOffers(offers, async () => { setPending('user:1', proposal); });
    assert.deepEqual(offers, [{ kind: 'answer', yes: '係', no: '唔係' }]);
    takePending('user:1');
    // Voice and Siri: nothing to tap, nothing collected.
    setPending('voice:x', proposal);
    takePending('voice:x');
  });

  it('a real question: closing a garage door the AI read, answered with a tap', async () => {
    const { setPending, takePending } = await import('./confirm');
    const offers: ChatOffer[] = [];
    await collectingOffers(offers, async () => { setPending('user:1', { kind: 'power', lang: 'en' } as unknown as Parameters<typeof setPending>[1]); });
    assert.deepEqual(offers, [{ kind: 'answer', yes: 'Yes', no: 'No' }]);
    takePending('user:1');
  });
});

describe('A garage door the AI read as "open"', () => {
  it('offers its button too, and never says "I can close it" to someone asking to open', async () => {
    const { propose, refusalReply, refusedText } = await import('./confirm');
    const reading = propose('開咗邊車房門', { action: 'open', devices: ['Garage Left'], scene: null, minutes: null, lang: 'yue' });
    assert.equal(reading?.kind, 'refuse');
    if (reading?.kind !== 'refuse') return;
    const offers: ChatOffer[] = [];
    const said = await collectingOffers(offers, async () => refusalReply(reading));
    assert.equal(said, '為咗安全，我唔會淨係聽講就開車房門。㩒下面個掣就開到，或者用主頁上面個掣。');
    assert.deepEqual(offers, [{ kind: 'open-garage', deviceId: door, name: 'Garage Left' }]);
    // Voice and Siri: the plain refusal, with nothing about closing.
    assert.equal(refusalReply(reading), '為咗安全，我唔會喺度開車房門。請用主頁上面個掣。');
    assert.doesNotMatch(refusedText(reading), /閂/);
  });
});

describe('The button\'s words, in the message\'s language', () => {
  it('names the door as that language does, and asks and reports in it', async () => {
    const { wordOffers } = await import('./offer-words');
    const offer: ChatOffer = { kind: 'open-garage', deviceId: door, name: 'Garage Left' };
    const yue = wordOffers([offer], '開咗篇車房門')[0] as Extract<ChatOffer, { kind: 'open-garage' }>;
    assert.equal(yue.label, '開車房門');
    assert.equal(yue.confirm, '開車房門？');
    assert.equal(yue.status?.opening, '開緊車房門…');
    assert.equal(yue.status?.open, '✓ 車房門開咗（{at}）。');
    const vi = wordOffers([offer], 'mở cửa gara')[0] as Extract<ChatOffer, { kind: 'open-garage' }>;
    assert.equal(vi.label, 'Mở cửa gara');
    const en = wordOffers([offer], 'open the garage door')[0] as Extract<ChatOffer, { kind: 'open-garage' }>;
    assert.equal(en.label, 'Open Garage Left');
    assert.equal(en.status?.notOpen, "Garage Left didn't open. Check it, or use its tile on the dashboard.");
    // Yes and No buttons pass through as they are.
    assert.deepEqual(wordOffers([{ kind: 'answer', yes: '係', no: '唔係' }], '係咪'), [{ kind: 'answer', yes: '係', no: '唔係' }]);
  });

  it('sees when Claude ends by offering to do something, for Yes and No buttons (2026-12-09)', async () => {
    const { endsWithOffer } = await import('./offers');
    for (const t of ['Tofu was $1.99. I can check the receipts again if you’d like.', 'Want me to add it to the list?', 'Should I add eggs too?',
      '豆腐上次1.99蚊。要唔要我加落購物清單？', '要不要我加到购物清单？', 'Bạn có muốn thêm vào danh sách không?']) assert.ok(endsWithOffer(t), t);
    for (const t of ['Tofu was $1.99 at Buford Highway Farmers Market.', 'Would you like to know more? It was fine. Done.', '搞掂，廚房晚上好。', 'Turned on the porch light.'])
      assert.equal(endsWithOffer(t), false, t);
  });
});

describe('Chat\'s buttons for "which one?"', () => {
  it('a button for each, once, at most eight, only while Chat is answering', async () => {
    offerChoices(['Kitchen']);
    const offers: ChatOffer[] = [];
    await collectingOffers(offers, async () => { offerChoices(['Kitchen', ' Kitchen', 'Den', '']); offerChoices(['Office']); });
    assert.deepEqual(offers, [{ kind: 'choices', choices: ['Kitchen', 'Den'] }]);
  });

  it('knows when Claude asks which room or speaker for music, in each language', () => {
    for (const reply of [
      'Do you want me to play some chill music? If so, tell me which room, or I can use the main speakers.',
      '想聽咩歌？邊間房嘅喇叭？',
      '要播放音乐吗？哪个房间？',
      'Bạn muốn phát nhạc ở phòng nào?',
    ]) assert.ok(asksWhichSpeaker(reply), reply);
    assert.equal(asksWhichSpeaker('Which room\'s lights should I turn on?'), false, 'not music');
    assert.equal(asksWhichSpeaker('Playing jazz on the Kitchen speaker.'), false, 'not asking');
  });
});
