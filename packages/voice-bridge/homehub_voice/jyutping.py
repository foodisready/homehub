"""How a Cantonese sentence is read: each character's reading in its word (可以 ho2 ji5, 房間 fong4 gaan1, 星期
sing1 kei4), from the rime-cantonese dictionary (CC BY 4.0, CanCLID; cantonese_readings.tsv.gz, made by
scripts/build_cantonese_readings.py). The Cantonese voice's own dictionary has one reading per character, often a
rare one (可 hak1, 會 kui2, 同 dung6), and the voice reads one character at a time (2026-12-12).

The sentence is split into words the way they're most likely meant, by how common each word is, then each
character is given its reading in that word. `ipa` turns a reading into the voice's own sounds.
"""
from __future__ import annotations

import gzip
import math
import re
from pathlib import Path

TABLE = Path(__file__).resolve().parent / 'cantonese_readings.tsv.gz'
# Where the dictionary's usual reading isn't the one HomeHub's sentences mean.
CHAR_READINGS = {
    '會': 'wui5',   # "will" (唔會, 會開), not 會 as in 開會; words such as 會議 keep theirs
    '嚟': 'lei4',   # as it's said in Hong Kong (落嚟), not lai4
}
WORD_READINGS = {
    '爸爸': 'baa4 baa1',
    '媽媽': 'maa4 maa1',
}
MAX_WORD = 6
HAN = re.compile(r'[㐀-鿿\U00020000-\U0002ffff]')


class Readings:
    def __init__(self, table: Path = TABLE) -> None:
        self.chars: dict[str, str] = {}
        self.words: dict[str, tuple[str | None, float]] = {}
        char_counts: dict[str, int] = {}
        total = 0
        with gzip.open(table, 'rt', encoding='utf-8') as f:
            for line in f:
                kind, text, reading, count = line.rstrip('\n').split('\t')
                n = int(count)
                total += n
                if kind == 'c':
                    self.chars[text] = reading
                    char_counts[text] = n
                else:
                    self.words[text] = (None if reading == '=' else reading, n)
        self.chars.update(CHAR_READINGS)
        for w, r in WORD_READINGS.items():
            self.words[w] = (r, max(self.words.get(w, (None, 0))[1], 1000))
        log_total = math.log(total + 1)
        # How likely each is, as a log: a word not in the counts is rare, but still a word.
        self.word_score = {w: math.log(n + 2) - log_total for w, (_r, n) in self.words.items()}
        self.char_score = {c: math.log(n + 1) - log_total - 1.0 for c, n in char_counts.items()}
        self.unknown_char = -log_total - 2.0

    def split(self, run: str) -> list[str]:
        """The likeliest words in a run of Chinese characters (each a word or one character)."""
        best: list[tuple[float, int]] = [(0.0, 0)] + [(-math.inf, 0)] * len(run)
        for i in range(1, len(run) + 1):
            for j in range(max(0, i - MAX_WORD), i):
                piece = run[j:i]
                if i - j == 1:
                    score = self.char_score.get(piece, self.unknown_char)
                elif piece in self.word_score:
                    score = self.word_score[piece]
                else:
                    continue
                if best[j][0] + score > best[i][0]:
                    best[i] = (best[j][0] + score, j)
        out: list[str] = []
        i = len(run)
        while i > 0:
            j = best[i][1]
            out.append(run[j:i])
            i = j
        return out[::-1]

    def of_word(self, word: str) -> list[str | None]:
        """Each character's reading in this word; None for one the dictionary doesn't have."""
        if len(word) > 1 and word in self.words and self.words[word][0]:
            return list(self.words[word][0].split())
        return [self.chars.get(c) for c in word]

    def read(self, text: str) -> list[tuple[str, str | None]]:
        """Each character of the text with its reading, or None (punctuation, Latin letters, digits, or a
        character the dictionary doesn't have)."""
        out: list[tuple[str, str | None]] = []
        i = 0
        while i < len(text):
            if not HAN.match(text[i]):
                out.append((text[i], None))
                i += 1
                continue
            j = i
            while j < len(text) and HAN.match(text[j]):
                j += 1
            for word in self.split(text[i:j]):
                out.extend(zip(word, self.of_word(word)))
            i = j
        return out


