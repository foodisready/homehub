/**
 * The messages a voice speaker says on its own (docs/MESSAGE_CATALOG_PLAN.md, stage 4b), for the voice
 * bridge: with its settings from /internal/voice/config, and as the copy it's built with
 * (packages/voice-bridge/homehub_voice/messages.json, written by scripts/build-voice-messages.js; a test
 * fails while it's out of date). With each language's list words, which its templates need.
 */
import { createHash } from 'node:crypto';
import { CATALOG, type MessageId } from './catalog';
import { LANGS, packOf } from '../language/lang';
import { overrideOf } from './overrides';

/** What the bridge may say itself: its own lines, and its replies when HomeHub sends no words. */
export const VOICE_IDS = [
  'voice.not_understood', 'voice.nothing_heard', 'voice.no_homehub', 'voice.ask_on_off', 'voice.which',
  'voice.short.on', 'voice.short.off', 'voice.short.scene', 'voice.one_moment', 'voice.question_gone',
  'sos.raised', 'sos.nobody', 'sos.already', 'sos.on_it', 'sos.cancelled', 'sos.no_homehub',
  'reminder.answer.yes', 'reminder.answer.no', 'checkin.answer.yes', 'checkin.answer.no', 'movement.answer.yes', 'movement.answer.no',
  'power.on', 'power.off', 'power.timer', 'power.kept_off', 'power.protected', 'power.unreached',
  'power.which.aloud', 'scene.done', 'camera.pause.refused', 'confirm.ask.on', 'confirm.ask.off',
] as const satisfies readonly MessageId[];

export interface VoiceMessages {
  version: string;
  messages: Record<string, Record<string, string>>;
  lists: Record<string, { sep: string; and: string }>;
}

/** `own`: with the household's wording from Settings (for HomeHub's answer); the bridge's built-in copy has HomeHub's only. */
export function voiceMessages(own = true): VoiceMessages {
  const messages: VoiceMessages['messages'] = {};
  for (const id of VOICE_IDS) {
    const e = CATALOG[id] as Record<string, unknown>;
    messages[id] = Object.fromEntries(LANGS.map((l) => [l, String((own && !e['safety'] ? overrideOf(id, l) : undefined) ?? e[l])]));
  }
  const lists = Object.fromEntries(LANGS.map((l) => [l, { ...packOf(l).list }]));
  const version = createHash('sha256').update(JSON.stringify({ messages, lists })).digest('hex').slice(0, 12);
  return { version, messages, lists };
}
