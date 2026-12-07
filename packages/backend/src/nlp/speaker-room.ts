/**
 * The room a voice speaker is in (Settings → Voice control), and what "the light" means said to it: that
 * room's lights. "Mở đèn bếp" heard as "mở đèn" (2026-12-06) was asked "Mở đèn nào?"; said to the kitchen's
 * speaker, "mở đèn", 開燈 and "turn on the light" now mean the kitchen's lights. A room said always wins:
 * only a name that's no particular light ("đèn", 燈, "the lights") is taken as the speaker's room.
 */
import { roomsOfDevices, speakerChoices } from '../system/voice-bridge';
import { parsePowerCommand } from './commands';
import { fold } from './fold';
import { parseNativeCommand, type NativeCommand } from './native-commands';

// "The light", in each language, with no room or name: what the speaker's room fills in.
const ANY_LIGHT = new Set([
  'light', 'lights', 'the light', 'the lights', 'lamp', 'lamps', 'the lamp', 'the lamps', 'a light', 'all the lights', 'all lights',
  'den', 'cai den', 'het den', 'đèn', 'cái đèn', 'hết đèn',
  '燈', '灯', '個燈', '个灯', '盞燈', '盏灯', '啲燈', '嗰盞燈', '那个灯', '這個燈', '这个灯',
].map((w) => fold(w)));

/** The room chosen for this speaker, if it's still a room some device is in. */
export function speakerRoom(speaker: unknown): string | null {
  if (typeof speaker !== 'string' || !speaker) return null;
  const room = speakerChoices()[speaker]?.room;
  if (typeof room !== 'string' || !room) return null;
  return roomsOfDevices().find((r) => r.toLowerCase() === room.toLowerCase()) ?? null;
}

export interface InRoom {
  /** The command for that room's lights, in English, as the rules read it. */
  text: string;
  /** As heard, in its own language, for saying the answer in it; null for English. */
  native: NativeCommand | null;
}

/**
 * "Mở đèn", 開燈, "turn off the lights": a command whose name is no particular light, as one for the room's
 * lights ("turn on Kitchen lights": its lights only, never its thermostat or speaker). Null for anything else.
 */
export function inRoom(text: string, room: string): InRoom | null {
  const native = parseNativeCommand(text);
  const english = native ? null : parsePowerCommand(text);
  const command = native ?? english;
  if (!command || !ANY_LIGHT.has(fold(command.name.trim()))) return null;
  const minutes = command.minutes ? ` for ${command.minutes} minutes` : '';
  return { text: `turn ${command.state ? 'on' : 'off'} ${room} lights${minutes}`, native };
}
