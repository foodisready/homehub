"""Regenerates src/language/traditional-table.ts: simplified Chinese to Hong Kong traditional, for showing
lyrics LRCLIB has in simplified characters as a Cantonese family reads them (lyrics/). From OpenCC's s2hk.
Characters one by one, plus only the phrases where that would be wrong (头发 is 頭髮, not 頭發). Run inside
the voice bridge image, which has opencc-python-reimplemented:

    docker run --rm -i hh-voice-base python - < scripts/build-traditional.py > src/language/traditional-table.ts
"""
import json
import os
import opencc

d = os.path.join(os.path.dirname(opencc.__file__), 'dictionary')
hk = opencc.OpenCC('s2hk')
chars = {}
for line in open(os.path.join(d, 'STCharacters.txt'), encoding='utf-8'):
    parts = line.rstrip('\n').split('\t')
    if len(parts) < 2 or len(parts[0]) != 1:
        continue
    t = hk.convert(parts[0])
    if len(t) == 1 and t != parts[0]:
        chars[parts[0]] = t
by_char = lambda s: ''.join(chars.get(c, c) for c in s)
phrases = {}
for line in open(os.path.join(d, 'STPhrases.txt'), encoding='utf-8'):
    parts = line.rstrip('\n').split('\t')
    if len(parts) < 2 or not 2 <= len(parts[0]) <= 6:
        continue
    t = hk.convert(parts[0])
    if len(t) == len(parts[0]) and t != by_char(parts[0]):
        phrases[parts[0]] = t
print('// Made by scripts/build-traditional.py from OpenCC (s2hk). Don\'t edit it: run the script.')
print(f'// {len(chars)} characters, {len(phrases)} phrases where character by character would be wrong.')
print('export const S2T_CHARS: string = ' + json.dumps(''.join(k + v for k, v in sorted(chars.items())), ensure_ascii=False) + ';')
print('export const S2T_PHRASES: Record<string, string> = ' + json.dumps(dict(sorted(phrases.items())), ensure_ascii=False, separators=(',', ':')) + ';')
