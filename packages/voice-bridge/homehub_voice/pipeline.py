"""From a spoken command to HomeHub's reply text. Kept apart from the speaker
connection so it can be tested with recordings.

With Cantonese on, SenseVoice hears each command first and says which
language it is in. Cantonese is read by sound against the home's Cantonese
names (see cantonese.py). English is tried with SenseVoice's words first,
which takes about a second on a Pi, and goes to Whisper, about ten seconds
but better at the home's names, only if HomeHub doesn't understand them.
Without Cantonese, English goes straight to Whisper."""
from __future__ import annotations

import difflib
import logging
import re
import time
from collections.abc import Callable
from contextvars import ContextVar
from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import dataclass
from typing import Protocol

from . import cantonese as yue
from .chatter import lone_filler, looks_like_chatter, says_a_name
from . import mandarin as zh
from . import questions
from . import ask
from . import confirm
from . import sos
from . import vietnamese as vi
from .homehub import CommandResult, HomeHubError
from . import messages as msg

log = logging.getLogger('homehub-voice')



class Transcriber(Protocol):
    def transcribe(self, audio: bytes, names: list[str]) -> str: ...


class CantoneseEars(Protocol):
    """SenseVoice: a quick pass that tells the language, and a second set to Cantonese or Mandarin.
    Its `chinese` says which of the two are on, Cantonese alone if it doesn't say."""
    def hear(self, audio: bytes) -> tuple[str, str]: ...
    def transcribe(self, audio: bytes) -> str: ...


class VietnameseEars(Protocol):
    def transcribe(self, audio: bytes) -> str: ...


class Commander(Protocol):
    names: list[str]

    def command(self, text: str, retry: bool = False) -> CommandResult: ...


# The id of HomeHub's "Turn on …?" this command may be the answer to, while it's being answered.
_confirming: ContextVar[str | None] = ContextVar('confirming', default=None)
# Whether that question turns things on or off: "Just the kitchen lights" answers it with fewer of them.
_confirm_verb: ContextVar[str | None] = ContextVar('confirm_verb', default=None)
# Answer.asked after HomeHub asks something other than yes or no ("Which speaker?"): the next words are
# sent as they are, so "廚房" or "kitchen" alone isn't taken for a light's name and asked "on or off?".
LISTEN = 'listen:'
_listening: ContextVar[bool] = ContextVar('listening', default=False)
# The wake word the speaker was woken with, while its command is answered: HomeHub's Claude is told,
# since speech recognition can catch its end at the start of the command (老友 heard as 冇有).
_woken: ContextVar[str] = ContextVar('woken', default='')
# The speaker's name, sent with each command so HomeHub knows its room ("turn on the light": that room's).
_where: ContextVar[str] = ContextVar('where', default='')


def _speaker(homehub: Commander) -> dict:
    """The speaker's name for HomeHub's command, when it takes one."""
    where = _where.get()
    return {'speaker': where} if where and getattr(homehub, 'sends_speaker', False) is True else {}


def spoken_of(command) -> dict | None:
    """How a command the bridge read was heard, for HomeHub to answer in its language: None for anything else."""
    if command is None or command.action not in ('on', 'off', 'scene'):
        return None
    verb = getattr(command, 'verb', '')
    return {'name': command.name, 'action': command.action, **({'minutes': command.minutes} if command.minutes else {}),
            **({'verb': verb} if verb else {})}


def to_homehub(homehub: Commander, text: str, lang: str, retry: bool = False, may_ask: bool = True,
               spoken: dict | None = None) -> CommandResult:
    """A command for HomeHub. One it doesn't know may come back as a question to ask (with Claude
    chosen in Settings), when may_ask and HomeHub can. `spoken`: a command read here, as heard, so HomeHub
    says its answer in `lang` (stage 4 of docs/MESSAGE_CATALOG_PLAN.md)."""
    if spoken and getattr(homehub, 'says_heard', False) is True:
        return homehub.command(text, retry, lang=lang, spoken=spoken, **_speaker(homehub))
    if may_ask and getattr(homehub, 'can_ask', False) is True:
        wake = _woken.get()
        return homehub.command(text, retry=retry, lang=lang, ask=True, **({'wake': wake} if wake else {}), **_speaker(homehub))
    return homehub.command(text, retry, **_speaker(homehub)) if retry else homehub.command(text, **_speaker(homehub))


def ask_on_or_off(homehub: Commander, name: str, lang: str) -> CommandResult | None:
    """A device's name heard alone: HomeHub's yes-or-no question about it ("係咪要開卓希床頭燈？", from
    whether it's on now), which 係 answers. "你想開定熄…？" couldn't be: a yes to it was "I didn't
    understand" (2026-11-28). None when HomeHub can't ask, or can't guess: then the bridge asks on or off."""
    if getattr(homehub, 'can_ask', False) is not True:
        return None
    try:
        res = homehub.command(name, lang=lang, ask=True, name_alone=True)
    except (HomeHubError, TypeError) as e:
        log.warning('%s', e)
        return None
    return res if res.say and res.confirm_id else None


def asked_back(heard: str, res: CommandResult, t0: float, t1: float, passes: int = 0) -> Answer | None:
    """HomeHub's own words, when it sent some: "Turn on Porch light?", listening for the answer, or why
    it won't (a garage door is never opened by voice). None for an ordinary answer."""
    if not res.say:
        return None
    lang = res.say_lang or 'en'
    return Answer(heard, res.say, res.confirm_id is None, t1 - t0, time.monotonic() - t1, lang=lang,
                  asked=asked_of(res), passes=passes)


def asked_of(res: CommandResult) -> str | None:
    """What the speaker listens for after HomeHub's words: a yes or no, the answer to another question, or nothing."""
    if res.confirm_id:
        return confirm.asking(res.confirm_id, res.say)
    return LISTEN if getattr(res, 'listen', False) is True else None


@dataclass
class Answer:
    heard: str
    reply: str
    handled: bool
    stt_s: float = 0.0
    homehub_s: float = 0.0
    # The reply's language: 'en', 'yue', 'vi' or 'zh'.
    lang: str = 'en'
    # The device HomeHub just asked "on or off?" about, waiting for the answer.
    asked: str | None = None
    # How many times SenseVoice listened to a Cantonese command: once if the first was clear.
    passes: int = 0
    # The language SenseVoice's first pass said it was ('yue', 'zh'), for the log.
    label: str = ''
    # Not understood, with Cantonese and Mandarin both on: `lang` was a guess, so another try
    # shouldn't be held to it.
    unsure: bool = False
    # Not understood, and nothing in it was a command: talk from a TV or a conversation, so the
    # speaker says nothing (see chatter.py).
    chatter: bool = False
    # Not understood, but a few words with one of the home's names in them: someone speaking to the
    # speaker over a noisy room, answered even after eight seconds of sound (chatter.says_a_name).
    named: bool = False
    # Not the answer to the reminder just asked: the speaker says nothing, and the reminder asks again later.
    quiet: bool = False
    # A shorter reply that says the same, for when `reply` would take seconds to make: 好，開咗。
    short: str | None = None


