"""HomeHub's "Did you mean…?" out loud: a command its rules missed comes back as "Turn on Porch light?",
the speaker listens again, and a yes or no answers it, in each language."""
import http.server
import json
import threading
import unittest

from homehub_voice import messages as msg
from homehub_voice import confirm
from homehub_voice.homehub import CommandResult, HomeHub
from homehub_voice.pipeline import LISTEN, answer, asked_of

AUDIO = b'\0' * 32000


class KindTest(unittest.TestCase):
    def test_english(self):
        for t in ['Yes.', 'yeah', 'Yes please', 'OK.', 'Sure, thanks', "That's right", 'Go ahead.', 'Do it']:
            self.assertEqual(confirm.kind(t, 'en'), confirm.YES, t)
        for t in ['No.', 'Nope', 'Cancel', "Don't", 'Never mind', 'No thanks.']:
            self.assertEqual(confirm.kind(t, 'en'), confirm.NO, t)
        for t in ['Turn on the porch light.', 'What time is it?', 'Yes turn it on now please thanks']:
            self.assertIsNone(confirm.kind(t, 'en'), t)

    def test_cantonese(self):
        for t in ['係', '係呀', '系', '好', '好呀', '啱', '得', '冇錯', '唔該', '好呀，唔該', '是']:
            self.assertEqual(confirm.kind(t, 'yue'), confirm.YES, t)
        for t in ['唔係', '唔使', '唔好', '唔要', '錯', '取消', '唔係呀', '不是']:
            self.assertEqual(confirm.kind(t, 'yue'), confirm.NO, t)
        self.assertIsNone(confirm.kind('開廚房燈', 'yue'))

    def test_mandarin(self):
        for t in ['是', '是的', '好', '好的', '对', '对的', '可以', '嗯', '行', '没错']:
            self.assertEqual(confirm.kind(t, 'zh'), confirm.YES, t)
        for t in ['不', '不是', '不要', '不用', '别', '取消', '不对', '算了']:
            self.assertEqual(confirm.kind(t, 'zh'), confirm.NO, t)

    def test_vietnamese(self):
        for t in ['Có.', 'Vâng ạ', 'Dạ', 'Ừ', 'Đúng rồi', 'Được', 'Đồng ý', 'co', 'vang a']:
            self.assertEqual(confirm.kind(t, 'vi'), confirm.YES, t)
        for t in ['Không.', 'Không ạ', 'Thôi', 'Đừng', 'Không phải', 'khong']:
            self.assertEqual(confirm.kind(t, 'vi'), confirm.NO, t)
        # Without accents, "dung" could be đúng (yes) or đừng (don't): neither.
        self.assertIsNone(confirm.kind('dung', 'vi'))

    def test_vietnamese_said_twice(self):
        # From the Pi's log, 2026-12-06: PHẢI PHẢI answered "Có phải bạn muốn tắt đèn bếp không?"
        for t in ['PHẢI PHẢI', 'Phải, phải.', 'có có', 'Vâng vâng', 'phai phai']:
            self.assertEqual(confirm.kind(t, 'vi'), confirm.YES, t)
        for t in ['Không không', 'khong khong']:
            self.assertEqual(confirm.kind(t, 'vi'), confirm.NO, t)

    def test_said_twice_in_every_language(self):
        for t, lang in (('Yes, yes.', 'en'), ('yeah yeah', 'en'), ('係係', 'yue'), ('好好', 'yue'), ('係係係', 'yue'),
                        ('啱啱', 'yue'), ('是是', 'zh'), ('对对', 'zh'), ('好好', 'zh')):
            self.assertEqual(confirm.kind(t, lang), confirm.YES, t)
        for t, lang in (('No no', 'en'), ('唔係唔係', 'yue'), ('不不', 'zh'), ('不是不是', 'zh')):
            self.assertEqual(confirm.kind(t, lang), confirm.NO, t)

    def test_loose_straight_after(self):
        self.assertEqual(confirm.loose_kind('Yes, turn it on', 'en'), confirm.YES)
        self.assertEqual(confirm.loose_kind('No, leave it', 'en'), confirm.NO)
        self.assertEqual(confirm.loose_kind('係呀開啦', 'yue'), confirm.YES)
        self.assertEqual(confirm.loose_kind('唔係嗰個', 'yue'), confirm.NO)
        self.assertEqual(confirm.loose_kind('Có, bật đi', 'vi'), confirm.YES)
        self.assertEqual(confirm.loose_kind('Phải, tắt đi', 'vi'), confirm.YES)
        self.assertIsNone(confirm.loose_kind('Phải không?', 'vi'))

    def test_a_sound_before_the_answer(self):
        for t, lang in (('À phải', 'vi'), ('ờ có', 'vi'), ('嗯係', 'yue'), ('呃，好呀', 'yue'), ('Uh, yes.', 'en'), ('oh yeah', 'en')):
            self.assertEqual(confirm.loose_kind(t, lang), confirm.YES, t)
        self.assertEqual(confirm.loose_kind('à không', 'vi'), confirm.NO)
        self.assertEqual(confirm.loose_kind('嗯唔係', 'yue'), confirm.NO)

    def test_the_questions_own_verb_is_a_yes(self):
        # "Có phải bạn muốn tắt đèn bếp không?" answered "tắt đi" (2026-12-06).
        for t, lang in (('tắt đi', 'vi'), ('Ừ, tắt đi nhé', 'vi'), ('tắt', 'vi'), ('熄啦', 'yue'), ('係，熄咗佢', 'yue'),
                        ('关吧', 'zh'), ('Turn it off.', 'en'), ('yes, off', 'en'), ('off please', 'en')):
            self.assertEqual(confirm.loose_kind(t, lang, 'off'), confirm.YES, t)
        self.assertEqual(confirm.loose_kind('bật đi', 'vi', 'on'), confirm.YES)
        self.assertEqual(confirm.loose_kind('開啦', 'yue', 'on'), confirm.YES)
        # The other verb, a "don't", or another name: not a yes to this question.
        for t, lang in (('bật đi', 'vi'), ('đừng tắt', 'vi'), ('唔好熄', 'yue'), ("don't turn it off", 'en'), ('turn it on', 'en'),
                        ('tắt đèn phòng khách', 'vi'), ('熄客廳燈', 'yue'), ('turn off the porch light', 'en'), ('tắt hết', 'vi')):
            self.assertNotEqual(confirm.loose_kind(t, lang, 'off'), confirm.YES, t)
        # No verb known (an older question): as before.
        self.assertIsNone(confirm.loose_kind('tắt đi', 'vi'))

    def test_the_verb_is_kept_from_a_question_in_any_language(self):
        self.assertEqual(confirm.parse(confirm.asking('a1', 'Có phải bạn muốn tắt đèn bếp không?')), ('a1', 'off'))
        self.assertEqual(confirm.parse(confirm.asking('a2', '係咪要開卓希床頭燈？')), ('a2', 'on'))
        self.assertEqual(confirm.parse(confirm.asking('a3', '要关掉厨房灯吗？')), ('a3', 'off'))
        self.assertEqual(confirm.parse(confirm.asking('a4', 'Should I turn on Porch light?')), ('a4', 'on'))
        self.assertEqual(confirm.parse(confirm.asking('a5', 'Có phải bạn muốn chạy Good night không?')), ('a5', None))
        self.assertEqual(confirm.loose_kind('Không, cảm ơn', 'vi'), confirm.NO)
        self.assertIsNone(confirm.loose_kind('Turn off the desk lamp in the office', 'en'))
        self.assertIsNone(confirm.loose_kind('Tell me what time it is', 'en'))

    def test_a_length_of_time_after_the_answer_keeps_it_an_answer(self):
        # From the Pi's log, 2026-11-26: 系啦五十分钟 answered 係咪要開早餐燈仔？
        for text, lang in (('系啦五十分钟。', 'yue'), ('係啦，五十分鐘', 'yue'), ('好呀，個半鐘', 'yue'), ('是的，三十分钟', 'zh'),
                           ('Yes, for two hours.', 'en'), ('Yes please, 30 minutes', 'en'), ('Sure, half an hour.', 'en'),
                           ('Yes turn it on for an hour and a half', 'en'), ('Có, ba mươi phút', 'vi'), ('Vâng, một tiếng', 'vi')):
            self.assertEqual(confirm.loose_kind(text, lang), confirm.YES, text)
        self.assertEqual(confirm.loose_kind('唔係，五十分鐘', 'yue'), confirm.NO)
        self.assertEqual(confirm.loose_kind('No, for two hours', 'en'), confirm.NO)
        self.assertIsNone(confirm.loose_kind('Turn off the desk lamp in the office for ten minutes', 'en'))


