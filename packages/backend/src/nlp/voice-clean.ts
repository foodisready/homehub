import { readPage } from '../family/page';
import { readShopping } from '../family/shopping';
import { readImHome } from './home-again';
import { readMusic } from './music';
import { readTemperatureCommand } from './thermostat-command';
import { thermostatPlaces } from './indoor';
import { readVacuumCommand } from './vacuum-rooms';
import { sceneFromText } from './commands';
import { readCommand } from './confirm';
import { findDeviceByName, findDeviceGroup } from './find-device';
import { saidOnce } from './spoken';

/**
 * What a voice speaker heard, tidied before it's read: sounds and the wake word caught at the start,
 * and talk around the command. Found by replaying the speaker's log (scripts/replay-commands.js,
 * 2026-12-03): 呃開廚房燈, 位老友熄油畫燈, "Mm-hmm. Turn on living room lights.", "It was too long. Turn on
 * breakfast little light for 30 minutes." were all missed for the words around them.
 */

// At the start only. 冇有 is the end of 老友 heard again, only straight before an on or off word: 有冇
// the other way round asks a question (有冇開廚房燈？) and is left alone. 記 (or 計) the same, the end of
// 老友記, the wake word from 2026-12-13.
const CHINESE_LEAD = /^(?:(?:呃|哼|嗯|欸|誒|喂|位?老友記?|老有|大佬|(?:冇有|記|計)(?=[開开熄關关閂闩]))[，,、。.\s]*)+/u;
const ENGLISH_LEAD = /^(?:(?:um+|uh+|er+|mm+(?:-?hmm)?|hmm+|oh|okay|ok)\b[,.!]?\s+)+/i;

/** Without the sounds or wake word at the start; as said if nothing would be left. */
export function withoutLead(text: string): string {
  const t = text.trim().replace(CHINESE_LEAD, '').replace(ENGLISH_LEAD, '').trim();
  return t || text.trim();
}

/** Whether HomeHub's rules read this as a command: the readers the voice speaker's route asks, read-only. */
export function rulesRead(text: string): boolean {
  try {
    return !!(readPage(text) || readShopping(text) || readImHome(text) || readMusic(text) || readTemperatureCommand(text, thermostatPlaces())
      || readVacuumCommand(text) || sceneFromText(text) || readCommand(text));
  } catch {
    return false;
  }
}

/**
 * A sentence picked out of longer talk counts only when it's plainly a command: an on or off must name a
 * device HomeHub has, so "Here's what's going on." in a story isn't "turn on here's what's going".
 */
function plainlyCommand(text: string): boolean {
  try {
    if (readPage(text) || readShopping(text) || readImHome(text) || readMusic(text) || readTemperatureCommand(text, thermostatPlaces())
      || readVacuumCommand(text) || sceneFromText(text)) return true;
    const c = readCommand(text);
    return !!c && (findDeviceGroup(c.name).length > 0 || 'device' in findDeviceByName(c.name));
  } catch {
    return false;
  }
}

/**
 * The command in what was heard: said once (not "Good night. Good night."), without the sounds or wake
 * word at the start, and when the whole isn't a command the rules read but one sentence of it is,
 * that sentence, the last first (the command usually comes after the talk). Otherwise as heard, so a
 * question or anything else goes on as before.
 */
export function commandIn(heard: string): string {
  return readHeard(heard).text;
}

/**
 * Whether the command was picked out of other talk ("Good night. Thank you."), not said on its own: then
 * something that can't be undone, such as a scene that arms the alarm, is asked about first.
 */
export function pickedFromTalk(heard: string): boolean {
  return readHeard(heard).picked;
}

function readHeard(heard: string): { text: string; picked: boolean } {
  const once = saidOnce(heard.trim());
  const whole = withoutLead(once);
  if (rulesRead(whole)) return { text: whole, picked: false };
  const parts = once.split(/(?<=[.!?。！？])\s*/).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return { text: whole, picked: false };
  for (const part of [...parts].reverse()) {
    const one = withoutLead(part).replace(/[.!?。！？]+$/, '');
    if (one && plainlyCommand(one)) return { text: one, picked: true };
  }
  return { text: whole, picked: false };
}
