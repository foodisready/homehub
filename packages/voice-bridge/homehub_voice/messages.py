"""What a speaker says on its own, from HomeHub's message catalog (docs/MESSAGE_CATALOG_PLAN.md, stage 4b).

The copy built in (messages.json, written by HomeHub's scripts/build-voice-messages.js) is used until HomeHub
sends its own (GET /internal/voice/messages, when messagesVersion in its config changes), so edits made in
HomeHub reach the speakers, and a speaker still has words while HomeHub can't be reached.

Templates are HomeHub's: {name}, {devices:list}, {minutes:duration}, {verb:cap}, and {x? …} parts said only
when x has a value.
"""
from __future__ import annotations

import json
import logging
from pathlib import Path

log = logging.getLogger('homehub-voice')

_BUILT_IN = Path(__file__).with_name('messages.json')


def _load_built_in() -> dict:
    try:
        return json.loads(_BUILT_IN.read_text(encoding='utf-8'))
    except (OSError, ValueError) as e:
        log.error('the built-in messages can\'t be read: %s', e)
        return {'version': None, 'messages': {}, 'lists': {}}


_data = _load_built_in()


def version() -> str | None:
    return _data.get('version')


def update(data: object) -> bool:
    """HomeHub's messages, in place of the copy built in. Kept as they were if they look wrong."""
    if not isinstance(data, dict) or not isinstance(data.get('messages'), dict) or not data['messages']:
        return False
    global _data
    _data = {'version': data.get('version'), 'messages': data['messages'],
             'lists': data.get('lists') if isinstance(data.get('lists'), dict) else _data.get('lists', {})}
    return True


def _duration(minutes: object, lang: str) -> str:
    # The spoken ways of saying a while (半個鐘, nửa tiếng), as the bridge reads them.
    try:
        n = int(minutes)
    except (TypeError, ValueError):
        return str(minutes)
    if lang == 'yue':
        from . import cantonese
        return cantonese.say_minutes(n)
    if lang == 'zh':
        from . import mandarin
        return mandarin.say_minutes(n)
    if lang == 'vi':
        from . import vietnamese
        return vietnamese.say_minutes(n)
    return f'{n} minute' if n == 1 else f'{n} minutes'


def _join(items: list, lang: str, last_and: bool) -> str:
    words = _data.get('lists', {}).get(lang) or {'sep': ', ', 'and': ' and '}
    items = [str(i) for i in items]
    if len(items) < 2 or not last_and:
        return words['sep'].join(items)
    return words['sep'].join(items[:-1]) + words['and'] + items[-1]


def _format(value: object, how: str | None, lang: str) -> str:
    if how == 'duration':
        return _duration(value, lang)
    many = isinstance(value, (list, tuple)) and len(value) > 1
    if how == 'them':
        return 'them' if many else 'it'
    if how == 'are':
        return 'are' if many else 'is'
    if how == 'comma':
        return ', '.join(str(v) for v in (value if isinstance(value, (list, tuple)) else [value]))
    if isinstance(value, (list, tuple)):
        # 'list': with the language's separator only; 'and' (or none): the last joined with its "and".
        return _join(list(value), lang, how in ('and', None))
    text = '' if value is None else str(value)
    if how == 'cap':
        return text[:1].upper() + text[1:]
    return text


def _present(v: object) -> bool:
    return v not in (None, '', 0, False) and v != [] and v != ()


def fill(template: str, params: dict, lang: str) -> str:
    out, i = [], 0
    while i < len(template):
        c = template[i]
        if c != '{':
            out.append(c)
            i += 1
            continue
        depth, j = 1, i + 1
        while j < len(template) and depth:
            depth += {'{': 1, '}': -1}.get(template[j], 0)
            j += 1
        inner = template[i + 1:j - 1]
        i = j
        name, q, rest = inner.partition('?')
        if q and name.isidentifier():
            if _present(params.get(name)):
                out.append(fill(rest, params, lang))
            continue
        name, _, how = inner.partition(':')
        out.append(_format(params.get(name, ''), how or None, lang))
    return ''.join(out)


def say(message_id: str, lang: str, **params) -> str:
    """The message in the language (English if it has none), filled in."""
    entry = _data.get('messages', {}).get(message_id) or {}
    template = entry.get(lang) or entry.get('en')
    if template is None:
        log.warning('no message %s', message_id)
        return ''
    return fill(template, params, lang)
