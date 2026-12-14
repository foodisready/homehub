"""Reading a Cantonese command by how it sounds.

Speech recognition often writes a Cantonese word with another character that
sounds the same: 民房 for 文房 (both "man fong"), 识 for 熄 ("sik"). So the
command is compared with the home's Cantonese names by their Jyutping
pronunciation, tones ignored, rather than by their characters.

A command is a verb, then a name: 開廚房燈, 熄卓希房燈. Only the first word is
read as the verb, so a name that starts with a verb's sound (卓 sounds like 着)
is still a name. A scene is its name alone: 晚安. A light can be turned on for a
while: 開文房燈十分鐘, 開文房燈半個鐘, 開文房燈，十分鐘後熄.

The result is passed to HomeHub as "turn on <name>" or "run <name>", where the
name is exactly as HomeHub knows it, so HomeHub's own rules (protected devices,
groups, cameras) still decide what happens.
"""
from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass
from functools import lru_cache

import ToJyutping

from . import messages as msg

# Verbs, by sound. Each may be said alone or after 幫我 / 唔該 ("please").
ON_VERBS = [('daa', 'hoi'), ('hoi',), ('zoek',)]                        # 打開, 開, 着
OFF_VERBS = [('gwaan', 'bai'), ('gwaan',), ('sik',), ('saan',), ('so',)]   # 關閉, 關, 熄, 閂, 鎖
POLITE = [('bong', 'ngo'), ('m', 'goi')]                                # 幫我, 唔該
# Said after the name ("開廚房燈啦"), and not part of it.
TRAILING = {'aa', 'laa', 'lo', 'le', 'ge', 'zo', 'saai', 'faan'}           # 呀 啦 囉 咧 嘅 咗 晒 返
# Hesitations before the verb or between it and the name ("呃開廚房燈", "開啊皇帝燈"). Not 唔 (not).
FILLERS = {'ak', 'ng', 'aa', 'o', 'ei'}                                    # 呃 嗯 啊/吖 哦 誒

# Letters speech recognition sometimes writes for a sound ("k" for 希), as Cantonese speakers say them.
LETTERS = {'a': 'ei', 'b': 'bi', 'c': 'si', 'd': 'di', 'e': 'ji', 'g': 'zi', 'j': 'zei', 'k': 'kei', 'o': 'ou',
           'p': 'pi', 'q': 'kiu', 't': 'ti', 'u': 'ju', 'v': 'wi', 'y': 'waai', 'z': 'zi'}

INITIALS = ('gw', 'kw', 'ng', 'b', 'p', 'm', 'f', 'd', 't', 'n', 'l', 'g', 'k', 'h', 'z', 'c', 's', 'j', 'w')
# Initials speech recognition mixes up: 卓 "coek" and 着 "zoek", 住 "zyu" and 字 "zi".
CLOSE_INITIALS = [set('zcsj'), {'g', 'gw'}, {'k', 'kw', 'h'}, {'n', 'l'}, {'ng', ''}, {'b', 'p'}, {'d', 't'}]

# How sure a name match must be, from 0 to 1, and how far ahead of the next-best name.
MATCH = 0.72
MARGIN = 0.08
SCENE_MATCH = 0.85


@dataclass(frozen=True)
class Command:
    """What was said: switch a name on or off, or run a scene."""
    action: str        # 'on', 'off', 'scene', or 'ask': a device's name alone, so ask on or off
    name: str          # as HomeHub knows it
    score: float
    minutes: int | None = None   # with 'on': turn it off again after this long; with 'off': keep it off that long

    @property
    def homehub_text(self) -> str:
        if self.action == 'scene':
            return f'run {self.name}'
        if self.action in ('on', 'off') and self.minutes:
            return f'turn {self.action} {self.name} for {self.minutes} minutes'
        return f'turn {self.action} {self.name}'


# ── How long: 開文房燈十分鐘, 開文房燈半個鐘, 開文房燈，十分鐘後熄 ─────────────
# Read from the characters, not the sound: speech recognition writes numbers as
# digits or characters, and these words in simplified or traditional script.

_DIGIT = {'零': 0, '〇': 0, '一': 1, '二': 2, '兩': 2, '两': 2, '三': 3, '四': 4, '五': 5,
          '六': 6, '七': 7, '八': 8, '九': 9}
