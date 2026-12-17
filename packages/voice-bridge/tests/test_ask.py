"""Answers to a reminder that asks back ("食咗藥未呀？"), in each language."""
import unittest

from homehub_voice import ask
from homehub_voice.homehub import CommandResult
from homehub_voice.pipeline import answer


class KindTest(unittest.TestCase):
    def test_cantonese(self):
        for t in ['食咗', '食咗喇', '已經食咗', '食咗藥', '有', '係呀', '好', '搞掂']:
            self.assertEqual(ask.kind(t, 'yue'), ask.YES, t)
        for t in ['未', '未呀', '未食', '仲未', '冇', '唔記得咗']:
            self.assertEqual(ask.kind(t, 'yue'), ask.NO, t)

    def test_mandarin(self):
        for t in ['吃了', '吃过了', '已经吃了', '是', '好', '对']:
            self.assertEqual(ask.kind(t, 'zh'), ask.YES, t)
        for t in ['没有', '还没', '还没有', '没吃', '忘了', '没有啊']:
            self.assertEqual(ask.kind(t, 'zh'), ask.NO, t)

    def test_vietnamese(self):
        for t in ['Rồi', 'Uống rồi', 'Có', 'Vâng', 'Dạ rồi', 'Xong rồi']:
            self.assertEqual(ask.kind(t, 'vi'), ask.YES, t)
        for t in ['Chưa', 'Chưa uống', 'Không', 'Dạ chưa', 'Quên rồi']:
            self.assertEqual(ask.kind(t, 'vi'), ask.NO, t)

    def test_english(self):
        for t in ['Yes.', 'Yeah', 'Done', 'I have', 'I took it', "I've taken them", 'Yes I did']:
            self.assertEqual(ask.kind(t, 'en'), ask.YES, t)
        for t in ['No.', 'Not yet', "I haven't", 'I forgot', 'Later']:
            self.assertEqual(ask.kind(t, 'en'), ask.NO, t)

    def test_not_an_answer(self):
        for t, lang in [('開廚房燈', 'yue'), ('食咗飯未呀', 'yue'), ('Turn on the lamp', 'en'), ('yes turn on the light', 'en'), ('Bật đèn', 'vi')]:
            self.assertIsNone(ask.kind(t, lang), (t, lang))


class LooseTest(unittest.TestCase):
    def test_misheard_answers_straight_after_asking(self):
        # As the Pi's SenseVoice heard them.
        self.assertEqual(ask.loose_kind('你咗啦。', 'yue'), ask.YES)
        self.assertEqual(ask.loose_kind('已经热咗。', 'yue'), ask.YES)
        self.assertEqual(ask.loose_kind('仲咪。', 'yue'), None)
        self.assertEqual(ask.loose_kind('未食呀', 'yue'), ask.NO)
        self.assertEqual(ask.loose_kind('HỨA RỒI', 'vi'), ask.YES)
        self.assertEqual(ask.loose_kind('THIẾU CHƯA', 'vi'), ask.NO)
        self.assertEqual(ask.loose_kind('Yes, I took them already.', 'en'), ask.YES)
        self.assertEqual(ask.loose_kind("No, I haven't.", 'en'), ask.NO)

    def test_still_not_anything(self):
        self.assertIsNone(ask.loose_kind('開咗廚房燈未呀然後熄埋客廳燈', 'yue'))
        self.assertIsNone(ask.loose_kind('Turn on the office lamp', 'en'))
        self.assertIsNone(ask.loose_kind('', 'en'))


class Hub:
    names = ['Office Lamp', '廚房燈']

    def __init__(self, asking=None, accept=True):
        self.asking = asking if asking is not None else [{'id': 3, 'lang': 'yue'}]
        self.accept = accept
        self.answers, self.sent = [], []

    def answer_ask(self, ask_id, answer, kind='reminder'):
        self.answers.append((ask_id, answer) if kind == 'reminder' else (ask_id, answer, kind))
        return self.accept

    def sos(self, *a):
        return {'state': 'nothing'}

    def command(self, text, retry=False):
        self.sent.append(text)
        return CommandResult(True, 'Done.')


