import type { LastChange } from '../activity/activity-text';
import type { VacuumRoom, VacuumStatus } from '../vacuum';

export interface AutoOff {
  /** null while a motion rule waits for the room to empty */
  at: string | null;
  cause: 'timer' | 'motion' | 'schedule';
  detail: string | null;
  afterMinutes?: number;
}

export interface Device {
  id: number;
  alias: string;
  ip: string;
  model: string | null;
  hasEmeter: boolean;
  icon: string | null;
  state: boolean;
  wattage: number | null;
  online: boolean;
  /** On, but drawing no power: a wall switch past HomeHub's may be off. */
  noPower?: boolean;
  overrideState: boolean | null;
  overrideUntil: string | null;   // ISO datetime string, null = no active override
  driverType:   string;
  /** Passwords and keys stay on HomeHub; driverConfig has them removed. */
  driverConfig: Record<string, unknown> | null;
  /** Which secrets are saved, as paths into driverConfig, e.g. "auth.pass". */
  savedSecrets?: string[];
  /** The latest on/off change and its cause, from Activity. */
  lastChange?: LastChange | null;
  /** When it will next turn itself off, and why. */
  autoOff?: AutoOff | null;
  nicknames:    string[];
  room:         string | null;
  isProtected:  boolean;
  /** Its kind, and the times its tile offers in minutes, from HomeHub's device kinds table (backend devices/kinds.ts). */
  kind?:        string;
  timers?:      { on: number[]; off: number[] };
  /** A robot vacuum's status; null while HomeHub isn't connected to it. */
  vacuum?: VacuumStatus | null;
  /** Its rooms, learned from jobs run once; unnamed ones wait for a name. */
  vacuumRooms?: VacuumRoom[];
  /** What it draws when on, for energy estimates. `excluded` says why it isn't counted at all. */
  power?: {
    excluded: 'camera' | 'garage door' | 'vacuum' | 'valve' | 'thermostat' | 'speaker' | null;
    watts: number | null;
    method: 'set' | 'measured' | 'typical' | 'none';
    label: string | null;
    rough: boolean;
    /** What a person set, or null. */
    set: number | null;
  };
}