# "Just the kitchen lights", "no, only the lamp for 10 minutes": fewer of what a question named.
ONLY = re.compile(r'^\s*(?:no,?\s+)?(?:just|only)\s+(.+?)[\s.!?]*$', re.I)
# "On", "off", "turn it on", "switch it off, please": an answer to "on or off?".
ON_OR_OFF = re.compile(r'^\s*(?:(?:turn|switch)\s+(?:it\s+|them\s+)?)?(on|off)(?:\s+(?:it|them))?(?:,?\s*please)?[\s.!?]*$', re.I)


# Languages SenseVoice reports for Cantonese and Mandarin. Short Cantonese commands are often labelled
# Mandarin ('zh'), so the label alone doesn't decide between the two.
CANTONESE = {'yue', 'zh'}
# A Chinese character, in what SenseVoice wrote.
HAN = re.compile(r'[\u3400-\u9fff]')


# The Chinese languages voice can listen in, both written in Chinese characters.
CHINESE = ('yue', 'zh')


def miss_language(wake: str) -> str | None:
    """The language to say "didn't understand" in after this wake word, when what was heard read as English:
    Vietnamese after Xin Chào, Cantonese after 老友 (a Cantonese word, though Mandarin speakers may use it
    too, so commands after it are read either way). None for an English wake word."""
    if '老友' in (wake or ''):
        return 'yue'
    lang = wake_language(wake)
    return lang if lang in ('yue', 'zh', 'vi') else None


def wake_language(wake: str, languages: list[str] | None = None) -> str | None:
    """The language a wake word is in, from how its name is written: Chinese characters (老友) are
    the Chinese language that's on, Vietnamese letters (Xin Chào) are Vietnamese. None when it
    doesn't say (Hey Jarvis), or when it could be more than one: Cantonese and Mandarin are both
    written in Chinese characters. languages: the ones that are on; None means any."""
    wake = wake or ''
    on = lambda lang: languages is None or lang in languages  # noqa: E731
    if vi.is_chinese(wake):
        chinese = [lang for lang in CHINESE if on(lang)]
        return chinese[0] if len(chinese) == 1 else None
    if (vi.has_vietnamese(wake) or 'xin chao' in vi.plain(wake)) and on('vi'):
        return 'vi'
    return None


# Where SenseVoice listens while the Vietnamese model does: a Pi 4 has four cores, and each model
# uses two, so the pair takes about 0.8 s instead of 1.05 s.
_beside = ThreadPoolExecutor(1, thread_name_prefix='sensevoice')
# Where SenseVoice's second pass, set to Cantonese, starts as soon as the Vietnamese model is done,
# while the first pass still runs. 16 of 37 Cantonese test commands need it; for them the reply came
# 0.4 s sooner on a Pi 4 (1.8 s to 1.4 s), and the rest were about as fast as before. For English the
# result is thrown away.
_second = ThreadPoolExecutor(1, thread_name_prefix='cantonese')

# HomeHub's reply when a name fits several devices ("the lights"). Fine in Chat, but read out it's a
# list of every light, so the speaker asks "Which light?" and listens for the answer instead.
SEVERAL = re.compile(r'^Which one do you mean: ')
# The follow-up after "Which light?": the verb and how long, until the name comes.
EN_WHICH_PREFIX = 'en-which:'
FOR_HOW_LONG = re.compile(r'\s+for\s+\S.*$', re.I)


def reminder_only(asked: str | None, homehub) -> bool:
    """Whether `asked` is a reminder's or a well-being question ('ask:<id>'), and no check-in waits with the same id."""
    if not asked or not asked.startswith(ask.PREFIX):
        return False
    try:
        n = int(asked[len(ask.PREFIX):])
    except ValueError:
        return False
    kinds = {(w.get('kind') or ask.REMINDER) for w in getattr(homehub, 'asking', None) or [] if isinstance(w, dict) and w.get('id') == n}
    # Today's well-being question too: words that aren't its answer (the room, a TV) get no reply.
    return bool(kinds) and kinds <= {ask.REMINDER, ask.WELLBEING}


def answer(audio: bytes, spoke: bool, listener: Transcriber, homehub: Commander,
           ears: CantoneseEars | None = None, asked: str | None = None,
           vi_ears: VietnameseEars | None = None, prefer: str | None = None, where: str = '', wake: str = '') -> Answer:
    """What was heard and what to say back; a miss with nothing of a command in it is marked chatter.
    wake: the wake word the speaker heard, if it was woken by one."""
    confirm_id, verb = confirm.parse(asked) if asked and asked.startswith(confirm.PREFIX) else (None, None)
    token = _confirming.set(confirm_id)
    verb_token = _confirm_verb.set(verb)
    woken = _woken.set(wake or '')
    where_token = _where.set(where or '')
    listening = _listening.set(asked == LISTEN)
    try:
        a = _answer(audio, spoke, listener, homehub, ears, asked, vi_ears, prefer, where)
    finally:
        _listening.reset(listening)
        _where.reset(where_token)
        _woken.reset(woken)
        _confirm_verb.reset(verb_token)
        _confirming.reset(token)
    # Not understood straight after a reminder or check-in asked in Cantonese or Mandarin: said in that
    # language, not in the English the answer was taken for ("I heard words, just not ones I know", 2026-12-04).
    if (not a.handled and asked and asked.startswith(ask.PREFIX) and prefer in WAYS and prefer in ('yue', 'zh')
            and getattr(a, 'lang', 'en') == 'en' and a.asked is None):
        a.reply, a.lang = WAYS[prefer].not_understood, prefer
    # Not understood after a Cantonese or Vietnamese wake word, heard as English (a cut-off 熄 heard as "Sick.",
    # 2026-12-06): "didn't understand" in the wake word's language, the one the person speaks.
    elif (not a.handled and wake and not asked and getattr(a, 'lang', 'en') == 'en' and a.asked is None
            and (said_in := miss_language(wake)) and (prefer in (None, said_in))):
        a.reply, a.lang = msg.say('voice.not_understood', said_in), said_in
    # Not understood after an English wake word, heard as Mandarin or Cantonese: a cut-off "turn on the breakfast
    # light" after Hey Jarvis was written 请认好, and the speaker said 抱歉，我没听懂 (2026-12-14). In English.
    elif (not a.handled and wake and not asked and miss_language(wake) is None and wake_language(wake) is None
            and getattr(a, 'lang', 'en') in ('yue', 'zh') and a.asked is None and prefer in (None, 'en')):
        a.reply, a.lang = msg.say('voice.not_understood', 'en'), 'en'
    names = list(getattr(homehub, 'names', []))
    if not a.handled and a.asked is None and not asked and (looks_like_chatter(a.heard, names) or lone_filler(a.heard)):
        a.chatter = True
    # Straight after a reminder's "done yet?", words that aren't the answer: the room talking, or near
    # silence. Nothing is said, and the reminder asks again in 10 minutes ("Xin lỗi, tôi không hiểu" to a
    # conversation three times, 2026-12-05). A check-in still answers, as it asks after someone's safety.
    if not a.handled and a.asked is None and reminder_only(asked, homehub):
        a.quiet = True
    if not a.handled and says_a_name(a.heard, names):
        a.named = True
    return a


