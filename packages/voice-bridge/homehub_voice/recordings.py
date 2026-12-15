"""Recordings from a Siri Shortcut, heard with the bridge's own speech models.

Siri on iPadOS 27 hears a Shortcut's "Dictate Text" in Siri's language whatever the step is set to, so a
Cantonese command said after "Hey Siri" reached HomeHub as English-sounding words ("call Tao Tang").
A Shortcut can record instead and send the recording to HomeHub (POST /api/siri/audio), which passes it
here to be heard in the language the Shortcut names, as the voice speakers hear it.

Only HomeHub on this computer sends recordings: the server listens on 127.0.0.1, and each request
carries HomeHub's internal key.

    POST /recording?lang=yue   X-Internal-Key: …   body: the recording (m4a, wav, …)
      → 200 {"text": "開書房燈", "lang": "yue"}
      → 400 a recording it can't read, or a language it doesn't know
      → 409 {"code": "LANGUAGE_OFF"}: that language isn't turned on in Settings → Voice control
"""
from __future__ import annotations

import hmac
import http.server
import io
import json
import re
import logging
import threading
import time
import urllib.parse
from typing import Callable

import numpy as np

log = logging.getLogger('homehub-voice')

MAX_BYTES = 10 * 1024 * 1024   # a minute of m4a is about 0.5 MB; a minute of wav about 2 MB
MAX_S = 30                     # a command is a few seconds; anything longer is cut here
MAX_EN_S = 12                  # for English, heard by Whisper, which is slower
LANGUAGES = ('en', 'yue', 'zh', 'vi')


class LanguageOff(Exception):
    pass


def sniff(recording: bytes) -> str | None:
    """The container, from its first bytes: only the ones a Shortcut records, or a test sends. Untrusted audio
    is never handed to FFmpeg to guess: some formats it guesses (a playlist) open other files and addresses."""
    if recording[4:8] == b'ftyp':
        return 'mov'   # m4a, as Record Audio saves it
    if recording[:4] == b'RIFF' and recording[8:12] == b'WAVE':
        return 'wav'
    if recording[:4] == b'caff':
        return 'caf'
    return None


def to_pcm(recording: bytes) -> bytes:
    """Any recording (m4a from Shortcuts, wav, …) as 16 kHz 16-bit mono, as the models take it.
    Raises ValueError if it can't be read."""
    # PyAV, which faster-whisper brings. Not faster-whisper's decode_audio: it passes PyAV an argument
    # that PyAV 14 removed.
    import av

    fmt = sniff(recording)
    if fmt is None:
        raise ValueError('not a recording it can read: not m4a, wav or caf')
    parts: list[np.ndarray] = []
    try:
        with av.open(io.BytesIO(recording), mode='r', format=fmt) as container:
            stream = container.streams.audio[0]
            resampler = av.AudioResampler(format='s16', layout='mono', rate=16000)
            for frame in container.decode(stream):
                parts += [f.to_ndarray().reshape(-1) for f in resampler.resample(frame)]
                if sum(p.size for p in parts) >= 16000 * MAX_S:
                    break
            parts += [f.to_ndarray().reshape(-1) for f in resampler.resample(None)]
    except Exception as e:   # PyAV's errors vary by format; no audio stream is an IndexError
        raise ValueError(f'not a recording it can read: {e}') from None
    samples = np.concatenate(parts) if parts else np.zeros(0, np.int16)
    return samples.astype(np.int16)[: 16000 * MAX_S].tobytes()


SURE = 0.9   # as pipeline.SURE: a reading this good is taken without asking


def _traditional() -> Callable[[str], str]:
    """SenseVoice writes Cantonese in simplified characters, which HomeHub's Chat reads as Mandarin
    (开书房灯 is answered 已打开书房灯), so it's put in Hong Kong's characters. As is, without OpenCC."""
    try:
        import opencc
        return opencc.OpenCC('s2hk').convert
    except Exception:   # not installed: the speakers manage without it, and so does this
        return lambda t: t


def for_chat(text: str, lang: str, homehub, traditional: Callable[[str], str] = lambda t: t) -> str:
    """What was heard, put as HomeHub's Chat reads it best, in the language it was said in.

    A command the speakers' readers are sure of is said again with the device's name as HomeHub knows
    it, so a name heard a little wrong still switches the right thing (适客清油或灯 → 熄客廳油畫燈,
    BĂNG KÈN BẾP → bật Kitchen). Anything else goes as heard, for Chat to read."""
    from . import cantonese as yue
    from . import vietnamese as vi

    names = list(getattr(homehub, 'names', None) or [])
    scenes = getattr(homehub, 'scenes', None) or names
    groups = getattr(homehub, 'groups', None)
    if lang == 'yue':
        command = yue.parse(text, names, scenes, groups) if names else None
        if command and command.action in ('on', 'off') and command.score >= SURE:
            # Its names are Cantonese ones (書房燈), so this reads as Cantonese, and is answered in it.
            return ('開' if command.action == 'on' else '熄') + command.name + (
                f'{command.minutes}分鐘' if command.minutes else '')
        return traditional(text)
    if lang == 'vi':
        command = vi.parse(text, names, scenes, groups) if names else None
        if command and command.action in ('on', 'off') and command.score >= SURE:
            return ('bật ' if command.action == 'on' else 'tắt ') + command.name + (
                f' trong {command.minutes} phút' if getattr(command, 'minutes', None) else '')
        return text.lower() if text.isupper() else text
    return text