class Ears:
    def __init__(self, lang, text):
        self.lang, self.text, self.chinese = lang, text, ('yue',)

    def hear(self, audio):
        return self.lang, self.text

    def transcribe(self, audio):
        return self.text


class NoWhisper:
    def transcribe(self, audio, names):
        raise AssertionError('Whisper not needed')


AUDIO = b'\0' * 32000


class PipelineTest(unittest.TestCase):
    def test_answer_straight_after_the_reminder(self):
        hub = Hub()
        a = answer(AUDIO, True, NoWhisper(), hub, Ears('yue', '食咗喇'), asked='ask:3', prefer='yue')
        self.assertEqual(hub.answers, [(3, 'yes')])
        self.assertEqual((a.reply, a.handled, a.lang), ('好，記低咗。', True, 'yue'))
        self.assertEqual(hub.sent, [])

    def test_loose_only_straight_after(self):
        hub = Hub()
        a = answer(AUDIO, True, NoWhisper(), hub, Ears('yue', '你咗啦。'), asked='ask:3', prefer='yue')
        self.assertEqual(hub.answers, [(3, 'yes')])
        hub2 = Hub()
        answer(AUDIO, True, NoWhisper(), hub2, Ears('yue', '你咗啦。'))
        self.assertEqual(hub2.answers, [], 'later, with the wake word, it must be clear')

    def test_not_yet_later_with_the_wake_word(self):
        hub = Hub(asking=[{'id': 3, 'lang': 'yue'}, {'id': 4, 'lang': 'en'}])
        a = answer(AUDIO, True, NoWhisper(), hub, Ears('en', 'Not yet.'))
        self.assertEqual(hub.answers, [(4, 'no')], 'the English one')
        self.assertEqual(a.reply, "OK, I'll ask again in 10 minutes.")

    def test_nothing_asked_means_yes_is_just_yes(self):
        class Whisper:
            def transcribe(self, audio, names):
                return 'Yes.'
        hub = Hub(asking=[])
        answer(AUDIO, True, Whisper(), hub, Ears('en', 'Yes.'))
        self.assertEqual(hub.answers, [])
        self.assertIn('Yes.', hub.sent)

    def test_a_command_still_works_while_asking(self):
        hub = Hub()
        answer(AUDIO, True, NoWhisper(), hub, Ears('en', 'Turn on the office lamp.'))
        self.assertEqual(hub.answers, [])
        self.assertEqual(hub.sent, ['Turn on the office lamp.'])



class NotUnderstood(Hub):
    def command(self, text, retry=False, **kw):
        self.sent.append(text)
        return CommandResult(False, "Sorry, I didn't understand that.")


class Says:
    """Whisper, hearing these words."""
    def __init__(self, text):
        self.text = text

    def transcribe(self, audio, names):
        return self.text


class QuietAfterAReminderTest(unittest.TestCase):
    """2026-12-05: "Đã uống thuốc chưa?" was followed by a conversation, and "Xin lỗi, tôi không hiểu" three times."""

    def test_words_that_arent_the_answer_get_no_reply(self):
        hub = NotUnderstood(asking=[{'id': 6, 'lang': 'vi'}])
        talk = 'Thank you so much for your big medicine.'
        a = answer(AUDIO, True, Says(talk), hub, Ears('en', talk), asked='ask:6', prefer='vi')
        self.assertFalse(a.handled)
        self.assertTrue(a.quiet)
        self.assertEqual(hub.answers, [])

    def test_the_answer_is_still_taken(self):
        hub = NotUnderstood(asking=[{'id': 3, 'lang': 'yue'}])
        a = answer(AUDIO, True, NoWhisper(), hub, Ears('yue', '食咗喇'), asked='ask:3', prefer='yue')
        self.assertTrue(a.handled)
        self.assertFalse(a.quiet)
        self.assertEqual(hub.answers, [(3, 'yes')])

    def test_a_checkin_still_answers(self):
        hub = NotUnderstood(asking=[{'id': 3, 'lang': 'en', 'kind': 'checkin'}])
        talk = 'Thank you so much for your big medicine.'
        a = answer(AUDIO, True, Says(talk), hub, Ears('en', talk), asked='ask:3', prefer='en')
        self.assertFalse(a.quiet, "a check-in asks after someone's safety: it says it didn't understand")

    def test_a_reminder_no_longer_open_or_no_question_asked(self):
        talk = 'Thank you so much for your big medicine.'
        for hub, asked in ((NotUnderstood(asking=[]), 'ask:6'), (NotUnderstood(asking=[{'id': 6, 'lang': 'vi'}]), None)):
            with self.subTest(asked=asked):
                a = answer(AUDIO, True, Says(talk), hub, Ears('en', talk), asked=asked, prefer='en')
                self.assertFalse(a.quiet)