class Hub:
    """HomeHub with Claude chosen: commands it doesn't know come back as a question."""
    names = ['Porch light', 'Desk lamp', '廚房燈']
    scenes: list = []
    groups: list = []
    asking: list = []
    can_ask = True

    def __init__(self, gone=False):
        self.sent, self.answers, self.heard, self.gone = [], [], [], gone

    def command(self, text, retry=False, lang=None, ask=False):
        self.sent.append((text, retry, lang, ask))
        if text.lower().startswith(('turn ', 'run ')):
            return CommandResult(True, 'Done.')
        if ask and not retry:
            q = {'en': 'Turn on Porch light?', 'yue': '係咪要開Porch light？', 'zh': '要打开Porch light吗？', 'vi': 'Bật Porch light?'}[lang or 'en']
            return CommandResult(False, q, [], None, q, lang or 'en', 'c1')
        return CommandResult(False, "Sorry, I didn't understand.")

    def answer_confirm(self, confirm_id, k, heard=''):
        self.answers.append((confirm_id, k))
        self.heard.append(heard)
        if self.gone:
            return None
        return {'handled': k == 'yes', 'response': 'Turned on Porch light.' if k == 'yes' else 'OK, I left everything as it was.', 'lang': 'en'}

    def answer_ask(self, *a):
        raise AssertionError('not a reminder')

    def sos(self, *a):
        return {'state': 'nothing'}


