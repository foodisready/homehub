"""Answers to a reminder that asks back: "食藥喇。食咗藥未呀？" → 食咗 / 未, to a daily
check-in that asks at home before telling the family: "亞娘，你冇事吖嘛？" → 冇事 / 唔舒服, and to a tai
chi time's invitation: "要唔要開始八式太極拳？" → 好 / 唔要 (a yes starts the routine on that speaker).

HomeHub lists the questions waiting for an answer (`asking` in its config, each with its `kind`).
While one is, a short yes or no in any language answers it: straight after the question, on
speakers that listen without the wake word then, or later with the wake word. Like a call for
help, only a short sentence that is the answer counts.

A check-in's yes is "I'm OK" and its no is "I'm not OK". 冇 is "no" to a reminder (冇食) but
冇事 is "I'm fine", so each kind has its own words.
"""
from __future__ import annotations

import re
import time
from dataclasses import dataclass

from . import cantonese as yue
from . import mandarin as zh
from . import vietnamese as vi
from .sos import YUE_PARTICLES, ZH_PARTICLES, _bare
from . import messages as msg

YES, NO = 'yes', 'no'
# Answer.asked straight after a reminder that asks: 'ask:<id>'.
PREFIX = 'ask:'

YUE_YES = {('sik', 'zo'), ('ji', 'ging', 'sik', 'zo'), ('sik', 'zo', 'joek'), ('sik', 'gwo'), ('jam', 'zo'), ('zou', 'zo'),
           ('gaau', 'dim'), ('jau',), ('hai',), ('hou',), ('ngo', 'sik', 'zo'), ('sik', 'zo', 'laa')}
YUE_NO = {('mei',), ('mei', 'sik'), ('zung', 'mei'), ('zung', 'mei', 'sik'), ('mei', 'zou'), ('mou',), ('m', 'gei', 'dak', 'zo'), ('mei', 'jam')}
ZH_YES = {('chi', 'le'), ('chi', 'guo', 'le'), ('yi', 'jing', 'chi', 'le'), ('chi', 'le', 'yao'), ('zuo', 'le'), ('shi',), ('hao',), ('dui',), ('chi', 'guo')}
ZH_NO = {('mei', 'you'), ('hai', 'mei'), ('mei', 'chi'), ('hai', 'mei', 'you'), ('hai', 'mei', 'chi'), ('mei',), ('wang', 'le')}
VI_YES = {'roi', 'uong roi', 'co', 'vang', 'da', 'da roi', 'u', 'xong roi', 'lam roi', 'uong thuoc roi', 'co roi', 'toi uong roi', 'vang roi'}
VI_NO = {'chua', 'chua uong', 'khong', 'chua a', 'da chua', 'chua lam', 'toi chua uong', 'quen roi'}
EN_YES = re.compile(r"^(?:yes|yeah|yep|yup|sure|done|already|taken|i\s+have|i\s+did|i\s+took\s+(?:it|them)|i'?ve\s+(?:taken|done)\s+(?:it|them)|"
                    r"yes\s+i\s+(?:have|did))(?:\s+thanks?|\s+thank\s+you)?$")
EN_NO = re.compile(r"^(?:no|nope|not\s+yet|no\s+not\s+yet|i\s+haven'?t|i\s+forgot|later|no\s+i\s+haven'?t)$")

REMINDER, CHECKIN, MOVEMENT = 'reminder', 'checkin', 'movement'
# Today's well-being question ("阿嫲，琴日飲咗幾多杯水？"): answered with a number, foods or a few words, which
# HomeHub reads (its body/spoken.ts), not a yes or no read here.
WELLBEING = 'wellbeing'

# "Are you OK?" — "I'm fine" / "I'm not well". A call for help (救命, help) is the SOS's, heard first.
CHECKIN_YUE_YES = {('mou', 'si'), ('ngo', 'mou', 'si'), ('mou', 'si', 'mou', 'si'), ('hou',), ('hou', 'hou'), ('ngo', 'hou', 'hou'),
                   ('gei', 'hou'), ('ngo', 'gei', 'hou'), ('mou', 'man', 'tai'), ('hai',), ('dak',), ('ou', 'kei'), ('mou', 'si', 'ou', 'kei'),
                   ('hei', 'zo', 'san'), ('ngo', 'hei', 'zo', 'san'), ('hou', 'ou', 'kei')}
CHECKIN_YUE_NO = {('m', 'syu', 'fuk'), ('ngo', 'm', 'syu', 'fuk'), ('jau', 'si'), ('ngo', 'jau', 'si'), ('m', 'hou'), ('m', 'dak'),
                  ('hou', 'm', 'syu', 'fuk'), ('ngo', 'hou', 'm', 'syu', 'fuk'), ('m', 'hai', 'gei', 'hou')}