class FillerAfterAWakeWordTest(unittest.TestCase):
    def test_a_lone_filler_sound_is_talk(self):
        hub = NotUnderstood(asking=[])
        a = answer(AUDIO, True, Says('啊。'), hub, Ears('zh', '啊。'), prefer='yue')
        self.assertFalse(a.handled)
        self.assertTrue(a.chatter)

    def test_a_short_word_still_gets_its_reply(self):
        hub = NotUnderstood(asking=[])
        a = answer(AUDIO, True, Says('销。'), hub, Ears('zh', '销。'), prefer='yue')
        self.assertFalse(a.chatter, 'it may be 熄 cut short')


class CheckinKindTest(unittest.TestCase):
    """"亞娘，你冇事吖嘛？": I'm fine, or I'm not."""

    def test_fine(self):
        for t, lang in [('冇事', 'yue'), ('我冇事呀', 'yue'), ('冇事冇事', 'yue'), ('好好', 'yue'), ('幾好', 'yue'), ('冇問題', 'yue'),
                        ('我起咗身喇', 'yue'), ('没事', 'zh'), ('我很好', 'zh'), ('还好', 'zh'), ('Không sao.', 'vi'), ('Tôi khỏe.', 'vi'),
                        ('Dạ', 'vi'), ('Không sao ạ', 'vi'), ("I'm OK.", 'en'), ("I'm fine, thanks.", 'en'), ('Yes.', 'en'), ('Okay.', 'en')]:
            self.assertEqual(ask.kind(t, lang, ask.CHECKIN), ask.YES, t)

    def test_not_fine(self):
        for t, lang in [('唔舒服', 'yue'), ('我好唔舒服', 'yue'), ('我有事', 'yue'), ('不舒服', 'zh'), ('Tôi mệt.', 'vi'), ('Không khỏe', 'vi'),
                        ("I'm not OK.", 'en'), ("I don't feel well.", 'en'), ('No.', 'en')]:
            self.assertEqual(ask.kind(t, lang, ask.CHECKIN), ask.NO, t)

    def test_fine_to_a_checkin_is_not_done_to_a_reminder(self):
        self.assertEqual(ask.kind('冇事', 'yue', ask.CHECKIN), ask.YES)
        self.assertIsNone(ask.kind('冇事', 'yue'), "冇事 isn't an answer to 食咗藥未呀")
        self.assertEqual(ask.kind('Không sao', 'vi', ask.CHECKIN), ask.YES)
        self.assertIsNone(ask.kind('Không sao', 'vi'))

    def test_loose_straight_after(self):
        self.assertEqual(ask.loose_kind('佢冇事喎', 'yue', ask.CHECKIN), ask.YES)
        self.assertEqual(ask.loose_kind('有啲唔舒服', 'yue', ask.CHECKIN), ask.NO)
        self.assertIsNone(ask.loose_kind('唔好事。', 'yue', ask.CHECKIN), '冇事 misheard, as on 2026-12-04: asked again, no alert')
        self.assertIsNone(ask.loose_kind('不好事', 'zh', ask.CHECKIN))
        self.assertEqual(ask.loose_kind('唔好', 'yue', ask.CHECKIN), ask.NO)
        self.assertEqual(ask.loose_kind('唔好，有事', 'yue', ask.CHECKIN), ask.NO)
        self.assertEqual(ask.loose_kind('我唔舒服，唔好事', 'yue', ask.CHECKIN), ask.NO)
        self.assertEqual(ask.loose_kind("I'm not okay really", 'en', ask.CHECKIN), ask.NO, '"not OK" has an OK in it')
        self.assertEqual(ask.loose_kind("yeah I'm doing okay", 'en', ask.CHECKIN), ask.YES)
        self.assertIsNone(ask.loose_kind('今日天氣好好，我哋出去行吓街啦', 'yue', ask.CHECKIN), 'a long sentence is talk, not an answer')
        self.assertIsNone(ask.loose_kind('the weather is fine and the kids are good at school today', 'en', ask.CHECKIN))


