"""Connections to ESPHome voice speakers (Home Assistant Voice, Ava on a tablet, ...)."""
from __future__ import annotations

import asyncio
import functools
import logging
import re
import socket
import time
from dataclasses import dataclass, field
from typing import Callable

import aioesphomeapi as api
from aioesphomeapi.model import VoiceAssistantEventType as E
from aioesphomeapi.model import VoiceAssistantFeature

from . import confirm
from . import messages as msg
from .chatter import command_over_noise, english_talk
from .config import Speaker
from .endpoint import BYTES_PER_SECOND, MAX_S, Endpointer, loudness, new_endpointer
from .pipeline import LISTEN, Answer, wake_language

log = logging.getLogger('homehub-voice')

ESPHOME_SERVICE = '_esphomelib._tcp.local.'


def maybe_speaker(name: str) -> bool:
    """Whether an ESPHome device announced on the network may be a speaker. HomeHub's wave sensors
    (homehub-wave-xxxxxx) and Bluetooth relays (homehub-ble-relay-xxxxxx, scale.py) are ESPHome too, but have
    nothing to listen with: a wave sensor was asked for its encryption key as though it were a speaker (2026-12-08)."""
    return not name.lower().startswith(('homehub-wave', 'homehub-ble-relay'))
# How long an "on or off?" question waits for its answer, from when it was asked.
FOLLOW_UP_S = 15.0
# Speakers that wake within this long of each other heard the same person say the wake word.
SAME_WAKE_S = 1.0
# How long a speaker that has finished listening waits for another that heard the same command.
WAIT_FOR_OTHERS_S = 2.0


@dataclass(eq=False)
class Run:
    n: int
    conversation: str
    listen: Endpointer = field(default_factory=new_endpointer)
    ended: asyncio.Event = field(default_factory=asyncio.Event)
    started: float = field(default_factory=time.monotonic)
    # Which speaker heard it, by address: two speakers can have the same name.
    speaker: str = ''
    # Cancelled by the speaker, so it can't be the one to answer.
    dropped: bool = False
    # The wake word the speaker heard, as it names it; empty when it listens again after a question.
    wake: str = ''
    # Woken by a reply heard back (OneAnswers.echo): ends at once, unanswered.
    echo: bool = False
    # Listening for the answer to its own question, or a second try: no wake word was said, though the
    # Voice PE names the last one.
    answering: bool = False
    # Part of a wake word recording session (wake_recordings.py): kept, never answered.
    recording: bool = False
    # The speaker's second channel, the one its wake word engine listens to, while recording.
    wake_audio: bytearray = field(default_factory=bytearray)

    @property
    def tag(self) -> str:
        """For the log: the wake word, or that it's listening again without one."""
        if self.recording:
            return 'recording'
        return 'listening again' if self.answering else (self.wake or 'no wake word')

    def volume(self) -> float:
        return loudness(bytes(self.listen.audio)) if self.listen.spoke else 0.0


# Talk heard right up to the longest a command can be, nearly all of it voiced, is background talk.
# A command is a second or two of speech; a TV that woke the speaker fills all eight seconds.
BACKGROUND_VOICED = 0.75


def background_talk(seconds: float, voiced: float, heard: str = '') -> bool:
    """Whether eight seconds of sound that never stopped was the room talking, not someone talking
    to the speaker. Unless only a few words were made out of it and they have something of a
    command in them ("BẬT ĐÈN VU"): that's someone speaking over a TV, a fan or a conversation."""
    if seconds < MAX_S - 0.25 or voiced < BACKGROUND_VOICED * seconds:
        return False
    return not command_over_noise(heard)


# A command is at least half a second of speech, and louder than this at its loudest. Less, and the
# speaker woke to a quiet room: the TV's "Okay Nabu" and then a pause.
NEAR_SILENCE_VOICED_S = 0.5
NEAR_SILENCE_PEAK = 0.03


def near_silence(voiced: float, peak: float) -> bool:
    return voiced < NEAR_SILENCE_VOICED_S and peak < NEAR_SILENCE_PEAK


# How long a speaker may take to turn its microphone off after being told the speech has ended.
MIC_STOP_S = 0.5

# The longest a command's answer, and then its first spoken sentence, may take before the run is ended
# with an error. Recognising English takes about ten seconds on a Pi and HomeHub gives up after fifteen,
# so a real answer is well inside this. Past it, something is stuck, and a Voice PE left waiting spins
# its lights for ever (唱總有你鼓勵李克勤廚房喇叭, 2026-12-03): the error ends it with the speaker's error
# sound, so it listens for the wake word again. The stuck work is left to finish on its own.
STUCK_S = 45.0


class Stuck(Exception):
    """A step of a run that took longer than STUCK_S."""

# A reminder waits this long for a command being answered to finish, then is said anyway.
ANNOUNCE_WAIT_S = 20.0
# How long a speaker has to say a reminder.
ANNOUNCE_TIMEOUT_S = 60.0
# Between the first sentence of a reply and the next: the speaker starts playing a moment after the run
# ends, and an announcement sent while it still plays would cut it off.
NEXT_SENTENCE_GAP_S = 0.8
# Once it has finished a sentence, a breath before the next; and the longest to wait past its expected end.
QUIET_GAP_S = 0.3
REST_WAIT_S = 6.0
# How long after the expected end to wait for a speaker that hasn't started yet.
START_WAIT_S = 2.5


def sentences(text: str) -> list[str]:
    """A reply in sentences, each with its full stop: 開咗書房燈。 下次我會記得「書房屋燈」。 is two."""
    # An English full stop ends a sentence before a space, not in 72.5 or "Dr.Who".
    parts = [p.strip() for p in re.findall(r'(?:[^。！？!?.]|\.(?=\S))+(?:[。！？!?」"”]|\.(?!\S))*|[。！？!?.」"”]+', text)]
    out: list[str] = []
    for p in parts:
        if not p:
            continue
        if out and len(p.strip('。！？!?.」"” ')) < 2:   # a stray full stop or a word: kept with the one before
            out[-1] += p
        else:
            out.append(p)
    return out or [text]


def first_words(speak, reply: str, short: str | None, lang: str, may_split: bool) -> tuple[str, list[str], bool]:
    """What to say straight away, the sentences to say after it, and whether the whole reply should be
    made meanwhile for next time. A reply that's ready (a quick voice, or said before) is said whole.
    Otherwise a short reply that says the same (好，開咗。) if there is one and it's ready. Otherwise, if the
    speaker can be told to say more after its run: the first sentence if it's ready, then the rest one at a
    time; or 等一等。 at once, then the whole reply as it's made, so nobody waits in silence for a reply said
    for the first time, such as which doors are open (2026-12-13)."""
    ready = getattr(speak, 'ready', None)
    if ready is None or ready(reply, lang):
        return reply, [], False
    if short and ready(short, lang):
        return short, [], True
    parts = sentences(reply)
    if may_split:
        if len(parts) > 1 and ready(parts[0], lang):
            return parts[0], parts[1:], False
        wait = msg.say('voice.one_moment', lang)
        if ready(wait, lang):
            return wait, parts or [reply], False
        if len(parts) > 1:
            return parts[0], parts[1:], False
    return reply, [], False

