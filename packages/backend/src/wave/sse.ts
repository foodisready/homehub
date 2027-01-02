/**
 * Reads a server-sent events stream (text/event-stream) as it arrives: the ESPHome web server's
 * /events, which the wave sensor uses to say each gesture. Chunks can split a line or an event
 * anywhere, so what's left over is kept for the next chunk.
 */
export interface SseEvent { event: string; data: string }

/**
 * The most one event may hold. A sensor's events are well under 1 KB; anything at that address that
 * sends more (an endless line, say) is refused rather than kept in memory.
 */
export const MAX_EVENT_BYTES = 64 * 1024;

export class SseTooLongError extends Error {
  constructor() { super(`An event from the sensor was over ${MAX_EVENT_BYTES} bytes`); }
}

export class SseReader {
  private buffer = '';
  private event = '';
  private data: string[] = [];
  private dataLength = 0;

  /** Takes the next chunk and returns the events it completed. Throws SseTooLongError past MAX_EVENT_BYTES. */
  push(chunk: string): SseEvent[] {
    this.buffer += chunk;
    const out: SseEvent[] = [];
    let nl: number;
    while ((nl = this.buffer.search(/\r\n|\r|\n/)) >= 0) {
      const line = this.buffer.slice(0, nl);
      this.buffer = this.buffer.slice(nl + (this.buffer.startsWith('\r\n', nl) ? 2 : 1));
      if (line === '') {
        if (this.data.length) out.push({ event: this.event || 'message', data: this.data.join('\n') });
        this.event = '';
        this.data = [];
        this.dataLength = 0;
        continue;
      }
      if (line.startsWith(':')) continue;
      const colon = line.indexOf(':');
      const field = colon < 0 ? line : line.slice(0, colon);
      const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
      if (field === 'event') this.event = value;
      else if (field === 'data') {
        this.data.push(value);
        this.dataLength += value.length + 1;
        if (this.dataLength > MAX_EVENT_BYTES) throw new SseTooLongError();
      }
    }
    // A line still arriving.
    if (this.buffer.length > MAX_EVENT_BYTES) throw new SseTooLongError();
    return out;
  }
}

/** push: a hand toward the sensor and back, from the time-of-flight sensor (homehub-wave-tof.yaml, 2027-01-02); the first sensor never says it. */
export const GESTURES = ['swipe_right', 'swipe_left', 'hold', 'push'] as const;
export type Gesture = typeof GESTURES[number];
export const isGesture = (g: unknown): g is Gesture => (GESTURES as readonly unknown[]).includes(g);

/**
 * The gesture in one event from the sensor, or null. Gestures come as `state` events of the
 * "Gesture" event entity with an `event_type`; the first one after connecting describes the
 * entity and has none.
 */
export function gestureOf(e: SseEvent): Gesture | null {
  if (e.event !== 'state') return null;
  try {
    const d = JSON.parse(e.data) as { id?: unknown; domain?: unknown; event_type?: unknown };
    if (d.domain !== 'event' && !(typeof d.id === 'string' && d.id.startsWith('event'))) return null;
    return isGesture(d.event_type) ? d.event_type : null;
  } catch {
    return null;
  }
}
