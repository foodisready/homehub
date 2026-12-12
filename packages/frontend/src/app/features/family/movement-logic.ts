/**
 * Tai chi and seated stretches on the Family page (movement.component.ts): the routines as the backend gives them
 * (GET /api/family/movement, from family/movement/routines.ts), the player's steps and its own words, in English,
 * Cantonese, Mandarin and Vietnamese.
 */
import type { RecipeLang } from '../shopping/recipe-logic';

export type Lang = RecipeLang;
export interface Words { en: string; yue: string; zh: string; vi: string }
export interface MoveInfo { id: string; name: Words; cue: Words; seconds: number; pose: string; balance?: true }
export interface Routine { id: string; name: Words; about: Words; seated: boolean; moves: MoveInfo[]; start: Words; end: Words; minutes: number }
export interface MovementData { routines: Routine[]; speakers: string[]; now: { routine: string; step: number; startedAt: number; speaker: string | null } | null }

/** One screen of the player: the start, each move, the end. */
export interface Step { kind: 'start' | 'move' | 'end'; text: Words; seconds: number; move?: MoveInfo; n?: number }

/** How long the start and end are shown before going on by themselves. */
export const START_SECONDS = 10;

export function stepsOf(r: Routine): Step[] {
  return [
    { kind: 'start', text: r.start, seconds: START_SECONDS },
    ...r.moves.map((m, i) => ({ kind: 'move' as const, text: m.cue, seconds: m.seconds, move: m, n: i + 1 })),
    { kind: 'end', text: r.end, seconds: 0 },
  ];
}

/** The still pose for the start and end screens. */
export function poseOf(r: Routine, s: Step): string {
  if (s.move) return s.move.pose;
  return r.seated ? 'seated-breathing' : s.kind === 'start' ? 'commencing' : 'closing';
}

const UI = {
  title: { en: 'Tai chi and stretches', yue: '太極同伸展', zh: '太极和伸展', vi: 'Thái cực và giãn cơ' },
  follow: { en: 'Follow along', yue: '跟住做', zh: '跟着做', vi: 'Tập theo' },
  minutes: { en: '{n} min', yue: '{n}分鐘', zh: '{n}分钟', vi: '{n} phút' },
  moves: { en: '{n} moves', yue: '{n}式', zh: '{n}式', vi: '{n} động tác' },
  seated: { en: 'Seated', yue: '坐住做', zh: '坐着做', vi: 'Ngồi' },
  standing: { en: 'Standing', yue: '企住做', zh: '站着做', vi: 'Đứng' },
  sayOn: { en: 'Have a speaker lead it', yue: '叫喇叭帶住做', zh: '让音箱带着做', vi: 'Để loa hướng dẫn' },
  start: { en: 'Start', yue: '開始', zh: '开始', vi: 'Bắt đầu' },
  stop: { en: 'Stop', yue: '停', zh: '停', vi: 'Dừng' },
  saying: { en: 'Being led on {speaker}', yue: '{speaker}帶緊做', zh: '{speaker}正在带着做', vi: '{speaker} đang hướng dẫn' },
  noSpeaker: { en: 'No voice speaker is connected to lead it.', yue: '冇語音喇叭連接到，帶唔到。', zh: '没有连接语音音箱，无法带着做。', vi: 'Không có loa nào được kết nối để hướng dẫn.' },
  moveOf: { en: 'Move {n} of {of}', yue: '第{n}式，共{of}式', zh: '第{n}式，共{of}式', vi: 'Động tác {n}/{of}' },
  getReady: { en: 'Get ready', yue: '準備', zh: '准备', vi: 'Chuẩn bị' },
  done: { en: 'Done', yue: '完成', zh: '完成', vi: 'Xong' },
  next: { en: 'Next', yue: '下一式', zh: '下一式', vi: 'Tiếp' },
  back: { en: 'Back', yue: '上一式', zh: '上一式', vi: 'Lùi' },
  pause: { en: 'Pause', yue: '暫停', zh: '暂停', vi: 'Tạm dừng' },
  play: { en: 'Go on', yue: '繼續', zh: '继续', vi: 'Tiếp tục' },
  again: { en: 'Start again', yue: '再做一次', zh: '再做一次', vi: 'Tập lại' },
  close: { en: 'Close', yue: '關閉', zh: '关闭', vi: 'Đóng' },
  chair: { en: 'Hold a chair', yue: '扶住張櫈', zh: '扶着椅子', vi: 'Vịn ghế' },
  upNext: { en: 'Up next', yue: '下一式', zh: '下一式', vi: 'Tiếp theo' },
  sound: { en: 'Read aloud', yue: '讀出嚟', zh: '朗读', vi: 'Đọc to' },
  breaths: { en: 'Breathing cues', yue: '呼吸提示', zh: '呼吸提示', vi: 'Nhắc hít thở' },
  breatheIn: { en: 'Breathe in.', yue: '吸氣。', zh: '吸气。', vi: 'Hít vào.' },
  breatheOut: { en: 'Breathe out.', yue: '呼氣。', zh: '呼气。', vi: 'Thở ra.' },
  listen: { en: 'Listen…', yue: '聽住…', zh: '听着…', vi: 'Nghe…' },
  safety: {
    en: 'Move slowly and only as far as is comfortable. Stop if anything hurts or you feel dizzy.',
    yue: '慢慢做，做到舒服就得。有咩痛或者頭暈就停。',
    zh: '慢慢做，做到舒服就好。有任何疼痛或头晕就停下。',
    vi: 'Tập chậm và chỉ trong mức thoải mái. Dừng lại nếu đau hoặc chóng mặt.',
  },
} satisfies Record<string, Words>;

export type UiWord = keyof typeof UI;

export function ui(word: UiWord, lang: Lang, values: Record<string, string | number> = {}): string {
  return UI[word][lang].replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ''));
}

/** "0:45". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
