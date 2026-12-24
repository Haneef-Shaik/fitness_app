#!/usr/bin/env python3
"""Writes an original backing track for the demo videos, synthesized from sine waves and noise.

    python3 music.py SECONDS out.wav

It is generated here so the videos carry no music anybody else owns.
"""
import sys
import wave

import numpy as np

RATE = 44100
BPM = 108
BEAT = 60 / BPM
BAR = BEAT * 4
# Am, F, C, G: one bar each, as frequencies in Hz (root first).
CHORDS = [
    (110.00, [220.00, 261.63, 329.63]),
    (87.31, [220.00, 261.63, 349.23]),
    (130.81, [261.63, 329.63, 392.00]),
    (98.00, [246.94, 293.66, 392.00]),
]


def times(seconds):
    return np.arange(int(seconds * RATE)) / RATE


def envelope(t, attack, release, length):
    return np.clip(t / attack, 0, 1) * np.clip((length - t) / release, 0, 1)


def add(track, start, voice):
    begin = int(start * RATE)
    if begin >= len(track):
        return
    end = min(len(track), begin + len(voice))
    track[begin:end] += voice[: end - begin]


def pad(notes):
    t = times(BAR + 0.3)
    wave_sum = sum(
        np.sin(2 * np.pi * f * t) + 0.4 * np.sin(2 * np.pi * f * 1.004 * t)
        + 0.12 * np.sin(2 * np.pi * f * 2 * t)
        for f in notes
    )
    return 0.045 * wave_sum * envelope(t, 0.35, 0.35, BAR + 0.3)


def bass(freq):
    t = times(BEAT * 0.45)
    return 0.2 * (np.sin(2 * np.pi * freq * t) + 0.25 * np.sin(4 * np.pi * freq * t)) * np.exp(-t * 6) * envelope(
        t, 0.006, 0.03, BEAT * 0.45
    )


def kick():
    t = times(0.28)
    sweep = 48 * t + 80 * (1 - np.exp(-t * 32)) / 32
    return 0.55 * np.sin(2 * np.pi * sweep) * np.exp(-t * 13)


def hat(rng):
    t = times(0.05)
    noise = rng.standard_normal(len(t))
    bright = np.diff(noise, prepend=0)
    return 0.035 * bright * np.exp(-t * 90)


def clap(rng):
    t = times(0.16)
    noise = np.diff(rng.standard_normal(len(t)), prepend=0)
    return 0.07 * noise * np.exp(-t * 28)


def pluck(freq):
    t = times(BEAT * 0.5)
    return 0.07 * (np.sin(2 * np.pi * freq * t) + 0.3 * np.sin(6 * np.pi * freq * t)) * np.exp(-t * 11)


def compose(seconds):
    rng = np.random.default_rng(7)
    track = np.zeros(int(seconds * RATE))
    for bar in range(int(seconds / BAR) + 1):
        start = bar * BAR
        root, notes = CHORDS[bar % len(CHORDS)]
        add(track, start, pad(notes))
        for step in range(8):
            when = start + step * BEAT / 2
            # Two bars of pads and plucks, then the beat arrives.
            add(track, when, pluck(notes[[0, 1, 2, 1, 0, 2, 1, 2][step]] * 2))
            if bar >= 2:
                add(track, when, bass(root * (2 if step % 4 == 3 else 1)))
                if step % 2 == 1:
                    add(track, when, hat(rng))
                if step % 2 == 0:
                    add(track, when, kick())
                if step in (2, 6) and bar >= 4:
                    add(track, when, clap(rng))
    fade_in = np.clip(times(seconds)[: len(track)] / 0.8, 0, 1)
    fade_out = np.clip((seconds - times(seconds)[: len(track)]) / 2.5, 0, 1)
    track = track * fade_in * fade_out
    return track / max(1e-9, np.max(np.abs(track))) * 0.72


def main():
    if len(sys.argv) != 3:
        sys.exit("usage: music.py SECONDS out.wav")
    samples = (compose(float(sys.argv[1])) * 32767).astype(np.int16)
    with wave.open(sys.argv[2], "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(RATE)
        out.writeframes(samples.tobytes())


if __name__ == "__main__":
    main()