class CheckinPipelineTest(unittest.TestCase):
    def test_fine_straight_after_the_question(self):
        hub = Hub(asking=[{'id': 9, 'lang': 'yue', 'kind': 'checkin'}])
        a = answer(AUDIO, True, NoWhisper(), hub, Ears('yue', '我冇事呀'), asked='ask:9', prefer='yue')
        self.assertEqual(hub.answers, [(9, 'yes', 'checkin')])
        self.assertEqual((a.reply, a.handled), ('好，多謝你。', True))
        self.assertEqual(hub.sent, [])

    def test_fine_labelled_english_straight_after_the_question(self):
        class Labelled(Ears):
            """冇事 labelled English, as on 2026-12-04; the second pass, set to Cantonese, hears it."""
            def transcribe(self, audio, lang=None):
                return '冇事。'
        hub = Hub(asking=[{'id': 9, 'lang': 'yue', 'kind': 'checkin'}])
        a = answer(AUDIO, True, NoWhisper(), hub, Labelled('en', 'We see.'), asked='ask:9', prefer='yue')
        self.assertEqual(hub.answers, [(9, 'yes', 'checkin')])
        self.assertEqual((a.reply, a.handled, a.lang), ('好，多謝你。', True, 'yue'))
        self.assertEqual(hub.sent, [])

    def test_english_straight_after_a_cantonese_question_is_still_english(self):
        class Labelled(Ears):
            def transcribe(self, audio, lang=None):
                return '唉，m 返。'
        hub = Hub(asking=[{'id': 9, 'lang': 'yue', 'kind': 'checkin'}])
        a = answer(AUDIO, True, NoWhisper(), hub, Labelled('en', "I'm fine."), asked='ask:9', prefer='yue')
        self.assertEqual(hub.answers, [(9, 'yes', 'checkin')], "said in English, it's read in English")
        self.assertEqual(a.lang, 'en')

    def test_not_understood_after_a_cantonese_question_is_said_in_cantonese(self):
        class Labelled(Ears):
            def transcribe(self, audio, lang=None):
                return '嗯。'
        class Whisper:
            def transcribe(self, audio, names):
                return 'Mosey.'
        hub = Hub(asking=[{'id': 9, 'lang': 'yue', 'kind': 'checkin'}])
        hub.command = lambda text, *_, **__: CommandResult(False, '')
        a = answer(AUDIO, True, Whisper(), hub, Labelled('en', 'We see.'), asked='ask:9', prefer='yue')
        self.assertEqual(hub.answers, [])
        self.assertFalse(a.handled)
        self.assertEqual(a.lang, 'yue')
        self.assertNotRegex(a.reply, '[A-Za-z]', 'not "I heard words, just not ones I know"')

    def test_fine_misheard_as_not_good_is_asked_again(self):
        """冇事 heard as 唔好事 (labelled Japanese), as on 2026-12-04: the family isn't told."""
        class Labelled(Ears):
            def transcribe(self, audio, lang=None):
                return '唔好事。'
        class Whisper:
            def transcribe(self, audio, names):
                return '唔好事。'
        hub = Hub(asking=[{'id': 9, 'lang': 'yue', 'kind': 'checkin'}])
        hub.command = lambda text, *_, **__: CommandResult(False, '')
        a = answer(AUDIO, True, Whisper(), hub, Labelled('ja', '唔好事。'), asked='ask:9', prefer='yue')
        self.assertEqual(hub.answers, [])
        self.assertFalse(a.handled, 'so the speaker listens again')
        self.assertNotIn('屋企人', a.reply)
        self.assertNotRegex(a.reply, '[A-Za-z]')

    def test_not_fine_later_with_the_wake_word(self):
        hub = Hub(asking=[{'id': 9, 'lang': 'yue', 'kind': 'checkin'}])
        a = answer(AUDIO, True, NoWhisper(), hub, Ears('yue', '唔舒服'))
        self.assertEqual(hub.answers, [(9, 'no', 'checkin')])
        self.assertEqual(a.reply, '我而家通知屋企人。')

    def test_a_checkin_before_a_reminder(self):
        hub = Hub(asking=[{'id': 3, 'lang': 'yue'}, {'id': 9, 'lang': 'yue', 'kind': 'checkin'}])
        answer(AUDIO, True, NoWhisper(), hub, Ears('yue', '好'))
        self.assertEqual(hub.answers, [(9, 'yes', 'checkin')], '好 answers the check-in')
        hub = Hub(asking=[{'id': 3, 'lang': 'yue'}, {'id': 9, 'lang': 'yue', 'kind': 'checkin'}])
        answer(AUDIO, True, NoWhisper(), hub, Ears('yue', '食咗喇'))
        self.assertEqual(hub.answers, [(3, 'yes')], "食咗 is the reminder's")

    def test_no_checkin_waiting(self):
        hub = Hub(asking=[{'id': 3, 'lang': 'yue'}])
        answer(AUDIO, True, NoWhisper(), hub, Ears('yue', '冇事'))
        self.assertEqual(hub.answers, [], "冇事 doesn't answer a reminder")


