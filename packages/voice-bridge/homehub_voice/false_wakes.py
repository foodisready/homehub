"""Keeping what a speaker heard when it woke and nothing came of it, to retrain the wake word.

Off until an administrator chooses how many days to keep them in HomeHub's Settings → Voice control
(`falseWakeDays` in /internal/voice/config). Then each wake that ended with no command done (talk, a
filler sound, nothing like a command, a miss) is saved as a WAV, in a folder per wake word, on this
computer only, and deleted once older than that. Real commands, and listening again after a question,
are never kept. Choosing Off deletes them all.

HomeHub downloads them as one zip (GET /false-wakes.zip on the recording server), for the training
notebook's "not the wake word" step.

The speaker sends sound only once its wake word has fired, so a clip holds what was said straight
after the trigger, not always the trigger itself.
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
from pathlib import Path

log = logging.getLogger('homehub-voice')

RATE = 16000
MAX_S = 10.0              # a clip is cut here: a TV can fill a whole listen
MAX_CLIPS = 2000          # about 600 MB at 10 s each; the oldest go first
DAYS = (0, 7, 14, 30)     # what Settings offers; 0 is off
INDEX = 'index.jsonl'


def _slug(wake: str) -> str:
    """A folder name for a wake word: 老友 stays 老友, "Xin Chào" becomes xin-chào."""
    s = re.sub(r'[\s/\\:*?"<>|]+', '-', (wake or 'no-wake-word').strip().lower()).strip('-.')
    return s[:40] or 'no-wake-word'


class FalseWakes:
    def __init__(self, folder: str | Path, days: int = 0) -> None:
        self.folder = Path(folder)
        self.days = 0
        self.lock = threading.Lock()
        self.set_days(days)

    def set_days(self, days: object) -> None:
        """Days to keep clips, from HomeHub: anything else is off. Off deletes what's kept."""
        days = days if isinstance(days, int) and not isinstance(days, bool) and days in DAYS else 0
        if days == self.days:
            return
        was, self.days = self.days, days
        if days:
            log.info('keeping false wakes for %d days, to retrain the wake words', days)
            self.prune()
        elif was:
            n = self.clear()
            log.info('no longer keeping false wakes: %d deleted', n)

    def keep(self, pcm: bytes, wake: str, why: str, heard: str, speaker: str = '') -> Path | None:
        """Saves one, when keeping is on. pcm: 16 kHz, 16-bit mono, as the speaker sent it."""
        if not self.days or not pcm:
            return None
        pcm = pcm[:int(MAX_S * RATE) * 2]
        now = time.time()
        stamp = time.strftime('%Y%m%d-%H%M%S', time.localtime(now)) + f'-{int(now * 1000) % 1000:03d}'
        name = f'{stamp}-{re.sub(r"[^a-z-]+", "-", why.lower()).strip("-")[:30] or "missed"}.wav'
        sub = _slug(wake)
        try:
            with self.lock:
                (self.folder / sub).mkdir(parents=True, exist_ok=True)
                path = self.folder / sub / name
                with wave.open(str(path), 'wb') as w:
                    w.setnchannels(1)
                    w.setsampwidth(2)
                    w.setframerate(RATE)
                    w.writeframes(pcm)
                with open(self.folder / INDEX, 'a', encoding='utf-8') as f:
                    f.write(json.dumps({'at': int(now), 'file': f'{sub}/{name}', 'wake': wake, 'why': why,
                                        'heard': heard[:200], 'speaker': speaker, 'seconds': round(len(pcm) / (RATE * 2), 1)},
                                       ensure_ascii=False) + '\n')
        except OSError as e:
            log.warning('a false wake couldn\'t be kept: %s', e)
            return None
        self.prune()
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

    def prune(self, now: float | None = None) -> int:
        """Deletes clips older than the days chosen, and the oldest past MAX_CLIPS. How many went."""
        if not self.days:
            return 0
        cutoff = (now or time.time()) - self.days * 86400
        with self.lock:
            entries = self._entries()
            keep = [e for e in entries if isinstance(e.get('at'), int) and e['at'] >= cutoff][-MAX_CLIPS:]
            gone = [e for e in entries if e not in keep]
            for e in gone:
                (self.folder / e['file']).unlink(missing_ok=True)
            if gone:
                self._write(keep)
        return len(gone)

    def _write(self, entries: list[dict]) -> None:
        tmp = self.folder / f'{INDEX}.tmp'
        tmp.write_text(''.join(json.dumps(e, ensure_ascii=False) + '\n' for e in entries), encoding='utf-8')
        tmp.replace(self.folder / INDEX)

    def clear(self) -> int:
        """Deletes every clip kept. How many."""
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

    def recent(self, n: int = 50) -> list[dict]:
        """The newest clips first, for Settings to list and play."""
        out = []
        for e in reversed(self._entries()[-n:]):
            out.append({k: e.get(k) for k in ('file', 'at', 'wake', 'why', 'heard', 'seconds', 'speaker')})
        return out

    def _known(self, file: str) -> Path | None:
        """The clip by its name in the index, or None: only clips kept here are ever read or deleted."""
        if not isinstance(file, str) or not any(e['file'] == file for e in self._entries()):
            return None
        path = (self.folder / file).resolve()
        return path if path.is_file() and self.folder.resolve() in path.parents else None

    def read(self, file: str) -> bytes | None:
        """One clip's WAV, or None."""
        path = self._known(file)
        return path.read_bytes() if path else None

    def delete(self, file: str) -> bool:
        """Deletes one clip, such as someone really calling the speaker. Whether it was there."""
        with self.lock:
            path = self._known(file)
            if not path:
                return False
            path.unlink(missing_ok=True)
            self._write([e for e in self._entries() if e['file'] != file])
        return True

    def summary(self) -> dict:
        """For Settings: whether it's on, and how many clips per wake word, with the oldest and newest."""
        entries = self._entries()
        per: dict[str, int] = {}
        for e in entries:
            per[str(e.get('wake') or '')] = per.get(str(e.get('wake') or ''), 0) + 1
        return {'days': self.days, 'count': len(entries), 'wakeWords': per,
                'oldest': entries[0]['at'] if entries else None, 'newest': entries[-1]['at'] if entries else None,
                'recent': self.recent()}

    def zip(self) -> bytes:
        """Every clip, a folder per wake word, with a list of what each one heard."""
        entries = self._entries()
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
            for e in entries:
                z.write(self.folder / e['file'], e['file'])
            rows = ['file,wake word,when,why,seconds,heard']
            for e in entries:
                when = time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(e.get('at', 0)))
                cells = [e['file'], str(e.get('wake') or ''), when, str(e.get('why') or ''), str(e.get('seconds') or ''), str(e.get('heard') or '')]
                rows.append(','.join('"' + c.replace('"', '""') + '"' for c in cells))
            z.writestr('false-wakes.csv', '﻿' + '\n'.join(rows) + '\n')
            z.writestr('README.txt', README)
        return buf.getvalue()


README = """False wakes from HomeHub's voice speakers
=========================================

Each WAV is what a speaker heard after it woke and nothing came of it: talk nearby, a TV, a filler
sound, or a command it didn't understand. One folder per wake word; false-wakes.csv says what each
one was heard as.

For retraining a wake word, upload that wake word's folder in the training notebook's
"not the wake word" step (negative samples). Listen to a few first and delete any that are someone
really saying the wake word or a command meant for the speaker.

The speaker only sends sound once its wake word fires, so a clip holds what was said straight after
the trigger, not always the trigger itself.

16 kHz, 16-bit, mono. These are recordings of your home: delete them once the training is done.
"""
