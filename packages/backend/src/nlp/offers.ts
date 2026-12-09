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
  | { kind: 'answer'; yes: string; no: string };

/** Offers Yes and No buttons for the question just asked (confirm.ts setPending), in its language. */
export function offerAnswer(lang: Lang): void {
  const list = store.getStore();
  if (!list || list.some((o) => o.kind === 'answer')) return;
  list.push({ kind: 'answer', yes: say('answer.yes', lang), no: say('answer.no', lang) });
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
