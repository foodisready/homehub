/**
 * "Which batteries are low?", "any low batteries?", 邊啲電池就嚟冇電？, 哪些电池快没电了？, "Pin nào sắp hết?":
 * answered from the devices that report a battery (devices/batteries.ts), in the language asked.
 * Only questions about batteries in general: the robot vacuum's own battery is the vacuum's.
 */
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
    if (heardAs === 'yue' || heardAs === 'zh') return heardAs;
    return questionLang(t) === 'zh' || /哪|没|这|么|电|么/.test(t) ? 'zh' : 'yue';
  }
  const v = fold(t).toLowerCase();
  if (VI.test(v) && questionLang(t) === 'vi') return VI_ASK.test(v) && !VI_NOT.test(v) ? 'vi' : null;
  const e = t.toLowerCase();
  return EN.test(e) && EN_ASK.test(e) && !EN_NOT.test(e) ? 'en' : null;
}

const KIND = {
  'alarm-sensor': { en: 'alarm sensor', yue: '警報感應器', zh: '警报感应器', vi: 'cảm biến báo động' },
  'ring-camera': { en: 'Ring camera', yue: 'Ring 鏡頭', zh: 'Ring 摄像头', vi: 'camera Ring' },
} as const;

function item(b: LowBattery, lang: Lang): string {
  const kind = KIND[b.kind][lang];
  const level = b.level !== null ? `${lang === 'en' || lang === 'vi' ? ', ' : '，'}${b.level}%` : '';
  return lang === 'yue' || lang === 'zh' ? `${b.name}（${kind}${level}）` : `${b.name} (${kind}${level})`;
}

/**
 * The answer. `aloud`: for a voice speaker in Cantonese, Mandarin or Vietnamese, whose voice can't say the
 * devices' English names: how many, and of what, with Health named for the rest.
 */
export function batteryAnswer(low: LowBattery[], lang: Lang, aloud = false): string {
  if (!low.length) return { en: 'No batteries are low.', yue: '冇電池就嚟冇電。', zh: '没有电池快没电。', vi: 'Không có pin nào sắp hết.' }[lang];
  if (aloud && lang !== 'en') {
    const sensors = low.filter((b) => b.kind === 'alarm-sensor').length, cams = low.length - sensors;
    const parts = {
      yue: [sensors ? `${sensors}個警報感應器` : '', cams ? `${cams}個 Ring 鏡頭` : ''].filter(Boolean).join('同'),
      zh: [sensors ? `${sensors}个警报感应器` : '', cams ? `${cams}个 Ring 摄像头` : ''].filter(Boolean).join('和'),
      vi: [sensors ? `${sensors} cảm biến báo động` : '', cams ? `${cams} camera Ring` : ''].filter(Boolean).join(' và '),
    }[lang];
    return { yue: `${parts}電池就嚟冇電。喺 HomeHub 嘅「健康」頁睇係邊個。`, zh: `${parts}电池快没电了。在 HomeHub 的“健康”页面查看是哪个。`, vi: `${parts} sắp hết pin. Xem là cái nào ở trang Sức khỏe của HomeHub.` }[lang];
  }
  const items = low.map((b) => item(b, lang));
  if (lang === 'yue') return `電池就嚟冇電：${items.join('、')}。`;
  if (lang === 'zh') return `电池快没电：${items.join('、')}。`;
  if (lang === 'vi') return `Sắp hết pin: ${items.join(', ')}.`;
  const list = items.length === 1 ? items[0] : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
  return `${items.length === 1 ? 'One battery is' : `${items.length} batteries are`} low: ${list}.`;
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