def hearer(listener, ears, vi_ears, homehub) -> Callable[[bytes, str], str]:
    """hear(pcm, lang): the words, heard set to `lang` and put as Chat reads them best (for_chat).
    Raises LanguageOff for a language not loaded."""
    chinese = tuple(getattr(ears, 'chinese', ()) or ()) if ears is not None else ()
    traditional = _traditional()

    def available(lang: str) -> bool:
        return lang in chinese if lang in ('yue', 'zh') else (vi_ears is not None if lang == 'vi' else True)

    def hear(pcm: bytes, lang: str) -> str:
        if lang in ('yue', 'zh'):
            if lang not in chinese:
                raise LanguageOff(lang)
            heard = ears.transcribe(pcm, lang)
        elif lang == 'vi':
            if vi_ears is None:
                raise LanguageOff(lang)
            heard = vi_ears.transcribe(pcm)
        else:
            # Whisper takes about as long as the recording on a Pi, so English is cut shorter.
            heard = listener.transcribe(pcm[: 16000 * 2 * MAX_EN_S], list(getattr(homehub, 'names', None) or []))
        text = for_chat(heard.strip(), lang, homehub, traditional)
        if text != heard.strip():
            log.info('Siri recording: heard %r, sent as %r', heard, text)
        return text

    hear.available = available   # type: ignore[attr-defined]
    return hear


MAX_SPEECH_CHARS = 500   # a page is a sentence or two


