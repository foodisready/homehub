"""Recording someone saying a wake word through the speaker itself, to retrain the wake word with.

A wake word model learns best from the microphone it will listen with. A phone sounds different from the
Voice PE's microphones and their processing, and 喂老友記 recorded on a phone scored 0.15–0.30 on the speaker
when said for real (2026-12-15). So Settings → Voice control starts a recording session on a speaker: it beeps,
listens without a wake word, keeps what was said, beeps again, and so on, until enough are recorded, Stop is
pressed, or nobody speaks twice in a row.

What's kept is the speaker's second channel, the one its wake word engine listens to (the Voice PE's
`voice_assistant` sends it as data2: no automatic gain, 16x where micro_wake_word uses 4x), trimmed to the
speech. A speaker that sends only one channel has that kept instead, and the clip says so.

Clips stay on this computer until deleted from Settings, in a folder per wake word, named after who said it.
HomeHub downloads them as one zip, for the training notebook's "your own recordings" step.
"""
from __future__ import annotations

import io
import json
import logging
import re
import threading
import time
import wave
import zipfile
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from .false_wakes import _slug

log = logging.getLogger('homehub-voice')

RATE = 16000
BYTES_PER_SECOND = RATE * 2
MAX_CLIPS = 2000                 # about 120 MB at 2 s each; more are refused, not the oldest deleted
MAX_CLIP_S = 4.0                 # the wake word, with room around it
PAD_S = 0.25                     # kept before and after the speech
COUNTS = (10, 25, 50, 100)       # what Settings offers for one session
MAX_SESSION_S = 20 * 60
SILENT_TRIES = 2                 # nobody spoke this many times in a row: the session ends
INDEX = 'index.jsonl'
WHO_MAX = 30


def clean_who(who: object) -> str:
    """The name the clips are filed under: letters, digits, spaces and dashes, short. Empty if none."""
    if not isinstance(who, str):
        return ''
    return re.sub(r'\s+', ' ', re.sub(r'[^\w\s-]+', '', who)).strip()[:WHO_MAX]


def trim(pcm: bytes, speech_at: tuple[int, int] | None, pad_s: float = PAD_S) -> bytes:
    """The speech, with a little room around it, from byte offsets the endpointer found on the first
    channel (the two channels are sent together, so the offsets match), cut to MAX_CLIP_S."""
    if not pcm:
        return b''
    pad = int(pad_s * BYTES_PER_SECOND) // 2 * 2
    if speech_at:
        start, end = speech_at
        pcm = pcm[max(0, start - pad): end + pad]
    return pcm[:int(MAX_CLIP_S * BYTES_PER_SECOND)]