def _answer(audio: bytes, spoke: bool, listener: Transcriber, homehub: Commander,
           ears: CantoneseEars | None = None, asked: str | None = None,
           vi_ears: VietnameseEars | None = None, prefer: str | None = None, where: str = '') -> Answer:
    """asked: the device HomeHub just asked "on or off?" about, if any, so "on" alone answers it.
    prefer: the language the speaker was woken in ("Xin chào"), or the question being answered
    was asked in. Misheard Vietnamese is answered in Vietnamese, not taken for Cantonese."""
    if not spoke:
        return Answer('', msg.say('voice.nothing_heard', 'en'), False)
    t0 = time.monotonic()
    # Straight after a reminder asked "done yet?": its answer is read more loosely.
    just_asked = bool(asked and asked.startswith(ask.PREFIX))
    if asked == sos.ASKED or just_asked or asked == LISTEN or (asked and asked.startswith(confirm.PREFIX)):
        asked = None   # listening for "cancel" or an answer: anything else is taken as usual
    which = asked if asked and asked.startswith(vi.WHICH_PREFIX) else None
    en_which = asked if asked and asked.startswith(EN_WHICH_PREFIX) else None
    if which or en_which:
        asked = None   # not a device's name: nothing else has an "on or off?" to answer
    if en_which:
        prefer = 'en'
    use_vi = vi_ears is not None and (prefer not in ('yue', 'zh', 'en') or which)
    # SenseVoice starts at the same time as the Vietnamese model, which is usually done first.
    hearing = _beside.submit(ears.hear, audio) if ears is not None and use_vi else None
    heard_vi = ''
    if use_vi:
        # First, since SenseVoice takes most Vietnamese for Cantonese. It takes about a third of a
        # second on a Pi, and what it writes for English or Cantonese is never a Vietnamese command.
        heard = heard_vi = vi_ears.transcribe(audio)
        if a := special(heard, 'vi', homehub, t0, where, just_asked):
            return a
        if which and has_words(heard):
            command = vi.answer_which(which, heard, homehub.names, getattr(homehub, 'groups', None))
            if command is not None:
                return send_vietnamese(heard, command, homehub, t0)
        kind = questions.vi_kind(heard) if not which else None
        if kind:
            # "Mấy giờ rồi?", "thời tiết hôm nay thế nào?"
            return answer_question(heard, kind, 'vi', homehub, t0)
        if vi.is_vietnamese(heard, homehub.names, getattr(homehub, 'scenes', homehub.names),
                            getattr(homehub, 'groups', None), asked):
            return answer_vietnamese(heard, homehub, t0, asked)
    # Woken in Vietnamese, or answering a Vietnamese question, and the Vietnamese model heard
    # Vietnamese words, but not a command: answer in Vietnamese ("Xin lỗi, tôi không hiểu"), not in
    # the Cantonese SenseVoice would guess. English, which the Vietnamese model writes without
    # Vietnamese letters ("CROUN CUTION"), goes on as English: "Xin chào" is said before English too.
    in_vietnamese = bool(prefer == 'vi' or which) and vi.has_vietnamese(heard_vi)
    quick = ''
    asked_in = None   # the language of HomeHub's question, while its answer is heard
    missed_in = None  # that language and its reading, when the answer to its question wasn't heard in it
    if ears is not None:
        chinese = chinese_on(ears)
        if _listening.get() and not in_vietnamese and not en_which:
            # An answer to HomeHub's own question ("Which speaker?"): read first in the language it was said
            # in, as SenseVoice tells it, not the question's. Asked in Mandarin, 廚房 said in Cantonese was
            # heard as 请方爸爸 and nothing played (2026-12-03). The label isn't final, though: asked in
            # Cantonese, 廚房 was labelled Mandarin and heard as 解风 (2026-12-04), so the other language is
            # tried too (answer_chinese). The second pass waits for the label, about a second more.
            lang, quick = hearing.result() if hearing is not None else ears.hear(audio)
            if lang in chinese:
                asked_in, prefer = (prefer if prefer in chinese else None), None
            second_lang = lang if lang in chinese else prefer if prefer in chinese else chinese[0]
            second = _second.submit(heard_again, ears, audio, second_lang)
        else:
            # The second pass starts straight away, set to the language a hint gives, or the first that's on.
            first = second_lang = prefer if prefer in chinese else chinese[0]
            second = _second.submit(heard_again, ears, audio, first) if not in_vietnamese and not en_which else None
            lang, quick = hearing.result() if hearing is not None else ears.hear(audio)
        if lang not in CANTONESE and not in_vietnamese and not en_which and chinese and HAN.search(quick):
            # Chinese characters aren't English, whatever the label: 唱李克勤總有你鼓勵廚房喇叭 after 老友 was labelled
            # English and written '唱.', so it went to Whisper: 19 s, and '早唞, 早唞, …' (2026-12-08). Read as Chinese,
            # the second pass, already under way in the wake word's language, hears the rest.
            log.info('SenseVoice labelled %r %s, but it\'s in Chinese characters, so it\'s read as Chinese', quick, lang)
            lang = prefer if prefer in chinese else second_lang
        if in_vietnamese and lang != 'en':
            # The Vietnamese wake word can fire on Cantonese: 熄阿亮燈 woke "Xin Chào", and the Vietnamese
            # model wrote "XÍCH A LƯỢM TĂNG", no command, so the speaker stayed quiet. When the Vietnamese
            # words aren't a command (they'd have been answered above) and SenseVoice heard Chinese, the same
            # recording is read as Chinese too, with a second pass set to the language, about 2 s more, only
            # then. Understood, it's answered in that language; otherwise in Vietnamese, as before.
            if not which and lang in CANTONESE and not asked:
                way = WAYS[lang if lang in chinese else chinese[0]]
                r = read_chinese(way, audio, ears, homehub, None, quick, None)
                if r.understood:
                    a = send_chinese(way, r, homehub, t0, where)
                    a.label = lang
                    return a
            return answer_vietnamese(heard_vi, homehub, t0, asked)
        if lang in CANTONESE and not en_which:
            order = tuple(dict.fromkeys(x for x in (prefer, lang, *chinese) if x in chinese))
            for l in order:
                if a := special(quick, l, homehub, t0, where, just_asked):
                    return a
            a = answer_chinese(audio, ears, homehub, t0, asked, quick, second, prefer, lang, where, second_lang, asked_in)
            a.label = lang
            return a
        if _listening.get() and second is not None and prefer in chinese:
            # The answer to HomeHub's own question asked in Cantonese or Mandarin ("邊間房嘅喇叭？"), labelled
            # English: 廚房 said over a noisy kitchen went to Whisper, which took 25 s to write "Thank you for
            # watching" over and over, and the speaker said nothing (2026-12-09). The second pass, already set
            # to the question's language, is read for the answer first.
            r = read_chinese(WAYS[prefer], audio, ears, homehub, asked, '', second)
            if a := send_chinese(WAYS[prefer], r, homehub, t0, where, only_if_taken=True):
                a.label = lang
                return a
            # Not that: SenseVoice's English words are tried as usual (a room said in English), but not Whisper.
            missed_in = (prefer, r)
        if (just_asked or _confirming.get()) and second is not None and prefer in chinese:
            # Straight after a reminder or check-in asked in Cantonese or Mandarin, a short answer can be
            # labelled English: 冇事 to "你冇事吖嘛？" was heard as "We see.", then Whisper's "Bon tì!", and
            # answered in English (2026-12-04). The second pass, already set to the question's language,
            # is read for the answer first. Anything else goes on as English. The same for the yes to
            # 係咪要熄廚房燈？: labelled Japanese ('はら'), it went to Whisper, which never finished (2026-12-04).
            again = second.result()
            if a := special(again, prefer, homehub, t0, where, just_asked):
                a.label = lang
                return a
            if _confirming.get():
                # Not a yes or no to 係咪要熄客廳燈？ either: SenseVoice's English is still tried (a new command said in
                # English), but not Whisper, and a miss is said in the question's language. Whisper took 20 s to
                # write '早晨, 早晨, …' and the speaker said "I heard words, just not ones I know" (2026-12-13).
                missed_in = (prefer, Reading(again, None, None, 2))
    elif in_vietnamese:
        return answer_vietnamese(heard_vi, homehub, t0, asked)
    # English. SenseVoice has already heard the words, in about a second; Whisper takes about ten
    # on a Pi, but knows the home's device names. So try SenseVoice's words first, and ask Whisper
    # only if HomeHub doesn't understand them.
    if quick.strip(' .,!?'):
        quick = completed(turn_fixed(quick), en_which)
        # As heard, then with the device's name spelled as HomeHub knows it ("my office la" → "My office lamp").
        if a := special(quick, 'en', homehub, t0, where, just_asked):
            return a
        for text in dict.fromkeys([quick, closest_name(quick, homehub.names)]):
            first = english(text, homehub, asked, retry=True)
            if first[1] is None or first[1].handled:
                return finish(first, time.monotonic() - t0)
        # What made it slow: Whisper takes several seconds more. The log shows which words weren't enough.
        if missed_in is None:
            log.info('SenseVoice heard %r, which HomeHub didn\'t take, so Whisper listens too', quick)
    if missed_in is not None:
        # The answer to a question asked in Cantonese or Mandarin, heard in neither it nor English: missed in
        # the question's language at once, not after Whisper's ten seconds or more over the noise.
        lang_asked, r = missed_in
        log.info('The answer to a question in %s wasn\'t heard in it (%r) nor in English (%r), so Whisper isn\'t asked', lang_asked, r.text, quick)
        return Answer(r.text or quick, WAYS[lang_asked].not_understood, False, time.monotonic() - t0, lang=lang_asked, passes=r.passes)
    woken_in = miss_language(_woken.get())
    if woken_in in ('yue', 'zh') and not en_which:
        # Woken by 老友記: SenseVoice has read the words both ways, Chinese and English, and neither was a command.
        # Whisper isn't asked: it took 9 s to write "See you." for a cut-off command labelled English ('6.'), and
        # the speaker seemed to ignore it (2026-12-14). "Didn't understand" at once, in the wake word's language,
        # and the speaker listens again.
        log.info('SenseVoice heard %r after %s, not a command, so Whisper isn\'t asked', quick, _woken.get())
        return Answer(quick, msg.say('voice.not_understood', woken_in), False, time.monotonic() - t0, lang=woken_in)
    text = listener.transcribe(audio, homehub.names)
    if looped(text):
        # Over near silence Whisper can write one phrase again and again until its limit: '早晨, 早晨, …' nine
        # times after 老友記 (2026-12-13), "Thank you for watching" (2026-12-09). Nothing was said to it.
        log.info('Whisper wrote %r, one phrase over and over: taken as nothing heard', text[:60])
        text = ''
    if not text.strip(' .,!?'):
        return Answer('', msg.say('voice.not_understood', 'en'), False, time.monotonic() - t0)
    if quick.strip(' .,!?') and bare_name(text, homehub.names) and not same_talk(quick, text):
        # Whisper is given the home's names to spell them right, and over a TV or near silence it can
        # write one of them, alone, that nobody said: "Good night." for SenseVoice's "The first super computer
        # you get all this on cell phone.", and the Good night scene ran (Voice PE, 2026-11-27).
        log.info('Whisper heard %r, nothing like SenseVoice\'s %r, so it isn\'t taken', text, quick)
        return finish(first, time.monotonic() - t0)
    if a := special(text, 'en', homehub, t0, where, just_asked):
        return a
    return finish(english(completed(text, en_which), homehub, asked), time.monotonic() - t0)