# Its own reply, heard back, isn't a command: only in a run that started while it was still being said
# or within this long of its end. Someone who says the wake word later and repeats its words is answered:
# "TẮT ĐÈN" after "Tắt đèn nào?", 20 s later, was taken for the reply heard back (2026-12-04).
ECHO_S = 5.0
# How long after a speaker last spoke that replies are still not made ahead (Speakers.busy).
QUIET_AFTER_S = 20.0


def own_words(heard: str, said: str) -> bool:
    """Whether what was heard is the reply just said: 唔好意思我聽唔明 after 唔好意思，我聽唔明。
    Compared without punctuation or spaces, Chinese in traditional characters, mostly the same."""
    from difflib import SequenceMatcher
    from .cantonese import has_chinese, traditional
    norm = lambda t: re.sub(r"[\W_]+", '', traditional(t) if has_chinese(t) else t.lower())  # noqa: E731
    h, s = norm(heard.split(' → ')[0]), norm(said)
    # A word or two ("on", 開) can be in any reply: too short to tell an echo.
    return len(h) >= 4 and bool(s) and (h in s or SequenceMatcher(None, h, s).ratio() >= 0.7)


# A wake word in another language this soon after a reply ends is the reply heard back (OneAnswers.echo).
ECHO_WAKE_S = 3.0
# How long a speaker takes to start playing a reply after being sent it.
PLAY_START_S = 1.0


# Runs are remembered this long, so a speaker that finishes listening late still sees who answered.
REMEMBER_S = 30.0


class OneAnswers:
    """When several speakers wake for the same command, only the one that heard it loudest
    (most likely the nearest) answers; the others go quiet. Shared by all the speakers."""

    def __init__(self) -> None:
        self.runs: list[Run] = []
        # The last reply any speaker said: its language, when it should have finished playing, and whether a
        # wake word may cut it short (the later sentences of a long reply, such as the weather).
        self.reply: tuple[str, float, bool] | None = None

    def replying(self, lang: str, seconds: float, interruptible: bool = False) -> None:
        """A speaker is saying a reply in `lang`, `seconds` long from now."""
        until = time.monotonic() + max(0.0, seconds)
        if self.reply and self.reply[0] == lang and self.reply[1] > until:
            return
        self.reply = (lang, until, interruptible)

    def echo(self, wake_lang: str | None) -> bool:
        """Whether a wake word is most likely a reply heard back: any wake word while a reply plays (開咗廚房燈
        woke the Voice PE's own 老友, 2026-11-28), and one in another language just after it too (熄咗卓希床頭燈
        woke the phones' Xin Chào). After the reply, one in its language or in none (Hey Jarvis) is someone
        speaking. A reply's first sentence can't be cut short by a wake word; its later ones can."""
        if not self.reply:
            return False
        now, (lang, until, interruptible) = time.monotonic(), self.reply
        if now <= until and not interruptible:
            return True
        if now <= until and wake_lang == lang:
            return False
        return bool(wake_lang) and wake_lang != lang and now <= until + ECHO_WAKE_S

    def started(self, run: Run) -> None:
        self.runs = [r for r in self.runs if run.started - r.started <= REMEMBER_S] + [run]

    async def answers(self, run: Run) -> bool:
        """Called when `run` has finished listening. False if another speaker should answer instead."""
        others = [r for r in self.runs if r.speaker != run.speaker and not r.dropped and abs(r.started - run.started) <= SAME_WAKE_S]
        if not others:
            return True
        waits = [asyncio.ensure_future(r.ended.wait()) for r in others]
        await asyncio.wait(waits, timeout=WAIT_FOR_OTHERS_S)
        for w in waits:
            w.cancel()
        # Every speaker reaches the same verdict: loudest, then the one that woke first, then by name.
        rank = lambda r: (r.volume(), -r.started, r.speaker, -r.n)  # noqa: E731
        return max([run, *[r for r in others if not r.dropped]], key=rank) is run


async def flac_only(client) -> bool:
    """Whether the speaker's media player plays FLAC and not WAV, as the Voice PE's does. False when it
    doesn't say, as Ava doesn't: it plays the WAV."""
    try:
        entities, _ = await asyncio.wait_for(client.list_entities_services(), 10)
    except Exception:  # noqa: BLE001 — not knowing leaves replies as they were
        return False
    formats = {str(f.format).lower() for e in entities for f in (getattr(e, 'supported_formats', None) or [])}
    return 'flac' in formats and 'wav' not in formats


# The Voice PE's own wake word that stops a timer ringing: it turns it on itself while one rings.
HIDDEN_WAKE_WORDS = {'stop'}
# The Voice PE's setting for how readily its wake words wake it; our firmware applies it to 老友 and Xin Chào too.
SENSITIVITY_SELECT = 'wake_word_sensitivity'


def wake_words_of(config) -> list[dict]:
    """The wake words a speaker has and which are on, from its voice assistant configuration."""
    if config is None:
        return []
    active = set(getattr(config, 'active_wake_words', None) or [])
    return [{'id': str(w.id), 'name': str(w.wake_word), 'on': w.id in active}
            for w in getattr(config, 'available_wake_words', None) or [] if w.id not in HIDDEN_WAKE_WORDS]


class StopTrying(Exception):
    """This device can't be used as a speaker, so don't reconnect."""


