"""Cantonese commands: read by sound, passed to HomeHub, answered in Cantonese.

The texts below are what SenseVoice really wrote for the household's recordings,
mistakes included. No speech models are needed."""
from __future__ import annotations

import unittest

from homehub_voice import messages as msg
from homehub_voice import cantonese as yue
from homehub_voice import config as cfg
from homehub_voice.homehub import CommandResult, HomeHubError
from homehub_voice.pipeline import answer

# The home's names, as HomeHub lists them: English aliases plus Cantonese nicknames.
NAMES = ['Kitchen lights', 'My office lamp', '廚房燈', '寫字樓燈', '書房燈', '文房燈', '辦公室燈', '走廊燈', '卓希房燈', '車房門', '晚安']
SCENES = ['晚安']


def read(text):
    c = yue.parse(text, NAMES, SCENES)
    return (c.action, c.name) if c else None


class ReadingTest(unittest.TestCase):
    def test_exact(self):
        self.assertEqual(read('開廚房燈'), ('on', '廚房燈'))
        self.assertEqual(read('熄寫字樓燈。'), ('off', '寫字樓燈'))
        self.assertEqual(read('鎖車房門'), ('off', '車房門'))
        self.assertEqual(read('唔該開走廊燈啦'), ('on', '走廊燈'))

    def test_simplified_characters(self):
        self.assertEqual(read('关厨房灯。'), ('off', '廚房燈'))

    def test_sound_alike_characters(self):
        self.assertEqual(read('开民房灯。'), ('on', '文房燈'))        # 民 sounds like 文
        self.assertEqual(read('识写住路灯。'), ('off', '寫字樓燈'))    # 识 sounds like 熄, 写住路 like 寫字樓
        self.assertEqual(read('着私房灯。'), ('on', '書房燈'))
        self.assertEqual(read('即厨房灯。'), ('off', '廚房燈'))        # 即 "zik" for 熄 "sik"

    def test_hesitations_and_extra_sounds(self):
        # What SenseVoice wrote for real commands in this home (Settings → Voice commands, 2026-11).
        office = ['office corner lamp', '書房角落燈', '書房角落頭燈', 'My office lamp', '書房燈', '寫字樓燈']
        groups = [['office corner lamp', '書房角落燈', '書房角落頭燈'], ['My office lamp', '書房燈', '寫字樓燈']]
        corner = yue.parse('開書房燈焗落頭燈兩分鐘', office, [], groups)   # 燈 heard twice, 焗 "guk" for 角 "gok"
        self.assertEqual((corner.action, corner.name, corner.minutes), ('on', '書房角落頭燈', 2))
        self.assertEqual(yue.parse('開書房燈', office, [], groups).name, '書房燈', 'the shorter name said exactly still wins')
        self.assertEqual(read('呃開廚房燈'), ('on', '廚房燈'))                # 呃 before the verb
        self.assertEqual(yue.parse('開啊皇帝燈', ['皇帝燈', '廚房燈'], []).name, '皇帝燈')   # 啊 after it
        self.assertEqual(yue.parse('熄熄桌戲房燈', ['卓希房燈', '卓軒房邊燈'], []).name, '卓希房燈')
        # A name that starts with "aa" keeps it: 亞娘 isn't a hesitation.
        self.assertEqual(yue.parse('開亞娘床頭燈', ['亞娘床頭燈', '娘床燈'], []).name, '亞娘床頭燈')
        self.assertIsNone(read('呃呃'))

    def test_a_name_that_starts_like_a_verb(self):
        # 卓 sounds like 着 ("on"), but only the first word is the verb.
        self.assertEqual(read('关着 k房灯。'), ('off', '卓希房燈'))
        self.assertEqual(read('着卓机房等。'), ('on', '卓希房燈'))
        self.assertEqual(read('熄卓希房燈'), ('off', '卓希房燈'))

    def test_said_or_heard_twice(self):
        # From the Pi's log, 2026-11-09.
        self.assertEqual(read('开卓气房灯开卓气房灯。'), ('on', '卓希房燈'))
        self.assertEqual(read('熄熄桌戏房灯。'), ('off', '卓希房燈'))
        self.assertEqual(read('开开厨房灯'), ('on', '廚房燈'))
        # 着 then a name that starts with 着: not a repeated verb.
        self.assertEqual(yue.parse('着着氣燈', NAMES + ['着氣燈']).name, '着氣燈')

    def test_a_long_name_with_a_word_left_out(self):
        names = NAMES + ['早餐區細燈', '客廳燈', '客廳房燈']
        self.assertEqual(yue.parse('開早餐細燈', names).name, '早餐區細燈')
        self.assertEqual(yue.parse('熄早餐區燈', names).name, '早餐區細燈')
        self.assertEqual(yue.parse('开早餐区细灯', names).name, '早餐區細燈')
        self.assertEqual(yue.parse('早餐細燈', names).action, 'ask')
        # A name that really is the shorter one wins.
        self.assertEqual(yue.parse('開客廳燈', names).name, '客廳燈')
        # Not two words, nor the first or last, nor a word left out and another misheard.
        self.assertIsNone(yue.parse('開早餐燈', names))
        self.assertIsNone(yue.parse('開餐區細燈', names))
        self.assertIsNone(yue.parse('開早餐區細', names))
        # Brothers' lights, 卓軒 and 卓希: 卓轩房灯 is every sound of 卓軒房邊燈 with 邊 left
        # out, and only close to 卓希房燈. From the Pi's log, 2026-11-14.
        brothers = NAMES + ['卓軒房邊燈']
        self.assertEqual(yue.parse('熄卓轩房灯。', brothers).name, '卓軒房邊燈')
        self.assertEqual(yue.parse('熄桌轩坊边灯。', brothers).name, '卓軒房邊燈')
        self.assertEqual(yue.parse('熄卓希房燈', brothers).name, '卓希房燈')
        # Not from a four-word name: 卓房燈 could be either brother's.
        self.assertEqual(yue.shortened(yue.syllables('卓房燈'), yue.syllables('卓希房燈')), 0.0)
        # Two long names that both shorten to what was heard: never guessed between.
        self.assertIsNone(yue.parse('開早餐細燈', names + ['早餐角細燈']))

    def test_two_names_that_sound_alike_are_never_guessed_between(self):
        # 卓k房灯 next to 卓希房燈 made every 卓希房燈 command fail: remove one of them.
        self.assertIsNone(yue.parse('開卓希房燈', NAMES + ['卓k房灯']))

    def test_a_scene_by_its_name(self):
        self.assertEqual(read('晚安'), ('scene', '晚安'))

    def test_unsure_is_none_never_a_guess(self):
        self.assertIsNone(read('開主人房燈'), 'no such light: not the nearest other one')
        self.assertIsNone(read('換卷黄灯。'))
        # A light's name alone isn't a scene: it's asked about, and nothing is switched.
        self.assertEqual(read('廚房燈'), ('ask', '廚房燈'))
        self.assertEqual(read('卓希房燈啦'), ('ask', '卓希房燈'))
        self.assertIsNone(read('房房燈'), 'too unsure to ask about')
        # 卓希房燈 alone, as SenseVoice wrote it: 卓 sounds like 着 ("on"), but what follows isn't a name.
        self.assertEqual(read('着起房燈'), ('ask', '卓希房燈'))
        self.assertEqual(read('卓 k房灯。'), ('ask', '卓希房燈'))
        self.assertIsNone(read('熄着氣燈'), 'a syllable missing: too far to guess')
        self.assertIsNone(read('開'))
        self.assertIsNone(yue.parse('開廚房燈', ['Kitchen lights']), 'no Cantonese names: nothing to match')

    def test_what_homehub_is_sent(self):
        self.assertEqual(yue.parse('開廚房燈', NAMES).homehub_text, 'turn on 廚房燈')
        self.assertEqual(yue.parse('晚安', [], ['晚安']).homehub_text, 'run 晚安')


