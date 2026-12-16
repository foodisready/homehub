"""Recording someone saying a wake word through the speaker (wake_recordings.py): the clips kept, the
session on a speaker, and the recording server's endpoints."""
from __future__ import annotations

import asyncio
import json
import tempfile
import unittest
import urllib.error
import urllib.request
import wave
import zipfile
import io
from pathlib import Path
from unittest import mock

import numpy as np

from homehub_voice import config as cfg
from homehub_voice.wake_recordings import BYTES_PER_SECOND, MAX_CLIP_S, RATE, Session, WakeRecordings, clean_who, trim

from test_bridge import FakeClient

KEY = 'internal-key-for-tests'


def tone(seconds: float, loud: bool, level: float = 0.3) -> bytes:
    n = int(RATE * seconds)
    if not loud:
        return bytes(n * 2)
    t = np.arange(n) / RATE
    return (np.sin(2 * np.pi * 220 * t) * level * 32767).astype('<i2').tobytes()


def chunks(pcm: bytes, size: int = 1024):
    for i in range(0, len(pcm), size):
        yield pcm[i:i + size]


class StoreTest(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        self.store = WakeRecordings(self.dir)

    def test_who_is_cleaned(self):
        self.assertEqual(clean_who('  Mum / 媽媽 '), 'Mum 媽媽')
        self.assertEqual(clean_who('../../etc'), 'etc')
        self.assertEqual(clean_who(None), '')
        self.assertEqual(len(clean_who('x' * 99)), 30)

    def test_trim_keeps_the_speech_with_room_around_it(self):
        pcm = bytes(BYTES_PER_SECOND * 3)
        out = trim(pcm, (BYTES_PER_SECOND, BYTES_PER_SECOND * 2))
        self.assertAlmostEqual(len(out) / BYTES_PER_SECOND, 1.5, places=2)
        self.assertEqual(len(trim(bytes(BYTES_PER_SECOND * 9), None)), int(MAX_CLIP_S * BYTES_PER_SECOND))
        self.assertEqual(trim(b'', None), b'')

    def test_kept_in_a_folder_per_wake_word_named_after_who(self):
        s = self.store.begin('Kitchen', '老友記', 'Mum', 10)
        path = self.store.keep(s, tone(1.2, True), 'wake')
        self.assertEqual(path.parent.name, '老友記')
        self.assertTrue(path.name.startswith('mum-'))
        with wave.open(str(path)) as w:
            self.assertEqual((w.getframerate(), w.getnchannels(), w.getsampwidth()), (RATE, 1, 2))
        summary = self.store.summary()
        self.assertEqual(summary['count'], 1)
        self.assertEqual(summary['wakeWords'], {'老友記': {'Mum': 1}})
        self.assertAlmostEqual(summary['recent'][0]['peak'], 0.3, places=2)
        self.assertEqual(summary['session']['state'], 'starting')

    def test_one_session_at_a_time_and_a_count_from_the_choices(self):
        s = self.store.begin('Kitchen', '老友記', '', 7)
        self.assertEqual(s.want, 50, 'not one of the choices: 50')
        with self.assertRaises(ValueError):
            self.store.begin('Kitchen', '老友記', '', 10)
        self.assertTrue(self.store.stop())
        self.assertFalse(s.more())
        s.finish()
        self.assertEqual(s.state, 'stopped')
        self.assertEqual(self.store.begin('Kitchen', 'Bạn hiền ơi', '', 10).wake, 'Bạn hiền ơi')
        with self.assertRaises(ValueError):
            WakeRecordings(self.dir / 'x').begin('Kitchen', '', '', 10)

    def test_a_session_ends_when_done_or_nobody_speaks(self):
        s = Session('Kitchen', '老友記', '', 10)
        s.count = 10
        self.assertFalse(s.more())
        s.finish()
        self.assertEqual(s.state, 'done')
        s = Session('Kitchen', '老友記', '', 10)
        s.silent = 2
        self.assertFalse(s.more())
        s.finish()
        self.assertEqual(s.state, 'stopped')
        self.assertIn('Nobody spoke', s.message)

    def test_only_its_own_clips_are_read_or_deleted_and_the_zip_has_them_all(self):
        s = self.store.begin('Kitchen', '老友記', 'Jeff', 10)
        a = self.store.keep(s, tone(1, True), 'wake')
        b = self.store.keep(s, tone(1, True), 'wake')
        self.assertNotEqual(a, b, 'two clips, two files, even in the same millisecond')
        with mock.patch('time.time', return_value=1_800_000_000.123):
            c, d = self.store.keep(s, tone(1, True), 'wake'), self.store.keep(s, tone(1, True), 'wake')
        self.assertEqual(d.name, c.stem + '-2.wav')
        self.assertTrue(self.store.delete(f'老友記/{c.name}') and self.store.delete(f'老友記/{d.name}'))
        file = f'老友記/{a.name}'
        self.assertIsNone(self.store.read('../index.jsonl'))
        self.assertFalse(self.store.delete('../index.jsonl'))
        self.assertIsNotNone(self.store.read(file))
        with zipfile.ZipFile(io.BytesIO(self.store.zip())) as z:
            names = z.namelist()
        self.assertIn(file, names)
        self.assertIn('wake-recordings.csv', names)
        self.assertIn('README.txt', names)
        self.assertTrue(self.store.delete(file))
        self.assertEqual(self.store.summary()['count'], 1)
        self.assertEqual(self.store.clear(), 1)
        self.assertEqual(self.store.summary()['count'], 0)


class Speak:
    """Stands in for replies.Speech: words and chimes as URLs."""

    def __init__(self):
        self.chimes = []

    def __call__(self, text, host, lang='en', **kw):
        return f'http://me/{len(text)}.wav'

    def chime(self, name, host, flac=False):
        self.chimes.append(name)
        return f'http://me/{name}.flac'


class RecordingOnASpeakerTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        FakeClient.instances.clear()
        FakeClient.voice_flags = 1 | 16 | 32   # voice, announce, start a conversation
        FakeClient.media_formats = []
        FakeClient.voice_config = None
        FakeClient.entities = []
        FakeClient.states = {}
        self.store = WakeRecordings(Path(tempfile.mkdtemp()))
        self.answered = []

    async def link(self):
        from homehub_voice import speakers
        self.speak = Speak()

        def answer(*a, **k):
            self.answered.append(a)
            return mock.Mock(heard='x', reply='y', handled=True, stt_s=0, homehub_s=0, lang='en', asked=None)

        link = speakers.SpeakerLink(cfg.Speaker('10.0.0.5'), answer, self.speak, listed=True, wake_recordings=self.store)
        with mock.patch.object(speakers.api, 'APIClient', FakeClient):
            link.start()
            for _ in range(50):
                await asyncio.sleep(0.01)
                if FakeClient.instances and FakeClient.instances[0].handlers and link.connected:
                    break
        return link, FakeClient.instances[0]

    async def one(self, c, wake_channel: bytes | None, main: bytes):
        await c.handlers['handle_start']('conv', 0, None, '老友記')
        second = list(chunks(wake_channel)) if wake_channel is not None else None
        for i, ch in enumerate(chunks(main)):
            await c.handlers['handle_audio'](ch, second[i] if second else None)
        for _ in range(100):
            await asyncio.sleep(0.01)
            if c.events and c.events[-1][0] == 'VOICE_ASSISTANT_RUN_END':
                break

    async def test_beeps_listens_keeps_the_wake_channel_and_listens_again(self):
        link, c = await self.link()
        s = self.store.begin('Test Speaker', '老友記', 'Jeff', 10)
        s.want = 2
        self.assertTrue(await link.record(s))
        self.assertEqual(c.events[-1], ('ANNOUNCE', {'url': 'http://me/beep.flac', 'text': '', 'listen': True}))
        main = tone(0.5, False) + tone(1, True) + tone(2, False)
        wake = tone(0.5, False) + tone(1, True, 0.9) + tone(2, False)
        c.events.clear()
        await self.one(c, wake, main)
        events = dict(c.events)
        self.assertEqual(events['VOICE_ASSISTANT_INTENT_END']['continue_conversation'], '1')
        self.assertEqual(events['VOICE_ASSISTANT_TTS_END'], {'url': 'http://me/beep.flac'})
        self.assertEqual(s.count, 1)
        clip = self.store.summary()['recent'][0]
        self.assertAlmostEqual(clip['peak'], 0.9, places=1, msg='the second channel, the wake word engine\'s, is kept')
        self.assertAlmostEqual(clip['seconds'], 1.5, delta=0.15)
        self.assertEqual(self.answered, [], 'never answered as a command')

        c.events.clear()
        await self.one(c, wake, main)
        events = dict(c.events)
        self.assertEqual(events['VOICE_ASSISTANT_INTENT_END']['continue_conversation'], '0')
        self.assertEqual(events['VOICE_ASSISTANT_TTS_END'], {'url': 'http://me/rising.flac'}, 'a different sound when done')
        self.assertEqual(s.state, 'done')
        self.assertIsNone(link.recording)

        # Afterwards, a wake is a command again.
        c.events.clear()
        await self.one(c, None, main)
        self.assertEqual(len(self.answered), 1)
        link.task.cancel()

    async def test_nobody_speaking_twice_stops_it_and_one_channel_is_kept_when_that_is_all(self):
        link, c = await self.link()
        s = self.store.begin('Test Speaker', '老友記', '', 10)
        self.assertTrue(await link.record(s))
        await self.one(c, None, tone(0.5, False) + tone(1, True) + tone(2, False))
        self.assertEqual(self.store.summary()['count'], 1)
        self.assertEqual(json.loads((self.store.folder / 'index.jsonl').read_text().splitlines()[0])['channel'], 'command')
        await self.one(c, None, tone(9, False))
        self.assertEqual(s.state, 'listening')
        await self.one(c, None, tone(9, False))
        self.assertEqual(s.state, 'stopped')
        self.assertIn('Nobody spoke', s.message)
        link.task.cancel()

    async def test_a_speaker_that_cant_listen_without_a_wake_word_says_so(self):
        FakeClient.voice_flags = 1 | 16
        link, c = await self.link()
        s = self.store.begin('Test Speaker', '老友記', '', 10)
        self.assertFalse(await link.record(s))
        self.assertEqual(s.state, 'failed')
        self.assertIn('update', s.message)
        link.task.cancel()


class ServerTest(unittest.TestCase):
    def setUp(self):
        from homehub_voice.recordings import RecordingServer
        self.store = WakeRecordings(Path(tempfile.mkdtemp()))
        self.started = []

        def start(speaker, wake, who, count):
            s = self.store.begin(speaker or 'Kitchen', wake, who, count)
            self.started.append(s)
            return s.view()

        self.server = RecordingServer(0, KEY, lambda pcm, lang: '', wake_recordings=self.store, start_recording=start,
                                      recorders=lambda: ['Kitchen'])
        self.base = f'http://127.0.0.1:{self.server.port}'

    def tearDown(self):
        self.server.close()

    def call(self, path, body=None, key=KEY):
        req = urllib.request.Request(self.base + path, data=json.dumps(body).encode() if body is not None else None,
                                     headers={'X-Internal-Key': key, 'Content-Type': 'application/json'},
                                     method='POST' if body is not None else 'GET')
        try:
            with urllib.request.urlopen(req, timeout=5) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()

    def test_start_stop_list_and_the_key(self):
        self.assertEqual(self.call('/wake-recordings', key='wrong')[0], 401)
        status, body = self.call('/wake-recordings/start', {'wake': '老友記', 'who': 'Jeff', 'count': 25})
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)['session']['want'], 25)
        status, body = self.call('/wake-recordings/start', {'wake': '老友記'})
        self.assertEqual(status, 409, 'one at a time')
        self.assertIn('already recording', json.loads(body)['error'])
        status, body = self.call('/wake-recordings')
        summary = json.loads(body)
        self.assertEqual(summary['speakers'], ['Kitchen'])
        self.assertEqual(summary['session']['state'], 'starting')
        self.assertEqual(json.loads(self.call('/wake-recordings/stop', {})[1]), {'stopping': True})
        self.store.keep(self.started[0], tone(1, True), 'wake')
        file = json.loads(self.call('/wake-recordings')[1])['recent'][0]['file']
        status, data = self.call('/wake-recordings/clip?file=' + urllib.request.quote(file))
        self.assertEqual((status, data[:4]), (200, b'RIFF'))
        self.assertEqual(self.call('/wake-recordings.zip')[1][:2], b'PK')
        self.assertEqual(self.call('/wake-recordings/delete?file=' + urllib.request.quote(file), {})[0], 200)
        self.assertEqual(self.call('/wake-recordings/delete?file=' + urllib.request.quote(file), {})[0], 404)
        self.assertEqual(json.loads(self.call('/wake-recordings/clear', {})[1]), {'deleted': 0})


if __name__ == '__main__':
    unittest.main()
