"""The time, the date, the weather and what to wear, asked in Vietnamese, Cantonese or Mandarin.

HomeHub answers these in English ("what time is it", "what's the weather"), with
the numbers alongside; the reply is said here in the language that was spoken:
"Bây giờ là ba giờ bốn mươi lăm phút chiều", "而家係下晝三點四十五分".
English questions need nothing from here: HomeHub's English reply is read out.
"""
from __future__ import annotations

import re

from . import cantonese as yue
from . import mandarin as zh
from . import vietnamese as vi
from . import messages as msg

# What HomeHub is asked for each question.
ENGLISH = {
    'time': 'what time is it',
    'date': "what's the date",
    'today': "what's the weather",
    'tomorrow': "what's the weather tomorrow",
    'rain-today': 'will it rain today',
    'rain-tomorrow': 'will it rain tomorrow',
    'wear-today': 'what should I wear today',
    'wear-tomorrow': 'what should I wear tomorrow',
}


def _wear_kind(tomorrow: bool) -> str:
    return 'wear-tomorrow' if tomorrow else 'wear-today'


def _weather_kind(rain: bool, weather: bool, tomorrow: bool) -> str | None:
    if rain and not weather:
        return 'rain-tomorrow' if tomorrow else 'rain-today'
    if weather or rain:
        return 'tomorrow' if tomorrow else 'today'
    return None


# ── Vietnamese ──────────────────────────────────────────────────

VI_TIME = ('may gio',)                                           # mấy giờ (rồi)
VI_DATE = ('thu may', 'ngay may', 'ngay bao nhieu', 'mung may')  # thứ mấy, ngày mấy, ngày bao nhiêu
VI_WEAR = ('mac gi', 'mac ao', 'nen mac', 'mac the nao', 'mac sao', 'ao khoac', 'ao am')  # mặc gì, áo khoác, áo ấm
VI_WEATHER = ('thoi tiet', 'nhiet do', 'bao nhieu do', 'may do', 'nong khong', 'lanh khong', 'troi nong', 'troi lanh')


def vi_kind(text: str) -> str | None:
    """Which question a Vietnamese sentence asks, or None. A command ("bật đèn") is never one."""
    if not vi.has_vietnamese(text):
        return None
    ws = vi.words(text)
    if vi.read_verb(ws)[0] in ('on', 'off') or SETTING_VI.match(vi.plain(text)):
        return None
    p = f' {vi.plain(text)} '
    has = lambda phrases: any(f' {x} ' in p for x in phrases)  # noqa: E731
    if has(VI_TIME):
        return 'time'
    if has(VI_DATE):
        return 'date'
    if has(VI_WEAR):
        return _wear_kind(' ngay mai ' in p)
    # "mưa" (rain) only with its accent: "mua" is "buy".
    return _weather_kind('mưa' in ws, has(VI_WEATHER), ' ngay mai ' in p)


VI_WEEKDAYS = ['Chủ nhật', 'thứ hai', 'thứ ba', 'thứ tư', 'thứ năm', 'thứ sáu', 'thứ bảy']
VI_WEATHER_WORDS = {
    'clear': 'trời quang', 'mostly clear': 'trời khá quang', 'partly cloudy': 'có mây rải rác', 'cloudy': 'nhiều mây',
    'foggy': 'có sương mù', 'drizzly': 'có mưa phùn', 'light rain': 'có mưa nhẹ', 'rain': 'có mưa', 'heavy rain': 'mưa to',
    'freezing rain': 'mưa băng', 'light snow': 'có tuyết nhẹ', 'snow': 'có tuyết', 'thunderstorms': 'có giông',
}


def _vi_num(n: int) -> str:
    return f'âm {vi.say_number(-n)}' if n < 0 else vi.say_number(n)


def _vi_hour(hour: int, minute: int) -> str:
    period = 'sáng' if hour < 11 else 'trưa' if hour < 13 else 'chiều' if hour < 18 else 'tối' if hour < 22 else 'đêm'
    if hour == 0:
        period = 'đêm'
    h = hour % 12 or 12
    return f'{vi.say_number(h)} giờ' + (f' {vi.say_number(minute)} phút' if minute else '') + f' {period}'