class ExactSoundsTest(unittest.TestCase):
    """The household's names, as on the Pi on 14 November: a name that has more of the heard sounds
    exactly, for another device, means nothing is clearly closest, so nothing is guessed."""
    NAMES = ['卓希房燈', '着氣燈', '寫字樓燈', '文房燈', '書房燈', '辦公室燈', '廚房燈', '客廳燈', '客廳房燈', '走廊燈',
             '卓希枱燈', '早餐區細燈', '早餐燈仔', '主人房燈', '亞娘床頭燈', '卓軒房邊燈', '卓軒床邊燈']
    GROUPS = [['卓希房燈', '着氣燈'], ['寫字樓燈', '文房燈', '書房燈', '辦公室燈'], ['客廳燈', '客廳房燈'],
              ['早餐區細燈', '早餐燈仔'], ['主人房燈', '亞娘床頭燈'], ['卓軒房邊燈', '卓軒床邊燈']]

    def read(self, text):
        c = yue.parse(text, self.NAMES, [], self.GROUPS)
        return (c.action, c.name) if c else None

    def test_ethans_light_is_never_brendens(self):
        # 卓軒 is exactly in Ethan's 卓軒房邊燈; 着氣燈 (Brenden's) only sounds as close.
        for text in ('開卓軒燈', '熄卓軒燈', '熄桌軒燈'):
            with self.subTest(text=text):
                self.assertIsNone(self.read(text))
        self.assertIsNone(self.read('開卓房燈'), 'not 廚房燈: 卓 is exactly in 卓希房燈')

    def test_two_of_brendens_lights_is_asked_not_guessed(self):
        # His room lamps (卓希房燈, 着氣燈) or his desk lamp (卓希枱燈)?
        self.assertIsNone(self.read('開卓希燈'))

    def test_names_of_one_device_dont_stand_in_each_others_way(self):
        self.assertEqual(self.read('開着氣燈'), ('on', '着氣燈'))
        self.assertEqual(self.read('熄着氣房燈'), ('off', '卓希房燈'), '着氣 and 卓希房: one set of lamps')

    def test_the_households_recordings_still_work(self):
        # What SenseVoice wrote for the household's recordings, right before and after.
        for text, want in [('关着 k房灯。', '卓希房燈'), ('着有龙灯。', '走廊燈'), ('识写住路灯。', '寫字樓燈'),
                           ('着私房灯。', '書房燈'), ('关民房灯。', '文房燈'), ('关主人房灯。', '主人房燈'), ('熄卓 k房灯。', '卓希房燈')]:
            with self.subTest(text=text):
                self.assertEqual(self.read(text)[1], want)

    def test_exact_counts_sounds_in_order(self):
        self.assertEqual(yue.exact(('coek', 'hin', 'dang'), ('coek', 'hin', 'fong', 'bin', 'dang')), 3)
        self.assertEqual(yue.exact(('coek', 'hin', 'dang'), ('zoek', 'hei', 'dang')), 1)