CHECKIN_ZH_YES = {('mei', 'shi'), ('wo', 'mei', 'shi'), ('hao',), ('hen', 'hao'), ('wo', 'hen', 'hao'), ('ting', 'hao'), ('wo', 'ting', 'hao'),
                  ('mei', 'wen', 'ti'), ('shi',), ('dui',), ('hai', 'hao'), ('wo', 'hai', 'hao'), ('qi', 'chuang', 'le'), ('wo', 'qi', 'chuang', 'le')}
CHECKIN_ZH_NO = {('bu', 'shu', 'fu'), ('wo', 'bu', 'shu', 'fu'), ('you', 'shi'), ('wo', 'you', 'shi'), ('bu', 'hao'), ('bu', 'tai', 'hao'),
                 ('hen', 'bu', 'shu', 'fu')}
CHECKIN_VI_YES = {'khong sao', 'toi khong sao', 'khong sao dau', 'khoe', 'toi khoe', 'khoe lam', 'on', 'toi on', 'van on', 'vang', 'da',
                  'co', 'binh thuong', 'toi binh thuong', 'van khoe', 'toi van khoe', 'toi day', 'ok', 'toi ok'}
CHECKIN_VI_NO = {'khong khoe', 'toi khong khoe', 'met', 'toi met', 'met lam', 'khong on', 'toi khong on', 'toi bi om', 'bi om', 'om'}
CHECKIN_EN_YES = re.compile(r"^(?:yes|yeah|yep|ok|okay|fine|good|sure|all\s+good|i'?m\s+(?:ok|okay|fine|good|alright|all\s+right|here|up)|"
                            r"i\s+am\s+(?:ok|okay|fine|good|alright|all\s+right|here|up)|yes\s+i'?m\s+(?:ok|okay|fine))"
                            r"(?:\s+thanks?|\s+thank\s+you)?$")
CHECKIN_EN_NO = re.compile(r"^(?:no|i'?m\s+not\s+(?:ok|okay|fine|good|well|alright)|not\s+(?:ok|okay|good|well|really)|"
                           r"i\s+don'?t\s+feel\s+(?:well|good)|i\s+feel\s+(?:sick|bad|unwell)|i'?m\s+(?:sick|unwell|hurt))$")


# "Shall we start tai chi?" — "OK, let's" / "not today". 先 and 吧 soften either: 遲啲先, 下次吧.
MOVEMENT_YUE_YES = {('hou',), ('jiu',), ('hou', 'jiu'), ('hoi', 'ci'), ('daa',), ('daa', 'taai', 'gik'), ('hoi', 'ci', 'daa'), ('jat', 'cai'),
                    ('jat', 'cai', 'daa'), ('hai',), ('dak',), ('hou', 'aa'), ('ou', 'kei'), ('hou', 'jiu', 'daa'), ('lai',), ('zou',)}
MOVEMENT_YUE_NO = {('m', 'jiu'), ('m', 'daa'), ('m', 'sai'), ('m', 'hou'), ('ci', 'di'), ('ci', 'di', 'sin'), ('haa', 'ci'), ('haa', 'ci', 'sin'),
                   ('m', 'dak', 'haan'), ('gam', 'jat', 'm', 'daa'), ('gam', 'jat', 'm', 'jiu'), ('m', 'soeng'), ('m', 'soeng', 'daa'), ('m', 'zou'),
                   ('mei',), ('dang', 'jat', 'zan'), ('dang', 'jat', 'zan', 'sin'), ('mou', 'hing', 'ceoi')}
MOVEMENT_ZH_YES = {('hao',), ('yao',), ('hao', 'de'), ('kai', 'shi'), ('xing',), ('ke', 'yi'), ('shi',), ('dui',), ('lai',), ('hao', 'a'),
                   ('da',), ('lian',), ('yi', 'qi'), ('kai', 'shi', 'ba'), ('hao', 'kai', 'shi')}
MOVEMENT_ZH_NO = {('bu', 'yao'), ('bu', 'le'), ('bu', 'liao'), ('bu', 'da'), ('deng', 'yi', 'xia'), ('xia', 'ci'), ('jin', 'tian', 'bu'),
                  ('bu', 'xiang'), ('suan', 'le'), ('bu', 'yong'), ('bu', 'yao', 'le'), ('bu', 'yao', 'liao'), ('gai', 'tian'), ('wan', 'dian')}
