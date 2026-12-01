"""The chime before an announcement (a page, a spoken reminder, a check-in), chosen in Settings → Voice control.

Each one is made here from plain tones, so no sound files are needed and none is anyone else's. It goes in
front of the words in the same WAV file, so a speaker plays both as one: nothing extra to wait for, and a
speaker that clips the start of what it plays (a Sonos switching from its music) clips the chime, not the
first words.
"""
from __future__ import annotations

import io
import logging
import wave
from pathlib import Path

import numpy as np

log = logging.getLogger(__name__)

CHIMES = ('dingdong', 'rising', 'bell', 'marimba', 'beep')

# The chime peaks this far below full scale: there to be noticed, not to startle.
LEVEL = 0.35
# Quiet between the chime and the words.
GAP_S = 0.25


def _note(rate: int, freq: float, length: float, decay: float, partials: tuple[tuple[float, float], ...] = ((1.0, 1.0),),
          attack: float = 0.005) -> np.ndarray:
    """A struck note: partials (frequency multiple, loudness) dying away at `decay` seconds per e-fold."""
    t = np.arange(int(rate * length)) / rate
    tone = sum(amp * np.sin(2 * np.pi * freq * mult * t) * np.exp(-t * mult ** 0.5 / decay) for mult, amp in partials)
    env = np.minimum(1.0, t / attack)
    # The last 20 ms fade to nothing, so it never ends in a click.
    tail = min(len(t), int(rate * 0.02))
    if tail:
        env[-tail:] *= np.linspace(1.0, 0.0, tail)
    return tone * env


def _mix(rate: int, parts: list[tuple[float, np.ndarray]]) -> np.ndarray:
    """Notes started at their times (seconds), added together."""
    end = max(int(rate * start) + len(n) for start, n in parts)
    out = np.zeros(end)
    for start, n in parts:
        i = int(rate * start)
        out[i:i + len(n)] += n
    return out


def samples(name: str, rate: int) -> np.ndarray:
    """The chime as 16-bit samples at `rate`. Raises KeyError for one that isn't offered."""
    if name not in CHIMES:
        raise KeyError(name)
    bell = ((1.0, 1.0), (2.0, 0.5), (2.76, 0.25), (5.4, 0.1))
    if name == 'dingdong':
        # Two soft notes going down, a doorbell's.
        sound = _mix(rate, [(0.0, _note(rate, 659.25, 0.9, 0.35, bell)), (0.38, _note(rate, 523.25, 1.1, 0.45, bell))])
    elif name == 'rising':
        # Three notes going up.
        sound = _mix(rate, [(i * 0.13, _note(rate, f, 0.6, 0.22, ((1.0, 1.0), (2.0, 0.3)))) for i, f in enumerate((523.25, 659.25, 783.99))])
    elif name == 'bell':
        # One warm bell, dying away.
        sound = _note(rate, 587.33, 1.6, 0.6, ((1.0, 1.0), (2.0, 0.6), (2.76, 0.35), (4.07, 0.2), (5.4, 0.12)))
    elif name == 'marimba':
        # Two quick wooden notes.
        wood = ((1.0, 1.0), (4.0, 0.35), (10.0, 0.08))
        sound = _mix(rate, [(0.0, _note(rate, 392.0, 0.45, 0.12, wood)), (0.16, _note(rate, 523.25, 0.5, 0.14, wood))])
    else:
        # One short, clear beep.
        t = np.arange(int(rate * 0.22)) / rate
        sound = np.sin(2 * np.pi * 988.0 * t) + 0.15 * np.sin(2 * np.pi * 1976.0 * t)
        ramp = int(rate * 0.015)
        sound[:ramp] *= np.linspace(0.0, 1.0, ramp)
        sound[-ramp:] *= np.linspace(1.0, 0.0, ramp)
    peak = float(np.max(np.abs(sound))) or 1.0
    return (sound / peak * LEVEL * 32767).astype(np.int16)


def wav(name: str, rate: int = 22050) -> bytes:
    """The chime alone as a WAV file, to hear it in Settings."""
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(samples(name, rate).tobytes())
    return buf.getvalue()


def put_before(path: Path, name: str) -> None:
    """`path`, a WAV of the words, with the chime and a short pause in front. Left as it is if it can't be
    read, or isn't 16-bit: the words without a chime are better than none."""
    try:
        with wave.open(str(path), 'rb') as r:
            params, frames = r.getparams(), r.readframes(r.getnframes())
        if params.sampwidth != 2:
            raise wave.Error(f'{params.sampwidth * 8}-bit audio')
        chime = samples(name, params.framerate)
        gap = np.zeros(int(params.framerate * GAP_S), dtype=np.int16)
        lead = np.concatenate([chime, gap])
        if params.nchannels > 1:
            lead = np.repeat(lead, params.nchannels)
        with wave.open(str(path), 'wb') as w:
            w.setparams(params)
            w.writeframes(lead.astype('<i2').tobytes() + frames)
    except (OSError, EOFError, wave.Error, KeyError) as e:
        log.warning('said without its chime: %s', e)
