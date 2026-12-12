"""Recordings from a Siri Shortcut (recordings.py): read in any format, heard in the language asked for,
and only for HomeHub on this computer. No speech models: the hearing is stood in for."""
from __future__ import annotations

import io
import json
import unittest
import urllib.error
import urllib.request
import wave
from pathlib import Path

from types import SimpleNamespace

from homehub_voice.recordings import LanguageOff, RecordingServer, _traditional, for_chat, hearer, to_pcm

AUDIO = Path(__file__).parent / 'audio' / 'turn-on-the-office-light.wav'
KEY = 'internal-key-for-tests'


def wav(seconds: float, rate: int = 44100, channels: int = 2) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as w:
        w.setnchannels(channels)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(bytes(int(rate * seconds) * 2 * channels))
    return buf.getvalue()


class FakeEars:
    chinese = ('yue',)

    def transcribe(self, pcm: bytes, lang: str | None = None) -> str:
        return f'{lang}:{len(pcm)}'


class FakeListener:
    def transcribe(self, pcm: bytes, names: list[str]) -> str:
        return f'en:{len(pcm)}:{",".join(names)}'


class ToPcmTest(unittest.TestCase):
    def test_any_rate_and_channels_become_16k_mono(self):
        self.assertEqual(len(to_pcm(wav(1.5))), 16000 * 2 * 3 // 2)

    def test_a_real_recording(self):
        pcm = to_pcm(AUDIO.read_bytes())
        with wave.open(str(AUDIO)) as w:
            seconds = w.getnframes() / w.getframerate()
        self.assertAlmostEqual(len(pcm) / 32000, seconds, delta=0.05)

    def test_cut_at_thirty_seconds(self):
        self.assertEqual(len(to_pcm(wav(40, rate=16000, channels=1))), 16000 * 2 * 30)

    def test_not_a_recording(self):
        with self.assertRaises(ValueError):
            to_pcm(b'this is not audio at all' * 50)

    def test_a_playlist_is_never_opened(self):
        # FFmpeg would follow a playlist's addresses if it were left to guess the format.
        with self.assertRaises(ValueError):
            to_pcm(b'#EXTM3U\n#EXTINF:1,\nhttp://192.168.1.1/x.wav\n')


class HearerTest(unittest.TestCase):
    def test_each_language_by_its_own_model(self):
        hear = hearer(FakeListener(), FakeEars(), None, SimpleNamespace(names=['Study lamp']))
        self.assertEqual(hear(b'\0\0' * 10, 'yue'), 'yue:20')
        self.assertEqual(hear(b'\0\0' * 10, 'en'), 'en:20:Study lamp')

    def test_says_which_languages_are_on(self):
        hear = hearer(FakeListener(), FakeEars(), None, SimpleNamespace(names=[]))
        self.assertEqual([l for l in ('en', 'yue', 'zh', 'vi') if hear.available(l)], ['en', 'yue'])

    def test_a_language_not_turned_on(self):
        hear = hearer(FakeListener(), FakeEars(), None, SimpleNamespace(names=[]))
        for lang in ('zh', 'vi'):
            with self.assertRaises(LanguageOff):
                hear(b'\0\0', lang)
        with self.assertRaises(LanguageOff):
            hearer(FakeListener(), None, None, SimpleNamespace(names=[]))(b'\0\0', 'yue')


HOME = SimpleNamespace(names=['書房燈', '客廳油畫燈', 'Study lamp', 'Oil painting lamps', 'Kitchen', 'đèn bếp'],
                       scenes=[], groups=[['Study lamp', '書房燈'], ['Oil painting lamps', '客廳油畫燈'], ['Kitchen', 'đèn bếp']])


class ForChatTest(unittest.TestCase):
    """What HomeHub's Chat is sent: a sure command with the name as HomeHub knows it, in the language said."""

    def test_cantonese_in_hong_kong_characters_with_the_home_names(self):
        t = _traditional()
        self.assertEqual(for_chat('开书房灯。', 'yue', HOME, t), '開書房燈')
        self.assertEqual(for_chat('熄客厅油画灯', 'yue', HOME, t), '熄客廳油畫燈')
        self.assertEqual(for_chat('开书房灯十五分钟', 'yue', HOME, t), '開書房燈15分鐘')

    def test_cantonese_not_a_command_goes_as_heard_in_traditional(self):
        self.assertEqual(for_chat('今日天气点呀', 'yue', HOME, _traditional()), '今日天氣點呀')

    def test_vietnamese_with_the_home_names(self):
        self.assertEqual(for_chat('BẬT ĐÈN BẾP', 'vi', HOME), 'bật đèn bếp')
        self.assertEqual(for_chat('tắt đèn bếp', 'vi', HOME), 'tắt đèn bếp')

    def test_english_and_mandarin_as_heard(self):
        self.assertEqual(for_chat('Turn on the study lamp.', 'en', HOME), 'Turn on the study lamp.')
        self.assertEqual(for_chat('打开厨房灯。', 'zh', HOME), '打开厨房灯。')

    def test_no_names_yet(self):
        self.assertEqual(for_chat('开书房灯', 'yue', SimpleNamespace(names=[]), _traditional()), '開書房燈')


class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        heard: list[tuple[int, str]] = []
        cls.heard = heard

        def hear(pcm: bytes, lang: str) -> str:
            if lang == 'vi':
                raise LanguageOff(lang)
            heard.append((len(pcm), lang))
            return ' 開書房燈 '
        spoken: list[tuple[str, str, str]] = []
        cls.spoken = spoken

        def speak(text: str, host: str, lang: str = 'en', chime: str | None = None, paced: bool = False) -> str:
            spoken.append((text, host, lang) if chime is None else (text, host, lang, chime))
            return f'http://10.0.0.2:39500/{len(spoken)}.wav'
        speak.seconds = lambda url: 2.5   # type: ignore[attr-defined]
        cls.server = RecordingServer(0, KEY, hear, speak=speak)

    @classmethod
    def tearDownClass(cls):
        cls.server.close()

    def post(self, body: bytes, lang: str = 'yue', key: str = KEY, path: str = '/recording'):
        req = urllib.request.Request(f'http://127.0.0.1:{self.server.port}{path}?lang={lang}', data=body,
                                     headers={'X-Internal-Key': key, 'Content-Type': 'audio/mp4'})
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return r.status, json.load(r)
        except urllib.error.HTTPError as e:
            return e.code, json.load(e)

    def test_hears_a_recording(self):
        status, body = self.post(AUDIO.read_bytes())
        self.assertEqual(status, 200)
        self.assertEqual(body, {'text': '開書房燈', 'lang': 'yue'})
        self.assertEqual(self.heard[-1][1], 'yue')

    def test_only_with_the_internal_key(self):
        self.assertEqual(self.post(AUDIO.read_bytes(), key='wrong')[0], 401)

    def test_listens_only_on_this_computer(self):
        self.assertEqual(self.server.server.server_address[0], '127.0.0.1')

    def test_a_language_turned_off(self):
        status, body = self.post(AUDIO.read_bytes(), lang='vi')
        self.assertEqual((status, body['code']), (409, 'LANGUAGE_OFF'))

    def test_unknown_language_and_bad_audio(self):
        self.assertEqual(self.post(AUDIO.read_bytes(), lang='fr')[0], 400)
        status, body = self.post(b'not audio' * 100)
        self.assertEqual((status, body['code']), (400, 'BAD_RECORDING'))
        self.assertEqual(self.post(b'x', path='/other')[0], 404)


    def speech(self, body: object, key: str = KEY):
        req = urllib.request.Request(f'http://127.0.0.1:{self.server.port}/speech', data=json.dumps(body).encode(),
                                     headers={'X-Internal-Key': key, 'Content-Type': 'application/json'})
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return r.status, json.load(r)
        except urllib.error.HTTPError as e:
            return e.code, json.load(e)

    def test_makes_speech_for_a_sonos_to_play(self):
        status, body = self.speech({'text': ' 食飯喇 ', 'lang': 'yue', 'host': '192.168.86.30'})
        self.assertEqual(status, 200)
        self.assertEqual(body['seconds'], 2.5)
        self.assertTrue(body['url'].startswith('http://10.0.0.2:39500/'))
        self.assertEqual(self.spoken[-1], ('食飯喇', '192.168.86.30', 'yue'))

    def test_speech_only_with_the_key_and_sensible_words(self):
        self.assertEqual(self.speech({'text': 'Hi', 'lang': 'en', 'host': '10.0.0.3'}, key='wrong')[0], 401)
        self.assertEqual(self.speech({'text': '', 'lang': 'en', 'host': '10.0.0.3'})[0], 400)
        self.assertEqual(self.speech({'text': 'x' * 501, 'lang': 'en', 'host': '10.0.0.3'})[0], 400)
        self.assertEqual(self.speech({'text': 'Hi', 'lang': 'fr', 'host': '10.0.0.3'})[0], 400)
        self.assertEqual(self.speech({'text': 'Hi', 'lang': 'en', 'host': 'http://evil/x'})[0], 400)
        self.assertEqual(self.speech(['not', 'an', 'object'])[0], 400)

    def test_speech_with_a_chime_and_the_chime_alone(self):
        status, _ = self.speech({'text': 'Dinner', 'lang': 'en', 'host': '10.0.0.3', 'chime': 'bell'})
        self.assertEqual(status, 200)
        self.assertEqual(self.spoken[-1], ('Dinner', '10.0.0.3', 'en', 'bell'))
        self.assertEqual(self.speech({'text': 'Dinner', 'lang': 'en', 'host': '10.0.0.3', 'chime': 'airhorn'})[0], 400)

        def get(name: str, key: str = KEY):
            req = urllib.request.Request(f'http://127.0.0.1:{self.server.port}/chime?name={name}', headers={'X-Internal-Key': key})
            try:
                with urllib.request.urlopen(req, timeout=10) as r:
                    return r.status, r.headers.get('Content-Type'), r.read()
            except urllib.error.HTTPError as e:
                return e.code, None, b''
        status, kind, body = get('dingdong')
        self.assertEqual((status, kind, body[:4]), (200, 'audio/wav', b'RIFF'))
        self.assertEqual(get('dingdong', key='wrong')[0], 401)
        self.assertEqual(get('airhorn')[0], 400)


if __name__ == '__main__':
    unittest.main()