class Whisper:
    def __init__(self, text):
        self.text = text

    def transcribe(self, audio, names):
        return self.text


class Ears:
    def __init__(self, lang, text, chinese=('yue',)):
        self.lang, self.text, self.chinese = lang, text, chinese

    def hear(self, audio):
        return self.lang, self.text

    def transcribe(self, audio, lang=None):
        return self.text


class ViEars:
    def __init__(self, text):
        self.text = text

    def transcribe(self, audio):
        return self.text


class NameHub(Hub):
    """HomeHub v0.3.40 and later: a name heard alone comes back as a yes-or-no question."""
    def __init__(self, guess=True):
        super().__init__()
        self.guess = guess

    def command(self, text, retry=False, lang=None, ask=False, name_alone=False):
        if name_alone:
            self.sent.append((text, 'name alone', lang))
            if not self.guess:
                return CommandResult(False, "Sorry, I didn't understand.")
            q = {'yue': f'係咪要開{text}？', 'vi': f'Có phải bạn muốn bật {text} không?'}[lang]
            return CommandResult(False, q, [], None, q, lang, 'n1')
        return super().command(text, retry, lang, ask)


class NameAloneTest(unittest.TestCase):
    """卓希床頭燈 with 開 lost: "on or off?" couldn't be answered 係 (2026-11-28). Now a yes or no."""

    def test_a_name_alone_is_asked_as_a_yes_or_no_and_hai_answers_it(self):
        hub = NameHub()
        a = answer(AUDIO, True, Whisper(''), hub, Ears('yue', '廚房燈'))
        self.assertEqual(hub.sent, [('廚房燈', 'name alone', 'yue')])
        self.assertEqual((a.reply, a.handled, a.lang), ('係咪要開廚房燈？', False, 'yue'))
        self.assertTrue(a.asked.startswith(confirm.PREFIX))
        b = answer(AUDIO, True, Whisper(''), hub, Ears('yue', '係'), asked=a.asked, prefer=a.lang)
        self.assertEqual(hub.answers, [('n1', 'yes')])
        self.assertTrue(b.handled)

    def test_a_yes_labelled_japanese_is_read_in_the_questions_language(self):
        """2026-12-04: 係咪要熄廚房燈？ answered 好啦, labelled Japanese ('はら'): it went to Whisper, which never finished."""
        class Labelled(Ears):
            def transcribe(self, audio, lang=None):
                return '好啦。'
        class NoWhisper:
            def transcribe(self, audio, names):
                raise AssertionError('Whisper not needed')
        hub = NameHub()
        a = answer(AUDIO, True, Whisper(''), hub, Ears('yue', '廚房燈'))
        b = answer(AUDIO, True, NoWhisper(), hub, Labelled('ja', 'はら。'), asked=a.asked, prefer=a.lang)
        self.assertEqual(hub.answers, [('n1', 'yes')])
        self.assertTrue(b.handled)

    def test_on_or_off_is_still_asked_when_homehub_cannot_guess(self):
        a = answer(AUDIO, True, Whisper(''), NameHub(guess=False), Ears('yue', '廚房燈'))
        self.assertEqual((a.reply, a.asked), ('你想開定熄廚房燈？', '廚房燈'))

    def test_an_older_homehub_gets_on_or_off(self):
        # Hub.command doesn't take name_alone: HomeHub before v0.3.40.
        a = answer(AUDIO, True, Whisper(''), Hub(), Ears('yue', '廚房燈'))
        self.assertEqual((a.reply, a.asked), ('你想開定熄廚房燈？', '廚房燈'))