MOVEMENT_VI_YES = {'co', 'vang', 'da', 'duoc', 'bat dau', 'ok', 'u', 'tap', 'tap thoi', 'co tap', 'duoc thoi', 'bat dau thoi', 'oke',
                   'bat dau di', 'tap di', 'vang a', 'da vang', 'duoc a', 'co chu'}
MOVEMENT_VI_NO = {'khong', 'thoi', 'de sau', 'khong tap', 'hom nay khong', 'lan khac', 'de lan khac', 'chua', 'khong muon',
                  'khong a', 'thoi khong', 'de mai', 'luc khac'}
MOVEMENT_EN_YES = re.compile(r"^(?:yes|yeah|yep|yup|sure|ok|okay|alright|all\s+right|why\s+not|let'?s\s+(?:go|do\s+it|start|begin)|"
                             r"start|go|go\s+ahead|yes\s+(?:please|let'?s)|sounds\s+good)(?:\s+please|\s+thanks?|\s+thank\s+you)?$")
MOVEMENT_EN_NO = re.compile(r"^(?:no|nope|not\s+now|not\s+today|later|maybe\s+later|no\s+thanks?|no\s+thank\s+you|another\s+time|"
                            r"skip|skip\s+it|skip\s+today|not\s+yet|not\s+right\s+now|i'?m\s+(?:busy|tired))$")


def kind(text: str, lang: str, what: str = REMINDER) -> str | None:
    """YES, NO or None for an answer heard in `lang`, to a reminder's question or a check-in's."""
    if not text or not text.strip(' 。，.,!?！？'):
        return None
    if what == CHECKIN:
        return _checkin_kind(text, lang)
    if what == MOVEMENT:
        return _movement_kind(text, lang)
    if lang in ('yue', 'zh'):
        if not yue.has_chinese(text):
            return None
        if lang == 'yue':
            s = _bare(yue.syllables(text), YUE_PARTICLES)
            return YES if s in YUE_YES else NO if s in YUE_NO else None
        # 了 stays: 吃了 is the answer, not 吃.
        s = _bare(zh.syllables(text), ZH_PARTICLES - {'le'})
        return YES if s in ZH_YES else NO if s in ZH_NO else None
    if lang == 'vi':
        words = vi.plain(' '.join(vi.words(text)))
        return YES if words in VI_YES else NO if words in VI_NO else None
    plain = re.sub(r'\s+', ' ', re.sub(r"[^a-z' ]+", ' ', text.lower().replace('’', "'"))).strip()
    return YES if EN_YES.match(plain) else NO if EN_NO.match(plain) else None


def _checkin_kind(text: str, lang: str) -> str | None:
    if lang in ('yue', 'zh'):
        if not yue.has_chinese(text):
            return None
        if lang == 'yue':
            s = _bare(yue.syllables(text), YUE_PARTICLES | {'gaa', 'ze', 'zek'})
            return YES if s in CHECKIN_YUE_YES else NO if s in CHECKIN_YUE_NO else None
        s = _bare(zh.syllables(text), ZH_PARTICLES)
        return YES if s in CHECKIN_ZH_YES else NO if s in CHECKIN_ZH_NO else None
    if lang == 'vi':
        words = vi.plain(' '.join(vi.words(text)))
        for tail in (' a', ' nhe', ' nha', ' ma', ' roi'):
            if words.endswith(tail) and words[:-len(tail)] in CHECKIN_VI_YES | CHECKIN_VI_NO:
                words = words[:-len(tail)]
        return YES if words in CHECKIN_VI_YES else NO if words in CHECKIN_VI_NO else None
    plain = re.sub(r'\s+', ' ', re.sub(r"[^a-z' ]+", ' ', text.lower().replace('’', "'"))).strip()
    return NO if CHECKIN_EN_NO.match(plain) else YES if CHECKIN_EN_YES.match(plain) else None


