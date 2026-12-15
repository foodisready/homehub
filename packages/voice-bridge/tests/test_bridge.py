"""Run from packages/voice-bridge: python -m unittest discover tests

No real speakers, HomeHub or speech models are used: HomeHub is a local stub
server, and the speaker is a fake ESPHome client."""
from __future__ import annotations

import asyncio
import http.server
import json
import tempfile
import threading
import time
import unittest
import wave
from pathlib import Path
from unittest import mock

import numpy as np

from homehub_voice import messages as msg
from homehub_voice import config as cfg
from homehub_voice.endpoint import BYTES_PER_SECOND, MAX_S, Endpointer, new_endpointer
from homehub_voice.homehub import CommandResult, HomeHub, HomeHubError
from homehub_voice.speakers import MIC_STOP_S
from homehub_voice.pipeline import answer

# What the bridge says on its own, from HomeHub's message catalog.
NO_HOMEHUB, NOT_CAUGHT, NOTHING_HEARD = (msg.say(i, 'en') for i in ('voice.no_homehub', 'voice.not_understood', 'voice.nothing_heard'))


def tone(seconds: float, loud: bool) -> bytes:
    n = int(16000 * seconds)
    if not loud:
        return bytes(n * 2)
    return (np.sin(np.arange(n) * 0.2) * 8000).astype(np.int16).tobytes()


def chunks(audio: bytes, size: int = 1024):
    for i in range(0, len(audio), size):
        yield audio[i : i + size]


class ConfigTest(unittest.TestCase):
    def test_speakers(self):
        s = cfg.parse_speakers('10.0.0.5, kitchen.local:6054 10.0.0.9|abc=')
        self.assertEqual([(x.host, x.port, x.key) for x in s], [('10.0.0.5', 6053, None), ('kitchen.local', 6054, None), ('10.0.0.9', 6053, 'abc=')])
        with self.assertRaises(cfg.ConfigError):
            cfg.parse_speakers('host:notaport')

    def test_needs_url_and_key(self):
        with self.assertRaises(cfg.ConfigError):
            cfg.load({})
        with self.assertRaises(cfg.ConfigError):
            cfg.load({'HOMEHUB_URL': 'http://x:3000'})

    def test_key_from_file(self):
        with tempfile.NamedTemporaryFile('w', delete=False) as f:
            f.write('secret-value\n')
        c = cfg.load({'HOMEHUB_URL': 'http://x:3000/', 'HOMEHUB_INTERNAL_KEY_FILE': f.name, 'DISCOVER': 'off'})
        self.assertEqual(c.internal_key, 'secret-value')
        self.assertEqual(c.homehub_url, 'http://x:3000')
        self.assertFalse(c.discover)
        Path(f.name).unlink()