def looped(text: str) -> bool:
    """Whether `text` is one word or phrase said four or more times and nothing else: Whisper over near silence."""
    words = [w.lower() for w in re.split(r'[\s,，。.!！?？、]+', text) if w]
    phrases = [p.strip().lower() for p in re.split(r'[,，。.!！?？、]+', text) if p.strip()]
    return (len(words) >= 4 and len(set(words)) == 1) or (len(phrases) >= 4 and len(set(phrases)) == 1)


def bare_name(text: str, names: list[str]) -> bool:
    """Whether Whisper wrote only one of the names it was given, with nothing else: "Good night."."""
    plain = text.strip(' .,!?').lower()
    return any(plain == n.strip(' .,!?').lower() for n in names)


# Words too common to show two hearings were of the same talk.
COMMON_WORDS = {'the', 'and', 'you', 'for', 'this', 'that', 'with', 'what', 'are', 'was', 'but', 'have', 'not', 'all', 'can', 'get',
                'it', 'is', 'to', 'in', 'of', 'on', 'an', 'at', 'be', 'so', 'do', 'we', 'he', 'me', 'my', 'a', 'i'}


def same_talk(quick: str, whisper: str) -> bool:
    """Whether Whisper's words share at least one with SenseVoice's, as two hearings of the same speech
    do however each misspells it ("Purn along the kitchen last" and "And on the kitchen last"). Two-letter
    words count too: "No." shares nothing with "Good night.", which Whisper wrote over a TV, and the scene
    ran and armed the alarm (2026-12-04)."""
    def words(s: str) -> list[str]:
        return [w for w in re.findall(r"[a-z']+", s.lower()) if len(w) >= 2 and w not in COMMON_WORDS]
    theirs = words(quick)
    if not theirs:
        return True   # SenseVoice made out too little to say ("On.")
    return any(difflib.SequenceMatcher(None, w, q).ratio() >= 0.75 for w in words(whisper) for q in theirs)


