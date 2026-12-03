"""The time, the date and the weather asked in Vietnamese or Cantonese, answered in the same language."""
from __future__ import annotations

import unittest

from homehub_voice import questions as q
from homehub_voice.homehub import CommandResult
from homehub_voice.pipeline import answer

CLOCK = {'asked': 'time', 'hour': 15, 'minute': 45, 'weekday': 5, 'day': 13, 'month': 11, 'year': 2026, 'timezone': 'America/Los_Angeles'}
WEATHER = {
    'unit': 'F',
    'now': {'temperature': 62, 'feelsLike': 60, 'code': 2},
    'today': {'date': '2026-11-13', 'high': 68, 'low': 51, 'rain': 10, 'code': 2},
    'tomorrow': {'date': '2026-11-14', 'high': 59, 'low': 48, 'rain': 70, 'code': 63},
}

WEAR_TODAY = {'when': 'today', 'feels': 60, 'high': 68, 'low': 51, 'warmth': 'light', 'warmsTo': None,
              'umbrella': None, 'raining': False, 'snow': False}
WEAR_TOMORROW = {'when': 'tomorrow', 'feels': 52, 'high': 59, 'low': 48, 'warmth': 'jacket', 'warmsTo': None,
                 'umbrella': 70, 'raining': False, 'snow': False}
WEAR_COLD = {'when': 'today', 'feels': -4, 'high': 9, 'low': -1, 'warmth': 'heavy', 'warmsTo': 9,
             'umbrella': None, 'raining': False, 'snow': True}


class KindTest(unittest.TestCase):
    def test_vietnamese(self):
        for text, kind in [('Mấy giờ rồi?', 'time'), ('Bây giờ là mấy giờ', 'time'), ('Hôm nay thứ mấy?', 'date'),
                           ('Hôm nay ngày bao nhiêu', 'date'), ('Thời tiết hôm nay thế nào?', 'today'),
                           ('Bây giờ bao nhiêu độ', 'today'), ('Ngày mai thời tiết ra sao', 'tomorrow'),
                           ('Hôm nay có mưa không?', 'rain-today'), ('Ngày mai trời có mưa không', 'rain-tomorrow')]:
            self.assertEqual(q.vi_kind(text), kind, text)

    def test_what_to_wear(self):
        for text, kind in [('Hôm nay mặc gì?', 'wear-today'), ('Ngày mai nên mặc gì', 'wear-tomorrow'),
                           ('Có cần áo khoác không', 'wear-today')]:
            self.assertEqual(q.vi_kind(text), kind, text)
        for text, kind in [('今日著咩衫？', 'wear-today'), ('聽日要著咩衫好', 'wear-tomorrow'), ('使唔使著外套', 'wear-today'),
                           ('要唔要著褸', 'wear-today'), ('着乜嘢衫', 'wear-today'), ('今日應該著幾多衫', 'wear-today'),
                           ('我應該着啲咩', 'wear-today'), ('聽日應該著啲乜', 'wear-tomorrow')]:
            self.assertEqual(q.yue_kind(text), kind, text)
        for text, kind in [('今天穿什么', 'wear-today'), ('明天穿什么衣服', 'wear-tomorrow'), ('要不要穿外套', 'wear-today')]:
            self.assertEqual(q.zh_kind(text), kind, text)
        self.assertEqual(q.yue_kind('氣溫係幾多'), 'today')
        self.assertEqual(q.yue_kind('而家幾多度'), 'today')
        self.assertEqual(q.yue_kind('聽日幾多度'), 'tomorrow')
        self.assertEqual(q.zh_kind('现在多少度'), 'today')
        self.assertEqual(q.zh_kind('现在气温多少'), 'today')
        # 樓上 (upstairs) is not 褸 (a coat).
        self.assertIsNone(q.yue_kind('開樓上燈'))

    def test_vietnamese_commands_and_english_are_not_questions(self):
        for text in ['bật đèn bếp', 'tắt đèn phòng khách', 'đi mua đồ', 'what time is it', 'QUAN TRỌNG']:
            self.assertIsNone(q.vi_kind(text), text)

    def test_cantonese(self):
        for text, kind in [('而家幾點？', 'time'), ('几点了', 'time'), ('今日幾號？', 'date'), ('今日星期幾', 'date'),
                           ('今日天氣點呀？', 'today'), ('而家幾度？', 'today'), ('聽日天氣點', 'tomorrow'),
                           ('今日會唔會落雨？', 'rain-today'), ('聽日落唔落雨', 'rain-tomorrow')]:
            self.assertEqual(q.yue_kind(text), kind, text)

    def test_cantonese_commands_are_not_questions(self):
        for text in ['開廚房燈', '熄文房燈', '晚安', '']:
            self.assertIsNone(q.yue_kind(text), text)


    def test_setting_a_thermostat_is_a_command_not_the_weather(self):
        # 溫度 and 度 made these weather questions, and the weather was read out (2026-12-02).
        for text in ['樓上溫度調高兩度', '廚房調到六十九度', '主人房溫度較到七十度', '主人房暖啲', '廚房凍一啲',
                     '調整主人房溫度68度華氏', '主人房溫度六十八度', '教主人房溫度到68度華氏']:
            self.assertIsNone(q.yue_kind(text), text)
        for text in ['把厨房温度调到21度', '主卧冷一点', '温度调低一点', '设定厨房温度21度']:
            self.assertIsNone(q.zh_kind(text), text)
        for text in ['Chỉnh nhiệt độ bếp 69 độ', 'tăng nhiệt độ phòng ngủ', 'đặt nhiệt độ phòng ngủ 70 độ']:
            self.assertIsNone(q.vi_kind(text), text)
        # Still questions: how warm it is, and forecasts that say 升到 or 降到 (review, 2026-12-02).
        for text, kind in [('聽日溫度會降到幾多度', 'tomorrow'), ('聽日氣溫會唔會升到三十度', 'tomorrow')]:
            self.assertEqual(q.yue_kind(text), kind, text)
        for text, kind in [('明天气温降到多少度', 'tomorrow'), ('明天温度会升到多少度', 'tomorrow')]:
            self.assertEqual(q.zh_kind(text), kind, text)
        self.assertEqual(q.vi_kind('để xem thời tiết hôm nay'), 'today')
        self.assertEqual(q.vi_kind('đặt câu hỏi thời tiết ngày mai'), 'tomorrow')
        self.assertEqual(q.yue_kind('而家幾度？'), 'today')
        self.assertEqual(q.yue_kind('今日熱唔熱'), 'today')
        self.assertEqual(q.zh_kind('现在多少度'), 'today')
        self.assertEqual(q.vi_kind('nhiệt độ hôm nay bao nhiêu'), 'today')


