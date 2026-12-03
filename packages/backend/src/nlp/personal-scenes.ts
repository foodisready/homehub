import { getDb } from '../db';
import type { NamedScene } from './find-device';

/**
 * A person's own version of a house scene: when Brenden says "good night" through his own Siri or
 * in Chat, HomeHub runs "Brenden good night" (his lamps) instead of the house's Good night (every
 * lamp, sleep music, the alarm armed Stay).
 *
 * - Only where HomeHub knows who's asking: their Siri key, or their Chat login. The kitchen voice
 *   speaker can't tell voices apart, so it runs the house scene, as does anyone without one.
 * - Tapping a scene runs the scene tapped.
 * - One step only: a person's scene is never swapped again.
 * - Set by an admin (Settings → People), since a swap decides what someone's words do.
 *
 * Kept on users.personal_scenes as JSON: { "<house scene id>": <their scene id> }.
 */

export class PersonalSceneError extends Error {}

export interface PersonalScene { sceneId: number; runSceneId: number }

/** At most this many swaps a person. */
const MAX = 10;

export function personalScenesOf(raw: unknown): PersonalScene[] {
  try {
    const v = JSON.parse(String(raw ?? '{}'));
    if (!v || typeof v !== 'object' || Array.isArray(v)) return [];
    return Object.entries(v)
      .map(([k, run]) => ({ sceneId: Number(k), runSceneId: Number(run) }))
      .filter((p) => Number.isInteger(p.sceneId) && p.sceneId > 0 && Number.isInteger(p.runSceneId) && p.runSceneId > 0);
  } catch {
    return [];
  }
}

/** The scene this person runs instead of `sceneId`, if they have one and it still exists. */
export function personalSceneFor(userId: number | null | undefined, sceneId: number): NamedScene | null {
  if (!userId) return null;
  const row = getDb().prepare('SELECT personal_scenes FROM users WHERE id = ?').get(userId) as { personal_scenes: string | null } | undefined;
  const swap = personalScenesOf(row?.personal_scenes).find((p) => p.sceneId === sceneId);
  if (!swap) return null;
  return (getDb().prepare('SELECT id, name FROM scenes WHERE id = ?').get(swap.runSceneId) as NamedScene | undefined) ?? null;
}

/** Saves a person's swaps, replacing what they had. Answers with what's saved. */
export function setPersonalScenes(userId: number, given: unknown): PersonalScene[] {
  if (!Array.isArray(given)) throw new PersonalSceneError('personalScenes must be a list of { sceneId, runSceneId }');
  if (given.length > MAX) throw new PersonalSceneError(`At most ${MAX}.`);
  const exists = getDb().prepare('SELECT 1 FROM scenes WHERE id = ?');
  const map = new Map<number, number>();
  for (const g of given) {
    const sceneId = Number((g as PersonalScene)?.sceneId);
    const runSceneId = Number((g as PersonalScene)?.runSceneId);
    if (!Number.isInteger(sceneId) || !Number.isInteger(runSceneId) || !exists.get(sceneId) || !exists.get(runSceneId)) {
      throw new PersonalSceneError('Choose scenes from the list.');
    }
    if (sceneId === runSceneId) throw new PersonalSceneError('Choose a different scene to run instead.');
    if (map.has(sceneId)) throw new PersonalSceneError('Each scene can be swapped once.');
    map.set(sceneId, runSceneId);
  }
  const json = map.size ? JSON.stringify(Object.fromEntries(map)) : null;
  getDb().prepare('UPDATE users SET personal_scenes = ? WHERE id = ?').run(json, userId);
  return [...map].map(([sceneId, runSceneId]) => ({ sceneId, runSceneId }));
}