class DurationTest(unittest.TestCase):
    """開文房燈十分鐘: on, then off again after a while, as "turn on ... for 10 minutes"."""

    def timed(self, text):
        c = yue.parse(text, NAMES, SCENES)
        return (c.action, c.name, c.minutes) if c else None

    def test_minutes(self):
        self.assertEqual(self.timed('開文房燈十分鐘'), ('on', '文房燈', 10))
        self.assertEqual(self.timed('开文房灯十分钟。'), ('on', '文房燈', 10), 'simplified characters')
        self.assertEqual(self.timed('開文房燈十五分鐘啦'), ('on', '文房燈', 15))
        self.assertEqual(self.timed('開文房燈二十五分鐘'), ('on', '文房燈', 25))
        self.assertEqual(self.timed('開文房燈廿分鐘'), ('on', '文房燈', 20), '廿 is twenty')
        self.assertEqual(self.timed('開文房燈10分鐘'), ('on', '文房燈', 10), 'digits')
        self.assertEqual(self.timed('开民房灯 10 分中'), None, 'a space inside the duration is too loose to trust')
        self.assertEqual(self.timed('开民房灯10分中'), ('on', '文房燈', 10), '分中 sounds like 分鐘, 民 like 文')
        self.assertEqual(self.timed('開文房燈三個字'), ('on', '文房燈', 15), 'a 字 is five minutes')

    def test_hours(self):
        self.assertEqual(self.timed('開文房燈半個鐘'), ('on', '文房燈', 30))
        self.assertEqual(self.timed('開文房燈一個鐘'), ('on', '文房燈', 60))
        self.assertEqual(self.timed('開文房燈個半鐘'), ('on', '文房燈', 90))
        self.assertEqual(self.timed('開文房燈一個半鐘'), ('on', '文房燈', 90))
        self.assertEqual(self.timed('開文房燈兩個鐘頭'), ('on', '文房燈', 120))
        self.assertEqual(self.timed('开文房灯两个小时'), ('on', '文房燈', 120))

    def test_word_orders(self):
        self.assertEqual(self.timed('開文房燈，十分鐘後熄'), ('on', '文房燈', 10))
        self.assertEqual(self.timed('開文房燈十分鐘之後關燈'), ('on', '文房燈', 10))
        self.assertEqual(self.timed('開文房燈開十分鐘'), ('on', '文房燈', 10))
        self.assertEqual(self.timed('開十分鐘文房燈'), ('on', '文房燈', 10))
        self.assertEqual(self.timed('唔該開走廊燈半個鐘啦'), ('on', '走廊燈', 30))

    def test_not_a_duration(self):
        self.assertEqual(self.timed('開寫字樓燈'), ('on', '寫字樓燈', None), '字 in a name is not five minutes')
        self.assertEqual(self.timed('開文房燈'), ('on', '文房燈', None))
        # Off for a while: off now and kept off, so motion doesn't turn it back on (2026-12-05).
        self.assertEqual(self.timed('熄文房燈十分鐘'), ('off', '文房燈', 10))
        c = yue.parse('熄文房燈十分鐘', NAMES, SCENES)
        self.assertEqual(c.homehub_text, 'turn off 文房燈 for 10 minutes')
        self.assertEqual(yue.reply(c, True, 'Turned off 文房燈 for 10 minutes.', []), '熄咗文房燈，十分鐘內感應器同時間表都唔會再開。')

    def test_what_homehub_is_sent(self):
        self.assertEqual(yue.parse('開文房燈十分鐘', NAMES).homehub_text, 'turn on 文房燈 for 10 minutes')
        self.assertEqual(yue.parse('開文房燈個半鐘', NAMES).homehub_text, 'turn on 文房燈 for 90 minutes')

    def test_the_reply_says_when_it_goes_off(self):
        on = lambda m: yue.Command('on', '文房燈', 1.0, m)
        self.assertEqual(yue.reply(on(10), True, 'x', []), '開咗文房燈，十分鐘之後熄。')
        self.assertEqual(yue.reply(on(2), True, 'x', []), '開咗文房燈，兩分鐘之後熄。')
        self.assertEqual(yue.reply(on(25), True, 'x', []), '開咗文房燈，二十五分鐘之後熄。')
        self.assertEqual(yue.reply(on(30), True, 'x', []), '開咗文房燈，半個鐘之後熄。')
        self.assertEqual(yue.reply(on(60), True, 'x', []), '開咗文房燈，一個鐘之後熄。')
        self.assertEqual(yue.reply(on(90), True, 'x', []), '開咗文房燈，一個半鐘之後熄。')
        self.assertEqual(yue.reply(on(120), True, 'x', []), '開咗文房燈，兩個鐘之後熄。')
        self.assertEqual(yue.reply(on(75), True, 'x', []), '開咗文房燈，一個鐘十五分鐘之後熄。')