def _vi_rain(day: dict, when: str) -> str:
    n = _vi_num(day['rain'])
    if day['rain'] >= 60:
        return f'Có, {when} nhiều khả năng mưa, {n} phần trăm.'
    if day['rain'] >= 30:
        return f'Có thể, {when} khả năng mưa {n} phần trăm.'
    if day['rain'] < 10:   # no number: "not likely, 0%" is clumsy to hear
        return f'{when.capitalize()} chắc không mưa.'
    return f'{when.capitalize()} ít khả năng mưa, {n} phần trăm.'


VI_WEAR_WORDS = {
    'heavy': 'Mặc áo khoác dày, đội mũ, đeo găng tay và quàng khăn.', 'warm': 'Mặc áo khoác ấm, đội mũ và đeo găng tay.',
    'jacket': 'Mặc áo khoác.', 'light': 'Áo len hoặc áo khoác mỏng là đủ.', 'tshirt': 'Mặc áo thun là được.',
    'hot': 'Mặc đồ nhẹ, thoáng và nhớ uống nhiều nước.',
}


def _vi_wear(w: dict, unit: str) -> str:
    today = w['when'] == 'today'
    head = (f'Bây giờ cảm giác như {_vi_num(w["feels"])} độ{unit}, hôm nay cao nhất {_vi_num(w["high"])} độ.' if today
            else f'Ngày mai thấp nhất {_vi_num(w["low"])}, cao nhất {_vi_num(w["high"])} độ{unit}.')
    out = f'{head} {VI_WEAR_WORDS.get(w["warmth"], "")}'
    if w.get('warmsTo') is not None:
        out += f' {"Sau đó" if today else "Buổi chiều"} lên tới {_vi_num(w["warmsTo"])} độ, nên mặc nhiều lớp.'
    if w.get('umbrella') is not None:
        out += ' Nhớ mang ô, trời đang mưa.' if w.get('raining') else f' Nhớ mang ô, khả năng mưa {_vi_num(w["umbrella"])} phần trăm.'
    if w.get('snow'):
        out += ' Có tuyết, nên đi ủng.'
    return out


def _wear_or_weather(kind: str, info: dict) -> tuple[str, dict | None]:
    """A clothes question, and what to wear; an older HomeHub sends no advice, so the weather is said instead."""
    if kind.startswith('wear-'):
        return ('tomorrow' if kind == 'wear-tomorrow' else 'today'), info.get('wear')
    return kind, None


def vi_reply(kind: str, info: dict | None) -> str:
    if not info:
        return msg.say('voice.not_understood', 'vi')
    if kind == 'time':
        return f'Bây giờ là {_vi_hour(info["hour"], info["minute"])}.'
    if kind == 'date':
        day = info['day']
        return f'Hôm nay là {VI_WEEKDAYS[info["weekday"]]}, ngày {"mùng " if day <= 10 else ""}{vi.say_number(day)} tháng {vi.say_number(info["month"])}.'
    if info.get('error'):
        return ('HomeHub chưa biết nhà bạn ở đâu. Hãy đặt vị trí trong phần Cài đặt.' if info.get('code') == 'NOT_LOCATED'
                else 'Hiện không lấy được thông tin thời tiết.')
    unit = ' F' if info.get('unit') == 'F' else ''
    kind, wear = _wear_or_weather(kind, info)
    if wear:
        return _vi_wear(wear, unit)
    cond = lambda code: VI_WEATHER_WORDS.get(describe(code), 'thời tiết thay đổi')  # noqa: E731
    if kind == 'rain-today':
        return 'Có, trời đang mưa.' if raining(info['now']['code']) else _vi_rain(info['today'], 'hôm nay')
    if kind == 'rain-tomorrow':
        return _vi_rain(info['tomorrow'], 'ngày mai')
    rain = lambda d: f' Khả năng mưa {_vi_num(d["rain"])} phần trăm.' if d['rain'] >= 30 else ''  # noqa: E731
    if kind == 'tomorrow':
        t = info['tomorrow']
        return f'Ngày mai {cond(t["code"])}, cao nhất {_vi_num(t["high"])}, thấp nhất {_vi_num(t["low"])} độ{unit}.{rain(t)}'
    t, now = info['today'], info['now']
    return (f'Bây giờ trời {_vi_num(now["temperature"])} độ{unit}, {cond(now["code"])}. '
            f'Hôm nay cao nhất {_vi_num(t["high"])}, thấp nhất {_vi_num(t["low"])} độ.{rain(t)}')