_NUM = r'(?:[0-9０-９]+|[零〇一二兩两三四五六七八九十廿]+)'
_HOUR = r'(?:鐘頭|钟头|鐘|钟|中|小時|小时)'     # 中 "zung": how 鐘 is sometimes written
_GE = r'(?:個|个)'
# Longest forms first, so 一個半鐘 isn't read as 一個鐘.
_DURATIONS = [
    (re.compile(rf'(?P<n>{_NUM})?{_GE}半{_HOUR}'), lambda n: (n or 1) * 60 + 30),   # 個半鐘 = 1½ hours
    (re.compile(rf'半{_GE}?{_HOUR}'), lambda n: 30),                                 # 半個鐘
    (re.compile(rf'(?P<n>{_NUM}){_GE}?{_HOUR}'), lambda n: n * 60),                  # 一個鐘, 兩個鐘頭, 一小時
    (re.compile(rf'(?P<n>{_NUM})分(?:鐘|钟|中|終|终)'), lambda n: n),                 # 十分鐘
    (re.compile(rf'(?P<n>{_NUM}){_GE}?字'), lambda n: n * 5),                         # 三個字: a 字 is 5 minutes
]
# "...then off" after the duration: 十分鐘後熄, 十分鐘之後關燈.
# Mandarin says 十分钟后关掉 or 十分钟以后关闭.
_THEN_OFF = re.compile(r'^(?:之後|之后|以後|以后|後|后|就)?(?:熄|關|关|閂|闩)?(?:返|掉|閉|闭|上)?(?:燈|灯)?')


def _number(s: str) -> int | None:
    s = s.translate(str.maketrans('０１２３４５６７８９', '0123456789'))
    if s.isdigit():
        return int(s)
    if s.startswith('廿'):                              # 廿 = 20, 廿五 = 25
        rest = _number(s[1:]) if s[1:] else 0
        return None if rest is None or rest > 9 else 20 + rest
    if '十' in s:
        tens, _, units = s.partition('十')
        t = _DIGIT.get(tens) if tens else 1
        u = _DIGIT.get(units) if units else 0
        return None if t is None or u is None else t * 10 + u
    return _DIGIT.get(s) if len(s) == 1 else None


def take_duration(text: str) -> tuple[str, int | None]:
    """The text without its duration, and the duration in minutes (None if there isn't one)."""
    for pattern, minutes in _DURATIONS:
        m = pattern.search(text)
        if not m:
            continue
        n = _number(m.group('n')) if 'n' in pattern.groupindex and m.group('n') else None
        if 'n' in pattern.groupindex and m.group('n') and not n:
            continue
        total = minutes(n)
        if not total:
            continue
        start, end = m.span()
        end += _THEN_OFF.match(text[end:]).end()
        # A second 開 before the duration ("開文房燈開十分鐘") goes too, but never the first word.
        before = text[:start].rstrip(' ，,')
        if before[-1:] in ('開', '开') and before[:-1].strip(' ，,'):
            before = before[:-1]
        return (before + ' ' + text[end:]).strip(' ，,'), total
    return text, None


def say_minutes(minutes: int) -> str:
    """A duration as said in Cantonese: 十分鐘, 半個鐘, 個半鐘, 兩個鐘."""
    def num(n: int) -> str:
        if n == 2:
            return '兩'
        if n < 10:
            return '零一二三四五六七八九'[n]
        if n < 100:
            tens, units = divmod(n, 10)
            return ('' if tens == 1 else '零一二三四五六七八九'[tens]) + '十' + ('零一二三四五六七八九'[units] if units else '')
        return str(n)
    if minutes == 30:
        return '半個鐘'
    hours, rest = divmod(minutes, 60)
    if not hours:
        return f'{num(minutes)}分鐘'
    if rest == 30:
        return f'{num(hours)}個半鐘'
    return f'{num(hours)}個鐘' + (f'{num(rest)}分鐘' if rest else '')


def has_chinese(text: str) -> bool:
    return any('㐀' <= c <= '鿿' for c in text)


@lru_cache(maxsize=2048)
def syllables(text: str) -> tuple[str, ...]:
    """Jyutping syllables without tones; simplified or traditional characters both work."""
    out: list[str] = []
    for ch, jp in ToJyutping.get_jyutping_list(text):
        if jp:
            out += [re.sub(r'\d', '', s) for s in jp.split()]
        elif ch.isascii() and ch.isalpha():
            out += [LETTERS.get(c, c) for c in ch.lower()]
    return tuple(out)