class PipelineTest(unittest.TestCase):
    def test_english_miss_is_asked_and_yes_answers_it(self):
        hub = Hub()
        a = answer(AUDIO, True, Whisper('Make the front brighter.'), hub)
        self.assertEqual((a.reply, a.handled, a.asked, a.lang), ('Turn on Porch light?', False, 'confirm:c1|on', 'en'))
        self.assertEqual(hub.sent[-1], ('Make the front brighter.', False, 'en', True))
        b = answer(AUDIO, True, Whisper('Yes.'), hub, asked=a.asked, prefer=a.lang)
        self.assertEqual(hub.answers, [('c1', 'yes')])
        self.assertEqual((b.reply, b.handled, b.asked), ('Turned on Porch light.', True, None))

    def test_the_words_of_the_yes_go_to_homehub(self):
        # HomeHub reads how long from them.
        hub = Hub()
        answer(AUDIO, True, Whisper('Yes, for two hours.'), hub, asked='confirm:c1', prefer='en')
        self.assertEqual((hub.answers, hub.heard), ([('c1', 'yes')], ['Yes, for two hours.']))

    def test_no(self):
        hub = Hub()
        b = answer(AUDIO, True, Whisper('No thanks.'), hub, asked='confirm:c1', prefer='en')
        self.assertEqual(hub.answers, [('c1', 'no')])
        self.assertEqual(b.reply, 'OK, I left everything as it was.')

    def test_a_new_command_instead_drops_the_question(self):
        hub = Hub()
        b = answer(AUDIO, True, Whisper('Turn off the desk lamp.'), hub, asked='confirm:c1', prefer='en')
        self.assertEqual(hub.answers, [])
        self.assertEqual(b.reply, 'Done.')

    def test_just_some_of_them_is_a_command_with_the_questions_verb(self):
        # Voice PE, 2026-11-27: "Should I turn on Kitchen Thermostat, Kitchen ceiling lights and Kitchen
        # counter lights for 30 minutes?" "Just the kitchen lights for 30 minutes." → "I heard words…".
        hub = Hub()
        a = answer(AUDIO, True, Whisper('Make the front brighter.'), hub)
        b = answer(AUDIO, True, Whisper('Just the kitchen lights for 30 minutes.'), hub, asked=a.asked, prefer=a.lang)
        self.assertEqual(hub.sent[-1][0], 'turn on the kitchen lights for 30 minutes')
        self.assertEqual(hub.answers, [], 'the question is dropped')
        self.assertTrue(b.handled)
        c = answer(AUDIO, True, Whisper('No, only the desk lamp.'), hub, asked='confirm:c2|off', prefer='en')
        self.assertEqual(hub.sent[-1][0], 'turn off the desk lamp')
        self.assertTrue(c.handled)
        # Without a question, "just" is only words.
        answer(AUDIO, True, Whisper('Just the desk lamp.'), hub)
        self.assertEqual(hub.sent[-1][0], 'Just the desk lamp.')

    def test_asking_and_parse(self):
        self.assertEqual(confirm.asking('c1', 'Should I turn off Hall Thermostat?'), 'confirm:c1|off')
        # Since 2026-12-06 the verb of a question in Cantonese, Mandarin or Vietnamese is kept too.
        self.assertEqual(confirm.asking('c1', '係咪要開Porch light？'), 'confirm:c1|on')
        self.assertEqual(confirm.parse('confirm:c1|on'), ('c1', 'on'))
        self.assertEqual(confirm.parse('confirm:c1'), ('c1', None))
        self.assertEqual(confirm.parse('confirm:a|b'), ('a|b', None))

    def test_yes_without_a_question_is_just_words(self):
        hub = Hub()
        answer(AUDIO, True, Whisper('Yes.'), hub)
        self.assertEqual(hub.answers, [])

    def test_question_gone(self):
        hub = Hub(gone=True)
        b = answer(AUDIO, True, Whisper('Yes.'), hub, asked='confirm:c1', prefer='en')
        self.assertEqual(b.reply, msg.say('voice.question_gone', 'en'))
        self.assertFalse(b.handled)

    def test_first_try_heard_again_isnt_asked(self):
        # With Cantonese on, English is tried with SenseVoice's words first (a retry): no question then.
        hub = Hub()
        a = answer(AUDIO, True, Whisper('Make the front brighter.'), hub, Ears('en', 'Make the front brighter.'))
        self.assertEqual([s[1:] for s in hub.sent], [(True, 'en', True), (False, 'en', True)])
        self.assertEqual(a.asked, 'confirm:c1|on')

    def test_cantonese_miss_and_yes(self):
        hub = Hub()
        a = answer(AUDIO, True, Whisper(''), hub, Ears('yue', '個門口燈開大啲'))
        self.assertEqual((a.reply, a.lang, a.asked), ('係咪要開Porch light？', 'yue', 'confirm:c1|on'))
        self.assertEqual(hub.sent[-1][2:], ('yue', True))
        b = answer(AUDIO, True, Whisper(''), hub, Ears('yue', '係呀'), asked=a.asked, prefer='yue')
        self.assertEqual(hub.answers, [('c1', 'yes')])
        self.assertTrue(b.handled)

    def test_cantonese_name_alone_asks_its_own_question(self):
        # 廚房燈 alone: the bridge asks "on or off?" itself, so HomeHub isn't asked to.
        hub = Hub()
        a = answer(AUDIO, True, Whisper(''), hub, Ears('yue', '廚房燈'))
        self.assertEqual(a.asked, '廚房燈')
        self.assertFalse(any(s[3] for s in hub.sent))

    def test_vietnamese_miss_and_no(self):
        hub = Hub()
        a = answer(AUDIO, True, Whisper(''), hub, vi_ears=ViEars('làm sáng phía trước'), prefer='vi')
        self.assertEqual((a.reply, a.lang, a.asked), ('Bật Porch light?', 'vi', 'confirm:c1'))
        b = answer(AUDIO, True, Whisper(''), hub, vi_ears=ViEars('Không.'), asked=a.asked, prefer='vi')
        self.assertEqual(hub.answers, [('c1', 'no')])
        self.assertEqual(b.reply, 'OK, I left everything as it was.')

    def test_the_wake_word_goes_with_a_miss(self):
        # From the Pi, 2026-11-21: "冇有熄啊亮灯" after 老友, its end heard as 冇有. HomeHub's Claude is told
        # the wake word, so it can leave it out.
        class Woken(Hub):
            def command(self, text, retry=False, lang=None, ask=False, wake=None):
                self.wakes.append(wake)
                return super().command(text, retry, lang, ask)
        hub = Woken()
        hub.wakes = []
        answer(AUDIO, True, Whisper(''), hub, Ears('yue', '冇有熄啊亮灯。'), wake='老友')
        self.assertIn('老友', hub.wakes)
        # Listening again with no wake word, none is sent.
        hub.wakes.clear()
        answer(AUDIO, True, Whisper(''), hub, Ears('yue', '冇有熄啊亮灯。'))
        self.assertEqual(set(hub.wakes), {None})

    def test_talk_in_the_room_claude_cant_place_stays_quiet(self):
        class Nothing(Hub):
            def command(self, text, retry=False, lang=None, ask=False):
                self.sent.append((text, retry, lang, ask))
                return CommandResult(False, "Sorry, I didn't understand.")
        hub = Nothing()
        a = answer(AUDIO, True, Whisper("I don't want to pay for your drink tonight."), hub)
        self.assertTrue(hub.sent[-1][3], 'Claude is asked')
        self.assertTrue(a.chatter, 'nothing to ask about: the speaker stays quiet')

    def test_a_bridge_against_a_homehub_that_cant_ask(self):
        class Old(Hub):
            can_ask = False

            def command(self, text, retry=False):
                self.sent.append((text, retry, None, False))
                return CommandResult(False, "Sorry, I didn't understand.")
        hub = Old()
        a = answer(AUDIO, True, Whisper('Make the front brighter.'), hub)
        self.assertIsNone(a.asked)