def _movement_kind(text: str, lang: str) -> str | None:
    if lang in ('yue', 'zh'):
        if not yue.has_chinese(text):
            return None
        if lang == 'yue':
            s = _bare(yue.syllables(text), YUE_PARTICLES | {'sin'})
            return YES if s in MOVEMENT_YUE_YES else NO if s in MOVEMENT_YUE_NO else None
        s = _bare(zh.syllables(text), ZH_PARTICLES - {'le'})
        if s not in MOVEMENT_ZH_YES | MOVEMENT_ZH_NO:
            s = _bare(zh.syllables(text), ZH_PARTICLES)
        return YES if s in MOVEMENT_ZH_YES else NO if s in MOVEMENT_ZH_NO else None
    if lang == 'vi':
        words = vi.plain(' '.join(vi.words(text)))
        for tail in (' nhe', ' nha', ' a', ' di'):
            if words.endswith(tail) and words[:-len(tail)] in MOVEMENT_VI_YES | MOVEMENT_VI_NO:
                words = words[:-len(tail)]
        return YES if words in MOVEMENT_VI_YES else NO if words in MOVEMENT_VI_NO else None
    plain = re.sub(r'\s+', ' ', re.sub(r"[^a-z' ]+", ' ', text.lower().replace('’', "'"))).strip()
    return NO if MOVEMENT_EN_NO.match(plain) else YES if MOVEMENT_EN_YES.match(plain) else None


def _movement_loose(text: str, lang: str) -> str | None:
    """Straight after "shall we start tai chi?": the 唔 / 不 / không / "not" that says no, looked for first ("唔好"
    has a 好 in it), or the 好 / 要 / 開始 / có / "OK" that says yes, in a short answer."""
    if lang in ('yue', 'zh'):
        t = text.strip(' 。，.,!?！？')
        if not yue.has_chinese(t) or len(t) > 6:
            return None
        if any(w in t for w in ('唔', '不', '遲啲', '迟点', '下次', '等一下', '算了')):
            return NO
        return YES if any(w in t for w in ('好', '要', '開始', '开始', '得', '行', '一齊', '一起')) else None
    if lang == 'vi':
        ws = vi.plain(' '.join(vi.words(text)))
        if len(ws.split()) > 5:
            return None
        if any(w in ws.split() for w in ('khong', 'thoi', 'chua')) or 'de sau' in ws or 'lan khac' in ws:
            return NO
        return YES if any(w in ws for w in ('co', 'duoc', 'bat dau', 'vang', 'ok')) else None
    ws = re.sub(r"[^a-z' ]+", ' ', text.lower().replace('’', "'")).split()
    if len(ws) > 5:
        return None
    if {'no', 'not', 'later', 'nope', 'skip', "don't"} & set(ws):
        return NO
    return YES if {'yes', 'yeah', 'ok', 'okay', 'sure', 'start', "let's", 'go'} & set(ws) else None


def _checkin_loose(text: str, lang: str) -> str | None:
    """Straight after "are you OK?": the 冇事 / không sao / "OK" that says fine usually survives a
    mishearing, as does the 唔舒服 / mệt / "not" that says otherwise. The no is looked for first:
    "not OK" has an OK in it."""
    if lang in ('yue', 'zh'):
        t = text.strip(' 。，.,!?！？')
        if not yue.has_chinese(t) or len(t) > 8:
            return None
        if any(w in t for w in ('唔舒服', '不舒服', '有事')):
            return NO
        if '好事' in t:
            return None  # 唔好事 / 不好事 isn't how anyone says unwell: it's 冇事 misheard, so ask again
        if any(w in t for w in ('唔好', '不好', '唔得')):
            return NO
        return YES if any(w in t for w in ('冇事', '没事', '無事', '好好', '幾好', '很好', '冇問題', '没问题')) else None
    if lang == 'vi':
        ws = vi.plain(' '.join(vi.words(text)))
        if len(ws.split()) > 5:
            return None
        if any(w in ws for w in ('khong khoe', 'met', 'om', 'khong on')):
            return NO
        return YES if any(w in ws for w in ('khong sao', 'khoe', 'on', 'binh thuong')) else None
    ws = re.sub(r"[^a-z' ]+", ' ', text.lower().replace('’', "'")).split()
    if len(ws) > 6:
        return None
    if {'not', 'sick', 'unwell', 'hurt', "don't"} & set(ws):
        return NO
    return YES if {'ok', 'okay', 'fine', 'good', 'alright', 'yes', 'yeah'} & set(ws) else None