class RecordingServer:
    """POST /recording: a Siri recording, heard. POST /speech {text, lang, host, chime?}: the words made into
    speech, after the chime if one is named, as the URL `host` (a Sonos speaker) can play it from, and how many
    seconds it plays. GET /chime?name=: the chime alone as a WAV, to hear it in Settings. GET /false-wakes: how many
    false wakes are kept (false_wakes.py), with the newest listed; GET /false-wakes.zip: all of them; GET /false-wakes/clip?file=:
    one, to hear it; POST /false-wakes/clear: delete them all; POST /false-wakes/delete?file=: delete one.
    The same for wake word recordings (wake_recordings.py) under /wake-recordings, plus POST /wake-recordings/start
    {speaker, wake, who, count}: a speaker starts recording; POST /wake-recordings/stop: it stops after this one."""

    def __init__(self, port: int, key: str, hear: Callable[[bytes, str], str], host: str = '127.0.0.1',
                 speak: Callable[..., str] | None = None, false_wakes=None, wake_recordings=None,
                 start_recording: Callable[[str, str, object, object], dict] | None = None,
                 recorders: Callable[[], list[str]] = lambda: []) -> None:
        # One recording at a time: each waits on the same models as the speakers, so a queue of them would
        # hold up spoken commands. Another arriving meanwhile is told HomeHub is busy.
        busy = threading.BoundedSemaphore(1)
        key_bytes = key.encode()

        class Handler(http.server.BaseHTTPRequestHandler):
            def _send(self, status: int, body: dict) -> None:
                data = json.dumps(body, ensure_ascii=False).encode()
                self.send_response(status)
                self.send_header('Content-Type', 'application/json; charset=utf-8')
                self.send_header('Content-Length', str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def do_GET(self) -> None:  # noqa: N802
                from .chimes import CHIMES, wav
                url = urllib.parse.urlparse(self.path)
                if url.path in ('/wake-recordings', '/wake-recordings.zip', '/wake-recordings/clip'):
                    return self._wake_get(url)
                if url.path not in ('/chime', '/false-wakes', '/false-wakes.zip', '/false-wakes/clip') or (url.path != '/chime' and false_wakes is None):
                    return self._send(404, {'error': 'Not found', 'code': 'NOT_FOUND'})
                if not hmac.compare_digest(self.headers.get('X-Internal-Key', '').encode('utf-8', 'replace'), key_bytes):
                    return self._send(401, {'error': 'Wrong key', 'code': 'UNAUTHORIZED'})
                if url.path == '/false-wakes':
                    return self._send(200, false_wakes.summary())
                if url.path in ('/false-wakes.zip', '/false-wakes/clip'):
                    if url.path == '/false-wakes/clip':
                        data = false_wakes.read((urllib.parse.parse_qs(url.query).get('file') or [''])[0])
                        if data is None:
                            return self._send(404, {'error': 'No such clip', 'code': 'NOT_FOUND'})
                    else:
                        data = false_wakes.zip()
                    self.send_response(200)
                    self.send_header('Content-Type', 'audio/wav' if url.path == '/false-wakes/clip' else 'application/zip')
                    self.send_header('Content-Length', str(len(data)))
                    self.end_headers()
                    self.wfile.write(data)
                    return
                name = (urllib.parse.parse_qs(url.query).get('name') or [''])[0]
                if name not in CHIMES:
                    return self._send(400, {'error': f'name: one of {", ".join(CHIMES)}', 'code': 'VALIDATION_ERROR'})
                data = wav(name)
                self.send_response(200)
                self.send_header('Content-Type', 'audio/wav')
                self.send_header('Content-Length', str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def _authorised(self) -> bool:
                if hmac.compare_digest(self.headers.get('X-Internal-Key', '').encode('utf-8', 'replace'), key_bytes):
                    return True
                self._send(401, {'error': 'Wrong key', 'code': 'UNAUTHORIZED'})
                return False

            def _bytes(self, data: bytes, kind: str) -> None:
                self.send_response(200)
                self.send_header('Content-Type', kind)
                self.send_header('Content-Length', str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def _wake_get(self, url) -> None:
                if wake_recordings is None:
                    return self._send(404, {'error': 'Not found', 'code': 'NOT_FOUND'})
                if not self._authorised():
                    return
                if url.path == '/wake-recordings':
                    return self._send(200, {**wake_recordings.summary(), 'speakers': recorders()})
                if url.path == '/wake-recordings.zip':
                    return self._bytes(wake_recordings.zip(), 'application/zip')
                data = wake_recordings.read((urllib.parse.parse_qs(url.query).get('file') or [''])[0])
                if data is None:
                    return self._send(404, {'error': 'No such clip', 'code': 'NOT_FOUND'})
                return self._bytes(data, 'audio/wav')

            def _wake_post(self, url) -> None:
                if wake_recordings is None or start_recording is None:
                    return self._send(404, {'error': 'Not found', 'code': 'NOT_FOUND'})
                if not self._authorised():
                    return
                if url.path == '/wake-recordings/start':
                    try:
                        size = int(self.headers.get('Content-Length', ''))
                        body = json.loads(self.rfile.read(size)) if 0 < size <= 4096 else None
                    except (ValueError, json.JSONDecodeError):
                        body = None
                    if not isinstance(body, dict):
                        return self._send(400, {'error': 'Send {speaker, wake, who, count}', 'code': 'VALIDATION_ERROR'})
                    speaker = body.get('speaker') if isinstance(body.get('speaker'), str) else ''
                    try:
                        session = start_recording(speaker, body.get('wake'), body.get('who'), body.get('count'))
                    except ValueError as e:
                        return self._send(409, {'error': str(e), 'code': 'CANT_RECORD'})
                    except Exception:
                        log.exception('a wake word recording couldn\'t start')
                        return self._send(500, {'error': 'It couldn’t start. Try again.', 'code': 'FAILED'})
                    if session.get('state') == 'failed':
                        return self._send(409, {'error': session.get('message') or 'It couldn’t start.', 'code': 'CANT_RECORD', 'session': session})
                    return self._send(200, {'session': session})
                if url.path == '/wake-recordings/stop':
                    return self._send(200, {'stopping': wake_recordings.stop()})
                if url.path == '/wake-recordings/clear':
                    n = wake_recordings.clear()
                    log.info('wake word recordings deleted from Settings: %d', n)
                    return self._send(200, {'deleted': n})
                file = (urllib.parse.parse_qs(url.query).get('file') or [''])[0]
                if not wake_recordings.delete(file):
                    return self._send(404, {'error': 'No such clip', 'code': 'NOT_FOUND'})
                return self._send(200, {'deleted': 1})

            def do_POST(self) -> None:  # noqa: N802
                url = urllib.parse.urlparse(self.path)
                if url.path in ('/wake-recordings/start', '/wake-recordings/stop', '/wake-recordings/clear', '/wake-recordings/delete'):
                    return self._wake_post(url)
                if (url.path not in ('/recording', '/speech', '/false-wakes/clear', '/false-wakes/delete') or (url.path == '/speech' and speak is None)
                        or (url.path.startswith('/false-wakes/') and false_wakes is None)):
                    return self._send(404, {'error': 'Not found', 'code': 'NOT_FOUND'})
                if not hmac.compare_digest(self.headers.get('X-Internal-Key', '').encode('utf-8', 'replace'), key_bytes):
                    return self._send(401, {'error': 'Wrong key', 'code': 'UNAUTHORIZED'})
                if url.path == '/false-wakes/clear':
                    n = false_wakes.clear()
                    log.info('false wakes deleted from Settings: %d', n)
                    return self._send(200, {'deleted': n})
                if url.path == '/false-wakes/delete':
                    file = (urllib.parse.parse_qs(url.query).get('file') or [''])[0]
                    if not false_wakes.delete(file):
                        return self._send(404, {'error': 'No such clip', 'code': 'NOT_FOUND'})
                    return self._send(200, {'deleted': 1})
                if url.path == '/speech':
                    return self._speech()
                lang = (urllib.parse.parse_qs(url.query).get('lang') or ['en'])[0]
                if lang not in LANGUAGES:
                    return self._send(400, {'error': f'Unknown language {lang}', 'code': 'VALIDATION_ERROR'})
                try:
                    size = int(self.headers.get('Content-Length', ''))
                except ValueError:
                    return self._send(411, {'error': 'Length required', 'code': 'VALIDATION_ERROR'})
                if size <= 0 or size > MAX_BYTES:
                    return self._send(413, {'error': 'The recording is empty or too long', 'code': 'TOO_LARGE'})
                available = getattr(hear, 'available', None)
                if available is not None and not available(lang):
                    return self._send(409, {'error': f'{lang} isn\'t turned on in Settings → Voice control', 'code': 'LANGUAGE_OFF'})
                recording = self.rfile.read(size)
                if not busy.acquire(blocking=False):
                    return self._send(503, {'error': 'Busy with another recording', 'code': 'BUSY'})
                t0 = time.monotonic()
                try:
                    text = hear(to_pcm(recording), lang).strip()
                except ValueError as e:
                    return self._send(400, {'error': str(e), 'code': 'BAD_RECORDING'})
                except LanguageOff:
                    return self._send(409, {'error': f'{lang} isn\'t turned on in Settings → Voice control', 'code': 'LANGUAGE_OFF'})
                except Exception:
                    log.exception('a Siri recording couldn\'t be heard')
                    return self._send(500, {'error': 'It couldn\'t be heard', 'code': 'FAILED'})
                finally:
                    busy.release()
                log.info('Siri recording (%s, %d KB) heard as %r in %.1fs', lang, size // 1024, text, time.monotonic() - t0)
                self._send(200, {'text': text, 'lang': lang})

            def _speech(self) -> None:
                try:
                    size = int(self.headers.get('Content-Length', ''))
                    body = json.loads(self.rfile.read(size)) if 0 < size <= 8192 else None
                except (ValueError, json.JSONDecodeError):
                    body = None
                if not isinstance(body, dict):
                    return self._send(400, {'error': 'Send {text, lang, host}', 'code': 'VALIDATION_ERROR'})
                from .chimes import CHIMES
                text, lang, target, chime = body.get('text'), body.get('lang'), body.get('host'), body.get('chime')
                if not isinstance(text, str) or not text.strip() or len(text) > MAX_SPEECH_CHARS:
                    return self._send(400, {'error': f'text: 1 to {MAX_SPEECH_CHARS} characters', 'code': 'VALIDATION_ERROR'})
                if lang not in LANGUAGES:
                    return self._send(400, {'error': f'Unknown language {lang}', 'code': 'VALIDATION_ERROR'})
                # Only an address: it picks which of this computer's addresses the speaker can reach.
                if not isinstance(target, str) or not re.fullmatch(r'[A-Za-z0-9.\-]{1,253}', target):
                    return self._send(400, {'error': 'host: the speaker\'s address', 'code': 'VALIDATION_ERROR'})
                if chime is not None and chime not in CHIMES:
                    return self._send(400, {'error': f'chime: one of {", ".join(CHIMES)}', 'code': 'VALIDATION_ERROR'})
                t0 = time.monotonic()
                try:
                    # Always an announcement (a page or reminder on a Sonos or Google speaker): said at a person's pace.
                    made = speak(text.strip(), target, lang, **({'chime': chime} if chime else {}), paced=True)
                except Exception:
                    log.exception('speech for %s couldn\'t be made', target)
                    return self._send(500, {'error': 'The speech couldn\'t be made', 'code': 'FAILED'})
                seconds = getattr(speak, 'seconds', lambda _u: 0.0)(made)
                log.info('speech for %s (%s, %.1fs long) made in %.1fs', target, lang, seconds, time.monotonic() - t0)
                self._send(200, {'url': made, 'seconds': seconds})

            def log_message(self, fmt, *args):
                log.debug('recording: ' + fmt, *args)

        self.server = http.server.ThreadingHTTPServer((host, port), Handler)
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self) -> None:
        self.server.shutdown()
        self.server.server_close()