class ReplyTest(unittest.TestCase):
    on = yue.Command('on', '廚房燈', 1.0)

    def test_done(self):
        self.assertEqual(yue.reply(self.on, True, 'Turned on Kitchen lights.', []), '開咗廚房燈。')
        self.assertEqual(yue.reply(yue.Command('off', '走廊燈', 1), True, 'x', []), '熄咗走廊燈。')
        self.assertEqual(yue.reply(yue.Command('scene', '晚安', 1), True, 'Ran 晚安.', []), '搞掂，晚安。')

    def test_trouble(self):
        self.assertEqual(yue.reply(self.on, True, "I couldn't reach Kitchen lights.", ['Kitchen lights']), '連唔到廚房燈。')
        self.assertIn('受保護', yue.reply(yue.Command('off', '車房門', 1), True, 'Garage Left is protected, so Chat won\'t switch it.', []))
        self.assertIn('安全', yue.reply(yue.Command('off', '鏡頭', 1), True, "For safety, I can't pause cameras that way.", []))
        self.assertEqual(yue.reply(None, False, '', []), msg.say('voice.not_understood', 'yue'))


class VolumeTest(unittest.TestCase):
    def test_a_quiet_reply_is_raised_to_full_volume(self):
        import numpy as np
        from homehub_voice.speech import PEAK, louder
        out = louder(np.array([0.1, -0.35, 0.2], dtype=np.float32))
        self.assertAlmostEqual(float(np.max(np.abs(out))), PEAK, places=5)

    def test_silence_stays_silent(self):
        import numpy as np
        from homehub_voice.speech import louder
        self.assertEqual(float(np.max(np.abs(louder(np.zeros(5, dtype=np.float32))))), 0.0)
        self.assertLess(float(np.max(np.abs(louder(np.array([0.001], dtype=np.float32))))), 0.02)
        self.assertEqual(louder(np.array([], dtype=np.float32)).size, 0)


class FakeEars:
    """SenseVoice: `quick` from its first pass (the words as `text` unless given), `text` when set to Cantonese."""
    def __init__(self, lang, text, quick=None):
        self.lang, self.text, self.quick = lang, text, text if quick is None else quick
        self.listened_again = 0

    def hear(self, audio):
        return self.lang, self.quick

    def transcribe(self, audio):
        self.listened_again += 1
        return self.text


class FakeListener:
    def __init__(self):
        self.ran = 0

    def transcribe(self, audio, names):
        self.ran += 1
        return 'Turn on the kitchen lights.'