# ── A reading as the voice's own sounds (its tokens.txt), written as its dictionary writes them ──

INITIALS = [('gw', 'k ʷ'), ('kw', 'k ʷ ʰ'), ('ng', 'ŋ'), ('b', 'p'), ('p', 'p ʰ'), ('m', 'm'), ('f', 'f'), ('d', 't'),
            ('t', 't ʰ'), ('n', 'n'), ('l', 'l'), ('g', 'k'), ('k', 'k ʰ'), ('h', 'h'), ('w', 'w'), ('z', 'ʦ'),
            ('c', 'ʦ ʰ'), ('s', 's'), ('j', 'j')]
FINALS = {
    'aa': 'a ː', 'aai': 'a ː i', 'aau': 'a ː u', 'aam': 'a ː m', 'aan': 'a ː n', 'aang': 'a ː ŋ', 'aap': 'a ː p ̚',
    'aat': 'a ː t ̚', 'aak': 'a ː k ̚',
    'a': 'ɐ', 'ai': 'ɐ i', 'au': 'ɐ u', 'am': 'ɐ m', 'an': 'ɐ n', 'ang': 'ɐ ŋ', 'ap': 'ɐ p ̚', 'at': 'ɐ t ̚', 'ak': 'ɐ k ̚',
    'e': 'ɛ ː', 'ei': 'e i', 'eu': 'ɛ ː u', 'em': 'ɛ ː m', 'en': 'ɛ ː n', 'eng': 'ɛ ː ŋ', 'ep': 'ɛ ː p ̚', 'et': 'ɛ ː t ̚',
    'ek': 'ɛ ː k ̚',
    'i': 'i ː', 'iu': 'i ː u', 'im': 'i ː m', 'in': 'i ː n', 'ing': 'ɪ ŋ', 'ip': 'i ː p ̚', 'it': 'i ː t ̚', 'ik': 'ɪ k ̚',
    'o': 'ɔ ː', 'oi': 'ɔ ː i', 'ou': 'o u', 'om': 'ɔ ː m', 'on': 'ɔ ː n', 'ong': 'ɔ ː ŋ', 'op': 'ɔ ː p ̚', 'ot': 'ɔ ː t ̚',
    'ok': 'ɔ ː k ̚',
    'u': 'u ː', 'ui': 'u ː i', 'un': 'u ː n', 'ung': 'ʊ ŋ', 'ut': 'u ː t ̚', 'uk': 'ʊ k ̚',
    'oe': 'œ ː', 'oeng': 'œ ː ŋ', 'oek': 'œ ː k ̚', 'oet': 'œ ː t ̚', 'eoi': 'ɵ y', 'eon': 'ɵ n', 'eot': 'ɵ t ̚',
    'yu': 'y ː', 'yun': 'y ː n', 'yut': 'y ː t ̚',
}
TONES = {'1': '˥', '2': '˧ ˥', '3': '˧', '4': '˨ ˩', '5': '˩ ˧', '6': '˨'}
SYLLABLE = re.compile(r'([a-z]+)([1-6])')


def ipa(reading: str) -> str | None:
    """One syllable (ho2) as the voice's sounds ("h ɔ ː ˧ ˥"), or None if it isn't one."""
    m = SYLLABLE.fullmatch(reading)
    if not m:
        return None
    s, tone = m.groups()
    if s == 'm':
        return f'm ̩ {TONES[tone]}'
    if s == 'ng':
        return f'ŋ {TONES[tone]}'
    initial = ''
    for a, b in INITIALS:
        if s.startswith(a) and s[len(a):] in FINALS:
            initial, s = b, s[len(a):]
            break
    if s not in FINALS:
        return None
    # As the voice's dictionary mostly writes them: ji as "i ː" (but jing "j ɪ ŋ"), wu as "u ː".
    if (initial == 'j' and s.startswith('i') and s not in ('ing', 'ik')) or (initial == 'w' and s.startswith('u') and s != 'ung'):
        initial = ''
    return ' '.join(x for x in (initial, FINALS[s], TONES[tone]) if x)