def which_asked(sent: str) -> tuple[str, str | None]:
    """For a command whose name fits several devices: the question to ask ("Which light?"), and
    what to remember for the answer. None when the command can't be read back."""
    m = SWITCH.match(sent)
    if not m:
        return 'Which one?', None
    name = m.group(2)
    how_long = FOR_HOW_LONG.search(name)
    name = FOR_HOW_LONG.sub('', name).strip()
    last = name.split()[-1].lower() if name.split() else ''
    kind = last[:-1] if last.endswith('s') and not last.endswith('ss') else last
    question = f'Which {kind}?' if kind.isalpha() and kind not in ('them', 'it', 'all', 'everything') else 'Which one?'
    return question, f'{EN_WHICH_PREFIX}{m.group(1).lower()}|{how_long.group(0) if how_long else ""}'


def completed(text: str, en_which: str | None) -> str:
    """The answer to "Which light?" ("the kitchen") made the command first asked for
    ("turn on the kitchen for 10 minutes"). A whole command again is taken as it is."""
    if not en_which or SWITCH.match(text):
        return text
    verb, _, how_long = en_which[len(EN_WHICH_PREFIX):].partition('|')
    return f'{verb} {text.strip(" .,!?")}{how_long}'


# SenseVoice's "turn", cut short or misheard, before "on" or "off": "Tn on kitchen light." sent the command
# to Whisper, 14 s more on the Pi (2026-11-28). Only before on or off, so "ten" or "tan" elsewhere stay.
MISHEARD_TURN = re.compile(r'^(\s*(?:please\s+)?)(?:tn|tun|tum|tan|ten|tern|torn|turnt|tur|ton)(?=\s+(?:on|off)\b)', re.I)


def turn_fixed(text: str) -> str:
    """SenseVoice's English with a misheard "turn" at the start put right."""
    return MISHEARD_TURN.sub(lambda m: f'{m.group(1)}Turn', text, count=1)


# "Turn on my office la.": a verb, then a name.
SWITCH = re.compile(r'^\s*(?:please\s+)?((?:turn|switch)\s+(?:on|off))\b[\s,]*(.+?)[\s.,!?]*$', re.I)
# How alike a heard name and a real one must be, from 0 to 1, and how far ahead of the next-best name.
NAME_MATCH = 0.75
NAME_MARGIN = 0.05


def closest_name(text: str, names: list[str]) -> str:
    """The command with its device name replaced by the closest English name HomeHub knows, if one is
    clearly closest. SenseVoice doesn't know the home's names the way Whisper does, so it gets them
    nearly right: "office la" for "office lamp". Otherwise the text as it was."""
    m = SWITCH.match(text)
    if not m:
        return text
    key = lambda s: re.sub(r"^(my|the)\s+|['’]s\b", '', s.lower().strip())  # noqa: E731
    # "… office land for 5 minutes": the name is matched without how long, which is kept.
    how_long = FOR_HOW_LONG.search(m.group(2))
    said = key(FOR_HOW_LONG.sub('', m.group(2)))
    scored = sorted(((difflib.SequenceMatcher(None, said, key(n)).ratio(), n) for n in set(names) if n.isascii()), reverse=True)
    if not scored or scored[0][0] < NAME_MATCH or (len(scored) > 1 and scored[0][0] - scored[1][0] < NAME_MARGIN):
        return text
    return f'{m.group(1)} {scored[0][1]}' + (how_long.group(0).rstrip(' .,!?') if how_long else '')


def english(text: str, homehub: Commander, asked: str | None, retry: bool = False) -> tuple[str, CommandResult | None, float]:
    """Sends English words to HomeHub: what was heard, HomeHub's result (None if it can't be reached), and how long it took."""
    # "On" alone, answering "on or off?" about a device.
    reply_to = ON_OR_OFF.match(text) if asked else None
    verb = _confirm_verb.get()
    # "Should I turn on Kitchen Thermostat, Kitchen ceiling lights and Kitchen counter lights for 30
    # minutes?" "Just the kitchen lights for 30 minutes." (Voice PE, 2026-11-27): a new command, with
    # the question's verb.
    only = ONLY.match(text) if verb and not reply_to else None
    send = f'turn {reply_to.group(1).lower()} {asked}' if reply_to else f'turn {verb} {only.group(1)}' if only else text
    heard = f'{text} → {send}' if reply_to or only else text
    t = time.monotonic()
    try:
        return heard, to_homehub(homehub, send, 'en', retry), time.monotonic() - t
    except HomeHubError as e:
        log.warning('%s', e)
        return heard, None, time.monotonic() - t


def finish(sent: tuple[str, CommandResult | None, float], total_s: float) -> Answer:
    heard, res, homehub_s = sent
    if res is None:
        return Answer(heard, msg.say('voice.no_homehub', 'en'), False, total_s - homehub_s, homehub_s)
    if res.say:
        return Answer(heard, res.say, res.confirm_id is None, total_s - homehub_s, homehub_s, lang=res.say_lang or 'en',
                      asked=asked_of(res))
    if SEVERAL.match(res.response or ''):
        # "Turn on the lights" fits several: ask which, rather than read out every light's name.
        question, follow_up = which_asked(heard.split(' → ')[-1])
        return Answer(heard, question, False, total_s - homehub_s, homehub_s, asked=follow_up)
    return Answer(heard, res.response or msg.say('voice.not_understood', 'en'), res.handled, total_s - homehub_s, homehub_s)


# How sure a Cantonese command read from SenseVoice's first pass must be to skip the second, from 0 to 1.
# The first pass tells the language; the second, set to Cantonese, hears the words better but takes a
# second or two more on a Pi. Most commands are already clear the first time.
SURE = 0.9


@dataclass(frozen=True)
class Chinese:
    """How one Chinese language is read and answered."""
    lang: str
    parse: Callable
    has_verb: Callable[[str], bool]   # starts with an on or off word: a command, if not one understood
    kind: Callable                 # which question it asks, if one
    verb_alone: Callable
    reply: Callable
    unread: Callable[[str], str]   # a command it couldn't read, as sent to HomeHub to be listed
    short: Callable | None = None   # the short reply to a command done, if the voice is slow

    # From HomeHub's message catalog (messages.py), which HomeHub can update.
    @property
    def not_understood(self) -> str:
        return msg.say('voice.not_understood', self.lang)

    @property
    def no_homehub(self) -> str:
        return msg.say('voice.no_homehub', self.lang)


