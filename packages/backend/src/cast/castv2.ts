/**
 * Just enough of Google Cast to say a page on a Google Home, Nest Mini or Nest Hub: the speaker plays the same
 * spoken clip a Sonos does (the voice bridge's /speech URL), then goes back to being idle. No package: Cast is
 * protobuf messages over TLS on port 8009, and a page needs six of them.
 *
 * A speaker already playing something (Spotify, YouTube Music, a radio) isn't interrupted: Cast can't put that
 * back afterwards, so it's left out and the page says so.
 */
import tls from 'node:tls';
import type { Duplex } from 'node:stream';

const NS = {
  connection: 'urn:x-cast:com.google.cast.tp.connection',
  heartbeat: 'urn:x-cast:com.google.cast.tp.heartbeat',
  receiver: 'urn:x-cast:com.google.cast.receiver',
  media: 'urn:x-cast:com.google.cast.media',
};
/** Google's Default Media Receiver: plays a URL. */
const MEDIA_APP = 'CC1AD845';
const SENDER = 'sender-homehub';
/** The largest Cast message taken. */
const MAX_FRAME = 64 * 1024;

// ── CastMessage, as protobuf: protocol_version 1, source_id 2, destination_id 3, namespace 4, payload_type 5, payload_utf8 6 ──

function varint(n: number): number[] {
  const out: number[] = [];
  do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; out.push(b); } while (n);
  return out;
}

export function encodeMessage(source: string, destination: string, namespace: string, payload: object): Buffer {
  const str = (field: number, s: string) => { const b = Buffer.from(s, 'utf8'); return Buffer.concat([Buffer.from([(field << 3) | 2, ...varint(b.length)]), b]); };
  const body = Buffer.concat([
    Buffer.from([0x08, 0x00]), str(2, source), str(3, destination), str(4, namespace), Buffer.from([0x28, 0x00]), str(6, JSON.stringify(payload)),
  ]);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(body.length);
  return Buffer.concat([len, body]);
}

export interface CastMessage { source: string; destination: string; namespace: string; payload: Record<string, any> }

export function decodeMessage(body: Buffer): CastMessage {
  const out: Record<number, string> = {};
  let i = 0;
  const readVarint = () => { let n = 0, shift = 0, b: number; do { b = body[i++]; n |= (b & 0x7f) << shift; shift += 7; } while (b & 0x80 && i < body.length); return n >>> 0; };
  while (i < body.length) {
    const tag = readVarint();
    const field = tag >>> 3, wire = tag & 7;
    if (wire === 0) readVarint();
    else if (wire === 2) { const n = readVarint(); out[field] = body.subarray(i, i + n).toString('utf8'); i += n; }
    else break;
  }
  let payload: Record<string, any> = {};
  try { payload = JSON.parse(out[6] ?? '{}'); } catch { /* a binary payload: not ours */ }
  return { source: out[2] ?? '', destination: out[3] ?? '', namespace: out[4] ?? '', payload };
}

// ── A connection ──

export type Connector = (host: string, port: number) => Duplex;
/**
 * Cast speakers carry device certificates from Google's own Cast authority, not a certificate for their address, so
 * it can't be checked as a website's is (every Cast sender, such as Home Assistant's, does the same). The link is
 * still encrypted, and nothing secret goes over it: only the page's clip address and title.
 */
export const tlsConnector: Connector = (host, port) => tls.connect({ host, port, rejectUnauthorized: false });

export class CastError extends Error {}

const CLOSED: CastMessage = { source: '', destination: '', namespace: 'closed', payload: {} };

class Conn {
  private buf = Buffer.alloc(0);
  private nextId = 1;
  private waiting: { test: (m: CastMessage) => boolean; done: (m: CastMessage) => void }[] = [];
  private closed = false;
  private readonly connected = new Set<string>();

  constructor(private readonly sock: Duplex) {
    sock.on('data', (d: Buffer) => this.take(d));
    sock.on('error', () => this.close());
    sock.on('close', () => this.close());
  }

  private take(d: Buffer): void {
    this.buf = Buffer.concat([this.buf, d]);
    while (this.buf.length >= 4) {
      const n = this.buf.readUInt32BE(0);
      // A Cast message is a few hundred bytes: one claiming more isn't a speaker talking (security review, 2026-12-12).
      if (n > MAX_FRAME || this.buf.length > MAX_FRAME + 4) { this.close(); return; }
      if (this.buf.length < 4 + n) break;
      const m = decodeMessage(this.buf.subarray(4, 4 + n));
      this.buf = this.buf.subarray(4 + n);
      if (m.namespace === NS.heartbeat && m.payload['type'] === 'PING') { this.send(m.source || 'receiver-0', NS.heartbeat, { type: 'PONG' }); continue; }
      const w = this.waiting.find((x) => x.test(m));
      if (w) { this.waiting = this.waiting.filter((x) => x !== w); w.done(m); }
    }
  }

  send(destination: string, namespace: string, payload: object): void {
    if (this.closed) return;
    if (!this.connected.has(destination)) {
      this.connected.add(destination);
      this.sock.write(encodeMessage(SENDER, destination, NS.connection, { type: 'CONNECT' }));
    }
    this.sock.write(encodeMessage(SENDER, destination, namespace, payload));
  }