def split(s: str) -> tuple[str, str]:
    for i in INITIALS:
        if s.startswith(i) and len(s) > len(i):
            return i, s[len(i):]
    return '', s


def similar(a: str, b: str) -> float:
    """How alike two syllables sound, from 0 to 1."""
    if a == b:
        return 1.0
    (ia, fa), (ib, fb) = split(a), split(b)
    close = ia == ib or any(ia in g and ib in g for g in CLOSE_INITIALS)
    if fa == fb:
        return 0.75 if close else 0.5
    if ia == ib and fa.rstrip('ptkmn') == fb.rstrip('ptkmn').rstrip('g'):
        return 0.8   # only the final consonant differs: 文 "man" and 民 "man"/"mang"
    if ia == ib and fa[-1:] == fb[-1:] and {fa[:-1], fb[:-1]} == {'o', 'u'}:
        return 0.6   # o and u before the same ending: 焗 "guk" for 角 "gok"
    if ia == ib:
        return 0.45
    if close and fa[:1] == fb[:1]:
        return 0.35
    return 0.0


def match(heard: tuple[str, ...], name: tuple[str, ...], like: Callable[[str, str], float] | None = None) -> float:
    """How well the heard syllables sound like the name, aligned in order, from 0 to 1.
    like: how alike two syllables sound; Cantonese's by default, Mandarin's from mandarin.py."""
    like = like or similar
    if not heard or not name:
        return 0.0
    n, m = len(heard), len(name)
    gap = -0.6
    # A sound heard that isn't in the name costs less than one of the name's not heard: speech
    # recognition adds sounds (a word said twice, 書房燈焗落頭燈 for 書房角落頭燈) more than it drops them.
    extra = -0.35
    # best[i][j]: best total for the first i heard and first j name syllables.
    best = [[extra * i + gap * j for j in range(m + 1)] for i in range(n + 1)]
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            best[i][j] = max(best[i - 1][j - 1] + like(heard[i - 1], name[j - 1]),
                             best[i - 1][j] + extra, best[i][j - 1] + gap)
    return max(0.0, best[n][m] / max(n, m))


def _strip_start(s: tuple[str, ...], options: list[tuple[str, ...]]) -> tuple[tuple[str, ...], bool]:
    for words in options:
        if s[:len(words)] == words:
            return s[len(words):], True
    return s, False


def read_verb(s: tuple[str, ...]) -> tuple[str | None, tuple[str, ...]]:
    # 呃開廚房燈: a hesitation before the verb, only when a verb follows.
    while len(s) > 2 and s[0] in FILLERS and (s[1:2] in [v[:1] for v in ON_VERBS + OFF_VERBS] or s[1:3] in POLITE):
        s = s[1:]
    s, _ = _strip_start(s, POLITE)
    rest, on = _strip_start(s, ON_VERBS)
    if on:
        return 'on', rest
    rest, off = _strip_start(s, OFF_VERBS)
    if off:
        return 'off', rest
    # A one-word verb heard as a near sound (即 "zik" for 熄 "sik"), when it can only be one of them.
    if len(s) > 1:
        close = {action for action, verbs in (('on', ON_VERBS), ('off', OFF_VERBS))
                 for v in verbs if len(v) == 1 and similar(s[0], v[0]) >= 0.75}
        if len(close) == 1:
            return close.pop(), s[1:]
    return None, s


def verb_alone(text: str) -> str | None:
    """'on' or 'off' for 開 or 熄 said on its own (with 啦 or 呀 after it), else None."""
    s = syllables(text)
    while s and s[-1] in TRAILING:
        s = s[:-1]
    s, _ = _strip_start(s, POLITE)
    for action, verbs in (('on', ON_VERBS), ('off', OFF_VERBS)):
        if any(s == v for v in verbs):
            return action
    return None


# A long name said with one word left out: 早餐細燈 or 早餐區燈 for 早餐區細燈.
SHORTENED = 0.9


def shortened(heard: tuple[str, ...], name: tuple[str, ...]) -> float:
    """SHORTENED when the heard syllables are the name with one word from its middle left out, else 0.

    Only from names of five or more syllables (卓希房燈 shortened to 卓房燈 would lose half
    a person's name), and only when every other sound is the same: a word left out and a word misheard together is too far to guess. The first
    and last words stay, since they say whose and what (卓希…燈). Below an exact match,
    so a name that really is the shorter one (客廳燈 next to 客廳房燈) wins.
    """
    if len(name) < 5 or len(heard) != len(name) - 1:
        return 0.0
    return SHORTENED if any(name[:i] + name[i + 1:] == heard for i in range(1, len(name) - 1)) else 0.0