class FakeHomeHub:
    names = NAMES
    scenes = SCENES

    def __init__(self, response='Turned on Kitchen lights.', handled=True, fail=False):
        self.response, self.handled, self.fail = response, handled, fail
        self.sent: list[str] = []
        self.retries: list[bool] = []

    def command(self, text, retry=False):
        if self.fail:
            raise HomeHubError('down')
        self.sent.append(text)
        self.retries.append(retry)
        return CommandResult(self.handled, self.response)


class PipelineTest(unittest.TestCase):
    def test_cantonese_goes_to_homehub_as_a_command(self):
        h = FakeHomeHub()
        a = answer(b'x', True, FakeListener(), h, FakeEars('yue', '开厨房灯。'))
        self.assertEqual(h.sent, ['turn on 廚房燈'])
        self.assertEqual((a.reply, a.lang, a.handled), ('開咗廚房燈。', 'yue', True))
        self.assertIn('开厨房灯', a.heard)

    def test_a_clear_cantonese_command_is_read_from_the_first_pass(self):
        h, ears = FakeHomeHub(), FakeEars('yue', '开厨房灯。')
        a = answer(b'x', True, FakeListener(), h, ears)
        self.assertEqual(h.sent, ['turn on 廚房燈'])
        self.assertEqual((ears.listened_again, a.passes, a.handled), (0, 1, True))

    def test_an_unclear_first_pass_is_heard_again_in_cantonese(self):
        for quick in ('开厨。', '我哋今晚食乜嘢', '厨房灯。', ''):   # half heard; not a command; a name alone; nothing
            with self.subTest(quick=quick):
                h, ears = FakeHomeHub(), FakeEars('yue', '开厨房灯。', quick=quick)
                a = answer(b'x', True, FakeListener(), h, ears)
                self.assertEqual(h.sent, ['turn on 廚房燈'])
                self.assertEqual((ears.listened_again, a.passes, a.heard), (1, 2, '开厨房灯。 → turn on 廚房燈'))

    def test_a_bare_answer_to_a_question_is_heard_again_in_cantonese(self):
        h, ears = FakeHomeHub(), FakeEars('yue', '开。', quick='海。')
        a = answer(b'x', True, FakeListener(), h, ears, asked='廚房燈')
        self.assertEqual(h.sent, ['turn on 廚房燈'])
        self.assertEqual(ears.listened_again, 1)

    def test_english_is_never_heard_twice_by_sensevoice(self):
        ears = FakeEars('en', 'Turn on the kitchen light.')
        answer(b'x', True, FakeListener(), FakeHomeHub(), ears)
        self.assertEqual(ears.listened_again, 0)

    def test_chinese_label_counts_as_cantonese(self):
        h = FakeHomeHub()
        self.assertEqual(answer(b'x', True, FakeListener(), h, FakeEars('zh', '着厨房灯。')).lang, 'yue')

    def test_english_heard_by_sensevoice_skips_whisper(self):
        h, l = FakeHomeHub(), FakeListener()
        a = answer(b'x', True, l, h, FakeEars('en', 'Turn on the kitchen light.'))
        self.assertEqual(h.sent, ['Turn on the kitchen light.'])
        self.assertEqual((a.lang, a.handled, l.ran), ('en', True, 0))

    def test_english_not_understood_is_heard_again_by_whisper(self):
        class Learns(FakeHomeHub):
            def command(self, text, retry=False):
                self.handled = text == 'Turn on the kitchen lights.'
                return super().command(text, retry)
        h, l = Learns(), FakeListener()
        a = answer(b'x', True, l, h, FakeEars('en', 'Turn on the zebra.'))
        self.assertEqual(h.sent, ['Turn on the zebra.', 'Turn on the kitchen lights.'])
        self.assertEqual(h.retries, [True, False], 'only the last try is recorded as a miss')
        self.assertEqual((a.heard, a.handled, l.ran), ('Turn on the kitchen lights.', True, 1))

    def test_english_missed_twice_is_recorded_once(self):
        h = FakeHomeHub(response="Sorry, I didn't understand that.", handled=False)
        a = answer(b'x', True, FakeListener(), h, FakeEars('en', 'Turn on the zebra.'))
        self.assertEqual(h.retries, [True, False])
        self.assertFalse(a.handled)

    def test_a_name_whisper_makes_up_over_a_tv_is_not_sent(self):
        # Voice PE, 2026-11-27: TV talk, or a near silent room, and Whisper (given the home's names)
        # wrote "Good night.": the Good night scene ran.
        class Scene(FakeListener):
            def transcribe(self, audio, names):
                self.ran += 1
                return 'Good night.'
        # 2026-12-04: SenseVoice heard "No." over a TV after Xin Chào; Good night ran and armed the alarm.
        for quick in ('The first super computer you get all this on cell phone.', 'sorry.', 'No.'):
            with self.subTest(quick=quick):
                h = FakeHomeHub(response="Sorry, I didn't understand that.", handled=False)
                h.names = NAMES + ['Good night']
                a = answer(b'x', True, Scene(), h, FakeEars('en', quick))
                self.assertNotIn('Good night.', h.sent)
                self.assertEqual((a.heard, a.handled), (quick, False))

    def test_same_talk(self):
        from homehub_voice.pipeline import same_talk
        self.assertTrue(same_talk('Purn along the kitchen last for 30 minutes want to the CIA?', 'And on the kitchen last for 30 minutes.'))
        self.assertTrue(same_talk('Turn on the kitchen legs for 30 minutes instructor.', 'Turn on the kitchen lights for 30 minutes.'))
        self.assertTrue(same_talk('Hey, nightt.', 'Good night.'))
        self.assertTrue(same_talk('On.', 'Turn on the kitchen lights.'), 'too little heard to tell')
        self.assertFalse(same_talk('sorry.', 'Good night.'))
        self.assertFalse(same_talk('No.', 'Good night.'))
        self.assertTrue(same_talk('Night.', 'Good night.'))
        self.assertTrue(same_talk('Oh.', 'Oh, good night.'))
        self.assertFalse(same_talk('The first super computer you get all this on cell phone.', 'Turn on the kitchen lights.'))

    def test_a_whole_command_from_whisper_is_taken_however_sensevoice_spelled_it(self):
        class Learns(FakeHomeHub):
            def command(self, text, retry=False):
                self.handled = text == 'Turn on the kitchen lights.'
                return super().command(text, retry)
        h = Learns()
        a = answer(b'x', True, FakeListener(), h, FakeEars('en', 'Croun cution like fodyfi menes.'))
        self.assertIn('Turn on the kitchen lights.', h.sent)
        self.assertTrue(a.handled)

    def test_a_nearly_right_name_is_corrected_before_asking_whisper(self):
        class Knows(FakeHomeHub):
            names = ['My office lamp', 'Kitchen lights', 'Office', '書房燈']
            def command(self, text, retry=False):
                self.handled = text == 'Turn on My office lamp'
                return super().command(text, retry)
        h, l = Knows(), FakeListener()
        a = answer(b'x', True, l, h, FakeEars('en', 'Turn on my office la.'))
        self.assertEqual(h.sent, ['Turn on my office la.', 'Turn on My office lamp'])
        self.assertEqual((a.handled, l.ran), (True, 0))

    def test_closest_name(self):
        from homehub_voice.pipeline import closest_name
        names = ['My office lamp', 'Kitchen lights', 'Office', "Brenden's left bedside lamp", "Brenden's right bedside lamp", '書房燈']
        self.assertEqual(closest_name('Turn on my office la.', names), 'Turn on My office lamp')
        self.assertEqual(closest_name('switch off, the kitchen light', names), 'switch off Kitchen lights')
        # How long is kept, and doesn't stop the name being found (it went to Whisper, ten seconds more).
        names.append('office corner lamp')
        self.assertEqual(closest_name('Turn on office land for 5 minutes.', names), 'Turn on My office lamp for 5 minutes')
        self.assertEqual(closest_name('Turn on the office corner lamb for 15 minutes', names), 'Turn on office corner lamp for 15 minutes')
        # Too close to call between two names, or nothing like any: left as heard.
        self.assertEqual(closest_name("Turn on Brenden's bedside lamp.", names), "Turn on Brenden's bedside lamp.")
        self.assertEqual(closest_name('Turn on the garage.', names), 'Turn on the garage.')
        self.assertEqual(closest_name('What time is it?', names), 'What time is it?')

    def test_homehub_down_does_not_wait_for_whisper(self):
        l = FakeListener()
        a = answer(b'x', True, l, FakeHomeHub(fail=True), FakeEars('en', 'Turn on the kitchen lights.'))
        self.assertEqual((a.reply, l.ran), ('I can\'t reach HomeHub right now.', 0))

    def test_unread_cantonese_is_still_logged_by_homehub(self):
        h = FakeHomeHub(response="Sorry, I didn't understand that.", handled=False)
        a = answer(b'x', True, FakeListener(), h, FakeEars('yue', '開主人房燈'))
        self.assertEqual(h.sent, ['開主人房燈'])
        self.assertEqual((a.reply, a.handled), (msg.say('voice.not_understood', 'yue'), False))

    def test_unread_cantonese_is_sent_in_traditional_characters(self):
        h = FakeHomeHub(response="Sorry, I didn't understand that.", handled=False)
        answer(b'x', True, FakeListener(), h, FakeEars('yue', '开主人房灯。'))
        self.assertEqual(h.sent, ['開主人房燈'])

    def test_a_light_named_alone_is_asked_about_not_run_as_a_scene(self):
        # What the logs showed as "run 廚房燈": 開 was cut off after the wake word.
        h = FakeHomeHub(response="Sorry, I didn't understand that.", handled=False)
        a = answer(b'x', True, FakeListener(), h, FakeEars('yue', '廚房燈。'))
        self.assertEqual(h.sent, ['廚房燈'])   # logged as heard, and nothing switched
        self.assertEqual((a.reply, a.handled), ('你想開定熄廚房燈？', False))

    def test_the_question_remembers_what_it_asked(self):
        h = FakeHomeHub(response="Sorry, I didn't understand that.", handled=False)
        self.assertEqual(answer(b'x', True, FakeListener(), h, FakeEars('yue', '廚房燈')).asked, '廚房燈')

    def test_kai_alone_answers_the_question(self):
        for said, sent, reply in [('開', 'turn on 廚房燈', '開咗廚房燈。'), ('熄啦。', 'turn off 廚房燈', '熄咗廚房燈。'),
                                  ('唔該開', 'turn on 廚房燈', '開咗廚房燈。')]:
            h = FakeHomeHub()
            a = answer(b'x', True, FakeListener(), h, FakeEars('yue', said), asked='廚房燈')
            self.assertEqual((h.sent, a.reply, a.handled, a.asked), ([sent], reply, True, None), said)

    def test_a_whole_command_after_the_question_is_its_own(self):
        h = FakeHomeHub()
        answer(b'x', True, FakeListener(), h, FakeEars('yue', '開走廊燈'), asked='廚房燈')
        self.assertEqual(h.sent, ['turn on 走廊燈'])

    def test_kai_alone_without_a_question_is_not_understood(self):
        h = FakeHomeHub(response="Sorry, I didn't understand that.", handled=False)
        a = answer(b'x', True, FakeListener(), h, FakeEars('yue', '開'))
        self.assertEqual((a.reply, a.handled), (msg.say('voice.not_understood', 'yue'), False))

    def test_on_in_english_answers_the_question(self):
        class Says:
            def __init__(self, text): self.text = text
            def transcribe(self, audio, names): return self.text
        for said, sent in [('On.', 'turn on 廚房燈'), ('Turn it off, please.', 'turn off 廚房燈'), ('off', 'turn off 廚房燈')]:
            h = FakeHomeHub()
            answer(b'x', True, Says(said), h, FakeEars('en', ''), asked='廚房燈')
            self.assertEqual(h.sent, [sent], said)
        h = FakeHomeHub()
        answer(b'x', True, Says('Turn on the hallway lamp.'), h, FakeEars('en', ''), asked='廚房燈')
        self.assertEqual(h.sent, ['Turn on the hallway lamp.'])
        h = FakeHomeHub()
        answer(b'x', True, Says('On.'), h, FakeEars('en', ''))
        self.assertEqual(h.sent, ['On.'], 'nothing was asked')

    def test_a_scene_named_alone_still_runs(self):
        h = FakeHomeHub(response='Done, Good night.')
        a = answer(b'x', True, FakeListener(), h, FakeEars('yue', '晚安'))
        self.assertEqual(h.sent, ['run 晚安'])
        self.assertTrue(a.handled)

    def test_homehub_down(self):
        a = answer(b'x', True, FakeListener(), FakeHomeHub(fail=True), FakeEars('yue', '開廚房燈'))
        self.assertEqual((a.reply, a.lang), (msg.say('voice.no_homehub', 'yue'), 'yue'))


