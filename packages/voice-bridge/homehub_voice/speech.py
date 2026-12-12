"""Speech to text (Whisper; SenseVoice for Cantonese and Mandarin; Zipformer for Vietnamese) and text
to speech (Piper, for English, Vietnamese and Mandarin; VITS for Cantonese)."""
from __future__ import annotations

import re
import threading
import wave
from pathlib import Path

import numpy as np

# A command is a few words. Over a short or unclear clip, Whisper can repeat itself until its limit of
# hundreds of words, a second or so each on a Pi: an answer of 係 or 好啦 took over 45 s and the speaker gave
# up (2026-12-04). 64 tokens is about 40 words.
MAX_TOKENS = 64
# Nor is a hearing that fails Whisper's checks tried again at five higher temperatures: over TV talk each
# try failed, and 8 s of it took 53 s instead of 10 (measured on the Pi, 2026-12-04). SenseVoice has
# already heard it; one try at temperature 0 is all a command needs.
PEAK = 0.95      # how loud the loudest moment of a reply is, as Piper makes it
MAX_GAIN = 10.0  # so near-silence isn't turned into loud noise


def louder(samples: np.ndarray) -> np.ndarray:
    """Raises a reply to full volume, as Piper does for English; sherpa-onnx voices come out at about a third."""
    peak = float(np.max(np.abs(samples))) if samples.size else 0.0
    if peak <= 0:
        return samples
    return np.clip(samples * min(PEAK / peak, MAX_GAIN), -1, 1)