class SpeakerLink:
    """One speaker: keeps it connected and handles each command it sends."""

    def __init__(
        self,
        speaker: Speaker,
        answer: Callable[[bytes, bool, str | None, str | None, str], Answer],
        speak: Callable[[str, str, str], str],
        listed: bool,
        on_change: Callable[[], None] = lambda: None,
        one_answers: OneAnswers | None = None,
        languages: list[str] | None = None,
        false_wakes=None,
        wake_recordings=None,
    ) -> None:
        self.speaker = speaker
        self.languages = languages  # the ones that are on, so a wake word's language is one of them
        self.one_answers = one_answers or OneAnswers()
        self.answer = answer
        self.speak = speak  # (text, speaker host, language[, flac=True]) -> URL of the spoken reply
        self.listed = listed  # listed in SPEAKERS rather than found on the network
        self.name = speaker.label
        # Where a wake that came to nothing is kept for retraining the wake word, when that's on (false_wakes.py).
        self.false_wakes = false_wakes
        # Recording someone saying a wake word through this speaker, when Settings starts it (wake_recordings.py).
        self.wake_recordings = wake_recordings
        self.recording = None   # the Session, while this speaker records
        self.run: Run | None = None
        self.count = 0
        self.task: asyncio.Task | None = None
        self.connected = False
        self.usable = True  # False once it turns out not to be a speaker
        self.on_change = on_change
        # The device this speaker was just asked "on or off?" about, when, and in which language.
        self.asked: tuple[str, float, str] | None = None
        # The last thing it said, and when: heard back straight after, it isn't a command.
        self.said: tuple[str, float] | None = None
        # When the last thing it said has finished playing, about.
        self.said_until = 0.0
        # When a command wasn't understood, and in which language (None: unsure): the speaker listens once more, with no wake word.
        self.again: tuple[float, str | None] | None = None
        # The open connection, while connected, and whether the speaker can say things it wasn't asked.
        self.client: api.APIClient | None = None
        self.can_announce = False
        # Listens straight after an announcement, with no wake word: for a reminder that asks back.
        self.can_start = False
        # Plays FLAC only, like the Voice PE: its replies are made into FLAC.
        self.flac = False
        # Its wake words and which are on, and how sensitive they are, for HomeHub's Settings to change.
        # Empty or None for a speaker that doesn't say, such as Ava.
        self.wake_words: list[dict] = []
        self.sensitivity: str | None = None
        self.sensitivities: list[str] = []
        self._sensitivity_key: int | None = None
        # Its media player, whose volume it plays everything at (0 to 1), and the volume chosen in HomeHub's
        # Settings for reminders and pages (0 to 100), or None to say them at that volume as well.
        self._player_key: int | None = None
        self.player_volume: float | None = None
        # Whether it's saying or playing something now (its media player's state), or None if it doesn't say.
        self.player_busy: bool | None = None
        self.player_started = 0.0   # when it last started saying or playing something
        self.announce_volume: int | None = None
        # While turned up for announcements: how many are being said, and the volume to go back to after the last.
        self._loud = 0
        self._quiet_volume: float | None = None

    @property
    def who(self) -> str:
        """For the log: the name, and the address, since two speakers can share a name."""
        return f'{self.name} [{self.speaker.label}]' if self.name != self.speaker.label else self.name

    def _set_connected(self, value: bool) -> None:
        if value != self.connected:
            self.connected = value
            self.on_change()

    def start(self) -> None:
        self.task = asyncio.create_task(self._keep_connected(), name=f'speaker {self.name}')

    async def _keep_connected(self) -> None:
        delay = 5.0
        last_error = ''
        while True:
            try:
                await self._session()
                delay = 5.0
                last_error = ''
                log.info('%s disconnected; reconnecting', self.who)
            except StopTrying as e:
                log.info('%s: %s', self.name, e)
                self.usable = False
                self.on_change()
                return
            except asyncio.CancelledError:
                raise
            except (api.InvalidEncryptionKeyAPIError, api.RequiresEncryptionAPIError, api.EncryptionPlaintextAPIError) as e:
                msg = f'{self.name} needs its encryption key. Add it to SPEAKERS as {self.speaker.host}|<key>'
                if self.speaker.key:
                    msg = f'{self.name} refused its encryption key ({type(e).__name__})'
                if msg != last_error:
                    log.warning('%s', msg)
                    last_error = msg
                if not self.listed:
                    self.usable = False
                    self.on_change()
                    return
                delay = 300
            except Exception as e:  # noqa: BLE001 — a speaker that's off or asleep is normal
                msg = f'{self.name} unreachable: {type(e).__name__} {e}'
                if msg != last_error:
                    log.warning('%s', msg)
                    last_error = msg
                delay = min(delay * 2, 60)
            await asyncio.sleep(delay)

    async def _session(self) -> None:
        gone = asyncio.Event()

        async def on_disconnect(expected: bool) -> None:
            gone.set()

        c = api.APIClient(self.speaker.host, self.speaker.port, None, client_info='homehub-voice', noise_psk=self.speaker.key)
        await asyncio.wait_for(c.connect(on_stop=on_disconnect, login=True), 15)
        try:
            info = await c.device_info()
            self.name = info.friendly_name or info.name or self.speaker.label
            if not info.voice_assistant_feature_flags:
                raise StopTrying('not a voice speaker, ignoring it')
            self.can_announce = bool(info.voice_assistant_feature_flags & VoiceAssistantFeature.ANNOUNCE)
            self.can_start = bool(info.voice_assistant_feature_flags & VoiceAssistantFeature.START_CONVERSATION)
            self.flac = await flac_only(c)
            self.client = c
            self._subscribe(c)
            await self._read_wake_words(c)
            await self._watch_sensitivity(c)
            log.info('%s connected (%s), listening%s%s', self.name, self.speaker.label, '' if self.can_announce else "; it can't say reminders",
                     '; replies as FLAC' if self.flac else '')
            self._set_connected(True)
            await gone.wait()
        finally:
            self.client = None
            self._sensitivity_key = None
            self._player_key = None
            self.player_volume = None
            self.player_busy = None
            self._loud, self._quiet_volume = 0, None
            self._set_connected(False)
            if self.recording is not None:
                self.recording.finish('failed', 'The speaker disconnected. Start again once it’s back.')
                self.recording = None
            if self.run:
                self.run.ended.set()
            await c.disconnect()

    async def _read_wake_words(self, c: api.APIClient) -> None:
        try:
            self.wake_words = wake_words_of(await asyncio.wait_for(c.get_voice_assistant_configuration(5), 6))
        except Exception:  # noqa: BLE001 — older firmware doesn't support it
            self.wake_words = []

    async def _watch_sensitivity(self, c: api.APIClient) -> None:
        """Finds the speaker's wake word sensitivity setting, and keeps up with it as it changes."""
        try:
            entities, _ = await asyncio.wait_for(c.list_entities_services(), 10)
        except Exception:  # noqa: BLE001
            return
        select = next((e for e in entities if getattr(e, 'object_id', None) == SENSITIVITY_SELECT
                       and isinstance(getattr(e, 'options', None), list)), None)
        player = next((e for e in entities if isinstance(e, api.MediaPlayerInfo)), None)
        if select is None and player is None:
            return
        if select is not None:
            self._sensitivity_key = select.key
            self.sensitivities = [str(o) for o in select.options]
        if player is not None:
            self._player_key = player.key

        def on_state(state) -> None:
            key = getattr(state, 'key', None)
            if key is None:
                return
            if key == self._sensitivity_key and isinstance(getattr(state, 'state', None), str):
                if state.state != self.sensitivity:
                    self.sensitivity = state.state
                    self.on_change()
            elif key == self._player_key and isinstance(state, api.MediaPlayerEntityState):
                busy = state.state in (api.MediaPlayerState.PLAYING, api.MediaPlayerState.ANNOUNCING)
                if busy and not self.player_busy:
                    self.player_started = time.monotonic()
                self.player_busy = busy
                volume = round(float(state.volume), 2)
                if volume != self.player_volume:
                    self.player_volume = volume
                    self.on_change()

        c.subscribe_states(on_state)

    async def apply(self, want: dict) -> bool:
        """Turns wake words on or off and sets their sensitivity, as chosen in HomeHub's Settings, where
        the speaker differs. Returns whether anything was changed."""
        c = self.client
        if c is None or not self.connected:
            return False
        changed = False
        ids = want.get('wakeWords')
        if isinstance(ids, list) and self.wake_words:
            known = [w['id'] for w in self.wake_words]
            on = [i for i in known if i in ids]
            if on and set(on) != {w['id'] for w in self.wake_words if w['on']}:
                await c.set_voice_assistant_configuration(on)
                await self._read_wake_words(c)
                log.info('%s: wake words now %s', self.who, ', '.join(w['name'] for w in self.wake_words if w['on']) or 'none')
                changed = True
        louder = want.get('announceVolume')
        louder = louder if isinstance(louder, int) and not isinstance(louder, bool) and 1 <= louder <= 100 else None
        if louder != self.announce_volume:
            self.announce_volume = louder
            log.info('%s: reminders and pages %s', self.who, f'at volume {louder}' if louder else 'at its own volume')
        level = want.get('sensitivity')
        if isinstance(level, str) and self._sensitivity_key is not None and level in self.sensitivities and level != self.sensitivity:
            c.select_command(self._sensitivity_key, level)
            log.info('%s: wake word sensitivity now %s', self.who, level)
            changed = True
        if changed:
            self.on_change()
        return changed

    async def _unless_stuck(self, work: asyncio.Future, n: int, what: str):
        """The work's result, or Stuck after STUCK_S. Work in a thread can't be stopped, so it's left to
        finish on its own; anything it raises later is only logged."""
        try:
            return await asyncio.wait_for(asyncio.shield(work), STUCK_S)
        except TimeoutError:
            work.add_done_callback(lambda f: f.cancelled() or not f.exception() or log.warning(
                '%s #%d: %s finished late, with %r', self.who, n, what, f.exception()))
            raise Stuck(f'{what} took over {STUCK_S:.0f}s') from None

    def _speak(self, text: str, lang: str, chime: str | None = None, paced: bool = False) -> Callable[[], str]:
        """Makes the reply, in a format this speaker plays; an announcement's with its chime first, and paced."""
        return functools.partial(self.speak, text, self.speaker.host, lang, **({'flac': True} if self.flac else {}),
                                 **({'chime': chime} if chime else {}), **({'paced': True} if paced else {}))

    async def announce(self, text: str, lang: str, ask: int | None = None, chime: str | None = None) -> bool:
        """Says something nobody asked for, such as a reminder. A command being answered finishes first.
        ask: the reminder asks back, so the speaker listens for the answer straight after, if it can.
        chime: the sound played first (chimes.CHIMES), or None."""
        c = self.client
        if not c or not self.connected or not self.can_announce:
            return False
        waited = 0.0
        while self.run is not None and waited < ANNOUNCE_WAIT_S:
            await asyncio.sleep(0.5)
            waited += 0.5
        loop = asyncio.get_running_loop()
        url = await loop.run_in_executor(None, self._speak(text, lang, chime, paced=True))
        self.said = (text, time.monotonic())   # heard back, it isn't a command
        self.said_until = time.monotonic() + ANNOUNCE_TIMEOUT_S
        from .ask import PREFIX
        if ask is not None:
            # Set before it's said too: the speaker can start listening for the answer before it reports
            # the question said, and that run must already know it's an answer.
            self.asked = (f'{PREFIX}{ask}', time.monotonic(), lang)
        louder = self._louder(c)
        try:
            listen = ask is not None and self.can_start
            done = await c.send_voice_assistant_announcement_await_response(url, ANNOUNCE_TIMEOUT_S, text, start_conversation=listen)
        except Exception as e:  # noqa: BLE001 — one speaker failing mustn't stop the others
            self.said_until = time.monotonic()
            log.warning('%s could not say %r: %s', self.who, text, e)
            if ask is not None:
                self.asked = None
            return False
        finally:
            self._back_to(c, louder)
        self.said_until = time.monotonic()
        if getattr(done, 'success', True) is False:
            log.warning('%s did not say %r', self.who, text)
            if ask is not None:
                self.asked = None
            return False
        log.info('%s said %r', self.who, text)
        if ask is not None:
            # The answer that follows ("食咗") isn't TV talk: it's the reply to this.
            self.asked = (f'{PREFIX}{ask}', time.monotonic(), lang)
        return True

    def _kept(self, run: Run, why: str, heard: str = '') -> None:
        """A wake that came to nothing, kept for retraining the wake word if that's on. Never a second
        listen after a question or a miss: no wake word was said for it."""
        if self.false_wakes is None or run.answering or not run.wake:
            return
        try:
            self.false_wakes.keep(bytes(run.listen.audio), run.wake, why, heard, self.name)
        except Exception as e:  # noqa: BLE001 — never in the way of answering
            log.warning('%s #%d: the false wake couldn\'t be kept: %s', self.who, run.n, e)

    async def record(self, session) -> bool:
        """Starts a wake word recording session (wake_recordings.py): a beep, then the speaker listens with no
        wake word. Each clip is kept by _recorded, which beeps for the next. False if it can't start."""
        c = self.client
        if not c or not self.connected:
            session.finish('failed', f'{self.name} isn’t connected.')
            return False
        if not self.can_announce or not self.can_start:
            session.finish('failed', f'{self.name} can’t listen without its wake word: update the speaker’s app.')
            return False
        if self.run is not None:
            session.finish('failed', f'{self.name} is busy with a command. Try again in a moment.')
            return False
        self.recording = session
        loop = asyncio.get_running_loop()
        try:
            url = await loop.run_in_executor(None, self._chime('beep'))
            done = await c.send_voice_assistant_announcement_await_response(url, ANNOUNCE_TIMEOUT_S, '', start_conversation=True)
        except Exception as e:  # noqa: BLE001 — Settings says why
            log.warning('%s could not start recording: %s', self.who, e)
            self.recording = None
            session.finish('failed', f'{self.name} didn’t start listening. Try again.')
            return False
        if getattr(done, 'success', True) is False:
            self.recording = None
            session.finish('failed', f'{self.name} didn’t start listening. Try again.')
            return False
        return True

    def _chime(self, name: str) -> Callable[[], str]:
        """A chime alone, as a URL this speaker plays."""
        return functools.partial(self.speak.chime, name, self.speaker.host, **({'flac': True} if self.flac else {}))

    async def _recorded(self, c: api.APIClient, run: Run, t_end: float, event) -> None:
        """One listen of a recording session: kept if someone spoke, then a beep and the next, or a last chime."""
        from .wake_recordings import trim
        s = self.recording
        event(E.VOICE_ASSISTANT_STT_VAD_END)
        try:
            if s is None or not s.active:
                return
            heard = run.listen.spoke and not near_silence(run.listen.voiced, run.listen.peak)
            if heard:
                s.silent = 0
                channel = 'wake' if run.wake_audio else 'command'
                pcm = trim(bytes(run.wake_audio or run.listen.audio), run.listen.speech_at)
                if self.wake_recordings is not None and self.wake_recordings.keep(s, pcm, channel):
                    s.count += 1
                log.info('%s #%d recorded %r %d of %d (%.1fs, from the %s channel)', self.who, run.n, s.wake, s.count, s.want,
                         len(pcm) / BYTES_PER_SECOND, channel)
            else:
                s.silent += 1
                log.info('%s #%d heard nobody to record (%d in a row)', self.who, run.n, s.silent)
            more = s.more()
            if not more:
                s.finish()
                self.recording = None
                log.info('%s: recording %r %s, %d kept', self.who, s.wake, s.state, s.count)
            event(E.VOICE_ASSISTANT_STT_END, {'text': ' '})
            event(E.VOICE_ASSISTANT_INTENT_START)
            event(E.VOICE_ASSISTANT_INTENT_END, {'conversation_id': run.conversation, 'continue_conversation': '1' if more else '0'})
            event(E.VOICE_ASSISTANT_TTS_START, {'text': ' '})
            url = await asyncio.get_running_loop().run_in_executor(None, self._chime('beep' if more else 'rising'))
            event(E.VOICE_ASSISTANT_TTS_END, {'url': url})
        except Exception as e:  # noqa: BLE001 — the speaker must always hear the run end
            log.exception('%s #%d: recording failed', self.who, run.n)
            if s is not None:
                s.finish('failed', 'Something went wrong. Try again.')
            self.recording = None
            event(E.VOICE_ASSISTANT_ERROR, {'code': 'bridge-error', 'message': str(e)[:200]})
        finally:
            settle = MIC_STOP_S - (time.monotonic() - t_end)
            if settle > 0:
                await asyncio.sleep(settle)
            event(E.VOICE_ASSISTANT_RUN_END)
            if self.run is run:
                self.run = None

    def _louder(self, c: api.APIClient) -> bool:
        """Turns the speaker up to the volume chosen for reminders and pages, if that's louder than it is.
        True when it's turned up (or already was, for another announcement): _back_to then puts it back."""
        if self._loud:
            self._loud += 1
            return True
        want = self.announce_volume
        was = self.player_volume
        if not want or self._player_key is None or was is None or want / 100 <= was + 0.005:
            return False
        try:
            c.media_player_command(self._player_key, volume=want / 100)
        except Exception as e:  # noqa: BLE001 — said at its own volume instead
            log.warning('%s: could not turn it up for a reminder: %s', self.who, e)
            return False
        self._loud, self._quiet_volume = 1, was
        return True

    def _back_to(self, c: api.APIClient, louder: bool) -> None:
        """After a reminder or page said louder: its own volume again, once the last one being said is done."""
        if not louder or not self._loud:
            return
        self._loud -= 1
        if self._loud:
            return
        was, self._quiet_volume = self._quiet_volume, None
        if was is None or self._player_key is None or self.client is not c:
            return
        try:
            c.media_player_command(self._player_key, volume=was)
        except Exception as e:  # noqa: BLE001
            log.warning('%s: could not put its volume back to %d: %s', self.who, round(was * 100), e)

    async def _until_quiet(self, not_before: float, longest: float, since: float = 0.0) -> None:
        """Waits until `not_before`, then until the speaker has started saying the reply (after `since`) and
        finished: it can start a second or more after its run ends, and the next sentence, sent while it still
        played, cut it off mid-sentence (Cantonese, 2026-12-06). By time alone for a speaker that doesn't say
        what it's doing."""
        await asyncio.sleep(max(0.0, not_before - time.monotonic()))
        if self.player_busy is None:
            return
        start_by = time.monotonic() + START_WAIT_S
        while not self.player_busy and self.player_started < since and time.monotonic() < start_by:
            await asyncio.sleep(0.1)
        until = time.monotonic() + longest
        while self.player_busy and time.monotonic() < until:
            await asyncio.sleep(0.1)
        if self.player_busy is False:
            await asyncio.sleep(QUIET_GAP_S)

    async def _say_rest(self, c: api.APIClient, rest: list[str], lang: str, first_done: float, n: int, first_said: float = 0.0) -> None:
        """The rest of a reply, a sentence at a time, each made while the one before plays, once the speaker has
        finished the first (`first_said`: when its run ended). Given up if the speaker is woken again meanwhile,
        or disconnects."""
        loop = asyncio.get_running_loop()
        making = loop.run_in_executor(None, self._speak(rest[0], lang))
        for i, sentence in enumerate(rest):
            try:
                url = await making
            except Exception as e:  # noqa: BLE001 — the first sentence was said; the rest is a bonus
                log.warning('%s #%d: the rest of the reply could not be made: %s', self.who, n, e)
                return
            if i + 1 < len(rest):
                making = loop.run_in_executor(None, self._speak(rest[i + 1], lang))
            if i == 0:
                await self._until_quiet(first_done, longest=PLAY_START_S + getattr(self.speak, 'seconds', lambda _u: 0.0)(url) + REST_WAIT_S,
                                        since=first_said)
            if self.run is not None or self.client is not c:
                log.info('%s #%d: woken again, so the rest of the reply isn\'t said', self.who, n)
                return
            self.said = (sentence, time.monotonic())
            self.said_until = time.monotonic() + ANNOUNCE_TIMEOUT_S
            self.one_answers.replying(lang, getattr(self.speak, 'seconds', lambda _u: 0.0)(url) + PLAY_START_S, interruptible=True)
            try:
                await c.send_voice_assistant_announcement_await_response(url, ANNOUNCE_TIMEOUT_S, sentence)
            except Exception as e:  # noqa: BLE001
                self.said_until = time.monotonic()
                log.warning('%s #%d could not say %r: %s', self.who, n, sentence, e)
                return
            self.said_until = time.monotonic()
            log.info('%s #%d then said %r', self.who, n, sentence)

    def _subscribe(self, c: api.APIClient) -> None:
        loop = asyncio.get_running_loop()

        def event(kind: E, data: dict | None = None) -> None:
            c.send_voice_assistant_event(kind, data or {})

        async def process(run: Run) -> None:
            try:
                await asyncio.wait_for(run.ended.wait(), run.listen.max_s + 1)
            except TimeoutError:
                pass
            if self.run is not run:
                run.dropped = True
                if self.run is not None:
                    log.info('%s #%d (%s) was woken again before it was answered', self.who, run.n, run.tag)
                    return
                # Stopped by the speaker, such as by a second wake word while it listened: it still shows
                # the blue thinking light, spinning for ever, until it's told the run is over (2026-12-04).
                # After its microphone has stopped, or it ignores that, and not if it has woken again since.
                log.info('%s #%d (%s) was stopped by the speaker before it was answered', self.who, run.n, run.tag)
                await asyncio.sleep(MIC_STOP_S)
                if self.run is None:
                    event(E.VOICE_ASSISTANT_RUN_END)
                return
            t_end = time.monotonic()
            if run.recording:
                await self._recorded(c, run, t_end, event)
                return
            if run.echo:
                event(E.VOICE_ASSISTANT_STT_VAD_END)
                log.info('%s #%d (%s) woke during or just after a reply in another language, most likely hearing it, so it stays quiet',
                         self.who, run.n, run.wake)
                await asyncio.sleep(max(0.0, MIC_STOP_S - (time.monotonic() - t_end)))
                event(E.VOICE_ASSISTANT_RUN_END)
                if self.run is run:
                    self.run = None
                return
            later = None
            event(E.VOICE_ASSISTANT_STT_VAD_END)
            try:
                if not await self.one_answers.answers(run):
                    log.info('%s #%d (%s): another speaker heard the same command louder, so it answers', self.who, run.n, run.tag)
                    return
                # A question asked lately is answered by this command, or forgotten.
                recent = self.asked if self.asked and time.monotonic() - self.asked[1] <= FOLLOW_UP_S else None
                self.asked = None
                asked = recent[0] if recent else None
                again = self.again if self.again and time.monotonic() - self.again[0] <= FOLLOW_UP_S else None
                self.again = None
                # The answer to a question is in the question's language; otherwise the wake word's, if it says;
                # a second try with no wake word is in the first try's language.
                prefer = recent[2] if recent else wake_language(run.wake, self.languages) or (again[1] if again else None)
                if run.listen.spoke and near_silence(run.listen.voiced, run.listen.peak) and not recent:
                    # Not sent to HomeHub: Whisper can make a command out of a near silent room, and
                    # "Good night." ran the scene (voiced 0.2 s, loudest 0.013; Voice PE, 2026-11-27).
                    log.info('%s #%d (%s) woke but heard almost nothing, so it stays quiet (voiced %.1fs, loudest %.3f)',
                             self.who, run.n, run.tag, run.listen.voiced, run.listen.peak)
                    self._kept(run, 'near-silence')
                    return
                speech = run.listen.speech()
                a = await self._unless_stuck(loop.run_in_executor(None, self.answer, speech, run.listen.spoke, asked, prefer, '' if run.answering else run.wake),
                                             run.n, 'recognising and answering the command')
                # No words at all: most often the wake word heard in a noise or a conversation, so the
                # speaker goes quiet instead of saying "Sorry, I didn't hear anything" to nobody.
                if not a.heard.strip(' 。，.,!?！？') and not a.handled:
                    log.info('%s #%d (%s) woke but heard no words, so it stays quiet (speech %.1fs, recognise %.2fs)',
                             self.who, run.n, run.tag, run.listen.seconds, a.stt_s)
                    self._kept(run, 'no-words')
                    return
                if getattr(a, 'quiet', False) is True:
                    log.info('%s #%d (%s) heard %r after a reminder\'s question, not an answer, so it stays quiet: the reminder asks again',
                             self.who, run.n, run.tag, a.heard)
                    return
                follow_up = a.asked if isinstance(getattr(a, 'asked', None), str) else None
                # Talk that never stopped until the speaker gave up listening, and wasn't a command: a TV
                # or a conversation that sounded like the wake word, not someone speaking to it.
                # A question HomeHub would ask about it ("Turn on …?") doesn't make TV talk a command.
                asks_back = bool(follow_up and follow_up.startswith(confirm.PREFIX))
                # A few command words heard over the noise are still answered (see background_talk), and so
                # are a few words with one of the home's names in them, misheard as the rest may be (says_a_name).
                # Not an answer to HomeHub's own question ("邊間房嘅喇叭？", "Turn off …?"): someone is waiting for
                # it, and silence left them wondering (2026-12-09), so a miss is said, in the question's language.
                # After a call for help or a reminder, as before.
                waited_for = bool(recent and (recent[0] == LISTEN or recent[0].startswith(confirm.PREFIX)))
                if (not a.handled and not waited_for and (not follow_up or asks_back) and getattr(a, 'named', False) is not True
                        and background_talk(run.listen.seconds, run.listen.voiced, a.heard)):
                    log.info('%s #%d (%s) heard %r in %.1fs of talk that didn\'t stop, most likely a TV or a conversation, so it stays quiet',
                             self.who, run.n, run.tag, a.heard, run.listen.seconds)
                    self._kept(run, 'long-talk', a.heard)
                    return
                # Its own reply, heard back as it listened again: never a command.
                if not a.handled and self.said and run.started <= self.said_until + ECHO_S and own_words(a.heard, self.said[0]):
                    log.info('%s #%d (%s) heard its own reply %r, so it stays quiet', self.who, run.n, run.tag, a.heard)
                    return
                # A miss with nothing of a command in it: talk from a TV or the room.
                if not follow_up and getattr(a, 'chatter', False) is True:
                    log.info('%s #%d (%s) heard %r, nothing like a command, most likely a TV or a conversation, so it stays quiet',
                             self.who, run.n, run.tag, a.heard)
                    self._kept(run, 'talk', a.heard)
                    return
                # English with nothing of a command in it, after a Cantonese, Mandarin or Vietnamese wake word
                # (or on the second try after one): a TV or a conversation. No reply, and no second try.
                if not a.handled and not follow_up and not recent and english_talk(a.heard, run.wake, again[1] if again and not run.wake else None):
                    log.info('%s #%d (%s) heard %r, English with nothing of a command after a wake word in another language, '
                             'most likely a TV or a conversation, so it stays quiet', self.who, run.n, run.tag, a.heard)
                    self._kept(run, 'english-talk', a.heard)
                    return
                # Not understood: one more try, with no wake word. Only one, so a misheard TV can't keep it listening.
                try_again = not a.handled and not follow_up and not again
                event(E.VOICE_ASSISTANT_STT_END, {'text': a.heard or ' '})
                event(E.VOICE_ASSISTANT_INTENT_START)
                # A question: the speaker listens again after the reply, with no wake word. Always said, "0"
                # too: ESPHome keeps the last "1" through the run it started for the answer, so a reply to
                # that answer would have it listen once more for nothing (2026-12-04).
                event(E.VOICE_ASSISTANT_INTENT_END, {'conversation_id': run.conversation,
                                                     'continue_conversation': '1' if follow_up or try_again else '0'})
                lang = a.lang if isinstance(getattr(a, 'lang', None), str) else 'en'
                short = a.short if isinstance(getattr(a, 'short', None), str) else None
                # More sentences are said after the run, as announcements: not after a question, which the
                # speaker listens for the answer to as soon as it has asked.
                now, rest, make_whole = first_words(self.speak, a.reply, short, lang,
                                                    self.can_announce and not follow_up and not try_again)
                event(E.VOICE_ASSISTANT_TTS_START, {'text': now})
                self.said = (a.reply, time.monotonic())
                self.said_until = time.monotonic() + 30.0   # until it's made and its length is known
                url = await self._unless_stuck(loop.run_in_executor(None, self._speak(now, lang)), run.n, f'making the reply {now!r}')
                event(E.VOICE_ASSISTANT_TTS_END, {'url': url})
                # The speaker starts playing once it has the reply's address, which may be before the run ends.
                tts_sent = time.monotonic()
                plays = getattr(self.speak, 'seconds', lambda _u: 0.0)(url) + PLAY_START_S
                self.said_until = time.monotonic() + max(plays, 0.0)
                self.one_answers.replying(lang, plays)
                if make_whole:
                    # Ready the next time it's said: the same command, the same reply.
                    loop.run_in_executor(None, self.speak.prepare, a.reply, lang)
                if rest:
                    seconds = getattr(self.speak, 'seconds', lambda _u: 0.0)(url)
                    later = (rest, lang, seconds, run.n, tts_sent)
                if follow_up:
                    self.asked = (follow_up, time.monotonic(), lang)
                if try_again:
                    # A guess between Cantonese and Mandarin isn't held to: the next try reads both again.
                    self.again = (time.monotonic(), None if getattr(a, 'unsure', False) is True else lang)
                passes = getattr(a, 'passes', 0)
                label = getattr(a, 'label', '')
                how = ({1: ' in 1 pass', 2: ' in 2 passes'}.get(passes, '') if isinstance(passes, int) else '')
                how += f' labelled {label}' if isinstance(label, str) and label else ''
                if now != a.reply:
                    how += f', said {now!r} first' if rest else f', said {now!r} for short'
                log.info(
                    '%s #%d (%s) heard %r -> %r (%s; speech %.1fs of which voiced %.1fs, %.1fs recognised, loudness %.3f-%.3f, recognise %.2fs%s, HomeHub %.2fs, reply ready %.2fs after speech ended)',
                    self.who, run.n, run.tag, a.heard, a.reply, 'done' if a.handled else 'not handled',
                    run.listen.seconds, run.listen.voiced, len(speech) / BYTES_PER_SECOND, min(run.listen.floor, run.listen.peak), run.listen.peak, a.stt_s, how,
                    a.homehub_s, time.monotonic() - t_end,
                )
                if not a.handled and not follow_up:
                    self._kept(run, 'not-understood', a.heard)
            except Stuck as e:
                log.warning('%s #%d (%s): %s, so the run is ended with an error', self.who, run.n, run.tag, e)
                event(E.VOICE_ASSISTANT_ERROR, {'code': 'bridge-timeout', 'message': str(e)[:200]})
            except Exception as e:  # noqa: BLE001 — the speaker must always hear the run end
                log.exception('%s #%d failed', self.who, run.n)
                event(E.VOICE_ASSISTANT_ERROR, {'code': 'bridge-error', 'message': str(e)[:200]})
            finally:
                # A Voice PE ignores the run's end while it's still turning its microphone off after
                # STT_VAD_END, then waits for an answer for ever: two blue lights blinking, and no wake
                # word heard. A wake with no words used to end that soon (recognise 0.00s).
                settle = MIC_STOP_S - (time.monotonic() - t_end)
                if settle > 0:
                    await asyncio.sleep(settle)
                event(E.VOICE_ASSISTANT_RUN_END)
                if self.run is run:
                    self.run = None
                if later:
                    rest, lang, seconds, n, sent = later
                    asyncio.create_task(self._say_rest(c, rest, lang, time.monotonic() + seconds + NEXT_SENTENCE_GAP_S, n, first_said=sent))

        async def on_start(conversation: str, flags: int, settings, wake_word: str | None) -> int:
            self.count += 1
            run = Run(self.count, conversation or f'homehub-{self.count}', speaker=f'{self.speaker.host}:{self.speaker.port}')
            if self.run:
                self.run.dropped = True
                self.run.ended.set()
            self.run = run
            self.one_answers.started(run)
            run.wake = (wake_word or '').strip()
            # Listening for the answer to a question it just asked (or a second try) isn't an echo: the Voice PE
            # names its wake word on those runs too (#4 (老友) heard '系啦', 2026-11-28), though none was said.
            now = time.monotonic()
            answering = bool((self.asked and now - self.asked[1] <= FOLLOW_UP_S) or (self.again and now - self.again[0] <= FOLLOW_UP_S))
            run.answering = answering
            if self.recording is not None and self.recording.active:
                run.recording = True
                run.answering = False
                self.recording.state = 'listening'
                # Given time to start: they hear the beep, then speak.
                run.listen.for_answer()
                log.info('%s #%d listens for %r to record (%d of %d)', self.who, run.n, self.recording.wake,
                         self.recording.count + 1, self.recording.want)
                event(E.VOICE_ASSISTANT_RUN_START, {'conversation_id': run.conversation})
                event(E.VOICE_ASSISTANT_STT_START)
                event(E.VOICE_ASSISTANT_STT_VAD_START)
                asyncio.create_task(process(run))
                return 0
            # Every wake, as it starts: a run that never gets further still shows it reached the bridge. Listening
            # again isn't logged as "woke", so counting the wake word's triggers counts only real ones (2026-12-05).
            if answering:
                log.info('%s #%d listens again, no wake word needed', self.who, run.n)
            else:
                log.info('%s #%d (%s) woke', self.who, run.n, run.tag)
            if self.asked and now - self.asked[1] <= FOLLOW_UP_S:
                # The answer to HomeHub's own question: given longer to start, as people stop to think.
                run.listen.for_answer()
            if run.wake and not answering and self.one_answers.echo(wake_language(run.wake, self.languages)):
                run.echo = run.dropped = True
                run.ended.set()
            event(E.VOICE_ASSISTANT_RUN_START, {'conversation_id': run.conversation})
            event(E.VOICE_ASSISTANT_STT_START)
            event(E.VOICE_ASSISTANT_STT_VAD_START)
            asyncio.create_task(process(run))
            return 0  # 0: send audio over this connection

        async def on_stop(abort: bool) -> None:
            run = self.run
            if run:
                if abort:
                    self.run = None
                    run.dropped = True
                run.ended.set()

        async def on_audio(data: bytes, data2: bytes | None = None, *_rest) -> None:
            run = self.run
            if run and not run.ended.is_set():
                if run.recording and data2:
                    run.wake_audio.extend(data2)
                if run.listen.add(data):
                    run.ended.set()

        c.subscribe_voice_assistant(handle_start=on_start, handle_stop=on_stop, handle_audio=on_audio)