# ── Cantonese ───────────────────────────────────────────────────

YUE_TIME = [('gei', 'dim')]                                                    # 幾點
YUE_DATE = [('gei', 'hou'), ('sing', 'kei', 'gei'), ('lai', 'baai', 'gei')]     # 幾號, 星期幾, 禮拜幾
YUE_WEATHER = [('tin', 'hei'), ('gei', 'dou'), ('gei', 'do', 'dou'), ('wan', 'dou'), ('hei', 'wan'), ('jit', 'm', 'jit'), ('dung', 'm', 'dung')]  # 天氣 幾度 幾多度 溫度 氣溫 熱唔熱 凍唔凍
YUE_RAIN = [('lok', 'jyu')]                                                    # 落雨
# 著咩衫, 著乜嘢, 着啲咩, 著幾多衫, 著多啲, 外套, 著褸, 帶褸, 穿咩. 褸 (coat) alone sounds like 樓 (floor).
YUE_WEAR = [('zoek', 'me'), ('zoek', 'mat'), ('zoek', 'di', 'me'), ('zoek', 'di', 'mat'), ('zoek', 'gei', 'do'), ('zoek', 'do', 'di'), ('ngoi', 'tou'), ('zoek', 'lau'),
            ('daai', 'lau'), ('cyun', 'me'), ('me', 'saam'), ('mat', 'je', 'saam')]
YUE_TOMORROW = [('ting', 'jat'), ('ming', 'tin'), ('ting', 'ji'), ('ting', 'dit')]   # 聽日, 明天


# Setting a thermostat, which HomeHub does (thermostat-command.ts): 廚房調到69度, 樓上溫度調高兩度, 主人房暖啲,
# 把厨房温度调到21度. Its 溫度 or 度 made it a weather question, and the weather was read out (2026-12-02).
# Only the words that set something: not 升到 or 降到, which a forecast question has (聽日溫度會降到幾多度), and
# in Vietnamese only with nhiệt độ, a heater or the AC (not "để xem thời tiết", "đặt câu hỏi thời tiết").
SETTING_ZH = re.compile(r'(?:調|调|較|校|教|攪|搅|設|设|轉|转|改|set)\s*(?:高|低|到|去|做|成|為|为|返|番|至)'
                        r'|(?:暖|熱|热|凍|冻|冷|涼|凉|高|低)一?(?:啲|點|点|少少|些)'
                        # 調整主人房溫度68度, 主人房溫度68度: a setting, not the weather (2026-12-02).
                        r'|^(?:調整|调整|調較|调校|調校|設定|设定|教|攪|搅)'
                        r'|(?:溫度|温度)\s*(?:\d+|[一二兩两三四五六七八九十]+)\s*度', re.I)
SETTING_VI = re.compile(r'^(?:chinh|dat|cai|dieu chinh|tang|giam)\b(?=.*\b(?:nhiet do|may suoi|may lanh|dieu hoa|\d+ do)\b)'
                        r'|^(?:lam am|lam mat|lam lanh)\b')


def _has(s: tuple[str, ...], options: list[tuple[str, ...]]) -> bool:
    return any(s[i:i + len(o)] == o for o in options for i in range(len(s) - len(o) + 1))


def yue_kind(text: str) -> str | None:
    """Which question a Cantonese sentence asks, by its sound, or None. A command is never one."""
    if not text or not yue.has_chinese(text):
        return None
    s = yue.syllables(text)
    # Before commands: 着 in "着乜嘢衫" also switches things on.
    if _has(s, YUE_WEAR):
        return _wear_kind(_has(s, YUE_TOMORROW))
    if yue.read_verb(s)[0] is not None or SETTING_ZH.search(text):
        return None
    if _has(s, YUE_TIME):
        return 'time'
    if _has(s, YUE_DATE):
        return 'date'
    return _weather_kind(_has(s, YUE_RAIN), _has(s, YUE_WEATHER), _has(s, YUE_TOMORROW))