def peak(pcm: bytes) -> float:
    """The loudest sample, 0 to 1: a clip that's too quiet or clipped shows in Settings."""
    if len(pcm) < 2:
        return 0.0
    a = np.frombuffer(pcm[:len(pcm) // 2 * 2], dtype='<i2')
    return float(np.abs(a.astype(np.int32)).max()) / 32768.0


@dataclass
class Session:
    """One recording session: on which speaker, for which wake word, by whom, how many."""
    speaker: str
    wake: str
    who: str
    want: int
    started: float = field(default_factory=time.time)
    count: int = 0
    silent: int = 0
    # starting, listening, done, stopped, failed
    state: str = 'starting'
    message: str = ''
    stop_asked: bool = False
    ended: float | None = None

    def view(self) -> dict:
        return {'speaker': self.speaker, 'wake': self.wake, 'who': self.who, 'want': self.want, 'count': self.count,
                'state': self.state, 'message': self.message, 'started': int(self.started),
                'ended': int(self.ended) if self.ended else None}

    @property
    def active(self) -> bool:
        return self.state in ('starting', 'listening')

    def more(self) -> bool:
        """Whether to listen for another."""
        return (self.active and not self.stop_asked and self.count < self.want and self.silent < SILENT_TRIES
                and time.time() - self.started < MAX_SESSION_S)

    def finish(self, state: str | None = None, message: str = '') -> None:
        if not self.active:
            return
        if state is None:
            if self.stop_asked:
                state, message = 'stopped', message or 'Stopped.'
            elif self.count >= self.want:
                state = 'done'
            elif self.silent >= SILENT_TRIES:
                state, message = 'stopped', message or 'Nobody spoke after the beep twice in a row, so it stopped.'
            else:
                state, message = 'stopped', message or 'It ran for 20 minutes, so it stopped.'
        self.state, self.message, self.ended = state, message, time.time()


class WakeRecordings:
    """The clips kept, and the session recording now, if any (one at a time, on one speaker)."""

    def __init__(self, folder: str | Path) -> None:
        self.folder = Path(folder)
        self.lock = threading.Lock()
        self.session: Session | None = None

    # ── The session ─────────────────────────────────────────────

    def begin(self, speaker: str, wake: str, who: object, want: object) -> Session:
        """A new session, unless one is going. Raises ValueError with words for Settings."""
        if self.session and self.session.active:
            raise ValueError(f'{self.session.speaker} is already recording. Stop it first.')
        if not isinstance(wake, str) or not wake.strip() or len(wake) > 40:
            raise ValueError('Choose the wake word to record.')
        n = want if isinstance(want, int) and not isinstance(want, bool) and want in COUNTS else 50
        if len(self._entries()) + n > MAX_CLIPS:
            raise ValueError(f'{MAX_CLIPS} clips are kept already: download them and delete some first.')
        self.session = Session(speaker, wake.strip(), clean_who(who), n)
        log.info('recording %r on %s: %d clips%s', self.session.wake, speaker, n, f' by {self.session.who}' if self.session.who else '')
        return self.session

    def stop(self) -> bool:
        """Asks the session to stop after the clip it's listening for. Whether one was going."""
        s = self.session
        if not s or not s.active:
            return False
        s.stop_asked = True
        return True

    # ── The clips ───────────────────────────────────────────────

    def keep(self, s: Session, pcm: bytes, channel: str) -> Path | None:
        """One clip of the session, already trimmed. 16 kHz, 16-bit mono."""
        if not pcm:
            return None
        now = time.time()
        stamp = time.strftime('%Y%m%d-%H%M%S', time.localtime(now)) + f'-{int(now * 1000) % 1000:03d}'
        base = f'{_slug(s.who) if s.who else "someone"}-{stamp}'
        sub = _slug(s.wake)
        try:
            with self.lock:
                (self.folder / sub).mkdir(parents=True, exist_ok=True)
                # Two clips in the same millisecond (2026-12-16, a test on a fast computer): the second gets -2, not the first's file.
                n, name = 1, f'{base}.wav'
                while (self.folder / sub / name).exists():
                    n += 1
                    name = f'{base}-{n}.wav'
                path = self.folder / sub / name
                with wave.open(str(path), 'wb') as w:
                    w.setnchannels(1)
                    w.setsampwidth(2)
                    w.setframerate(RATE)
                    w.writeframes(pcm)
                with open(self.folder / INDEX, 'a', encoding='utf-8') as f:
                    f.write(json.dumps({'at': int(now), 'file': f'{sub}/{name}', 'wake': s.wake, 'who': s.who,
                                        'speaker': s.speaker, 'channel': channel,
                                        'seconds': round(len(pcm) / BYTES_PER_SECOND, 2), 'peak': round(peak(pcm), 3)},
                                       ensure_ascii=False) + '\n')
        except OSError as e:
            log.warning('a wake word recording couldn\'t be kept: %s', e)
            return None
        return path

    def _entries(self) -> list[dict]:
        try:
            lines = (self.folder / INDEX).read_text(encoding='utf-8').splitlines()
        except OSError:
            return []
        out = []
        for line in lines:
            try:
                e = json.loads(line)
            except json.JSONDecodeError:
                continue
            if isinstance(e, dict) and isinstance(e.get('file'), str) and (self.folder / e['file']).is_file():
                out.append(e)
        return out

    def _write(self, entries: list[dict]) -> None:
        tmp = self.folder / f'{INDEX}.tmp'
        tmp.write_text(''.join(json.dumps(e, ensure_ascii=False) + '\n' for e in entries), encoding='utf-8')
        tmp.replace(self.folder / INDEX)

    def _known(self, file: str) -> Path | None:
        """The clip by its name in the index, or None: only clips kept here are ever read or deleted."""
        if not isinstance(file, str) or not any(e['file'] == file for e in self._entries()):
            return None
        path = (self.folder / file).resolve()
        return path if path.is_file() and self.folder.resolve() in path.parents else None

    def read(self, file: str) -> bytes | None:
        path = self._known(file)
        return path.read_bytes() if path else None

    def delete(self, file: str) -> bool:
        with self.lock:
            path = self._known(file)
            if not path:
                return False
            path.unlink(missing_ok=True)
            self._write([e for e in self._entries() if e['file'] != file])
        return True

    def clear(self) -> int:
        with self.lock:
            n = 0
            if self.folder.is_dir():
                for f in self.folder.rglob('*.wav'):
                    f.unlink(missing_ok=True)
                    n += 1
                (self.folder / INDEX).unlink(missing_ok=True)
                for d in sorted((p for p in self.folder.iterdir() if p.is_dir()), reverse=True):
                    try:
                        d.rmdir()
                    except OSError:
                        pass
        return n

    def summary(self, recent: int = 50) -> dict:
        """For Settings: the session, if any, and the clips per wake word and person, newest first."""
        entries = self._entries()
        per: dict[str, dict[str, int]] = {}
        for e in entries:
            w = per.setdefault(str(e.get('wake') or ''), {})
            w[str(e.get('who') or '')] = w.get(str(e.get('who') or ''), 0) + 1
        return {'count': len(entries), 'wakeWords': per, 'counts': list(COUNTS),
                'session': self.session.view() if self.session else None,
                'recent': [{k: e.get(k) for k in ('file', 'at', 'wake', 'who', 'seconds', 'peak')} for e in reversed(entries[-recent:])]}

    def zip(self) -> bytes:
        entries = self._entries()
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
            for e in entries:
                z.write(self.folder / e['file'], e['file'])
            rows = ['file,wake word,who,when,speaker,channel,seconds,peak']
            for e in entries:
                when = time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(e.get('at', 0)))
                cells = [e['file'], str(e.get('wake') or ''), str(e.get('who') or ''), when, str(e.get('speaker') or ''),
                         str(e.get('channel') or ''), str(e.get('seconds') or ''), str(e.get('peak') or '')]
                rows.append(','.join('"' + c.replace('"', '""') + '"' for c in cells))
            z.writestr('wake-recordings.csv', '﻿' + '\n'.join(rows) + '\n')
            z.writestr('README.txt', README)
        return buf.getvalue()


README = """Wake word recordings from HomeHub's voice speakers
=================================================

Each WAV is someone saying a wake word to a speaker, recorded by the speaker itself in Settings →
Voice control → Record a wake word. One folder per wake word; each file starts with who said it.
wake-recordings.csv lists them.

For retraining: in the training notebook, put that wake word's folder in /content/my_recordings
(the "your own recordings" step). The notebook keeps some of them back to test the new model with.
Listen to a few first and delete any where the wake word was cut off or someone talked over it.

They're from the microphone channel the speaker's wake word engine listens to ("wake" in the
csv's channel column), at 16 kHz, 16-bit, mono, four times louder than the engine hears it.

These are recordings of your family's voices: delete them once the training is done.
"""