if __name__ == '__main__':
    unittest.main()


class MovementKindTest(unittest.TestCase):
    """A tai chi time's "要唔要開始八式太極拳？": a yes starts it, a no leaves it for today."""
    M = ask.MOVEMENT

    def test_yes(self):
        for t, lang in [('好', 'yue'), ('好呀', 'yue'), ('要', 'yue'), ('開始', 'yue'), ('一齊打', 'yue'), ('好的', 'zh'), ('开始吧', 'zh'),
                        ('要', 'zh'), ('Có', 'vi'), ('Bắt đầu', 'vi'), ('Tập thôi', 'vi'), ('Được nhé', 'vi'), ('Yes', 'en'), ("Let's go", 'en'),
                        ('Sure thanks', 'en'), ('OK', 'en')]:
            self.assertEqual(ask.kind(t, lang, self.M), ask.YES, t)

    def test_no(self):
        for t, lang in [('唔要', 'yue'), ('唔打喇', 'yue'), ('遲啲先', 'yue'), ('下次先', 'yue'), ('今日唔打', 'yue'), ('唔得閒', 'yue'),
                        ('不要了', 'zh'), ('不了', 'zh'), ('等一下', 'zh'), ('下次吧', 'zh'), ('Không', 'vi'), ('Để sau nhé', 'vi'),
                        ('Thôi', 'vi'), ('No', 'en'), ('Not today', 'en'), ('Maybe later', 'en'), ("I'm tired", 'en')]:
            self.assertEqual(ask.kind(t, lang, self.M), ask.NO, t)

    def test_a_reminders_answer_is_not_a_yes_to_tai_chi_and_a_command_is_not_an_answer(self):
        self.assertIsNone(ask.kind('食咗藥', 'yue', self.M))
        self.assertIsNone(ask.kind('開始打太極', 'yue', self.M), 'the command itself starts it, as always')
        self.assertIsNone(ask.kind('開廚房燈', 'yue', self.M))

    def test_loose_straight_after(self):
        self.assertEqual(ask.loose_kind('好啦好啦', 'yue', self.M), ask.YES)
        self.assertEqual(ask.loose_kind('唔好喇', 'yue', self.M), ask.NO, '唔好 has a 好 in it')
        self.assertEqual(ask.loose_kind('no not now thanks', 'en', self.M), ask.NO)
        self.assertEqual(ask.loose_kind('okay then', 'en', self.M), ask.YES)

    def test_kinds_order(self):
        hub = Hub(asking=[{'id': 1, 'lang': 'yue'}, {'id': 2, 'lang': 'yue', 'kind': 'movement'}, {'id': 3, 'lang': 'yue', 'kind': 'checkin'}])
        self.assertEqual(ask.kinds_waiting(hub), [ask.CHECKIN, ask.MOVEMENT, ask.REMINDER])