class Listener:
    def __init__(self, model: str, language: str, folder: Path | None = None) -> None:
        from faster_whisper import WhisperModel

        self.model = WhisperModel(model, device='cpu', compute_type='int8', download_root=str(folder) if folder else None)
        self.language = language
        self.lock = threading.Lock()

    def transcribe(self, audio: bytes, names: list[str]) -> str:
        pcm = np.frombuffer(audio[: len(audio) // 2 * 2], dtype=np.int16).astype(np.float32) / 32768
        # Short commands and the home's device names steer Whisper towards them ("office lens" → "office lamp").
        hint = 'Turn on the lamp. Turn off the lights.'
        if names:
            hint += ' Devices: ' + ', '.join(names) + '.'
        with self.lock:
            segments, _ = self.model.transcribe(pcm, language=self.language, beam_size=5, initial_prompt=hint, vad_filter=True,
                                                max_new_tokens=MAX_TOKENS, condition_on_previous_text=False, temperature=0.0)
            return ' '.join(s.text.strip() for s in segments).strip()


class Speaker:
    def __init__(self, voice: Path) -> None:
        from piper import PiperVoice

        if not voice.exists():
            raise FileNotFoundError(f'Piper voice not found: {voice}')
        self.voice = PiperVoice.load(str(voice))
        self.model_file = voice
        self.lock = threading.Lock()

    def say(self, text: str, path: Path) -> None:
        with self.lock, wave.open(str(path), 'wb') as w:
            self.voice.synthesize_wav(text, w)


def _pcm(audio: bytes) -> np.ndarray:
    return np.frombuffer(audio[: len(audio) // 2 * 2], dtype=np.int16).astype(np.float32) / 32768


class SenseVoice:
    """Cantonese and Mandarin speech to text, and which language a command is in (sherpa-onnx SenseVoice Small)."""

    def __init__(self, folder: Path, threads: int = 2, chinese: tuple[str, ...] = ('yue',)) -> None:
        import sherpa_onnx

        model, tokens = folder / 'model.int8.onnx', folder / 'tokens.txt'
        if not model.exists() or not tokens.exists():
            raise FileNotFoundError(f'SenseVoice not found in {folder}: run install.sh with LANGUAGES=en yue')
        make = lambda lang: sherpa_onnx.OfflineRecognizer.from_sense_voice(  # noqa: E731
            model=str(model), tokens=str(tokens), language=lang, use_itn=True, num_threads=threads)
        # "auto" tells the language; forcing Cantonese or Mandarin then hears the words better.
        # chinese: the ones that are on, the first used when a pass doesn't say.
        self.chinese = chinese
        self.auto = make('auto')
        self.forced = {lang: make(lang) for lang in chinese}
        # One lock for each pass, so the second pass can run while the first is still listening.
        self.locks = {id(r): threading.Lock() for r in (self.auto, *self.forced.values())}

    def _run(self, rec, audio: bytes):
        s = rec.create_stream()
        s.accept_waveform(16000, _pcm(audio))
        with self.locks[id(rec)]:
            rec.decode_stream(s)
        return s.result

    def hear(self, audio: bytes) -> tuple[str, str]:
        """The language ('en', 'yue', 'zh', ... from a tag like <|yue|>) and the words, from one quick pass.
        On a Pi 4 this takes about a second, where Whisper takes ten."""
        r = self._run(self.auto, audio)
        return r.lang.strip('<|>') or 'en', r.text.strip()

    def language(self, audio: bytes) -> str:
        return self.hear(audio)[0]

    def transcribe(self, audio: bytes, lang: str | None = None) -> str:
        """The words, heard again set to one language: 'yue' or 'zh', the first that's on if not said."""
        return self._run(self.forced.get(lang or '', self.forced[self.chinese[0]]), audio).text.strip()


class VietnameseEars:
    """Vietnamese speech to text (sherpa-onnx Zipformer): about a third of a second a command on a Pi 4."""

    def __init__(self, folder: Path, threads: int = 2) -> None:
        import sherpa_onnx

        from .models import VIETNAMESE_FILES
        enc, dec, join, tokens = (folder / f for f in VIETNAMESE_FILES)
        if not all(f.exists() for f in (enc, dec, join, tokens)):
            raise FileNotFoundError(f'The Vietnamese speech model isn\'t in {folder}: run install.sh with LANGUAGES=en vi')
        # Beam search weighs a few readings before settling on one. On commands with background noise
        # or a room's echo, as from a tablet across the room, it understood 146 of 175 against 133
        # for taking each word's best guess, for about 0.04 s more on a Pi 4. More paths added nothing.
        self.rec = sherpa_onnx.OfflineRecognizer.from_transducer(
            encoder=str(enc), decoder=str(dec), joiner=str(join), tokens=str(tokens), num_threads=threads,
            decoding_method='modified_beam_search', max_active_paths=4)
        self.lock = threading.Lock()

    def transcribe(self, audio: bytes) -> str:
        s = self.rec.create_stream()
        s.accept_waveform(16000, _pcm(audio))
        with self.lock:
            self.rec.decode_stream(s)
        return s.result.text.strip()


class CantoneseVoice:
    """Spoken Cantonese replies (sherpa-onnx VITS). Its dictionary knows simplified characters best.
    Slower than real time on a Pi 4 even on all four cores (a weather answer: 21 s on two, 11 s on four),
    and a reply is made after the words are recognised, so it takes them all."""

    def __init__(self, folder: Path, threads: int = 4) -> None:
        import opencc
        import sherpa_onnx

        model = folder / 'vits-cantonese-hf-xiaomaiiwn.onnx'
        if not model.exists():
            raise FileNotFoundError(f'Cantonese voice not found in {folder}: run install.sh with LANGUAGES=en yue')
        v = sherpa_onnx.OfflineTtsVitsModelConfig(
            model=str(model), lexicon=str(corrected_lexicon(folder / 'lexicon.txt')), tokens=str(folder / 'tokens.txt'))
        self.tts = sherpa_onnx.OfflineTts(sherpa_onnx.OfflineTtsConfig(
            model=sherpa_onnx.OfflineTtsModelConfig(vits=v, num_threads=threads),
            rule_fsts=str(folder / 'rule.fst')))
        self.simplify = opencc.OpenCC('t2s').convert
        self.model_file = model
        self.lock = threading.Lock()

    # Kept replies made before 話, 落, 食, 喇 and 爸爸 were said right aren't played again (replies.ReplyCache.voice_id).
    version = 'lexicon-2'
    # Announcements (pages, reminders, check-ins) can be said at a person's pace: see say().
    can_pace = True

    def words(self, text: str) -> str:
        """The text as the voice's dictionary says it best: simplified, except 話 for "says" ("爸爸話：", "佢話，"),
        which simplified becomes 话, read waa2 as in 電話 (the dictionary's 話 is waa6). 2026-12-12: "爸爸話" unclear."""
        return SAYS.sub('話', self.simplify(text))

    def say(self, text: str, path: Path, paced: bool = False) -> None:
        """paced: an announcement, said slower (0.8) with a breath after each comma and a longer one after a colon or
        full stop, as a person would; all at once it came out rushed (2026-12-12, chosen over three others by ear).
        Answers to commands aren't: they're short, and wanted quickly."""
        parts = [p for p in CLAUSE.findall(text) if p.strip()] if paced else [text]
        out: list[np.ndarray] = []
        rate = 0
        with self.lock:
            for part in parts:
                sound = self.tts.generate(self.words(part.strip()), sid=0, speed=PACED_SPEED if paced else 1.0)
                rate = sound.sample_rate
                out.append(np.asarray(sound.samples, dtype=np.float32))
                if paced and part is not parts[-1]:
                    gap = SHORT_GAP_S if part.rstrip()[-1:] in '，,、' else LONG_GAP_S
                    out.append(np.zeros(int(rate * gap), dtype=np.float32))
        pcm = (louder(np.concatenate(out) if out else np.zeros(1, dtype=np.float32)) * 32767).astype(np.int16)
        with wave.open(str(path), 'wb') as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(rate or 16000)
            w.writeframes(pcm.tobytes())


# The voice's dictionary, corrected where it has a reading nobody says (2026-12-12: "落嚟食飯喇" came out as
# "laai lei ji faan"). Each in the dictionary's own sounds, which its tokens.txt already has.
LEXICON_FIXES = {
    '落': 'l ɔ ː k ̚ ˨',            # lok6, as in 落嚟, 落雨; it had laai6
    '食': 's ɪ k ̚ ˨',              # sik6, as in 食飯; it had ji6, a literary reading
    '喇': 'l a ː ˧',                # laa3, ending a sentence (食飯喇); it had laa1
    '爸爸': 'p a ː ˨ ˩ p a ː ˥',    # baa4 baa1, as it's said; it had paa1 paa1
}


def corrected_lexicon(original: Path, fixes: dict[str, str] | None = None) -> Path:
    """A copy of the dictionary with LEXICON_FIXES in place of those entries (words not in it added), written
    where the bridge can write; the downloaded one is left as it is. The original if it can't be written."""
    import tempfile

    fixes = LEXICON_FIXES if fixes is None else fixes
    try:
        lines = [l for l in original.read_text(encoding='utf-8').splitlines() if l.split(' ', 1)[0] not in fixes]
        lines += [f'{w} {p}' for w, p in fixes.items()]
        out = Path(tempfile.mkdtemp(prefix='cantonese-lexicon-')) / 'lexicon.txt'
        out.write_text('\n'.join(lines) + '\n', encoding='utf-8')
        return out
    except OSError:
        return original


# 话 as "says": before a colon or comma, not in a word where it's a noun (電話, 說話, 廣東話, 笑話…).
SAYS = re.compile(r'(?<![电說说讲講对對笑废廢通东東白会會俗神情童佳])话(?=\s*[：:，,])')
# A clause and the punctuation ending it, for an announcement said at a person's pace.
CLAUSE = re.compile(r'[^，,、：:；;。！!？?]+[，,、：:；;。！!？?]*')
PACED_SPEED = 0.8
SHORT_GAP_S = 0.22
LONG_GAP_S = 0.4