class Stub(http.server.BaseHTTPRequestHandler):
    seen: list = []

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        Stub.seen.append((self.path, body))
        if self.path.endswith('/command'):
            out = {'handled': False, 'response': 'Turn on Porch light?', 'say': 'Turn on Porch light?', 'lang': 'en',
                   'confirmId': 'a/b', 'actions': []}
            code = 200
        elif self.path.endswith('/confirm/a%2Fb'):
            out, code = {'handled': True, 'response': 'Turned on Porch light.', 'lang': 'en'}, 200
        else:
            out, code = {'error': 'Not asking'}, 404
        data = json.dumps(out).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *a):
        pass


class ClientTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Stub)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.url = f'http://127.0.0.1:{cls.server.server_address[1]}'

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def test_ask_and_answer(self):
        h = HomeHub(self.url, 'k')
        h.names = ['Porch light']
        res = h.command('make the front brighter', lang='en', ask=True)
        self.assertEqual(Stub.seen[-1], ('/internal/voice/command', {'text': 'make the front brighter', 'questions': True, 'ask': True, 'lang': 'en'}))
        self.assertEqual((res.say, res.say_lang, res.confirm_id), ('Turn on Porch light?', 'en', 'a/b'))
        self.assertEqual(h.answer_confirm('a/b', 'yes')['response'], 'Turned on Porch light.')
        self.assertEqual(Stub.seen[-1][1], {'answer': 'yes'})
        self.assertIsNone(h.answer_confirm('gone', 'yes'))

    def test_retry_never_asks(self):
        h = HomeHub(self.url, 'k')
        h.names = ['Porch light']
        h.command('make the front brighter', retry=True, lang='en', ask=True)
        self.assertEqual(Stub.seen[-1][1], {'text': 'make the front brighter', 'questions': True, 'retry': True, 'lang': 'en'})

    def test_a_question_goes_with_what_was_heard(self):
        h = HomeHub(self.url, 'k')
        h.command("what's the weather today", lang='yue', heard='紐約天氣點')
        self.assertEqual(Stub.seen[-1][1], {'text': "what's the weather today", 'questions': True, 'lang': 'yue', 'heard': '紐約天氣點'})


if __name__ == '__main__':
    unittest.main()