YUE_DIGITS = '零一二三四五六七八九'
YUE_WEEKDAYS = '日一二三四五六'
YUE_WEATHER_WORDS = {
    'clear': '天晴', 'mostly clear': '大致天晴', 'partly cloudy': '間中有雲', 'cloudy': '多雲', 'foggy': '有霧',
    'drizzly': '有毛毛雨', 'light rain': '有微雨', 'rain': '有雨', 'heavy rain': '有大雨', 'freezing rain': '有凍雨',
    'light snow': '有小雪', 'snow': '落雪', 'thunderstorms': '有雷暴',
}


def yue_number(n: int) -> str:
    """A number as written to be read in Cantonese: 二, 十二, 四十五, 一百零五, 零下三."""
    if n < 0:
        return '零下' + yue_number(-n)
    if n < 10:
        return YUE_DIGITS[n]
    if n < 100:
        tens, units = divmod(n, 10)
        return ('' if tens == 1 else YUE_DIGITS[tens]) + '十' + (YUE_DIGITS[units] if units else '')
    if n < 1000:
        hundreds, rest = divmod(n, 100)
        tail = '' if not rest else ('零' + YUE_DIGITS[rest] if rest < 10 else ('一' if rest < 20 else '') + yue_number(rest))
        return YUE_DIGITS[hundreds] + '百' + tail
    return str(n)


def _yue_hour(hour: int, minute: int) -> str:
    period = '凌晨' if hour < 6 else '朝早' if hour < 12 else '中午' if hour < 13 else '下晝' if hour < 18 else '夜晚'
    h = hour % 12 or 12
    hs = '兩' if h == 2 else yue_number(h)
    if not minute:
        return f'{period}{hs}點正'
    if minute == 30:
        return f'{period}{hs}點半'
    return f'{period}{hs}點{"零" if minute < 10 else ""}{yue_number(minute)}分'


def _yue_rain(day: dict, when: str) -> str:
    n = yue_number(day['rain'])
    if day['rain'] >= 60:
        return f'會，{when}好大機會落雨，機會百分之{n}。'
    if day['rain'] >= 30:
        return f'可能會，{when}落雨機會百分之{n}。'
    if day['rain'] < 10:
        return f'{when}應該唔會落雨。'
    return f'{when}唔多會落雨，機會百分之{n}。'


YUE_WEAR_WORDS = {
    'heavy': '著厚羽絨，戴帽、手套同頸巾。', 'warm': '著厚褸，戴帽同手套。', 'jacket': '著件外套。',
    'light': '著件冷衫或者薄外套就夠。', 'tshirt': '著短袖衫就得。', 'hot': '著輕便啲，記得飲多啲水。',
}


def _yue_wear(w: dict, unit: str) -> str:
    today = w['when'] == 'today'
    out = (f'而家體感{unit}{yue_number(w["feels"])}度，今日最高{yue_number(w["high"])}度。' if today
           else f'聽日最低{unit}{yue_number(w["low"])}度，最高{yue_number(w["high"])}度。')
    out += YUE_WEAR_WORDS.get(w['warmth'], '')
    if w.get('warmsTo') is not None:
        out += f'{"之後" if today else "下晝"}會升到{yue_number(w["warmsTo"])}度，最好著多幾層，熱就除。'
    if w.get('umbrella') is not None:
        out += '記得帶遮，而家落緊雨。' if w.get('raining') else f'記得帶遮，落雨機會百分之{yue_number(w["umbrella"])}。'
    if w.get('snow'):
        out += '會落雪，著靴啦。'
    return out


