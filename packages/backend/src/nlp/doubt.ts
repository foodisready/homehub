/**
 * When a rule's answer is doubtful, so the AI should have the message instead (rules first, the AI as
 * the fallback). "調整主人房溫度68度華氏" was answered with the weather (2026-12-02): it named a room with a
 * thermostat and a number, which a weather question never does. With no AI to hand it to, the rule's
 * answer stands, as before.
 */
import { fold, hasChinese } from './native-commands';
import { placesSaid, thermostatPlaces } from './indoor';
import { claudeInUse } from './ai-choice';

const VI = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỷỹỵ]/i;
const NUMBER = /\d|[一二兩两三四五六七八九十]+度|\b(?:sixty|seventy|eighty|twenty|thirty)\b/i;

/** It names one of the home's thermostat rooms, and a number: a setting, not the weather. */
export function namesHomeAndNumber(text: string): boolean {
  if (!NUMBER.test(text)) return false;
  const lang = hasChinese(text) ? 'zh' : VI.test(text) ? 'vi' : 'en';
  const said = lang === 'vi' ? fold(text).toLowerCase().replace(/[.!?,°º]+/g, ' ').replace(/\s+/g, ' ').trim() : text;
  try { return placesSaid(said, thermostatPlaces(), lang).ids.length > 0; } catch { return false; }
}

/** Answers that only read: the weather, or a room's temperature now. */
const ONLY_READ = new Set(['get_weather', 'get_indoor_temperature']);

/**
 * The weather, or a room's temperature now, for what looks like a thermostat setting (a room with a
 * thermostat and a number), with an AI to ask instead: 教主人房溫度到68度華氏 was answered with the
 * bedroom's temperature (2026-12-02).
 */
export function doubtfulWeather(text: string, answer: { actions: { tool: string }[] } | null, aiAvailable = !!claudeInUse()): boolean {
  if (!answer || !aiAvailable) return false;
  return answer.actions.some((a) => ONLY_READ.has(a.tool)) && namesHomeAndNumber(text);
}