class MusicHub(NameHub):
    """HomeHub v0.3.83 and later: "Which speaker?" comes back with listen, and the room said next plays it."""
    def command(self, text, retry=False, lang=None, ask=False, name_alone=False, **kw):
        if name_alone:
            return super().command(text, retry, lang, ask, name_alone)
        self.sent.append((text, retry, lang, ask))
        if text.startswith('唱'):
            q = '邊個喇叭？講個房間，例如廚房。'
            return CommandResult(True, q, [], None, q, 'yue', None, True)
        if text in ('廚房', '厨房'):
            s = '喺 Kitchen Sonos 播緊沉默是金。'
            return CommandResult(True, s, [], None, s, 'yue')
        return CommandResult(False, "Sorry, I didn't understand.")


class ListenForAnswerTest(unittest.TestCase):
    """唱沉默是金 → "邊個喇叭？" → 廚房 did nothing: the speaker didn't listen for the room (2026-12-02)."""

    def test_the_room_said_after_which_speaker_goes_to_homehub_as_heard(self):
        hub = MusicHub()
        a = answer(AUDIO, True, Whisper(''), hub, Ears('yue', '唱沉默是金'))
        self.assertEqual((a.reply, a.asked, a.lang), ('邊個喇叭？講個房間，例如廚房。', LISTEN, 'yue'))
        # 廚房 alone would be taken for 廚房燈's name and asked "on or off?"; listening, it's sent as heard.
        b = answer(AUDIO, True, Whisper(''), hub, Ears('yue', '廚房'), asked=a.asked, prefer=a.lang)
        self.assertEqual(hub.sent[-1][0], '廚房')
        self.assertEqual((b.reply, b.asked), ('喺 Kitchen Sonos 播緊沉默是金。', None))
        self.assertNotIn('name alone', [x[1] for x in hub.sent])

    def test_the_room_is_heard_in_the_language_it_was_said_in_not_the_questions(self):
        # Asked in Mandarin, answered 廚房 in Cantonese: a second pass set to Mandarin wrote 请方爸爸 and
        # nothing played (2026-12-03). SenseVoice's label for the answer decides the second pass.
        class TwoEars(Ears):
            def transcribe(self, audio, lang=None):
                return '请方爸爸' if lang == 'zh' else '廚房'
        hub = MusicHub()
        b = answer(AUDIO, True, Whisper(''), hub, TwoEars('yue', '厨房', chinese=('yue', 'zh')), asked=LISTEN, prefer='zh')
        self.assertEqual(hub.sent[-1][:3], ('廚房', False, 'yue'))
        self.assertEqual(b.reply, '喺 Kitchen Sonos 播緊沉默是金。')
        # Said in Mandarin, as asked: heard in Mandarin, as before.
        class ZhEars(Ears):
            def transcribe(self, audio, lang=None):
                return '厨房' if lang == 'zh' else '球場'
        hub = MusicHub()
        answer(AUDIO, True, Whisper(''), hub, ZhEars('zh', '厨房', chinese=('yue', 'zh')), asked=LISTEN, prefer='zh')
        self.assertEqual([x[:3] for x in hub.sent], [('厨房', False, 'zh')], 'taken: the other language isn\'t tried')

    def test_a_room_labelled_in_the_wrong_language_is_heard_in_the_other_too(self):
        # Asked in Cantonese (邊間房嘅喇叭？), 廚房 was labelled Mandarin, heard as 解风, and the speaker said
        # 抱歉，我没听懂 every time it was answered (2026-12-04). HomeHub didn't take 解风, so it's heard in
        # Cantonese too, and plays.
        class MisLabelled(Ears):
            def transcribe(self, audio, lang=None):
                return '解风' if lang == 'zh' else '廚房'
        hub = MusicHub()
        b = answer(AUDIO, True, Whisper(''), hub, MisLabelled('zh', '解风', chinese=('yue', 'zh')), asked=LISTEN, prefer='yue')
        self.assertEqual([x[0] for x in hub.sent], ['解风', '廚房'])
        self.assertEqual(hub.sent[-1][2], 'yue')
        self.assertEqual((b.reply, b.lang), ('喺 Kitchen Sonos 播緊沉默是金。', 'yue'))

    def test_an_answer_heard_in_neither_language_is_missed_in_the_questions(self):
        class Neither(Ears):
            def transcribe(self, audio, lang=None):
                return '崔雨峰' if lang == 'zh' else '催雨風'
        hub = MusicHub()
        b = answer(AUDIO, True, Whisper(''), hub, Neither('zh', '崔雨峰', chinese=('yue', 'zh')), asked=LISTEN, prefer='yue')
        self.assertEqual([x[0] for x in hub.sent], ['崔雨峰', '催雨風'])
        self.assertFalse(b.handled)
        self.assertEqual(b.lang, 'yue', 'asked in Cantonese, so missed in Cantonese, not 抱歉，我没听懂')

    def test_a_room_labelled_english_is_heard_in_the_questions_language_and_whisper_isnt_asked(self):
        # Asked 邊間房嘅喇叭？, 廚房 said in a noisy kitchen was labelled English ("Thank you."), went to Whisper,
        # which took 25 s to write "Thank you for watching" again and again, and nothing was said (2026-12-09).
        class NoWhisper:
            def transcribe(self, audio, names):
                raise AssertionError('Whisper isn\'t asked')
        class Noisy(Ears):
            def transcribe(self, audio, lang=None):
                return '廚房'   # set to Cantonese, the first language that's on
        hub = MusicHub()
        b = answer(AUDIO, True, NoWhisper(), hub, Noisy('en', 'Thank you.'), asked=LISTEN, prefer='yue')
        self.assertEqual([x[:3] for x in hub.sent], [('廚房', False, 'yue')], (b.reply, b.lang))
        self.assertEqual((b.reply, b.lang), ('喺 Kitchen Sonos 播緊沉默是金。', 'yue'))
        # Heard in neither: missed in Cantonese at once.
        class Garbled(Ears):
            def transcribe(self, audio, lang=None):
                return '催雨風'
        hub = MusicHub()
        b = answer(AUDIO, True, NoWhisper(), hub, Garbled('en', 'Thank you.'), asked=LISTEN, prefer='yue')
        self.assertFalse(b.handled)
        self.assertEqual(b.lang, 'yue')
        # A room said in English to the Cantonese question still plays, from SenseVoice's English.
        class English(Ears):
            def transcribe(self, audio, lang=None):
                return '基神'
        class EnHub(MusicHub):
            def command(self, text, retry=False, lang=None, ask=False, name_alone=False, **kw):
                if text.strip('.').lower() == 'kitchen':
                    self.sent.append((text, retry, lang, ask))
                    return CommandResult(True, 'Playing in the kitchen.', [], None, 'Playing in the kitchen.', 'en')
                return super().command(text, retry, lang, ask, name_alone, **kw)
        b = answer(AUDIO, True, NoWhisper(), EnHub(), English('en', 'Kitchen.'), asked=LISTEN, prefer='yue')
        self.assertEqual(b.reply, 'Playing in the kitchen.')

    def test_without_the_question_a_name_alone_is_still_asked_about(self):
        hub = MusicHub()
        a = answer(AUDIO, True, Whisper(''), hub, Ears('yue', '廚房燈'))
        self.assertEqual(a.reply, '係咪要開廚房燈？')

    def test_an_older_homehub_sends_no_listen(self):
        from homehub_voice.homehub import CommandResult as R
        self.assertIsNone(asked_of(R(True, 'Which speaker?', [], None, 'Which speaker?', 'en')))