def exact(heard: tuple[str, ...], name: tuple[str, ...]) -> int:
    """How many of the heard sounds are in the name exactly, in order (the longest common subsequence)."""
    prev = [0] * (len(name) + 1)
    for h in heard:
        cur = [0]
        for j, n in enumerate(name):
            cur.append(prev[j] + 1 if h == n else max(prev[j + 1], cur[j]))
        prev = cur
    return prev[-1]


def same_device(a: str, b: str, groups: list[list[str]] | None) -> bool:
    """Two names for one device (or one set of devices): 卓希房燈 and 着氣燈 are both Brenden's lamps."""
    return bool(groups) and any(a in g and b in g for g in groups)


def best_name(heard: tuple[str, ...], names: list[str], sound: Callable[[str], tuple[str, ...]] | None = None,
              like: Callable[[str, str], float] | None = None, groups: list[list[str]] | None = None) -> tuple[str | None, float, float]:
    """The closest name, its score, and the score of the closest that sounds different.
    sound and like: a language's syllables and how alike two sound; Cantonese's by default.

    A name that has more of the heard sounds exactly than the closest one does, for another
    device, counts as a runner-up as close as the top: then nothing is clearly closest, and
    nothing is guessed. 開卓軒燈 sounds as close to 着氣燈 (Brenden's) as anything, but 卓軒
    is exactly in 卓軒房邊燈 (Ethan's): switching Brenden's lamp would be a wrong guess. Two
    or more exact sounds count; one, often 燈, says nothing."""
    sound = sound or syllables
    scored = sorted(((max(match(heard, sound(n), like), shortened(heard, sound(n))), n) for n in names), reverse=True)
    if not scored:
        return None, 0.0, 0.0
    top_score, top = scored[0]
    others = [(sc, n) for sc, n in scored[1:] if sound(n) != sound(top)]
    if top_score == SHORTENED and match(heard, sound(top), like) < SHORTENED:
        # Every sound heard is in this name, a word left out. Another name that only sounds
        # close isn't a reason to doubt it (卓轩房灯: 卓軒房邊燈, not 卓希房燈); one that every
        # sound is in too, exactly or shortened, is.
        others = [(sc, n) for sc, n in others if sc >= SHORTENED]
    runner = next((sc for sc, _ in others), 0.0)
    if top_score != SHORTENED:
        mine = exact(heard, sound(top))
        if any(sound(n) != sound(top) and not same_device(n, top, groups) and (e := exact(heard, sound(n))) >= 2 and e > mine
               for n in names):
            runner = top_score
    return top, top_score, runner


# A question about a device, which is never a command: 廚房燈開咗未？ 有冇閂車房門？ 车库门关了吗？ HomeHub answers
# these (backend state-question.ts). Read as a command, 车库门关了吗 closed the garage (2026-11-29).
_ASKING = re.compile(r'(?:吗|嗎|未|冇|没有|沒有|没|沒|咩)$|有冇|有没有|有沒有|係咪|系咪|係唔係|系唔系|是不是|是否'
                     r'|[開开][定還还]|定[熄閂闩關关]|还是[关熄]|還是[關熄]')
# But asking for it is a request: 開燈好嗎, 可以开厨房灯吗, 幫我閂車房門得唔得.
_REQUEST = re.compile(r'好吗|好嗎|行吗|行嗎|可以|能不能|能否|得唔得|好唔好|好不好|幫|帮|請|请|唔該|唔该|麻煩|麻烦|要')


def asks_whether(text: str) -> bool:
    """Whether Chinese words ask what a device is doing rather than to switch it."""
    t = re.sub(r'[\s.!?,;:。！？，、～~]+', '', text)
    t = re.sub(r'[呀啊啦喇呢吖喎嘛先]+$', '', t)
    return bool(_ASKING.search(t)) and not _REQUEST.search(t)


