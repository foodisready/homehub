/**
 * The words on Chat's buttons (nlp/offers.ts), filled in once the answer is ready, in the language the
 * message was written in, with each device named as that language names it: 🚗 開左邊車房門 for a
 * Cantonese message, not "Open Garage Left". From the message catalog, so the app shows them as they are.
 */
import { getDb } from '../db';
import { detectLang } from '../language/lang';
import { say } from '../messages/say';
import { nameIn } from './confirm';
import type { ChatOffer } from './offers';

/** Adds each garage door button's label, its confirm question and how opening goes, in the message's language. */
export function wordOffers(offers: ChatOffer[], message: string): ChatOffer[] {
  if (!offers.some((o) => o.kind === 'open-garage')) return offers;
  const lang = detectLang(message);
  const row = getDb().prepare('SELECT alias, nicknames FROM devices WHERE id = ?');
  return offers.map((o) => {
    if (o.kind !== 'open-garage') return o;
    const found = row.get(o.deviceId) as { alias: string; nicknames: string | null } | undefined;
    const device = found ? nameIn(found, lang, message) : o.name;
    return {
      ...o,
      lang,
      label: say('door.button.open', lang, { device }),
      confirm: say('door.confirm.open', lang, { device }),
      status: {
        opening: say('door.status.opening', lang, { device }),
        // {at} stays for the app, which knows when it opened.
        open: say('door.status.open', lang, { device, at: '{at}' }),
        notOpen: say('door.status.not_open', lang, { device }),
        unknown: say('door.status.unknown', lang, { device }),
        unreached: say('door.status.unreached', lang, { device }),
      },
    };
  });
}