def yue_reply(kind: str, info: dict | None) -> str:
    if not info:
        return msg.say('voice.not_understood', 'yue')
    if kind == 'time':
        return f'而家係{_yue_hour(info["hour"], info["minute"])}。'
    if kind == 'date':
        return f'今日係{yue_number(info["month"])}月{yue_number(info["day"])}號，星期{YUE_WEEKDAYS[info["weekday"]]}。'
    if info.get('error'):
        return ('HomeHub未知你屋企喺邊，請喺設定度揀位置。' if info.get('code') == 'NOT_LOCATED'
                else '而家攞唔到天氣資料。')
    unit = '華氏' if info.get('unit') == 'F' else ''
    kind, wear = _wear_or_weather(kind, info)
    if wear:
        return _yue_wear(wear, unit)
    cond = lambda code: YUE_WEATHER_WORDS.get(describe(code), '天氣多變')  # noqa: E731
    if kind == 'rain-today':
        return '係，而家落緊雨。' if raining(info['now']['code']) else _yue_rain(info['today'], '今日')
    if kind == 'rain-tomorrow':
        return _yue_rain(info['tomorrow'], '聽日')
    rain = lambda d: f'落雨機會百分之{yue_number(d["rain"])}。' if d['rain'] >= 30 else ''  # noqa: E731
    if kind == 'tomorrow':
        t = info['tomorrow']
        return f'聽日{cond(t["code"])}，最高{unit}{yue_number(t["high"])}度，最低{yue_number(t["low"])}度。{rain(t)}'
    t, now = info['today'], info['now']
    return (f'而家{unit}{yue_number(now["temperature"])}度，{cond(now["code"])}。'
            f'今日最高{yue_number(t["high"])}度，最低{yue_number(t["low"])}度。{rain(t)}')


# ── Mandarin ────────────────────────────────────────────────────

ZH_TIME = [('ji', 'dian')]                                                     # 几点
ZH_DATE = [('ji', 'hao'), ('xing', 'qi', 'ji'), ('li', 'bai', 'ji')]            # 几号, 星期几, 礼拜几
ZH_WEATHER = [('tian', 'qi'), ('ji', 'du'), ('duo', 'shao', 'du'), ('wen', 'du'), ('qi', 'wen'), ('re', 'bu', 're'), ('leng', 'bu', 'leng')]  # 天气 几度 多少度 温度 气温 热不热 冷不冷
ZH_RAIN = [('xia', 'yu')]                                                      # 下雨
# 穿什么, 穿啥, 穿多少, 穿几件, 外套, 衣服
ZH_WEAR = [('chuan', 'shen', 'me'), ('chuan', 'sha'), ('chuan', 'duo', 'shao'), ('chuan', 'ji', 'jian'), ('wai', 'tao'), ('yi', 'fu')]
ZH_TOMORROW = [('ming', 'tian')]                                               # 明天


def zh_kind(text: str) -> str | None:
    """Which question a Mandarin sentence asks, by its sound, or None. A command is never one."""
    if not text or not yue.has_chinese(text):
        return None
    s = zh.syllables(text)
    if _has(s, ZH_WEAR):
        return _wear_kind(_has(s, ZH_TOMORROW))
    if zh.read_verb(s)[0] is not None or SETTING_ZH.search(text):
        return None
    if _has(s, ZH_TIME):
        return 'time'
    if _has(s, ZH_DATE):
        return 'date'
    return _weather_kind(_has(s, ZH_RAIN), _has(s, ZH_WEATHER), _has(s, ZH_TOMORROW))


ZH_WEATHER_WORDS = {
    'clear': '晴天', 'mostly clear': '大致晴朗', 'partly cloudy': '局部多云', 'cloudy': '多云', 'foggy': '有雾',
    'drizzly': '有毛毛雨', 'light rain': '有小雨', 'rain': '有雨', 'heavy rain': '有大雨', 'freezing rain': '有冻雨',
    'light snow': '有小雪', 'snow': '下雪', 'thunderstorms': '有雷暴',
}


def _zh_hour(hour: int, minute: int) -> str:
    period = '凌晨' if hour < 6 else '早上' if hour < 12 else '中午' if hour < 13 else '下午' if hour < 18 else '晚上'
    h = hour % 12 or 12
    hs = '两' if h == 2 else zh.number(h)
    if not minute:
        return f'{period}{hs}点整'
    if minute == 30:
        return f'{period}{hs}点半'
    return f'{period}{hs}点{"零" if minute < 10 else ""}{zh.number(minute)}分'