def parse(text: str, names: list[str], scenes: list[str] | None = None, groups: list[list[str]] | None = None) -> Command | None:
    """Reads a Cantonese command against the home's Cantonese names. None when unsure."""
    if asks_whether(text):
        return None
    cantonese = [n for n in names if has_chinese(n)]
    text, minutes = take_duration(text)
    s = syllables(text)
    while s and s[-1] in TRAILING:
        s = s[:-1]
    # The whole command heard twice: 开卓希房灯开卓希房灯.
    half = len(s) // 2
    if half and len(s) % 2 == 0 and s[:half] == s[half:]:
        s = s[:half]
    action, rest = read_verb(s)
    if action and rest:
        name, score, runner = best_name(rest, cantonese, groups=groups)
        # 開啊皇帝燈: a hesitation after the verb, dropped when the name is then clearer (亞娘 starts with "aa" too).
        if len(rest) > 2 and rest[0] in FILLERS:
            alt = best_name(rest[1:], cantonese, groups=groups)
            if alt[0] and alt[1] - alt[2] > score - runner and alt[1] >= score:
                name, score, runner = alt
        # The verb heard twice: 熄熄卓希房燈. Only taken as a repeat if that matches a name better,
        # since a name can start with a verb's sound: 着着氣燈 is 着 and then 着氣燈.
        again, repeated = read_verb(rest)
        verb = s[len(s) - len(rest) - (len(rest) - len(repeated)): len(s) - len(rest)]   # the first verb's sounds
        if again == action and repeated and rest[: len(rest) - len(repeated)] == verb:
            alt = best_name(repeated, cantonese, groups=groups)
            if alt[0] and alt[1] - alt[2] > score - runner and alt[1] > score:
                name, score, runner = alt
        if name and score >= MATCH and score - runner >= MARGIN:
            # Off for a while: off now, and HomeHub keeps it off that long, so motion doesn't turn it back on (2026-12-05).
            return Command(action, name, round(score, 2), minutes if action in ('on', 'off') else None)
        # Not a verb after all, but the start of a name heard alone: 卓希房燈 starts like 着.
    scene_names = [n for n in (scenes or []) if has_chinese(n)]
    name, score, runner = best_name(s, scene_names, groups=groups)
    if name and score >= SCENE_MATCH and score - runner >= MARGIN:
        return Command('scene', name, round(score, 2))
    # A device's name alone: its 開 or 熄 was lost, often cut off after the wake word.
    devices = [n for n in cantonese if n not in scene_names]
    name, score, runner = best_name(s, devices, groups=groups)
    if name and score >= SCENE_MATCH and score - runner >= MARGIN:
        return Command('ask', name, round(score, 2))
    return None


# Several things in one command: 開客廳男人燈同女人燈十五分鐘, 熄廚房燈、門口燈. Joined by 同, 同埋, 和, 跟 or 及, or
# said back to back: a lamp's name ends with 燈 (門 can be inside a name: 門口燈) (2026-12-14: 開客廳房男人燈女人燈 went to Claude, which asked
# about the woman's lamp only).
JOINS = {'tung', 'wo', 'gan', 'kap'}
NAME_ENDS = {'dang'}
MOST_NAMES = 4


def name_parts(s: tuple[str, ...]) -> list[tuple[str, ...]]:
    """The sounds after the verb, as each name said: split at a joining word or after 燈."""
    parts: list[tuple[str, ...]] = []
    cur: list[str] = []
    i = 0
    while i < len(s):
        x = s[i]
        if x in JOINS and (cur or parts):   # 同 after a name: after 燈 the name has already ended
            if cur:
                parts.append(tuple(cur))
            cur = []
            i += 2 if x == 'tung' and i + 1 < len(s) and s[i + 1] == 'maai' else 1   # 同埋
            continue
        cur.append(x)
        if x in NAME_ENDS:
            parts.append(tuple(cur))
            cur = []
        i += 1
    if cur:
        parts.append(tuple(cur))
    return parts


def parse_several(text: str, names: list[str], groups: list[list[str]] | None = None) -> list[Command] | None:
    """Two to four devices switched in one command, each name read by sound as parse() reads one, or None.
    A room said once is the others' too: in 客廳房男人燈女人燈, 女人燈 is 客廳女人燈."""
    if asks_whether(text):
        return None
    cantonese = [n for n in names if has_chinese(n)]
    text, minutes = take_duration(text)
    s = syllables(text)
    while s and s[-1] in TRAILING:
        s = s[:-1]
    action, rest = read_verb(s)
    if action not in ('on', 'off') or not rest:
        return None
    parts = name_parts(rest)
    if not 2 <= len(parts) <= MOST_NAMES:
        return None
    found: list[Command] = []
    first = parts[0]
    for k, part in enumerate(parts):
        tries = [part] + ([first[: len(first) - len(part)] + part] if k and len(first) > len(part) else [])
        for heard in tries:
            name, score, runner = best_name(heard, cantonese, groups=groups)
            if name and score >= MATCH and score - runner >= MARGIN:
                break
        else:
            return None
        if any(c.name == name or same_device(c.name, name, groups) for c in found):
            return None   # the same thing twice: not a list
        found.append(Command(action, name, round(score, 2), minutes))
    return found