class ReplyTest(unittest.TestCase):
    def test_vietnamese_time_and_date(self):
        self.assertEqual(q.vi_reply('time', CLOCK), 'Bây giờ là ba giờ bốn mươi lăm phút chiều.')
        self.assertEqual(q.vi_reply('time', {**CLOCK, 'hour': 9, 'minute': 0}), 'Bây giờ là chín giờ sáng.')
        self.assertEqual(q.vi_reply('date', CLOCK), 'Hôm nay là thứ sáu, ngày mười ba tháng mười một.')
        self.assertEqual(q.vi_reply('date', {**CLOCK, 'day': 5, 'weekday': 0}), 'Hôm nay là Chủ nhật, ngày mùng năm tháng mười một.')

    def test_vietnamese_weather(self):
        self.assertEqual(q.vi_reply('today', WEATHER),
                         'Bây giờ trời sáu mươi hai độ F, có mây rải rác. Hôm nay cao nhất sáu mươi tám, thấp nhất năm mươi mốt độ.')
        self.assertEqual(q.vi_reply('tomorrow', WEATHER),
                         'Ngày mai có mưa, cao nhất năm mươi chín, thấp nhất bốn mươi tám độ F. Khả năng mưa bảy mươi phần trăm.')
        self.assertEqual(q.vi_reply('rain-tomorrow', WEATHER), 'Có, ngày mai nhiều khả năng mưa, bảy mươi phần trăm.')
        self.assertEqual(q.vi_reply('rain-today', WEATHER), 'Hôm nay ít khả năng mưa, mười phần trăm.')
        self.assertIn('Cài đặt', q.vi_reply('today', {'error': 'x', 'code': 'NOT_LOCATED'}))

    def test_cantonese(self):
        self.assertEqual(q.yue_reply('time', CLOCK), '而家係下晝三點四十五分。')
        self.assertEqual(q.yue_reply('time', {**CLOCK, 'hour': 14, 'minute': 5}), '而家係下晝兩點零五分。')
        self.assertEqual(q.yue_reply('time', {**CLOCK, 'hour': 8, 'minute': 30}), '而家係朝早八點半。')
        self.assertEqual(q.yue_reply('date', CLOCK), '今日係十一月十三號，星期五。')
        self.assertEqual(q.yue_reply('today', WEATHER), '而家華氏六十二度，間中有雲。今日最高六十八度，最低五十一度。')
        self.assertEqual(q.yue_reply('tomorrow', WEATHER), '聽日有雨，最高華氏五十九度，最低四十八度。落雨機會百分之七十。')
        self.assertEqual(q.yue_reply('rain-today', {**WEATHER, 'now': {'temperature': 50, 'feelsLike': 48, 'code': 61}}), '係，而家落緊雨。')

    def test_no_number_when_rain_is_not_expected(self):
        dry = {**WEATHER, 'tomorrow': {**WEATHER['tomorrow'], 'rain': 0}}
        self.assertEqual(q.yue_reply('rain-tomorrow', dry), '聽日應該唔會落雨。')
        self.assertEqual(q.zh_reply('rain-tomorrow', dry), '明天应该不会下雨。')
        self.assertEqual(q.vi_reply('rain-tomorrow', dry), 'Ngày mai chắc không mưa.')

    def test_what_to_wear(self):
        self.assertEqual(q.yue_reply('wear-today', {**WEATHER, 'wear': WEAR_TODAY}),
                         '而家體感華氏六十度，今日最高六十八度。著件冷衫或者薄外套就夠。')
        self.assertEqual(q.yue_reply('wear-tomorrow', {**WEATHER, 'wear': WEAR_TOMORROW}),
                         '聽日最低華氏四十八度，最高五十九度。著件外套。記得帶遮，落雨機會百分之七十。')
        self.assertEqual(q.zh_reply('wear-tomorrow', {**WEATHER, 'wear': WEAR_TOMORROW}),
                         '明天最低华氏四十八度，最高五十九度。穿件外套。记得带伞，下雨概率百分之七十。')
        self.assertEqual(q.vi_reply('wear-today', {**WEATHER, 'wear': WEAR_TODAY}),
                         'Bây giờ cảm giác như sáu mươi độ F, hôm nay cao nhất sáu mươi tám độ. Áo len hoặc áo khoác mỏng là đủ.')
        # °C: no unit word, below zero, layers and snow.
        cold = {**WEATHER, 'unit': 'C', 'wear': WEAR_COLD}
        self.assertEqual(q.yue_reply('wear-today', cold),
                         '而家體感零下四度，今日最高九度。著厚羽絨，戴帽、手套同頸巾。之後會升到九度，最好著多幾層，熱就除。會落雪，著靴啦。')
        self.assertEqual(q.zh_reply('wear-today', cold),
                         '现在体感零下四度，今天最高九度。穿厚羽绒服，戴帽子、手套和围巾。之后会升到九度，最好多穿几层，热了可以脱。会下雪，穿靴子吧。')
        self.assertEqual(q.vi_reply('wear-today', cold),
                         'Bây giờ cảm giác như âm bốn độ, hôm nay cao nhất chín độ. Mặc áo khoác dày, đội mũ, đeo găng tay và quàng khăn. '
                         'Sau đó lên tới chín độ, nên mặc nhiều lớp. Có tuyết, nên đi ủng.')
        raining = {**WEATHER, 'wear': {**WEAR_TODAY, 'umbrella': 100, 'raining': True}}
        self.assertTrue(q.yue_reply('wear-today', raining).endswith('記得帶遮，而家落緊雨。'))

    def test_an_older_homehub_says_the_weather_instead(self):
        self.assertEqual(q.yue_reply('wear-tomorrow', WEATHER), q.yue_reply('tomorrow', WEATHER))
        self.assertEqual(q.vi_reply('wear-today', WEATHER), q.vi_reply('today', WEATHER))

    def test_numbers(self):
        self.assertEqual([q.yue_number(n) for n in (0, 2, 10, 12, 45, 100, 105, 112, -3)],
                         ['零', '二', '十', '十二', '四十五', '一百', '一百零五', '一百一十二', '零下三'])

    def test_an_older_homehub_without_numbers(self):
        self.assertEqual(q.vi_reply('time', None), 'Xin lỗi, tôi không hiểu.')