WAYS = {
    'yue': Chinese('yue', yue.parse, lambda t: yue.read_verb(yue.syllables(t))[0] is not None, questions.yue_kind, yue.verb_alone, yue.reply, yue.traditional,
                   yue.short),
    'zh': Chinese('zh', zh.parse, lambda t: zh.read_verb(zh.syllables(t))[0] is not None, questions.zh_kind, zh.verb_alone, zh.reply, zh.plain,
                  ),
}


def chinese_on(ears: CantoneseEars) -> tuple[str, ...]:
    on = getattr(ears, 'chinese', None)
    return tuple(on) if isinstance(on, (tuple, list)) and on else ('yue',)


def heard_again(ears: CantoneseEars, audio: bytes, lang: str) -> str:
    """SenseVoice's second pass, set to `lang`."""
    return ears.transcribe(audio) if lang == chinese_on(ears)[0] else ears.transcribe(audio, lang)


@dataclass
class Reading:
    text: str
    command: yue.Command | None
    kind: str | None   # a question instead: 'time', 'today', ...
    passes: int
    several: tuple = ()   # two to four devices in one Cantonese command, each a yue.Command

    @property
    def understood(self) -> bool:
        return self.kind is not None or bool(self.several) or (self.command is not None and self.command.action != 'ask')


def read_chinese(way: Chinese, audio: bytes, ears: CantoneseEars, homehub: Commander, asked: str | None,
                 quick: str, second: Future | None) -> Reading:
    """What a Cantonese or Mandarin command says, from SenseVoice's first pass if that's clear,
    otherwise from a second pass set to the language."""
    scenes = getattr(homehub, 'scenes', homehub.names)
    kind = way.kind(quick)
    if kind:
        # 幾點呀？ 今日天氣點？ 现在几点？
        return Reading(quick, None, kind, 1)
    groups = getattr(homehub, 'groups', None)
    command = way.parse(quick, homehub.names, scenes, groups) if quick else None
    passes = 1
    if command is not None and command.action in ('on', 'off', 'scene') and command.score >= SURE:
        text = quick
    else:
        # Not sure, or a name alone, or an answer to a question: listen again, set to the language.
        text, passes = (second.result() if second is not None else heard_again(ears, audio, way.lang)), 2
        if k := special_kind(text, way.lang, homehub):
            return Reading(text, None, k, 2)
        command = way.parse(text, homehub.names, scenes, groups)
        kind = way.kind(text) if command is None else None
        if kind:
            return Reading(text, None, kind, 2)
    # 開 or 熄 alone, answering "你想開定熄廚房燈？"; 开 or 关, answering "你要打开还是关掉厨房灯？".
    if asked and (command is None or command.action == 'ask'):
        verb = way.verb_alone(text)
        if verb:
            command = yue.Command(verb, asked, 1.0)
    # 開客廳房男人燈女人燈十五分鐘: two lamps in one command, each read by sound, a room said once for both.
    if way.lang == 'yue' and not asked and (command is None or command.action == 'ask'):
        for t in dict.fromkeys(x for x in (text, quick) if x):
            if several := yue.parse_several(t, homehub.names, groups):
                return Reading(t, None, None, passes, tuple(several))
    return Reading(text, command, None, passes)


def send_chinese(way: Chinese, r: Reading, homehub: Commander, t0: float, where: str = '',
                 only_if_taken: bool = False) -> Answer | None:
    """only_if_taken: None instead of "didn't understand" when HomeHub didn't take it, so another
    reading can be tried."""
    if r.kind in (sos.RAISE, sos.CANCEL, ask.YES, ask.NO, CONFIRMED):
        a = special(r.text, way.lang, homehub, t0, where)
        return a or Answer(r.text, way.not_understood, False, time.monotonic() - t0, lang=way.lang, passes=r.passes)
    if r.kind:
        return answer_question(r.text, r.kind, way.lang, homehub, t0, passes=r.passes)
    text, command, passes = r.text, r.command, r.passes
    t1 = time.monotonic()
    if r.several:
        return send_several(way, r, homehub, t0, t1)
    if not text.strip(' 。，.,!?！？'):
        return None if only_if_taken else Answer('', way.not_understood, False, t1 - t0, lang=way.lang, passes=passes)
    # A name alone switches nothing: HomeHub can't know whether on or off was meant. Answering HomeHub's
    # question (廚房, to "邊個喇叭？"), it's sent as heard.
    if command is not None and command.action == 'ask' and _listening.get():
        command = None
    act = command if command and command.action != 'ask' else None
    heard = f'{text} → {act.homehub_text}' if act else text
    if command is not None and command.action == 'ask' and (res := ask_on_or_off(homehub, command.name, way.lang)):
        return asked_back(f'{text} → {command.name}?', res, t0, t1, passes)
    try:
        # Unread commands go to HomeHub too, as heard, so they're listed with the commands it missed.
        res = to_homehub(homehub, act.homehub_text if act else way.unread(text), way.lang, may_ask=command is None,
                         spoken=spoken_of(act))
    except HomeHubError as e:
        log.warning('%s', e)
        return Answer(heard, way.no_homehub, False, t1 - t0, time.monotonic() - t1, lang=way.lang, passes=passes)
    if a := asked_back(heard, res, t0, t1, passes):
        # HomeHub's own words for a command done: the short reply still goes first while a slow voice makes it.
        if act and way.short and res.confirm_id is None:
            a.short = way.short(act, res.handled, res.response, res.failed, full=res.say)
        return a
    if only_if_taken and not res.handled:
        return None
    reply = way.reply(command, res.handled, res.response, res.failed)
    short = way.short(act, res.handled, res.response, res.failed) if way.short and act else None
    return Answer(heard, reply, bool(act) and res.handled, t1 - t0, time.monotonic() - t1, lang=way.lang,
                  asked=command.name if command and command.action == 'ask' else None, passes=passes, short=short)


def send_several(way: Chinese, r: Reading, homehub: Commander, t0: float, t1: float) -> Answer:
    """Each device in a command that names several, sent as its own command; one reply for them all:
    開咗客廳男人燈同客廳女人燈，十五分鐘後熄。"""
    done: list[str] = []
    failed: list[str] = []
    for c in r.several:
        try:
            res = to_homehub(homehub, c.homehub_text, way.lang, may_ask=False, spoken=spoken_of(c))
        except HomeHubError as e:
            log.warning('%s', e)
            return Answer(r.text, way.no_homehub, False, t1 - t0, time.monotonic() - t1, lang=way.lang, passes=r.passes)
        (done if res.handled else failed).append(c.name)
    first = r.several[0]
    together = yue.Command(first.action, yue.joined([c.name for c in r.several]), first.score, first.minutes)
    handled = bool(done)
    heard = f'{r.text} → ' + ' + '.join(c.homehub_text for c in r.several)
    reply = way.reply(together, handled, '', failed)
    short = way.short(together, handled, '', failed) if way.short else None
    return Answer(heard, reply, handled, t1 - t0, time.monotonic() - t1, lang=way.lang, passes=r.passes, short=short)