def _zh_rain(day: dict, when: str) -> str:
    n = zh.number(day['rain'])
    if day['rain'] >= 60:
        return f'会，{when}很可能下雨，概率百分之{n}。'
    if day['rain'] >= 30:
        return f'可能会，{when}下雨的概率是百分之{n}。'
    if day['rain'] < 10:
        return f'{when}应该不会下雨。'
    return f'{when}不太会下雨，概率百分之{n}。'


ZH_WEAR_WORDS = {
    'heavy': '穿厚羽绒服，戴帽子、手套和围巾。', 'warm': '穿厚外套，戴帽子和手套。', 'jacket': '穿件外套。',
    'light': '穿件毛衣或薄外套就够了。', 'tshirt': '穿短袖就可以。', 'hot': '穿轻薄宽松的衣服，记得多喝水。',
}


def _zh_wear(w: dict, unit: str) -> str:
    today = w['when'] == 'today'
    out = (f'现在体感{unit}{zh.number(w["feels"])}度，今天最高{zh.number(w["high"])}度。' if today
           else f'明天最低{unit}{zh.number(w["low"])}度，最高{zh.number(w["high"])}度。')
    out += ZH_WEAR_WORDS.get(w['warmth'], '')
    if w.get('warmsTo') is not None:
        out += f'{"之后" if today else "下午"}会升到{zh.number(w["warmsTo"])}度，最好多穿几层，热了可以脱。'
    if w.get('umbrella') is not None:
        out += '记得带伞，现在正在下雨。' if w.get('raining') else f'记得带伞，下雨概率百分之{zh.number(w["umbrella"])}。'
    if w.get('snow'):
        out += '会下雪，穿靴子吧。'
    return out


def zh_reply(kind: str, info: dict | None) -> str:
    if not info:
        return msg.say('voice.not_understood', 'zh')
    if kind == 'time':
        return f'现在是{_zh_hour(info["hour"], info["minute"])}。'
    if kind == 'date':
        return f'今天是{zh.number(info["month"])}月{zh.number(info["day"])}号，星期{YUE_WEEKDAYS[info["weekday"]]}。'
    if info.get('error'):
        return ('HomeHub还不知道你家在哪里，请在设置里选择位置。' if info.get('code') == 'NOT_LOCATED'
                else '现在获取不到天气信息。')
    unit = '华氏' if info.get('unit') == 'F' else ''
    kind, wear = _wear_or_weather(kind, info)
    if wear:
        return _zh_wear(wear, unit)
    cond = lambda code: ZH_WEATHER_WORDS.get(describe(code), '天气多变')  # noqa: E731
    if kind == 'rain-today':
        return '是的，现在正在下雨。' if raining(info['now']['code']) else _zh_rain(info['today'], '今天')
    if kind == 'rain-tomorrow':
        return _zh_rain(info['tomorrow'], '明天')
    rain = lambda d: f'下雨概率百分之{zh.number(d["rain"])}。' if d['rain'] >= 30 else ''  # noqa: E731
    if kind == 'tomorrow':
        t = info['tomorrow']
        return f'明天{cond(t["code"])}，最高{unit}{zh.number(t["high"])}度，最低{zh.number(t["low"])}度。{rain(t)}'
    t, now = info['today'], info['now']
    return (f'现在{unit}{zh.number(now["temperature"])}度，{cond(now["code"])}。'
            f'今天最高{zh.number(t["high"])}度，最低{zh.number(t["low"])}度。{rain(t)}')


# ── Weather codes (WMO), as HomeHub's home/weather.ts reads them ────

def describe(code: int) -> str:
    if code == 0:
        return 'clear'
    if code == 1:
        return 'mostly clear'
    if code == 2:
        return 'partly cloudy'
    if code == 3:
        return 'cloudy'
    if code in (45, 48):
        return 'foggy'
    if 51 <= code <= 57:
        return 'drizzly'
    if code in (61, 80):
        return 'light rain'
    if code in (63, 81):
        return 'rain'
    if code in (65, 82):
        return 'heavy rain'
    if code in (66, 67):
        return 'freezing rain'
    if code in (71, 85):
        return 'light snow'
    if code in (73, 75, 77, 86):
        return 'snow'
    if code >= 95:
        return 'thunderstorms'
    return 'mixed'


def raining(code: int) -> bool:
    return 51 <= code <= 67 or 80 <= code <= 82 or code >= 95