class ConfigTest(unittest.TestCase):
    base = {'HOMEHUB_URL': 'http://h:3000', 'HOMEHUB_INTERNAL_KEY': 'k'}

    def test_off_by_default(self):
        self.assertFalse(cfg.load(self.base).cantonese)

    def test_on(self):
        c = cfg.load({**self.base, 'LANGUAGES': 'en, yue'})
        self.assertTrue(c.cantonese)
        self.assertEqual(c.sensevoice_dir.name, 'sensevoice')

    def test_unknown_language(self):
        with self.assertRaisesRegex(cfg.ConfigError, 'es'):
            cfg.load({**self.base, 'LANGUAGES': 'en es'})


if __name__ == '__main__':
    unittest.main()


class SaysHeardTest(unittest.TestCase):
    """Stage 4: the bridge sends how it heard a command, and says HomeHub's answer in Cantonese from its catalog."""

    class Speaks(FakeHomeHub):
        says_heard = True

        def __init__(self, say='開咗廚房燈。', **kw):
            super().__init__(**kw)
            self.say, self.spoken = say, []

        def command(self, text, retry=False, lang=None, spoken=None):
            self.sent.append(text)
            self.spoken.append((lang, spoken))
            return CommandResult(True, self.say, [], None, self.say, lang, None)

    def test_homehub_says_it_and_the_short_reply_still_goes_first(self):
        h = self.Speaks()
        a = answer(b'x', True, FakeListener(), h, FakeEars('yue', '开厨房灯。'))
        self.assertEqual(h.spoken, [('yue', {'name': '廚房燈', 'action': 'on'})])
        self.assertEqual((a.reply, a.lang, a.short), ('開咗廚房燈。', 'yue', '好，開咗。'))

    def test_minutes_go_with_it_and_homehubs_words_are_said_as_they_are(self):
        h = self.Speaks(say='熄咗廚房燈，三十分鐘內感應器同時間表都唔會再開。')
        a = answer(b'x', True, FakeListener(), h, FakeEars('yue', '熄厨房灯三十分钟。'))
        self.assertEqual(h.spoken[0][1], {'name': '廚房燈', 'action': 'off', 'minutes': 30})
        self.assertEqual(a.reply, '熄咗廚房燈，三十分鐘內感應器同時間表都唔會再開。')

    def test_a_refusal_from_homehub_has_no_short_reply(self):
        a = answer(b'x', True, FakeListener(), self.Speaks(say='廚房燈受保護，我唔會喺度開關佢。請用主頁上面個掣。'), FakeEars('yue', '开厨房灯。'))
        self.assertIsNone(a.short)

    def test_an_older_homehub_gets_the_bridges_own_reply(self):
        h = FakeHomeHub()   # no says_heard: the English, and the bridge's reply, as before
        a = answer(b'x', True, FakeListener(), h, FakeEars('yue', '开厨房灯。'))
        self.assertEqual((h.sent, a.reply), (['turn on 廚房燈'], '開咗廚房燈。'))


