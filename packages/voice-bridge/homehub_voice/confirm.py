"""Answers to HomeHub's "Did you mean…?": "Should I turn on Porch light?" → "yes" / "no".

With Claude chosen in Settings → AI, a command HomeHub's rules don't understand can come back as a
question instead of "Sorry, I didn't understand". The speaker asks it, listens again without the wake
word, and a short yes or no in any language answers it. Nothing is switched until the yes.

Straight after the question, the answer is read loosely ("yes, turn it on", 好呀唔該), since the
speaker only listens for it for a few seconds. Anything else is taken as a new command, and the
question is dropped.
"""
from __future__ import annotations

import re
import time
from dataclasses import dataclass

from . import cantonese as yue
from . import mandarin as zh
from . import vietnamese as vi
from .sos import YUE_PARTICLES, ZH_PARTICLES
from . import messages as msg

YES, NO = 'yes', 'no'
# Answer.asked after HomeHub asks: 'confirm:<id>'.
PREFIX = 'confirm:'

YUE_YES = {('hai',), ('hou',), ('ngaam',), ('dak',), ('mou', 'co'), ('m', 'goi'), ('hou', 'm', 'goi'), ('hai', 'm', 'goi'),
           ('hai', 'hou'), ('hou', 'hai'), ('ngaam', 'ngaam')}
YUE_NO = {('m', 'hai'), ('m', 'sai'), ('m', 'hou'), ('m', 'jiu'), ('m', 'ngaam'), ('co',), ('ceoi', 'siu'),
          ('m', 'sai', 'm', 'goi'), ('m', 'jiu', 'm', 'goi')}
ZH_YES = {('shi',), ('shi', 'de'), ('hao',), ('hao', 'de'), ('dui',), ('dui', 'de'), ('ke', 'yi'), ('n',), ('xing',), ('mei', 'cuo'),
          ('hao', 'xie', 'xie')}
ZH_NO = {('bu',), ('bu', 'shi'), ('bu', 'yao'), ('bu', 'yong'), ('bie',), ('qu', 'xiao'), ('bu', 'dui'), ('suan',)}
# With accents: đúng (yes, right) and đừng (don't) are both "dung" without them.
VI_YES = {'có', 'vâng', 'dạ', 'ừ', 'ừm', 'đúng', 'đúng rồi', 'phải', 'phải rồi', 'được', 'ok', 'oke', 'có ạ', 'vâng ạ', 'dạ vâng',
          'dạ phải', 'đồng ý', 'được rồi', 'có đi', 'ừ đúng rồi'}
VI_NO = {'không', 'không ạ', 'thôi', 'sai', 'hủy', 'không phải', 'đừng', 'sai rồi', 'thôi khỏi', 'khỏi', 'dạ không', 'không cần'}
# Without accents, when the recogniser dropped them; only the words that stay clear.
VI_PLAIN_YES = {'co', 'vang', 'co a', 'vang a', 'dong y', 'duoc', 'phai', 'phai roi', 'dung roi'}
VI_PLAIN_NO = {'khong', 'khong a', 'thoi', 'khong phai', 'huy'}
EN_YES = re.compile(r"^(?:yes|yeah|yep|yup|ya|sure|ok|okay|please|correct|right|that'?s\s+right|do\s+it|go\s+ahead|yes\s+please)"
                    r"(?:\s+(?:please|thanks?|thank\s+you))?$")
EN_NO = re.compile(r"^(?:no|nope|nah|cancel|don'?t|stop|wrong|never\s*mind|no\s+thanks?|no\s+thank\s+you|not\s+that)$")


def _en(text: str) -> str:
    """Lower case, letters only, a word said twice in a row once: "Yes, yes." is "yes"."""
    plain = re.sub(r'\s+', ' ', re.sub(r"[^a-z' ]+", ' ', text.lower().replace('’', "'"))).strip()
    return ' '.join(_once(plain.split()))


