"""Wakes that came to nothing, kept for retraining the wake word while HomeHub says so."""
import io
import json
import tempfile
import time
import unittest
import urllib.parse
import urllib.request
import wave
import zipfile
from pathlib import Path

from homehub_voice.false_wakes import FalseWakes, MAX_S, RATE
from homehub_voice.recordings import RecordingServer

PCM = b'\x01\x00' * RATE   # a second


class FalseWakesTest(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        self.fw = FalseWakes(self.dir)

    def test_off_until_days_are_chosen(self):
        self.assertIsNone(self.fw.keep(PCM, '老友', 'talk', '啊咁啊上邊'))
        self.assertEqual(list(self.dir.rglob('*.wav')), [])
        for bad in (5, '14', True, None, -1):
            self.fw.set_days(bad)
            self.assertEqual(self.fw.days, 0, bad)

    def test_kept_as_a_wav_in_a_folder_per_wake_word(self):
        self.fw.set_days(14)
        a = self.fw.keep(PCM, '老友', 'talk', '啊咁啊上邊', 'HomeHub Voice 0adaaf')
        b = self.fw.keep(PCM * 30, 'Xin Chào', 'not-understood', 'DẠO XỊT VỪA')
        self.assertEqual(a.parent.name, '老友')
        self.assertEqual(b.parent.name, 'xin-chào')
        with wave.open(str(b)) as w:
            self.assertEqual((w.getframerate(), w.getnchannels(), w.getsampwidth()), (RATE, 1, 2))
            self.assertEqual(w.getnframes(), int(MAX_S * RATE), 'a long one is cut at 10 seconds')
        s = self.fw.summary()
        self.assertEqual((s['days'], s['count'], s['wakeWords']), (14, 2, {'老友': 1, 'Xin Chào': 1}))

    def test_old_ones_are_deleted_and_off_deletes_them_all(self):
        self.fw.set_days(7)
        old = self.fw.keep(PCM, '老友', 'talk', 'old')
        new = self.fw.keep(PCM, '老友', 'talk', 'new')
        self.assertEqual(self.fw.prune(time.time() + 7 * 86400 + 60), 2)
        self.assertFalse(old.exists() or new.exists())
        self.fw.keep(PCM, '老友', 'talk', 'again')
        self.assertEqual(self.fw.summary()['count'], 1)
        self.fw.set_days(0)
        self.assertEqual(list(self.dir.rglob('*.wav')), [])
        self.assertEqual(self.fw.summary()['count'], 0)

    def test_a_zip_for_the_notebook(self):
        self.fw.set_days(14)
        self.fw.keep(PCM, '老友', 'talk', 'Thank you, "too".')
        z = zipfile.ZipFile(io.BytesIO(self.fw.zip()))
        names = z.namelist()
        self.assertTrue(any(n.startswith('老友/') and n.endswith('.wav') for n in names))
        self.assertIn('README.txt', names)
        csv = z.read('false-wakes.csv').decode('utf-8-sig')
        self.assertIn('"Thank you, ""too""."', csv)


class FalseWakesServerTest(unittest.TestCase):
    def setUp(self):
        self.fw = FalseWakes(tempfile.mkdtemp(), 14)
        self.fw.keep(PCM, '老友', 'talk', '啊')
        self.server = RecordingServer(0, 'k', lambda pcm, lang: '', false_wakes=self.fw)
        self.addCleanup(self.server.close)
        self.base = f'http://127.0.0.1:{self.server.port}'

    def get(self, path, key='k', method='GET'):
        req = urllib.request.Request(self.base + path, headers={'X-Internal-Key': key}, method=method,
                                     data=b'' if method == 'POST' else None)
        try:
            with urllib.request.urlopen(req) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()

    def test_a_clip_listed_played_and_deleted_and_nothing_outside(self):
        status, body = self.get('/false-wakes')
        recent = json.loads(body)['recent']
        self.assertEqual([(r['wake'], r['why'], r['heard']) for r in recent], [('老友', 'talk', '啊')])
        file = urllib.parse.quote(recent[0]['file'])
        status, wav = self.get(f'/false-wakes/clip?file={file}')
        self.assertEqual((status, wav[:4]), (200, b'RIFF'))
        for bad in ('../index.jsonl', '%2Fetc%2Fpasswd', 'index.jsonl', ''):
            self.assertEqual(self.get(f'/false-wakes/clip?file={bad}')[0], 404, bad)
            self.assertEqual(self.get(f'/false-wakes/delete?file={bad}', method='POST')[0], 404, bad)
        self.assertEqual(self.get(f'/false-wakes/clip?file={file}', 'wrong')[0], 401)
        self.assertEqual(self.get(f'/false-wakes/delete?file={file}', method='POST')[0], 200)
        self.assertEqual(self.get(f'/false-wakes/clip?file={file}')[0], 404)
        self.assertEqual(json.loads(self.get('/false-wakes')[1])['count'], 0)

    def test_summary_zip_and_clear_with_the_key_only(self):
        self.assertEqual(self.get('/false-wakes', 'wrong')[0], 401)
        status, body = self.get('/false-wakes')
        self.assertEqual((status, json.loads(body)['count']), (200, 1))
        status, body = self.get('/false-wakes.zip')
        self.assertEqual(status, 200)
        self.assertIn('README.txt', zipfile.ZipFile(io.BytesIO(body)).namelist())
        status, body = self.get('/false-wakes/clear', method='POST')
        self.assertEqual((status, json.loads(body)), (200, {'deleted': 1}))
        self.assertEqual(json.loads(self.get('/false-wakes')[1])['count'], 0)


if __name__ == '__main__':
    unittest.main()
