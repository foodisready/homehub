import { logger } from '../logger';
import { currentActivity } from '../activity/activity';
import { AlarmCommandError, alarmView, arm } from './alarmcom';

/**
 * A scene that arms the alarm ("Good night" arming Stay). The rules, agreed with the family:
 *
 * - Stay, however the scene is run: tapped in the app, Chat, the voice speaker or Siri.
 * - Away only when the scene is tapped in the app: by voice, Chat or Siri the alarm is left as it is.
 * - Never disarms, and leaves an alarm that's already armed (or arming) as it is.
 * - Never arms over an open door or window: it says which, and the alarm stays disarmed.
 * - Never for the AI assistant server, however it gets to the scene.
 *
 * Only an admin can make a scene arm the alarm (editing scenes is admin only).
 */

export type SceneAlarm = 'stay' | 'away';
export const isSceneAlarm = (v: unknown): v is SceneAlarm => v === 'stay' || v === 'away';
export const sceneAlarmOf = (v: unknown): SceneAlarm | null => (isSceneAlarm(v) ? v : null);

/** How long a scene waits for Alarm.com before saying the alarm is arming anyway. */
const WAIT_MS = Number(process.env.SCENE_ALARM_WAIT_MS) || 6_000;

const MODE: Record<SceneAlarm, string> = { stay: 'Stay', away: 'Away' };
const ARMED: Record<string, string> = { 'armed-stay': 'Stay', 'armed-away': 'Away', 'armed-night': 'Night' };

const names = (list: string[]) =>
  list.length <= 1 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;

export interface SceneArmResult {
  /** The alarm is armed or arming (now or already). */
  armed: boolean;
  /** One sentence for whoever ran the scene. */
  said: string;
}

/**
 * Arms the alarm for a scene, by the rules above. `tapped`: the scene was run by a person tapping
 * it in the app. Null when the scene doesn't arm the alarm.
 */
export async function armForScene(
  sceneName: string,
  mode: SceneAlarm | null,
  how: { tapped: boolean; userName: string | null },
): Promise<SceneArmResult | null> {
  if (!mode) return null;
  if (currentActivity().fromAssistant) {
    return { armed: false, said: 'The alarm is armed by people, not the assistant, so I left it as it is.' };
  }
  if (mode === 'away' && !how.tapped) {
    return { armed: false, said: `I didn't arm the alarm: ${sceneName} arms Away only when it's tapped in the app.` };
  }

  const view = alarmView();
  if (view.connection === 'signed-out') {
    return { armed: false, said: "I didn't arm the alarm: HomeHub isn't signed in to Alarm.com." };
  }
  const p = view.partitions.length === 1 ? view.partitions[0] : null;
  if (p?.pending) {
    return p.pending === 'disarmed'
      ? { armed: false, said: "I didn't arm the alarm: it's being disarmed right now." }
      : { armed: true, said: `The alarm is already arming ${ARMED[p.pending] ?? ''}.`.replace(' .', '.') };
  }
  if (p && ARMED[p.state]) return { armed: true, said: `The alarm is already armed ${ARMED[p.state]}.` };
  if (p && p.state !== 'disarmed') return { armed: false, said: "I didn't arm the alarm: I can't tell whether it's armed right now." };

  const by = how.userName ? `${how.userName} (scene ${sceneName})` : `scene ${sceneName}`;
  const arming = arm(mode, { userName: by });
  arming.catch(() => {});   // a late failure is noted in the alarm's history by alarmcom
  try {
    await Promise.race([arming, new Promise((r) => setTimeout(r, WAIT_MS).unref())]);
    logger.info({ scene: sceneName, mode, byPerson: how.userName !== null, tapped: how.tapped }, 'Scene armed the alarm');
    return { armed: true, said: `Arming the alarm: ${MODE[mode]}.` };
  } catch (err) {
    if (err instanceof AlarmCommandError) {
      const open = Array.isArray(err.extra['open']) ? (err.extra['open'] as string[]) : [];
      if (open.length) {
        return { armed: false, said: `I didn't arm the alarm: ${names(open)} ${open.length === 1 ? 'is' : 'are'} open.` };
      }
      return { armed: false, said: `I didn't arm the alarm. ${err.message}` };
    }
    logger.warn({ scene: sceneName, reason: (err as Error)?.message }, 'Scene could not arm the alarm');
    return { armed: false, said: "I didn't arm the alarm: Alarm.com didn't answer." };
  }
}
