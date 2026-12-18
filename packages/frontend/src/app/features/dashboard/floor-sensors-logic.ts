/** The alarm's doors and windows on the floor map (docs/FLOOR_MAP.md): plain logic, tested by Node. */

export interface AlarmSensorLike {
  id: string; name: string; kind: string; state: string; bypassed: boolean; lowBattery: boolean;
  changedAt: string | null; lastOpened?: string | null; opener?: number;
}
export interface SensorPinLike { sensorId: string; x: number; y: number }
export interface Mark {
  sensorId: string; x: number; y: number; name: string; kind: 'door' | 'window';
  open: boolean; bypassed: boolean; lowBattery: boolean; openMin: number | null; stale?: boolean;
}

/** The alarm's sensors that go on the map: doors and windows, not a garage door's opener (it has its own card). */
export function placeable<T extends AlarmSensorLike>(sensors: T[]): T[] {
  return sensors.filter((s) => (s.kind === 'door' || s.kind === 'window') && s.opener === undefined)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** "BSMT DOOR" → "Bsmt door", as the rooms are named: Alarm.com's names are often in capitals. */
export function sensorName(name: string): string {
  return name === name.toUpperCase() ? name.charAt(0) + name.slice(1).toLowerCase() : name;
}

/**
 * Each door and window placed on this floor with what the alarm says of it now. One that's gone from the alarm shows
 * only while editing (to take it off); how long one's been open counts from when it last opened.
 */
export function marksFor(pins: SensorPinLike[], sensors: AlarmSensorLike[], now: number, editing = false): Mark[] {
  const byId = new Map(sensors.map((s) => [s.id, s]));
  return pins.flatMap((p): Mark[] => {
    const s = byId.get(p.sensorId);
    if (!s) return editing ? [{ ...p, name: 'Not on the alarm now', kind: 'door', open: false, bypassed: false, lowBattery: false, openMin: null, stale: true }] : [];
    const open = s.state === 'open';
    const since = open ? Date.parse(s.lastOpened ?? s.changedAt ?? '') : NaN;
    return [{
      ...p, name: sensorName(s.name), kind: s.kind === 'window' ? 'window' : 'door', open, bypassed: s.bypassed, lowBattery: s.lowBattery,
      openMin: Number.isFinite(since) ? Math.max(0, Math.floor((now - since) / 60_000)) : null,
    }];
  });
}

/** The open ones of these, in words, for the map's hint: "Bsmt door and Kitchen window are open". */
export function openText(marks: Mark[]): string {
  const open = marks.filter((m) => m.open && !m.stale).map((m) => m.name);
  if (!open.length) return '';
  const names = open.length === 1 ? open[0] : `${open.slice(0, -1).join(', ')} and ${open.at(-1)}`;
  return `${names} ${open.length === 1 ? 'is' : 'are'} open`;
}