class MissedAnswerTest(unittest.TestCase):
    """2026-12-13: asked 係咪要熄客廳燈？, the answer was labelled English, went to Whisper, which took 20 s to write
    '早晨, 早晨, …', and the speaker said "I heard words, just not ones I know" in English."""

    def test_a_miss_after_a_cantonese_question_is_cantonese_and_whisper_isnt_asked(self):
        class NoWhisper:
            def transcribe(self, audio, names):
                raise AssertionError("Whisper isn't asked")
        class Mumbled(Ears):
            def transcribe(self, audio, lang=None):
                return '催雨風'   # neither a yes nor a no (嗯嗯 is a yes)
        hub = Hub()
        hub.command = lambda text, *_, **__: CommandResult(False, '')
        b = answer(AUDIO, True, NoWhisper(), hub, Mumbled('en', 'Hmm.'), asked='confirm:c1|off', prefer='yue')
        self.assertFalse(b.handled)
        self.assertEqual(b.lang, 'yue')
        self.assertNotRegex(b.reply, '[A-Za-z]')

    def test_a_yes_labelled_english_is_still_a_yes(self):
        class Labelled(Ears):
            def transcribe(self, audio, lang=None):
                return '係呀'
        hub = Hub()
        b = answer(AUDIO, True, Whisper(''), hub, Labelled('en', 'Hi ya.'), asked='confirm:c1|off', prefer='yue')
        self.assertEqual(hub.answers, [('c1', 'yes')])
        self.assertTrue(b.handled)


