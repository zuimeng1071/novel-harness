"""Compose the 60s usage-guide score from pure numpy synthesis.

84 BPM, F major: felt piano, warm pads, soft sub-bass and a light shaker.
The arrangement follows the vertical guide's scene timeline; the opening and
closing get a quiet night-rain bed. Output: public/audio/guide-bgm.wav.
"""

from __future__ import annotations

import json
import wave
from pathlib import Path

import numpy as np


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "audio" / "guide-bgm.wav"
TIMELINE = json.loads((ROOT / "src" / "guide-timeline.json").read_text(encoding="utf-8"))
DURATION = float(TIMELINE["durationSec"])
SR = 48000
RNG = np.random.default_rng(20261226)

_NAMES = {
    "C": -9, "C#": -8, "Db": -8, "D": -7, "D#": -6, "Eb": -6, "E": -5,
    "F": -4, "F#": -3, "Gb": -3, "G": -2, "G#": -1, "Ab": -1, "A": 0,
    "A#": 1, "Bb": 1, "B": 2,
}


def note(name: str) -> float:
    pitch, octave = name[:-1], int(name[-1])
    return 440.0 * 2 ** ((_NAMES[pitch] + (octave - 4) * 12) / 12)


def adsr(n: int, attack: float, decay: float, sustain: float, release: float) -> np.ndarray:
    a = max(1, int(attack * SR))
    d = max(1, int(decay * SR))
    r = max(1, int(release * SR))
    s = max(1, n - a - d - r)
    env = np.concatenate(
        [
            np.linspace(0, 1, a, endpoint=False),
            np.linspace(1, sustain, d, endpoint=False),
            np.full(s, sustain),
            np.linspace(sustain, 0, r),
        ]
    )
    if len(env) < n:
        env = np.pad(env, (0, n - len(env)))
    return env[:n]


def band_saw(freq: float, n: int, harmonics: int = 12, tilt: float = 1.0) -> np.ndarray:
    t = np.arange(n) / SR
    out = np.zeros(n)
    for k in range(1, harmonics + 1):
        if freq * k > SR / 2.2:
            break
        out += (1.0 / (k ** tilt)) * np.sin(2 * np.pi * freq * k * t + RNG.uniform(0, 0.1))
    return out * 0.35


def pad(freqs: list[float], dur: float, gain: float = 0.16) -> np.ndarray:
    n = int(dur * SR)
    env = adsr(n, 0.6, 0.45, 0.84, min(1.2, dur * 0.42))
    out = np.zeros(n)
    for index, freq in enumerate(freqs):
        out += band_saw(freq * (1.0 + (index - 1) * 0.0024), n, harmonics=10, tilt=1.16)
    return out * env * gain


def felt(freq: float, dur: float = 2.0, gain: float = 0.10) -> np.ndarray:
    n = int(dur * SR)
    t = np.arange(n) / SR
    env = (1.0 - np.exp(-t * 62.0)) * np.exp(-t * 2.5)
    out = np.zeros(n)
    for k in range(1, 7):
        if freq * k > SR / 2.2:
            break
        out += np.sin(2 * np.pi * freq * k * t + RNG.uniform(0, 0.2)) / (k ** 1.9)
    out += 0.35 * np.sin(2 * np.pi * freq * 1.0026 * t)
    return out * env * gain


def sub_bass(freq: float, dur: float, gain: float = 0.16) -> np.ndarray:
    n = int(dur * SR)
    t = np.arange(n) / SR
    env = adsr(n, 0.06, 0.25, 0.72, min(0.5, dur * 0.4))
    return (np.sin(2 * np.pi * freq * t) + 0.18 * np.sin(4 * np.pi * freq * t)) * env * gain


def soft_kick(gain: float = 0.27) -> np.ndarray:
    n = int(0.42 * SR)
    t = np.arange(n) / SR
    freq = 62 * np.exp(-t * 9) + 37
    body = np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-t * 5.2)
    return body * (1.0 - np.exp(-t * 120.0)) * gain


def shaker(gain: float = 0.028) -> np.ndarray:
    n = int(0.06 * SR)
    t = np.arange(n) / SR
    highpassed = np.diff(np.concatenate([[0.0], RNG.normal(0, 1, n)]))
    return highpassed * np.exp(-t * 120) * gain


def chime(freq: float, gain: float = 0.05) -> np.ndarray:
    n = int(2.2 * SR)
    t = np.arange(n) / SR
    return (
        np.sin(2 * np.pi * freq * t)
        + 0.5 * np.sin(2 * np.pi * freq * 2.01 * t)
        + 0.18 * np.sin(2 * np.pi * freq * 3.98 * t)
    ) * np.exp(-t * 2.1) * gain


def boom(gain: float = 0.15) -> np.ndarray:
    n = int(1.3 * SR)
    t = np.arange(n) / SR
    freq = 88 * np.exp(-t * 7) + 34
    return np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-t * 3.2) * gain


def riser(dur: float, gain: float = 0.06) -> np.ndarray:
    n = int(dur * SR)
    noise = RNG.normal(0, 1, n)
    sweep = np.linspace(0.1, 1.0, n) ** 2.2
    out = np.diff(np.concatenate([[0.0], noise])) * sweep
    out += 0.25 * np.sin(2 * np.pi * np.cumsum(np.linspace(260, 1300, n)) / SR) * sweep
    return out * np.linspace(0.0, 1.0, n) ** 1.8 * gain