  /** Sends a request and waits for its answer (same requestId), or for a message `test` picks. */
  request(destination: string, namespace: string, payload: Record<string, unknown>, ms: number, test?: (m: CastMessage) => boolean): Promise<CastMessage> {
    const requestId = this.nextId++;
    const p = this.wait(test ?? ((m) => m.payload['requestId'] === requestId), ms);
    this.send(destination, namespace, { ...payload, requestId });
    return p;
  }

  /** Waits for a message `test` picks; the connection closing rejects, unless `orClosed`. */
  wait(test: (m: CastMessage) => boolean, ms: number, orClosed = false): Promise<CastMessage> {
    return new Promise((resolve, reject) => {
      if (this.closed) { if (orClosed) resolve(CLOSED); else reject(new CastError('the speaker closed the connection')); return; }
      const entry = { test, done: (m: CastMessage) => { clearTimeout(t); if (m === CLOSED && !orClosed) reject(new CastError('the speaker closed the connection')); else resolve(m); } };
      const t = setTimeout(() => { this.waiting = this.waiting.filter((x) => x !== entry); reject(new CastError('the speaker didn’t answer')); }, ms);
      this.waiting.push(entry);
    });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const w of this.waiting) w.done(CLOSED);
    this.waiting = [];
    try { this.sock.end(); this.sock.destroy(); } catch { /* gone */ }
  }
}

export type CastResult = 'said' | 'busy';

/**
 * Plays the clip at `url` on the Cast speaker at host:port, at volume 30 or more, waits for it to finish (at most
 * `seconds` + 15 s), then stops and puts the volume back. 'busy' when it was playing something, left alone.
 */
export async function sayOnCast(host: string, port: number, url: string, seconds: number, title: string,
  opts: { connect?: Connector; minVolume?: number; stepMs?: number } = {}): Promise<CastResult> {
  const step = opts.stepMs ?? 8_000;
  const sock = (opts.connect ?? tlsConnector)(host, port);
  const c = new Conn(sock);
  try {
    const status = (await c.request('receiver-0', NS.receiver, { type: 'GET_STATUS' }, step)).payload['status'] ?? {};
    const apps: { appId?: string; isIdleScreen?: boolean }[] = status.applications ?? [];
    if (apps.some((a) => !a.isIdleScreen)) return 'busy';
    const vol: { level?: number; muted?: boolean } = status.volume ?? {};
    const min = opts.minVolume ?? 0.3;
    const raised = typeof vol.level === 'number' && (vol.level < min || vol.muted === true);
    if (raised) await c.request('receiver-0', NS.receiver, { type: 'SET_VOLUME', volume: { level: Math.max(min, vol.level ?? 0), muted: false } }, step).catch(() => null);

    const launched = await c.request('receiver-0', NS.receiver, { type: 'LAUNCH', appId: MEDIA_APP }, step * 2,
      (m) => m.payload['type'] === 'RECEIVER_STATUS' && (m.payload['status']?.applications ?? []).some((a: { appId?: string; transportId?: string }) => a.appId === MEDIA_APP && a.transportId));
    const app = (launched.payload['status'].applications as { appId: string; transportId: string; sessionId: string }[]).find((a) => a.appId === MEDIA_APP)!;
    try {
      const loaded = await c.request(app.transportId, NS.media, {
        type: 'LOAD', autoplay: true,
        media: { contentId: url, contentType: /\.flac(\?|$)/i.test(url) ? 'audio/flac' : 'audio/wav', streamType: 'BUFFERED', metadata: { metadataType: 0, title } },
      }, step * 2, (m) => m.namespace === NS.media && ((m.payload['type'] === 'MEDIA_STATUS' && (m.payload['status'] ?? []).length > 0) || /^(?:LOAD_FAILED|LOAD_CANCELLED|INVALID_REQUEST)$/.test(m.payload['type'])));
      if (loaded.payload['type'] !== 'MEDIA_STATUS') throw new CastError('the speaker couldn’t play the message');
      // Played to the end, or failed: either way it's over.
      await c.wait((m) => m.namespace === NS.media && (m.payload['status'] ?? []).some((st: { playerState?: string; idleReason?: string }) => st.playerState === 'IDLE' && !!st.idleReason),
        Math.min(90_000, Math.max(5, seconds) * 1000 + 15_000), true).catch(() => null);
    } finally {
      await c.request('receiver-0', NS.receiver, { type: 'STOP', sessionId: app.sessionId }, step).catch(() => null);
      if (raised) await c.request('receiver-0', NS.receiver, { type: 'SET_VOLUME', volume: { level: vol.level, muted: vol.muted ?? false } }, step).catch(() => null);
    }
    return 'said';
  } finally {
    c.close();
  }
}

/** Whether a Cast speaker is playing something now (true), idle (false), or didn't answer (null). Quick: for Chat's answer. */
export async function castBusy(host: string, port: number, opts: { connect?: Connector; ms?: number } = {}): Promise<boolean | null> {
  const c = new Conn((opts.connect ?? tlsConnector)(host, port));
  try {
    const status = (await c.request('receiver-0', NS.receiver, { type: 'GET_STATUS' }, opts.ms ?? 1_500)).payload['status'] ?? {};
    return ((status.applications ?? []) as { isIdleScreen?: boolean }[]).some((a) => !a.isIdleScreen);
  } catch {
    return null;
  } finally {
    c.close();
  }
}
