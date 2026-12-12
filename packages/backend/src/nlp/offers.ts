/**
 * Buttons Chat offers under an answer, for what it won't do from words alone. Today: opening a garage
 * door. Typed or spoken words can be misread, and anyone near a speaker can say them, so Chat and voice
 * never open one ("For safety, I won't open a garage door from here"). In the app, though, a signed-in
 * person can tap: the answer then carries an **Open Garage Left** button, which asks once more and
 * opens it as the door's tile does (POST /api/devices/:id/on).
 *
 * Collected while one Chat message is answered (routes/nlp.ts), so the voice speakers and Siri, which
 * have nothing to tap, never get one.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { say } from '../messages/say';
import type { Lang } from '../language/lang';

export type ChatOffer =
  | {
    kind: 'open-garage'; deviceId: number; name: string;
    /** Filled in once the answer is ready, in the message's language (offer-words.ts). */
    lang?: string; label?: string; confirm?: string;
    status?: { opening: string; open: string; notOpen: string; unknown: string; unreached: string };
  }
  /** Chat asked "Should I…?": buttons that send the yes or the no, in the question's language. */
  | { kind: 'answer'; yes: string; no: string }
  /** Chat asked which one ("Which speaker?"): a button for each, which sends its name as the answer. */
  | { kind: 'choices'; choices: string[] };

/** Offers Yes and No buttons for the question just asked (confirm.ts setPending), in its language. */
export function offerAnswer(lang: Lang): void {
  const list = store.getStore();
  if (!list || list.some((o) => o.kind === 'answer')) return;
  list.push({ kind: 'answer', yes: say('answer.yes', lang), no: say('answer.no', lang) });
}

/** Offers a button for each answer to the question just asked, such as each speaker's room for "Which speaker?". */
export function offerChoices(choices: string[]): void {
  const list = store.getStore();
  const names = [...new Set(choices.map((c) => c.trim()).filter(Boolean))].slice(0, 8);
  if (!list || !names.length || list.some((o) => o.kind === 'choices')) return;
  list.push({ kind: 'choices', choices: names });
}

/**
 * Whether Claude's answer asks which room or speaker ("tell me which room", 邊間房嘅喇叭？, 哪个音箱？, "phòng nào?"):
 * then Chat shows a button for each speaker.
 */
export function asksWhichSpeaker(reply: string): boolean {
  // About music, not "which room's lights?".
  if (!/\b(?:music|songs?|play(?:ing)?|speakers?|playlist|album)\b|音樂|音乐|歌|播|喇叭|音箱|\b(?:nhạc|bài hát|phát|loa)\b/iu.test(reply)) return false;
  return /\bwhich (?:room|speaker)s?\b/i.test(reply)
    || /(?:邊間房|邊個房|邊個喇叭|邊部喇叭|边间房|哪个房间|哪個房間|哪间|哪个音箱|哪個音箱|哪个喇叭)/u.test(reply)
    || /\b(?:phòng nào|loa nào)\b/iu.test(reply);
}

/**
 * Whether Claude's answer ends by offering to do something ("I can check the receipts again if you'd like.",
 * "Want me to add it to the list?", 要唔要我加落購物清單？): then Chat shows Yes and No buttons for it too.
 */
export function endsWithOffer(reply: string): boolean {
  const last = reply.trim().split(/(?<=[.!?。！？])\s*/u).filter(Boolean).pop() ?? '';
  return /\b(?:if you(?:'|’)d like|if you want|would you like(?: me)? to|do you want(?: me)? to|want me to|shall I|should I)\b/i.test(last)
    || /(?:要唔要|使唔使|需唔需要|好唔好|要不要|需不需要|需要我|要我)[^。！？]*[？?]$/u.test(last)
    || /\b(?:bạn có muốn|có cần tôi|tôi có nên|để tôi)\b/iu.test(last);
}

const store = new AsyncLocalStorage<ChatOffer[]>();

/** Offers to open these garage doors with a tap, when a Chat message is being answered. Whether it did:
 *  never for the voice speakers or Siri. */
export function offerToOpen(doors: { id: number; alias: string }[]): boolean {
  const list = store.getStore();
  if (!list || !doors.length) return false;
  for (const d of doors) {
    if (!list.some((o) => o.kind === 'open-garage' && o.deviceId === d.id)) list.push({ kind: 'open-garage', deviceId: d.id, name: d.alias });
  }
  return true;
}

/** Runs the answering, collecting what it offers into `offers`. */
export function collectingOffers<T>(offers: ChatOffer[], answer: () => Promise<T>): Promise<T> {
  return store.run(offers, answer);
}
