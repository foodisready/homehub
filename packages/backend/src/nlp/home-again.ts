import type { Lang } from './confirm';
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

const SAY = {
  ended: { en: 'Welcome home. Away mode is off.', yue: '歡迎返屋企。離家模式已經關咗。', zh: '欢迎回家。离家模式已关闭。', vi: 'Chào mừng về nhà. Đã tắt chế độ vắng nhà.' },
  armed: { en: ' The alarm is still armed: disarm it at the keypad.', yue: '警報仲開緊：請喺按鍵板解除。', zh: '警报仍然开启：请在键盘上解除。', vi: ' Báo động vẫn đang bật: hãy tắt ở bàn phím.' },
} as const;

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