class MovementPipelineTest(unittest.TestCase):
    def test_yes_straight_after_the_invitation(self):
        hub = Hub(asking=[{'id': 12, 'lang': 'yue', 'kind': 'movement'}])
        a = answer(AUDIO, True, NoWhisper(), hub, Ears('yue', '好呀'), asked='ask:12', prefer='yue')
        self.assertEqual(hub.answers, [(12, 'yes', 'movement')])
        self.assertEqual((a.reply, a.handled), ('好，我哋開始。', True))
        self.assertEqual(hub.sent, [])

    def test_not_today_later_with_the_wake_word(self):
        hub = Hub(asking=[{'id': 12, 'lang': 'en', 'kind': 'movement'}])
        a = answer(AUDIO, True, NoWhisper(), hub, Ears('en', 'Not today'), prefer='en')
        self.assertEqual(hub.answers, [(12, 'no', 'movement')])
        self.assertEqual(a.reply, 'OK, another time.')


class WellbeingHub(Hub):
    """HomeHub asking today's well-being question (id 7): it reads the answer, and says thanks or that it isn't one."""

    def __init__(self, accept=('三杯', 'ba ly', 'six', '唔係我')):
        super().__init__(asking=[{'id': 7, 'lang': 'yue', 'kind': 'wellbeing', 'speaker': 'Bathroom'}])
        self.accept_words, self.heard = accept, []

    def answer_wellbeing(self, ask_id, text, lang, speaker):
        self.heard.append((ask_id, text, lang, speaker))
        return '多謝，記低咗。' if text.strip(' 。.') in self.accept_words else None


class WellbeingTest(unittest.TestCase):
    def test_answer_straight_after_the_question(self):
        hub = WellbeingHub()
        a = answer(AUDIO, True, NoWhisper(), hub, Ears('yue', '三杯'), asked='ask:7', prefer='yue', where='Bathroom')
        self.assertEqual(hub.heard[0], (7, '三杯', 'yue', 'Bathroom'))
        self.assertEqual((a.reply, a.handled), ('多謝，記低咗。', True))
        self.assertEqual(hub.sent, [], 'not sent as a command')

    def test_not_an_answer_goes_on_as_a_command(self):
        hub = WellbeingHub()
        a = answer(AUDIO, True, NoWhisper(), hub, Ears('en', 'Turn on the office lamp'))
        self.assertTrue(a.handled)
        self.assertEqual(hub.sent[-1:], ['Turn on the office lamp'])

    def test_a_long_sentence_isnt_sent_as_an_answer(self):
        hub = WellbeingHub()
        answer(AUDIO, True, NoWhisper(), hub, Ears('en', 'please turn on the office lamp and the kitchen light for ten minutes'))
        self.assertEqual(hub.heard, [])

    def test_talk_straight_after_gets_no_reply(self):
        hub = WellbeingHub()
        a = answer(AUDIO, True, NoWhisper(), hub, Ears('yue', '今日好熱呀'), asked='ask:7', prefer='yue', where='Bathroom')
        self.assertFalse(a.handled)
        self.assertTrue(a.quiet, 'like a reminder: the room talking, not an answer')

    def test_only_on_the_speaker_that_asked(self):
        hub = WellbeingHub()
        answer(AUDIO, True, NoWhisper(), hub, Ears('yue', '三杯'), where='Kitchen')
        answer(AUDIO, True, NoWhisper(), hub, Ears('yue', '三杯'))
        self.assertEqual(hub.heard, [], 'another room, or a speaker that didn’t say, can’t answer for them')

    def test_a_check_in_comes_first(self):
        hub = WellbeingHub()
        hub.asking.append({'id': 9, 'lang': 'yue', 'kind': 'checkin'})
        answer(AUDIO, True, NoWhisper(), hub, Ears('yue', '冇事'), asked='ask:9', prefer='yue', where='Bathroom')
        self.assertEqual(hub.heard, [])
        self.assertEqual(hub.answers, [(9, 'yes', 'checkin')])

    def test_short_answer(self):
        for t in ['三杯', 'ba ly', 'eggs and chicken', 'an hour and a half', '雞蛋同豆腐']:
            self.assertTrue(ask.short_answer(t), t)
        for t in ['', '。', '開咗廚房燈未呀然後熄埋客廳燈同埋門口燈', 'one two three four five six seven eight nine']:
            self.assertFalse(ask.short_answer(t), t)