def answer_cantonese(audio: bytes, ears: CantoneseEars, homehub: Commander, t0: float, asked: str | None = None,
                     quick: str = '', second: Future | None = None) -> Answer:
    return send_chinese(WAYS['yue'], read_chinese(WAYS['yue'], audio, ears, homehub, asked, quick, second), homehub, t0)


def answer_chinese(audio: bytes, ears: CantoneseEars, homehub: Commander, t0: float, asked: str | None,
                   quick: str, second: Future | None, prefer: str | None, label: str = '', where: str = '',
                   second_lang: str | None = None, asked_in: str | None = None) -> Answer:
    """Cantonese or Mandarin. With one of them on, or a hint (the wake word, or the question being
    answered), that one. With both on and no hint, SenseVoice's label (`label`) and the words decide:
    a first pass that's clearly a command in one language, and not as clearly in the other, is that
    language. 打开厨房灯 reads as well in both, since 打开 is said in both, so then the label decides.
    Otherwise the labelled language is read first, with a second pass, and the other if it misses.
    second: the second pass already started, set to second_lang (the first language that's on if not
    given). asked_in: the language of HomeHub's question, while its answer is heard."""
    chinese = chinese_on(ears)
    # The early second pass, for the language it was set to; another is heard when it's read.
    pass_for = lambda lang: second if lang == (second_lang or chinese[0]) else None  # noqa: E731
    if len(chinese) == 1 or prefer in chinese:
        way = WAYS[prefer if prefer in chinese else chinese[0]]
        return send_chinese(way, read_chinese(way, audio, ears, homehub, asked, quick, pass_for(way.lang)), homehub, t0, where)
    order = ['zh', 'yue'] if label == 'zh' else ['yue', 'zh']
    if _listening.get():
        # An answer to HomeHub's question, such as a room for "Which speaker?": HomeHub knows which words
        # answer it, and keeps the question until one does. So the labelled language is sent first, and the
        # other if HomeHub didn't take it. Neither: "didn't understand" in the question's language.
        readings = []
        for lang in order:
            r = read_chinese(WAYS[lang], audio, ears, homehub, asked, quick, pass_for(lang))
            readings.append((lang, r))
            if any(r.text == seen.text for _, seen in readings[:-1]):
                continue
            if a := send_chinese(WAYS[lang], r, homehub, t0, where, only_if_taken=True):
                return a
        lang, r = next(((l, x) for l, x in readings if l == asked_in), readings[0])
        return Answer(r.text, WAYS[lang].not_understood, False, time.monotonic() - t0, lang=lang, passes=r.passes)
    if quick:
        scenes = getattr(homehub, 'scenes', homehub.names)
        sure = [(c.score, -order.index(lang), lang, c) for lang in order
                if (c := WAYS[lang].parse(quick, homehub.names, scenes, getattr(homehub, 'groups', None))) is not None and c.action != 'ask' and c.score >= SURE]
        if sure:
            _, _, lang, command = max(sure, key=lambda x: (x[0], x[1]))
            return send_chinese(WAYS[lang], Reading(quick, command, None, 1), homehub, t0, where)
    first = read_chinese(WAYS[order[0]], audio, ears, homehub, asked, quick, pass_for(order[0]))
    if first.understood or (first.command is not None and first.command.action == 'ask'):
        return send_chinese(WAYS[order[0]], first, homehub, t0, where)
    other = read_chinese(WAYS[order[1]], audio, ears, homehub, asked, quick, pass_for(order[1]))
    if other.understood:
        return send_chinese(WAYS[order[1]], other, homehub, t0, where)
    # Neither understood it. The reading with an on or off word in it is more likely the language
    # spoken, and its words more use in the list of missed commands: 關主人房燈 heard as Cantonese,
    # not 换检防单 heard as Mandarin. The label decides if both or neither have one.
    if WAYS[order[1]].has_verb(other.text) and not WAYS[order[0]].has_verb(first.text):
        lang, reading = order[1], other
    else:
        lang, reading = order[0], first
    a = send_chinese(WAYS[lang], reading, homehub, t0, where)
    a.unsure = True
    return a


def fewer(text: str) -> bool:
    """"No, only the desk lamp": not a no, but fewer of what the question named."""
    return bool(_confirm_verb.get() and ONLY.match(text))


# special_kind's answer for a yes or no to HomeHub's "Turn on …?".
CONFIRMED = 'confirmed'


def special_kind(text: str, lang: str, homehub: Commander) -> str | None:
    """A call for help or "cancel" (sos), or, while a reminder is waiting for one, a yes or no (ask)."""
    if _confirming.get() and not fewer(text) and confirm.loose_kind(text, lang, _confirm_verb.get()):
        return CONFIRMED
    return sos.kind(text, lang) or (ask.any_kind(text, lang, homehub) if getattr(homehub, 'asking', None) else None)


def special(text: str, lang: str, homehub: Commander, t0: float, where: str, just_asked: bool = False) -> Answer | None:
    """Said to the speaker rather than a command: a call for help, "cancel" after one, or the answer
    to a reminder's "done yet?". None for anything else, which goes on as usual."""
    k = sos.kind(text, lang)
    if k and (a := answer_sos(k, text, lang, homehub, t0, where)):
        return a
    # "Yes" just after HomeHub asked "Turn on …?": that question, before any reminder's.
    confirming = _confirming.get()
    if confirming and not fewer(text) and (k := confirm.loose_kind(text, lang, _confirm_verb.get())):
        t1 = time.monotonic()
        r = confirm.run(k, confirming, lang, homehub, text)
        if r is None:
            return Answer(f'{text} → {k}', msg.say('voice.no_homehub', lang),
                          False, t1 - t0, time.monotonic() - t1, lang=lang)
        # Answered: a second pass of the same words mustn't answer it again.
        _confirming.set(None)
        # A yes to 係咪要開客廳女人燈？: 好，開咗 straight away while the whole reply is made, as for a command done.
        # It was 等一等, then two sentences over 25 s, and 老友記 said meanwhile didn't wake it (2026-12-14).
        verb = _confirm_verb.get()
        quick = (msg.say(f'voice.short.{verb}', r.lang) if r.handled and k == 'yes' and verb in ('on', 'off')
                 and r.lang in ('yue',) else None)
        return Answer(f'{text} → {k}', r.reply, r.handled, t1 - t0, r.homehub_s, lang=r.lang, short=quick)
    # Today's well-being question, heard on the speaker that asked it: a short answer is sent to HomeHub, which reads
    # it ("三杯", "trứng", "not me"). Not an answer: it goes on as usual (a command said meanwhile still works). Never
    # while a check-in's "are you OK?" waits: that's about someone's safety, and its answer comes first.
    kinds = ask.kinds_waiting(homehub) if getattr(homehub, 'asking', None) else []
    waiting_wb = ask.wellbeing_waiting(homehub, _where.get()) if getattr(homehub, 'asking', None) and ask.CHECKIN not in kinds else []
    if waiting_wb and ask.short_answer(text) and hasattr(homehub, 'answer_wellbeing'):
        t1 = time.monotonic()
        r = ask.run_wellbeing(text, lang, homehub, waiting_wb, _where.get())
        if r:
            return Answer(f'{text} → {ask.WELLBEING}', r.reply, True, t1 - t0, r.homehub_s, lang=lang)
    # A check-in's "are you OK?" before a reminder's "done yet?": "好" answers the check-in.
    for what in ask.kinds_waiting(homehub):
        waiting = ask.waiting(homehub, None, what)
        if waiting and (k := (ask.loose_kind if just_asked else ask.kind)(text, lang, what)):
            t1 = time.monotonic()
            r = ask.run(k, lang, homehub, waiting, what)
            if r:
                return Answer(f'{text} → {what} {k}', r.reply, True, t1 - t0, r.homehub_s, lang=lang)
    return None