def joined(names: list[str]) -> str:
    """客廳男人燈同客廳女人燈; 廚房燈、門口燈同客廳燈."""
    return names[0] if len(names) == 1 else '、'.join(names[:-1]) + '同' + names[-1]


@lru_cache(maxsize=1)
def _to_traditional():
    import opencc
    return opencc.OpenCC('s2hk').convert


def traditional(text: str) -> str:
    """Hong Kong characters, without punctuation or spaces: how HomeHub lists a command it missed."""
    return re.sub(r'[\s.,!?。，！？、]', '', _to_traditional()(text))


# ── Replies ─────────────────────────────────────────────────────

# Every sentence comes from HomeHub's message catalog (messages.py), in Cantonese.
LANG = 'yue'

# Said instead of the whole reply when that isn't ready: the Cantonese voice takes seconds to make
# 開咗書房角落頭燈，十五分鐘後熄 (7 s on the Pi, 2026-11-28), and these are made when the bridge starts.
SHORT_IDS = {'on': 'voice.short.on', 'off': 'voice.short.off', 'scene': 'voice.short.scene'}


def shorts() -> list[str]:
    """Made when the bridge starts: the short replies, and 等一等。 said before any other reply that isn't ready."""
    return [msg.say(i, LANG) for i in (*SHORT_IDS.values(), 'voice.one_moment')]


def replies_for(name: str) -> list[str]:
    """The replies said about a device or scene by its Cantonese name: made ahead of time, so they come
    at once (the Cantonese voice takes seconds a sentence). HomeHub's own questions are 係咪要開…？"""
    return [msg.say('power.on', LANG, device=name), msg.say('power.off', LANG, device=name), msg.say('voice.ask_on_off', LANG, name=name),
            msg.say('confirm.ask.on', LANG, names=name), msg.say('confirm.ask.off', LANG, names=name)]


def short(command: Command | None, handled: bool, response: str, failed: list[str], full: str | None = None) -> str | None:
    """The short reply to a command that did what was asked, or None (a question, a miss, a device that failed).
    `full`: the whole reply, when HomeHub said it (else the bridge's own)."""
    if command is None or command.action not in SHORT_IDS or not handled:
        return None
    full = full if full is not None else reply(command, handled, response, failed)
    # Done as asked: the reply starts as the catalog's "turned on", "turned off" or "done" does.
    done = tuple(msg.say(i, LANG, device=command.name, scene=command.name).rstrip('。.') for i in ('power.on', 'power.off', 'scene.done'))
    return msg.say(SHORT_IDS[command.action], LANG) if full.startswith(done) else None


def reply(command: Command | None, handled: bool, response: str, failed: list[str], lang: str = LANG) -> str:
    """The reply when HomeHub sent no words of its own in the language: from its English answer, which says
    what happened, in words from its message catalog. Mandarin and Vietnamese use it too."""
    name = command.name if command is not None else ''
    if command is not None and command.action == 'ask':
        return msg.say('voice.ask_on_off', lang, name=name)
    if command is None or not handled:
        return msg.say('voice.not_understood', lang)
    verb = getattr(command, 'verb', '') or ('bật' if command.action == 'on' else 'tắt')
    if "can't pause cameras" in response:
        return msg.say('camera.pause.refused', lang)
    if 'is protected' in response or 'are protected' in response:
        return msg.say('power.protected', lang, device=name)
    if failed or "couldn't reach" in response:
        return msg.say('power.unreached', lang, devices=[name])
    if response.startswith('Which one'):
        return msg.say('power.which.aloud', lang, name=name)
    if command.action == 'scene':
        return msg.say('scene.done', lang, scene=name)
    if command.minutes:
        return msg.say('power.timer' if command.action == 'on' else 'power.kept_off', lang, device=name, minutes=command.minutes, verb=verb)
    return msg.say('power.on' if command.action == 'on' else 'power.off', lang, device=name, verb=verb)
