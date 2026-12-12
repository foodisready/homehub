"""Builds homehub_voice/cantonese_readings.tsv.gz, how each character and word is read in Cantonese, from the
rime-cantonese dictionary (https://github.com/rime/rime-cantonese, CC BY 4.0, by CanCLID).

The Cantonese voice's own dictionary has one reading per character, often a rare one (可 hak1, 會 kui2, 同 dung6),
and it reads one character at a time, so it can't tell 可以 from 可汗. The bridge reads each sentence with this
table instead (jyutping.py) and gives the voice the sounds themselves.

    python scripts/build_cantonese_readings.py <folder with jyut6ping3.chars.dict.yaml,
        jyut6ping3.words.dict.yaml and essay-cantonese.txt>

Lines in the output:
    c<TAB>字<TAB>reading<TAB>count     each character's usual reading, and how common it is
    w<TAB>詞<TAB>reading or =<TAB>count  each word, how common it is, and its reading if that isn't its
                                        characters' usual readings one after another ("=")
"""
from __future__ import annotations

import collections
import gzip
import re
import sys
from pathlib import Path

SYLLABLE = re.compile(r'^[a-z]+[1-6]$')
OUT = Path(__file__).resolve().parent.parent / 'homehub_voice' / 'cantonese_readings.tsv.gz'


def entries(path: Path):
    """(text, reading, weight or None) for each line of a Rime dictionary, after its header."""
    body = False
    for line in path.read_text(encoding='utf-8').splitlines():
        if line == '...':
            body = True
            continue
        if not body or not line or line.startswith('#'):
            continue
        f = line.split('\t')
        if len(f) < 2:
            continue
        syllables = f[1].split()
        if not syllables or not all(SYLLABLE.match(s) for s in syllables) or len(syllables) != len(f[0]):
            continue
        weight = None
        if len(f) > 2 and f[2].endswith('%'):
            try:
                weight = float(f[2][:-1])
            except ValueError:
                pass
        yield f[0], f[1], weight


def main(folder: Path) -> None:
    counts: dict[str, int] = {}
    for line in (folder / 'essay-cantonese.txt').read_text(encoding='utf-8').splitlines():
        w, _, n = line.partition('\t')
        if n.isdigit():
            counts[w] = int(n)

    # How often each reading of a character is heard, in the words it's in: for characters whose readings the
    # dictionary weighs the same (會: wui5 and wui6, both 5%).
    words = collections.defaultdict(list)
    for w, r, weight in entries(folder / 'jyut6ping3.words.dict.yaml'):
        if len(w) >= 2:
            words[w].append(r)
    heard = collections.Counter()
    for w, rs in words.items():
        for r in rs[:1]:
            for ch, syl in zip(w, r.split()):
                heard[(ch, syl)] += counts.get(w, 0)

    readings = collections.defaultdict(list)
    for ch, r, weight in entries(folder / 'jyut6ping3.chars.dict.yaml'):
        if len(ch) == 1:
            readings[ch].append((r, weight))
    usual: dict[str, str] = {}
    for ch, rs in readings.items():
        # A reading with no weight is the usual one; otherwise the heaviest, then the one heard most in words.
        usual[ch] = max(rs, key=lambda x: (x[1] is None, x[1] or 0, heard[(ch, x[0])]))[0]

    lines = [f'c\t{ch}\t{r}\t{counts.get(ch, 0)}' for ch, r in sorted(usual.items())]
    for w, rs in sorted(words.items()):
        if any(ch not in usual for ch in w):
            continue
        plain = ' '.join(usual[ch] for ch in w)
        # Of a word's readings, the one closest to its characters' usual ones (廚房: cyu4 fong2, not ceoi4).
        best = max(rs, key=lambda r: sum(a == b for a, b in zip(r.split(), plain.split())))
        lines.append(f'w\t{w}\t{"=" if best == plain else best}\t{counts.get(w, 0)}')
    OUT.write_bytes(gzip.compress(('\n'.join(lines) + '\n').encode('utf-8'), mtime=0))
    print(f'{len(usual)} characters, {len(lines) - len(usual)} words -> {OUT} ({OUT.stat().st_size // 1024} KB)')


if __name__ == '__main__':
    main(Path(sys.argv[1]))