# Asking an announced speaker for its address: soon at first, then less often, never giving up
# while it's still announced (the caller cancels when it goes).
# How often every announced speaker is asked where it is, to put the links right (Speakers.check).
CHECK_S = 60.0
ASK_FIRST_S = 2.0
ASK_MOST_S = 30.0


async def keep_asking(ask: Callable, first: float = ASK_FIRST_S, most: float = ASK_MOST_S):
    delay = first
    while True:
        try:
            got = await ask()
        except asyncio.CancelledError:
            raise
        except Exception as e:  # noqa: BLE001 — a network hiccup; try again
            log.debug('asking a speaker for its address failed: %s', e)
            got = None
        if got:
            return got
        await asyncio.sleep(delay)
        delay = min(delay * 2, most)


def resolve(host: str) -> str:
    try:
        return socket.gethostbyname(host)
    except OSError:
        return host


class Speakers:
    """Listed speakers, plus any found on the network while discovery is on."""

    def __init__(self, listed: list[Speaker], make: Callable[[Speaker, bool], SpeakerLink], discover: bool) -> None:
        self.make = make
        self.discover = discover
        self.links: dict[str, SpeakerLink] = {}
        # Speakers found on the network, by the name they announce: which link is theirs.
        self.named: dict[str, str] = {}
        self.listed = listed
        self.changed = asyncio.Event()

    def busy(self) -> bool:
        """Whether a speaker is listening or answering, or did in the last QUIET_AFTER_S: replies made ahead wait
        till then. Made straight after a yes, five took the Pi's four cores for 52 s, the speaker's own sentences
        came 6 to 12 s apart, and 老友記 said between them didn't wake it (2026-12-14)."""
        now = time.monotonic()
        return any(l.run is not None or now < l.said_until + QUIET_AFTER_S for l in self.links.values())

    def status(self) -> list[dict]:
        """Speakers for HomeHub's Health page. Devices that turned out not to be speakers are left out."""
        return [
            {'name': l.name, 'address': l.speaker.label, 'connected': l.connected, 'announce': l.can_announce,
             **({'wakeWords': l.wake_words} if l.wake_words else {}),
             **({'sensitivity': l.sensitivity, 'sensitivities': l.sensitivities} if l.sensitivity and l.sensitivities else {}),
             # Its volume (0 to 100), for Settings to offer louder reminders and pages: only speakers that report one.
             **({'volume': round((l._quiet_volume if l._loud and l._quiet_volume is not None else l.player_volume) * 100)} if l.player_volume is not None and l._player_key is not None else {})}
            for l in self.links.values() if l.usable
        ]

    async def apply(self, settings: object) -> None:
        """Each speaker's wake words and sensitivity as chosen in HomeHub's Settings, by speaker name."""
        if not isinstance(settings, dict):
            return
        for l in list(self.links.values()):
            want = settings.get(l.name)
            if l.usable and isinstance(want, dict):
                try:
                    await l.apply(want)
                except Exception as e:  # noqa: BLE001 — one speaker failing mustn't stop the others
                    log.warning('%s: could not change its wake words: %s', l.who, e)

    async def announce(self, text: str, lang: str, ask: int | None = None, only: list[str] | None = None,
                       chime: str | None = None) -> tuple[list[str], str]:
        """Says it on every speaker that can, or only those named (a page to one room), after the chime if
        there is one. The names of those that did, or why none did."""
        links = [l for l in self.links.values() if l.usable and l.connected and (only is None or l.name in only)]
        able = [l for l in links if l.can_announce]
        if not links:
            return [], 'no speaker is connected'
        if not able:
            return [], f"{', '.join(l.name for l in links)} can't say reminders: update the speaker's app"
        extra = {'chime': chime} if chime else {}
        done = await asyncio.gather(*(l.announce(text, lang, ask, **extra) if ask is not None else l.announce(text, lang, **extra) for l in able))
        said = [l.name for l, ok in zip(able, done) if ok]
        return said, '' if said else 'the speaker didn’t say it'

    def recorders(self) -> list[str]:
        """The speakers that can record a wake word: connected, and able to listen without one."""
        return [l.name for l in list(self.links.values()) if l.usable and l.connected and l.can_announce and l.can_start]

    async def record(self, session) -> bool:
        """Starts a wake word recording session on the speaker it names."""
        link = next((l for l in self.links.values() if l.usable and l.name == session.speaker), None)
        if link is None:
            session.finish('failed', f'No speaker called {session.speaker}.')
            return False
        return await link.record(session)

    def add(self, speaker: Speaker, listed: bool) -> None:
        key = f'{resolve(speaker.host)}:{speaker.port}'
        if key in self.links:
            return
        link = self.make(speaker, listed)
        self.links[key] = link
        link.start()
        self.changed.set()

    def found(self, name: str, speaker: Speaker) -> None:
        """A speaker announced on the network, at the address it has now. One that moved is followed
        to its new address, and the link to the old one is dropped, so it isn't tried forever."""
        key = f'{resolve(speaker.host)}:{speaker.port}'
        old = self.named.get(name)
        # A phone can be announced under two names at once ("Android Voice Assistant (2)"): the
        # old address is dropped only if no other name still points to it.
        shared = any(k == old for n, k in self.named.items() if n != name)
        if old and old != key and not shared and (link := self.links.pop(old, None)) is not None:
            log.info('%s moved from %s to %s', link.name, link.speaker.label, speaker.label)
            if link.task:
                link.task.cancel()
            self.changed.set()
        self.named[name] = key
        self.add(speaker, False)

    def gone(self, name: str) -> None:
        """A speaker stopped announcing itself: forget its name. Its link goes at the next check,
        unless another name still has that address."""
        self.named.pop(name, None)

    def check(self, answered: dict[str, Speaker], announced: set[str]) -> None:
        """Once a minute: where each announced speaker says it is now (`answered`, the ones that
        replied), and every name still announced. Each is followed to its address, as when found,
        and a link no announced name points to any more is dropped.

        2026-11-22: two phones running Ava ("Android Voice Assistant" and "(2)") traded names, and
        one name's address flipped .246 → .20 → .246 while they did; the link to .20 was dropped
        and nothing ever pointed back to it, so that phone stayed unconnected until a restart. This
        puts every announced speaker back within a minute, whatever the order of announcements."""
        for name in [n for n in self.named if n not in announced]:
            self.gone(name)
        for name, speaker in answered.items():
            self.found(name, speaker)
        claimed = set(self.named.values())
        for key in [k for k, l in self.links.items() if not l.listed and k not in claimed]:
            link = self.links.pop(key)
            log.info('%s is no longer announced at %s', link.name, link.speaker.label)
            if link.task:
                link.task.cancel()
            self.changed.set()

    async def run(self) -> None:
        for s in self.listed:
            self.add(s, True)
        if not self.discover:
            await asyncio.Event().wait()
        from zeroconf import ServiceStateChange
        from zeroconf.asyncio import AsyncServiceBrowser, AsyncServiceInfo, AsyncZeroconf

        zc = AsyncZeroconf()
        looking: dict[str, asyncio.Task] = {}

        async def address(name: str) -> Speaker | None:
            info = AsyncServiceInfo(ESPHOME_SERVICE, name)
            if not await info.async_request(zc.zeroconf, 3000):
                return None
            addrs = info.parsed_addresses(version=__import__('zeroconf').IPVersion.V4Only)
            return Speaker(addrs[0], info.port) if addrs and info.port else None

        async def found(name: str) -> None:
            # A speaker that has just joined the network, or is changing address, often doesn't
            # answer the first time: ask again until it does, for as long as it's announced.
            speaker = await keep_asking(lambda: address(name))
            if speaker:
                self.found(name, speaker)

        def look(name: str) -> None:
            if (t := looking.pop(name, None)):
                t.cancel()
            t = asyncio.ensure_future(found(name))
            looking[name] = t
            t.add_done_callback(lambda done, n=name: looking.pop(n, None) if looking.get(n) is done else None)

        announced: set[str] = set()

        def changed(zeroconf, service_type, name, state_change) -> None:
            if not maybe_speaker(name):
                return
            # Updated: it may have a new address (a phone that changed its network ID, say).
            if state_change in (ServiceStateChange.Added, ServiceStateChange.Updated):
                announced.add(name)
                look(name)
            elif state_change is ServiceStateChange.Removed:
                announced.discard(name)
                if (t := looking.pop(name, None)):
                    t.cancel()

        async def check_often() -> None:
            # Announcements can arrive out of order, or not at all, while speakers trade names: ask
            # each announced one where it is now, once a minute, and put the links right.
            while True:
                await asyncio.sleep(CHECK_S)
                names = sorted(announced)
                found = await asyncio.gather(*(address(n) for n in names), return_exceptions=True)
                answered = {n: a for n, a in zip(names, found) if isinstance(a, Speaker)}
                self.check(answered, set(announced))

        browser = AsyncServiceBrowser(zc.zeroconf, ESPHOME_SERVICE, handlers=[changed])
        log.info('looking for speakers on the network')
        checking = asyncio.ensure_future(check_often())
        try:
            await asyncio.Event().wait()
        finally:
            checking.cancel()
            await browser.async_cancel()
            await zc.async_close()