class ChineseWakeNoWhisperTest(unittest.TestCase):
    """2026-12-14: after 老友記, a cut-off command labelled English ('6.') went to Whisper, which took 9 s to write
    "See you.", and the speaker seemed to ignore it."""

    def test_after_lao_you_gei_a_miss_is_said_at_once_in_cantonese(self):
        class NoWhisper:
            def transcribe(self, audio, names):
                raise AssertionError("Whisper isn't asked after 老友記")
        hub = Hub()
        hub.command = lambda text, *_, **__: CommandResult(False, '')
        b = answer(AUDIO, True, NoWhisper(), hub, Ears('en', '6.'), wake='老友記')
        self.assertFalse(b.handled)
        self.assertEqual(b.lang, 'yue')
        self.assertNotRegex(b.reply, '[A-Za-z]')

    def test_english_after_lao_you_gei_still_works_from_sensevoice(self):
        class NoWhisper:
            def transcribe(self, audio, names):
                raise AssertionError("Whisper isn't asked after 老友記")
        hub = Hub()
        hub.command = lambda text, *_, **__: CommandResult(text.lower().startswith('turn off'), 'Turned off Kitchen lights.')
        b = answer(AUDIO, True, NoWhisper(), hub, Ears('en', 'Turn off the kitchen lights.'), wake='老友記')
        self.assertTrue(b.handled)

    def test_an_english_wake_word_still_asks_whisper(self):
        hub = Hub()
        hub.command = lambda text, *_, **__: CommandResult('kitchen' in text.lower(), 'Turned off Kitchen lights.' if 'kitchen' in text.lower() else '')
        b = answer(AUDIO, True, Whisper('Turn off the kitchen lights.'), hub, Ears('en', 'Turn off the kitch.'), wake='Hey Jarvis')
        self.assertTrue(b.handled)


class YesShortTest(unittest.TestCase):
    """2026-12-14: a yes to 係咪要開客廳女人燈？ was answered 等一等, then two sentences over 25 s."""

    def test_a_yes_in_cantonese_has_the_short_reply(self):
        class CantoneseHub(Hub):
            def answer_confirm(self, confirm_id, k, heard=''):
                return {'handled': True, 'response': '開咗客廳女人燈，15分鐘之後熄。', 'lang': 'yue'}
        class Yes(Ears):
            def transcribe(self, audio, lang=None):
                return '係啦'
        b = answer(AUDIO, True, Whisper(''), CantoneseHub(), Yes('yue', '係啦'), asked='confirm:c1|on', prefer='yue')
        self.assertTrue(b.handled)
        self.assertEqual(b.short, msg.say('voice.short.on', 'yue'))
        self.assertEqual(b.reply, '開咗客廳女人燈，15分鐘之後熄。')


class SeveralTest(unittest.TestCase):
    """2026-12-14: 開客廳房男人燈女人燈15分鐘 went to Claude, which asked about the woman's lamp only."""

    class LivingRoom(Hub):
        names = ['客廳男人燈', '客廳女人燈', '客廳燈', '廚房燈', '門口燈']

        def command(self, text, retry=False, lang=None, ask=False, **kw):
            self.sent.append((text, kw.get('spoken')))
            return CommandResult(True, 'Done.')

    def run_it(self, said):
        hub = self.LivingRoom()
        return hub, answer(AUDIO, True, Whisper(''), hub, Ears('yue', said), wake='老友記')

    def test_two_lamps_a_room_said_once_and_how_long(self):
        hub, b = self.run_it('開客廳房男人燈女人燈15分鐘')
        self.assertEqual([t for t, _ in hub.sent], ['turn on 客廳男人燈 for 15 minutes', 'turn on 客廳女人燈 for 15 minutes'])
        self.assertTrue(b.handled)
        self.assertIn('客廳男人燈同客廳女人燈', b.reply)
        self.assertEqual(b.lang, 'yue')

    def test_joined_by_tung(self):
        hub, b = self.run_it('熄廚房燈同門口燈')
        self.assertEqual([t for t, _ in hub.sent], ['turn off 廚房燈', 'turn off 門口燈'])
        self.assertTrue(b.handled)

    def test_one_name_is_as_before(self):
        hub, b = self.run_it('開客廳女人燈')
        self.assertEqual([t for t, _ in hub.sent], ['turn on 客廳女人燈'])


class EnglishWakeMissTest(unittest.TestCase):
    def test_a_miss_after_hey_jarvis_heard_as_mandarin_is_said_in_english(self):
        hub = Hub()
        hub.command = lambda text, *_, **__: CommandResult(False, '')
        b = answer(AUDIO, True, Whisper(''), hub, Ears('zh', '请认好。', chinese=('yue', 'zh')), wake='Hey Jarvis')
        self.assertFalse(b.handled)
        self.assertEqual(b.lang, 'en')
        self.assertEqual(b.reply, msg.say('voice.not_understood', 'en'))


class LoopedTest(unittest.TestCase):
    def test_whisper_saying_one_thing_over_and_over(self):
        from homehub_voice.pipeline import looped
        for t in ['早晨, 早晨, 早晨, 早晨, 早晨, 早晨, 早晨, 早晨, 早晨', '早唞, 早唞, 早唞, 早唞',
                  'Thank you for watching. Thank you for watching. Thank you for watching. Thank you for watching.']:
            self.assertTrue(looped(t), t)
        for t in ['早晨', '早晨, 早晨', 'Turn on the kitchen lights.', 'on on on off', '熄熄熄客廳燈']:
            self.assertFalse(looped(t), t)
