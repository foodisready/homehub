import type { Lang } from './confirm';
import { say } from '../messages/say';
import type { ActionTaken } from './nlp.service';
import { awayView, endAway } from '../home/away';
import { isActiveServer } from '../system/role';
import { sceneFromText } from './commands';
import { asHeard } from './heard';

/**
 * "I'm home", 我返嚟喇, 我回来了, "Tôi về rồi": to Chat or the voice speaker, ends Away mode, as "I'm back"
 * on Home does. It never disarms the alarm (voice and Chat can't); the answer says if it's still armed.
 * Only the whole sentence, so "I'm home alone" or a question isn't taken for it, and only while Away mode is on.
 */

// Trailing punctuation and Cantonese particles. Not 了: in Mandarin it's what says it's done (我回家 is
// "I'm going home"; 我回家了 is "I'm home").
const END = /[\s.!?。！？,，]*(?:喇|啦|呀|囉|咯)?[\s.!?。！？,，]*$/;

// Only the finished forms: 我返屋企, 我回家 and "tôi về nhà" are said leaving work or at the airport.
const SAID: [RegExp, Lang][] = [
  [/^(?:(?:hey|ok|okay)\s+homehub[,\s]+)?(?:i'?m|i am|we'?re|we are)\s+(?:back\s+)?home(?:\s+now)?$|^(?:i'?m|i am|we'?re|we are)\s+back(?:\s+home)?$|^(?:just\s+)?got\s+home$/i, 'en'],
  [/^(?:我|我哋|我地)(?:已經|已经)?(?:返咗(?:嚟|黎|來|来|屋企|到屋企)?|返到(?:屋企|嚟|黎)?|返(?:嚟|黎))$/, 'yue'],
  [/^(?:我|我们|我們)(?:已经|已經)?(?:回来了|回來了|到家了|回到家了)$/, 'zh'],
  [/^(?:tôi|tui|mình|chúng tôi|bọn mình)\s+(?:đã\s+về(?:\s+nhà)?(?:\s+rồi)?|về(?:\s+nhà)?\s+rồi)$/i, 'vi'],
];

/** The language "I'm home" was said in, or null if it isn't that. */
export function readImHome(text: string): Lang | null {
  const t = text.trim().replace(/[’‘`]/g, "'").replace(END, '').trim();
  if (!t || t.length > 40) return null;
  for (const [re, lang] of SAID) if (re.test(t)) return lang;
  return null;
}

/** From the message catalog (messages/catalog/family.ts). */
const SAY = {
  ended: Object.fromEntries((['en', 'yue', 'zh', 'vi'] as const).map((l) => [l, say('home.ended', l)])) as Record<Lang, string>,
  armed: Object.fromEntries((['en', 'yue', 'zh', 'vi'] as const).map((l) => [l, say('home.still_armed', l)])) as Record<Lang, string>,
};

/**
 * Only while Away mode is on, and never from Chat's rewrite (the model's guess at what was meant, which
 * could turn "on my way home" into "I'm home"). Otherwise null, so a scene or anything else named so
 * runs as before. A scene named "I'm home" still runs: Away mode ends, then the scene has it (null).
 */
/** heard: the language the voice speaker heard, which decides between Cantonese and Mandarin (heard.ts). */
export async function runHomeAgainCommand(text: string, who: string, heard?: Lang | null): Promise<{ response: string; actions: ActionTaken[]; lang: Lang } | null> {
  if (who === 'rewrite') return null;
  const read = readImHome(text);
  if (!read || !isActiveServer() || !awayView().active) return null;
  const lang = asHeard(read, heard);
  const v = await endAway('voice', new Date(), who === 'voice' ? 'a voice speaker' : 'Chat');
  if (sceneFromText(text)) return null;
  const armed = !!v.alarm?.armed;
  return {
    response: SAY.ended[lang] + (armed ? SAY.armed[lang] : ''),
    actions: [{ tool: 'end_away_mode', args: { by: who }, result: { success: true, alarmArmed: armed } }],
    lang,
  };
}