class EndpointTest(unittest.TestCase):
    def feed(self, audio: bytes) -> Endpointer:
        e = Endpointer()
        for c in chunks(audio):
            if e.add(c):
                break
        return e

    def test_speech_then_quiet(self):
        e = self.feed(tone(0.5, False) + tone(1.2, True) + tone(3, False))
        self.assertTrue(e.done and e.spoke)
        self.assertAlmostEqual(e.seconds, 0.5 + 1.2 + 0.8, delta=0.1)

    def test_an_answer_is_given_longer_to_start(self):
        # 亞娘 stops to think after 你冇事吖嘛？: 6 s of quiet, then 冇事. A command after a wake word
        # gives up at 4 s; an answer to HomeHub's question waits for it.
        audio = tone(6, False) + tone(0.8, True) + tone(3, False)
        cmd = self.feed(audio)
        self.assertFalse(cmd.spoke)
        self.assertAlmostEqual(cmd.seconds, 4.0, delta=0.1)
        e = Endpointer().for_answer()
        for c in chunks(audio):
            if e.add(c):
                break
        self.assertTrue(e.spoke)
        self.assertAlmostEqual(e.seconds, 6 + 0.8 + 1.3, delta=0.15)
        e = Endpointer().for_answer()
        for c in chunks(tone(20, False)):
            if e.add(c):
                break
        self.assertAlmostEqual(e.seconds, 8.0, delta=0.1, msg='nobody answers: it still stops')

    def test_a_pause_after_a_short_start_doesnt_end_it(self):
        # "Mở đèn" (0.7 s), a 1-second pause, then "nhà bếp": 0.8 s of quiet used to end it after "đèn".
        e = self.feed(tone(0.5, False) + tone(0.7, True) + tone(1.0, False) + tone(0.6, True) + tone(3, False))
        self.assertAlmostEqual(e.voiced, 1.3, delta=0.1)
        self.assertAlmostEqual(e.seconds, 0.5 + 0.7 + 1.0 + 0.6 + 0.8, delta=0.1)

    def test_a_short_command_waits_a_little_longer(self):
        e = self.feed(tone(0.5, False) + tone(0.7, True) + tone(3, False))
        self.assertAlmostEqual(e.seconds, 0.5 + 0.7 + 1.3, delta=0.1)

    def test_only_the_speech_is_recognised(self):
        # 2026-11-28: 3 s of 熄廚房燈 in a 6.7 s recording took 5.5 s to recognise on the Pi.
        quiet, loud = tone(1.5, False), tone(1.2, True)
        e = self.feed(quiet + loud + tone(3, False))
        speech = e.speech()
        self.assertAlmostEqual(len(speech) / BYTES_PER_SECOND, 0.4 + 1.2 + 0.3, delta=0.1)
        self.assertIn(loud[: BYTES_PER_SECOND // 2], speech, 'the speech is all there')

    def test_a_pause_in_a_command_is_kept(self):
        e = self.feed(tone(0.5, False) + tone(0.7, True) + tone(1.25, False) + tone(0.6, True) + tone(3, False))
        self.assertAlmostEqual(len(e.speech()) / BYTES_PER_SECOND, 0.4 + 0.7 + 1.25 + 0.6 + 0.3, delta=0.15)

    def test_nothing_heard_is_all_recognised(self):
        e = self.feed(tone(10, False))
        self.assertEqual(e.speech(), bytes(e.audio))

    def test_nobody_speaks(self):
        e = self.feed(tone(10, False))
        self.assertTrue(e.done)
        self.assertFalse(e.spoke)
        self.assertAlmostEqual(e.seconds, 4.0, delta=0.1)

    def test_longest_command(self):
        e = self.feed(tone(20, True))
        self.assertAlmostEqual(e.seconds, 8.0, delta=0.1)

    def test_wake_word_tail_ignored(self):
        # A loud start (the wake word's end) followed by silence isn't speech.
        e = self.feed(tone(0.3, True) + tone(10, False))
        self.assertFalse(e.spoke)


def room(seconds: float, level: float = 0.012, seed: int = 0) -> bytes:
    """A Voice PE's quiet room: its microphone is turned up until the hiss is above THRESHOLD."""
    noise = np.random.default_rng(seed).normal(0, level * 32768, int(16000 * seconds))
    return np.clip(noise, -32768, 32767).astype(np.int16).tobytes()


def over_room(voice: bytes, seed: int = 1) -> bytes:
    hiss = np.frombuffer(room(len(voice) / BYTES_PER_SECOND, seed=seed), np.int16).astype(np.int32)
    return np.clip(np.frombuffer(voice, np.int16) + hiss, -32768, 32767).astype(np.int16).tobytes()


def spoken_command() -> bytes:
    """'Turn on the office light.', 1.5 s, 16 kHz 16-bit mono."""
    with wave.open(str(Path(__file__).parent / 'audio' / 'turn-on-the-office-light.wav')) as w:
        return w.readframes(w.getnframes())


class SpeechDetectorTest(unittest.TestCase):
    """The end of a command heard by Silero, over a room that loudness alone hears as speech."""

    def feed(self, audio: bytes) -> Endpointer:
        e = new_endpointer()
        self.assertIsNotNone(e.detector)
        for c in chunks(audio):
            if e.add(c):
                break
        return e

    def test_a_noisy_room_used_to_run_every_command_to_eight_seconds(self):
        e = Endpointer()
        for c in chunks(room(0.5) + over_room(spoken_command()) + room(8, seed=2)):
            if e.add(c):
                break
        self.assertAlmostEqual(e.seconds, MAX_S, delta=0.1)

    def test_its_end_is_heard_over_a_noisy_room(self):
        voice = spoken_command()
        spoken = len(voice) / BYTES_PER_SECOND
        e = self.feed(room(0.5) + over_room(voice) + room(8, seed=2))
        self.assertTrue(e.done and e.spoke)
        self.assertLess(e.seconds, 0.5 + spoken + 1.6)
        self.assertGreater(e.seconds, 0.5 + spoken + 0.3)

    def test_a_pause_before_speaking_doesnt_end_it(self):
        voice = spoken_command()
        e = self.feed(room(2.0) + over_room(voice) + room(8, seed=2))
        # The recording ends with a moment of its own quiet, so the wait for the end starts a little before it.
        self.assertGreater(e.seconds, 2.0 + len(voice) / BYTES_PER_SECOND + 0.3)
        self.assertLess(e.seconds, MAX_S - 1)

    def test_with_no_voice_loudness_decides_as_before(self):
        # Silero hears no one, so it never cuts a command short that it might have missed.
        e = self.feed(room(10))
        self.assertAlmostEqual(e.seconds, MAX_S, delta=0.1)
        e = self.feed(tone(0.5, False) + tone(1.2, True) + tone(3, False))
        self.assertAlmostEqual(e.seconds, 0.5 + 1.2 + 0.8, delta=0.1)


class FakeListener:
    def __init__(self, text: str):
        self.text = text
        self.names_seen: list[str] | None = None

    def transcribe(self, audio, names):
        self.names_seen = names
        return self.text


class FakeHomeHub:
    names = ['Office Lamp']

    def __init__(self, fail=False):
        self.fail = fail
        self.sent: list[str] = []

    def command(self, text, retry=False):
        if self.fail:
            raise HomeHubError('down')
        self.sent.append(text)
        return CommandResult(True, 'Office Lamp is on.')


class PipelineTest(unittest.TestCase):
    def test_command(self):
        l, h = FakeListener('Turn on the office lamp.'), FakeHomeHub()
        a = answer(b'x', True, l, h)
        self.assertEqual((a.heard, a.reply, a.handled), ('Turn on the office lamp.', 'Office Lamp is on.', True))
        self.assertEqual(l.names_seen, ['Office Lamp'])
        self.assertEqual(h.sent, ['Turn on the office lamp.'])

    def test_silence_skips_everything(self):
        l, h = FakeListener('should not run'), FakeHomeHub()
        self.assertEqual(answer(b'', False, l, h).reply, NOTHING_HEARD)
        self.assertIsNone(l.names_seen)

    def test_nothing_recognised(self):
        h = FakeHomeHub()
        self.assertEqual(answer(b'x', True, FakeListener(' . '), h).reply, NOT_CAUGHT)
        self.assertEqual(h.sent, [])

    def test_not_understood_after_a_cantonese_or_vietnamese_wake_word_is_said_in_it(self):
        # From the speaker, 2026-12-06: 老友, then a cut-off 熄 heard as "Sick.", answered in English.
        class Miss(FakeHomeHub):
            def command(self, text, retry=False, **_):
                self.sent.append(text)
                return CommandResult(False, NOT_CAUGHT)
        a = answer(b'x', True, FakeListener('Sick.'), Miss(), prefer='yue', wake='老友')
        self.assertEqual((a.reply, a.lang), (msg.say('voice.not_understood', 'yue'), 'yue'))
        a = answer(b'x', True, FakeListener('I got it.'), Miss(), prefer='vi', wake='Xin Chào')
        self.assertEqual((a.reply, a.lang), (msg.say('voice.not_understood', 'vi'), 'vi'))
        # Woken in English, or with no wake word: as before.
        self.assertEqual(answer(b'x', True, FakeListener('Sick.'), Miss(), wake='Okay Nabu').reply, NOT_CAUGHT)
        self.assertEqual(answer(b'x', True, FakeListener('Sick.'), Miss()).reply, NOT_CAUGHT)

    def test_mo_den_said_to_a_speaker_with_a_room_is_that_rooms_lights(self):
        # "Mở đèn bếp" heard as "MỞ ĐÈN" was asked "Mở đèn nào?" (2026-12-06).
        from homehub_voice.pipeline import send_vietnamese, _where
        from homehub_voice import vietnamese as vi

        class RoomHub(FakeHomeHub):
            sends_speaker = True

            def __init__(self, known):
                super().__init__()
                self.known, self.calls = known, []

            def command(self, text, retry=False, **kw):
                self.calls.append((text, kw))
                if self.known:
                    return CommandResult(True, 'Turned on Island pendant.', say='Đã mở đèn.', say_lang='vi')
                return CommandResult(False, NOT_CAUGHT)
        command = vi.Command('which', 'đèn', 1.0, None, 'mở')
        token = _where.set('Kitchen speaker')
        try:
            hub = RoomHub(True)
            a = send_vietnamese('MỞ ĐÈN', command, hub, time.monotonic())
            self.assertEqual((a.reply, a.handled, a.asked), ('Đã mở đèn.', True, None))
            text, kw = hub.calls[0]
            self.assertEqual((text, kw['speaker'], kw['room_only'], kw['spoken']['verb']), ('turn on lights', 'Kitchen speaker', True, 'mở'))
            # No room set on HomeHub: asks which light, as before.
            a = send_vietnamese('MỞ ĐÈN', command, RoomHub(False), time.monotonic())
            self.assertFalse(a.handled)
            self.assertTrue(a.asked.startswith(vi.WHICH_PREFIX))
        finally:
            _where.reset(token)

    def test_homehub_down(self):
        a = answer(b'x', True, FakeListener('turn on the lamp'), FakeHomeHub(fail=True))
        self.assertEqual(a.reply, NO_HOMEHUB)
        self.assertFalse(a.handled)


class StubHomeHub(http.server.BaseHTTPRequestHandler):
    seen: list[tuple[str, str | None, dict | None]] = []

    def _send(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        StubHomeHub.seen.append((self.path, self.headers.get('X-Internal-Key'), None))
        if self.headers.get('X-Internal-Key') != 'k':
            return self._send(401, {'error': 'no'})
        self._send(200, {'names': ['Office Lamp', 'Goodnight'], 'version': 'v1'})

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        StubHomeHub.seen.append((self.path, self.headers.get('X-Internal-Key'), body))
        if self.path.endswith('/status'):
            return self._send(200, {'ok': True, 'namesVersion': 'v2', 'restart': False})
        if 'garage' in body.get('text', ''):
            return self._send(200, {'handled': True, 'response': "I couldn't reach Garage.", 'actions': [
                {'tool': 'set_power_state', 'args': {'alias': 'Garage', 'state': 'on'}, 'result': {'error': 'timeout'}}]})
        self._send(200, {'handled': True, 'response': 'Done.', 'actions': []})

    def log_message(self, *a):
        pass


class HomeHubClientTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), StubHomeHub)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.url = f'http://127.0.0.1:{cls.server.server_address[1]}'

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()

    def test_names_and_command(self):
        h = HomeHub(self.url, 'k')
        self.assertEqual(h.refresh_names(), ['Office Lamp', 'Goodnight'])
        self.assertEqual(h.names_version, 'v1')
        self.assertEqual(h.command('turn on garage').failed, ['Garage'])
        self.assertEqual(h.command('turn on office lamp'), CommandResult(True, 'Done.'))
        self.assertEqual(StubHomeHub.seen[-1], ('/internal/voice/command', 'k', {'text': 'turn on office lamp', 'questions': True}))

    def test_report(self):
        res = HomeHub(self.url, 'k').report('0.1.0', [{'name': 'Tablet', 'address': '10.0.0.20', 'connected': True}])
        self.assertEqual((res['namesVersion'], res['restart']), ('v2', False))
        path, key, body = StubHomeHub.seen[-1]
        self.assertEqual((path, key), ('/internal/voice/status', 'k'))
        self.assertEqual(body['speakers'], [{'name': 'Tablet', 'address': '10.0.0.20', 'connected': True}])
        self.assertEqual((body['version'], body['state'], body['kind']), ('0.1.0', 'running', 'service'))
        self.assertEqual(len(body['id']), 12)

    def test_wrong_key_keeps_old_names(self):
        h = HomeHub(self.url, 'wrong')
        h.names = ['Old']
        self.assertEqual(h.refresh_names(), ['Old'])
        with self.assertRaises(HomeHubError):
            HomeHub('http://127.0.0.1:9', 'k', timeout=2).command('x')


class FakeClient:
    """Stands in for aioesphomeapi.APIClient: one voice speaker."""

    instances: list['FakeClient'] = []
    voice_config = None   # a Voice PE's wake words; None, like Ava
    entities: list = []   # besides its media player
    states: dict = {}
    voice_flags = 1
    media_formats: list[str] = []   # what its media player says it plays; none, like Ava

    def __init__(self, host, port, password, **kw):
        self.events = []
        self.event_times: list[float] = []
        self.on_stop = None
        self.handlers = None
        FakeClient.instances.append(self)

    async def connect(self, on_stop, login):
        self.on_stop = on_stop

    async def device_info(self):
        return mock.Mock(friendly_name='Test Speaker', name='test', voice_assistant_feature_flags=FakeClient.voice_flags)

    def subscribe_voice_assistant(self, **handlers):
        self.handlers = handlers

    async def get_voice_assistant_configuration(self, timeout):
        return FakeClient.voice_config

    async def list_entities_services(self):
        extra = list(FakeClient.entities)
        if not FakeClient.media_formats:
            return extra, []
        return [mock.Mock(supported_formats=[mock.Mock(format=f) for f in FakeClient.media_formats])] + extra, []

    def subscribe_states(self, on_state):
        self.on_state = on_state
        for key, value in FakeClient.states.items():
            on_state(mock.Mock(key=key, state=value))

    async def set_voice_assistant_configuration(self, active_wake_words):
        self.events.append(('SET_WAKE_WORDS', list(active_wake_words)))
        FakeClient.voice_config.active_wake_words = list(active_wake_words)

    def media_player_command(self, key, *, volume=None, **kw):
        from aioesphomeapi import MediaPlayerEntityState
        self.events.append(('VOLUME', (key, volume)))
        self.on_state(MediaPlayerEntityState(key=key, volume=volume))

    def select_command(self, key, state, device_id=0):
        self.events.append(('SELECT', (key, state)))
        self.on_state(mock.Mock(key=key, state=state))

    def send_voice_assistant_event(self, kind, data):
        self.events.append((kind.name, data))
        self.event_times.append(time.monotonic())

    async def send_voice_assistant_announcement_await_response(self, media_id, timeout, text='', preannounce_media_id='', start_conversation=False):
        self.events.append(('ANNOUNCE', {'url': media_id, 'text': text, **({'listen': True} if start_conversation else {})}))
        return mock.Mock(success=True)

    async def disconnect(self):
        pass


class TurnFixedTest(unittest.TestCase):
    def test_a_misheard_turn_before_on_or_off(self):
        from homehub_voice.pipeline import turn_fixed
        self.assertEqual(turn_fixed('Tn on kitchen light.'), 'Turn on kitchen light.')
        self.assertEqual(turn_fixed('please ton off the porch'), 'please Turn off the porch')
        for same in ('Ten minutes later.', 'Turn on the lamp', 'tan line', 'Tonight on the news'):
            self.assertEqual(turn_fixed(same), same)


class SentencesTest(unittest.TestCase):
    def test_a_reply_in_sentences(self):
        from homehub_voice.speakers import sentences
        self.assertEqual(sentences('開咗書房角落頭燈。 下次我會記得「書房角屋頭燈」。'), ['開咗書房角落頭燈。', '下次我會記得「書房角屋頭燈」。'])
        self.assertEqual(sentences('開咗書房燈，十五分鐘後熄。'), ['開咗書房燈，十五分鐘後熄。'])
        self.assertEqual(sentences('好。。'), ['好。。'])
        self.assertEqual(sentences('今日晴天。 記得帶遮！'), ['今日晴天。', '記得帶遮！'])
        self.assertEqual(sentences('今日晴天。 好！'), ['今日晴天。好！'], 'a word alone stays with the sentence before')
        self.assertEqual(sentences('Turned on Kitchen lights. Next time I\'ll know "kitchen like this".'),
                         ['Turned on Kitchen lights.', 'Next time I\'ll know "kitchen like this".'])
        self.assertEqual(sentences("It's 72.5 degrees. Show's over, folks."), ["It's 72.5 degrees.", "Show's over, folks."])
        self.assertEqual(sentences('Kitchen lamp is on.'), ['Kitchen lamp is on.'])


class SpeakersFoundTest(unittest.TestCase):
    def test_wave_sensors_are_not_taken_for_speakers(self):
        from homehub_voice.speakers import maybe_speaker
        self.assertFalse(maybe_speaker('homehub-wave-1a2b3c._esphomelib._tcp.local.'))
        self.assertFalse(maybe_speaker('homehub-ble-relay-2c2f48._esphomelib._tcp.local.'))
        self.assertTrue(maybe_speaker('homehub-voice-0adaaf._esphomelib._tcp.local.'))
        self.assertTrue(maybe_speaker('ava-pixel._esphomelib._tcp.local.'))


class SpeakerLinkTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        FakeClient.instances.clear()
        FakeClient.voice_flags = 1
        FakeClient.media_formats = []
        FakeClient.voice_config = None
        FakeClient.entities = []
        FakeClient.states = {}
        # Replies here take no time to play, and the next wake comes straight after: someone speaking,
        # not a reply heard back (EchoWakeTest has that).
        from homehub_voice import speakers
        patch = mock.patch.object(speakers, 'PLAY_START_S', -60.0)
        patch.start()
        self.addCleanup(patch.stop)

    async def connected_link(self, answer_fn, speak=None):
        from homehub_voice import speakers

        speak = speak or (lambda text, host, lang='en', **kw: f'http://me/{len(text)}.wav')
        link = speakers.SpeakerLink(cfg.Speaker('10.0.0.5'), answer_fn, speak, listed=True)
        with mock.patch.object(speakers.api, 'APIClient', FakeClient):
            link.start()
            for _ in range(50):
                await asyncio.sleep(0.01)
                if FakeClient.instances and FakeClient.instances[0].handlers:
                    break
        return link, FakeClient.instances[0]

    async def test_one_command(self):
        heard = []

        def answer_fn(audio, spoke, asked=None, prefer=None, wake=''):
            heard.append((len(audio), spoke))
            return mock.Mock(heard='turn on office lamp', reply='Office Lamp is on.', handled=True, stt_s=0.1, homehub_s=0.1, lang='en', asked=None)

        link, c = await self.connected_link(answer_fn)
        self.assertEqual(link.name, 'Test Speaker')
        self.assertTrue(link.connected)
        port = await c.handlers['handle_start']('conv1', 0, None, 'okay nabu')
        self.assertEqual(port, 0)
        for ch in chunks(tone(0.5, False) + tone(1, True) + tone(2, False)):
            await c.handlers['handle_audio'](ch, None)
        for _ in range(100):
            await asyncio.sleep(0.01)
            if c.events and c.events[-1][0] == 'VOICE_ASSISTANT_RUN_END':
                break
        kinds = [k for k, _ in c.events]
        self.assertEqual(kinds, [
            'VOICE_ASSISTANT_RUN_START', 'VOICE_ASSISTANT_STT_START', 'VOICE_ASSISTANT_STT_VAD_START',
            'VOICE_ASSISTANT_STT_VAD_END', 'VOICE_ASSISTANT_STT_END', 'VOICE_ASSISTANT_INTENT_START',
            'VOICE_ASSISTANT_INTENT_END', 'VOICE_ASSISTANT_TTS_START', 'VOICE_ASSISTANT_TTS_END', 'VOICE_ASSISTANT_RUN_END',
        ])
        self.assertEqual(dict(c.events)['VOICE_ASSISTANT_STT_END'], {'text': 'turn on office lamp'})
        self.assertEqual(dict(c.events)['VOICE_ASSISTANT_TTS_END'], {'url': 'http://me/18.wav'})
        self.assertEqual(heard[0][1], True)
        self.assertAlmostEqual(heard[0][0] / BYTES_PER_SECOND, 0.4 + 1 + 0.3, delta=0.1, msg='only the speech')
        self.assertEqual(dict(c.events)['VOICE_ASSISTANT_INTENT_END'].get('continue_conversation'), '0')
        link.task.cancel()

    async def test_a_speaker_that_plays_only_flac_gets_flac(self):
        # The Voice PE, 2026-11-26: it fetched the WAV reply, logged "Could not determine audio file type"
        # and said nothing. Its media player lists FLAC only.
        asked = []

        def speak(text, host, lang='en', **kw):
            asked.append(kw)
            return 'http://me/reply.flac' if kw.get('flac') else 'http://me/reply.wav'

        def answer_fn(audio, spoke, asked=None, prefer=None, wake=''):
            return mock.Mock(heard='turn off office light', reply='Office Lamp is off.', handled=True, stt_s=0, homehub_s=0, lang='en', asked=None)

        FakeClient.media_formats = ['flac', 'flac']
        FakeClient.voice_flags = 1 | 16   # voice assistant, announce
        link, c = await self.connected_link(answer_fn, speak)
        self.assertTrue(link.flac)
        self.assertEqual((await self.say(c, 1, 'Okay Nabu'))['VOICE_ASSISTANT_TTS_END'], {'url': 'http://me/reply.flac'})
        self.assertTrue(await link.announce('Time for your pills.', 'en'))
        self.assertEqual(c.events[-1][1]['url'], 'http://me/reply.flac')
        # The answer as it comes; the announcement at a person's pace (said so by a voice that can).
        self.assertEqual(asked, [{'flac': True}, {'flac': True, 'paced': True}])
        link.task.cancel()

    async def test_a_speaker_that_doesnt_list_formats_gets_wav(self):
        # Ava lists none and plays the WAV, as before.
        for formats in ([], ['wav', 'flac']):
            FakeClient.instances.clear()
            FakeClient.media_formats = formats
            asked = []

            def speak(text, host, lang='en', **kw):
                asked.append(kw)
                return 'http://me/reply.wav'

            def answer_fn(audio, spoke, asked=None, prefer=None, wake=''):
                return mock.Mock(heard='turn off office light', reply='Office Lamp is off.', handled=True, stt_s=0, homehub_s=0, lang='en', asked=None)

            link, c = await self.connected_link(answer_fn, speak)
            self.assertFalse(link.flac)
            await self.say(c, 1, 'Okay Nabu')
            self.assertEqual(asked, [{}], formats)
            link.task.cancel()

    async def say(self, c, n, wake=None):
        c.events.clear()
        await c.handlers['handle_start'](f'conv{n}', 0, None, wake)
        for ch in chunks(tone(0.5, False) + tone(1, True) + tone(2, False)):
            await c.handlers['handle_audio'](ch, None)
        for _ in range(200):
            await asyncio.sleep(0.01)
            if c.events and c.events[-1][0] == 'VOICE_ASSISTANT_RUN_END':
                return dict(c.events)

    def slow_speak(self, kept=()):
        """A speak() for a slow voice: only what's in `kept` is ready, and each reply plays 2 s."""
        made, prepared = [], []

        def speak(text, host, lang='en', **kw):
            made.append(text)
            return f'http://me/{len(made)}.wav'
        speak.ready = lambda text, lang='en': text in kept
        speak.prepare = lambda text, lang='en': prepared.append(text)
        speak.seconds = lambda url: 0.05
        return speak, made, prepared

    async def test_a_slow_reply_not_ready_is_said_short_and_made_for_next_time(self):
        # The Cantonese voice took 7 s to make 開咗書房角屋頭燈，十五分鐘後熄。 (Pi, 2026-11-28).
        from homehub_voice import speakers
        speak, made, prepared = self.slow_speak(kept={'好，開咗。'})

        def answer_fn(audio, spoke, asked=None, prefer=None, wake=''):
            return speakers.Answer('開書房角屋頭燈', '開咗書房角屋頭燈，十五分鐘後熄。', True, lang='yue', short='好，開咗。')

        link, c = await self.connected_link(answer_fn, speak)
        events = await self.say(c, 1, '老友')
        self.assertEqual(events['VOICE_ASSISTANT_TTS_START'], {'text': '好，開咗。'})
        self.assertEqual(made, ['好，開咗。'])
        await asyncio.sleep(0.05)
        self.assertEqual(prepared, ['開咗書房角屋頭燈，十五分鐘後熄。'], 'the whole reply is ready next time')
        link.task.cancel()

    async def test_a_reply_ready_is_said_whole(self):
        from homehub_voice import speakers
        speak, made, prepared = self.slow_speak(kept={'好，開咗。', '開咗書房燈。'})

        def answer_fn(audio, spoke, asked=None, prefer=None, wake=''):
            return speakers.Answer('開書房燈', '開咗書房燈。', True, lang='yue', short='好，開咗。')

        link, c = await self.connected_link(answer_fn, speak)
        await self.say(c, 1, '老友')
        self.assertEqual((made, prepared), (['開咗書房燈。'], []))
        link.task.cancel()

    async def test_a_slow_reply_of_two_sentences_is_said_one_at_a_time(self):
        from homehub_voice import speakers
        speak, made, _ = self.slow_speak()

        def answer_fn(audio, spoke, asked=None, prefer=None, wake=''):
            return speakers.Answer('係啦', '開咗書房角落頭燈。 下次我會記得「書房角屋頭燈」。', True, lang='yue')

        FakeClient.voice_flags = 1 | 16   # voice assistant, announce
        link, c = await self.connected_link(answer_fn, speak)
        events = await self.say(c, 1)
        self.assertEqual(events['VOICE_ASSISTANT_TTS_START'], {'text': '開咗書房角落頭燈。'})
        for _ in range(100):
            await asyncio.sleep(0.01)
            if c.events[-1][0] == 'ANNOUNCE':
                break
        self.assertEqual(c.events[-1], ('ANNOUNCE', {'url': 'http://me/2.wav', 'text': '下次我會記得「書房角屋頭燈」。'}))
        self.assertEqual(made, ['開咗書房角落頭燈。', '下次我會記得「書房角屋頭燈」。'])
        link.task.cancel()

    async def test_a_question_or_a_speaker_that_cant_announce_gets_the_whole_reply(self):
        from homehub_voice import speakers
        for flags, asked in ((1, None), (1 | 16, 'confirm:c1|on')):
            FakeClient.instances.clear()
            FakeClient.voice_flags = flags
            speak, made, _ = self.slow_speak()

            def answer_fn(audio, spoke, a=None, prefer=None, wake='', asked=asked):
                return speakers.Answer('開燈', '有兩盞燈。 你想開邊盞？', False, lang='yue', asked=asked)

            link, c = await self.connected_link(answer_fn, speak)
            await self.say(c, 1)
            await asyncio.sleep(0.1)
            self.assertEqual(made, ['有兩盞燈。 你想開邊盞？'], (flags, asked))
            self.assertNotIn('ANNOUNCE', [k for k, _ in c.events])
            link.task.cancel()

    async def test_a_reply_heard_back_wakes_nothing_but_an_answer_is_still_heard(self):
        # 開咗廚房燈 then a run labelled 老友 on the Voice PE (2026-11-28): while the reply plays, ignored. The
        # Voice PE labels the answer to its own question 老友 too, and that one is answered.
        from homehub_voice import speakers
        heard = []

        def answer_fn(audio, spoke, asked=None, prefer=None, wake=''):
            heard.append(asked)
            if len(heard) == 1:
                return mock.Mock(heard='開廚房燈', reply='係咪要開廚房燈？', handled=False, stt_s=0, homehub_s=0, lang='yue', asked='confirm:c1|on')
            return mock.Mock(heard='係', reply='開咗廚房燈。', handled=True, stt_s=0, homehub_s=0, lang='yue', asked=None)

        with mock.patch.object(speakers, 'PLAY_START_S', 5.0):
            link, c = await self.connected_link(answer_fn)
            await self.say(c, 1, '老友')
            answer = await self.say(c, 2, '老友')   # straight after the question, labelled 老友
            self.assertEqual(heard, [None, 'confirm:c1|on'], 'the answer is heard')
            self.assertIn('VOICE_ASSISTANT_TTS_START', answer)
            echo = await self.say(c, 3, '老友')     # while 開咗廚房燈 plays
            self.assertEqual(len(heard), 2, 'not heard')
            self.assertNotIn('VOICE_ASSISTANT_TTS_START', echo)
        link.task.cancel()

    async def test_the_rest_isnt_said_once_woken_again(self):
        from homehub_voice import speakers
        speak, made, _ = self.slow_speak()
        speak.seconds = lambda url: 0.3

        def answer_fn(audio, spoke, asked=None, prefer=None, wake=''):
            return speakers.Answer('係啦', '開咗書房燈。 下次我會記得。', True, lang='yue')

        FakeClient.voice_flags = 1 | 16
        link, c = await self.connected_link(answer_fn, speak)
        await self.say(c, 1)
        await c.handlers['handle_start']('conv2', 0, None, '老友')   # woken while the first sentence plays
        await asyncio.sleep(1.3)
        self.assertNotIn('ANNOUNCE', [k for k, _ in c.events])
        link.task.cancel()

    async def test_a_vietnamese_wake_word_asks_for_vietnamese(self):
        langs = []

        def answer_fn(audio, spoke, asked=None, prefer=None, wake=''):
            langs.append(prefer)
            return mock.Mock(heard='bật đèn bếp', reply='Đã bật đèn bếp.', handled=True, stt_s=0, homehub_s=0, lang='vi', asked=None)

        link, c = await self.connected_link(answer_fn)
        await self.say(c, 1, 'Xin Chào')
        await self.say(c, 2, 'Okay Nabu')
        await self.say(c, 3)
        self.assertEqual(langs, ['vi', None, None])
        link.task.cancel()

    async def test_talk_that_never_stops_gets_no_reply(self):
        # From the tablet, 2026-11-13: "Hey Woman" woken by a TV, then eight seconds of its talk,
        # answered "I heard words, just not ones I know. Try again?".
        handled = [False]

        def answer_fn(audio, spoke, asked=None, prefer=None, wake=''):
            return mock.Mock(heard="I don't want to pay for your drink.", reply="Sorry, I didn't understand that.",
                             handled=handled[0], stt_s=0, homehub_s=0, lang='en', asked=None)

        async def talk(c, n):
            c.events.clear()
            await c.handlers['handle_start'](f'tv{n}', 0, None, 'Hey Woman')
            for ch in chunks(tone(0.3, False) + tone(9, True)):
                await c.handlers['handle_audio'](ch, None)
            for _ in range(300):
                await asyncio.sleep(0.01)
                if c.events and c.events[-1][0] == 'VOICE_ASSISTANT_RUN_END':
                    return dict(c.events)

        link, c = await self.connected_link(answer_fn)
        quiet = await talk(c, 1)
        self.assertNotIn('VOICE_ASSISTANT_TTS_START', quiet)
        # A command in it is still carried out, and said so.
        handled[0] = True
        done = await talk(c, 2)
        self.assertIn('VOICE_ASSISTANT_TTS_START', done)
        # An ordinary command that isn't understood still gets "Sorry".
        handled[0] = False
        short = await self.say(c, 3)
        self.assertIn('VOICE_ASSISTANT_TTS_START', short)
        link.task.cancel()

    def test_wake_language_from_how_it_is_written(self):
        from homehub_voice.pipeline import wake_language
        self.assertEqual(wake_language('老友', ['en', 'yue']), 'yue')
        self.assertEqual(wake_language('喂老友', ['en', 'yue', 'vi']), 'yue')
        self.assertEqual(wake_language('你好', ['en', 'zh']), 'zh')
        self.assertEqual(wake_language('Xin Chào'), 'vi')
        self.assertEqual(wake_language('xin chao'), 'vi')
        self.assertEqual(wake_language('Chào bạn'), 'vi')
        for none in ('Hey Jarvis', 'Okay Nabu', 'Hey Woman', '', None):
            self.assertIsNone(wake_language(none), none)
        self.assertIsNone(wake_language('老友', ['en', 'vi']), 'Cantonese is off')
        # With Cantonese and Mandarin both on, Chinese characters could be either.
        self.assertIsNone(wake_language('老友', ['en', 'yue', 'zh']))
        self.assertIsNone(wake_language('老友'))
        self.assertIsNone(wake_language('Xin Chào', ['en', 'yue']), 'Vietnamese is off')

    async def test_a_name_said_over_a_noisy_room_is_answered(self):
        # From the tablet, 2026-11-26: "Turn on the little lamp for two hours" over a noisy kitchen, heard as
        # eight seconds of "Have fun for your little lamb for 2 hours." It stayed quiet, as for a TV.
        named = [True]

        def answer_fn(audio, spoke, asked=None, prefer=None, wake=''):
            return mock.Mock(heard='Have fun for your little lamb for 2 hours.', reply="Sorry, I didn't understand that.",
                             handled=False, stt_s=0, homehub_s=0, lang='en', asked=None, named=named[0])

        async def talk(c, n):
            c.events.clear()
            await c.handlers['handle_start'](f'kitchen{n}', 0, None, 'Hey Jarvis')
            for ch in chunks(tone(0.3, False) + tone(9, True)):
                await c.handlers['handle_audio'](ch, None)
            for _ in range(300):
                await asyncio.sleep(0.01)
                if c.events and c.events[-1][0] == 'VOICE_ASSISTANT_RUN_END':
                    return dict(c.events)

        link, c = await self.connected_link(answer_fn)
        said = await talk(c, 1)
        self.assertIn('VOICE_ASSISTANT_TTS_START', said, 'answered')
        self.assertEqual(said['VOICE_ASSISTANT_INTENT_END'].get('continue_conversation'), '1', 'and listens once more')
        # Without one of the home's names in it, the same eight seconds is still the room.
        named[0] = False
        link.again = None
        self.assertNotIn('VOICE_ASSISTANT_TTS_START', await talk(c, 2))
        link.task.cancel()

    def test_background_talk(self):
        from homehub_voice.speakers import background_talk
        self.assertTrue(background_talk(8.0, 7.6))
        self.assertFalse(background_talk(8.0, 5.2), 'someone pausing as they speak')
        self.assertFalse(background_talk(3.5, 3.4), 'a command, however much of it is voiced')

    def test_a_few_command_words_over_a_noisy_room_are_answered(self):
        from homehub_voice.speakers import background_talk
        # Heard on Ava on 2026-11-17 while a video played: eight seconds every time.
        tv = "I'm gonna copy, and then you go to here, and you go to cancel this, go to China."
        self.assertTrue(background_talk(8.0, 7.6, tv), 'seventeen words is the room talking')
        for said in ('MỞ ĐÈN ÔNG VUS VU', 'MỞ ĐÈN VUS', 'BẬT ĐÈN VU', 'MỞ ĐÈN VÀ VUA', '开啊皇帝灯。',
                     'mở đèn của nhà vua hai mươi phút', '開主人房燈十分鐘', 'turn on the kitchen lights for ten minutes'):
            self.assertFalse(background_talk(8.0, 7.6, said), said)
        # A few words with nothing of a command in them stay quiet, as before.
        for talk in ('XÍCH VỒN TAY', "I don't want to pay for your drink.", '我哋今日去咗街市'):
            self.assertTrue(background_talk(8.0, 7.6, talk), talk)
        # Long talk stays quiet even with a command word in it; Cantonese is counted in syllables.
        self.assertTrue(background_talk(8.0, 7.6, '我哋今日去咗街市買咗好多嘢返嚟食晏晝開燈'))
        self.assertTrue(background_talk(8.0, 7.6, 'and then she said turn it off before you go to the shops'))
        self.assertTrue(background_talk(8.0, 7.6), 'nothing made out at all')

    async def test_a_question_keeps_listening_and_its_answer_gets_the_name(self):
        from homehub_voice import speakers
        given, langs = [], []

        def answer_fn(audio, spoke, asked=None, prefer=None, wake=''):
            given.append(asked)
            langs.append(prefer)
            if asked is None:   # the light's name alone: ask
                return mock.Mock(heard='廚房燈', reply='你想開定熄廚房燈？', handled=False, stt_s=0, homehub_s=0, lang='yue', asked='廚房燈')
            return mock.Mock(heard='開', reply='開咗廚房燈。', handled=True, stt_s=0, homehub_s=0, lang='yue', asked=None)

        link, c = await self.connected_link(answer_fn)
        first = await self.say(c, 1)
        self.assertEqual(first['VOICE_ASSISTANT_INTENT_END'].get('continue_conversation'), '1')
        second = await self.say(c, 2)
        self.assertEqual(given, [None, '廚房燈'])   # the follow-up knows what was asked
        self.assertEqual(langs, [None, 'yue'], 'and in which language')
        self.assertEqual(second['VOICE_ASSISTANT_INTENT_END'].get('continue_conversation'), '0')
        await self.say(c, 3)   # so it asks again
        self.assertEqual(given[-1], None, 'answered once, then forgotten')

        # Too late: the question is forgotten.
        link.asked = (link.asked[0], link.asked[1] - speakers.FOLLOW_UP_S - 1, link.asked[2])
        await self.say(c, 4)
        self.assertEqual(given[-1], None)
        link.task.cancel()

    async def test_not_understood_listens_once_more_in_the_same_language(self):
        # From the tablet, 2026-11-14: 熄阿亮床头灯 not understood, then said again,
        # and the Vietnamese wake word answered "Xin lỗi, tôi không hiểu".
        from homehub_voice import speakers
        langs, handled = [], [False]

        def answer_fn(audio, spoke, asked=None, prefer=None, wake=''):
            langs.append(prefer)
            return mock.Mock(heard='熄阿亮床头灯', reply='唔好意思，我聽唔明。' if not handled[0] else '熄咗亞娘床頭燈。',
                             handled=handled[0], stt_s=0, homehub_s=0, lang='yue', asked=None)

        link, c = await self.connected_link(answer_fn)
        first = await self.say(c, 1, '老友')
        self.assertEqual(first['VOICE_ASSISTANT_INTENT_END'].get('continue_conversation'), '1')
        second = await self.say(c, 2)   # no wake word
        self.assertEqual(langs, [None, 'yue'], 'the second try is in the first one\'s language')
        self.assertEqual(second['VOICE_ASSISTANT_INTENT_END'].get('continue_conversation'), '0', 'only one more try')

        # Understood on the second try: done, nothing more.
        await self.say(c, 3, '老友')
        handled[0] = True
        done = await self.say(c, 4)
        self.assertEqual(done['VOICE_ASSISTANT_INTENT_END'].get('continue_conversation'), '0')

        # A new wake word picks its own language, and a late second try is a fresh start.
        handled[0] = False
        await self.say(c, 5, '老友')
        # Said a while after the reply: one in another language straight after it is its echo (EchoWakeTest).
        link.one_answers.reply = None
        await self.say(c, 6, 'Xin Chào')
        self.assertEqual(langs[-1], 'vi')
        await self.say(c, 7, '老友')
        link.again = (link.again[0] - speakers.FOLLOW_UP_S - 1, link.again[1])
        await self.say(c, 8)
        self.assertEqual(langs[-1], None)
        link.task.cancel()

    async def test_a_guessed_language_is_not_held_to_on_the_second_try(self):
        # Cantonese and Mandarin both on, and neither understood: the reply's language was a guess.
        langs = []

        def answer_fn(audio, spoke, asked=None, prefer=None, wake=''):
            langs.append(prefer)
            return mock.Mock(heard='今日食乜嘢', reply='唔好意思，我聽唔明。', handled=False, stt_s=0, homehub_s=0,
                             lang='yue', asked=None, unsure=True, label='zh', passes=2)

        link, c = await self.connected_link(answer_fn)
        first = await self.say(c, 1, '老友')
        self.assertEqual(first['VOICE_ASSISTANT_INTENT_END'].get('continue_conversation'), '1')
        await self.say(c, 2)
        self.assertEqual(langs, [None, None])
        link.task.cancel()

    async def test_talk_with_nothing_of_a_command_in_it_gets_no_reply(self):
        def answer_fn(audio, spoke, asked=None, prefer=None, wake=''):
            return mock.Mock(heard="I don't want to pay for your drink.", reply="Sorry, I didn't understand that.",
                             handled=False, stt_s=0, homehub_s=0, lang='en', asked=None, chatter=True)

        link, c = await self.connected_link(answer_fn)
        events = await self.say(c, 1, 'Hey Woman')
        self.assertNotIn('VOICE_ASSISTANT_TTS_START', events)
        self.assertIsNone(link.again, 'and no second try')
        link.task.cancel()

    async def test_english_tv_after_a_cantonese_wake_word_gets_no_reply(self):
        # 2026-11-18: 老友 woke to English TV, said "I heard words, just not ones I know. Try again?",
        # listened again without the wake word, heard more TV, and said it again.
        heard = ['Better day outside. Healthy. Mm-hmm. Wow.']

        def answer_fn(audio, spoke, asked=None, prefer=None, wake=''):
            return mock.Mock(heard=heard[0], reply="I heard words, just not ones I know. Try again?",
                             handled=False, stt_s=0, homehub_s=0, lang='en', asked=None, chatter=False)

        link, c = await self.connected_link(answer_fn)
        events = await self.say(c, 1, '老友')
        self.assertNotIn('VOICE_ASSISTANT_TTS_START', events)
        self.assertIsNone(link.again, 'and no second try')
        self.assertEqual(c.events[-1][0], 'VOICE_ASSISTANT_RUN_END', 'the run still ends')

        # After an English wake word the same words are answered, as before.
        events = await self.say(c, 2, 'Hey Woman')
        self.assertIn('VOICE_ASSISTANT_TTS_START', events)

        # A command in English after 老友 is still answered when it's missed.
        heard[0] = 'Turn on the garden fountain.'
        events = await self.say(c, 3, '老友')
        self.assertIn('VOICE_ASSISTANT_TTS_START', events)
        link.task.cancel()

    async def test_english_tv_on_the_second_try_gets_no_reply(self):
        replies = iter([
            mock.Mock(heard='熄卓', reply='唔好意思，我聽唔明。', handled=False, stt_s=0, homehub_s=0, lang='yue', asked=None, chatter=False),
            mock.Mock(heard='Yeah, good night then.', reply="I heard words, just not ones I know. Try again?",
                      handled=False, stt_s=0, homehub_s=0, lang='en', asked=None, chatter=False),
        ])

        link, c = await self.connected_link(lambda *a, **k: next(replies))
        first = await self.say(c, 1, '老友')
        self.assertIn('VOICE_ASSISTANT_TTS_START', first, 'a real miss is answered')
        second = await self.say(c, 2)
        self.assertNotIn('VOICE_ASSISTANT_TTS_START', second, 'English TV on the second try')
        link.task.cancel()

    async def test_it_doesnt_take_its_own_reply_for_a_command(self):
        replies = iter([
            mock.Mock(heard='熄卓', reply='唔好意思，我聽唔明。', handled=False, stt_s=0, homehub_s=0, lang='yue', asked=None, chatter=False),
            mock.Mock(heard='唔好意思我听唔明', reply='唔好意思，我聽唔明。', handled=False, stt_s=0, homehub_s=0, lang='yue', asked=None, chatter=False),
        ])

        link, c = await self.connected_link(lambda *a, **k: next(replies))
        first = await self.say(c, 1, '老友')
        self.assertIn('VOICE_ASSISTANT_TTS_START', first, 'a real miss is answered')
        second = await self.say(c, 2)
        self.assertNotIn('VOICE_ASSISTANT_TTS_START', second, 'its own words, heard back')
        link.task.cancel()

    async def test_its_words_said_back_after_a_new_wake_word_are_answered(self):
        """2026-12-04: "Tắt đèn nào?", then 20 s later Xin Chào and "TẮT ĐÈN" again: the person, not an echo."""
        replies = iter([
            mock.Mock(heard='TẮT ĐÈN', reply='Tắt đèn nào?', handled=False, stt_s=0, homehub_s=0, lang='vi', asked=None, chatter=False),
            mock.Mock(heard='TẮT ĐÈN', reply='Tắt đèn nào?', handled=False, stt_s=0, homehub_s=0, lang='vi', asked=None, chatter=False),
        ])

        link, c = await self.connected_link(lambda *a, **k: next(replies))
        first = await self.say(c, 1, 'Xin Chào')
        self.assertIn('VOICE_ASSISTANT_TTS_START', first)
        link.said_until -= 20   # the reply ended 20 s ago
        link.again = None       # and its second try is over
        second = await self.say(c, 2, 'Xin Chào')
        self.assertIn('VOICE_ASSISTANT_TTS_START', second, 'answered, not taken for its own reply')
        link.task.cancel()

    async def test_woken_by_a_noise_it_stays_quiet(self):
        def answer_fn(audio, spoke, asked=None, prefer=None, wake=''):
            return mock.Mock(heard='', reply="Sorry, I didn't catch that.", handled=False, stt_s=0, homehub_s=0, lang='en', asked=None)

        link, c = await self.connected_link(answer_fn)
        events = await self.say(c, 1)
        self.assertNotIn('VOICE_ASSISTANT_TTS_START', events)
        self.assertNotIn('VOICE_ASSISTANT_ERROR', events)
        self.assertEqual(c.events[-1][0], 'VOICE_ASSISTANT_RUN_END', 'the run still ends')
        # Not straight after the speech ended: a Voice PE still turning its microphone off ignores the end,
        # and is stuck blinking blue, deaf to its wake word.
        names = [e[0] for e in c.events]
        vad_end = c.event_times[len(names) - 1 - names[::-1].index('VOICE_ASSISTANT_STT_VAD_END')]
        self.assertGreaterEqual(c.event_times[-1] - vad_end, MIC_STOP_S - 0.01)
        link.task.cancel()

    async def test_woken_to_a_near_silent_room_it_stays_quiet_without_asking_homehub(self):
        # Voice PE, 2026-11-27: woken by a TV, then 0.2 s voiced at 0.013, which Whisper wrote as
        # "Good night.", and the scene ran.
        asked = []

        def answer_fn(audio, spoke, asked_=None, prefer=None, wake=''):
            asked.append(1)
            return mock.Mock(heard='Good night.', reply='Ran Good night.', handled=True, stt_s=0, homehub_s=0, lang='en', asked=None)

        link, c = await self.connected_link(answer_fn)
        await c.handlers['handle_start']('q1', 0, None, 'Okay Nabu')
        quiet = (np.sin(np.arange(1600) * 0.2) * 300).astype(np.int16).tobytes()   # about 0.013
        for ch in chunks(tone(0.3, False) + quiet * 2 + tone(2, False)):
            await c.handlers['handle_audio'](ch, None)
        for _ in range(300):
            await asyncio.sleep(0.01)
            if c.events and c.events[-1][0] == 'VOICE_ASSISTANT_RUN_END':
                break
        self.assertEqual(asked, [])
        self.assertNotIn('VOICE_ASSISTANT_TTS_START', dict(c.events))
        # Someone speaking is still heard.
        events = await self.say(c, 2)
        self.assertIn('VOICE_ASSISTANT_TTS_START', events)
        self.assertEqual(asked, [1])
        link.task.cancel()

    def test_near_silence(self):
        from homehub_voice.speakers import near_silence
        self.assertTrue(near_silence(0.2, 0.013))
        self.assertFalse(near_silence(0.2, 0.36), 'a short loud word')
        self.assertFalse(near_silence(1.5, 0.02), 'quiet but long speech')

    async def test_a_voice_pe_s_wake_words_and_sensitivity_are_reported_and_changed(self):
        ww = lambda i, n: mock.Mock(id=i, wake_word=n, trained_languages=[])  # noqa: E731
        FakeClient.voice_config = mock.Mock(available_wake_words=[ww('lao_you', '老友'), ww('xin_chao', 'Xin Chào'), ww('okay_nabu', 'Okay Nabu'), ww('stop', 'Stop')],
                                            active_wake_words=['lao_you', 'okay_nabu'])
        levels = ['Slightly sensitive', 'Moderately sensitive', 'Very sensitive']
        FakeClient.entities = [mock.Mock(spec=['object_id', 'key', 'options'], object_id='wake_word_sensitivity', key=7, options=levels)]
        FakeClient.states = {7: 'Slightly sensitive'}
        link, c = await self.connected_link(lambda *a, **k: None)
        for _ in range(50):
            await asyncio.sleep(0.01)
            if link.connected:
                break
        self.assertEqual(link.wake_words, [{'id': 'lao_you', 'name': '老友', 'on': True}, {'id': 'xin_chao', 'name': 'Xin Chào', 'on': False},
                                           {'id': 'okay_nabu', 'name': 'Okay Nabu', 'on': True}], 'Stop, for timers, is left out')
        self.assertEqual((link.sensitivity, link.sensitivities), ('Slightly sensitive', levels))

        self.assertTrue(await link.apply({'wakeWords': ['lao_you', 'nonsense'], 'sensitivity': 'Moderately sensitive'}))
        self.assertIn(('SET_WAKE_WORDS', ['lao_you']), c.events)
        self.assertIn(('SELECT', (7, 'Moderately sensitive')), c.events)
        self.assertEqual([w['id'] for w in link.wake_words if w['on']], ['lao_you'])
        self.assertEqual(link.sensitivity, 'Moderately sensitive')
        # Already so: nothing sent. None at all, or a level it doesn't have: left as it is.
        n = len(c.events)
        self.assertFalse(await link.apply({'wakeWords': ['lao_you'], 'sensitivity': 'Moderately sensitive'}))
        self.assertFalse(await link.apply({'wakeWords': [], 'sensitivity': 'Loud'}))
        self.assertEqual(len(c.events), n)
        link.task.cancel()

    async def player_link(self, volume=0.75):
        """A connected speaker with a media player at this volume, as a Voice PE has."""
        from aioesphomeapi import MediaPlayerEntityState, MediaPlayerInfo
        FakeClient.voice_flags = 1 | 16 | 32
        FakeClient.entities = [MediaPlayerInfo(key=9, object_id='media_player', name='Media Player')]
        link, c = await self.connected_link(lambda *a, **k: None)
        for _ in range(50):
            await asyncio.sleep(0.01)
            if link.connected:
                break
        c.on_state(MediaPlayerEntityState(key=9, volume=volume))
        return link, c

    async def test_reminders_and_pages_are_said_louder_then_the_volume_goes_back(self):
        link, c = await self.player_link(0.75)
        self.assertEqual(link.player_volume, 0.75)
        # Nothing chosen: said at its own volume.
        self.assertTrue(await link.announce('Pills', 'en'))
        self.assertFalse(any(e[0] == 'VOLUME' for e in c.events))
        # Chosen in Settings: up for the reminder, then back.
        self.assertFalse(await link.apply({'announceVolume': 100}), 'nothing changed on the speaker itself')
        self.assertEqual(link.announce_volume, 100)
        c.events.clear()
        self.assertTrue(await link.announce('Đến giờ uống thuốc rồi. Đã uống thuốc chưa?', 'vi', ask=6))
        kinds = [e[0] for e in c.events]
        self.assertEqual(kinds, ['VOLUME', 'ANNOUNCE', 'VOLUME'])
        self.assertEqual(c.events[0][1], (9, 1.0))
        self.assertEqual(c.events[2][1], (9, 0.75))
        self.assertEqual(link.player_volume, 0.75)
        link.task.cancel()

    async def test_a_quieter_choice_or_a_failed_announcement_leaves_or_puts_the_volume_back(self):
        link, c = await self.player_link(0.9)
        await link.apply({'announceVolume': 80})
        self.assertTrue(await link.announce('Pills', 'en'))
        self.assertFalse(any(e[0] == 'VOLUME' for e in c.events), 'already louder than the choice: never turned down')

        await link.apply({'announceVolume': 100})

        async def fails(*a, **k):
            raise ConnectionError('gone')
        c.send_voice_assistant_announcement_await_response = fails
        c.events.clear()
        self.assertFalse(await link.announce('Pills', 'en'))
        self.assertEqual([e for e in c.events if e[0] == 'VOLUME'], [('VOLUME', (9, 1.0)), ('VOLUME', (9, 0.9))])
        # Out of range or not a number: its own volume.
        for bad in (0, 101, '100', True, None):
            await link.apply({'announceVolume': bad})
            self.assertIsNone(link.announce_volume, bad)
        link.task.cancel()

    async def test_two_announcements_at_once_go_back_to_the_volume_before_both(self):
        link, c = await self.player_link(0.6)
        await link.apply({'announceVolume': 95})
        slow = asyncio.Event()

        async def waits(media_id, timeout, text='', preannounce_media_id='', start_conversation=False):
            c.events.append(('ANNOUNCE', {'text': text}))
            await slow.wait()
            return mock.Mock(success=True)
        c.send_voice_assistant_announcement_await_response = waits
        first = asyncio.create_task(link.announce('Dinner', 'en'))
        await asyncio.sleep(0.05)
        second = asyncio.create_task(link.announce('Pills', 'en'))
        await asyncio.sleep(0.05)
        slow.set()
        await asyncio.gather(first, second)
        self.assertEqual([e[1] for e in c.events if e[0] == 'VOLUME'], [(9, 0.95), (9, 0.6)])
        link.task.cancel()

    async def test_listening_after_a_reminder_isnt_counted_as_a_wake(self):
        sent = []

        def answer_fn(audio, spoke, asked=None, prefer=None, wake=''):
            sent.append((asked, wake))
            return mock.Mock(heard='rồi', reply='Dạ, đã ghi lại.', handled=True, stt_s=0.1, homehub_s=0.1, lang='vi', asked=None, quiet=False)

        FakeClient.voice_flags = 1 | 16 | 32
        link, c = await self.connected_link(answer_fn)
        self.assertTrue(await link.announce('Đã uống thuốc chưa?', 'vi', ask=6))
        with self.assertLogs('homehub-voice', 'INFO') as logs:
            await c.handlers['handle_start']('a1', 0, None, '老友')
            self.assertTrue(link.run.answering)
            self.assertEqual(link.run.tag, 'listening again')
            for ch in chunks(tone(0.3, False) + tone(0.8, True) + tone(2, False)):
                await c.handlers['handle_audio'](ch, None)
            for _ in range(200):
                await asyncio.sleep(0.01)
                if c.events and c.events[-1][0] == 'VOICE_ASSISTANT_RUN_END':
                    break
        self.assertFalse(any(' woke' in l for l in logs.output), logs.output)
        self.assertTrue(any('listens again' in l for l in logs.output))
        self.assertEqual(sent, [('ask:6', '')], 'no wake word was said, so none is sent to HomeHub')
        link.task.cancel()

    async def test_words_that_arent_the_answer_to_a_reminder_get_no_reply(self):
        def answer_fn(audio, spoke, asked=None, prefer=None, wake=''):
            return mock.Mock(heard='NHÀ MÌNH OPE FORM RÂY', reply='Xin lỗi, tôi không hiểu.', handled=False, stt_s=0.1, homehub_s=0.1,
                             lang='vi', asked=None, quiet=True)

        FakeClient.voice_flags = 1 | 16 | 32
        link, c = await self.connected_link(answer_fn)
        self.assertTrue(await link.announce('Đã uống thuốc chưa?', 'vi', ask=6))
        c.events.clear()
        await c.handlers['handle_start']('a1', 0, None, '老友')
        for ch in chunks(tone(0.3, False) + tone(1.5, True) + tone(2, False)):
            await c.handlers['handle_audio'](ch, None)
        for _ in range(200):
            await asyncio.sleep(0.01)
            if c.events and c.events[-1][0] == 'VOICE_ASSISTANT_RUN_END':
                break
        kinds = [k for k, _ in c.events]
        self.assertNotIn('VOICE_ASSISTANT_TTS_START', kinds, 'nothing said')
        self.assertEqual(kinds[-1], 'VOICE_ASSISTANT_RUN_END')
        self.assertIsNone(link.again, 'and no second try: the reminder asks again itself')
        link.task.cancel()

    async def test_a_wake_that_came_to_nothing_is_kept_but_not_a_command_or_a_listen_after_a_question(self):
        kept = []

        class Keeper:
            def keep(self, pcm, wake, why, heard, speaker=''):
                kept.append((wake, why, heard, len(pcm) > 0))

        replies = iter([
            mock.Mock(heard='I don\'t know, I don\'t work at the weather.', reply='', handled=False, stt_s=0.1, homehub_s=0.1, lang='en', asked=None, chatter=True, quiet=False),
            mock.Mock(heard='turn on office lamp', reply='Office Lamp is on.', handled=True, stt_s=0.1, homehub_s=0.1, lang='en', asked=None, quiet=False),
            mock.Mock(heard='NHÀ MÌNH', reply='', handled=False, stt_s=0.1, homehub_s=0.1, lang='vi', asked=None, quiet=True),
        ])
        FakeClient.voice_flags = 1 | 16 | 32
        link, c = await self.connected_link(lambda *a, **k: next(replies))
        link.false_wakes = Keeper()

        async def one(wake):
            c.events.clear()
            await c.handlers['handle_start']('c', 0, None, wake)
            for ch in chunks(tone(0.3, False) + tone(1.0, True) + tone(2, False)):
                await c.handlers['handle_audio'](ch, None)
            for _ in range(200):
                await asyncio.sleep(0.01)
                if c.events and c.events[-1][0] == 'VOICE_ASSISTANT_RUN_END':
                    break

        await one('老友')
        await one('老友')
        self.assertTrue(await link.announce('Đã uống thuốc chưa?', 'vi', ask=6))
        await one('老友')
        self.assertEqual(kept, [('老友', 'talk', "I don't know, I don't work at the weather.", True)])
        link.task.cancel()

    async def test_a_speaker_without_wake_word_settings_reports_none(self):
        link, c = await self.connected_link(lambda *a, **k: None)
        for _ in range(50):
            await asyncio.sleep(0.01)
            if link.connected:
                break
        self.assertEqual((link.wake_words, link.sensitivity), ([], None))
        self.assertFalse(await link.apply({'wakeWords': ['okay_nabu'], 'sensitivity': 'Very sensitive'}))
        link.task.cancel()

    async def test_failure_still_ends_run(self):
        def boom(audio, spoke, asked=None, prefer=None, wake=''):
            raise RuntimeError('whisper crashed')

        link, c = await self.connected_link(boom)
        await c.handlers['handle_start']('conv1', 0, None, None)
        await c.handlers['handle_stop'](False)
        for _ in range(100):
            await asyncio.sleep(0.01)
            if c.events and c.events[-1][0] == 'VOICE_ASSISTANT_RUN_END':
                break
        kinds = [k for k, _ in c.events]
        self.assertIn('VOICE_ASSISTANT_ERROR', kinds)
        self.assertEqual(kinds[-1], 'VOICE_ASSISTANT_RUN_END')
        link.task.cancel()

    async def test_a_run_the_speaker_stops_is_ended_so_it_stops_spinning(self):
        from homehub_voice import speakers

        answered = []
        with mock.patch.object(speakers, 'MIC_STOP_S', 0.05):
            link, c = await self.connected_link(lambda *a, **k: answered.append(a))
            with self.assertLogs('homehub-voice', 'INFO') as logs:
                await c.handlers['handle_start']('conv1', 0, None, 'Xin Chào')
                await c.handlers['handle_stop'](True)
                for _ in range(100):
                    await asyncio.sleep(0.01)
                    if c.events and c.events[-1][0] == 'VOICE_ASSISTANT_RUN_END':
                        break
        link.task.cancel()
        kinds = [k for k, _ in c.events]
        self.assertEqual(kinds[-1], 'VOICE_ASSISTANT_RUN_END', 'the speaker is told the run is over')
        self.assertEqual(answered, [], 'nothing is answered')
        self.assertIn('was stopped by the speaker before it was answered', '\n'.join(logs.output))

    async def test_a_run_woken_again_leaves_the_new_one_going(self):
        from homehub_voice import speakers

        with mock.patch.object(speakers, 'MIC_STOP_S', 0.05):
            link, c = await self.connected_link(lambda *a, **k: None)
            with self.assertLogs('homehub-voice', 'INFO') as logs:
                await c.handlers['handle_start']('conv1', 0, None, 'Xin Chào')
                await c.handlers['handle_start']('conv2', 0, None, '老友')
                await asyncio.sleep(0.2)
        link.task.cancel()
        self.assertNotIn('VOICE_ASSISTANT_RUN_END', [k for k, _ in c.events], 'the second wake is still listening')
        self.assertIn('#1 (Xin Chào) was woken again before it was answered', '\n'.join(logs.output))

    async def stuck_run(self, answer_fn, speak=None):
        """A run whose answer or reply never comes in time: the events the speaker hears, and the log."""
        from homehub_voice import speakers

        with mock.patch.object(speakers, 'STUCK_S', 0.2):
            link, c = await self.connected_link(answer_fn, speak)
            with self.assertLogs('homehub-voice', 'INFO') as logs:
                await c.handlers['handle_start']('conv1', 0, None, '老友')
                await c.handlers['handle_stop'](False)
                for _ in range(200):
                    await asyncio.sleep(0.01)
                    if c.events and c.events[-1][0] == 'VOICE_ASSISTANT_RUN_END':
                        break
        link.task.cancel()
        return [k for k, _ in c.events], c.events, '\n'.join(logs.output)

    async def test_a_stuck_answer_ends_the_run_instead_of_spinning(self):
        release = threading.Event()
        self.addCleanup(release.set)

        def stuck(audio, spoke, asked=None, prefer=None, wake=''):
            release.wait(5)
            return mock.Mock(heard='x', reply='x', handled=True, stt_s=0, homehub_s=0, lang='en', asked=None)

        kinds, events, log = await self.stuck_run(stuck)
        self.assertIn('woke', log, 'every wake is logged as it starts')
        self.assertIn('VOICE_ASSISTANT_ERROR', kinds)
        self.assertEqual(dict(events)['VOICE_ASSISTANT_ERROR']['code'], 'bridge-timeout')
        self.assertEqual(kinds[-1], 'VOICE_ASSISTANT_RUN_END', 'the speaker listens for the wake word again')
        self.assertNotIn('VOICE_ASSISTANT_TTS_START', kinds)
        self.assertIn('recognising and answering the command took over', log)

    async def test_a_reply_that_is_never_made_ends_the_run(self):
        release = threading.Event()
        self.addCleanup(release.set)

        def answer_fn(audio, spoke, asked=None, prefer=None, wake=''):
            return mock.Mock(heard='開廚房燈', reply='開咗廚房燈。', short=None, handled=True, stt_s=0, homehub_s=0, lang='yue', asked=None)

        def slow_speak(text, host, lang='en', **kw):
            release.wait(5)
            return 'http://me/late.wav'

        kinds, events, log = await self.stuck_run(answer_fn, slow_speak)
        self.assertIn('VOICE_ASSISTANT_TTS_START', kinds)
        self.assertNotIn('VOICE_ASSISTANT_TTS_END', kinds)
        self.assertEqual(kinds[-2:], ['VOICE_ASSISTANT_ERROR', 'VOICE_ASSISTANT_RUN_END'])
        self.assertIn('making the reply', log)

    async def test_only_the_loudest_of_two_speakers_answers(self):
        from homehub_voice import speakers

        answered = []

        def answer_fn(audio, spoke, asked=None, prefer=None, wake=''):
            answered.append(len(audio))
            return mock.Mock(heard='turn on office lamp', reply='Office Lamp is on.', handled=True, stt_s=0, homehub_s=0, lang='en', asked=None)

        one = speakers.OneAnswers()
        links, clients = [], []
        with mock.patch.object(speakers.api, 'APIClient', FakeClient):
            for host in ('10.0.0.5', '10.0.0.6'):
                link = speakers.SpeakerLink(cfg.Speaker(host), answer_fn, lambda t, h, lang='en': 'http://me/r.wav', listed=True, one_answers=one)
                link.start()
                links.append(link)
            for _ in range(50):
                await asyncio.sleep(0.01)
                if len(FakeClient.instances) == 2 and all(c.handlers for c in FakeClient.instances):
                    break
        near, far = FakeClient.instances

        def speech(volume):
            loud = (np.sin(np.arange(16000) * 0.2) * volume).astype(np.int16).tobytes()
            return tone(0.5, False) + loud + tone(2, False)

        def earlier_commands_were_long_ago():
            for r in one.runs:
                r.started -= 10

        async def say_both(first, second):
            earlier_commands_were_long_ago()
            for c in (first, second):
                c.events.clear()
            await first.handlers['handle_start']('a', 0, None, None)
            await second.handlers['handle_start']('b', 0, None, None)
            for a, b in zip(chunks(speech(9000 if first is near else 2000)), chunks(speech(9000 if second is near else 2000))):
                await first.handlers['handle_audio'](a, None)
                await second.handlers['handle_audio'](b, None)
            for _ in range(300):
                await asyncio.sleep(0.01)
                if all(c.events and c.events[-1][0] == 'VOICE_ASSISTANT_RUN_END' for c in (near, far)):
                    break

        # Whichever wakes first, the nearer (louder) speaker answers and the other goes quiet.
        for first, second in ((far, near), (near, far)):
            answered.clear()
            await say_both(first, second)
            self.assertEqual(len(answered), 1, 'the command is carried out once')
            self.assertIn('VOICE_ASSISTANT_TTS_END', [k for k, _ in near.events])
            far_kinds = [k for k, _ in far.events]
            self.assertNotIn('VOICE_ASSISTANT_TTS_START', far_kinds)
            self.assertEqual(far_kinds[-1], 'VOICE_ASSISTANT_RUN_END', 'the quiet one still ends its run')

        # A speaker alone isn't held up.
        earlier_commands_were_long_ago()
        answered.clear()
        far.events.clear()
        await far.handlers['handle_start']('c', 0, None, None)
        for ch in chunks(speech(2000)):
            await far.handlers['handle_audio'](ch, None)
        for _ in range(300):
            await asyncio.sleep(0.01)
            if far.events and far.events[-1][0] == 'VOICE_ASSISTANT_RUN_END':
                break
        self.assertIn('VOICE_ASSISTANT_TTS_END', [k for k, _ in far.events])
        for link in links:
            link.task.cancel()

    async def test_says_a_reminder_on_a_speaker_that_can(self):
        FakeClient.voice_flags = 1 | 16   # voice assistant, announce
        link, c = await self.connected_link(lambda *a: None)
        self.assertTrue(link.can_announce)
        self.assertTrue(await link.announce('食藥喇', 'yue'))
        self.assertEqual(c.events[-1], ('ANNOUNCE', {'url': 'http://me/3.wav', 'text': '食藥喇'}))
        # Heard back, it isn't a command.
        self.assertEqual(link.said[0], '食藥喇')

    async def test_an_announcement_is_made_with_its_chime_and_a_reply_without(self):
        FakeClient.voice_flags = 1 | 16
        made: list[dict] = []

        def speak(text, host, lang='en', **kw):
            made.append(kw)
            return f'http://me/{len(text)}.wav'
        link, _c = await self.connected_link(lambda *a: None, speak)
        self.assertTrue(await link.announce('Dinner', 'en', chime='bell'))
        self.assertEqual(made[-1].get('chime'), 'bell')
        self.assertTrue(await link.announce('Dinner', 'en'))
        self.assertNotIn('chime', made[-1], 'no chime asked for, none passed: an older speak() still works')

    async def test_a_reminder_that_asks_listens_for_the_answer(self):
        FakeClient.voice_flags = 1 | 16 | 32   # voice assistant, announce, start conversation
        link, c = await self.connected_link(lambda *a: None)
        self.assertTrue(await link.announce('食藥喇 食咗藥未呀？', 'yue', ask=7))
        self.assertTrue(c.events[-1][1].get('listen'))
        self.assertEqual(link.asked[0], 'ask:7')
        self.assertEqual(link.asked[2], 'yue')

    async def test_the_answer_to_a_question_is_given_longer(self):
        FakeClient.voice_flags = 1 | 16 | 32
        link, c = await self.connected_link(lambda *a: None)
        self.assertTrue(await link.announce('亞娘，你冇事吖嘛？', 'yue', ask=3))
        await c.handlers['handle_start']('a1', 0, None, '老友')
        self.assertEqual(link.run.listen.no_speech_s, 8.0)
        await c.handlers['handle_stop'](True)
        link.asked = None
        await c.handlers['handle_start']('c1', 0, None, '老友')
        self.assertEqual(link.run.listen.no_speech_s, 4.0, 'a command after the wake word, as before')
        await c.handlers['handle_stop'](True)
        link.task.cancel()

    async def test_a_question_not_said_is_not_waited_on(self):
        FakeClient.voice_flags = 1 | 16 | 32

        async def fails(*a, **k):
            raise ConnectionError('gone')
        link, c = await self.connected_link(lambda *a: None)
        c.send_voice_assistant_announcement_await_response = fails
        self.assertFalse(await link.announce('亞娘，你冇事吖嘛？', 'yue', ask=3))
        self.assertIsNone(link.asked)
        link.task.cancel()

    async def test_a_speaker_that_cant_listen_after_still_says_it(self):
        FakeClient.voice_flags = 1 | 16
        link, c = await self.connected_link(lambda *a: None)
        self.assertTrue(await link.announce('Pills', 'en', ask=7))
        self.assertNotIn('listen', c.events[-1][1])

    async def test_a_speaker_that_cant_announce_is_not_asked(self):
        link, c = await self.connected_link(lambda *a: None)
        self.assertFalse(link.can_announce)
        self.assertFalse(await link.announce('Pills', 'en'))
        self.assertFalse(any(e[0] == 'ANNOUNCE' for e in c.events))

    async def test_a_reminder_waits_for_a_command_being_answered(self):
        from homehub_voice import speakers

        FakeClient.voice_flags = 1 | 16
        link, c = await self.connected_link(lambda *a: None)
        link.run = speakers.Run(1, 'conv')
        task = asyncio.create_task(link.announce('Pills', 'en'))
        await asyncio.sleep(0.2)
        self.assertFalse(any(e[0] == 'ANNOUNCE' for e in c.events))
        link.run = None
        self.assertTrue(await asyncio.wait_for(task, 2))

    async def test_speakers_say_why_none_said_it(self):
        from homehub_voice import speakers

        made = []

        def make(s, listed):
            link = speakers.SpeakerLink(s, lambda a, sp: None, lambda t, h, lang='en': '', listed)
            link.start = lambda: None
            made.append(link)
            return link

        group = speakers.Speakers([], make, discover=False)
        self.assertEqual(await group.announce('Pills', 'en'), ([], 'no speaker is connected'))
        group.add(cfg.Speaker('10.0.0.5'), True)
        made[0].connected = True
        made[0].name = 'Kitchen'
        said, why = await group.announce('Pills', 'en')
        self.assertEqual(said, [])
        self.assertIn("Kitchen can't say reminders", why)

        async def yes(text, lang):
            return True
        made[0].can_announce = True
        made[0].announce = yes
        self.assertEqual(await group.announce('Pills', 'en'), (['Kitchen'], ''))
        # A page to some rooms: only the speakers named.
        self.assertEqual(await group.announce('Dinner', 'en', None, ['Kitchen']), (['Kitchen'], ''))
        self.assertEqual(await group.announce('Dinner', 'en', None, ['Bedroom']), ([], 'no speaker is connected'))

    async def test_not_a_speaker_is_left_alone(self):
        FakeClient.voice_flags = 0
        from homehub_voice import speakers

        link = speakers.SpeakerLink(cfg.Speaker('10.0.0.6'), lambda a, s: None, lambda t, h: '', listed=False)
        with mock.patch.object(speakers.api, 'APIClient', FakeClient):
            link.start()
            await asyncio.wait_for(link.task, 2)  # returns instead of reconnecting
        self.assertIsNone(FakeClient.instances[0].handlers)
        self.assertFalse(link.usable)

    async def test_status_lists_speakers_only(self):
        from homehub_voice import speakers

        made = []

        def make(s, listed):
            link = speakers.SpeakerLink(s, lambda a, sp: None, lambda t, h: '', listed)
            link.start = lambda: None  # no connection in this test
            made.append(link)
            return link

        group = speakers.Speakers([], make, discover=False)
        group.add(cfg.Speaker('10.0.0.5'), True)
        group.add(cfg.Speaker('10.0.0.6'), False)
        group.add(cfg.Speaker('10.0.0.5'), False)  # the same one, found again
        self.assertEqual(len(made), 2)
        self.assertTrue(group.changed.is_set())
        made[0].connected = True
        made[1].usable = False
        self.assertEqual(group.status(), [{'name': '10.0.0.5', 'address': '10.0.0.5', 'connected': True, 'announce': False}])
        # A Voice PE also says its wake words and how sensitive they are.
        made[0].wake_words = [{'id': 'lao_you', 'name': '老友', 'on': True}]
        made[0].sensitivity, made[0].sensitivities = 'Slightly sensitive', ['Slightly sensitive', 'Very sensitive']
        self.assertEqual(group.status()[0]['wakeWords'], [{'id': 'lao_you', 'name': '老友', 'on': True}])
        self.assertEqual(group.status()[0]['sensitivity'], 'Slightly sensitive')
        # Each speaker gets what HomeHub chose for it, by name.
        asked = []
        async def apply(want):
            asked.append(want)
            return True
        made[0].apply = apply
        made[1].apply = apply
        await group.apply({'10.0.0.5': {'wakeWords': ['lao_you']}, 'Somewhere else': {'wakeWords': ['x']}})
        await group.apply(None)
        self.assertEqual(asked, [{'wakeWords': ['lao_you']}])

    async def test_a_speaker_that_moves_is_followed_to_its_new_address(self):
        # 2026-11-17: Ava's phone changed its network ID and moved from .246 to .20.
        from homehub_voice import speakers

        made = []

        def make(s, listed):
            link = speakers.SpeakerLink(s, lambda a, sp: None, lambda t, h: '', listed)
            link.start = lambda: None
            made.append(link)
            return link

        group = speakers.Speakers([], make, discover=False)
        group.found('Android Voice Assistant', cfg.Speaker('192.168.86.246', 6053))
        old = made[0]
        old.task = asyncio.ensure_future(asyncio.sleep(60))
        group.found('Android Voice Assistant', cfg.Speaker('192.168.86.246', 6053))  # announced again, same place
        self.assertEqual(len(made), 1)
        group.found('Android Voice Assistant', cfg.Speaker('192.168.86.20', 6053))
        self.assertEqual([l.speaker.host for l in group.links.values()], ['192.168.86.20'])
        await asyncio.sleep(0)
        self.assertTrue(old.task.cancelled(), 'the old address is no longer tried')
        # Another speaker's announcement leaves this one alone.
        group.found('Kitchen speaker', cfg.Speaker('192.168.86.30', 6053))
        self.assertEqual(sorted(l.speaker.host for l in group.links.values()), ['192.168.86.20', '192.168.86.30'])
        # The same phone under a second name: moving one name keeps the address the other still has.
        group.found('Android Voice Assistant (2)', cfg.Speaker('192.168.86.20', 6053))
        group.found('Android Voice Assistant', cfg.Speaker('192.168.86.21', 6053))
        self.assertEqual(sorted(l.speaker.host for l in group.links.values()), ['192.168.86.20', '192.168.86.21', '192.168.86.30'])

    async def test_the_minute_check_puts_back_a_speaker_dropped_while_two_traded_names(self):
        # 2026-11-22: Ava on a Pixel and on a tablet, "Android Voice Assistant" and "(2)". When one restarted
        # Ava they traded names, and one name's address flipped .246 → .20 → .246 meanwhile: the link to
        # .20 was dropped, and no announcement came to put it back, so that device stayed unconnected.
        from homehub_voice import speakers

        made = []

        def make(s, listed):
            link = speakers.SpeakerLink(s, lambda a, sp: None, lambda t, h: '', listed)
            link.start = lambda: None
            made.append(link)
            return link

        A, B = 'Android Voice Assistant', 'Android Voice Assistant (2)'
        pixel, tablet = cfg.Speaker('192.168.86.246', 6053), cfg.Speaker('192.168.86.20', 6053)
        group = speakers.Speakers([], make, discover=False)
        hosts = lambda: sorted(l.speaker.host for l in group.links.values())
        # The plain name was the tablet's, then the Pixel's: A follows to .246 and .20's link goes,
        # while B (the tablet's new name) is announced but hasn't answered where it is yet.
        group.found(A, tablet)
        group.found(A, pixel)
        self.assertEqual(hosts(), ['192.168.86.246'], 'the failure, reproduced: the tablet has no link')
        # A minute later every announced name is asked where it is: B is the tablet, and it's back.
        group.check({A: pixel, B: tablet}, {A, B})
        self.assertEqual(hosts(), ['192.168.86.20', '192.168.86.246'])
        # Traded names, both answering: still both, each once.
        group.check({A: tablet, B: pixel}, {A, B})
        self.assertEqual(hosts(), ['192.168.86.20', '192.168.86.246'])
        self.assertEqual(len(group.links), 2)
        # A name that didn't answer this time keeps its link: a blip isn't a goodbye.
        group.check({A: tablet}, {A, B})
        self.assertEqual(hosts(), ['192.168.86.20', '192.168.86.246'])
        # A speaker no longer announced at all (the phone left) is let go.
        group.check({A: tablet}, {A})
        self.assertEqual(hosts(), ['192.168.86.20'])
        # A listed speaker (SPEAKERS) is never dropped by the check.
        listed = speakers.Speakers([cfg.Speaker('10.0.0.9', 6053)], make, discover=False)
        listed.add(cfg.Speaker('10.0.0.9', 6053), True)
        listed.check({}, set())
        self.assertEqual([l.speaker.host for l in listed.links.values()], ['10.0.0.9'])

    async def test_asking_for_an_address_keeps_trying_until_it_answers(self):
        from homehub_voice import speakers
        answers = [None, None, RuntimeError('network'), cfg.Speaker('192.168.86.20', 6053)]
        asked = []

        async def ask():
            asked.append(1)
            a = answers.pop(0)
            if isinstance(a, Exception):
                raise a
            return a

        got = await asyncio.wait_for(speakers.keep_asking(ask, first=0.01, most=0.02), 2)
        self.assertEqual(got.host, '192.168.86.20')
        self.assertEqual(len(asked), 4)




class EnglishVoiceTest(unittest.TestCase):
    def test_the_research_only_voice_is_removed_and_the_new_one_kept(self):
        from homehub_voice import models
        with tempfile.TemporaryDirectory() as d:
            folder = Path(d)
            for name in ['en_US-ljspeech-medium.onnx', 'en_US-ljspeech-medium.onnx.json', *models.OLD_VOICES]:
                (folder / name).write_text('x')
            with mock.patch.object(models, '_fetch') as fetch:
                models.piper_voice(folder / 'en_US-ljspeech-medium.onnx')
            fetch.assert_not_called()   # already there: nothing downloaded
            self.assertEqual(sorted(p.name for p in folder.iterdir()),
                             ['en_US-ljspeech-medium.onnx', 'en_US-ljspeech-medium.onnx.json'])

    def test_the_default_voice_is_public_domain(self):
        from homehub_voice import models
        self.assertIn('ljspeech', models.PIPER)


class CountingVoice:
    """A voice that writes a small WAV and counts what it was asked to say."""
    def __init__(self, model_file=None):
        self.said: list[str] = []
        self.model_file = model_file

    def say(self, text, path):
        import wave
        self.said.append(text)
        with wave.open(str(path), 'wb') as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(16000)
            w.writeframes(text.encode() * 100)


class ChimeTest(unittest.TestCase):
    def test_each_chime_is_a_short_sound_not_too_loud_and_ends_quietly(self):
        from homehub_voice.chimes import CHIMES, LEVEL, samples
        for name in CHIMES:
            s = samples(name, 22050)
            secs = len(s) / 22050
            self.assertTrue(0.15 < secs < 2.0, f'{name}: {secs:.2f}s')
            self.assertLessEqual(int(abs(s.astype(int)).max()), int(LEVEL * 32767) + 1, name)
            self.assertLess(abs(int(s[-1])), 200, f'{name} ends in a click')
        with self.assertRaises(KeyError):
            samples('airhorn', 22050)

    def test_put_before_the_words_at_their_rate_and_left_alone_when_unreadable(self):
        import wave
        from homehub_voice.chimes import GAP_S, put_before, samples
        tmp = Path(tempfile.mkdtemp())
        words = tmp / 'w.wav'
        with wave.open(str(words), 'wb') as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000); w.writeframes(b'\x01\x00' * 16000)
        put_before(words, 'dingdong')
        with wave.open(str(words), 'rb') as r:
            self.assertEqual(r.getframerate(), 16000)
            self.assertEqual(r.getnframes(), len(samples('dingdong', 16000)) + int(16000 * GAP_S) + 16000)
            frames = r.readframes(r.getnframes())
        self.assertTrue(frames.endswith(b'\x01\x00' * 16000), 'the words are kept, after the chime')
        junk = tmp / 'j.wav'
        junk.write_bytes(b'not a wav')
        put_before(junk, 'bell')
        self.assertEqual(junk.read_bytes(), b'not a wav')


