"""Regenerates the characters in src/language/simplified.ts (run inside the voice bridge image, which has
opencc-python-reimplemented): characters written only in simplified Chinese. A character counts only when
OpenCC's dictionary never keeps it as itself, and Hong Kong and Taiwan both write it differently: 床 is left
out, since the dictionary maps it to the old 牀 but Hong Kong and Taiwan write 床 (2026-12-05).

    docker run --rm hh-voice-base python - < scripts/build-simplified.py > /tmp/simplified.txt
"""
import os
import opencc

path = os.path.join(os.path.dirname(opencc.__file__), 'dictionary', 'STCharacters.txt')
to_hk, to_tw = opencc.OpenCC('s2hk'), opencc.OpenCC('s2tw')
only = []
for line in open(path, encoding='utf-8'):
    parts = line.rstrip('\n').split('\t')
    if len(parts) < 2:
        continue
    s, trad = parts[0], parts[1].split()
    if len(s) != 1 or s in trad or not all(len(t) == 1 for t in trad):
        continue
    if to_hk.convert(s) == s or to_tw.convert(s) == s:
        continue
    only.append(s)
print(len(only))
print(''.join(only))
