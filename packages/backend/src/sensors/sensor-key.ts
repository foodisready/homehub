/**
 * An AuraFlow sensor's own key (2026-12-23, the security pass's one blocker before AuraFlow goes live).
 *
 * A board used to hold HomeHub's INTERNAL_API_KEY to post readings, and anyone on the Wi-Fi could load firmware that
 * read it back and so act as HomeHub's admin. Now each sensor has a key of its own that can only post its own readings
 * (POST /sensors/flow/readings, X-Sensor-Key), and that the board asks for before it takes new settings or firmware
 * (/config, /ota). A copy taken from a board does nothing else. Kept as written, like device logins, since HomeHub
 * sends it to the board's /ota; never shown in sensor lists, only when an admin asks for it.
 */
import { randomBytes } from 'node:crypto';
import { sameKey } from '../middleware/internal';

/** 32 random bytes, base64url: 43 characters, inside the board's 64. */
export function newSensorKey(): string {
  return randomBytes(32).toString('base64url');
}

/** The key given matches the sensor's, compared in constant time. False when the sensor has none. */
export function sensorKeyMatches(given: unknown, key: string | null): boolean {
  return !!key && sameKey(given, key);
}

/** Firmware 0.4.0-c and later keeps a key of its own ("0.3.0-c" doesn't); unknown versions are taken as not. */
export function firmwareKnowsSensorKey(version: string | null): boolean {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(version ?? '');
  if (!m) return false;
  const [maj, min] = [Number(m[1]), Number(m[2])];
  return maj > 0 || min >= 4;
}