class ReplyCacheTest(unittest.TestCase):
    def setUp(self):
        from homehub_voice.replies import ReplyServer
        self.tmp = Path(tempfile.mkdtemp())
        self.server = ReplyServer(0)
        self.addCleanup(self.server.close)

    def speak_fn(self, voices, folder=None, keep=500):
        from homehub_voice.replies import ReplyCache, speak_with
        return speak_with(self.server, ReplyCache(self.tmp / 'cache' if folder is None else folder, keep), voices)

    def served(self, url):
        return (self.server.dir / url.rsplit('/', 1)[1]).read_bytes()

    def test_an_announcement_plays_its_chime_first_and_the_kept_reply_stays_just_the_words(self):
        en = CountingVoice()
        speak = self.speak_fn({'en': en})
        plain = speak('Dinner is ready.', '127.0.0.1')
        chimed = speak('Dinner is ready.', '127.0.0.1', chime='marimba')
        self.assertEqual(en.said, ['Dinner is ready.'], 'made once, kept without the chime')
        self.assertGreater(speak.seconds(chimed), speak.seconds(plain) + 0.5)
        self.assertGreater(len(self.served(chimed)), len(self.served(plain)))

    def test_a_cantonese_announcement_is_paced_and_kept_apart_from_the_same_words_as_an_answer(self):
        class PacingVoice(CountingVoice):
            can_pace = True
            def say(self, text, path, paced=False):
                super().say(('paced:' if paced else '') + text, path)
        yue, en = PacingVoice(), CountingVoice()
        speak = self.speak_fn({'en': en, 'yue': yue})
        speak('卓羲，爸爸話：落嚟食飯喇。', '127.0.0.1', 'yue', paced=True)
        speak('卓羲，爸爸話：落嚟食飯喇。', '127.0.0.1', 'yue', paced=True)
        speak('卓羲，爸爸話：落嚟食飯喇。', '127.0.0.1', 'yue')
        self.assertEqual(yue.said, ['paced:卓羲，爸爸話：落嚟食飯喇。', '卓羲，爸爸話：落嚟食飯喇。'], 'each made once')
        speak('Dinner is ready.', '127.0.0.1', paced=True)
        self.assertEqual(en.said, ['Dinner is ready.'], 'a voice that can’t pace says it as usual')

    def test_the_same_words_asked_for_at_once_are_made_once(self):
        class SlowVoice(CountingVoice):
            def say(self, text, path):
                time.sleep(0.2)
                super().say(text, path)
        yue = SlowVoice()
        speak = self.speak_fn({'en': CountingVoice(), 'yue': yue})
        urls: list[str] = []
        threads = [threading.Thread(target=lambda: urls.append(speak('食飯喇。', '127.0.0.1', 'yue'))) for _ in range(6)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(yue.said, ['食飯喇。'], 'made once for six speakers')
        self.assertEqual(len(set(urls)), 6, 'each speaker gets its own file')
        self.assertEqual(speak._making, {}, 'nothing left waiting')

    def test_a_reply_said_before_is_reused(self):
        en, yue = CountingVoice(), CountingVoice()
        speak = self.speak_fn({'en': en, 'yue': yue})
        first = speak('熄咗廚房燈。', '127.0.0.1', 'yue')
        again = speak('熄咗廚房燈。', '127.0.0.1', 'yue')
        self.assertEqual(yue.said, ['熄咗廚房燈。'], 'made once')
        self.assertNotEqual(first, again, 'each answer gets its own file to play')
        self.assertEqual(self.served(first), self.served(again))
        speak('開咗廚房燈。', '127.0.0.1', 'yue')
        speak('Kitchen lights is on.', '127.0.0.1')
        self.assertEqual(len(yue.said), 2)
        self.assertEqual(en.said, ['Kitchen lights is on.'])

    def test_a_slow_voice_says_whether_a_reply_is_ready_and_can_make_one_ahead(self):
        en, yue = CountingVoice(), CountingVoice()
        yue.slow = True
        speak = self.speak_fn({'en': en, 'yue': yue})
        self.assertFalse(speak.ready('Office lamp is on.'), 'English takes seconds too, made the first time')
        self.assertFalse(speak.ready('好，開咗。', 'yue'))
        speak.prepare('好，開咗。', 'yue')
        self.assertTrue(speak.ready('好，開咗。', 'yue'))
        self.assertEqual(list(self.server.dir.iterdir()), [], 'made ahead, not served')
        url = speak('好，開咗。', '127.0.0.1', 'yue')
        self.assertEqual(yue.said, ['好，開咗。'], 'made once')
        # 16 kHz 16-bit: the words' bytes, half a sample each, plus the half second lead-in.
        self.assertAlmostEqual(speak.seconds(url), len('好，開咗。'.encode()) * 100 / 2 / 16000 + 0.5 + 0.4, places=3)

    def test_each_reply_starts_with_half_a_second_of_silence_and_ends_with_some(self):
        # From the Pi, 2026-11-21: on Ava 開咗啊亮燈 was heard as 啊亮燈, its first words lost. And 2026-12-08: the
        # Voice PE played 熄咗廚房枱面燈 without 燈, stopping a little before the end of what it was given.
        import wave
        speak = self.speak_fn({'en': CountingVoice(), 'yue': CountingVoice()})
        for url in (speak('開咗啊亮燈。', '127.0.0.1', 'yue'), speak('開咗啊亮燈。', '127.0.0.1', 'yue')):
            with wave.open(str(self.server.dir / url.rsplit('/', 1)[1]), 'rb') as r:
                frames = r.readframes(r.getnframes())
            self.assertEqual(frames[:16000], b'\0' * 16000, 'half a second at 16 kHz, 16-bit')
            said = '開咗啊亮燈。'.encode() * 100
            self.assertEqual(frames[16000:16000 + len(said)], said, 'then the reply, whole')
            self.assertEqual(frames[16000 + len(said):], b'\0' * 12800, 'then 0.4 s of silence')
        # The kept copy is as the voice made it, so it isn't given a second lead-in when reused.
        kept = next((self.tmp / 'cache').glob('*.wav'))
        with wave.open(str(kept), 'rb') as r:
            self.assertEqual(r.readframes(r.getnframes()), '開咗啊亮燈。'.encode() * 100)

    def fetch(self, url):
        import urllib.request
        with urllib.request.urlopen(url, timeout=5) as r:
            return r.headers['Content-Type'], r.read()

    def test_replies_are_served_with_types_a_voice_pe_knows(self):
        # It plays nothing labelled 'audio/x-wav', Python's default for .wav.
        speak = self.speak_fn({'en': CountingVoice()})
        self.assertEqual(self.fetch(speak('Office lamp is off.', '127.0.0.1'))[0], 'audio/wav')
        self.assertEqual(self.fetch(speak('Office lamp is off.', '127.0.0.1', flac=True))[0], 'audio/flac')

    def test_flac_replies_are_48_khz_mono_with_their_lead_in(self):
        import av
        speak = self.speak_fn({'en': CountingVoice()})
        for url in (speak('Office lamp is off.', '127.0.0.1', flac=True), speak('Office lamp is off.', '127.0.0.1', flac=True)):
            self.assertTrue(url.endswith('.flac'), 'made, then reused from the kept WAV')
            with av.open(str(self.server.dir / url.rsplit('/', 1)[1])) as f:
                stream = f.streams.audio[0]
                self.assertEqual((stream.codec_context.name, stream.rate, stream.channels), ('flac', 48000, 1))
                samples = np.concatenate([fr.to_ndarray().ravel() for fr in f.decode(audio=0)])
            self.assertTrue(np.all(samples[:20000] == 0), 'starts with the half second of silence')
            self.assertGreater(np.abs(samples[24000:]).max(), 0, 'then the reply')
            self.assertTrue(np.all(samples[-int(48000 * 0.35):] == 0), 'and ends with silence, so the speaker plays the last word')
            self.assertAlmostEqual(len(samples) / 48000, 0.5 + len('Office lamp is off.'.encode()) * 100 / 2 / 16000 + 0.4, delta=0.05)
        self.assertEqual(list(self.server.dir.glob('*.wav')), [], 'the WAV served copies are replaced, not left behind')
        self.assertEqual(len(list((self.tmp / 'cache').glob('*.wav'))), 1, 'the kept reply stays WAV')

    def test_kept_across_restarts_but_not_for_a_new_voice(self):
        model = self.tmp / 'voice.onnx'
        model.write_bytes(b'one')
        speak = self.speak_fn({'en': CountingVoice(model)})
        speak('Office lamp is off.', '127.0.0.1')
        after_restart = CountingVoice(model)
        self.speak_fn({'en': after_restart})('Office lamp is off.', '127.0.0.1')
        self.assertEqual(after_restart.said, [])
        model.write_bytes(b'a new voice')
        new_voice = CountingVoice(model)
        self.speak_fn({'en': new_voice})('Office lamp is off.', '127.0.0.1')
        self.assertEqual(new_voice.said, ['Office lamp is off.'])

    def test_the_least_recently_used_are_dropped(self):
        import os
        import time as t
        voice = CountingVoice()
        speak = self.speak_fn({'en': voice}, keep=2)
        speak('one', '127.0.0.1')
        speak('two', '127.0.0.1')
        cache = self.tmp / 'cache'
        for i, f in enumerate(sorted(cache.glob('*.wav'), key=lambda f: f.stat().st_mtime)):
            os.utime(f, (t.time() - 100 + i, t.time() - 100 + i))   # 'one' older than 'two'
        speak('one', '127.0.0.1')     # used again: now the newest
        speak('three', '127.0.0.1')   # so 'two' goes
        self.assertEqual(len(list(cache.glob('*.wav'))), 2)
        speak('one', '127.0.0.1')
        speak('two', '127.0.0.1')
        self.assertEqual(voice.said, ['one', 'two', 'three', 'two'])

    def test_a_folder_that_cant_be_used_only_means_replies_are_made_each_time(self):
        blocked = self.tmp / 'a-file'
        blocked.write_text('not a folder')
        voice = CountingVoice()
        speak = self.speak_fn({'en': voice}, folder=blocked / 'cache')
        url = speak('hello', '127.0.0.1')
        speak('hello', '127.0.0.1')
        self.assertEqual(voice.said, ['hello', 'hello'])
        self.assertGreater(len(self.served(url)), 44)

    def test_a_kept_reply_that_vanished_is_made_again(self):
        voice = CountingVoice()
        speak = self.speak_fn({'en': voice})
        speak('hello', '127.0.0.1')
        for f in (self.tmp / 'cache').glob('*.wav'):
            f.write_bytes(b'')   # cut short, say by a full disk
        url = speak('hello', '127.0.0.1')
        self.assertEqual(voice.said, ['hello', 'hello'])
        self.assertGreater(len(self.served(url)), 44)


class ProgressTest(unittest.TestCase):
    """What Settings → Voice control shows while the bridge downloads and loads its models."""

    def test_progress_text(self):
        from homehub_voice.models import Progress
        p = Progress()
        self.assertEqual(p.text(), '')
        p.start('Downloading the Vietnamese voice')
        self.assertEqual(p.text(), 'Downloading the Vietnamese voice')
        p.total, p.done = 60_000_000, 27_000_000
        self.assertEqual(p.text(), 'Downloading the Vietnamese voice: 45% of 60 MB')
        p.total, p.done = 0, 12_000_000
        self.assertEqual(p.text(), 'Downloading the Vietnamese voice: 12 MB so far')

    def test_check_in_says_languages_and_progress(self):
        from homehub_voice.homehub import HomeHub
        h = HomeHub('http://h:3000', 'k')
        sent = []
        h._call = lambda path, body=None: sent.append((path, body)) or {}
        h.report('1.0', [], 'starting', ['en', 'vi'], 'Downloading the Vietnamese voice: 45% of 60 MB')
        h.report('1.0', [])
        self.assertEqual(sent[0][1]['languages'], ['en', 'vi'])
        self.assertEqual(sent[0][1]['detail'], 'Downloading the Vietnamese voice: 45% of 60 MB')
        self.assertNotIn('languages', sent[1][1])
        self.assertNotIn('detail', sent[1][1])


if __name__ == '__main__':
    unittest.main()


class SeveralDevicesTest(unittest.TestCase):
    """"Turn on the lights" fits every light: the speaker asks which, rather than reading them all out."""

    class Hub:
        names = ['Kitchen lights', 'Kitchen counter lights', 'Living room lamps']

        def __init__(self):
            self.sent = []

        def command(self, text, retry=False):
            from homehub_voice.homehub import CommandResult
            self.sent.append(text)
            if text.lower().rstrip('.').endswith(('the lights', 'lights for 10 minutes')) and 'kitchen' not in text.lower():
                return CommandResult(True, 'Which one do you mean: "Kitchen lights", "Kitchen counter lights", "Living room lamps"?')
            return CommandResult(True, f'Done: {text}')

    class Ears:
        def __init__(self, text):
            self.text = text

        def hear(self, audio):
            return 'en', self.text

        def transcribe(self, audio):
            return self.text

    class NoWhisper:
        def transcribe(self, audio, names):
            raise AssertionError('Whisper not needed')

    def test_asks_which_light_then_takes_the_name(self):
        from homehub_voice.pipeline import answer
        hub = self.Hub()
        a = answer(b'\0' * 32000, True, self.NoWhisper(), hub, self.Ears('Turn on the lights for 10 minutes.'))
        self.assertEqual((a.reply, a.handled), ('Which light?', False))
        self.assertTrue(a.asked.startswith('en-which:'))
        b = answer(b'\0' * 32000, True, self.NoWhisper(), hub, self.Ears('The kitchen.'), asked=a.asked, prefer='en')
        self.assertEqual(hub.sent[-1], 'turn on The kitchen for 10 minutes')
        self.assertTrue(b.handled)
        # Or the whole command again.
        c = answer(b'\0' * 32000, True, self.NoWhisper(), hub, self.Ears('Turn off kitchen lights.'), asked=a.asked, prefer='en')
        self.assertEqual(hub.sent[-1], 'Turn off kitchen lights.')

    def test_the_question_names_the_kind(self):
        from homehub_voice.pipeline import which_asked
        self.assertEqual(which_asked('Turn off the lamps')[0], 'Which lamp?')
        self.assertEqual(which_asked('turn on the lights for 5 minutes')[0], 'Which light?')
        self.assertEqual(which_asked('turn them off')[0], 'Which one?')

    def test_cantonese_is_not_held_up_by_the_vietnamese_model(self):
        # Both listen at once: SenseVoice doesn't wait for the Vietnamese model to finish.
        import threading
        from homehub_voice.pipeline import answer
        started = threading.Event()

        class SlowVietnamese:
            def transcribe(self, audio):
                self.saw_sensevoice_start = started.wait(2)
                return 'KHÔNG RÕ'

        class Cantonese:
            def hear(self, audio):
                started.set()
                return 'yue', '開廚房燈。'

            def transcribe(self, audio):
                return '開廚房燈。'

        class Hub:
            names = ['廚房燈']

            def command(self, text, retry=False):
                from homehub_voice.homehub import CommandResult
                return CommandResult(True, 'ok')

        viet = SlowVietnamese()
        a = answer(b'\0' * 32000, True, self.NoWhisper(), Hub(), Cantonese(), vi_ears=viet)
        self.assertTrue(viet.saw_sensevoice_start)
        self.assertEqual(a.lang, 'yue')

    def test_the_cantonese_pass_starts_before_the_first_pass_ends(self):
        import threading
        from homehub_voice.pipeline import answer
        second_started = threading.Event()

        class Cantonese:
            def hear(self, audio):
                self.overlapped = second_started.wait(2)
                return 'yue', '嗯。'   # unclear: the Cantonese pass is needed

            def transcribe(self, audio):
                second_started.set()
                return '開廚房燈。'

        class Hub:
            names = ['廚房燈']

            def command(self, text, retry=False):
                from homehub_voice.homehub import CommandResult
                self.text = text
                return CommandResult(True, 'ok')

        ears, hub = Cantonese(), Hub()
        a = answer(b'\0' * 32000, True, self.NoWhisper(), hub, ears, vi_ears=self.Ears('KHÔNG'))
        self.assertTrue(ears.overlapped)
        self.assertEqual((a.lang, a.passes, hub.text), ('yue', 2, 'turn on 廚房燈'))

    def test_chinese_characters_labelled_english_are_read_as_chinese(self):
        # 唱李克勤總有你鼓勵廚房喇叭 after 老友, labelled English and written '唱.': Whisper took 19 s and wrote
        # '早唞, 早唞, …' (2026-12-08). The Cantonese pass hears it instead, and Whisper isn't asked.
        from homehub_voice.pipeline import answer

        class Mislabelled:
            def hear(self, audio):
                return 'en', '唱.'

            def transcribe(self, audio):
                return '開廚房燈。'

        class Hub:
            names = ['廚房燈']

            def command(self, text, retry=False):
                from homehub_voice.homehub import CommandResult
                self.text = text
                return CommandResult(True, 'ok')

        hub = Hub()
        a = answer(b'\0' * 32000, True, self.NoWhisper(), hub, Mislabelled(), prefer='yue')
        self.assertEqual((a.lang, hub.text), ('yue', 'turn on 廚房燈'))
        # English words labelled English still go on as English.
        hub2 = Hub()
        b = answer(b'\0' * 32000, True, self.NoWhisper(), hub2, self.Ears('Turn on the kitchen light.'))
        self.assertEqual(b.lang, 'en')


class EchoWakeTest(unittest.TestCase):
    """熄咗卓希床頭燈, said by the speaker, woke the phones' Xin Chào after every reply (2026-11-28)."""

    def test_a_wake_word_in_another_language_during_or_just_after_a_reply_is_its_echo(self):
        from homehub_voice import speakers
        one = speakers.OneAnswers()
        self.assertFalse(one.echo('vi'), 'no reply said yet')
        one.replying('yue', 2.0)
        self.assertTrue(one.echo('vi'), 'Xin Chào during a Cantonese reply')
        self.assertTrue(one.echo('yue'), '老友 during 開咗廚房燈: the reply itself')
        self.assertTrue(one.echo(None), 'any wake word while it plays')
        after = time.monotonic() + 2.5
        with mock.patch.object(speakers.time, 'monotonic', return_value=after):
            self.assertTrue(one.echo('vi'), 'another language just after')
            self.assertFalse(one.echo('yue'), '老友 just after: someone with the next command')
            self.assertFalse(one.echo(None), 'Hey Jarvis just after')
        with mock.patch.object(speakers.time, 'monotonic', return_value=time.monotonic() + 2.0 + speakers.ECHO_WAKE_S + 0.5):
            self.assertFalse(one.echo('vi'), 'long enough after: someone speaking')
        # A long reply's later sentences (the weather) can be cut short in their language.
        one.replying('yue', 5.0, interruptible=True)
        self.assertFalse(one.echo('yue'))
        self.assertTrue(one.echo('vi'))


class RestOfReplyTest(unittest.TestCase):
    """The rest of a split reply waits for the speaker to finish the first sentence (2026-12-06: a Cantonese
    reply's next sentence, sent by the clock while the first still played, cut it off mid-sentence)."""

    def link(self):
        from homehub_voice import speakers
        return speakers.SpeakerLink(cfg.Speaker('10.0.0.9'), lambda a, sp: None, lambda t, h, lang='en': '', listed=True)

    def test_waits_while_the_speaker_still_plays_after_the_expected_end(self):
        link = self.link()
        link.player_busy = True
        link.player_started = time.monotonic()

        async def go():
            async def stop_later():
                await asyncio.sleep(0.4)
                link.player_busy = False
            asyncio.get_running_loop().create_task(stop_later())
            t = time.monotonic()
            await link._until_quiet(time.monotonic(), longest=5.0, since=t - 1)
            return time.monotonic() - t
        waited = asyncio.run(go())
        self.assertGreaterEqual(waited, 0.4)
        self.assertLess(waited, 1.5)

    def test_waits_for_a_late_start_before_judging_it_finished(self):
        link = self.link()
        link.player_busy = False
        link.player_started = 0.0
        since = time.monotonic()

        async def go():
            async def play_then_stop():
                await asyncio.sleep(0.3)
                link.player_started = time.monotonic()
                link.player_busy = True
                await asyncio.sleep(0.4)
                link.player_busy = False
            asyncio.get_running_loop().create_task(play_then_stop())
            t = time.monotonic()
            await link._until_quiet(time.monotonic(), longest=5.0, since=since)
            return time.monotonic() - t
        self.assertGreaterEqual(asyncio.run(go()), 0.7)

    def test_by_time_alone_for_a_speaker_that_does_not_say(self):
        link = self.link()
        link.player_busy = None

        async def go():
            t = time.monotonic()
            await link._until_quiet(time.monotonic() + 0.2, longest=5.0)
            return time.monotonic() - t
        self.assertLess(asyncio.run(go()), 0.5)


class CantoneseReadingsTest(unittest.TestCase):
    """How a Cantonese sentence is read (jyutping.py, from rime-cantonese): each character in its word, which the
    voice's own dictionary couldn't do (可 hak1, 會 kui2, 同 dung6, one character at a time)."""
    @classmethod
    def setUpClass(cls):
        from homehub_voice.jyutping import Readings
        cls.r = Readings()

    def said(self, text):
        return ' '.join(r if r else ch for ch, r in self.r.read(text))

    def test_each_character_in_its_word(self):
        self.assertEqual(self.said('可以幫你打開廚房燈。'), 'ho2 ji5 bong1 nei5 daa2 hoi1 cyu4 fong2 dang1 。')
        self.assertEqual(self.said('我唔會喺度開關佢'), 'ngo5 m4 wui5 hai2 dou6 hoi1 gwaan1 keoi5')
        self.assertEqual(self.said('星期日嘅時間表'), 'sing1 kei4 jat6 ge3 si4 gaan3 biu2')
        self.assertEqual(self.said('冇人聽電話'), 'mou5 jan4 teng1 din6 waa2', '電話 is waa2')
        self.assertEqual(self.said('卓羲，爸爸話：落嚟食飯喇'), 'coek3 hei1 ， baa4 baa1 waa6 ： lok6 lei4 sik6 faan6 laa3', 'says is waa6')
        self.assertEqual(self.said('銀行同埋行街'), 'ngan4 hong4 tung4 maai4 haang4 gaai1')
        self.assertEqual(self.said('重要嘅重量'), 'zung6 jiu3 ge3 cung5 loeng6')

    def test_simplified_and_other_text(self):
        self.assertEqual(self.said('Ethan，10分鐘'), 'E t h a n ， 1 0 fan1 zung1', 'letters and digits are left for the voice')

    def test_readings_as_the_voices_sounds(self):
        from homehub_voice.jyutping import ipa
        self.assertEqual(ipa('ho2'), 'h ɔ ː ˧ ˥')
        self.assertEqual(ipa('ji5'), 'i ː ˩ ˧', 'ji as the voice writes it')
        self.assertEqual(ipa('jing4'), 'j ɪ ŋ ˨ ˩')
        self.assertEqual(ipa('zyu6'), 'ʦ y ː ˨')
        self.assertEqual(ipa('kwai1'), 'k ʷ ʰ ɐ i ˥')
        self.assertEqual(ipa('m4'), 'm ̩ ˨ ˩')
        self.assertIsNone(ipa('xyz9'))
        # Every syllable in the table is one the voice can say, in sounds it has.
        from homehub_voice.speech import stand_ins
        tokens = {'p', 'ʰ', 'm', 'f', 't', 'n', 'l', 'k', 'ʷ', 'ŋ', 'h', 'w', 'ʦ', 's', 'j', 'a', 'ː', 'i', 'u', 'ɐ', 'ɛ',
                  'e', 'ɪ', 'ɔ', 'o', 'ʊ', 'œ', 'ɵ', 'y', '̚', '̩', '˥', '˧', '˨', '˩'}
        made = stand_ins(self.r, ipa)
        self.assertGreater(len(made), 1500)
        for syl in made:
            self.assertTrue(set(ipa(syl).split()) <= tokens, syl)
        self.assertTrue(all(0xE000 <= ord(c) <= 0xF8FF for c in made.values()))

    def test_clauses(self):
        from homehub_voice.speech import CLAUSE
        self.assertEqual([p for p in CLAUSE.findall('卓羲，爸爸話：落嚟食飯喇，今晚有魚。') if p.strip()],
                         ['卓羲，', '爸爸話：', '落嚟食飯喇，', '今晚有魚。'])

    def test_the_dictionary_is_added_to_in_a_copy(self):
        from homehub_voice.speech import corrected_lexicon
        folder = Path(tempfile.mkdtemp())
        original = folder / 'lexicon.txt'
        original.write_text('落 l a ː i ˨\n飯 f a ː n ˨\n', encoding='utf-8')
        made = corrected_lexicon(original, {'\ue000': 'h ɔ ː ˧ ˥', '落': 'l ɔ ː k ̚ ˨'})
        self.assertNotEqual(made, original)
        self.assertEqual(sorted(made.read_text(encoding='utf-8').splitlines()),
                         sorted(['飯 f a ː n ˨', '落 l ɔ ː k ̚ ˨', '\ue000 h ɔ ː ˧ ˥']))
        self.assertEqual(original.read_text(encoding='utf-8'), '落 l a ː i ˨\n飯 f a ː n ˨\n', 'left as it was')
        self.assertEqual(corrected_lexicon(folder / 'missing.txt', {}), folder / 'missing.txt')


class FirstWordsTest(unittest.TestCase):
    """What a speaker says straight away when the Cantonese voice hasn't made the reply yet (2026-12-13)."""

    class Speak:
        def __init__(self, ready):
            self.made = set(ready)

        def ready(self, text, lang):
            return text in self.made

    def test_a_ready_reply_is_said_whole(self):
        from homehub_voice.speakers import first_words
        self.assertEqual(first_words(self.Speak({'熄咗廚房燈喇。'}), '熄咗廚房燈喇。', '好，熄咗。', 'yue', True), ('熄咗廚房燈喇。', [], False))

    def test_the_short_reply_first_then_the_whole_is_made(self):
        from homehub_voice.speakers import first_words
        self.assertEqual(first_words(self.Speak({'好，熄咗。', '等一等。'}), '熄咗廚房燈。', '好，熄咗。', 'yue', True), ('好，熄咗。', [], True))

    def test_one_moment_then_the_answer(self):
        from homehub_voice.speakers import first_words
        speak = self.Speak({'等一等。'})
        self.assertEqual(first_words(speak, '車房門開咗十分鐘。', None, 'yue', True), ('等一等。', ['車房門開咗十分鐘。'], False))
        self.assertEqual(first_words(speak, '車房門開咗。其他全部閂晒。', None, 'yue', True),
                         ('等一等。', ['車房門開咗。', '其他全部閂晒。'], False))

    def test_a_ready_first_sentence_goes_first(self):
        from homehub_voice.speakers import first_words
        speak = self.Speak({'等一等。', '車房門開咗。'})
        self.assertEqual(first_words(speak, '車房門開咗。其他全部閂晒。', None, 'yue', True), ('車房門開咗。', ['其他全部閂晒。'], False))

    def test_a_speaker_that_cant_say_more_waits_for_the_whole(self):
        from homehub_voice.speakers import first_words
        self.assertEqual(first_words(self.Speak({'等一等。'}), '車房門開咗十分鐘。', None, 'yue', False), ('車房門開咗十分鐘。', [], False))