class ShortReplyTest(unittest.TestCase):
    def test_a_command_done_has_a_short_reply(self):
        on = yue.Command('on', '書房角落頭燈', 1.0, 15)
        self.assertEqual(yue.short(on, True, 'Turned on', []), '好，開咗。')
        self.assertEqual(yue.short(yue.Command('off', '廚房燈', 1.0), True, 'Turned off', []), '好，熄咗。')
        self.assertEqual(yue.short(yue.Command('scene', '晚安', 1.0), True, 'Ran', []), '搞掂。')

    def test_anything_else_is_said_in_full(self):
        lamp = yue.Command('on', '廚房燈', 1.0)
        self.assertIsNone(yue.short(lamp, False, '', []))
        self.assertIsNone(yue.short(lamp, True, "I couldn't reach it", ['廚房燈']), 'a failure says which')
        self.assertIsNone(yue.short(lamp, True, 'Kitchen light is protected', []))
        self.assertIsNone(yue.short(yue.Command('ask', '廚房燈', 1.0), True, '', []))
        self.assertIsNone(yue.short(None, True, '', []))


class RepliesMadeAheadTest(unittest.TestCase):
    def test_what_is_said_about_a_name_is_made_ahead(self):
        made = yue.replies_for('廚房燈')
        for cmd, handled in ((yue.Command('on', '廚房燈', 1.0), True), (yue.Command('off', '廚房燈', 1.0), True),
                             (yue.Command('ask', '廚房燈', 1.0), True)):
            self.assertIn(yue.reply(cmd, handled, 'ok', []), made)
        self.assertIn('係咪要開廚房燈？', made, "HomeHub's own question (confirm.ts askText)")


class WithLaTest(unittest.TestCase):
    """The Cantonese voice clips its last sound: a done sentence ends on 喇, so 燈 is heard whole (2026-12-13)."""

    def test_done_sentences_end_on_la(self):
        from homehub_voice.speech import with_la
        self.assertEqual(with_la('開咗客廳女人燈。'), '開咗客廳女人燈喇。')
        self.assertEqual(with_la('熄咗廚房枱面燈'), '熄咗廚房枱面燈喇。')
        self.assertEqual(with_la('好，熄咗客廳燈。'), '好，熄咗客廳燈喇。')

    def test_others_are_as_they_were(self):
        from homehub_voice.speech import with_la
        for t in ['係咪要熄客廳燈？', '唔好意思，我聽唔明。', '開咗客廳燈啦。', '開咗客廳燈喇。', '開咗Porch light。',
                  '已經熄咗嘅。', '你食咗藥未？']:
            self.assertEqual(with_la(t), t, t)