CHORDS = {
    "Fmaj7": (["F3", "A3", "C4", "E4"], "F1"),
    "Dm7": (["D3", "F3", "A3", "C4"], "D2"),
    "Bbadd9": (["Bb3", "D4", "F4", "C5"], "Bb1"),
    "Cadd9": (["C4", "E4", "G4", "D5"], "C2"),
}
PROGRESSION = ["Fmaj7", "Dm7", "Bbadd9", "Cadd9"]


def main() -> None:
    bpm = 84
    beat = 60.0 / bpm
    bar = beat * 4
    n_total = int(SR * DURATION)
    mono = np.zeros(n_total)
    side = np.zeros(n_total)
    wet = np.zeros(n_total)

    def add(buffer: np.ndarray, start: float, signal: np.ndarray, gain: float = 1.0) -> None:
        i = int(start * SR)
        j = min(len(buffer), i + len(signal))
        if i >= len(buffer) or j <= i:
            return
        buffer[i:j] += signal[: j - i] * gain

    for index in range(int(np.ceil(DURATION / bar))):
        name = PROGRESSION[index % len(PROGRESSION)]
        start = index * bar
        tones, _ = CHORDS[name]
        sig = pad(
            [note(tone) for tone in tones],
            min(bar + 0.35, DURATION - start + 0.6),
            gain=0.160 if start < 20.6 else 0.124,
        )
        add(mono, start, sig, 0.9)
        add(wet, start, sig, 1.0)

    step = beat / 2
    current = 0.22
    index = 0
    while current < DURATION - 2.3:
        name = PROGRESSION[int(current // bar) % len(PROGRESSION)]
        tones, _ = CHORDS[name]
        scale = [note(tone) for tone in tones] + [note(tone) * 2 for tone in tones[:2]]
        if index % 4 != 3:
            velocity = 0.86 + RNG.uniform(0, 0.15)
            sig = felt(scale[index % len(scale)], 2.15, 0.092 * velocity)
            add(side, current, sig, 1.0)
            add(wet, current, sig, 0.42)
        current += step
        index += 1

    current = float(TIMELINE["scenes"]["chat"]["start"]) + 0.3
    while current < DURATION - 2.4:
        name = PROGRESSION[int(current // bar) % len(PROGRESSION)]
        _, root = CHORDS[name]
        add(
            mono,
            current,
            sub_bass(note(root), min(beat * 1.85, DURATION - current), 0.128),
        )
        current += beat * 2

    drums_from = float(TIMELINE["scenes"]["book"]["start"])
    shaker_from = float(TIMELINE["scenes"]["plan"]["start"])
    current = drums_from
    beat_index = 0
    while current < DURATION - 2.3:
        beat_in_bar = beat_index % 4
        if beat_in_bar in (0, 2):
            add(mono, current, soft_kick(0.215 if current < 45.6 else 0.195))
        if current >= shaker_from and beat_in_bar in (0, 2):
            add(side, current + beat / 2, shaker(0.027))
        current += beat
        beat_index += 1

    scene_starts = [TIMELINE["scenes"][name]["start"] for name in TIMELINE["scenes"]]
    chime_notes = ["G5", "A5", "C6", "A5", "E5", "A5", "C6", "A5"]
    for at, name in zip(scene_starts, chime_notes):
        add(wet, at + 0.12, chime(note(name), 0.040), 1.0)
    for scene_id in ("modes", "book", "plan", "skills", "export", "outro"):
        add(mono, float(TIMELINE["scenes"][scene_id]["start"]), boom(0.115), 1.0)
    for scene_id in ("plan", "skills", "export"):
        add(wet, float(TIMELINE["scenes"][scene_id]["start"]) - 1.25, riser(1.25, 0.046), 1.0)

    left = mono * 0.95 + side * 0.62 + wet * 0.58
    right = mono * 0.95 + side * 0.62 + wet * 0.58
    shift_l = int(0.011 * SR)
    shift_r = int(0.017 * SR)
    left[shift_l:] += side[:-shift_l] * 0.16
    right[shift_r:] += side[:-shift_r] * 0.125

    fade_in = int(0.65 * SR)
    left[:fade_in] *= np.linspace(0, 1, fade_in)
    right[:fade_in] *= np.linspace(0, 1, fade_in)
    fade_out = int(1.65 * SR)
    left[-fade_out:] *= np.linspace(1, 0, fade_out)
    right[-fade_out:] *= np.linspace(1, 0, fade_out)

    mix = np.tanh(np.stack([left, right], axis=1) * 1.02)
    mix /= max(1e-9, np.max(np.abs(mix))) / 0.90
    pcm = np.clip(mix * 32767, -32768, 32767).astype("<i2")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(OUT), "wb") as wav:
        wav.setnchannels(2)
        wav.setsampwidth(2)
        wav.setframerate(SR)
        wav.writeframes(pcm.tobytes())
    print(
        f"wrote {OUT.relative_to(ROOT)} ({len(pcm) / SR:.2f}s, "
        f"peak={np.max(np.abs(mix)):.3f}, rms={np.sqrt(np.mean(mix**2)):.4f})"
    )


if __name__ == "__main__":
    main()