def _once(words: list[str]) -> list[str]:
    """An answer said twice or more, once: "phải phải", "có có", 唔係唔係 (2026-12-06: "phải phải" wasn't taken as yes)."""
    w = [x for i, x in enumerate(words) if i == 0 or x != words[i - 1]]
    for size in range(1, len(w) // 2 + 1):
        if len(w) % size == 0 and w == w[:size] * (len(w) // size):
            return w[:size]
    return w


def _words(s: tuple[str, ...], particles: set[str]) -> tuple[str, ...]:
    """Without particles anywhere (好呀，唔該 → 好 唔該), since none of the answers needs one, and said once:
    係係 and 好好 are 係 and 好 (啱啱 stays: it's an answer of its own)."""
    words = tuple(x for x in s if x not in particles)
    once = tuple(_once(list(words)))
    return words if words in YUE_YES else once


def kind(text: str, lang: str) -> str | None:
    """YES, NO or None for an answer heard in `lang`. Chinese characters are read as Cantonese or
    Mandarin whichever language was asked, since SenseVoice can label a short 係 either way."""
    if not text or not text.strip(' 。，.,!?！？'):
        return None
    if yue.has_chinese(text):
        if lang == 'zh':
            s = _words(zh.syllables(text), ZH_PARTICLES)
            return YES if s in ZH_YES else NO if s in ZH_NO else None
        s = _words(yue.syllables(text), YUE_PARTICLES)
        if s in YUE_YES:
            return YES
        if s in YUE_NO:
            return NO
        # Mandarin words said to a Cantonese question: 是 / 不是.
        s = _words(zh.syllables(text), ZH_PARTICLES)
        return YES if s in ZH_YES else NO if s in ZH_NO else None
    if vi.has_vietnamese(text) or lang == 'vi':
        words = ' '.join(_once(vi.words(text)))
        if words in VI_YES:
            return YES
        if words in VI_NO:
            return NO
        plain = ' '.join(_once(vi.plain(text).split()))
        if plain in VI_PLAIN_YES:
            return YES
        if plain in VI_PLAIN_NO:
            return NO
    plain = _en(text)
    return YES if EN_YES.match(plain) else NO if EN_NO.match(plain) else None


# A length of time after the answer ("yes, for two hours", 係啦五十分鐘, "có, ba mươi phút"): HomeHub
# reads it (it's often what the speaker misheard in the command), so it doesn't make the answer long.
ZH_HOW_LONG = re.compile(r'[0-9一二兩两三四五六七八九十半個个]+(?:分鐘|分钟|鐘頭?|钟头?|小時|小时)半?$')
EN_HOW_LONG = re.compile(r"(?:\s+for)?\s+(?:(?:\d+|an?|one|two|three|four|five|six|ten|fifteen|twenty|thirty|forty|forty five|fifty|sixty|ninety)"
                         r"(?:\s+and\s+a\s+half)?\s+(?:minutes?|mins?|hours?|hrs?)(?:\s+and\s+a\s+half)?|half\s+an?\s+hour)$")
VI_HOW_LONG = re.compile(r'(?:\s+trong)?(?:\s+(?:\d+|một|hai|ba|bốn|năm|lăm|sáu|bảy|tám|chín|mười|mươi|mốt|nửa)){1,3}\s+(?:phút|tiếng)$')


# A sound before the answer: "à phải", "ờ có", 嗯係, "uh, yes" (2026-12-06).
FILLERS = {'à', 'ờ', 'ừm', 'ơ', 'ồ', 'ô', 'uh', 'um', 'umm', 'oh', 'er', 'erm', 'hmm', 'ah', 'well'}
ZH_FILLERS = '嗯呃哦噢誒欸啊'
# The question's own word as the answer: "tắt đi", 熄啦, "turn it off" to "… turn off …?". Only with small words
# around it: "tắt đèn phòng khách" names something else, and is a command of its own.
VERB_WORDS = {
    'on': {'vi': {'bật', 'mở'}, 'en': {'on'}, 'chars': '開开着著'},
    'off': {'vi': {'tắt'}, 'en': {'off'}, 'chars': '熄閂关關'},
}
VI_SMALL = {'đi', 'nhé', 'nha', 'ạ', 'luôn', 'giùm', 'giúp', 'cho', 'tôi', 'mình', 'em', 'anh', 'chị', 'nó'} | {
    'có', 'vâng', 'dạ', 'ừ', 'đúng', 'được', 'phải', 'ok', 'oke'}
EN_SMALL = {'it', 'them', 'that', 'please', 'yes', 'yeah', 'yep', 'ok', 'okay', 'sure', 'turn', 'switch', 'go', 'ahead', 'now', 'just'}
NEGATIONS = {'không', 'đừng', 'thôi', 'chưa', 'no', 'not', "don't", 'dont', 'never'}
ZH_SMALL = set('啦喇呀吖吧了咗佢嘅啊囉嗎吗一下請请幫帮我唔該该麻煩烦你係系好是對对啱得的')


def _without_fillers(text: str) -> str:
    if yue.has_chinese(text):
        return re.sub(rf'^[{ZH_FILLERS}\s，,。.]+', '', text.strip())
    words = re.split(r'[\s,.!?]+', text.strip())
    while words and words[0].lower().strip(" '") in FILLERS:
        words = words[1:]
    return ' '.join(words)


def verb_answer(text: str, verb: str | None) -> bool:
    """The question's own verb with only small words: "tắt đi", 熄啦, "turn it off"."""
    if verb not in VERB_WORDS:
        return False
    v = VERB_WORDS[verb]
    if yue.has_chinese(text):
        bare = re.sub(r'[\s。，、.,!?！？]+', '', text)
        if not any(c in bare for c in v['chars']) or any(c in bare for c in '唔不別别冇沒没'):
            return False
        return all(c in v['chars'] or c in ZH_SMALL for c in bare) and len(bare) <= 6
    if vi.has_vietnamese(text):
        ws = vi.words(text)
        return (any(w in v['vi'] for w in ws) and not any(w in NEGATIONS for w in ws)
                and all(w in v['vi'] or w in VI_SMALL for w in ws) and len(ws) <= 5)
    ws = _en(text).split()
    return (any(w in v['en'] for w in ws) and not any(w in NEGATIONS for w in ws)
            and all(w in v['en'] or w in EN_SMALL for w in ws) and len(ws) <= 5)


def loose_kind(text: str, lang: str, verb: str | None = None) -> str | None:
    """Straight after the question: a short answer that starts with yes or no ("yes, turn it on",
    "không, cảm ơn", 好呀唔該), perhaps with how long after it, maybe after a sound ("à phải", 嗯係), or the
    question's own verb (`verb`: 'on' or 'off', "tắt đi" to "… tắt …?"). A longer sentence is a new command."""
    if not text:
        return None
    exact = kind(text, lang)
    if exact:
        return exact
    bare = _without_fillers(text)
    if bare and bare != text.strip():
        if (k := loose_kind(bare, lang, verb)):
            return k
    if verb_answer(text, verb):
        return YES
    if yue.has_chinese(text):
        bare = ZH_HOW_LONG.sub('', re.sub(r'[\s。，、.,!?！？]+', '', text))
        if len(bare) > 6:
            return None
        # 唔 / 不 first: 唔係 and 不是 start with what 係 and 是 would.
        if bare.startswith(('唔', '不', '別', '别')):
            return NO
        return YES if bare.startswith(('係', '系', '好', '啱', '是', '对', '對')) else None
    if vi.has_vietnamese(text) or lang == 'vi':
        ws = vi.words(VI_HOW_LONG.sub('', ' '.join(vi.words(text))))
        if not ws or len(ws) > 4:
            return None
        if ws[0] in ('không', 'đừng', 'thôi') or vi.plain(ws[0]) == 'khong':
            return NO
        # "Phải, tắt đi" is yes; "phải không?" (isn't it?) asks back.
        if ws[0] == 'phải' and 'không' in ws:
            return None
        return YES if ws[0] in ('có', 'vâng', 'dạ', 'ừ', 'đúng', 'được', 'phải', 'ok', 'oke') else None
    ws = EN_HOW_LONG.sub('', _en(text)).split()
    if not ws or len(ws) > 5:
        return None
    if ws[0] in ('no', 'nope', 'nah', "don't", 'dont', 'cancel'):
        return NO
    return YES if ws[0] in ('yes', 'yeah', 'yep', 'yup', 'sure', 'ok', 'okay') else None


def asking(confirm_id: str, question: str) -> str:
    """Answer.asked for a question: its id, and 'on' or 'off' when it says "turn on" or "turn off"."""
    m = re.search(r'\bturn\s+(on|off)\b', question, re.I)
    found = m.group(1).lower() if m else None
    # The same in HomeHub's other languages ("Có phải bạn muốn tắt …", 係咪要熄…, 要关掉…), for an answer that's
    # the question's own verb.
    if not found:
        if re.search(r'muốn bật|係咪要開|要打开', question):
            found = 'on'
        elif re.search(r'muốn tắt|係咪要熄|要关掉', question):
            found = 'off'
    return f'{PREFIX}{confirm_id}' + (f'|{found}' if found else '')


def parse(asked: str) -> tuple[str, str | None]:
    """The question's id, and its verb if it has one, from asking()."""
    rest = asked[len(PREFIX):]
    confirm_id, _, verb = rest.rpartition('|')
    return (confirm_id, verb) if confirm_id and verb in ('on', 'off') else (rest, None)


@dataclass
class ConfirmResult:
    reply: str
    handled: bool
    lang: str
    homehub_s: float


def run(k: str, confirm_id: str, lang: str, homehub, heard: str = '') -> ConfirmResult | None:
    """Sends the answer, and the words it was heard as: a length of time in them ("係啦，五十分鐘") is
    how long HomeHub leaves the light on. HomeHub says what to say, in the question's language.
    None if HomeHub can't be reached."""
    from .homehub import HomeHubError
    t = time.monotonic()
    try:
        res = homehub.answer_confirm(confirm_id, k, heard)
    except HomeHubError:
        return None
    if res is None:
        # No longer waiting (over two minutes, or answered on another speaker).
        return ConfirmResult(msg.say('voice.question_gone', lang), False, lang, time.monotonic() - t)
    said_lang = str(res.get('lang') or lang)
    return ConfirmResult(str(res.get('response') or ''), bool(res.get('handled')), said_lang, time.monotonic() - t)
