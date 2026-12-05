/**
 * "Which batteries are low?", "any low batteries?", 邊啲電池就嚟冇電？, 哪些电池快没电了？, "Pin nào sắp hết?":
 * answered from the devices that report a battery (devices/batteries.ts), in the language asked.
 * Only questions about batteries in general: the robot vacuum's own battery is the vacuum's.
 */
import { say } from '../messages/say';
import { chineseLang } from '../language/lang';
import type { Lang } from './confirm';
import type { ActionTaken } from './nlp.service';
import { fold, hasChinese } from './native-commands';
import { questionLang } from './native-questions';
import type { LowBattery } from '../devices/batteries';

const EN = /\bbatter(?:y|ies)\b/;
const EN_ASK = /\b(?:low|dying|dead|flat|weak|replac\w*|chang\w*|need\w*|status|check|which|what|any|how)\b/;
const EN_NOT = /\b(?:vacuum|roomba|robot|phone|car|turn|switch|charger|charging)\b/;

const ZH = /電池|电池|低電|低电/;
const ZH_ASK = /冇電|无电|無電|没电|沒電|低|弱|換|换|就嚟|快|邊|哪|有冇|有没有|有沒有|點|怎|狀態|状态|檢查|检查|夠唔夠|够不够|未|嗎|吗|呀|\?|？/;
const ZH_NOT = /吸塵|吸尘|機械人|机器人|掃地|扫地|手機|手机|車|车/;

const VI = /\bpin\b/;
const VI_ASK = /\b(?:yeu|het|sap het|thay|nao|con|trang thai|kiem tra|khong)\b/;
const VI_NOT = /\b(?:may hut bui|robot|dien thoai|xe|ma pin)\b/;

/** The language a battery question is asked in, or null when it isn't one. */
export function readBatteryQuestion(text: string, heardAs?: string | null): Lang | null {
  const t = text.trim();
  if (!t || t.length > 80) return null;
  if (hasChinese(t)) {
    if (!ZH.test(t) || !ZH_ASK.test(t) || ZH_NOT.test(t)) return null;
    return chineseLang(t, heardAs);
  }
  const v = fold(t).toLowerCase();
  if (VI.test(v) && questionLang(t) === 'vi') return VI_ASK.test(v) && !VI_NOT.test(v) ? 'vi' : null;
  const e = t.toLowerCase();
  return EN.test(e) && EN_ASK.test(e) && !EN_NOT.test(e) ? 'en' : null;
}

function item(b: LowBattery, lang: Lang): string {
  const kind = say(b.kind === 'alarm-sensor' ? 'battery.kind.alarm_sensor' : 'battery.kind.ring_camera', lang);
  return say('battery.item', lang, { name: b.name, kind, level: b.level !== null ? String(b.level) : null });
}

/**
 * The answer. `aloud`: for a voice speaker in Cantonese, Mandarin or Vietnamese, whose voice can't say the
 * devices' English names: how many, and of what, with Health named for the rest.
 */
export function batteryAnswer(low: LowBattery[], lang: Lang, aloud = false): string {
  if (!low.length) return say('battery.none', lang);
  if (aloud && lang !== 'en') {
    const sensors = low.filter((b) => b.kind === 'alarm-sensor').length, cams = low.length - sensors;
    const parts = [sensors ? say('battery.count.sensors', lang, { n: sensors }) : '', cams ? say('battery.count.cameras', lang, { n: cams }) : ''].filter(Boolean);
    return say('battery.aloud', lang, { parts });
  }
  const items = low.map((b) => item(b, lang));
  return items.length === 1 ? say('battery.list_one', lang, { items }) : say('battery.list', lang, { n: items.length, items });
}

/** The question, answered; null when the message isn't one. `who` as in Chat ("user:3", "voice"). */
export async function runBatteryQuestion(text: string, who: string, heardAs?: string | null): Promise<{ response: string; actions: ActionTaken[]; lang: Lang } | null> {
  const lang = readBatteryQuestion(text, heardAs);
  if (!lang) return null;
  const { lowBatteries } = await import('../devices/batteries');
  const low = await lowBatteries();
  return {
    response: batteryAnswer(low, lang, who === 'voice'),
    actions: [{ tool: 'low_batteries', args: {}, result: { low: low.map((b) => ({ name: b.name, kind: b.kind, level: b.level })) } }],
    lang,
  };
}