def answer_sos(k: str, heard: str, lang: str, homehub: Commander, t0: float, where: str) -> Answer | None:
    """A call for help, or "cancel" after one: HomeHub tells the family. None for a "cancel" with
    nothing to cancel, so it's heard as usual."""
    t1 = time.monotonic()
    r = sos.run(k, heard, lang, homehub, where)
    if r is None:
        return None
    return Answer(f'{heard} → SOS {k}', r.reply, r.handled, t1 - t0, r.homehub_s, lang=lang,
                  asked=sos.ASKED if r.listen else None)


def answer_question(heard: str, kind: str, lang: str, homehub: Commander, t0: float, passes: int = 0) -> Answer:
    """The time, the date or the weather, asked in Vietnamese, Cantonese or Mandarin: HomeHub is asked in
    English, and its numbers are said in the language that was spoken."""
    t1 = time.monotonic()
    send = questions.ENGLISH[kind]
    try:
        # What was heard goes too, so HomeHub's Claude (when chosen) can find a city or a follow-up in it
        # and answer in words of its own. A HomeHub that can't ask is sent the question alone, as before.
        res = homehub.command(send, lang=lang, heard=heard) if getattr(homehub, 'can_ask', False) is True else homehub.command(send)
    except HomeHubError as e:
        log.warning('%s', e)
        return Answer(heard, msg.say('voice.no_homehub', lang), False, t1 - t0,
                      time.monotonic() - t1, lang=lang, passes=passes)
    if res.handled and res.say:
        return Answer(f'{heard} → {send}', res.say, True, t1 - t0, time.monotonic() - t1,
                      lang=res.say_lang or lang, passes=passes)
    say = {'vi': questions.vi_reply, 'zh': questions.zh_reply}.get(lang, questions.yue_reply)
    reply = say(kind, res.info if res.handled else None)
    return Answer(f'{heard} → {send}', reply, res.handled and res.info is not None, t1 - t0,
                  time.monotonic() - t1, lang=lang, passes=passes)


def has_words(text: str) -> bool:
    return bool(text.strip(' .,!?'))


def answer_vietnamese(text: str, homehub: Commander, t0: float, asked: str | None = None) -> Answer:
    scenes = getattr(homehub, 'scenes', homehub.names)
    command = vi.parse(text, homehub.names, scenes, getattr(homehub, 'groups', None))
    # "Bật" or "tắt" alone, answering "Bật hay tắt đèn bếp?".
    if asked and (command is None or command.action == 'ask'):
        verb = vi.verb_alone(text)
        if verb:
            command = vi.Command(verb, asked, 1.0, verb='bật' if verb == 'on' else 'tắt')
    return send_vietnamese(text, command, homehub, t0)


def send_vietnamese(text: str, command: vi.Command | None, homehub: Commander, t0: float) -> Answer:
    t1 = time.monotonic()
    if command is not None and command.action == 'which':
        # "Mở đèn" said to a speaker whose room is set: that room's lights (2026-12-06: "mở đèn bếp" heard as "mở đèn").
        if vi.plain(command.name or '') == 'den' and (where := _speaker(homehub)):
            action = 'on' if command.verb in vi.ON_VERBS else 'off'
            try:
                res = homehub.command(f'turn {action} lights', lang='vi', spoken={'name': 'đèn', 'action': action, 'verb': command.verb,
                                      **({'minutes': command.minutes} if command.minutes else {})}, room_only=True, **where)
            except HomeHubError as e:
                log.warning('%s', e)
                res = None
            if res is not None and res.handled:
                said = res.say or vi.reply(vi.Command(action, 'đèn', 1.0, command.minutes, command.verb), True, res.response, res.failed)
                return Answer(f'{text} → {action} the room\'s lights', said, True, t1 - t0, time.monotonic() - t1, lang='vi')
        # "Bật đèn": the name was lost. Ask which, and listen for it.
        return Answer(text, vi.reply(command, False, '', []), False, t1 - t0, lang='vi', asked=vi.which_asked(command))
    # A name alone switches nothing: HomeHub can't know whether on or off was meant. Answering HomeHub's
    # question ("phòng bếp", to "Loa nào?"), it's sent as heard.
    if command is not None and command.action == 'ask' and _listening.get():
        command = None
    act = command if command and command.action != 'ask' else None
    heard = f'{text} → {act.homehub_text}' if act else text
    if command is not None and command.action == 'ask':
        if res := ask_on_or_off(homehub, command.name, 'vi'):
            return asked_back(f'{text} → {command.name}?', res, t0, t1)
        return Answer(heard, vi.reply(command, False, '', []), False, t1 - t0, lang='vi', asked=command.name)
    try:
        # Unread commands go to HomeHub too, as heard, so they're listed with the commands it missed.
        res = to_homehub(homehub, act.homehub_text if act else ' '.join(vi.words(text)), 'vi', may_ask=command is None,
                         spoken=spoken_of(act))
    except HomeHubError as e:
        log.warning('%s', e)
        return Answer(heard, msg.say('voice.no_homehub', 'vi'), False, t1 - t0, time.monotonic() - t1, lang='vi')
    if a := asked_back(heard, res, t0, t1):
        return a
    reply = vi.reply(command, res.handled, res.response, res.failed)
    return Answer(heard, reply, bool(act) and res.handled, t1 - t0, time.monotonic() - t1, lang='vi')