def loose_kind(text: str, lang: str, what: str = REMINDER) -> str | None:
    """Straight after the speaker asked, a looser reading: one-word answers are often misheard
    (食咗 as 你咗啦, 已經食咗 as 已经热咗), but the 咗 / rồi / "took" that says it's done usually
    survives, as does the 未 / chưa / "not" that says it isn't."""
    exact = kind(text, lang, what)
    if exact or not text:
        return exact
    if what == CHECKIN:
        return _checkin_loose(text, lang)
    if what == MOVEMENT:
        return _movement_loose(text, lang)
    if lang in ('yue', 'zh'):
        if not yue.has_chinese(text) or len(text.strip(' 。，.,!?！？')) > 6:
            return None
        s = yue.syllables(text) if lang == 'yue' else zh.syllables(text)
        no = {'mei', 'mou', 'm'} if lang == 'yue' else {'mei', 'hai', 'bu'}
        yes = {'zo'} if lang == 'yue' else {'le', 'guo'}
        if any(x in no for x in s):
            return NO
        return YES if any(x in yes for x in s) else None
    if lang == 'vi':
        ws = vi.plain(' '.join(vi.words(text))).split()
        if len(ws) > 4:
            return None
        return NO if 'chua' in ws else YES if 'roi' in ws else None
    ws = re.sub(r"[^a-z' ]+", ' ', text.lower().replace('’', "'")).split()
    if len(ws) > 5:
        return None
    if {'not', 'no', "haven't", 'nope'} & set(ws):
        return NO
    return YES if {'yes', 'yeah', 'took', 'taken', 'did'} & set(ws) else None


@dataclass
class AskResult:
    reply: str
    homehub_s: float


def waiting(homehub, asked: str | None, what: str = REMINDER) -> list[tuple[int, str]]:
    """(id, language) of the questions of this kind an answer now would answer."""
    out: list[tuple[int, str]] = []
    for a in getattr(homehub, 'asking', None) or []:
        if (isinstance(a, dict) and isinstance(a.get('id'), int) and (a.get('kind') or REMINDER) == what
                and a['id'] not in [i for i, _ in out]):
            out.append((a['id'], str(a.get('lang') or '')))
    return out


def kinds_waiting(homehub) -> list[str]:
    """The kinds of question waiting, a check-in's first: "好" to both is the check-in's answer. A tai chi
    invitation's next: its "好" is plainly to that, and a reminder's yes is "done it" (食咗), not 好."""
    have = {(a.get('kind') or REMINDER) for a in getattr(homehub, 'asking', None) or [] if isinstance(a, dict)}
    return [w for w in (CHECKIN, MOVEMENT, REMINDER) if w in have]


def any_kind(text: str, lang: str, homehub) -> str | None:
    """YES or NO if this answers any question waiting."""
    return next((k for w in kinds_waiting(homehub) if (k := kind(text, lang, w))), None)


def run(k: str, lang: str, homehub, open_asks: list[tuple[int, str]], what: str = REMINDER) -> AskResult | None:
    """Gives the answer to the question waiting in this language (or the first). None if HomeHub says none is."""
    from .homehub import HomeHubError
    pick = next((i for i, l in open_asks if l in ('', lang)), open_asks[0][0])
    t = time.monotonic()
    try:
        if not (homehub.answer_ask(pick, k, what) if what != REMINDER else homehub.answer_ask(pick, k)):
            return None
    except HomeHubError:
        return None
    # From HomeHub's message catalog (messages.py): reminder.answer.yes, checkin.answer.no, movement.answer.yes…
    return AskResult(msg.say(f"{what if what in (CHECKIN, MOVEMENT) else 'reminder'}.answer.{k}", lang), time.monotonic() - t)


# ── Today's well-being question ─────────────────────────────────

def wellbeing_waiting(homehub, where: str) -> list[tuple[int, str]]:
    """(id, language) of the well-being questions waiting for an answer on this speaker: asked on one speaker, it's
    answered only there, so nobody in another room answers for that person."""
    if not where:
        return []
    return [(a['id'], str(a.get('lang') or '')) for a in getattr(homehub, 'asking', None) or []
            if isinstance(a, dict) and a.get('kind') == WELLBEING and isinstance(a.get('id'), int) and a.get('speaker') == where]


def short_answer(text: str) -> bool:
    """Short enough to be an answer ("三杯", "ba ly", "eggs and chicken", "an hour and a half"): a longer sentence is a
    command or talk in the room, and isn't sent to HomeHub as one."""
    t = text.strip(' 。，.,!?！？')
    if not t:
        return False
    if yue.has_chinese(t):
        return len(t) <= 12
    return len(t.split()) <= 8


def run_wellbeing(text: str, lang: str, homehub, open_asks: list[tuple[int, str]], where: str) -> AskResult | None:
    """Sends what was heard to the question waiting on this speaker; HomeHub reads it. None when it isn't an answer,
    HomeHub isn't asking any more, or more than one waits here (whose would be a guess), so it's taken as usual."""
    from .homehub import HomeHubError
    if len(open_asks) != 1:
        return None
    t = time.monotonic()
    try:
        say = homehub.answer_wellbeing(open_asks[0][0], text, lang, where)
    except HomeHubError:
        return None
    return AskResult(say, time.monotonic() - t) if say else None