class PipelineTest(unittest.TestCase):
    class Hub:
        names = ['đèn bếp', '廚房燈']

        def __init__(self):
            self.sent = []

        def command(self, text, retry=False):
            self.sent.append(text)
            info = (CLOCK if 'time' in text else {**WEATHER, 'wear': WEAR_TOMORROW} if 'wear' in text
                    else WEATHER if 'weather' in text or 'rain' in text else None)
            return CommandResult(info is not None, 'English reply', [], info)

    class Ears:
        def __init__(self, lang, text):
            self.lang, self.text = lang, text

        def hear(self, audio):
            return self.lang, self.text

        def transcribe(self, audio):
            return self.text

    class NoWhisper:
        def transcribe(self, audio, names):
            raise AssertionError('Whisper not needed')

    def test_vietnamese(self):
        hub = self.Hub()
        a = answer(b'\0' * 32000, True, self.NoWhisper(), hub, self.Ears('yue', '嗯'), vi_ears=self.Ears('', 'Mấy giờ rồi'))
        self.assertEqual((a.lang, a.reply, a.handled, hub.sent), ('vi', 'Bây giờ là ba giờ bốn mươi lăm phút chiều.', True, ['what time is it']))

    def test_cantonese(self):
        hub = self.Hub()
        a = answer(b'\0' * 32000, True, self.NoWhisper(), hub, self.Ears('yue', '聽日天氣點呀？'), vi_ears=self.Ears('', 'TING DẬT'))
        self.assertEqual((a.lang, a.handled, a.passes, hub.sent), ('yue', True, 1, ["what's the weather tomorrow"]))
        self.assertTrue(a.reply.startswith('聽日有雨'))

    class ClaudeHub(Hub):
        """HomeHub with Claude chosen: it reads what was heard and may answer in its own words."""
        can_ask = True

        def __init__(self, say=None):
            super().__init__()
            self.say, self.calls = say, []

        def command(self, text, retry=False, lang=None, ask=False, heard=None):
            self.calls.append((text, lang, heard))
            res = PipelineTest.Hub.command(self, text, retry)
            if self.say:
                return CommandResult(True, self.say, [], res.info, self.say, lang)
            return res

    def test_a_city_is_answered_in_homehubs_words(self):
        hub = self.ClaudeHub('紐約：而家華氏三十度，多雲。')
        a = answer(b'\0' * 32000, True, self.NoWhisper(), hub, self.Ears('yue', '紐約天氣點呀？'), vi_ears=self.Ears('', 'NIU JEK'))
        self.assertEqual(hub.calls, [("what's the weather", 'yue', '紐約天氣點呀？')])
        self.assertEqual((a.lang, a.handled, a.reply), ('yue', True, '紐約：而家華氏三十度，多雲。'))

    def test_without_homehubs_words_the_numbers_are_said_as_before(self):
        hub = self.ClaudeHub()
        a = answer(b'\0' * 32000, True, self.NoWhisper(), hub, self.Ears('yue', '聽日天氣點呀？'), vi_ears=self.Ears('', 'TING DẬT'))
        self.assertEqual(hub.calls, [("what's the weather tomorrow", 'yue', '聽日天氣點呀？')])
        self.assertTrue(a.reply.startswith('聽日有雨'))

    def test_what_to_wear_in_cantonese(self):
        hub = self.Hub()
        a = answer(b'\0' * 32000, True, self.NoWhisper(), hub, self.Ears('yue', '聽日著咩衫好？'), vi_ears=self.Ears('', 'TING DẬT'))
        self.assertEqual((a.lang, a.handled, hub.sent), ('yue', True, ['what should I wear tomorrow']))
        self.assertEqual(a.reply, '聽日最低華氏四十八度，最高五十九度。著件外套。記得帶遮，落雨機會百分之七十。')
